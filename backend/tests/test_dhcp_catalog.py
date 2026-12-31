"""DHCP catalog paths and version gates."""

import json
import re
from pathlib import Path

import pytest
from fastapi import HTTPException

from batch_dispatch import call_comma_batch_op
from vyos_builders.dhcp_server.dhcp_server_batch_builder import DHCPServerBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_mappers.dhcp_server.dhcp_server_versions import get_dhcp_server_mapper
from vyos_mappers.dhcp_server.dhcp_server_catalog import LEAVES, parse_scope
from vyos_mappers.system.time_zones import TIME_ZONES


def test_ignore_client_id_is_15_only_and_not_under_option():
    mapper = get_dhcp_server_mapper("1.5")
    path = mapper.catalog_set(
        "subnet", "ignore-client-id", ("LAN", "192.168.9.0/24")
    )
    assert path == [
        "service", "dhcp-server", "shared-network-name", "LAN",
        "subnet", "192.168.9.0/24", "ignore-client-id",
    ]
    assert "option" not in path
    with pytest.raises(ValueError, match="not supported"):
        get_dhcp_server_mapper("1.4").catalog_set("subnet", "ignore-client-id", ("LAN", "192.168.9.0/24"))
    with pytest.raises(ValueError, match="not supported"):
        get_dhcp_server_mapper("1.4").catalog_delete("subnet", "ignore-client-id", ("LAN", "192.168.9.0/24"))


def test_bootfile_size_path_differs_by_version():
    v14 = get_dhcp_server_mapper("1.4").catalog_set(
        "subnet", "bootfile-size", ("LAN", "192.168.1.0/24"), ("4",)
    )
    v15 = get_dhcp_server_mapper("1.5").catalog_set(
        "subnet", "bootfile-size", ("LAN", "192.168.1.0/24"), ("4",)
    )
    assert v14[-2:] == ["bootfile-size", "4"]
    assert "option" not in v14
    assert v15[-3:] == ["option", "bootfile-size", "4"]


def test_static_route_includes_next_hop():
    path = get_dhcp_server_mapper("1.5").catalog_set(
        "subnet",
        "static-route",
        ("LAN", "192.168.1.0/24"),
        ("10.0.0.0/24", "192.0.2.1"),
    )
    assert path[-4:] == ["static-route", "10.0.0.0/24", "next-hop", "192.0.2.1"]
    deleted = get_dhcp_server_mapper("1.5").catalog_delete(
        "subnet", "static-route", ("LAN", "192.168.1.0/24"), ("10.0.0.0/24",)
    )
    assert deleted[-2:] == ["static-route", "10.0.0.0/24"]


def test_client_class_rejected_on_14():
    builder = DHCPServerBatchBuilder("1.4")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_client_class("LAN")
    with pytest.raises(ValueError, match="not supported"):
        builder.delete_client_class("LAN")
    assert not hasattr(get_dhcp_server_mapper("1.4"), "get_client_class")
    path = get_dhcp_server_mapper("1.5").get_client_class_circuit_id("LAN", "ge-0")
    assert path[-2:] == ["circuit-id", "ge-0"]


def test_capabilities_hide_15_only_leaf_on_14():
    cat14 = DHCPServerBatchBuilder("1.4").get_capabilities()["catalog"]["subnet"]
    cat15 = DHCPServerBatchBuilder("1.5").get_capabilities()["catalog"]["subnet"]
    tokens14 = {item["token"] for item in cat14}
    tokens15 = {item["token"] for item in cat15}
    assert "ignore-client-id" not in tokens14
    assert "ignore-client-id" in tokens15
    assert "name-server" not in tokens15
    assert DHCPServerBatchBuilder("1.4").get_capabilities()["fields"]["client_class"]["supported"] is False
    assert DHCPServerBatchBuilder("1.5").get_capabilities()["fields"]["client_class"]["supported"] is True


