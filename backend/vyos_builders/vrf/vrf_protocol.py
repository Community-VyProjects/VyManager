"""Reuse global feature builders under a VRF path prefix.

VRF configuration is the same command tree as the global feature, with
``vrf name <vrf>`` in front. For ``FEATURE_BUILDERS`` the global builder runs
on a ``PathPrefixMapper`` that applies the prefix. For ``PROTOCOL_BUILDERS``
the global builder builds the global path and ``run_vrf_protocol_op`` puts
the prefix in front. Version differences stay on the feature mapper.
"""

from __future__ import annotations

import inspect
from typing import Any, Callable, Dict, List, Optional, Tuple

from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_builders.dhcp_server.dhcp_server_batch_builder import DHCPServerBatchBuilder
from vyos_builders.dhcpv6_server.dhcpv6_server_batch_builder import DHCPv6ServerBatchBuilder
from vyos_builders.failover.failover_batch_builder import FailoverBatchBuilder
from vyos_builders.isis.isis_batch_builder import IsisBatchBuilder
from vyos_builders.ospf.ospf_batch_builder import OspfBatchBuilder
from vyos_builders.ospfv3.ospfv3_batch_builder import Ospfv3BatchBuilder
from vyos_builders.rpki.rpki_batch_builder import RpkiBatchBuilder
from vyos_builders.static_routes.static_routes_batch_builder import StaticRoutesBatchBuilder
from vyos_builders.vrf.feature_modes import DIRECT, DROP
from vyos_mappers.feature_leaves import (
    DhcpExtraLeaves,
    Dhcpv6ExtraLeaves,
    FailoverExtraLeaves,
    RpkiExtraLeaves,
    StaticExtraLeaves,
)
from vyos_mappers.path_prefix import PathPrefixMapper

# Longest name first so "ospfv3" is not parsed as "ospf" and "dhcpv6" is not "dhcp".
PROTOCOL_BUILDERS = {
    "ospfv3": Ospfv3BatchBuilder,
    "ospf": OspfBatchBuilder,
    "isis": IsisBatchBuilder,
    "bgp": BgpBatchBuilder,
}
# Service and static trees. Root set exists only where the VRF UI enables the
# feature node itself. Delete of the feature root exists for every entry.
FEATURE_BUILDERS = {
    "dhcpv6": DHCPv6ServerBatchBuilder,
    "dhcp": DHCPServerBatchBuilder,
    "static": StaticRoutesBatchBuilder,
    "failover": FailoverBatchBuilder,
    "rpki": RpkiBatchBuilder,
}
_ALL_BUILDERS = {**FEATURE_BUILDERS, **PROTOCOL_BUILDERS}
# Global builder sets FRR refuses below a VRF: per protocol, the capability
# flag that hides them and their op suffixes. IS-IS on both labs: "LDP-Sync
# only runs on Default VRF" (the interface ldp-sync leaves do commit). The
# deletes stay, since the node is in the VRF template tree.
# BGP on both labs: advertise-all-vni below a VRF is refused ("Please
# unconfigure EVPN in VRF default" on 1.5, the commit fails on 1.4).
DEFAULT_VRF_ONLY: Dict[str, Dict[str, Tuple[str, ...]]] = {
    "isis": {"ldp_sync": ("ldp_sync", "ldp_sync_holddown")},
    "bgp": {"l2vpn_evpn_advertise_all_vni": ("af_l2vpn_evpn_advertise_all_vni",)},
}
# Global builder leaves the VRF template tree does not have: per protocol,
# the capability flag that hides them and their op suffixes. Sets and
# deletes are both refused. BGP on 1.5: the global tree has parameters
# input-queue-limit and output-queue-limit, `vrf name <v> protocols bgp`
# has neither (1.4 has them in neither tree).
NOT_IN_VRF_TREE: Dict[str, Dict[str, Tuple[str, ...]]] = {
    "bgp": {
        "input_queue_limit": ("parameters_input_queue_limit",),
        "output_queue_limit": ("parameters_output_queue_limit",),
    },
}
# Global builder sets one VyOS version refuses below a VRF only: per
# protocol and version, the capability list emptied below a VRF and the set
# op suffixes it covers. The deletes stay. BGP on 1.4: `redistribute table`
# under `vrf name <v> protocols bgp` fails the commit while the same leaf
# under `protocols bgp` commits (1.5 takes both).
DEFAULT_VRF_ONLY_BY_VERSION: Dict[str, Dict[str, Dict[str, Tuple[str, ...]]]] = {
    "bgp": {
        "1.4": {
            "redistribute_table_afis": (
                "af_redistribute_table",
                "af_redistribute_table_metric",
                "af_redistribute_table_route_map",
            ),
        },
    },
}
_PROTO_KEYS = tuple(sorted(_ALL_BUILDERS, key=len, reverse=True))


