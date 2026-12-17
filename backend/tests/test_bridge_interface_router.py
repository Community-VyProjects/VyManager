"""Bridge router: registry config parse, builder capabilities, shared batch dispatch.

GET /config returns ``mapper.parse_config(full_config)`` through the response
models (every section present on the interface and each vif, ``igmp`` always
present, one ``members`` entry per ``member interface`` tag); GET
/capabilities is the builder's; POST /batch runs builder ops through
``run_interface_batch`` (colon-split values, the lab name regex, 400 for
missing or short values, unknown ops and version-gated ops, and no commit when
any op is refused).
"""

import ast
import re
from pathlib import Path
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.interfaces.bridge import BridgeConfigResponse
from vyos_builders.interfaces.bridge import BridgeInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.bridge import BRIDGE_NAME_PATTERN, BridgeInterfaceMapper
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper

MODULE = "routers.interfaces.bridge"
ROUTER = Path(__file__).resolve().parents[1] / "routers/interfaces/bridge.py"
MAPPER = Path(__file__).resolve().parents[1] / "vyos_mappers/interfaces/bridge.py"
ROLLING = "2026.09.23-0027-rolling"
BASE = ["interfaces", "bridge", "br1"]
URL = "/vyos/bridge"


def _sub(extra=None):
    """Every leaf the interface and its vifs share, in device JSON shape."""
    tree = {
        "address": ["192.0.2.1/24", "2001:db8::1/64"],
        "description": "lan",
        "mtu": "1500",
        "mac": "00:53:00:00:00:01",
        "vrf": "red",
        "disable": {},
        "disable-link-detect": {},
        "redirect": "eth2",
        "mirror": {"ingress": "eth2", "egress": "eth3"},
        "dhcp-options": {
            "client-id": "client1",
            "default-route-distance": "10",
            "host-name": "host1",
            "mtu": {},
            "no-default-route": {},
            "reject": "192.0.2.9",
            "user-class": "class1",
            "vendor-class-id": "vendor1",
        },
        "dhcpv6-options": {
            "duid": "00:01",
            "no-release": {},
            "no-request-dns": {},
            "no-request-domain-name": {},
            "parameters-only": {},
            "rapid-commit": {},
            "temporary": {},
            "pd": {"0": {"length": "56", "interface": {"dum0": {"address": "1", "sla-id": "2"}}}},
        },
        "ip": {
            "adjust-mss": "clamp-mss-to-pmtu",
            "arp-cache-timeout": "300",
            "disable-arp-filter": {},
            "disable-forwarding": {},
            "enable-arp-accept": {},
            "enable-arp-announce": {},
            "enable-arp-ignore": {},
            "enable-directed-broadcast": {},
            "enable-proxy-arp": {},
            "proxy-arp-pvlan": {},
            "source-validation": "strict",
        },
        "ipv6": {
            "accept-dad": "2",
            "address": {
                "autoconf": {},
                "eui64": "2001:db8:1::/64",
                "interface-identifier": "::1:2",
                "no-default-link-local": {},
            },
            "adjust-mss": "1400",
            "base-reachable-time": "30",
            "disable-forwarding": {},
            "dup-addr-detect-transmits": "1",
            "source-validation": "loose",
        },
    }
    tree.update(extra or {})
    return tree


# Bare containers: the node exists and holds nothing.
BARE = {
    "mirror": {}, "dhcp-options": {}, "dhcpv6-options": {}, "ip": {}, "ipv6": {"address": {}},
}
BRIDGE_BARE = {"member": {}, "igmp": {}}

OWN = {
    "aging": "600",
    "forwarding-delay": "15",
    "hello-time": "3",
    "max-age": "25",
    "priority": "4096",
    "protocol": "802.1ad",
    "stp": {},
    "enable-vlan": {},
    "igmp": {"querier": {}, "snooping": {}},
    "member": {"interface": {
        "eth1": {
            "allowed-vlan": ["20-30", "40"],
            "cost": "200",
            "priority": "10",
            "native-vlan": "10",
            "isolated": {},
            "bpdu-guard": {},
            "root-guard": {},
            "disable-learning": {},
        },
        # A bare member tag and a single allowed-vlan string.
        "eth2": {},
        "eth3": {"allowed-vlan": "50"},
    }},
}

