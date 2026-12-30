"""GET /vyos/operations/<feature>: the batch vocabulary a generic client reads.

The lock is ``test_every_listed_op_runs_as_described``: it builds a request
from the vocabulary alone and sends it through the feature's real POST /batch
handler, so a router whose binding is not described, or described wrongly,
fails here.
"""

import asyncio
import functools
import importlib
import inspect
import pkgutil
import re
from types import SimpleNamespace
from typing import Any, Dict, List, Literal, Tuple, cast, get_args, get_origin, get_type_hints

import pytest
from fastapi import APIRouter, HTTPException, Request
from fastapi.routing import APIRoute
from pydantic import BaseModel

import routers
from app import app
from batch_dispatch import (
    INTERNAL_BUILDER_METHODS,
    call_comma_batch_op,
    internal_builder_methods,
    resolve_batch_method,
)
from routers.operations import operations
from routers.operations.operations import (
    _BINDINGS,
    _BUILDER_REGISTRY,
    _INTERFACE_BUILDERS,
    _public_operations,
    get_feature_operations,
    list_discoverable_features,
)
from vyos_builders.vrf import VrfBatchBuilder, vrf_protocol
from vyos_builders.vrf.legacy_ops import LEGACY_OPS

# POST /batch routes that run no builder: firewall/separators stores its rows in the database.
NOT_A_BUILDER_BATCH = {"firewall/separators"}

# The features one body field is the first argument of every op of, with nothing else bound.
SUBJECT_FIELDS = {
    "failover": "destination",
    "firewall/flowtables": "flowtable_name",
    "firewall/groups": "group_name",
    "firewall/zones": "zone_name",
    "high-availability": "item_name",
    "ipoe-server": "item_name",
    "load-balancing": "item_name",
    "local-route": "rule_number",
    "nat66": "rule_number",
    "pppoe-server": "item_name",
    "system": "item_name",
    "vpn/l2tp": "item_name",
    **dict.fromkeys(_INTERFACE_BUILDERS, "interface"),
}

# An op its handler takes only beside another one of the same batch.
COMPANIONS = {
    # OpenFabric refuses a domain password delete that leaves the domain without one.
    ("openfabric", "delete_domain_password"): {"op": "set_domain_password_md5", "value": "v0,new"},
}

INTERFACE_NAMES = {
    "bonding": "bond0",
    "bridge": "br0",
    "dummy": "dum0",
    "ethernet": "eth0",
    "geneve": "gnv0",
    "input": "ifb0",
    "l2tpv3": "l2tpeth0",
    "loopback": "lo",
    "macsec": "macsec0",
    "openvpn": "vtun0",
    "pppoe": "pppoe0",
    "pseudo-ethernet": "peth0",
    "sstpc": "sstpc0",
    "tunnel": "tun0",
    "virtual-ethernet": "veth0",
    "vpn/wireguard": "wg0",
    "vpp": "vppbr1",
    "vti": "vti0",
    "vxlan": "vxlan0",
    "wireless": "wlan0",
    "wwan": "wwan0",
}


def _vocabulary(feature: str) -> Dict[str, Any]:
    return asyncio.run(get_feature_operations(feature, cast(Request, None)))


def _rows(feature: str) -> Dict[str, Dict[str, Any]]:
    return {row["op"]: row for row in _vocabulary(feature)["operations"]}


def _batch_routes() -> Dict[str, APIRoute]:
    """slug -> its POST /batch route, for every router module under routers/."""
    found: Dict[str, APIRoute] = {}
    for info in pkgutil.walk_packages(routers.__path__, "routers."):
        router = getattr(importlib.import_module(info.name), "router", None)
        if not isinstance(router, APIRouter):
            continue
        for route in router.routes:
            if isinstance(route, APIRoute) and route.path.endswith("/batch") and "POST" in (route.methods or ()):
                found[route.path.removeprefix("/vyos/").removesuffix("/batch")] = route
    return found