def _version_key(version: str) -> str:
    """'1.4.3' -> '1.4' (the key DEFAULT_VRF_ONLY_BY_VERSION uses)."""
    return ".".join(str(version).split(".")[:2])


def vrf_protocol_capabilities(proto: str, version: str) -> Dict[str, Any]:
    """The global builder's capabilities as they hold below a VRF."""
    capabilities = PROTOCOL_BUILDERS[proto](version).get_capabilities()
    for flag in (*DEFAULT_VRF_ONLY.get(proto, {}), *NOT_IN_VRF_TREE.get(proto, {})):
        capabilities["features"][flag] = {**capabilities["features"][flag], "supported": False}
    for key in DEFAULT_VRF_ONLY_BY_VERSION.get(proto, {}).get(_version_key(version), {}):
        capabilities[key] = []
    return capabilities


def _require_vrf_support(verb: str, proto: str, suffix: str, version: str) -> None:
    refused = {**NOT_IN_VRF_TREE.get(proto, {})}
    if verb == "set":
        refused.update(DEFAULT_VRF_ONLY.get(proto, {}))
        refused.update(DEFAULT_VRF_ONLY_BY_VERSION.get(proto, {}).get(_version_key(version), {}))
    for flag, suffixes in refused.items():
        if suffix in suffixes:
            raise ValueError(f"{proto} {flag.removesuffix('_afis').replace('_', '-')} is not supported in a VRF")


def vrf_protocol_op_exists(owner: Any, verb: str, proto: str, suffix: Optional[str]) -> bool:
    if proto in FEATURE_BUILDERS:
        return _feature_op_exists(owner, verb, proto, suffix)
    if suffix is None:
        return True
    inner_cls = PROTOCOL_BUILDERS[proto]
    if hasattr(inner_cls, f"{verb}_{suffix}"):
        return True
    mapper = owner.mappers.get(f"vrf_{proto}")
    if mapper is None:
        return False
    if _versioned_path_node(mapper, proto, suffix) is not None:
        # Exists so dispatch reaches require_node and a version without the
        # node gets its ValueError, not an unknown-op error.
        return True
    return any(hasattr(mapper, candidate) for candidate in _mapper_getter_names(proto, suffix))


def _mapper_getter_names(proto: str, suffix: str) -> Tuple[str, ...]:
    """VRF mapper path methods an op may resolve to, in lookup order.

    Both verbs take the set path. A delete that omits the leaf value falls
    back to ``_parent_node_delete_path``; there are no separate delete
    getters, so no op name resolves to one.
    """
    return (f"get_{proto}_{suffix}", f"get_{suffix}")


def _versioned_path_node(mapper: Any, proto: str, suffix: str) -> Optional[str]:
    """Version-only node the VRF mapper path of this op sits under, if any.

    A VRF protocol mapper with version-only paths lists them behind
    ``path_node``; the other VRF protocol mappers have none.
    """
    path_node = getattr(mapper, "path_node", None)
    if path_node is None:
        return None
    # The same set-path names _mapper_path looks up.
    return path_node(f"get_{proto}_{suffix}") or path_node(f"get_{suffix}")


