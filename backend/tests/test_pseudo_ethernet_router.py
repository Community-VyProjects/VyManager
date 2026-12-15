"""Pseudo-ethernet router: registry config parse, builder capabilities, shared batch dispatch.

GET /config returns ``mapper.parse_config(full_config)`` through the response
models (every section present at all four levels); GET /capabilities is the
builder's; POST /batch runs builder ops through ``run_interface_batch``
(colon-split values, the lab name regex, 400 for missing or short values,
unknown ops and version-gated ops, and no commit when any op is refused).
"""

import ast
import re
from pathlib import Path
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.interfaces.ethernet import EthernetInterfacesConfigResponse
from routers.interfaces.pseudo_ethernet import PSEUDO_ETHERNET_NAME_PATTERN, PseudoEthernetConfigResponse
from vyos_builders.interfaces.pseudo_ethernet import PseudoEthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper
from vyos_mappers.interfaces.pseudo_ethernet import PseudoEthernetInterfaceMapper

MODULE = "routers.interfaces.pseudo_ethernet"
ROUTER = Path(__file__).resolve().parents[1] / "routers/interfaces/pseudo_ethernet.py"
MAPPER = Path(__file__).resolve().parents[1] / "vyos_mappers/interfaces/pseudo_ethernet.py"
ROLLING = "2026.09.23-0027-rolling"
BASE = ["interfaces", "pseudo-ethernet", "peth1"]
URL = "/vyos/pseudo-ethernet"


def _sub(extra=None):
    """Every leaf the interface and its vifs share, in device JSON shape."""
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


def _tree():
    return {
        "interfaces": {
            "pseudo-ethernet": {
                "peth1": _sub({
                    "source-interface": "eth1",
                    "mode": "bridge",
                    "anycast-gateway": {},
                    "vif": {"100": _sub({"egress-qos": "0:1", "ingress-qos": "2:3"})},
                    "vif-s": {"200": _sub({"protocol": "802.1q", "vif-c": {"30": _sub()}})},
                }),
                "peth2": {
                    "source-interface": "eth2",
                    **BARE,
                    "vif": {"10": dict(BARE)},
                    "vif-s": {"20": {**BARE, "vif-c": {"3": dict(BARE)}}},
                },
                "peth3": {},
            },
            # A neighbour type the walk must not read.
            "ethernet": {"eth1": {"description": "physical"}},
        }
    }


def _check_sub(row):
    assert row.addresses == ["192.0.2.1/24", "2001:db8::1/64"]
    assert (row.description, row.mtu, row.mac, row.vrf) == ("uplink", "1500", "00:53:00:00:00:01", "red")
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
    mapper = CommandMapperRegistry.get_mapper("interface_pseudo_ethernet", version)
    assert isinstance(mapper, PseudoEthernetInterfaceMapper)
    return mapper


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_parse_config_fills_every_leaf_through_the_response_model(version):
    response = PseudoEthernetConfigResponse(**_mapper(version).parse_config(_tree()))
    rows = {row.name: row for row in response.interfaces}
    assert list(rows) == ["peth1", "peth2", "peth3"]
    peth1 = rows["peth1"]
    _check_sub(peth1)
    assert (peth1.type, peth1.source_interface, peth1.mode) == ("pseudo-ethernet", "eth1", "bridge")
    assert peth1.anycast_gateway is True

    (vif,) = peth1.vif
    assert vif.vlan_id == "100"
    _check_sub(vif)
    assert (vif.egress_qos, vif.ingress_qos) == ("0:1", "2:3")
    (vif_s,) = peth1.vif_s
    assert (vif_s.vlan_id, vif_s.protocol) == ("200", "802.1q")
    _check_sub(vif_s)
    (vif_c,) = vif_s.vif_c
    assert vif_c.vlan_id == "30"
    _check_sub(vif_c)

    peth2 = rows["peth2"]
    assert (peth2.source_interface, peth2.mode, peth2.anycast_gateway) == ("eth2", None, False)
    _check_bare(peth2)
    _check_bare(peth2.vif[0])
    assert (peth2.vif[0].egress_qos, peth2.vif[0].ingress_qos) == (None, None)
    _check_bare(peth2.vif_s[0])
    assert peth2.vif_s[0].protocol is None
    _check_bare(peth2.vif_s[0].vif_c[0])

    peth3 = rows["peth3"]
    assert peth3.mirror.configured is False
    assert peth3.vif == [] and peth3.vif_s == [] and peth3.source_interface is None

    assert response.total == 3
    assert set(response.model_dump()) == {"interfaces", "total"}