def test_builder_emits_ignore_client_id():
    builder = DHCPServerBatchBuilder("1.5")
    builder.set_subnet_catalog("LAN", "192.168.9.0/24", "ignore-client-id")
    ops = builder.get_operations()
    assert ops == [{
        "op": "set",
        "path": [
            "service", "dhcp-server", "shared-network-name", "LAN",
            "subnet", "192.168.9.0/24", "ignore-client-id",
        ],
    }]


def test_parse_scope_reads_flag_and_route():
    parsed = parse_scope(
        {
            "ignore-client-id": {},
            "option": {
                "static-route": {"10.0.0.0/24": {"next-hop": "192.0.2.1"}},
                "bootfile-size": "4",
            },
        },
        "1.5",
        "subnet",
    )
    assert parsed["ignore-client-id"] is True
    assert parsed["bootfile-size"] == "4"
    assert parsed["static-route"] == [{"prefix": "10.0.0.0/24", "next_hop": "192.0.2.1"}]
    assert parsed["ip-forwarding"] is False


def test_pipe_in_catalog_value_is_rejected_not_truncated():
    mapper = get_dhcp_server_mapper("1.5")
    with pytest.raises(ValueError, match="cannot contain"):
        mapper.catalog_set(
            "subnet", "bootfile-name", ("LAN", "192.168.1.0/24"), ("pxe|linux",)
        )
    with pytest.raises(ValueError, match="cannot contain"):
        mapper.catalog_delete(
            "subnet", "pop-server", ("LAN", "192.168.1.0/24"), ("192.0.2.1|extra",)
        )


RELAY_OPS = [
    (op.format(leaf=leaf), builder, args, leaf.replace("_", "-"))
    for leaf in ("circuit_id", "remote_id")
    for op, builder, args in [
        ("set_client_class_{leaf}", DHCPServerBatchBuilder, "LAN"),
        ("set_vrf_dhcp_client_class_relay_agent_information_{leaf}", VrfBatchBuilder, "T-V,LAN"),
    ]
]


def _relay_value(op, builder_cls, args, value):
    builder = builder_cls("1.5")
    if builder_cls is VrfBatchBuilder:
        call_comma_batch_op(builder, op, f"{args},{value}")
    else:
        getattr(builder, op)(args, value)
    return builder.get_operations()[-1]["path"][-1]


@pytest.mark.parametrize("op, builder_cls, args, leaf", RELAY_OPS, ids=[row[0] for row in RELAY_OPS])
def test_client_class_relay_value_is_what_the_lab_takes(op, builder_cls, args, leaf):
    """Lab-committed on 1.5, global and below a VRF."""
    for value in ("ge-0", "0xAB", "0xabc", "0Xzz", "ge 0/1", "a|b", "a,b"):
        assert _relay_value(op, builder_cls, args, value) == value
    for value in ("0x", "0xZZ", "0xAG"):
        with pytest.raises(ValueError, match=f"^{leaf} must be hexadecimal after 0x$"):
            _relay_value(op, builder_cls, args, value)
    for value in ("a'b", 'a"b'):
        with pytest.raises(ValueError, match=f"^{leaf} must not contain a quote character$"):
            _relay_value(op, builder_cls, args, value)
    with pytest.raises(ValueError, match=f"^{leaf} requires a value$"):
        _relay_value(op, builder_cls, args, " ")


@pytest.mark.parametrize("leaf", ["circuit_id", "remote_id"])
def test_vrf_client_class_relay_ops_check_the_class_name(leaf):
    op = f"vrf_dhcp_client_class_relay_agent_information_{leaf}"
    base = ["vrf", "name", "T-V", "service", "dhcp-server", "client-class", "LAN", "relay-agent-information"]
    builder = VrfBatchBuilder("1.5")
    call_comma_batch_op(builder, f"delete_{op}", "T-V,LAN")
    assert builder.get_operations()[-1]["path"] == [*base, leaf.replace("_", "-")]
    for name in ("a b", "a'b"):
        for verb, value in (("set", f"T-V,{name},ge"), ("delete", f"T-V,{name}")):
            with pytest.raises(ValueError, match="client-class name must start with"):
                call_comma_batch_op(VrfBatchBuilder("1.5"), f"{verb}_{op}", value)