def parse_vrf_protocol_op(name: str) -> Optional[Tuple[str, str, Optional[str]]]:
    """Return (verb, proto, suffix) for set/delete_vrf_<proto>[_suffix]."""
    for verb in ("set", "delete"):
        prefix = f"{verb}_vrf_"
        if not name.startswith(prefix):
            continue
        rest = name[len(prefix) :]
        for proto in _PROTO_KEYS:
            if rest == proto:
                return verb, proto, None
            tagged = proto + "_"
            if rest.startswith(tagged):
                return verb, proto, rest[len(tagged) :]
    return None


class ArityError(ValueError):
    """Packed value does not match the global builder method's arity."""


def _split_value(value: Optional[str], count: int) -> List[str]:
    """Split a packed value into ``count`` parts; none may be empty.

    The VRF builder names the op in front of the message.
    """
    if not value:
        raise ArityError("requires a value")
    parts = [value] if count == 1 else value.split(",", count - 1)
    if len(parts) != count:
        raise ArityError(f"expects {count} comma-separated value(s), got {len(parts)}")
    if not all(parts):
        raise ArityError("has an empty comma-separated value")
    return parts


def _call_with_packed_value(method: Callable[..., Any], value: Optional[str]) -> None:
    params = [p for p in inspect.signature(method).parameters if p != "self"]
    if not params:
        if value is not None:
            # Dropping it would run a wider op than the one asked for.
            raise ArityError("takes no value")
        method()
        return
    method(*_split_value(value, len(params)))


def _mapper_path(
    mapper: Any,
    proto: str,
    suffix: str,
    vrf_name: str,
    value: Optional[str],
    verb: str,
) -> Optional[List[str]]:
    for candidate in _mapper_getter_names(proto, suffix):
        getter = getattr(mapper, candidate, None)
        if getter is None:
            continue
        params = [p for p in inspect.signature(getter).parameters if p != "self"]
        extra = max(len(params) - 1, 0)
        if extra == 0:
            if value:
                continue
            return getter(vrf_name)
        if not value:
            continue
        parts = [value] if extra == 1 else value.split(",", extra - 1)
        if len(parts) != extra or not all(parts):
            continue
        return getter(vrf_name, *parts)
    if verb == "delete":
        return _parent_node_delete_path(mapper, proto, suffix, vrf_name, value)
    return None


def _parent_node_delete_path(
    mapper: Any,
    proto: str,
    suffix: str,
    vrf_name: str,
    value: Optional[str],
) -> Optional[List[str]]:
    """UI number/select clear omits the leaf. Drop the last SET-path element.

    Only when the omitted argument is the leaf value (the getter's last
    parameter is ``value``). An omitted level, family or protocol is a node
    name: dropping it would widen the delete to its parent.
    """
    getter = getattr(mapper, f"get_{proto}_{suffix}", None) or getattr(
        mapper, f"get_{suffix}", None
    )
    if getter is None:
        return None
    params = [p for p in inspect.signature(getter).parameters if p != "self"]
    extra = max(len(params) - 1, 0)
    if extra < 1 or params[-1] != "value":
        return None
    dummy = "_"
    try:
        if extra == 1:
            path = getter(vrf_name, dummy)
        else:
            if not value:
                return None
            need = extra - 1
            tokens = [value] if need == 1 else value.split(",", need - 1)
            if len(tokens) != need or not all(tokens):
                return None
            path = getter(vrf_name, *tokens, dummy)
    except TypeError:
        return None
    if not path or path[-1] != dummy:
        # The omitted value is not the last element (a level in the middle
        # of the path), so dropping it would send the dummy to the device.
        return None
    return path[:-1]


