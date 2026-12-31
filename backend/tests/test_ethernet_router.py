"""Ethernet router: registry config parse, builder capabilities, shared batch dispatch.

GET /config returns ``mapper.parse_config(full_config)`` through the response
models (every section present, the EAPoL passphrase masked); GET /capabilities
is the builder's; POST /batch runs builder ops through ``run_interface_batch``
(colon-split values, 400 for missing or short values, unknown ops and
version-gated ops, and no commit when any op is refused).
"""

import ast
import asyncio
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Dict, cast

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

from routers.interfaces.ethernet import EthernetInterfacesConfigResponse, get_ethernet_transceiver
from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper

MODULE = "routers.interfaces.ethernet"
ROUTER = Path(__file__).resolve().parents[1] / "routers/interfaces/ethernet.py"
ROLLING = "2026.09.23-0027-rolling"
BASE = ["interfaces", "ethernet", "eth1"]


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


def _tree():
    coalesce: Dict[str, Any] = {flag: {} for flag in ("adaptive-rx", "adaptive-tx", "cqe-mode-rx", "cqe-mode-tx")}
    coalesce.update({"rx-usecs": "10", "tx-aggr-time-usecs": "20", "pkt-rate-high": "30"})
    return {
        "interfaces": {
            "ethernet": {
                "eth1": _sub({
                    "hw-id": "00:53:00:00:00:02",
                    "duplex": "full",
                    "speed": "1000",
                    "disable-flow-control": {},
                    "offload": {flag: {} for flag in ("gro", "gso", "hw-tc-offload", "lro", "rfs", "rps", "rx", "sg", "tso")},
                    "ring-buffer": {"rx": "512", "tx": "256"},
                    "switchdev": {},
                    "interrupt-coalescing": coalesce,
                    "eapol": {"ca-certificate": ["T-CA1", "T-CA2"], "certificate": "T-CERT", "passphrase": "s3cret"},
                    "evpn": {"uplink": {}},
                    "vif": {"100": _sub({"egress-qos": "0:1", "ingress-qos": "2:3"})},
                    "vif-s": {"200": _sub({"protocol": "802.1q", "vif-c": {"30": _sub()}})},
                }),
                "eth2": {"hw-id": "00:53:00:00:00:03", "mirror": {}, "eapol": {}},
            }
        }
    }