def test_split_packed_value_keeps_extra_pipes_on_the_last_arg():
    from routers.dhcp_server.dhcp_server import split_packed_value

    assert split_packed_value("ge-0|extra", 1) == ["ge-0|extra"]
    assert split_packed_value("LAN|ge-0|extra", 2) == ["LAN", "ge-0|extra"]
    assert split_packed_value("a|b", 2) == ["a", "b"]


@pytest.mark.parametrize(
    "scope,token,anchors,value",
    [
        ("subnet", "subnet-parameters", ("LAN", "192.168.1.0/24"), "ping-check"),
        ("shared-network", "shared-network-parameters", ("LAN",), "authoritative"),
        ("static-mapping", "static-mapping-parameters", ("LAN", "192.168.1.0/24", "host1"), "duid"),
        ("global", "global-parameters", (), "hostfile-update"),
    ],
)
def test_14_only_parameter_leaf_raises_on_15(scope, token, anchors, value):
    mapper = get_dhcp_server_mapper("1.5")
    with pytest.raises(ValueError, match="not supported"):
        mapper.catalog_set(scope, token, anchors, (value,))
    with pytest.raises(ValueError, match="not supported"):
        mapper.catalog_delete(scope, token, anchors)


def test_range_and_mapping_catalog_ops_include_child_id():
    builder = DHCPServerBatchBuilder("1.5")
    builder.set_range_catalog("LAN", "192.168.1.0/24", "0", "bootfile-size", "4")
    builder.delete_range_catalog("LAN", "192.168.1.0/24", "0", "pop-server", "192.0.2.1")
    builder.set_mapping_catalog("LAN", "192.168.1.0/24", "host1", "bootfile-name", "pxelinux.0")
    builder.delete_mapping_catalog("LAN", "192.168.1.0/24", "host1", "static-route", "10.0.0.0/24")
    ops = builder.get_operations()
    assert ops[0]["op"] == "set"
    assert ops[0]["path"][-5:] == ["range", "0", "option", "bootfile-size", "4"]
    assert ops[1]["op"] == "delete"
    assert ops[1]["path"][-4:] == ["0", "option", "pop-server", "192.0.2.1"]
    assert ops[2]["path"][-5:-1] == ["static-mapping", "host1", "option", "bootfile-name"]
    assert ops[2]["path"][-1] == "pxelinux.0"
    assert ops[3]["op"] == "delete"
    assert ops[3]["path"][-3:] == ["option", "static-route", "10.0.0.0/24"]


def test_a_range_option_needs_the_range():
    builder = DHCPServerBatchBuilder("1.5")
    with pytest.raises(ValueError, match="requires an id"):
        builder.set_range_catalog("LAN", "192.168.1.0/24", " ", "bootfile-size", "4")


def test_delete_flag_takes_no_packed_value():
    builder = DHCPServerBatchBuilder("1.5")
    with pytest.raises(ValueError, match="wrong number of values"):
        builder.delete_subnet_catalog("LAN", "192.168.9.0/24", "ignore-client-id", "extra")


def test_parse_client_classes_reads_relay_ids():
    from vyos_mappers.dhcp_server.dhcp_server_catalog import parse_client_classes

    parsed = parse_client_classes({
        "client-class": {
            "LAN": {
                "disable": {},
                "relay-agent-information": {
                    "circuit-id": "ge-0",
                    "remote-id": "aa",
                },
            }
        }
    })
    assert parsed == [{
        "name": "LAN",
        "disable": True,
        "circuit_id": "ge-0",
        "remote_id": "aa",
    }]