def test_parse_shape_is_the_ethernet_shape_for_shared_leaves():
    """Field-for-field: the screen reuses the ethernet form types."""
    own = _mapper(ROLLING).parse_config(_tree())["interfaces"][0]
    ethernet_tree = {"interfaces": {"ethernet": {"eth1": _tree()["interfaces"]["pseudo-ethernet"]["peth1"]}}}
    ethernet_mapper = cast(EthernetInterfaceMapper, CommandMapperRegistry.get_mapper("interface_ethernet", ROLLING))
    ethernet = ethernet_mapper.parse_config(ethernet_tree)["interfaces"][0]
    assert own["vif"] == ethernet["vif"]
    assert own["vif_s"] == ethernet["vif_s"]
    own_only = {"source_interface", "mode", "anycast_gateway"}
    assert set(own) - set(ethernet) == own_only
    for key in set(own) & set(ethernet) - {"name", "type"}:
        assert own[key] == ethernet[key], key
    assert set(own) == {
        "name", "type", "addresses", "description", "mtu", "mac", "vrf", "disable",
        "disable_link_detect", "redirect", "mirror", "dhcp_options", "dhcpv6_options",
        "ip", "ipv6", "vif", "vif_s",
    } | own_only
    # The ethernet response model still accepts its own parse.
    EthernetInterfacesConfigResponse(**ethernet_mapper.parse_config(ethernet_tree))


def test_response_model_drops_nothing_the_parse_returns():
    parsed = _mapper(ROLLING).parse_config(_tree())
    assert PseudoEthernetConfigResponse(**parsed).model_dump() == parsed


@pytest.mark.parametrize("full_config", [
    {}, {"interfaces": {}}, {"interfaces": {"pseudo-ethernet": {}}}, {"interfaces": {"ethernet": {"eth0": {}}}},
])
def test_unconfigured_returns_the_same_shape(full_config):
    assert _mapper("1.4.3").parse_config(full_config) == {"interfaces": [], "total": 0}


def test_parse_helpers_left_the_mapper_class():
    source = MAPPER.read_text()
    assert "_parse_" not in source and "_as_list" not in source
    assert "parse_interfaces_of_type" not in source and "parse_single_interface" not in source
    assert "from .pseudo_ethernet_config_parse import parse_config" in source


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

        def create_pseudo_ethernet_batch(self):
            return PseudoEthernetInterfaceBuilderMixin(version)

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


def _batch(client, *ops, interface="peth1"):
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
    assert [row["name"] for row in response.json()["interfaces"]] == ["peth1", "peth2", "peth3"]
    assert refreshes == [True]


def test_get_config_goes_through_the_registry_mapper(monkeypatch, commit):
    """A hand walk in the handler would not see this parse."""
    marker = {"interfaces": [{"name": "peth9", "type": "pseudo-ethernet"}], "total": 1}
    monkeypatch.setattr(PseudoEthernetInterfaceMapper, "parse_config", lambda self, full_config: marker)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    body = client.get(f"{URL}/config").json()
    assert body["total"] == 1 and [row["name"] for row in body["interfaces"]] == ["peth9"]


def test_get_config_parse_failure_is_500(monkeypatch, commit):
    def boom(self, full_config):
        raise RuntimeError("boom")

    monkeypatch.setattr(PseudoEthernetInterfaceMapper, "parse_config", boom)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/config")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}


