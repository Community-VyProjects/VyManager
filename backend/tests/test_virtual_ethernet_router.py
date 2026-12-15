"""Virtual-ethernet router: registry config parse, builder capabilities, shared batch dispatch.

GET /config returns ``mapper.parse_config(full_config)`` through the response
models (every section present at all four levels, plus ``netns_names``);
GET /capabilities is the builder's; POST /batch runs builder ops through
``run_interface_batch`` (colon-split values, the lab name regex, the two ops
that write the peer end of the pair, 400 for missing or short values, unknown
ops, bad peer names and version-gated ops, and no commit when any op is
refused).
"""

import ast
import re
from pathlib import Path
from types import SimpleNamespace
from typing import cast, get_args

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.interfaces.ethernet import EthernetInterfacesConfigResponse
from routers.interfaces.sub_interface_models import DHCPOptionsConfig, DHCPv6OptionsConfig, VIFConfig, VIFSConfig
from routers.interfaces.virtual_ethernet import (
    VIRTUAL_ETHERNET_NAME_PATTERN,
    VirtualEthernetConfigResponse,
    VirtualEthernetInterfaceConfig,
)
from vyos_builders.interfaces.virtual_ethernet import VirtualEthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces import virtual_ethernet as mapper_module
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper
from vyos_mappers.interfaces.virtual_ethernet import VirtualEthernetInterfaceMapper

MODULE = "routers.interfaces.virtual_ethernet"
BACKEND = Path(__file__).resolve().parents[1]
ROUTER = BACKEND / "routers/interfaces/virtual_ethernet.py"
MAPPER = BACKEND / "vyos_mappers/interfaces/virtual_ethernet.py"
PARSE = BACKEND / "vyos_mappers/interfaces/virtual_ethernet_config_parse.py"
ROLLING = "2026.09.23-0027-rolling"
BASE = ["interfaces", "virtual-ethernet", "veth1"]
PEER = ["interfaces", "virtual-ethernet", "veth2"]
URL = "/vyos/virtual-ethernet"
UNSUPPORTED = "Operation is not supported on this VyOS version: "

DHCP = {
    "client-id": "client1",
    "default-route-distance": "10",
    "host-name": "host1",
    "mtu": {},
    "no-default-route": {},
    "reject": "192.0.2.9",
    "user-class": "class1",
    "vendor-class-id": "vendor1",
}
DHCPV6 = {
    "duid": "00:01",
    "no-release": {},
    "no-request-dns": {},
    "no-request-domain-name": {},
    "parameters-only": {},
    "rapid-commit": {},
    "temporary": {},
    "pd": {"0": {"length": "56", "interface": {"dum0": {"address": "1", "sla-id": "2"}}}, "7": {}},
}


def _top(extra=None):
    """Every leaf the interface itself has, in device JSON shape."""
    tree = {
        "address": ["192.0.2.1/24", "2001:db8::1/64"],
        "description": "uplink",
        "mtu": "1500",
        "vrf": "red",
        "disable": {},
        "dhcp-options": dict(DHCP),
        "dhcpv6-options": dict(DHCPV6),
        "peer-name": "veth2",
        "netns": "blue",
    }
    tree.update(extra or {})
    return tree


def _sub(extra=None):
    """Every leaf a vif, vif-s and vif-c share (the ethernet sub-interface set)."""
    tree = {
        "address": ["192.0.2.1/24", "2001:db8::1/64"],
        "description": "uplink",
        "mtu": "1500",
        "mac": "00:53:00:00:00:01",
        "vrf": "red",
        "disable": {},
        "disable-link-detect": {},
        "redirect": "eth2",
        "mirror": {"ingress": "eth2", "egress": "eth3"},
        "dhcp-options": dict(DHCP),
        "dhcpv6-options": dict(DHCPV6),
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
BARE_TOP = {"dhcp-options": {}, "dhcpv6-options": {}}
BARE = {**BARE_TOP, "mirror": {}, "ip": {}, "ipv6": {"address": {}}}


def _tree():
    return {
        "interfaces": {
            "virtual-ethernet": {
                "veth1": _top({
                    "vif": {"100": _sub({"egress-qos": "0:1", "ingress-qos": "2:3"})},
                    "vif-s": {"200": _sub({"protocol": "802.1q", "vif-c": {"30": _sub()}})},
                }),
                "veth2": {
                    "peer-name": "veth1",
                    **BARE_TOP,
                    "vif": {"10": dict(BARE)},
                    "vif-s": {"20": {**BARE, "vif-c": {"3": dict(BARE)}}},
                },
                "veth3": {},
            },
            # A neighbour type the walk must not read.
            "ethernet": {"eth1": {"description": "physical"}},
        },
        "netns": {"name": {"red": {}, "blue": {}}},
    }


def _check_dhcp(row):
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
        # A bare `pd <id>` (it commits at every level of this type).
        {"id": "7", "length": None, "interfaces": []},
    ]