def test_batch_dispatch_sends_range_catalog_to_the_builder(monkeypatch):
    import asyncio

    from routers.dhcp_server.dhcp_server import DHCPBatchOperation, DHCPBatchRequest, dhcp_batch_configure

    seen = {}

    class _Service:
        def get_version(self):
            return "1.5"

        def execute_batch(self, builder):
            seen["ops"] = builder.get_operations()

            class _Response:
                status = 200
                result = {"ok": True}
                error = None

            return _Response()

    async def _allow(*_args, **_kwargs):
        return None

    monkeypatch.setattr("routers.dhcp_server.dhcp_server.get_session_vyos_service", lambda request: _Service())
    monkeypatch.setattr("routers.dhcp_server.dhcp_server.require_write_permission", _allow)

    request = DHCPBatchRequest(
        network_name="LAN",
        subnet="192.168.1.0/24",
        operations=[
            DHCPBatchOperation(op="set_range_catalog", value="0|bootfile-size|4"),
        ],
    )
    asyncio.run(dhcp_batch_configure(object(), request))  # type: ignore[arg-type]
    assert seen["ops"][0]["path"][-5:] == ["range", "0", "option", "bootfile-size", "4"]


def test_get_config_puts_catalog_and_classes_on_the_response(monkeypatch):
    import asyncio

    from routers.dhcp_server.dhcp_server import get_dhcp_config

    class _Service:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            return {
                "service": {
                    "dhcp-server": {
                        "client-class": {
                            "LAN": {
                                "relay-agent-information": {"circuit-id": "ge-0"},
                            }
                        },
                        "shared-network-name": {
                            "LAN": {
                                "subnet": {
                                    "192.168.9.0/24": {
                                        "ignore-client-id": {},
                                        "range": {
                                            "0": {
                                                "start": "192.168.9.10",
                                                "option": {"bootfile-size": "4"},
                                            }
                                        },
                                    }
                                }
                            }
                        },
                    }
                }
            }

    async def _allow(*_args, **_kwargs):
        return None

    async def _pool(fn, **kwargs):
        return fn(**kwargs)

    monkeypatch.setattr("routers.dhcp_server.dhcp_server.get_session_vyos_service", lambda request: _Service())
    monkeypatch.setattr("routers.dhcp_server.dhcp_server.require_read_permission", _allow)
    monkeypatch.setattr("routers.dhcp_server.dhcp_server.run_in_threadpool", _pool)

    response = asyncio.run(get_dhcp_config(object()))  # type: ignore[arg-type]
    assert response.client_classes[0].name == "LAN"
    assert response.client_classes[0].circuit_id == "ge-0"
    subnet = response.shared_networks[0].subnets[0]
    assert subnet.catalog["ignore-client-id"] is True
    assert subnet.ranges[0].catalog["bootfile-size"] == "4"


CATALOG_RANGES = {
    "bootfile-size": {"min": 1, "max": 16},
    "ipv6-only-preferred": {"min": 0, "max": 4294967295},
    "interface-mtu": {"min": 576, "max": 16000},
    "client-prefix-length": {"min": 0, "max": 32},
    "ttl-percent": {"min": 1, "max": 100},
}


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_every_numeric_catalog_leaf_carries_its_lab_range(version):
    catalog = DHCPServerBatchBuilder(version).get_capabilities()["catalog"]
    seen = set()
    for scope, leaves in catalog.items():
        for leaf in leaves:
            assert leaf["range"] == CATALOG_RANGES.get(leaf["token"]), (scope, leaf["token"])
            if leaf["range"]:
                assert leaf["kind"] == "text" and leaf["choices"] == []
                seen.add((scope, leaf["token"]))
    options = {"bootfile-size", "ipv6-only-preferred", "interface-mtu", "client-prefix-length"}
    assert seen == ({("subnet", "bootfile-size"), ("subnet", "ipv6-only-preferred")} if version == "1.4" else {
        *((scope, token) for scope in ("shared_network", "range", "static_mapping") for token in options),
        *(("subnet", token) for token in options - {"client-prefix-length"}),
        ("shared_network", "ttl-percent"), ("subnet", "ttl-percent"),
    })