FULL_MEMBER = {
    "name": "eth1", "cost": "200", "priority": "10", "native_vlan": "10", "allowed_vlan": ["20-30", "40"],
    "isolated": True, "bpdu_guard": True, "root_guard": True, "disable_learning": True,
}
EMPTY_MEMBER = {
    "cost": None, "priority": None, "native_vlan": None, "allowed_vlan": [],
    "isolated": False, "bpdu_guard": False, "root_guard": False, "disable_learning": False,
}


def _tree():
    return {
        "interfaces": {
            "bridge": {
                "br1": _sub({
                    **OWN,
                    "vif": {"100": _sub({"egress-qos": "0:1", "ingress-qos": "2:3"})},
                }),
                "br2": {
                    **BARE,
                    **BRIDGE_BARE,
                    "vif": {"10": dict(BARE)},
                },
                "br3": {"igmp": {"snooping": {}}},
            },
            # A neighbour type the walk must not read.
            "ethernet": {"eth1": {"description": "physical"}},
        }
    }


def _check_sub(row):
    assert row.addresses == ["192.0.2.1/24", "2001:db8::1/64"]
    assert (row.description, row.mtu, row.mac, row.vrf) == ("lan", "1500", "00:53:00:00:00:01", "red")
    assert row.disable is True and row.disable_link_detect is True
    assert row.redirect == "eth2"
    assert (row.mirror.configured, row.mirror.ingress, row.mirror.egress) == (True, "eth2", "eth3")
    dhcp = row.dhcp_options
    assert (dhcp.client_id, dhcp.default_route_distance, dhcp.host_name) == ("client1", "10", "host1")
    assert dhcp.mtu is True and dhcp.no_default_route is True
    assert dhcp.reject == ["192.0.2.9"]
    assert (dhcp.user_class, dhcp.vendor_class_id) == ("class1", "vendor1")
    v6 = row.dhcpv6_options
    assert v6.duid == "00:01"
    assert v6.no_release and v6.no_request_dns and v6.no_request_domain_name
    assert v6.parameters_only and v6.rapid_commit and v6.temporary
    assert [pd.model_dump() for pd in v6.pd] == [
        {"id": "0", "length": "56", "interfaces": [{"name": "dum0", "address": "1", "sla_id": "2"}]},
    ]
    ip = row.ip
    assert (ip.adjust_mss, ip.arp_cache_timeout, ip.source_validation) == ("clamp-mss-to-pmtu", "300", "strict")
    assert all(getattr(ip, flag) is True for flag in (
        "disable_arp_filter", "disable_forwarding", "enable_arp_accept", "enable_arp_announce",
        "enable_arp_ignore", "enable_directed_broadcast", "enable_proxy_arp", "proxy_arp_pvlan",
    ))
    ipv6 = row.ipv6
    assert ipv6.accept_dad == "2"
    assert ipv6.address_autoconf and ipv6.address_no_default_link_local and ipv6.disable_forwarding
    assert ipv6.address_eui64 == ["2001:db8:1::/64"]
    assert ipv6.address_interface_identifier == "::1:2"
    assert (ipv6.adjust_mss, ipv6.base_reachable_time, ipv6.dup_addr_detect_transmits) == ("1400", "30", "1")
    assert ipv6.source_validation == "loose"


def _check_bare(row):
    """A bare container reads as present-but-empty, not as a missing section."""
    assert (row.mirror.configured, row.mirror.ingress, row.mirror.egress) == (True, None, None)
    assert row.addresses == [] and row.dhcp_options.reject == [] and row.ipv6.address_eui64 == []
    assert row.dhcpv6_options.pd == []
    assert row.disable is False and row.disable_link_detect is False
    assert row.dhcp_options.mtu is False and row.dhcpv6_options.no_request_dns is False
    assert row.ip.disable_forwarding is False and row.ipv6.address_autoconf is False
    assert (row.description, row.mtu, row.mac, row.vrf, row.redirect) == (None, None, None, None, None)
    assert row.ip.adjust_mss is None and row.ipv6.address_interface_identifier is None