def _check_sub(row):
    assert row.addresses == ["192.0.2.1/24", "2001:db8::1/64"]
    assert (row.description, row.mtu, row.mac, row.vrf) == ("uplink", "1500", "00:53:00:00:00:01", "red")
    assert row.disable is True and row.disable_link_detect is True
    assert row.redirect == "eth2"
    assert (row.mirror.configured, row.mirror.ingress, row.mirror.egress) == (True, "eth2", "eth3")
    _check_dhcp(row)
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


def _check_bare_dhcp(row):
    assert row.addresses == [] and row.dhcp_options.reject == [] and row.dhcpv6_options.pd == []
    assert row.disable is False
    assert row.dhcp_options.mtu is False and row.dhcpv6_options.no_request_dns is False
    assert (row.description, row.mtu, row.vrf) == (None, None, None)
    assert row.dhcp_options.client_id is None and row.dhcpv6_options.duid is None


def _check_bare(row):
    """A bare container reads as present-but-empty, not as a missing section."""
    _check_bare_dhcp(row)
    assert (row.mirror.configured, row.mirror.ingress, row.mirror.egress) == (True, None, None)
    assert row.ipv6.address_eui64 == []
    assert row.disable_link_detect is False
    assert row.ip.disable_forwarding is False and row.ipv6.address_autoconf is False
    assert (row.mac, row.redirect) == (None, None)
    assert row.ip.adjust_mss is None and row.ipv6.address_interface_identifier is None


def _mapper(version):
    mapper = CommandMapperRegistry.get_mapper("interface_virtual_ethernet", version)
    assert isinstance(mapper, VirtualEthernetInterfaceMapper)
    return mapper


TOP_KEYS = {
    "name", "type", "addresses", "description", "mtu", "vrf", "disable",
    "dhcp_options", "dhcpv6_options", "peer_name", "netns", "vif", "vif_s",
}


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_parse_config_fills_every_leaf_through_the_response_model(version):
    response = VirtualEthernetConfigResponse(**_mapper(version).parse_config(_tree()))
    rows = {row.name: row for row in response.interfaces}
    assert list(rows) == ["veth1", "veth2", "veth3"]
    veth1 = rows["veth1"]
    assert veth1.addresses == ["192.0.2.1/24", "2001:db8::1/64"]
    assert (veth1.type, veth1.description, veth1.mtu, veth1.vrf) == ("virtual-ethernet", "uplink", "1500", "red")
    assert veth1.disable is True
    assert (veth1.peer_name, veth1.netns) == ("veth2", "blue")
    _check_dhcp(veth1)

    (vif,) = veth1.vif
    assert vif.vlan_id == "100"
    _check_sub(vif)
    assert (vif.egress_qos, vif.ingress_qos) == ("0:1", "2:3")
    (vif_s,) = veth1.vif_s
    assert (vif_s.vlan_id, vif_s.protocol) == ("200", "802.1q")
    _check_sub(vif_s)
    (vif_c,) = vif_s.vif_c
    assert vif_c.vlan_id == "30"
    _check_sub(vif_c)

    veth2 = rows["veth2"]
    assert (veth2.peer_name, veth2.netns) == ("veth1", None)
    _check_bare_dhcp(veth2)
    _check_bare(veth2.vif[0])
    assert (veth2.vif[0].egress_qos, veth2.vif[0].ingress_qos) == (None, None)
    _check_bare(veth2.vif_s[0])
    assert veth2.vif_s[0].protocol is None
    _check_bare(veth2.vif_s[0].vif_c[0])

    veth3 = rows["veth3"]
    assert veth3.vif == [] and veth3.vif_s == [] and veth3.peer_name is None
    _check_bare_dhcp(veth3)

    assert response.total == 3
    assert response.netns_names == ["blue", "red"]
    assert set(response.model_dump()) == {"interfaces", "total", "netns_names"}