def test_ranges_match_the_lab_validators():
    old = DHCPServerBatchBuilder("1.4").get_capabilities()["ranges"]
    assert old == {
        "lease": {"min": 0, "max": 4294967295},
        "client_prefix_length": {"min": 0, "max": 32},
    }
    # The 1.5-only leaves.
    assert DHCPServerBatchBuilder("1.5").get_capabilities()["ranges"] == {
        **old,
        "subnet_id": {"min": 1, "max": 4294967294},
        "ddns_ttl_percent": {"min": 1, "max": 100},
        "ddns_dns_server_id": {"min": 1, "max": 999999},
        "ddns_dns_server_port": {"min": 1, "max": 65535},
    }


def test_capabilities_serve_the_mapper_ranges(monkeypatch):
    for version in ("1.4", "1.5"):
        monkeypatch.setattr(type(get_dhcp_server_mapper(version)), "ranges", lambda self: {"lease": {"min": 7, "max": 9}})
        assert DHCPServerBatchBuilder(version).get_capabilities()["ranges"] == {"lease": {"min": 7, "max": 9}}


FRONTEND = Path(__file__).resolve().parents[2] / "frontend"


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_the_catalog_serves_no_display_text(version):
    """Labels are the screen's, by token and group key, so every locale has them (#1194)."""
    served = get_dhcp_server_mapper(version).catalog()
    leaves = [leaf for scope in served.values() for leaf in scope]
    assert leaves
    for leaf in leaves:
        assert set(leaf) == {"token", "kind", "choices", "group", "range"}


@pytest.mark.parametrize("locale", ["en", "zh-CN"])
def test_every_catalog_token_has_a_label(locale):
    labels = json.loads((FRONTEND / "messages" / locale / "dhcpServer.json").read_text(encoding="utf-8"))["catalog"]["labels"]
    assert list(labels) == [leaf.token for leaf in LEAVES]
    assert all(text.strip() for text in labels.values())


def test_the_screen_names_leaves_and_groups_itself_and_shows_no_help_line():
    fields = (FRONTEND / "src/components/service/dhcp-server/DhcpCatalogFields.tsx").read_text()
    assert "t(`catalog.labels.${leaf.token}`)" in fields
    assert "{groupLabels[leaf.group]}" in fields
    table = re.search(r"const groupLabels: Record<DhcpCatalogGroup, string> = \{(.*?)\n  \};", fields, re.S)
    assert table is not None
    assert set(re.findall(r'^\s+"?([a-z-]+)"?: tc?\("', table.group(1), re.M)) == {leaf.group for leaf in LEAVES}
    for served_text in ("leaf.label", "leaf.help"):
        assert served_text not in fields
    # No help line under a field, from the catalog or anywhere else.
    assert "catalog.help" not in fields
    assert not re.search(r"<p\b[^>]*text-muted-foreground", fields)


def test_time_zone_offers_the_router_list():
    """1.5 ``allowed:`` is ``timedatectl list-timezones``, the list ``system time-zone`` takes."""
    served = get_dhcp_server_mapper("1.5").catalog()
    for scope in ("shared_network", "subnet", "range", "static_mapping"):
        (leaf,) = [leaf for leaf in served[scope] if leaf["token"] == "time-zone"]
        assert leaf["kind"] == "text" and leaf["choices"] == list(TIME_ZONES)
    mapper = get_dhcp_server_mapper("1.5")
    assert mapper.catalog_set("subnet", "time-zone", ("LAN", "192.0.2.0/24"), ("Europe/Paris",))[-2:] == ["time-zone", "Europe/Paris"]
    with pytest.raises(ValueError, match="time-zone"):
        mapper.catalog_set("subnet", "time-zone", ("LAN", "192.0.2.0/24"), ("Mars/Olympus",))


def test_a_heading_is_true_in_every_scope_its_leaf_is_offered_in():
    """A leaf under the ``subnet`` heading is offered for a subnet only."""
    for version in ("1.4", "1.5"):
        for scope, leaves in get_dhcp_server_mapper(version).catalog().items():
            if scope != "subnet":
                assert [leaf["token"] for leaf in leaves if leaf["group"] == "subnet"] == [], (version, scope)