def _mapper(version):
    mapper = CommandMapperRegistry.get_mapper("interface_bridge", version)
    assert isinstance(mapper, BridgeInterfaceMapper)
    return mapper


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_parse_config_fills_every_leaf_through_the_response_model(version):
    response = BridgeConfigResponse(**_mapper(version).parse_config(_tree()))
    rows = {row.name: row for row in response.interfaces}
    assert list(rows) == ["br1", "br2", "br3"]
    br1 = rows["br1"]
    _check_sub(br1)
    assert br1.type == "bridge"
    assert (br1.aging, br1.forwarding_delay, br1.hello_time, br1.max_age) == ("600", "15", "3", "25")
    assert (br1.priority, br1.protocol) == ("4096", "802.1ad")
    assert br1.stp is True and br1.enable_vlan is True
    assert br1.igmp.model_dump() == {"snooping": True, "querier": True}
    assert [member.model_dump() for member in br1.members] == [
        FULL_MEMBER,
        {"name": "eth2", **EMPTY_MEMBER},
        {"name": "eth3", **EMPTY_MEMBER, "allowed_vlan": ["50"]},
    ]

    (vif,) = br1.vif
    assert vif.vlan_id == "100"
    _check_sub(vif)
    assert (vif.egress_qos, vif.ingress_qos) == ("0:1", "2:3")

    br2 = rows["br2"]
    _check_bare(br2)
    assert (br2.aging, br2.forwarding_delay, br2.hello_time, br2.max_age, br2.priority, br2.protocol) == (
        None, None, None, None, None, None,
    )
    assert br2.stp is False and br2.enable_vlan is False
    assert br2.igmp.model_dump() == {"snooping": False, "querier": False}
    assert br2.members == []
    _check_bare(br2.vif[0])
    assert (br2.vif[0].egress_qos, br2.vif[0].ingress_qos) == (None, None)

    br3 = rows["br3"]
    assert br3.igmp.model_dump() == {"snooping": True, "querier": False}
    assert br3.mirror.configured is False
    assert br3.members == [] and br3.vif == []

    assert response.total == 3
    assert set(response.model_dump()) == {"interfaces", "total"}


def test_parse_shape_is_the_ethernet_shape_for_shared_leaves():
    """Field-for-field: the screen reuses the ethernet form types."""
    own = _mapper(ROLLING).parse_config(_tree())["interfaces"][0]
    ethernet_tree = {"interfaces": {"ethernet": {"eth1": _tree()["interfaces"]["bridge"]["br1"]}}}
    ethernet_mapper = cast(EthernetInterfaceMapper, CommandMapperRegistry.get_mapper("interface_ethernet", ROLLING))
    ethernet = ethernet_mapper.parse_config(ethernet_tree)["interfaces"][0]
    assert own["vif"] == ethernet["vif"]
    own_only = {
        "aging", "forwarding_delay", "hello_time", "max_age", "priority", "protocol", "stp", "enable_vlan",
        "igmp", "members",
    }
    not_on_bridge = {
        "hw_id", "duplex", "speed", "disable_flow_control", "offload", "ring_buffer", "switchdev",
        "interrupt_coalescing", "eapol", "evpn", "vif_s",
    }
    assert set(own) - set(ethernet) == own_only
    assert set(ethernet) - set(own) == not_on_bridge
    for key in set(own) & set(ethernet) - {"name", "type"}:
        assert own[key] == ethernet[key], key


def test_one_parse_for_both_versions():
    """The 1.5 member flags are plain bools on 1.4 too; the subclass does not override the parse."""
    assert _mapper("1.4.3").parse_config(_tree()) == _mapper(ROLLING).parse_config(_tree())


def test_response_model_drops_nothing_the_parse_returns():
    parsed = _mapper(ROLLING).parse_config(_tree())
    assert BridgeConfigResponse(**parsed).model_dump() == parsed


@pytest.mark.parametrize("full_config", [
    {}, {"interfaces": {}}, {"interfaces": {"bridge": {}}}, {"interfaces": {"ethernet": {"eth0": {}}}},
])
def test_unconfigured_returns_the_same_shape(full_config):
    assert _mapper("1.4.3").parse_config(full_config) == {"interfaces": [], "total": 0}