def test_interface_level_returns_only_the_leaves_the_lab_has():
    """No mac, mirror, ip, ipv6, redirect or disable_link_detect key on the interface."""
    for row in _mapper(ROLLING).parse_config(_tree())["interfaces"]:
        assert set(row) == TOP_KEYS, row["name"]
    assert set(VirtualEthernetInterfaceConfig.model_fields) == TOP_KEYS
    # A stray leaf of another type under the interface is not read into the row.
    stray = {"interfaces": {"virtual-ethernet": {"veth1": {
        "peer-name": "veth2", "mac": "00:53:00:00:00:01", "ip": {"adjust-mss": "1400"},
        "ipv6": {"address": {"autoconf": {}}}, "mirror": {"ingress": "eth2"}, "redirect": "eth2",
        "disable-link-detect": {},
    }}}}
    (row,) = _mapper(ROLLING).parse_config(stray)["interfaces"]
    assert set(row) == TOP_KEYS


def test_flags_are_bools_and_multi_leaves_are_lists():
    veth1, veth2, _ = _mapper("1.4.3").parse_config(_tree())["interfaces"]
    assert veth1["disable"] is True and veth2["disable"] is False
    assert veth1["dhcp_options"]["mtu"] is True and veth2["dhcp_options"]["mtu"] is False
    assert veth1["dhcp_options"]["reject"] == ["192.0.2.9"]
    one = {"interfaces": {"virtual-ethernet": {"veth1": {"address": "dhcp", "peer-name": "veth2"}}}}
    assert _mapper("1.4.3").parse_config(one)["interfaces"][0]["addresses"] == ["dhcp"]


def test_parse_shape_is_the_ethernet_shape_for_shared_sections():
    """Field-for-field: the screen reuses the ethernet form types."""
    own = _mapper(ROLLING).parse_config(_tree())["interfaces"][0]
    ethernet_tree = {"interfaces": {"ethernet": {"eth1": _tree()["interfaces"]["virtual-ethernet"]["veth1"]}}}
    ethernet_mapper = cast(EthernetInterfaceMapper, CommandMapperRegistry.get_mapper("interface_ethernet", ROLLING))
    ethernet = ethernet_mapper.parse_config(ethernet_tree)["interfaces"][0]
    assert own["vif"] == ethernet["vif"]
    assert own["vif_s"] == ethernet["vif_s"]
    assert set(own) - set(ethernet) == {"peer_name", "netns"}
    for key in set(own) & set(ethernet) - {"name", "type"}:
        assert own[key] == ethernet[key], key
    # The ethernet response model still accepts its own parse.
    EthernetInterfacesConfigResponse(**ethernet_mapper.parse_config(ethernet_tree))


def test_response_model_drops_nothing_the_parse_returns():
    parsed = _mapper(ROLLING).parse_config(_tree())
    assert VirtualEthernetConfigResponse(**parsed).model_dump() == parsed


def test_response_models_are_the_shared_per_level_models():
    fields = VirtualEthernetInterfaceConfig.model_fields
    assert fields["dhcp_options"].annotation is DHCPOptionsConfig
    assert fields["dhcpv6_options"].annotation is DHCPv6OptionsConfig
    assert get_args(fields["vif"].annotation) == (VIFConfig,)
    assert get_args(fields["vif_s"].annotation) == (VIFSConfig,)
    source = ROUTER.read_text()
    assert source.count("(BaseModel)") == 2
    assert "SubInterfaceConfig" not in source and "ConfigDict" not in source


@pytest.mark.parametrize("full_config", [
    {}, {"interfaces": {}}, {"interfaces": {"virtual-ethernet": {}}}, {"interfaces": {"ethernet": {"eth0": {}}}},
    {"netns": {}}, {"netns": {"name": {}}},
])
def test_unconfigured_returns_the_same_shape(full_config):
    assert _mapper("1.4.3").parse_config(full_config) == {"interfaces": [], "total": 0, "netns_names": []}