BATCH_ROUTES = _batch_routes()


def _body_model(route: APIRoute) -> type[BaseModel]:
    (model,) = [
        hint
        for name, hint in get_type_hints(route.endpoint).items()
        if name != "return" and inspect.isclass(hint) and issubclass(hint, BaseModel)
    ]
    return model


def _sample(slug: str, model: type[BaseModel], field: str) -> Any:
    """A value the request model and the handler take for a body field."""
    annotation = model.model_fields[field].annotation
    if get_origin(annotation) is Literal:
        return get_args(annotation)[0]
    if annotation is bool:
        return True
    if int in (annotation, *get_args(annotation)):
        return {"rule_number": 10, "pool_number": 20}[field]
    if field == "interface":
        return INTERFACE_NAMES.get(slug, "eth0")
    return {"device": "ttyS0"}.get(field, f"T-{field}")


def _list_model(model: type[BaseModel], field: str) -> type[BaseModel]:
    (item,) = get_args(model.model_fields[field].annotation)
    return item


def _request(slug: str, vocabulary: Dict[str, Any], row: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """The request the vocabulary describes for one op, and the argument each parameter must get."""
    model = _body_model(BATCH_ROUTES[slug])
    group, _, tail = row["operations_field"].rpartition("[].")
    assert tail == "operations", row
    holder = _list_model(model, group) if group else model
    places: Dict[str, Tuple[type[BaseModel], Dict[str, Any]]] = {
        "": (model, {}),
        "operations": (_list_model(holder, "operations"), {"op": row["op"]}),
    }
    if group:
        places[group] = (holder, {})

    arguments: Dict[str, Any] = {}
    for name, path in row["body_args"].items():
        # A group other than the op's own is a KeyError.
        where, _, field = path.rpartition("[].")
        place_model, place = places[where]
        arguments[name] = place[field] = _sample(slug, place_model, field)

    values = [f"v{index}" for index in range(len(row["value_args"]))]
    if len(values) > 1:
        separator = vocabulary["value_separator"]
        values[-1] += f"{separator}x"  # the last value keeps the separator
        places["operations"][1]["value"] = separator.join(values)
    elif values:
        places["operations"][1]["value"] = values[0]
    arguments.update(zip(row["value_args"], values))

    body = places[""][1]
    body.update(row["body_values"])
    if group:
        body[group] = [{**places[group][1], "operations": [places["operations"][1]]}]
    else:
        body["operations"] = [places["operations"][1]]
    # A field the model wants from every request, whether the op takes it or not (the OpenAPI schema says so).
    for name, info in model.model_fields.items():
        if info.is_required() and name not in body:
            body[name] = _sample(slug, model, name)
    return body, arguments


class _Service:
    config = SimpleNamespace(verify=False)

    def __init__(self, version: str) -> None:
        self.version = version

    def get_version(self) -> str:
        return self.version

    def get_full_config(self, refresh: bool = False) -> Dict[str, Any]:
        # The system handler looks a location delete up on the device.
        return {"system": {"config-management": {"commit-archive": {"location": "v0"}}}}

    def execute_batch(self, _builder: Any) -> SimpleNamespace:
        return SimpleNamespace(status=200, error=None, result=None)


def _record_ops(monkeypatch: pytest.MonkeyPatch, builder_cls: type) -> List[Tuple[str, Dict[str, Any]]]:
    """Replace every op method of the builder by one with its signature that only notes the call."""
    calls: List[Tuple[str, Dict[str, Any]]] = []

    def recorder(name: str, method: Any) -> Any:
        signature = inspect.signature(method)

        @functools.wraps(method)
        def record(self: Any, *args: Any, **kwargs: Any) -> Any:
            bound = signature.bind(self, *args, **kwargs).arguments
            calls.append((name, {key: value for key, value in bound.items() if key != "self"}))
            return self

        return record

    for name, method in inspect.getmembers(builder_cls, inspect.isfunction):
        if not name.startswith("_") and name not in internal_builder_methods(builder_cls):
            monkeypatch.setattr(builder_cls, name, recorder(name, method))
    return calls


async def _allowed(*_args: Any) -> None:
    return None


def _post(monkeypatch: pytest.MonkeyPatch, slug: str) -> Any:
    """The feature's batch handler, called with a request body, on a stubbed session."""
    route = BATCH_ROUTES[slug]
    module = route.endpoint.__globals__
    monkeypatch.setitem(module, "require_write_permission", _allowed)
    monkeypatch.setitem(module, "get_session_vyos_service", lambda _request: _Service("1.5"))
    model = _body_model(route)

    def post(body: Dict[str, Any]) -> None:
        request = cast(Request, SimpleNamespace(state=SimpleNamespace(), headers={}))
        asyncio.run(route.endpoint(request, model(**body)))

    return post


def test_every_batch_router_is_discoverable():
    served = {
        path.removeprefix("/vyos/").removesuffix("/batch")
        for path, methods in app.openapi()["paths"].items()
        if path.endswith("/batch") and "post" in methods
    }
    assert served == set(BATCH_ROUTES)
    assert served - NOT_A_BUILDER_BATCH == set(_BUILDER_REGISTRY)
    assert set(_BINDINGS) <= set(_BUILDER_REGISTRY)
    features = asyncio.run(list_discoverable_features(cast(Request, None)))["features"]
    assert features == sorted(_BUILDER_REGISTRY)


@pytest.mark.parametrize("feature", sorted(_BUILDER_REGISTRY))
def test_every_listed_op_runs_as_described(monkeypatch, feature):
    """Each op, sent the way the vocabulary says, reaches the builder with every argument in its place."""
    vocabulary = _vocabulary(feature)
    calls = _record_ops(monkeypatch, _BUILDER_REGISTRY[feature])
    post = _post(monkeypatch, feature)
    by_name = {name for name, _, _ in operations._NAMED_OPERATIONS.get(_BUILDER_REGISTRY[feature], list)()}
    rows = [row for row in vocabulary["operations"] if row["op"] not in by_name]
    assert rows
    for row in rows:
        body, arguments = _request(feature, vocabulary, row)
        companion = COMPANIONS.get((feature, row["op"]))
        if companion is not None:
            body["operations"].append(companion)
        calls.clear()
        try:
            post(body)
        except (HTTPException, ValueError, TypeError) as exc:
            pytest.fail(f"{row['op']} {body}: {exc!r}")
        assert len(calls) == (1 if companion is None else 2) and calls[0][0] == row["op"], (row, calls)
        got = calls[0][1]
        assert {name: str(value) for name, value in got.items()} == {
            name: str(value) for name, value in arguments.items()
        }, row


@pytest.mark.parametrize("feature", sorted(_BUILDER_REGISTRY))
def test_vocabulary_lists_every_op_the_dispatch_resolves(feature):
    builder_cls = _BUILDER_REGISTRY[feature]
    rows = _rows(feature)
    functions = dict(inspect.getmembers(builder_cls, inspect.isfunction))
    for name, method in functions.items():
        if name.startswith("_") or name in internal_builder_methods(builder_cls):
            assert name not in rows
        else:
            assert resolve_batch_method(builder_cls, name) is method
            assert rows[name]["args"] == [param for param in inspect.signature(method).parameters if param != "self"]
    for row in rows.values():
        assert row["arg_count"] == len(row["args"])
        assert [param for param in row["args"] if param not in row["body_args"]] == row["value_args"]
    if any("__getattr__" in vars(base) for base in builder_cls.__mro__):
        # Ops resolved by name are listed by a function of their own.
        assert builder_cls in operations._NAMED_OPERATIONS
    else:
        assert set(rows) <= set(functions)


@pytest.mark.parametrize("feature", sorted(_BUILDER_REGISTRY))
def test_subject_field_is_the_one_field_every_op_takes_first(feature):
    body = _vocabulary(feature)
    subject = body["subject_field"]
    assert subject == SUBJECT_FIELDS.get(feature)
    if subject is not None:
        assert [row["op"] for row in body["operations"] if row["body_args"] != {row["args"][0]: subject}] == []


@pytest.mark.parametrize("feature", sorted(_BUILDER_REGISTRY))
def test_separator_is_served_when_an_op_packs_several_values(feature):
    body = _vocabulary(feature)
    packed = [row["op"] for row in body["operations"] if len(row["value_args"]) > 1]
    assert (body["value_separator"] is not None) == bool(packed)


def test_vocabulary_leaves_out_a_builders_internal_methods(monkeypatch):
    def names(feature: str) -> set[str]:
        return {name for name, _, _ in _public_operations(_BUILDER_REGISTRY[feature])}

    assert "restore_rule" not in names("firewall/ipv4")
    assert "restore_rule" not in names("as-path-list")
    assert "reorder_conntrack_rules" not in names("system")

    # The shared denylist alone would list them: the builder's own names are what hides them.
    monkeypatch.setattr(operations, "internal_builder_methods", lambda _builder: INTERNAL_BUILDER_METHODS)
    assert "restore_rule" in names("firewall/ipv4")
    assert "reorder_conntrack_rules" in names("system")


def test_an_unknown_feature_is_a_404():
    with pytest.raises(HTTPException) as exc:
        _vocabulary("no-such-feature")
    assert exc.value.status_code == 404


# ------------------------------------------------------------------ VRF ops resolved by name


def _vrf_protocol_rows() -> List[Dict[str, Any]]:
    rows = [row for row in _vocabulary("vrf")["operations"] if row["op"] not in vars(VrfBatchBuilder)]
    assert len(rows) > 1500
    return rows


def _packed_right(version: str, op: str, parts: List[str]) -> bool:
    """Whether the op takes this many comma parts; the builder may still refuse what they say."""
    try:
        call_comma_batch_op(VrfBatchBuilder(version), op, ",".join(parts))
    except vrf_protocol.ArityError:
        return False
    except ValueError:
        return True
    return True


def test_vrf_protocol_ops_take_the_values_they_list(monkeypatch):
    # It looks at the values before the builder counts them.
    monkeypatch.setattr(vrf_protocol, "_require_vrf_support", lambda *_args: None)
    wrong = []
    for row in _vrf_protocol_rows():
        assert row["value_args"] == row["args"] and row["args"][0] == "vrf_name", row
        parts = ["T1", *(f"v{index}" for index in range(1, len(row["args"])))]
        # An op with nothing but the instance refuses a value; any other one misses its last.
        miscounted = parts[:-1] if len(parts) > 1 else [*parts, "extra"]
        if not _packed_right("1.5", row["op"], parts) or _packed_right("1.5", row["op"], miscounted):
            wrong.append((row["op"], row["args"]))
    assert wrong == []


def test_vrf_lists_the_protocol_ops_some_version_takes():
    listed = {row["op"] for row in _vrf_protocol_rows()}
    names = set(LEGACY_OPS)
    for proto, builder in vrf_protocol.PROTOCOL_BUILDERS.items():
        names |= {f"set_vrf_{proto}", f"delete_vrf_{proto}"}
        names |= {
            f"{verb}_vrf_{proto}_{rest}"
            for verb, _, rest in (name.partition("_") for name in vars(builder))
            if verb in ("set", "delete")
        }
    refused = set()
    for name in names:
        resolve_batch_method(VrfBatchBuilder("1.5"), name)
        messages = []
        for version in ("1.4", "1.5"):
            try:
                getattr(VrfBatchBuilder(version), name)("T1", "ipv4-unicast,x")
            except ValueError as exc:
                messages.append(str(exc))
        if len(messages) == 2 and all(message.endswith("is not supported in a VRF") for message in messages):
            refused.add(name)
    assert {"set_vrf_ospf_mpls_te_enable", "delete_vrf_bgp_parameters_input_queue_limit"} <= refused
    assert "delete_vrf_ospf_mpls_te_enable" in listed
    assert listed == names - refused


def test_vrf_protocol_parameters_have_names():
    """The names are all a client has to tell what each comma part is."""
    assert [row["op"] for row in _vrf_protocol_rows() if any(re.fullmatch(r"a\d", name) for name in row["args"])] == []
    rows = _rows("vrf")
    assert rows["set_vrf_dhcp_static_mapping_option"]["args"] == [
        "vrf_name", "network_name", "subnet", "mapping_name", "option", "value",
    ]
    # Runs the global set with a placeholder and deletes the node, so it takes no secret.
    assert rows["delete_vrf_dhcp_ddns_tsig_key_secret"]["args"] == ["vrf_name", "name"]
    assert rows["set_vrf_ospf"]["args"] == ["vrf_name"]


# ------------------------------------------------------------------ the answer itself, one feature per shape


@pytest.mark.parametrize(
    ("feature", "separator", "op", "body_args", "value_args", "body_values", "operations_field"),
    [
        ("ospf", ",", "set_interface_authentication_md5_key_id_md5_key", {}, ["iface", "key_id", "value"], {}, "operations"),
        ("dhcp-server", "|", "set_subnet_range_start",
         {"network_name": "network_name", "subnet": "subnet"}, ["range_id", "start"], {}, "operations"),
        ("dhcp-server", "|", "set_listen_address", {}, ["address"], {}, "operations"),
        ("firewall/zones", ":", "set_zone_from_firewall_name",
         {"zone_name": "zone_name"}, ["from_zone", "ruleset"], {}, "operations"),
        ("firewall/ipv4", None, "set_rule_ttl_eq",
         {"chain": "chain", "rule_number": "rule_number", "is_custom": "is_custom_chain"}, ["value"], {}, "operations"),
        ("nat", "|", "set_cgnat_pool_external_range_seq",
         {"pool_name": "item_name"}, ["ip_range", "seq"], {"nat_type": "cgnat"}, "operations"),
        # The pool a rule draws from is not the item the op edits.
        ("nat", "|", "set_cgnat_rule_source_pool",
         {"rule_number": "rule_number"}, ["pool_name"], {"nat_type": "cgnat"}, "operations"),
        ("nat", "|", "set_source_rule", {"rule_number": "rule_number"}, [], {"nat_type": "source"}, "operations"),
        ("nat66", ":", "set_destination_rule_source_group",
         {"rule_number": "rule_number"}, ["group_type", "value"], {"rule_type": "destination"}, "operations"),
        ("igmp-proxy", None, "delete_igmp_proxy", {}, [], {}, "groups[].operations"),
        ("console-server", None, "delete_console_server", {}, [], {}, "operations"),
    ],
)
def test_described_shapes(feature, separator, op, body_args, value_args, body_values, operations_field):
    body = _vocabulary(feature)
    assert body["value_separator"] == separator
    row = _rows(feature)[op]
    assert row["body_args"] == body_args
    assert row["value_args"] == value_args
    assert row["body_values"] == body_values
    assert row["operations_field"] == operations_field


def test_wireguard_peer_ops_go_in_the_peers_list():
    rows = _rows("vpn/wireguard").values()
    peer = [row for row in rows if "peer" in row["args"]]
    assert peer and len(peer) < len(rows)
    for row in rows:
        own = "peer" in row["args"]
        assert row["operations_field"] == ("peers[].operations" if own else "operations")
        assert row["body_args"].get("peer") == ("peers[].peer" if own else None)