def test_parse_helpers_left_the_mapper_class():
    source = MAPPER.read_text()
    assert "_parse_" not in source and "_as_list" not in source
    assert "parse_interfaces_of_type" not in source and "parse_single_interface" not in source
    assert "from .bridge_config_parse import parse_config" in source


# ==================== Router ====================


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "raise": None, "result": None}


def _client(monkeypatch, commit, version, full_config=None, session_error=None):
    executed = []
    refreshes = []

    async def allow(*_args, **_kwargs):
        return None

    class Service:
        def get_version(self):
            return version

        def get_full_config(self, refresh=False):
            refreshes.append(refresh)
            return full_config or {}

        def execute_batch(self, batch):
            if commit["raise"] is not None:
                raise commit["raise"]
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append([(item["op"], item["path"]) for item in batch.get_operations()])
            return SimpleNamespace(status=commit["status"], result=commit["result"], error=commit["error"])

    def session(_request):
        if session_error is not None:
            raise session_error
        return Service()

    monkeypatch.setattr(f"{MODULE}.require_read_permission", allow)
    monkeypatch.setattr(f"{MODULE}.require_write_permission", allow)
    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", session)

    router = __import__(MODULE, fromlist=["router"]).router
    app = FastAPI()
    app.include_router(router)
    return TestClient(app, raise_server_exceptions=False), executed, refreshes


def _batch(client, *ops, interface="br1"):
    return client.post(f"{URL}/batch", json={
        "interface": interface,
        "operations": [{"op": op, "value": value} if value is not None else {"op": op} for op, value in ops],
    })


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_get_config_returns_the_mapper_parse(monkeypatch, commit, version):
    client, _, refreshes = _client(monkeypatch, commit, version, _tree())
    response = client.get(f"{URL}/config?refresh=true")
    assert response.status_code == 200
    assert response.json() == _mapper(version).parse_config(_tree())
    assert [row["name"] for row in response.json()["interfaces"]] == ["br1", "br2", "br3"]
    assert response.json()["interfaces"][0]["members"][0] == FULL_MEMBER
    assert refreshes == [True]


def test_get_config_goes_through_the_registry_mapper(monkeypatch, commit):
    """A hand walk in the handler would not see this parse."""
    marker = {"interfaces": [{"name": "br9", "type": "bridge"}], "total": 1}
    monkeypatch.setattr(BridgeInterfaceMapper, "parse_config", lambda self, full_config: marker)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    body = client.get(f"{URL}/config").json()
    assert body["total"] == 1 and [row["name"] for row in body["interfaces"]] == ["br9"]


def test_get_config_parse_failure_is_500(monkeypatch, commit):
    def boom(self, full_config):
        raise RuntimeError("boom")

    monkeypatch.setattr(BridgeInterfaceMapper, "parse_config", boom)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/config")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}


@pytest.mark.parametrize("version,supported", [("1.4.3", False), (ROLLING, True)])
def test_capabilities_route_is_the_builder(monkeypatch, commit, version, supported):
    client, _, _ = _client(monkeypatch, commit, version)
    response = client.get(f"{URL}/capabilities")
    assert response.status_code == 200
    assert response.json() == BridgeInterfaceBuilderMixin(version).get_capabilities()
    assert response.json()["features"]["member_bpdu_guard"]["supported"] is supported
    assert response.json()["features"]["address_ipv6_network"]["supported"] is supported
    assert "instance_name" not in response.json() and "instance_id" not in response.json()