def test_netns_names_are_the_sorted_configured_namespaces():
    config = {"netns": {"name": {"zeta": {}, "alpha": {}, "mid": {}}}}
    assert _mapper(ROLLING).parse_config(config)["netns_names"] == ["alpha", "mid", "zeta"]


def test_parse_helpers_left_the_mapper_class():
    source = MAPPER.read_text()
    assert "_parse_" not in source and "_as_list" not in source
    assert "parse_interfaces_of_type" not in source and "parse_single_interface" not in source
    assert "from .virtual_ethernet_config_parse import parse_config" in source
    parse = PARSE.read_text()
    assert "from .ethernet_config_parse import" in parse
    for helper in ("config_list", "parse_dhcp_options", "parse_dhcpv6_options", "parse_vif", "parse_vif_s"):
        assert helper in parse, helper
    assert "parse_common" not in parse


# ==================== Router ====================


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "raise": None}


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

        def create_virtual_ethernet_batch(self):
            return VirtualEthernetInterfaceBuilderMixin(version)

        def execute_batch(self, batch):
            if commit["raise"] is not None:
                raise commit["raise"]
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append([(item["op"], item["path"]) for item in batch.get_operations()])
            return SimpleNamespace(status=commit["status"], result=None, error=commit["error"])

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


def _batch(client, *ops, interface="veth1"):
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
    assert [row["name"] for row in response.json()["interfaces"]] == ["veth1", "veth2", "veth3"]
    assert response.json()["netns_names"] == ["blue", "red"]
    assert refreshes == [True]


def test_get_config_goes_through_the_registry_mapper(monkeypatch, commit):
    """A hand walk in the handler would not see this parse."""
    marker = {"interfaces": [{"name": "veth9", "type": "virtual-ethernet"}], "total": 1, "netns_names": ["x"]}
    monkeypatch.setattr(VirtualEthernetInterfaceMapper, "parse_config", lambda self, full_config: marker)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    body = client.get(f"{URL}/config").json()
    assert body["total"] == 1 and [row["name"] for row in body["interfaces"]] == ["veth9"]
    assert body["netns_names"] == ["x"]


def test_get_config_parse_failure_is_500(monkeypatch, commit):
    def boom(self, full_config):
        raise RuntimeError("boom")

    monkeypatch.setattr(VirtualEthernetInterfaceMapper, "parse_config", boom)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/config")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}


@pytest.mark.parametrize("version,supported", [("1.4.3", False), (ROLLING, True)])
def test_capabilities_route_is_the_builder(monkeypatch, commit, version, supported):
    client, _, _ = _client(monkeypatch, commit, version)
    response = client.get(f"{URL}/capabilities")
    assert response.status_code == 200
    assert response.json() == VirtualEthernetInterfaceBuilderMixin(version).get_capabilities()
    assert response.json()["features"]["netns"]["supported"] is supported
    assert response.json()["features"]["address_ipv6_network"]["supported"] is supported
    assert response.json()["values"]["vif_s_protocol"] == ["802.1ad", "802.1q"]
    assert "version_info" not in response.json()