@pytest.mark.parametrize("version,supported", [("1.4.3", False), (ROLLING, True)])
def test_capabilities_route_is_the_builder(monkeypatch, commit, version, supported):
    client, _, _ = _client(monkeypatch, commit, version)
    response = client.get(f"{URL}/capabilities")
    assert response.status_code == 200
    assert response.json() == PseudoEthernetInterfaceBuilderMixin(version).get_capabilities()
    assert response.json()["features"]["anycast_gateway"]["supported"] is supported
    assert response.json()["values"]["mode"] == ["private", "vepa", "bridge", "passthru"]


def test_batch_splits_values_onto_builder_paths(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(
        client,
        ("set_interface", None),
        ("set_source_interface", "eth1"),
        ("set_mode", "passthru"),
        ("set_interface_description", "uplink"),
        ("set_interface_mac", "00:53:00:00:00:01"),
        ("set_interface_address", "2001:db8::1/64"),
        ("delete_interface_mtu", None),
        ("set_ip_adjust_mss", "clamp-mss-to-pmtu"),
        ("set_vif_address", "100:2001:db8::1/64"),
        ("set_vif_egress_qos", "100:0:1 1:6"),
        ("set_vif_s_protocol", "200:802.1q"),
        ("set_vif_c_mtu", "200:30:1500"),
        ("set_vif_c_mac", "200:30:00:53:00:00:00:02"),
        ("set_dhcpv6_options_pd_interface_sla_id", "0:dum0:2"),
        ("set_vif_c_dhcpv6_options_pd_interface_address", "200:30:0:dum0:1"),
        ("delete_vif_c_mirror", "200:30"),
        ("delete_vif_s_ipv6_address", "200"),
        ("set_ip_enable_directed_broadcast", None),
    )
    assert response.status_code == 200
    assert response.json() == {"success": True, "data": None, "error": None}
    vif_c = BASE + ["vif-s", "200", "vif-c", "30"]
    assert executed == [[
        ("set", BASE),
        ("set", BASE + ["source-interface", "eth1"]),
        ("set", BASE + ["mode", "passthru"]),
        ("set", BASE + ["description", "uplink"]),
        ("set", BASE + ["mac", "00:53:00:00:00:01"]),
        ("set", BASE + ["address", "2001:db8::1/64"]),
        ("delete", BASE + ["mtu"]),
        ("set", BASE + ["ip", "adjust-mss", "clamp-mss-to-pmtu"]),
        ("set", BASE + ["vif", "100", "address", "2001:db8::1/64"]),
        ("set", BASE + ["vif", "100", "egress-qos", "0:1 1:6"]),
        ("set", BASE + ["vif-s", "200", "protocol", "802.1q"]),
        ("set", vif_c + ["mtu", "1500"]),
        ("set", vif_c + ["mac", "00:53:00:00:00:02"]),
        ("set", BASE + ["dhcpv6-options", "pd", "0", "interface", "dum0", "sla-id", "2"]),
        ("set", vif_c + ["dhcpv6-options", "pd", "0", "interface", "dum0", "address", "1"]),
        ("delete", vif_c + ["mirror"]),
        ("delete", BASE + ["vif-s", "200", "ipv6", "address"]),
        ("set", BASE + ["ip", "enable-directed-broadcast"]),
    ]]


@pytest.mark.parametrize(
    "op,value,detail",
    [
        ("set_interface_mtu", None, "Operation 'set_interface_mtu' requires a value"),
        ("set_source_interface", None, "Operation 'set_source_interface' requires a value"),
        ("set_mode", "", "Operation 'set_mode' requires a value"),
        ("set_vif_c_mtu", "200:1500", "Operation 'set_vif_c_mtu' requires value in 'param1:param2:param3' format"),
        ("delete_vif", "", "Operation 'delete_vif' requires a value"),
        ("delete_vif_c", "200:", "Operation 'delete_vif_c' requires value in 'param1:param2' format"),
        ("set_vif_mtu", ":1500", "Operation 'set_vif_mtu' requires value in 'param1:param2' format"),
        ("set_nope", "1", "Unknown operation: set_nope"),
        # Ops the beta builder had and the ethernet op names replaced.
        ("set_description", "uplink", "Unknown operation: set_description"),
        ("set_address", "192.0.2.1/24", "Unknown operation: set_address"),
        ("set_ip_adjust_mss_clamp_to_pmtu", None, "Unknown operation: set_ip_adjust_mss_clamp_to_pmtu"),
        ("delete_ip_settings", None, "Unknown operation: delete_ip_settings"),
        # Ethernet leaves the pseudo-ethernet tree does not have.
        ("set_interface_speed", "1000", "Unknown operation: set_interface_speed"),
        ("set_offload_gro", None, "Unknown operation: set_offload_gro"),
        ("_mapper", None, "Invalid operation: _mapper"),
        ("_versioned_path", "anycast-gateway", "Invalid operation: _versioned_path"),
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
        ("set_anycast_gateway", None, "anycast-gateway"),
        ("delete_anycast_gateway", None, "anycast-gateway"),
        ("set_dhcpv6_options_no_request_dns", None, "dhcpv6-options no-request-dns"),
        ("set_vif_dhcpv6_options_no_request_dns", "100", "dhcpv6-options no-request-dns"),
        ("set_vif_s_dhcpv6_options_no_request_domain_name", "200", "dhcpv6-options no-request-domain-name"),
        ("set_ipv6_address_interface_identifier", "::1:2", "ipv6 address interface-identifier"),
        ("delete_vif_c_ipv6_address_interface_identifier", "200:30", "ipv6 address interface-identifier"),
        ("set_vif_c_ipv6_address_interface_identifier", "200:30:::1:2", "ipv6 address interface-identifier"),
    ],
)
def test_v15_only_ops_are_400_on_14_without_commit(monkeypatch, commit, op, value, node):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == (
        "Operation is not supported on this VyOS version: "
        f"pseudo-ethernet {node} is not supported on this device"
    )
    assert executed == []


def test_v15_only_ops_commit_on_rolling(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(
        client,
        ("set_anycast_gateway", None),
        ("set_vif_dhcpv6_options_no_request_dns", "100"),
        ("set_vif_c_ipv6_address_interface_identifier", "200:30:::1:2"),
    )
    assert response.status_code == 200
    assert executed == [[
        ("set", BASE + ["anycast-gateway"]),
        ("set", BASE + ["vif", "100", "dhcpv6-options", "no-request-dns"]),
        ("set", BASE + ["vif-s", "200", "vif-c", "30", "ipv6", "address", "interface-identifier", "::1:2"]),
    ]]


def test_failed_commit_is_success_false(monkeypatch, commit):
    commit.update(status=400, error="Commit failed")
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"))
    assert response.status_code == 200
    assert response.json() == {"success": False, "data": None, "error": "Commit failed"}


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
        ("post", f"{URL}/batch", {"interface": "peth1", "operations": [{"op": "delete_interface"}]}),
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
    assert "pseudo_ethernet_versions" not in source
    assert "parse_interfaces_of_type" not in source
    assert 'CommandMapperRegistry.get_mapper("interface_pseudo_ethernet"' in source
    assert "PseudoEthernetConfigResponse(**mapper.parse_config(full_config))" in source
    assert "name_pattern=PSEUDO_ETHERNET_NAME_PATTERN" in source
    assert "FeatureGroup.PSEUDO_ETHERNET" in source


def test_name_pattern_is_the_lab_tag_regex():
    assert PSEUDO_ETHERNET_NAME_PATTERN == r"peth[0-9]+"
    assert re.fullmatch(PSEUDO_ETHERNET_NAME_PATTERN, "peth0")


@pytest.mark.parametrize("name", ["", " ", "peth1a", "eth0", "peth1\n", "peth", "peth1.100", "PETH1", "peth1;x", " peth1"])
def test_batch_rejects_a_name_the_lab_regex_refuses(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid interface name"
    assert executed == []


@pytest.mark.parametrize("name", ["peth0", "peth1", "peth4094", "peth00"])
def test_batch_accepts_every_lab_name_form(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_interface", None), interface=name)
    assert response.status_code == 200
    assert executed == [[("set", ["interfaces", "pseudo-ethernet", name])]]