def test_batch_splits_values_onto_builder_paths(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(
        client,
        ("set_interface", None),
        ("set_aging", "600"),
        ("set_protocol", "802.1q"),
        ("set_stp", None),
        ("set_enable_vlan", None),
        ("set_igmp_snooping", None),
        ("delete_igmp", None),
        ("set_member_interface", "eth1"),
        ("set_member_interface_cost", "eth1:200"),
        ("set_member_interface_priority", "eth1:10"),
        ("set_member_interface_native_vlan", "eth1:10"),
        ("set_member_interface_allowed_vlan", "eth1:20-30"),
        ("delete_member_interface_allowed_vlan", "eth1:40"),
        ("set_member_interface_isolated", "eth1"),
        ("delete_member_interface", "eth2"),
        ("delete_member", None),
        ("set_interface_description", "lan"),
        ("set_interface_mac", "00:53:00:00:00:01"),
        ("set_interface_address", "2001:db8::1/64"),
        ("set_redirect", "eth2"),
        ("set_disable_link_detect", None),
        ("delete_interface_mtu", None),
        ("set_ip_adjust_mss", "clamp-mss-to-pmtu"),
        ("delete_mirror", None),
        ("set_vif", "10"),
        ("set_vif_mtu", "10:1500"),
        ("set_vif_address", "10:2001:db8::1/64"),
        ("set_vif_mac", "10:00:53:00:00:00:02"),
        ("set_vif_egress_qos", "10:0:1 1:6"),
        ("set_vif_dhcpv6_options_pd_interface_sla_id", "10:0:dum0:2"),
        ("delete_vif_mirror", "10"),
        ("delete_vif_ipv6_address", "10"),
    )
    assert response.status_code == 200
    assert response.json() == {"success": True, "data": None, "error": None}
    eth1 = BASE + ["member", "interface", "eth1"]
    vif = BASE + ["vif", "10"]
    assert executed == [[
        ("set", BASE),
        ("set", BASE + ["aging", "600"]),
        ("set", BASE + ["protocol", "802.1q"]),
        ("set", BASE + ["stp"]),
        ("set", BASE + ["enable-vlan"]),
        ("set", BASE + ["igmp", "snooping"]),
        ("delete", BASE + ["igmp"]),
        ("set", eth1),
        ("set", eth1 + ["cost", "200"]),
        ("set", eth1 + ["priority", "10"]),
        ("set", eth1 + ["native-vlan", "10"]),
        ("set", eth1 + ["allowed-vlan", "20-30"]),
        ("delete", eth1 + ["allowed-vlan", "40"]),
        ("set", eth1 + ["isolated"]),
        ("delete", BASE + ["member", "interface", "eth2"]),
        ("delete", BASE + ["member"]),
        ("set", BASE + ["description", "lan"]),
        ("set", BASE + ["mac", "00:53:00:00:00:01"]),
        ("set", BASE + ["address", "2001:db8::1/64"]),
        ("set", BASE + ["redirect", "eth2"]),
        ("set", BASE + ["disable-link-detect"]),
        ("delete", BASE + ["mtu"]),
        ("set", BASE + ["ip", "adjust-mss", "clamp-mss-to-pmtu"]),
        ("delete", BASE + ["mirror"]),
        ("set", vif),
        ("set", vif + ["mtu", "1500"]),
        ("set", vif + ["address", "2001:db8::1/64"]),
        ("set", vif + ["mac", "00:53:00:00:00:02"]),
        ("set", vif + ["egress-qos", "0:1 1:6"]),
        ("set", vif + ["dhcpv6-options", "pd", "0", "interface", "dum0", "sla-id", "2"]),
        ("delete", vif + ["mirror"]),
        ("delete", vif + ["ipv6", "address"]),
    ]]


@pytest.mark.parametrize(
    "op,value,detail",
    [
        ("set_interface_mtu", None, "Operation 'set_interface_mtu' requires a value"),
        ("set_aging", "", "Operation 'set_aging' requires a value"),
        ("set_member_interface", None, "Operation 'set_member_interface' requires a value"),
        ("set_member_interface_cost", "eth1", "Operation 'set_member_interface_cost' requires value in 'param1:param2' format"),
        ("set_member_interface_cost", "eth1:", "Operation 'set_member_interface_cost' requires value in 'param1:param2' format"),
        ("set_member_interface_cost", None, "Operation 'set_member_interface_cost' requires a value"),
        ("delete_vif", "", "Operation 'delete_vif' requires a value"),
        ("set_vif_mtu", ":1500", "Operation 'set_vif_mtu' requires value in 'param1:param2' format"),
        ("set_dhcpv6_options_pd_interface", "0", "Operation 'set_dhcpv6_options_pd_interface' requires value in 'param1:param2' format"),
        ("set_nope", "1", "Unknown operation: set_nope"),
        # Ops the beta builder / router had and the ethernet / bonding op names replaced.
        ("add_member_interface", "eth1", "Unknown operation: add_member_interface"),
        ("delete_all_members", None, "Unknown operation: delete_all_members"),
        ("delete_all_member_interface_allowed_vlans", "eth1", "Unknown operation: delete_all_member_interface_allowed_vlans"),
        ("delete_all_dhcp_options", None, "Unknown operation: delete_all_dhcp_options"),
        ("delete_all_dhcpv6_options", None, "Unknown operation: delete_all_dhcpv6_options"),
        ("set_interface_redirect", "eth2", "Unknown operation: set_interface_redirect"),
        ("set_interface_disable_link_detect", None, "Unknown operation: set_interface_disable_link_detect"),
        ("set_description", "lan", "Unknown operation: set_description"),
        ("disable", None, "Unknown operation: disable"),
        ("enable", None, "Unknown operation: enable"),
        # Bare PD: both labs reject a PD with no interface.
        ("set_dhcpv6_options_pd", "0", "Unknown operation: set_dhcpv6_options_pd"),
        # Leaves the bridge tree does not have.
        ("set_interface_speed", "1000", "Unknown operation: set_interface_speed"),
        ("set_vif_s", "200", "Unknown operation: set_vif_s"),
        ("set_eapol_certificate", "CERT1", "Unknown operation: set_eapol_certificate"),
        ("set_evpn_uplink", None, "Unknown operation: set_evpn_uplink"),
        ("set_mode", "802.3ad", "Unknown operation: set_mode"),
        ("_mapper", None, "Invalid operation: _mapper"),
        ("_versioned_path", "x", "Invalid operation: _versioned_path"),
        ("add_multiple_sets", None, "Invalid operation: add_multiple_sets"),
        ("clear", None, "Invalid operation: clear"),
        ("get_capabilities", None, "Invalid operation: get_capabilities"),
    ],
)
def test_batch_rejects_bad_ops_without_commit(monkeypatch, commit, op, value, detail):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_interface_description", "lan"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == detail
    assert executed == []


@pytest.mark.parametrize("op", [None, ""])
def test_batch_missing_op_value_is_400(monkeypatch, commit, op):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_member_interface_priority", op))
    assert response.status_code == 400
    assert response.json()["detail"] == "Operation 'set_member_interface_priority' requires a value"
    assert executed == []


@pytest.mark.parametrize(
    "op,value,node",
    [
        ("set_member_interface_bpdu_guard", "eth1", "member interface bpdu-guard"),
        ("delete_member_interface_bpdu_guard", "eth1", "member interface bpdu-guard"),
        ("set_member_interface_root_guard", "eth1", "member interface root-guard"),
        ("set_member_interface_disable_learning", "eth1", "member interface disable-learning"),
        ("set_dhcpv6_options_no_request_dns", None, "dhcpv6-options no-request-dns"),
        ("set_vif_dhcpv6_options_no_request_domain_name", "10", "dhcpv6-options no-request-domain-name"),
        ("set_ipv6_address_interface_identifier", "::1:2", "ipv6 address interface-identifier"),
        ("delete_vif_ipv6_address_interface_identifier", "10", "ipv6 address interface-identifier"),
        ("set_vif_ipv6_address_interface_identifier", "10:::1:2", "ipv6 address interface-identifier"),
    ],
)
def test_v15_only_ops_are_400_on_14_without_commit(monkeypatch, commit, op, value, node):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "lan"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == (
        "Operation is not supported on this VyOS version: "
        f"bridge {node} is not supported on this device"
    )
    assert executed == []


def test_v15_only_ops_commit_on_rolling(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(
        client,
        ("set_member_interface_bpdu_guard", "eth1"),
        ("set_member_interface_disable_learning", "eth1"),
        ("delete_member_interface_root_guard", "eth1"),
        ("set_vif_dhcpv6_options_no_request_dns", "10"),
        ("set_vif_ipv6_address_interface_identifier", "10:::1:2"),
    )
    assert response.status_code == 200
    eth1 = BASE + ["member", "interface", "eth1"]
    assert executed == [[
        ("set", eth1 + ["bpdu-guard"]),
        ("set", eth1 + ["disable-learning"]),
        ("delete", eth1 + ["root-guard"]),
        ("set", BASE + ["vif", "10", "dhcpv6-options", "no-request-dns"]),
        ("set", BASE + ["vif", "10", "ipv6", "address", "interface-identifier", "::1:2"]),
    ]]


def test_failed_commit_is_success_false(monkeypatch, commit):
    commit.update(status=400, error="Commit failed")
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "lan"))
    assert response.status_code == 200
    assert response.json() == {"success": False, "data": None, "error": "Commit failed"}