def test_batch_splits_values_onto_builder_paths(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(
        client,
        ("set_peer_name", "veth2"),
        ("set_peer_interface", "veth2"),
        ("set_interface_description", "uplink"),
        ("set_interface_address", "2001:db8::1/64"),
        ("delete_interface_mtu", None),
        ("set_interface_vrf", "red"),
        ("set_interface_disable", None),
        ("set_dhcp_options_client_id", "00:53:00"),
        ("set_dhcpv6_options_pd", "0"),
        ("set_dhcpv6_options_pd_interface_sla_id", "0:dum0:2"),
        ("set_vif_address", "100:2001:db8::1/64"),
        ("set_vif_egress_qos", "100:0:1 1:6"),
        ("set_vif_ip_adjust_mss", "100:clamp-mss-to-pmtu"),
        ("set_vif_dhcpv6_options_pd", "100:0"),
        ("set_vif_s_protocol", "200:802.1q"),
        ("set_vif_s_dhcpv6_options_pd", "200:0"),
        ("set_vif_c_mtu", "200:30:1500"),
        ("set_vif_c_mac", "200:30:00:53:00:00:00:02"),
        ("set_vif_c_dhcpv6_options_pd", "200:30:0"),
        ("set_vif_c_dhcpv6_options_pd_interface_address", "200:30:0:dum0:1"),
        ("delete_vif_c_mirror", "200:30"),
        ("delete_vif_s_ipv6_address", "200"),
        ("set_vif_ip_enable_directed_broadcast", "100"),
    )
    assert response.status_code == 200
    assert response.json() == {"success": True, "data": None, "error": None}
    vif = BASE + ["vif", "100"]
    vif_s = BASE + ["vif-s", "200"]
    vif_c = vif_s + ["vif-c", "30"]
    assert executed == [[
        ("set", BASE + ["peer-name", "veth2"]),
        ("set", PEER + ["peer-name", "veth1"]),
        ("set", BASE + ["description", "uplink"]),
        ("set", BASE + ["address", "2001:db8::1/64"]),
        ("delete", BASE + ["mtu"]),
        ("set", BASE + ["vrf", "red"]),
        ("set", BASE + ["disable"]),
        ("set", BASE + ["dhcp-options", "client-id", "00:53:00"]),
        ("set", BASE + ["dhcpv6-options", "pd", "0"]),
        ("set", BASE + ["dhcpv6-options", "pd", "0", "interface", "dum0", "sla-id", "2"]),
        ("set", vif + ["address", "2001:db8::1/64"]),
        ("set", vif + ["egress-qos", "0:1 1:6"]),
        ("set", vif + ["ip", "adjust-mss", "clamp-mss-to-pmtu"]),
        ("set", vif + ["dhcpv6-options", "pd", "0"]),
        ("set", vif_s + ["protocol", "802.1q"]),
        ("set", vif_s + ["dhcpv6-options", "pd", "0"]),
        ("set", vif_c + ["mtu", "1500"]),
        ("set", vif_c + ["mac", "00:53:00:00:00:02"]),
        ("set", vif_c + ["dhcpv6-options", "pd", "0"]),
        ("set", vif_c + ["dhcpv6-options", "pd", "0", "interface", "dum0", "address", "1"]),
        ("delete", vif_c + ["mirror"]),
        ("delete", vif_s + ["ipv6", "address"]),
        ("set", vif + ["ip", "enable-directed-broadcast"]),
    ]]


def test_batch_deletes_both_ends_of_the_pair(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), ("delete_peer_interface", "veth2"))
    assert response.status_code == 200
    assert executed == [[("delete", BASE), ("delete", PEER)]]