@pytest.mark.parametrize(
    "op, value, path",
    [
        ("set_subnet_catalog", "ignore-client-id", ["ignore-client-id"]),
        ("set_subnet_catalog", "bootfile-size|4", ["option", "bootfile-size", "4"]),
        (
            "set_subnet_catalog",
            "static-route|10.0.0.0/24|192.0.2.1",
            ["option", "static-route", "10.0.0.0/24", "next-hop", "192.0.2.1"],
        ),
        ("delete_subnet_catalog", "bootfile-size", ["option", "bootfile-size"]),
        ("delete_subnet_catalog", "static-route|10.0.0.0/24", ["option", "static-route", "10.0.0.0/24"]),
        ("set_range_catalog", "0|bootfile-size|4", ["range", "0", "option", "bootfile-size", "4"]),
        # Only the first separator parts field and value: this value is a pattern.
        ("set_ddns_scalar", "hostname-char-set|[a|b]", ["dynamic-dns-update", "hostname-char-set", "[a|b]"]),
    ],
)
def test_batch_splits_a_catalog_value_into_as_many_parts_as_the_option_has(monkeypatch, op, value, path):
    assert _batch_op(monkeypatch, op, value)[-1]["path"][-len(path):] == path


@pytest.mark.parametrize(
    "op, value, detail",
    [
        ("set_subnet_catalog", "ignore-client-id|x", "ignore-client-id has the wrong number of values"),
        ("set_subnet_catalog", "bootfile-size", "bootfile-size has the wrong number of values"),
        ("set_subnet_catalog", "static-route|10.0.0.0/24", "static-route has the wrong number of values"),
        ("set_subnet_catalog", "bootfile-size|", "Operation set_subnet_catalog requires 1 values"),
        ("set_range_catalog", "bootfile-size", "Operation set_range_catalog requires 2 values"),
        ("set_ddns_scalar", "ttl-percent", "Operation set_ddns_scalar requires 2 values"),
    ],
)
def test_batch_refuses_a_catalog_value_with_the_wrong_parts(monkeypatch, op, value, detail):
    with pytest.raises(HTTPException) as exc:
        _batch_op(monkeypatch, op, value)
    assert (exc.value.status_code, exc.value.detail) == (400, detail)


def _batch_op(monkeypatch, op, value):
    """The device operations one op of a DHCP batch queues on 1.5."""
    import asyncio
    from types import SimpleNamespace

    from routers.dhcp_server import dhcp_server as router_module

    queued = []

    async def _allow(*_args, **_kwargs):
        return None

    def execute_batch(builder):
        queued.extend(builder.get_operations())
        return SimpleNamespace(status=200, result=None, error=None)

    service = SimpleNamespace(get_version=lambda: "1.5", execute_batch=execute_batch)
    monkeypatch.setattr(router_module, "get_session_vyos_service", lambda _request: service)
    monkeypatch.setattr(router_module, "require_write_permission", _allow)
    request = router_module.DHCPBatchRequest(
        network_name="LAN",
        subnet="192.168.1.0/24",
        operations=[router_module.DHCPBatchOperation(op=op, value=value)],
    )
    asyncio.run(router_module.dhcp_batch_configure(SimpleNamespace(), request))  # type: ignore[arg-type]
    return queued


@pytest.mark.parametrize(
    "version, taken, refused",
    [
        ("1.4", ["pc.lan", "-pc", "my_pc", "1pc", "pc-"], ["", "a b", "a|b"]),
        ("1.5", ["pc.lan", "1pc", "pc-"], ["", "-pc", "my_pc", "a b", "a|b"]),
    ],
)
def test_the_served_mapping_name_pattern_is_the_tag_syntax_of_the_lab(version, taken, refused):
    pattern = DHCPServerBatchBuilder(version).get_capabilities()["patterns"]["static_mapping_name"]
    assert [name for name in taken + refused if re.fullmatch(pattern, name)] == taken


@pytest.mark.parametrize("version, families", [("1.4", ["ipv4"]), ("1.5", ["ipv4", "ipv6"])])
def test_the_served_failover_address_families_are_those_of_the_lab_validators(version, families):
    assert DHCPServerBatchBuilder(version).get_capabilities()["fields"]["failover"]["address_families"] == families