def _check_sub(row):
    assert row.addresses == ["192.0.2.1/24", "2001:db8::1/64"]
    assert (row.description, row.mtu, row.mac, row.vrf) == ("uplink", "1500", "00:53:00:00:00:01", "red")
    assert row.disable and row.disable_link_detect
    assert row.redirect == "eth2"
    assert (row.mirror.configured, row.mirror.ingress, row.mirror.egress) == (True, "eth2", "eth3")
    dhcp = row.dhcp_options
    assert (dhcp.client_id, dhcp.default_route_distance, dhcp.host_name) == ("client1", "10", "host1")
    assert dhcp.mtu and dhcp.no_default_route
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
    assert all(getattr(ip, flag) for flag in (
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


def test_parse_config_fills_every_leaf_through_the_response_model():
    mapper = CommandMapperRegistry.get_mapper("interface_ethernet", ROLLING)
    assert isinstance(mapper, EthernetInterfaceMapper)
    response = EthernetInterfacesConfigResponse(**mapper.parse_config(_tree()))
    rows = {row.name: row for row in response.interfaces}
    eth1 = rows["eth1"]
    _check_sub(eth1)
    assert (eth1.type, eth1.hw_id, eth1.duplex, eth1.speed) == ("ethernet", "00:53:00:00:00:02", "full", "1000")
    assert eth1.disable_flow_control and eth1.switchdev
    assert all(eth1.offload.model_dump().values())
    assert (eth1.ring_buffer.rx, eth1.ring_buffer.tx) == ("512", "256")
    coalesce = eth1.interrupt_coalescing
    assert coalesce.adaptive_rx and coalesce.adaptive_tx and coalesce.cqe_mode_rx and coalesce.cqe_mode_tx
    assert (coalesce.rx_usecs, coalesce.tx_aggr_time_usecs, coalesce.pkt_rate_high) == ("10", "20", "30")
    assert coalesce.tx_usecs is None
    assert eth1.eapol.configured is True
    assert eth1.eapol.ca_certificate == ["T-CA1", "T-CA2"]
    assert eth1.eapol.certificate == "T-CERT"
    assert eth1.evpn.uplink is True

    (vif,) = eth1.vif
    assert vif.vlan_id == "100"
    _check_sub(vif)
    assert (vif.egress_qos, vif.ingress_qos) == ("0:1", "2:3")
    (vif_s,) = eth1.vif_s
    assert (vif_s.vlan_id, vif_s.protocol) == ("200", "802.1q")
    _check_sub(vif_s)
    (vif_c,) = vif_s.vif_c
    assert vif_c.vlan_id == "30"
    _check_sub(vif_c)

    eth2 = rows["eth2"]
    assert eth2.mirror.configured is True and eth2.mirror.ingress is None
    assert eth2.eapol.configured is True and eth2.eapol.certificate is None
    assert eth2.addresses == [] and eth2.vif == [] and eth2.vif_s == []
    assert eth2.offload.gro is False and eth2.ip.disable_forwarding is False

    assert response.total == 2
    assert response.by_type == {"ethernet": 2}
    assert response.by_vrf == {"red": 1}


def test_eapol_passphrase_is_masked():
    mapper = CommandMapperRegistry.get_mapper("interface_ethernet", "1.4.3")
    assert isinstance(mapper, EthernetInterfaceMapper)
    parsed = mapper.parse_config(_tree())
    rows = {row["name"]: row for row in parsed["interfaces"]}
    assert rows["eth1"]["eapol"]["passphrase"] == "***"
    assert rows["eth2"]["eapol"]["passphrase"] is None
    assert "s3cret" not in repr(parsed)


def test_unconfigured_returns_the_same_shape():
    mapper = CommandMapperRegistry.get_mapper("interface_ethernet", "1.4.3")
    assert isinstance(mapper, EthernetInterfaceMapper)
    assert mapper.parse_config({}) == {"interfaces": [], "total": 0, "by_type": {"ethernet": 0}, "by_vrf": {}}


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

        def execute_batch(self, batch):
            if commit["raise"] is not None:
                raise commit["raise"]
            executed.append([(item["op"], item["path"]) for item in batch.get_operations()])
            return SimpleNamespace(status=commit["status"], result={}, error=commit["error"])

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


def _batch(client, *ops):
    return client.post("/vyos/ethernet/batch", json={
        "interface": "eth1",
        "operations": [{"op": op, "value": value} if value is not None else {"op": op} for op, value in ops],
    })


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_get_config_returns_the_mapper_parse(monkeypatch, commit, version):
    client, _, refreshes = _client(monkeypatch, commit, version, _tree())
    response = client.get("/vyos/ethernet/config?refresh=true")
    assert response.status_code == 200
    body = response.json()
    assert [row["name"] for row in body["interfaces"]] == ["eth1", "eth2"]
    assert body["interfaces"][0]["eapol"]["passphrase"] == "***"
    assert refreshes == [True]


@pytest.mark.parametrize("version,supported", [("1.4.3", False), (ROLLING, True)])
def test_capabilities_route_is_the_builder(monkeypatch, commit, version, supported):
    client, _, _ = _client(monkeypatch, commit, version)
    response = client.get("/vyos/ethernet/capabilities")
    assert response.status_code == 200
    assert response.json() == EthernetInterfaceBuilderMixin(version).get_capabilities()
    assert response.json()["features"]["switchdev"]["supported"] is supported


def test_batch_splits_values_onto_builder_paths(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(
        client,
        ("set_interface_description", "uplink"),
        ("set_interface_mac", "00:53:00:00:00:01"),
        ("delete_interface_mtu", None),
        ("set_vif_address", "100:2001:db8::1/64"),
        ("set_vif_c_mtu", "200:30:1500"),
        ("set_dhcpv6_options_pd_interface_sla_id", "0:dum0:2"),
        ("set_ip_enable_directed_broadcast", None),
    )
    assert response.status_code == 200
    assert response.json() == {"success": True, "data": {}, "error": None}
    assert executed == [[
        ("set", BASE + ["description", "uplink"]),
        ("set", BASE + ["mac", "00:53:00:00:00:01"]),
        ("delete", BASE + ["mtu"]),
        ("set", BASE + ["vif", "100", "address", "2001:db8::1/64"]),
        ("set", BASE + ["vif-s", "200", "vif-c", "30", "mtu", "1500"]),
        ("set", BASE + ["dhcpv6-options", "pd", "0", "interface", "dum0", "sla-id", "2"]),
        ("set", BASE + ["ip", "enable-directed-broadcast"]),
    ]]


@pytest.mark.parametrize(
    "op,value,detail",
    [
        ("set_interface_mtu", None, "Operation 'set_interface_mtu' requires a value"),
        ("set_vif_c_mtu", "200:1500", "Operation 'set_vif_c_mtu' requires value in 'param1:param2:param3' format"),
        ("set_eapol_passphrase", "", "Operation 'set_eapol_passphrase' requires a value"),
        ("delete_vif", "", "Operation 'delete_vif' requires a value"),
        ("delete_vif_c", "200:", "Operation 'delete_vif_c' requires value in 'param1:param2' format"),
        ("set_nope", "1", "Unknown operation: set_nope"),
        ("_mapper", None, "Invalid operation: _mapper"),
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
    "op,value",
    [
        ("set_switchdev", None),
        ("set_offload_rx", None),
        ("set_interrupt_coalescing_rx_usecs", "10"),
        ("set_vif_dhcpv6_options_no_request_dns", "100"),
        ("set_vif_c_ipv6_address_interface_identifier", "200:30:::1:2"),
    ],
)
def test_v15_only_ops_are_400_on_14_without_commit(monkeypatch, commit, op, value):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert "not supported on this device" in response.json()["detail"]
    assert executed == []


def test_v15_only_ops_commit_on_rolling(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_vif_c_ipv6_address_interface_identifier", "200:30:::1:2"))
    assert response.status_code == 200
    assert executed == [[
        ("set", BASE + ["vif-s", "200", "vif-c", "30", "ipv6", "address", "interface-identifier", "::1:2"]),
    ]]


def test_failed_commit_is_success_false(monkeypatch, commit):
    commit.update(status=400, error="Commit failed")
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"))
    assert response.status_code == 200
    assert response.json() == {"success": False, "data": {}, "error": "Commit failed"}


def test_commit_exception_is_500(monkeypatch, commit):
    commit.update({"raise": ValueError("empty batch")})
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"))
    assert response.status_code == 500
    assert response.json()["detail"] == "Internal server error"


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", "/vyos/ethernet/capabilities", None),
        ("get", "/vyos/ethernet/config", None),
        ("get", "/vyos/ethernet/eth1/transceiver", None),
        ("post", "/vyos/ethernet/batch", {"interface": "eth1", "operations": [{"op": "delete_interface"}]}),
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
    assert "op_type ==" not in source
    assert "float(" not in source
    assert "full_config.get(" not in source
    assert "ethernet_versions" not in source
    assert 'CommandMapperRegistry.get_mapper("interface_ethernet"' in source
    assert "run_interface_batch" in source


@pytest.mark.parametrize("name", ["", " ", "eth1.100", "bond0", "eth", "lan"])
def test_batch_rejects_a_name_the_lab_regex_refuses(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = client.post("/vyos/ethernet/batch", json={
        "interface": name,
        "operations": [{"op": "delete_interface"}],
    })
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid interface name"
    assert executed == []


@pytest.mark.parametrize("name", ["eth1", "lan0", "eno1", "ens3", "enp0s3", "enx001122334455"])
def test_batch_accepts_every_lab_name_form(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = client.post("/vyos/ethernet/batch", json={
        "interface": name,
        "operations": [{"op": "set_interface"}],
    })
    assert response.status_code == 200
    assert executed == [[("set", ["interfaces", "ethernet", name])]]


@pytest.mark.parametrize("name", ["lan0", "eno1", "ens3", "enp0s3", "enx001122334455"])
def test_transceiver_route_accepts_every_lab_name_form(name):
    import re as _re
    from vyos_mappers.interfaces.ethernet import ETHERNET_NAME_PATTERN

    assert _re.fullmatch(ETHERNET_NAME_PATTERN, name)


def test_transceiver_of_a_name_that_is_not_one_cli_word_is_400(monkeypatch, commit):
    """The lab tag regex takes any text after ``enp``; the mapper does not."""
    client, _, _ = _client(monkeypatch, commit, ROLLING)
    response = client.get("/vyos/ethernet/enp0 s3/transceiver")
    assert response.status_code == 400
    assert response.json()["detail"] == "interface must be an interface name"


@pytest.mark.parametrize("name", ["enp=$(id)", "enp0/../../all", "enp0/."])
def test_transceiver_of_a_name_the_op_wrapper_would_evaluate_is_400(monkeypatch, commit, name):
    """``eval declare -x enp=$(id)`` in the router's op wrapper runs ``id``."""
    client, _, _ = _client(monkeypatch, commit, ROLLING)

    with pytest.raises(HTTPException) as refused:
        asyncio.run(get_ethernet_transceiver(cast(Request, None), name))

    assert refused.value.status_code == 400
    assert refused.value.detail.startswith("interface must not contain '='")


def _capabilities_status(monkeypatch, commit, granted):
    client, _, _ = _client(monkeypatch, commit, ROLLING)

    async def gate(_request, feature):
        if feature.value not in granted:
            raise HTTPException(status_code=403, detail=f"no {feature.value}")

    monkeypatch.setattr(f"{MODULE}.require_read_permission", gate)
    response = client.get("/vyos/ethernet/capabilities")
    return response.status_code, response.json()


@pytest.mark.parametrize("granted", [{"ETHERNET"}, {"ETHERNET", "BONDING"}])
def test_capabilities_allow_ethernet_read(monkeypatch, commit, granted):
    status, _ = _capabilities_status(monkeypatch, commit, granted)
    assert status == 200


@pytest.mark.parametrize("granted", [set(), {"BONDING"}])
def test_capabilities_without_ethernet_read_is_the_ethernet_403(monkeypatch, commit, granted):
    status, body = _capabilities_status(monkeypatch, commit, granted)
    assert status == 403
    assert body["detail"] == "no ETHERNET"


def test_capabilities_keep_a_non_403_failure(monkeypatch, commit):
    client, _, _ = _client(monkeypatch, commit, ROLLING)

    async def gate(_request, feature):
        raise HTTPException(status_code=404, detail="No active VyOS instance")

    monkeypatch.setattr(f"{MODULE}.require_read_permission", gate)
    response = client.get("/vyos/ethernet/capabilities")
    assert response.status_code == 404