def test_batch_re_pairs_in_one_commit(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(
        client, ("set_peer_name", "veth3"), ("set_peer_interface", "veth3"), ("delete_peer_interface", "veth2"),
    )
    assert response.status_code == 200
    veth3 = ["interfaces", "virtual-ethernet", "veth3"]
    assert executed == [[
        ("set", BASE + ["peer-name", "veth3"]),
        ("set", veth3 + ["peer-name", "veth1"]),
        ("delete", PEER),
    ]]


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
@pytest.mark.parametrize("op", ["set_peer_name", "set_peer_interface", "delete_peer_interface"])
@pytest.mark.parametrize("peer,reason", [
    ("eth0", "must be a vethN interface name"),
    ("veth1a", "must be a vethN interface name"),
    ("veth2\n", "must be a vethN interface name"),
    ("veth2 peer-name veth9", "must be a vethN interface name"),
    ("veth2:veth3", "must be a vethN interface name"),
    ("veth1", "cannot be the interface itself"),
])
def test_batch_rejects_a_bad_peer_without_commit(monkeypatch, commit, version, op, peer, reason):
    client, executed, _ = _client(monkeypatch, commit, version)
    response = _batch(client, ("set_interface_description", "uplink"), (op, peer))
    assert response.status_code == 400
    assert response.json()["detail"] == f"{UNSUPPORTED}virtual-ethernet peer-name {reason}"
    assert executed == []


@pytest.mark.parametrize(
    "op,value,detail",
    [
        ("set_interface_mtu", None, "Operation 'set_interface_mtu' requires a value"),
        ("set_peer_name", None, "Operation 'set_peer_name' requires a value"),
        ("set_peer_interface", "", "Operation 'set_peer_interface' requires a value"),
        ("delete_peer_interface", None, "Operation 'delete_peer_interface' requires a value"),
        ("set_netns", "", "Operation 'set_netns' requires a value"),
        ("set_vif_c_mtu", "200:1500", "Operation 'set_vif_c_mtu' requires value in 'param1:param2:param3' format"),
        ("delete_vif", "", "Operation 'delete_vif' requires a value"),
        ("delete_vif_c", "200:", "Operation 'delete_vif_c' requires value in 'param1:param2' format"),
        ("set_vif_mtu", ":1500", "Operation 'set_vif_mtu' requires value in 'param1:param2' format"),
        ("set_vif_dhcpv6_options_pd", "100:", "Operation 'set_vif_dhcpv6_options_pd' requires value in 'param1:param2' format"),
        ("set_nope", "1", "Unknown operation: set_nope"),
        # A bare interface node: the device refuses one without peer-name.
        ("set_interface", None, "Unknown operation: set_interface"),
        # Ops the beta builder had and the ethernet op names replaced.
        ("set_description", "uplink", "Unknown operation: set_description"),
        ("set_address", "192.0.2.1/24", "Unknown operation: set_address"),
        ("delete_addresses", None, "Unknown operation: delete_addresses"),
        ("set_mtu", "1500", "Unknown operation: set_mtu"),
        ("set_vrf", "red", "Unknown operation: set_vrf"),
        ("set_disable", None, "Unknown operation: set_disable"),
        ("set_dhcpv6_options_pd_instance", "0", "Unknown operation: set_dhcpv6_options_pd_instance"),
        ("delete_vif_ip_settings", "100", "Unknown operation: delete_vif_ip_settings"),
        ("delete_vif_s_ipv6_settings", "200", "Unknown operation: delete_vif_s_ipv6_settings"),
        ("delete_vif_c_addresses", "200:30", "Unknown operation: delete_vif_c_addresses"),
        ("set_vif_ip_adjust_mss_clamp_to_pmtu", "100", "Unknown operation: set_vif_ip_adjust_mss_clamp_to_pmtu"),
        # Leaves the interface level does not have on either lab.
        ("set_interface_mac", "00:53:00:00:00:01", "Unknown operation: set_interface_mac"),
        ("set_ip_adjust_mss", "1400", "Unknown operation: set_ip_adjust_mss"),
        ("set_ipv6_address_autoconf", None, "Unknown operation: set_ipv6_address_autoconf"),
        ("set_ipv6_address_interface_identifier", "::1:2", "Unknown operation: set_ipv6_address_interface_identifier"),
        ("set_redirect", "eth2", "Unknown operation: set_redirect"),
        ("set_mirror_ingress", "eth2", "Unknown operation: set_mirror_ingress"),
        ("set_disable_link_detect", None, "Unknown operation: set_disable_link_detect"),
        # Pseudo-ethernet and ethernet leaves this tree does not have.
        ("set_source_interface", "eth1", "Unknown operation: set_source_interface"),
        ("set_interface_speed", "1000", "Unknown operation: set_interface_speed"),
        ("_mapper", None, "Invalid operation: _mapper"),
        ("_checked_peer", "veth2", "Invalid operation: _checked_peer"),
        ("_versioned_path", "netns", "Invalid operation: _versioned_path"),
        ("get_capabilities", None, "Invalid operation: get_capabilities"),
    ],
)
def test_batch_rejects_bad_ops_without_commit(monkeypatch, commit, op, value, detail):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == detail
    assert executed == []


@pytest.mark.parametrize(
    "op,value,node",
    [
        ("set_netns", "blue", "netns"),
        ("delete_netns", None, "netns"),
        ("set_dhcpv6_options_no_request_dns", None, "dhcpv6-options no-request-dns"),
        ("delete_dhcpv6_options_no_request_domain_name", None, "dhcpv6-options no-request-domain-name"),
        ("set_vif_dhcpv6_options_no_request_dns", "100", "dhcpv6-options no-request-dns"),
        ("set_vif_s_dhcpv6_options_no_request_domain_name", "200", "dhcpv6-options no-request-domain-name"),
        ("set_vif_c_dhcpv6_options_no_request_dns", "200:30", "dhcpv6-options no-request-dns"),
        ("set_vif_ipv6_address_interface_identifier", "100:::1:2", "ipv6 address interface-identifier"),
        ("delete_vif_s_ipv6_address_interface_identifier", "200", "ipv6 address interface-identifier"),
        ("delete_vif_c_ipv6_address_interface_identifier", "200:30", "ipv6 address interface-identifier"),
        ("set_vif_c_ipv6_address_interface_identifier", "200:30:::1:2", "ipv6 address interface-identifier"),
    ],
)
def test_v15_only_ops_are_400_on_14_without_commit(monkeypatch, commit, op, value, node):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == f"{UNSUPPORTED}virtual-ethernet {node} is not supported on this device"
    assert executed == []


def test_v15_only_ops_commit_on_rolling(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(
        client,
        ("set_netns", "blue"),
        ("delete_netns", None),
        ("set_dhcpv6_options_no_request_dns", None),
        ("set_vif_dhcpv6_options_no_request_dns", "100"),
        ("set_vif_c_ipv6_address_interface_identifier", "200:30:::1:2"),
    )
    assert response.status_code == 200
    assert executed == [[
        ("set", BASE + ["netns", "blue"]),
        ("delete", BASE + ["netns"]),
        ("set", BASE + ["dhcpv6-options", "no-request-dns"]),
        ("set", BASE + ["vif", "100", "dhcpv6-options", "no-request-dns"]),
        ("set", BASE + ["vif-s", "200", "vif-c", "30", "ipv6", "address", "interface-identifier", "::1:2"]),
    ]]


def test_failed_commit_is_success_false(monkeypatch, commit):
    commit.update(status=400, error="Remote peer name must be set for \"veth1\"!")
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"))
    assert response.status_code == 200
    assert response.json() == {
        "success": False, "data": None, "error": "Remote peer name must be set for \"veth1\"!",
    }


def test_empty_batch_stays_500(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client)
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}
    assert executed == []


def test_commit_exception_is_500(monkeypatch, commit):
    commit.update({"raise": RuntimeError("device unreachable")})
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"))
    assert response.status_code == 500
    assert response.json()["detail"] == "Internal server error"


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", f"{URL}/capabilities", None),
        ("get", f"{URL}/config", None),
        ("post", f"{URL}/batch", {"interface": "veth1", "operations": [{"op": "delete_interface"}]}),
    ],
)
def test_no_session_400_passes_through(monkeypatch, commit, method, path, body):
    error = HTTPException(status_code=400, detail="No active VyOS session")
    client, executed, _ = _client(monkeypatch, commit, "1.4.3", session_error=error)
    response = client.request(method.upper(), path, json=body)
    assert response.status_code == 400
    assert response.json()["detail"] == "No active VyOS session"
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
    assert "op_type ==" not in source
    assert "full_config.get(" not in source
    assert "virtual_ethernet_versions" not in source
    assert "parse_interfaces_of_type" not in source
    assert 'CommandMapperRegistry.get_mapper("interface_virtual_ethernet"' in source
    assert "VirtualEthernetConfigResponse(**mapper.parse_config(full_config))" in source
    assert "name_pattern=VIRTUAL_ETHERNET_NAME_PATTERN" in source
    assert "FeatureGroup.VIRTUAL_ETHERNET" in source
    assert "await run_in_threadpool(service.get_full_config, refresh)" in source


def test_name_pattern_is_the_lab_tag_regex_defined_once():
    assert VIRTUAL_ETHERNET_NAME_PATTERN == r"veth[0-9]+"
    assert VIRTUAL_ETHERNET_NAME_PATTERN is mapper_module.VIRTUAL_ETHERNET_NAME_PATTERN
    assert re.fullmatch(VIRTUAL_ETHERNET_NAME_PATTERN, "veth0")
    assert "veth[" not in ROUTER.read_text()
    assert MAPPER.read_text().count('r"veth[0-9]+"') == 1


@pytest.mark.parametrize("name", ["", " ", "veth1a", "eth0", "veth1\n", "veth", "vethX", "veth1.100", "VETH1", "veth1;x", " veth1"])
def test_batch_rejects_a_name_the_lab_regex_refuses(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid interface name"
    assert executed == []


@pytest.mark.parametrize("name", ["veth0", "veth1", "veth4094", "veth00"])
def test_batch_accepts_every_lab_name_form(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 200
    assert executed == [[("delete", ["interfaces", "virtual-ethernet", name])]]