def _alias(proto: str, suffix: str) -> str:
    """Map one VRF suffix onto one global builder method name."""
    if proto == "static":
        if suffix.startswith("route6"):
            return "ipv6_route" + suffix[len("route6") :]
        if suffix == "route" or suffix.startswith("route_"):
            return "ipv4_" + suffix
    elif proto == "failover" and suffix.startswith("route_"):
        return suffix[len("route_") :]
    elif proto == "dhcp":
        if suffix == "disable":
            return "global_disable"
        if suffix == "subnet_lease_default":
            return "subnet_lease"
        if suffix.startswith("ha_"):
            return "failover_" + suffix[len("ha_") :]
    elif proto == "dhcpv6":
        if suffix == "subnet_vendor_option_cisco_tftp_server":
            return "subnet_cisco_tftp_server"
        if suffix == "subnet_lease_time_default":
            return "subnet_lease_default"
        if suffix == "subnet_lease_time_minimum":
            return "subnet_lease_minimum"
        if suffix == "subnet_lease_time_maximum":
            return "subnet_lease_maximum"
        if suffix.startswith("subnet_static_mapping"):
            return suffix[len("subnet_") :]
        if suffix.startswith("subnet_option_"):
            # The global subnet option ops carry no ``option_`` in the name.
            return "subnet_" + suffix[len("subnet_option_") :]
        if suffix.startswith("shared_network_"):
            return "network_" + suffix[len("shared_network_") :]
    return suffix


_LEAF_CLASSES = {
    "static": StaticExtraLeaves,
    "failover": FailoverExtraLeaves,
    "dhcp": DhcpExtraLeaves,
    "dhcpv6": Dhcpv6ExtraLeaves,
    "rpki": RpkiExtraLeaves,
}


def _mode_key(proto: str, verb: str, suffix: Optional[str]) -> str:
    return f"{proto}:{verb}:{suffix or ''}"


def _leaf_name(verb: str, suffix: Optional[str]) -> str:
    if suffix is None:
        return "get_root" if verb == "set" else "get_root_delete"
    return f"get_{suffix}" if verb == "set" else f"get_{suffix}_delete"


def _feature_mapper_cls(proto: str):
    if proto == "dhcp":
        from vyos_mappers.dhcp_server.dhcp_server import DHCPServerMapper
        return DHCPServerMapper
    if proto == "dhcpv6":
        from vyos_mappers.dhcpv6_server.dhcpv6_server import DHCPv6ServerMapper
        return DHCPv6ServerMapper
    if proto == "static":
        from vyos_mappers.static_routes.static_routes import StaticRoutesMapper
        return StaticRoutesMapper
    if proto == "rpki":
        from vyos_mappers.rpki.rpki import RpkiMapper
        return RpkiMapper
    from vyos_mappers.failover.failover import FailoverMapper
    return FailoverMapper


def _feature_op_exists(owner: Any, verb: str, proto: str, suffix: Optional[str]) -> bool:
    from .legacy_ops import LEGACY_OPS
    name = f"{verb}_vrf_{proto}" if not suffix else f"{verb}_vrf_{proto}_{suffix}"
    return name in LEGACY_OPS


def _install_prefix(inner: Any, prefix: List[str]) -> None:
    if getattr(inner, "mapper_key", None) and getattr(inner, "mappers", None) is not None:
        key = inner.mapper_key
        inner.mappers[key] = PathPrefixMapper(inner.mappers[key], prefix)
        return
    if hasattr(inner, "m"):
        inner.m = PathPrefixMapper(inner.m, prefix)


def _queue(owner: Any, inner: Any) -> Any:
    for op in inner.get_operations():
        owner._operations.append({"op": op["op"], "path": list(op.get("path") or [])})
    return owner


def _call_aliased(inner: Any, verb: str, proto: str, suffix: str, value: Optional[str]) -> None:
    method = getattr(inner, f"{verb}_{_alias(proto, suffix)}")
    _call_with_packed_value(method, value)


def _emit_leaf(
    inner: Any,
    proto: str,
    verb: str,
    suffix: Optional[str],
    vrf_name: str,
    value: Optional[str],
) -> bool:
    """Queue one leaf the global builder does not expose.

    PathPrefixMapper adds the VRF prefix. The feature builder then records
    that path with add_set or add_delete.
    """
    gname = _leaf_name(verb, suffix)
    raw = getattr(_LEAF_CLASSES[proto], gname, None)
    if raw is None:
        raw = getattr(_feature_mapper_cls(proto), gname, None)
    if raw is None:
        return False
    params = [p for p in inspect.signature(raw).parameters if p != "self"]
    if not params and value is not None:
        raise ArityError("takes no value")
    args = tuple(_split_value(value, len(params))) if params else ()
    wrapped = inner.mappers[inner.mapper_key] if getattr(inner, "mappers", None) else inner.m
    if not hasattr(wrapped, gname):
        wrapped = PathPrefixMapper(_LEAF_CLASSES[proto](), ["vrf", "name", vrf_name])
    path = getattr(wrapped, gname)(*args)
    if verb == "set":
        inner.add_set(path)
    else:
        inner.add_delete(path)
    return True