def test_success_with_a_string_result_is_200(monkeypatch, commit):
    """pyvyos may hand back a str ``result``; the response model takes a dict only (#1717)."""
    commit.update(result="")
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "lan"))
    assert response.status_code == 200
    assert response.json() == {"success": True, "data": None, "error": None}


def test_empty_batch_stays_500(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client)
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}
    assert executed == []


def test_commit_exception_is_500(monkeypatch, commit):
    commit.update({"raise": RuntimeError("device unreachable")})
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "lan"))
    assert response.status_code == 500
    assert response.json()["detail"] == "Internal server error"


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", f"{URL}/capabilities", None),
        ("get", f"{URL}/config", None),
        ("post", f"{URL}/batch", {"interface": "br1", "operations": [{"op": "delete_interface"}]}),
    ],
)
def test_no_session_400_passes_through(monkeypatch, commit, method, path, body):
    error = HTTPException(status_code=400, detail="No active VyOS session")
    client, executed, _ = _client(monkeypatch, commit, "1.4.3", session_error=error)
    response = client.request(method.upper(), path, json=body)
    assert response.status_code == 400
    assert response.json()["detail"] == "No active VyOS session"
    assert executed == []


def test_beta_request_shape_is_refused(monkeypatch, commit):
    """``interface_name`` / per-op ``member`` / ``vlan_id`` fields are gone: the request needs ``interface``."""
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = client.post(f"{URL}/batch", json={
        "interface_name": "br1", "operations": [{"op": "set_member_interface_cost", "member": "eth1", "value": "200"}],
    })
    assert response.status_code == 422
    assert executed == []