def _drop_set_leaf(inner: Any, proto: str, suffix: str, value: Optional[str]) -> None:
    method = getattr(inner, f"set_{_alias(proto, suffix)}")
    params = [p for p in inspect.signature(method).parameters if p != "self"]
    tokens = _split_value(value, len(params) - 1) if len(params) > 1 else []
    method(*tokens, "_")
    ops = inner.get_operations()
    inner._operations.clear()
    for op in ops:
        inner.add_delete(op["path"][:-1])


def _run_feature_op(
    owner: Any,
    verb: str,
    proto: str,
    suffix: Optional[str],
    vrf_name: str,
    value: Optional[str],
) -> Any:
    owner.mappers["vrf"].require_feature(proto)
    inner = FEATURE_BUILDERS[proto](owner.version)
    _install_prefix(inner, ["vrf", "name", vrf_name])
    key = _mode_key(proto, verb, suffix)
    if suffix and key in DIRECT:
        _call_aliased(inner, verb, proto, suffix, value)
        return _queue(owner, inner)
    if suffix and key in DROP:
        _drop_set_leaf(inner, proto, suffix, value)
        return _queue(owner, inner)
    if suffix:
        method = getattr(inner, f"{verb}_{_alias(proto, suffix)}", None)
        if method is not None:
            _call_with_packed_value(method, value)
            return _queue(owner, inner)
    if not _emit_leaf(inner, proto, verb, suffix, vrf_name, value):
        raise AttributeError(f"{verb}_vrf_{proto}" + (f"_{suffix}" if suffix else ""))
    return _queue(owner, inner)


def run_vrf_protocol_op(
    owner: Any,
    verb: str,
    proto: str,
    suffix: Optional[str],
    vrf_name: str,
    value: Optional[str] = None,
) -> Any:
    """Queue one VRF-prefixed feature op onto ``owner``."""
    if value == "":
        # A blank value would end the path in '' or, on the delete
        # fallthrough below, widen it to the parent node.
        raise ArityError("requires a value")
    if proto in FEATURE_BUILDERS:
        return _run_feature_op(owner, verb, proto, suffix, vrf_name, value)

    prefix = ["vrf", "name", vrf_name]
    mapper = owner.mappers.get(f"vrf_{proto}")
    if suffix is None:
        if value is not None:
            raise ArityError("takes no value")
        path = prefix + ["protocols", proto]
        return owner.add_set(path) if verb == "set" else owner.add_delete(path)

    _require_vrf_support(verb, proto, suffix, owner.version)
    inner = PROTOCOL_BUILDERS[proto](owner.version)
    inner_name = f"{verb}_{suffix}"
    method = getattr(inner, inner_name, None)
    # The op exists but its packed value fits no path.
    misfit = False
    if method is not None:
        try:
            _call_with_packed_value(method, value)
        except (TypeError, ArityError):
            if verb != "delete" or mapper is None:
                raise
            # A delete that does not fit the global method's arity (usually
            # the leaf value is omitted) falls through to the mapper path.
            misfit = True
        else:
            for op in inner.get_operations():
                path = op.get("path") or []
                owner._operations.append({"op": op["op"], "path": prefix + list(path)})
            return owner

    if mapper is not None:
        node = _versioned_path_node(mapper, proto, suffix)
        if node is not None:
            mapper.require_node(node)
        path = _mapper_path(mapper, proto, suffix, vrf_name, value, verb)
        if path is not None:
            return owner.add_set(path) if verb == "set" else owner.add_delete(path)
        if any(hasattr(mapper, candidate) for candidate in _mapper_getter_names(proto, suffix)):
            misfit = True

    if misfit:
        raise ArityError("has the wrong number of comma-separated values")
    raise AttributeError(inner_name)