def test_router_builds_no_paths_and_has_no_op_ladder():
    source = ROUTER.read_text()
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef):
            for inner in ast.walk(node):
                assert not isinstance(inner, (ast.Import, ast.ImportFrom)), node.name
        if isinstance(node, ast.Try):
            caught = [ast.unparse(handler.type) if handler.type else "" for handler in node.handlers]
            assert caught[0] == "HTTPException", caught
    for gone in ("_VALUE_REQUIRED_OPS", "_NO_VALUE_OPS", "_MEMBER_VALUE_OPS", "_OP_TO_METHOD",
                 "interface_name", "inspect", "full_config.get(", "bridge_versions", "get_bridge_mapper",
                 "parse_interfaces_of_type", "instance_name", "by_type", "by_vrf"):
        assert gone not in source, gone
    assert 'CommandMapperRegistry.get_mapper("interface_bridge"' in source
    assert "BridgeConfigResponse(**mapper.parse_config(full_config))" in source
    assert "name_pattern=BRIDGE_NAME_PATTERN" in source
    assert "BRIDGE_NAME_PATTERN = " not in source
    assert "FeatureGroup.BRIDGE" in source
    assert 'prefix="/vyos/bridge"' in source


def test_name_pattern_is_the_lab_tag_regex():
    assert BRIDGE_NAME_PATTERN == r"br[0-9]+"
    assert re.fullmatch(BRIDGE_NAME_PATTERN, "br0")


@pytest.mark.parametrize("name", ["", " ", "br1a", "eth0", "br1\n", "br", "br1.100", "BR1", "br1;x", " br1"])
def test_batch_rejects_a_name_the_lab_regex_refuses(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid interface name"
    assert executed == []


@pytest.mark.parametrize("name", ["br0", "br1", "br4094", "br00"])
def test_batch_accepts_every_lab_name_form(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_interface", None), interface=name)
    assert response.status_code == 200
    assert executed == [[("set", ["interfaces", "bridge", name])]]
