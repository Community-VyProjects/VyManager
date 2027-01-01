"""Bonding, bridge, GENEVE, input, L2TPv3, loopback, MACsec, OpenVPN, PPPoE, pseudo-ethernet, SSTPC, tunnel, virtual-ethernet, VTI, VXLAN, wireless and WWAN routers: registry mapper, 400 passthrough, batch off the loop.

GET /config loads the mapper from ``CommandMapperRegistry`` for 1.4 and for
the rolling 1.5 string. A stub service records what the handlers send; the app
middleware records the event-loop thread so a device call made on it is caught.
"""

import ast
import importlib
import re
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.operations.operations import _INTERFACE_BUILDERS
from vyos_builders.interfaces.bonding import BondingInterfaceBuilderMixin
from vyos_builders.interfaces.bridge import BridgeInterfaceBuilderMixin
from vyos_builders.interfaces.geneve import GeneveInterfaceBuilderMixin
from vyos_builders.interfaces.input import InputInterfaceBuilderMixin
from vyos_builders.interfaces.l2tpv3 import L2TPv3InterfaceBuilderMixin
from vyos_builders.interfaces.loopback import LoopbackInterfaceBuilderMixin
from vyos_builders.interfaces.macsec import MacsecInterfaceBuilderMixin
from vyos_builders.interfaces.openvpn import OpenvpnInterfaceBuilderMixin
from vyos_builders.interfaces.pppoe import PppoeInterfaceBuilderMixin
from vyos_builders.interfaces.pseudo_ethernet import PseudoEthernetInterfaceBuilderMixin
from vyos_builders.interfaces.sstpc import SstpcInterfaceBuilderMixin
from vyos_builders.interfaces.tunnel import TunnelInterfaceBuilderMixin
from vyos_builders.interfaces.virtual_ethernet import VirtualEthernetInterfaceBuilderMixin
from vyos_builders.interfaces.vti import VtiInterfaceBuilderMixin
from vyos_builders.interfaces.vxlan import VxlanInterfaceBuilderMixin
from vyos_builders.interfaces.wireless import WirelessInterfaceBatchBuilder
from vyos_builders.interfaces.wwan import WwanInterfaceBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.config_sync.config_sync import SECTIONS
from vyos_mappers.interfaces.geneve import GeneveInterfaceMapper
from vyos_mappers.interfaces.input import InputInterfaceMapper
from vyos_mappers.interfaces.l2tpv3 import L2TPv3InterfaceMapper
from vyos_mappers.interfaces.loopback import LoopbackInterfaceMapper
from vyos_mappers.interfaces.macsec import MacsecInterfaceMapper
from vyos_mappers.interfaces.pppoe import PppoeInterfaceMapper
from vyos_mappers.interfaces.sstpc import SstpcInterfaceMapper
from vyos_mappers.interfaces.tunnel import TunnelInterfaceMapper
from vyos_mappers.interfaces.vti import VtiInterfaceMapper

BACKEND = Path(__file__).resolve().parents[1]
ROLLING = "2026.09.23-0027-rolling"

# (module, url prefix, CLI type, sample name, builder the batch route
#  constructs, feature group)
ROUTERS = [
    ("bonding", "/vyos/bonding", "bonding", "bond0",
     BondingInterfaceBuilderMixin, "BONDING"),
    ("bridge", "/vyos/bridge", "bridge", "br0",
     BridgeInterfaceBuilderMixin, "BRIDGE"),
    ("geneve", "/vyos/geneve", "geneve", "gnv0",
     GeneveInterfaceBuilderMixin, "GENEVE"),
    ("input", "/vyos/input", "input", "ifb0",
     InputInterfaceBuilderMixin, "INPUT_IFACE"),
    ("l2tpv3", "/vyos/l2tpv3", "l2tpv3", "l2tpeth0",
     L2TPv3InterfaceBuilderMixin, "INTERFACES"),
    ("loopback", "/vyos/loopback", "loopback", "lo",
     LoopbackInterfaceBuilderMixin, "LOOPBACK"),
    ("macsec", "/vyos/macsec", "macsec", "macsec0",
     MacsecInterfaceBuilderMixin, "MACSEC"),
    ("openvpn", "/vyos/openvpn", "openvpn", "vtun0",
     OpenvpnInterfaceBuilderMixin, "OPENVPN"),
    ("pppoe", "/vyos/pppoe", "pppoe", "pppoe0",
     PppoeInterfaceBuilderMixin, "PPPOE"),
    ("pseudo_ethernet", "/vyos/pseudo-ethernet", "pseudo-ethernet", "peth0",
     PseudoEthernetInterfaceBuilderMixin, "PSEUDO_ETHERNET"),
    ("sstpc", "/vyos/sstpc", "sstpc", "sstpc0",
     SstpcInterfaceBuilderMixin, "SSTPC"),
    ("tunnel", "/vyos/tunnel", "tunnel", "tun0",
     TunnelInterfaceBuilderMixin, "TUNNEL"),
    ("virtual_ethernet", "/vyos/virtual-ethernet", "virtual-ethernet", "veth0",
     VirtualEthernetInterfaceBuilderMixin, "VIRTUAL_ETHERNET"),
    ("vti", "/vyos/vti", "vti", "vti0",
     VtiInterfaceBuilderMixin, "VTI"),
    ("vxlan", "/vyos/vxlan", "vxlan", "vxlan0",
     VxlanInterfaceBuilderMixin, "VXLAN"),
    ("wireless", "/vyos/wireless", "wireless", "wlan0",
     WirelessInterfaceBatchBuilder, "WIRELESS"),
    ("wwan", "/vyos/wwan", "wwan", "wwan0",
     WwanInterfaceBatchBuilder, "WWAN"),
]
IDS = [row[0] for row in ROUTERS]


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.4"}


def _client(monkeypatch, commit, row, session=None, iface=None):
    module, _prefix, cli, name, _builder_cls, _group = row
    target = f"routers.interfaces.{module}"
    state = SimpleNamespace(executed=[], loop_threads=set(), device_threads=[], permissions=[])

    async def read(_req, feature):
        state.permissions.append(("read", feature.name))

    async def write(_req, feature):
        state.permissions.append(("write", feature.name))

    class Service:
        def get_version(self):
            return commit["version"]

        def get_full_config(self, refresh=False):
            state.device_threads.append(threading.current_thread())
            return {"interfaces": {cli: {name: iface or {"description": "lab"}}}}

        def execute_batch(self, batch):
            state.device_threads.append(threading.current_thread())
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            state.executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result=None, error=commit["error"])

    monkeypatch.setattr(f"{target}.require_read_permission", read)
    monkeypatch.setattr(f"{target}.require_write_permission", write)
    monkeypatch.setattr(
        f"{target}.get_session_vyos_service", session or (lambda _req: Service())
    )

    router = importlib.import_module(target).router
    app = FastAPI()

    @app.middleware("http")
    async def record_loop(request, call_next):
        state.loop_threads.add(threading.current_thread())
        return await call_next(request)

    app.include_router(router)
    return app, state


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
@pytest.mark.parametrize("row", ROUTERS, ids=IDS)
def test_config_parses_through_the_registry_mapper(monkeypatch, commit, row, version):
    commit["version"] = version
    app, state = _client(monkeypatch, commit, row)
    _module, prefix, cli, name, *_rest, group = row
    with TestClient(app) as http:
        resp = http.get(f"{prefix}/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert [(i["name"], i["description"]) for i in body["interfaces"]] == [(name, "lab")]
    assert body["total"] == 1
    assert state.permissions == [("read", group)]
    assert state.device_threads and not set(state.device_threads) & state.loop_threads


@pytest.mark.parametrize("row", ROUTERS, ids=IDS)
def test_batch_commits_off_the_event_loop(monkeypatch, commit, row):
    app, state = _client(monkeypatch, commit, row)
    _module, prefix, cli, name, *_rest, group = row
    with TestClient(app) as http:
        resp = http.post(f"{prefix}/batch", json={
            "interface": name,
            "operations": [{"op": "set_interface_description", "value": "uplink"}],
        })
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": None, "error": None}
    assert state.executed == [[
        {"op": "set", "path": ["interfaces", cli, name, "description", "uplink"]},
    ]]
    assert state.permissions == [("write", group)]
    assert len(state.loop_threads) == 1
    assert state.device_threads and not set(state.device_threads) & state.loop_threads


@pytest.mark.parametrize("row", ROUTERS, ids=IDS)
def test_failed_commit_reports_the_error(monkeypatch, commit, row):
    commit.update(status=400, error="Commit failed")
    app, _state = _client(monkeypatch, commit, row)
    _module, prefix, _cli, name, *_rest = row
    with TestClient(app) as http:
        resp = http.post(f"{prefix}/batch", json={
            "interface": name,
            "operations": [{"op": "delete_interface"}],
        })
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed"}


@pytest.mark.parametrize("row", ROUTERS, ids=IDS)
def test_empty_batch_stays_a_500(monkeypatch, commit, row):
    app, _state = _client(monkeypatch, commit, row)
    _module, prefix, _cli, name, *_rest = row
    with TestClient(app) as http:
        resp = http.post(f"{prefix}/batch", json={"interface": name, "operations": []})
    assert resp.status_code == 500
    assert resp.json() == {"detail": "Internal server error"}


@pytest.mark.parametrize("method, route", [
    ("get", "capabilities"),
    ("get", "config"),
    ("post", "batch"),
])
@pytest.mark.parametrize("row", ROUTERS, ids=IDS)
def test_session_lookup_400_survives(monkeypatch, commit, row, method, route):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active VyOS session")

    app, _state = _client(monkeypatch, commit, row, session=no_session)
    _module, prefix, _cli, name, *_rest = row
    with TestClient(app) as http:
        if method == "get":
            resp = http.get(f"{prefix}/{route}")
        else:
            resp = http.post(f"{prefix}/{route}", json={"interface": name, "operations": []})
    assert resp.status_code == 400
    assert resp.json() == {"detail": "No active VyOS session"}


@pytest.mark.parametrize("auth, expected", [
    ({"username": "vyos", "password": "s3cret"}, {"username": "vyos", "password": "***"}),
    ({"username": "vyos"}, {"username": "vyos", "password": None}),
])
def test_sstpc_config_masks_the_password(monkeypatch, commit, auth, expected):
    row = ROUTERS[IDS.index("sstpc")]
    app, _state = _client(
        monkeypatch, commit, row,
        iface={"server": "vpn.example.com", "authentication": auth},
    )
    with TestClient(app) as http:
        resp = http.get("/vyos/sstpc/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["interfaces"][0]["authentication"] == expected
    assert "s3cret" not in resp.text


def test_macsec_config_masks_every_key_and_lists_multi_leaves(monkeypatch, commit):
    cak = "0123456789abcdef0123456789abcdef"
    static_key = "00112233445566778899aabbccddeeff"
    peer_key = "ffeeddccbbaa99887766554433221100"
    row = ROUTERS[IDS.index("macsec")]
    app, _state = _client(
        monkeypatch, commit, row,
        iface={
            "description": "lab",
            "source-interface": "eth1",
            "address": "dhcp",
            "security": {
                "cipher": "gcm-aes-128",
                "encrypt": {},
                "mka": {"cak": cak, "ckn": "0011"},
                "static": {
                    "key": static_key,
                    "peer": {"P0": {"key": peer_key, "mac": "00:11:22:33:44:55"}, "P1": {"disable": {}}},
                },
            },
            "ipv6": {"address": {"eui64": ["2001:db8::/64", "2001:db8:1::/64"]}},
            "dhcp-options": {"reject": "192.0.2.9"},
            "dhcpv6-options": {"pd": {"0": {"length": "56", "interface": {"eth1": {"sla-id": "1"}}}}},
        },
    )
    with TestClient(app) as http:
        resp = http.get("/vyos/macsec/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert iface["addresses"] == ["dhcp"]
    assert iface["security"]["mka"] == {"cak": "***", "ckn": "0011", "priority": None}
    assert iface["security"]["static"] == {
        "key": "***",
        "peers": [
            {"name": "P0", "key": "***", "mac": "00:11:22:33:44:55", "disable": False},
            {"name": "P1", "key": None, "mac": None, "disable": True},
        ],
    }
    assert iface["ipv6"]["address_eui64"] == ["2001:db8::/64", "2001:db8:1::/64"]
    assert iface["dhcp_options"]["reject"] == ["192.0.2.9"]
    assert iface["dhcpv6_options"]["pd"] == {
        "0": {"length": "56", "interfaces": {"eth1": {"address": None, "sla_id": "1"}}},
    }
    for secret in (cak, static_key, peer_key):
        assert secret not in resp.text


@pytest.mark.parametrize("row", ROUTERS, ids=IDS)
def test_batch_route_constructs_its_builder(row):
    """The route builds its own builder; the service has no per-type factory."""
    builder_cls = row[4]
    source = (BACKEND / "routers" / "interfaces" / f"{row[0]}.py").read_text()
    assert f"batch = {builder_cls.__name__}(version=service.get_version())" in source
    assert not re.search(r"service\.create_\w+_batch\(", source)


def test_service_has_no_batch_factories():
    from vyos_service import VyOSService

    assert [name for name in dir(VyOSService) if re.fullmatch(r"create_\w+_batch", name)] == []


@pytest.mark.parametrize("row", ROUTERS, ids=IDS)
def test_handlers_import_nothing_and_skip_the_version_factory(row):
    """Imports sit at module top and the mapper comes from the registry."""
    source = (BACKEND / "routers" / "interfaces" / f"{row[0]}.py").read_text()
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef):
            inner = [n for n in ast.walk(node) if isinstance(n, (ast.Import, ast.ImportFrom))]
            assert not inner, f"{node.name} imports inside the handler"
    assert "_versions" not in source
    assert f'CommandMapperRegistry.get_mapper("interface_{row[0]}"' in source


GENEVE_TREE = {
    "address": ["192.0.2.1/24", "2001:db8::1/64"],
    "description": "overlay",
    "vrf": "blue",
    "mtu": "1450",
    "mac": "00:53:00:00:00:01",
    "disable": {},
    "remote": "2001:db8:98::1",
    "vni": "100",
    "port": "6082",
    "parameters": {
        "ip": {"df": "set", "tos": "16", "ttl": "64", "innerproto": {}},
        "ipv6": {"flowlabel": "0x1234"},
    },
    "ip": {
        "adjust-mss": "clamp-mss-to-pmtu",
        "arp-cache-timeout": "60",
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
        "accept-dad": "1",
        "adjust-mss": "1400",
        "base-reachable-time": "30",
        "disable-forwarding": {},
        "dup-addr-detect-transmits": "2",
        "source-validation": "loose",
        "address": {
            "autoconf": {},
            "eui64": "2001:db8:1::/64",
            "interface-identifier": "::1",
        },
    },
    "mirror": {"ingress": "eth1", "egress": "eth2"},
}


def test_geneve_config_parses_every_leaf_through_the_response_model(monkeypatch, commit):
    commit["version"] = ROLLING
    row = ROUTERS[IDS.index("geneve")]
    app, _state = _client(monkeypatch, commit, row, iface=GENEVE_TREE)
    with TestClient(app) as http:
        resp = http.get("/vyos/geneve/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "interfaces": [{
            "name": "gnv0",
            "type": "geneve",
            "addresses": ["192.0.2.1/24", "2001:db8::1/64"],
            "description": "overlay",
            "vrf": "blue",
            "mtu": "1450",
            "mac": "00:53:00:00:00:01",
            "disable": True,
            "remote": "2001:db8:98::1",
            "vni": "100",
            "port": "6082",
            "parameters_ip_df": "set",
            "parameters_ip_tos": "16",
            "parameters_ip_ttl": "64",
            "parameters_ip_innerproto": True,
            "parameters_ipv6_flowlabel": "0x1234",
            "ip_adjust_mss": "clamp-mss-to-pmtu",
            "ip_arp_cache_timeout": "60",
            "ip_disable_arp_filter": True,
            "ip_disable_forwarding": True,
            "ip_enable_arp_accept": True,
            "ip_enable_arp_announce": True,
            "ip_enable_arp_ignore": True,
            "ip_enable_directed_broadcast": True,
            "ip_enable_proxy_arp": True,
            "ip_proxy_arp_pvlan": True,
            "ip_source_validation": "strict",
            "ipv6_accept_dad": "1",
            "ipv6_adjust_mss": "1400",
            "ipv6_base_reachable_time": "30",
            "ipv6_disable_forwarding": True,
            "ipv6_dup_addr_detect_transmits": "2",
            "ipv6_source_validation": "loose",
            "ipv6_address_autoconf": True,
            "ipv6_address_eui64": ["2001:db8:1::/64"],
            "ipv6_address_no_default_link_local": False,
            "ipv6_address_interface_identifier": "::1",
            "mirror_configured": True,
            "mirror_ingress": "eth1",
            "mirror_egress": "eth2",
            "redirect": None,
        }],
        "total": 1,
        "by_type": {"geneve": 1},
        "by_vrf": {"blue": 1},
    }


def test_geneve_config_leaves_unset_flags_false(monkeypatch, commit):
    row = ROUTERS[IDS.index("geneve")]
    app, _state = _client(
        monkeypatch, commit, row,
        iface={"remote": "198.51.100.7", "vni": "100", "redirect": "ifb0"},
    )
    with TestClient(app) as http:
        resp = http.get("/vyos/geneve/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert (iface["remote"], iface["vni"], iface["redirect"]) == ("198.51.100.7", "100", "ifb0")
    assert iface["addresses"] == [] and iface["ipv6_address_eui64"] == []
    for key in (
        "disable", "parameters_ip_innerproto", "ip_disable_arp_filter",
        "ip_disable_forwarding", "ip_enable_arp_accept", "ip_enable_arp_announce",
        "ip_enable_arp_ignore", "ip_enable_directed_broadcast", "ip_enable_proxy_arp",
        "ip_proxy_arp_pvlan", "ipv6_disable_forwarding", "ipv6_address_autoconf",
        "ipv6_address_no_default_link_local", "mirror_configured",
    ):
        assert iface[key] is False, key
    assert iface["ipv6_address_interface_identifier"] is None


def test_geneve_config_reports_a_bare_mirror_node(monkeypatch, commit):
    """Deleting both mirror leaves leaves `mirror {}`; it still blocks redirect."""
    row = ROUTERS[IDS.index("geneve")]
    app, _state = _client(
        monkeypatch, commit, row,
        iface={"remote": "198.51.100.7", "vni": "100", "mirror": {}},
    )
    with TestClient(app) as http:
        resp = http.get("/vyos/geneve/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert iface["mirror_configured"] is True
    assert (iface["mirror_ingress"], iface["mirror_egress"]) == (None, None)


@pytest.mark.parametrize("full_config", [{}, {"interfaces": {}}, {"interfaces": {"geneve": {}}}])
def test_geneve_parse_config_without_interfaces(full_config):
    mapper = cast(GeneveInterfaceMapper, CommandMapperRegistry.get_mapper("interface_geneve", "1.4.3"))
    assert mapper.parse_config(full_config) == {
        "interfaces": [], "total": 0, "by_type": {"geneve": 0}, "by_vrf": {},
    }


def test_geneve_router_does_not_walk_the_config_tree():
    source = (BACKEND / "routers" / "interfaces" / "geneve.py").read_text()
    assert "full_config.get(" not in source and "full_config[" not in source
    assert "GeneveInterfacesConfigResponse(**mapper.parse_config(full_config))" in source


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_geneve_capabilities_serve_the_lab_value_lists(monkeypatch, commit, version):
    commit["version"] = version
    row = ROUTERS[IDS.index("geneve")]
    app, _state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.get("/vyos/geneve/capabilities")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["values"] == {
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
        "source_validation": ["strict", "loose", "disable"],
        "parameters_ip_df": ["set", "unset", "inherit"],
        "ipv6_accept_dad": ["0", "1", "2"],
    }
    # node.def `help: ... (default: 6081)` on both labs.
    assert body["defaults"] == {"port": "6081"}
    # 1.4 validates `address` as ip-host (2001:db8::/64 rejected); 1.5 accepts it.
    assert body["features"]["address_ipv6_network"]["supported"] is (version == ROLLING)


@pytest.mark.parametrize("name", ["eth0", "gnv", "gnv0 ", "gnv0\n", "gnv0;x", "GNV0"])
def test_geneve_batch_rejects_a_name_outside_the_lab_regex(monkeypatch, commit, name):
    row = ROUTERS[IDS.index("geneve")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/geneve/batch", json={
            "interface": name,
            "operations": [{"op": "set_interface_description", "value": "uplink"}],
        })
    assert resp.status_code == 400
    assert resp.json() == {"detail": "Invalid interface name"}
    assert state.executed == []


L2TPV3_TREE = {
    "address": ["192.0.2.1/24", "2001:db8::1/64"],
    "description": "pseudowire",
    "vrf": "blue",
    "mtu": "1400",
    "disable": {},
    "remote": "198.51.100.7",
    "source-address": "198.51.100.1",
    "tunnel-id": "10",
    "peer-tunnel-id": "20",
    "session-id": "30",
    "peer-session-id": "40",
    "encapsulation": "udp",
    "destination-port": "5001",
    "source-port": "5002",
    "ip": {
        "adjust-mss": "clamp-mss-to-pmtu",
        "arp-cache-timeout": "60",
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
        "accept-dad": "1",
        "adjust-mss": "1400",
        "base-reachable-time": "30",
        "disable-forwarding": {},
        "dup-addr-detect-transmits": "2",
        "source-validation": "loose",
        "address": {
            "autoconf": {},
            "eui64": "2001:db8:1::/64",
            "interface-identifier": "::1",
            "no-default-link-local": {},
        },
    },
    "mirror": {"ingress": "eth1", "egress": "eth2"},
}


def test_l2tpv3_config_parses_every_leaf_through_the_response_model(monkeypatch, commit):
    commit["version"] = ROLLING
    row = ROUTERS[IDS.index("l2tpv3")]
    app, _state = _client(monkeypatch, commit, row, iface=L2TPV3_TREE)
    with TestClient(app) as http:
        resp = http.get("/vyos/l2tpv3/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "interfaces": [{
            "name": "l2tpeth0",
            "type": "l2tpv3",
            "addresses": ["192.0.2.1/24", "2001:db8::1/64"],
            "description": "pseudowire",
            "vrf": "blue",
            "mtu": "1400",
            "disable": True,
            "remote": "198.51.100.7",
            "source_address": "198.51.100.1",
            "tunnel_id": "10",
            "peer_tunnel_id": "20",
            "session_id": "30",
            "peer_session_id": "40",
            "encapsulation": "udp",
            "destination_port": "5001",
            "source_port": "5002",
            "ip_adjust_mss": "clamp-mss-to-pmtu",
            "ip_arp_cache_timeout": "60",
            "ip_disable_arp_filter": True,
            "ip_disable_forwarding": True,
            "ip_enable_arp_accept": True,
            "ip_enable_arp_announce": True,
            "ip_enable_arp_ignore": True,
            "ip_enable_directed_broadcast": True,
            "ip_enable_proxy_arp": True,
            "ip_proxy_arp_pvlan": True,
            "ip_source_validation": "strict",
            "ipv6_accept_dad": "1",
            "ipv6_address_autoconf": True,
            "ipv6_address_eui64": ["2001:db8:1::/64"],
            "ipv6_address_interface_identifier": "::1",
            "ipv6_address_no_default_link_local": True,
            "ipv6_adjust_mss": "1400",
            "ipv6_base_reachable_time": "30",
            "ipv6_disable_forwarding": True,
            "ipv6_dup_addr_detect_transmits": "2",
            "ipv6_source_validation": "loose",
            "mirror_ingress": "eth1",
            "mirror_egress": "eth2",
        }],
        "total": 1,
        "by_type": {"l2tpv3": 1},
        "by_vrf": {"blue": 1},
    }


L2TPV3_REQUIRED = {
    "remote": "198.51.100.7",
    "source-address": "198.51.100.1",
    "tunnel-id": "10",
    "peer-tunnel-id": "20",
    "session-id": "30",
    "peer-session-id": "40",
}


def test_l2tpv3_config_leaves_unset_flags_false(monkeypatch, commit):
    row = ROUTERS[IDS.index("l2tpv3")]
    app, _state = _client(monkeypatch, commit, row, iface=L2TPV3_REQUIRED)
    with TestClient(app) as http:
        resp = http.get("/vyos/l2tpv3/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert (iface["remote"], iface["source_address"]) == ("198.51.100.7", "198.51.100.1")
    assert (iface["tunnel_id"], iface["peer_tunnel_id"]) == ("10", "20")
    assert (iface["session_id"], iface["peer_session_id"]) == ("30", "40")
    assert iface["addresses"] == [] and iface["ipv6_address_eui64"] == []
    for key in (
        "disable", "ip_disable_arp_filter", "ip_disable_forwarding",
        "ip_enable_arp_accept", "ip_enable_arp_announce", "ip_enable_arp_ignore",
        "ip_enable_directed_broadcast", "ip_enable_proxy_arp", "ip_proxy_arp_pvlan",
        "ipv6_disable_forwarding", "ipv6_address_autoconf",
        "ipv6_address_no_default_link_local",
    ):
        assert iface[key] is False, key
    for key in ("encapsulation", "destination_port", "source_port", "ipv6_address_interface_identifier"):
        assert iface[key] is None, key


@pytest.mark.parametrize("full_config", [{}, {"interfaces": {}}, {"interfaces": {"l2tpv3": {}}}])
def test_l2tpv3_parse_config_without_interfaces(full_config):
    mapper = cast(L2TPv3InterfaceMapper, CommandMapperRegistry.get_mapper("interface_l2tpv3", "1.4.3"))
    assert mapper.parse_config(full_config) == {
        "interfaces": [], "total": 0, "by_type": {"l2tpv3": 0}, "by_vrf": {},
    }


def test_l2tpv3_router_does_not_walk_the_config_tree():
    source = (BACKEND / "routers" / "interfaces" / "l2tpv3.py").read_text()
    assert "full_config.get(" not in source and "full_config[" not in source
    assert "L2TPv3InterfacesConfigResponse(**mapper.parse_config(full_config))" in source


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_l2tpv3_capabilities_serve_the_lab_value_lists(monkeypatch, commit, version):
    commit["version"] = version
    row = ROUTERS[IDS.index("l2tpv3")]
    app, _state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.get("/vyos/l2tpv3/capabilities")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["values"] == {
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
        "encapsulation": ["udp", "ip"],
        "source_validation": ["strict", "loose", "disable"],
        "ipv6_accept_dad": ["0", "1", "2"],
    }
    assert body["defaults"] == {
        "mtu": "1488",
        "encapsulation": "udp",
        "destination_port": "5000",
        "source_port": "5000",
    }
    # 1.4 validates `address` as ip-host (2001:db8::/64 rejected); 1.5 accepts it.
    assert body["features"]["address_ipv6_network"]["supported"] is (version == ROLLING)
    assert body["features"]["ipv6_address_interface_identifier"]["supported"] is (version == ROLLING)


@pytest.mark.parametrize("name", ["eth0", "l2tpeth", "l2tpeth0 ", "l2tpeth0\n", "l2tpeth0;x", "L2TPETH0"])
def test_l2tpv3_batch_rejects_a_name_outside_the_lab_regex(monkeypatch, commit, name):
    row = ROUTERS[IDS.index("l2tpv3")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/l2tpv3/batch", json={
            "interface": name,
            "operations": [{"op": "set_interface_description", "value": "uplink"}],
        })
    assert resp.status_code == 400
    assert resp.json() == {"detail": "Invalid interface name"}
    assert state.executed == []


PPPOE_SECRET = "s3cret-pppoe"
PPPOE_TREE = {
    "description": "uplink",
    "disable": {},
    "access-concentrator": "ac-1_x",
    "service-name": "svc1",
    "source-interface": "eth1",
    "vrf": "blue",
    "redirect": "eth3",
    "connect-on-demand": {},
    "default-route-distance": "10",
    "no-default-route": {},
    "no-peer-dns": {},
    "holdoff": "30",
    "idle-timeout": "300",
    "host-uniq": "cafe",
    "mtu": "1492",
    "mru": "1400",
    "local-address": "192.0.2.1",
    "remote-address": "192.0.2.2",
    "address": ["dhcpv6"],
    "authentication": {"username": "user1", "password": PPPOE_SECRET},
    "dhcpv6-options": {
        "duid": "00:01:00:01:27:71:db:f0:00:50:56:bf:c5:6d",
        "no-release": {},
        "no-request-dns": {},
        "no-request-domain-name": {},
        "parameters-only": {},
        "rapid-commit": {},
        "temporary": {},
        "pd": {
            "0": {"length": "56", "interface": {"eth2": {"address": "1", "sla-id": "2"}, "eth3": {}}},
            "1": {},
        },
    },
    "ip": {"adjust-mss": "clamp-mss-to-pmtu", "disable-forwarding": {}, "source-validation": "strict"},
    "ipv6": {
        "adjust-mss": "1400",
        "disable-forwarding": {},
        "address": {"autoconf": {}, "interface-identifier": "::1"},
    },
    "mirror": {"ingress": "eth1", "egress": "eth2"},
}


def test_pppoe_config_parses_every_leaf_through_the_response_model(monkeypatch, commit):
    commit["version"] = ROLLING
    row = ROUTERS[IDS.index("pppoe")]
    app, _state = _client(monkeypatch, commit, row, iface=PPPOE_TREE)
    with TestClient(app) as http:
        resp = http.get("/vyos/pppoe/config")
    assert resp.status_code == 200, resp.text
    assert PPPOE_SECRET not in resp.text
    assert resp.json() == {
        "interfaces": [{
            "name": "pppoe0",
            "type": "pppoe",
            "description": "uplink",
            "disabled": True,
            "access_concentrator": "ac-1_x",
            "service_name": "svc1",
            "source_interface": "eth1",
            "vrf": "blue",
            "redirect": "eth3",
            "connect_on_demand": True,
            "default_route_distance": "10",
            "no_default_route": True,
            "no_peer_dns": True,
            "holdoff": "30",
            "idle_timeout": "300",
            "host_uniq": "cafe",
            "mtu": "1492",
            "mru": "1400",
            "local_address": "192.0.2.1",
            "remote_address": "192.0.2.2",
            "addresses": ["dhcpv6"],
            "authentication": {"username": "user1", "password": "***"},
            "dhcpv6_options": {
                "duid": "00:01:00:01:27:71:db:f0:00:50:56:bf:c5:6d",
                "no_release": True,
                "no_request_dns": True,
                "no_request_domain_name": True,
                "parameters_only": True,
                "rapid_commit": True,
                "temporary": True,
                "pd": [
                    {
                        "instance": "0",
                        "length": "56",
                        "interfaces": [
                            {"name": "eth2", "address": "1", "sla_id": "2"},
                            {"name": "eth3", "address": None, "sla_id": None},
                        ],
                    },
                    {"instance": "1", "length": None, "interfaces": []},
                ],
            },
            "ip": {"adjust_mss": "clamp-mss-to-pmtu", "disable_forwarding": True, "source_validation": "strict"},
            "ipv6": {
                "adjust_mss": "1400",
                "disable_forwarding": True,
                "address_autoconf": True,
                "address_interface_identifier": "::1",
            },
            "mirror_configured": True,
            "mirror_ingress": "eth1",
            "mirror_egress": "eth2",
        }],
        "total": 1,
    }


def test_pppoe_config_leaves_unset_leaves_empty(monkeypatch, commit):
    row = ROUTERS[IDS.index("pppoe")]
    app, _state = _client(monkeypatch, commit, row, iface={"source-interface": "eth1"})
    with TestClient(app) as http:
        resp = http.get("/vyos/pppoe/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert iface["source_interface"] == "eth1"
    assert iface["authentication"] is None and iface["dhcpv6_options"] is None
    assert iface["addresses"] == []
    assert iface["ip"] == {"adjust_mss": None, "disable_forwarding": False, "source_validation": None}
    assert iface["ipv6"] == {
        "adjust_mss": None, "disable_forwarding": False,
        "address_autoconf": False, "address_interface_identifier": None,
    }
    for key in ("disabled", "connect_on_demand", "no_default_route", "no_peer_dns", "mirror_configured"):
        assert iface[key] is False, key
    for key in ("description", "vrf", "redirect", "mtu", "mru", "mirror_ingress", "mirror_egress"):
        assert iface[key] is None, key


@pytest.mark.parametrize("auth, expected", [
    ({"username": "user1", "password": PPPOE_SECRET}, {"username": "user1", "password": "***"}),
    ({"username": "user1"}, {"username": "user1", "password": None}),
])
def test_pppoe_config_masks_the_password(monkeypatch, commit, auth, expected):
    row = ROUTERS[IDS.index("pppoe")]
    app, _state = _client(
        monkeypatch, commit, row,
        iface={"source-interface": "eth1", "authentication": auth},
    )
    with TestClient(app) as http:
        resp = http.get("/vyos/pppoe/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["interfaces"][0]["authentication"] == expected
    assert PPPOE_SECRET not in resp.text


def test_pppoe_config_reports_a_bare_mirror_node(monkeypatch, commit):
    """Deleting both mirror leaves leaves `mirror {}`; it still blocks redirect."""
    row = ROUTERS[IDS.index("pppoe")]
    app, _state = _client(monkeypatch, commit, row, iface={"source-interface": "eth1", "mirror": {}})
    with TestClient(app) as http:
        resp = http.get("/vyos/pppoe/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert iface["mirror_configured"] is True
    assert (iface["mirror_ingress"], iface["mirror_egress"]) == (None, None)


@pytest.mark.parametrize("full_config", [{}, {"interfaces": {}}, {"interfaces": {"pppoe": {}}}])
def test_pppoe_parse_config_without_interfaces(full_config):
    mapper = cast(PppoeInterfaceMapper, CommandMapperRegistry.get_mapper("interface_pppoe", "1.4.3"))
    assert mapper.parse_config(full_config) == {"interfaces": [], "total": 0}


def test_pppoe_router_does_not_walk_the_config_tree():
    source = (BACKEND / "routers" / "interfaces" / "pppoe.py").read_text()
    assert "full_config.get(" not in source and "full_config[" not in source
    assert "PppoeInterfacesConfigResponse(**mapper.parse_config(full_config))" in source


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_pppoe_capabilities_serve_the_lab_value_lists(monkeypatch, commit, version):
    commit["version"] = version
    rolling = version == ROLLING
    row = ROUTERS[IDS.index("pppoe")]
    app, _state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.get("/vyos/pppoe/capabilities")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "version_info" not in body
    assert body["values"] == {
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
        # `address` (its one value is dhcpv6) exists on 1.5 only.
        "address": ["dhcpv6"] if rolling else [],
        "source_validation": ["strict", "loose", "disable"],
    }
    assert body["defaults"] == {"mtu": "1492", "default_route_distance": "1", "dhcpv6_pd_length": "64"}
    # The 1.4 password validator stops at 128 characters, the 1.5 one at 512.
    assert body["limits"] == {
        "authentication_username": 128,
        "authentication_password": 512 if rolling else 128,
    }
    for flag in (
        "address_dhcpv6", "dhcpv6_no_request_dns", "dhcpv6_no_request_domain_name",
        "ipv6_address_interface_identifier",
    ):
        assert body["features"][flag]["supported"] is rolling, flag


@pytest.mark.parametrize("name", ["eth0", "pppoe", "pppoe0 ", "pppoe0\n", "pppoe0;x", "PPPOE0"])
def test_pppoe_batch_rejects_a_name_outside_the_lab_regex(monkeypatch, commit, name):
    row = ROUTERS[IDS.index("pppoe")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/pppoe/batch", json={
            "interface": name,
            "operations": [{"op": "set_interface_description", "value": "uplink"}],
        })
    assert resp.status_code == 400
    assert resp.json() == {"detail": "Invalid interface name"}
    assert state.executed == []


def test_pppoe_batch_binds_colon_packed_prefix_delegation_values(monkeypatch, commit):
    row = ROUTERS[IDS.index("pppoe")]
    app, state = _client(monkeypatch, commit, row)
    base = ["interfaces", "pppoe", "pppoe0", "dhcpv6-options", "pd", "0"]
    with TestClient(app) as http:
        resp = http.post("/vyos/pppoe/batch", json={
            "interface": "pppoe0",
            "operations": [
                {"op": "set_dhcpv6_pd_length", "value": "0:56"},
                {"op": "set_dhcpv6_pd_interface_sla_id", "value": "0:eth1:2"},
                {"op": "delete_dhcpv6_pd_interface", "value": "0:eth1"},
                {"op": "set_authentication_password", "value": "a:b:c"},
            ],
        })
    assert resp.status_code == 200, resp.text
    assert state.executed == [[
        {"op": "set", "path": base + ["length", "56"]},
        {"op": "set", "path": base + ["interface", "eth1", "sla-id", "2"]},
        {"op": "delete", "path": base + ["interface", "eth1"]},
        {"op": "set", "path": ["interfaces", "pppoe", "pppoe0", "authentication", "password", "a:b:c"]},
    ]]


@pytest.mark.parametrize("operation", [
    {"op": "set_dhcpv6_pd_length", "value": "0"},
    {"op": "set_dhcpv6_pd_length", "value": "0:"},
    {"op": "set_dhcpv6_pd_interface_sla_id", "value": "0:eth1"},
    {"op": "set_mtu"},
    {"op": "set_mtu", "value": ""},
    {"op": "set_nothing", "value": "1"},
    {"op": "_mapper"},
])
def test_pppoe_batch_rejects_a_malformed_op(monkeypatch, commit, operation):
    row = ROUTERS[IDS.index("pppoe")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/pppoe/batch", json={"interface": "pppoe0", "operations": [operation]})
    assert resp.status_code == 400, resp.text
    assert state.executed == []


@pytest.mark.parametrize("operation", [
    {"op": "set_address", "value": "dhcpv6"},
    {"op": "delete_address", "value": "dhcpv6"},
    {"op": "delete_addresses"},
    {"op": "set_dhcpv6_no_request_dns"},
    {"op": "delete_dhcpv6_no_request_domain_name"},
    {"op": "set_ipv6_address_interface_identifier", "value": "::1"},
])
def test_pppoe_batch_refuses_a_1_5_leaf_on_1_4_before_any_commit(monkeypatch, commit, operation):
    row = ROUTERS[IDS.index("pppoe")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/pppoe/batch", json={
            "interface": "pppoe0",
            "operations": [{"op": "set_interface_description", "value": "uplink"}, operation],
        })
    assert resp.status_code == 400, resp.text
    assert "is not supported on this device" in resp.json()["detail"]
    assert state.executed == []
    commit["version"] = ROLLING
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/pppoe/batch", json={"interface": "pppoe0", "operations": [operation]})
    assert resp.status_code == 200, resp.text
    assert len(state.executed) == 1


VTI_TREE = {
    "address": ["192.0.2.1/32", "2001:db8::1/64"],
    "description": "ipsec tunnel",
    "vrf": "blue",
    "mtu": "1436",
    "disable": {},
    "redirect": "ifb0",
    "ip": {
        "adjust-mss": "clamp-mss-to-pmtu",
        "arp-cache-timeout": "60",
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
        "accept-dad": "1",
        "adjust-mss": "1400",
        "base-reachable-time": "30",
        "disable-forwarding": {},
        "dup-addr-detect-transmits": "2",
        "source-validation": "loose",
        "address": {
            "autoconf": {},
            "eui64": ["2001:db8:1::/64", "2001:db8:2::/64"],
            "no-default-link-local": {},
        },
    },
}


def test_vti_config_parses_every_leaf_through_the_response_model(monkeypatch, commit):
    commit["version"] = ROLLING
    row = ROUTERS[IDS.index("vti")]
    app, _state = _client(monkeypatch, commit, row, iface=VTI_TREE)
    with TestClient(app) as http:
        resp = http.get("/vyos/vti/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "interfaces": [{
            "name": "vti0",
            "type": "vti",
            "addresses": ["192.0.2.1/32", "2001:db8::1/64"],
            "description": "ipsec tunnel",
            "mtu": "1436",
            "disable": True,
            "vrf": "blue",
            "redirect": "ifb0",
            "mirror_configured": False,
            "mirror_ingress": None,
            "mirror_egress": None,
            "ip_adjust_mss": "clamp-mss-to-pmtu",
            "ip_arp_cache_timeout": "60",
            "ip_disable_arp_filter": True,
            "ip_disable_forwarding": True,
            "ip_enable_arp_accept": True,
            "ip_enable_arp_announce": True,
            "ip_enable_arp_ignore": True,
            "ip_enable_directed_broadcast": True,
            "ip_enable_proxy_arp": True,
            "ip_proxy_arp_pvlan": True,
            "ip_source_validation": "strict",
            "ipv6_accept_dad": "1",
            "ipv6_address_autoconf": True,
            "ipv6_address_eui64": ["2001:db8:1::/64", "2001:db8:2::/64"],
            "ipv6_address_no_default_link_local": True,
            "ipv6_adjust_mss": "1400",
            "ipv6_base_reachable_time": "30",
            "ipv6_disable_forwarding": True,
            "ipv6_dup_addr_detect_transmits": "2",
            "ipv6_source_validation": "loose",
        }],
        "total": 1,
        "by_type": {"vti": 1},
        "by_vrf": {"blue": 1},
    }


def test_vti_config_leaves_unset_flags_false(monkeypatch, commit):
    row = ROUTERS[IDS.index("vti")]
    app, _state = _client(monkeypatch, commit, row, iface={"mirror": {"ingress": "eth1", "egress": "eth2"}})
    with TestClient(app) as http:
        resp = http.get("/vyos/vti/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert (iface["mirror_ingress"], iface["mirror_egress"]) == ("eth1", "eth2")
    assert iface["mirror_configured"] is True
    assert iface["addresses"] == [] and iface["ipv6_address_eui64"] == []
    for key in (
        "disable", "ip_disable_arp_filter",
        "ip_disable_forwarding", "ip_enable_arp_accept", "ip_enable_arp_announce",
        "ip_enable_arp_ignore", "ip_enable_directed_broadcast", "ip_enable_proxy_arp",
        "ip_proxy_arp_pvlan", "ipv6_disable_forwarding", "ipv6_address_autoconf",
        "ipv6_address_no_default_link_local",
    ):
        assert iface[key] is False, key
    for key in ("description", "mtu", "vrf", "redirect", "ip_adjust_mss", "ipv6_adjust_mss"):
        assert iface[key] is None, key


def test_vti_config_reports_a_bare_mirror_node(monkeypatch, commit):
    """Deleting both mirror leaves leaves `mirror {}`; it still blocks redirect."""
    row = ROUTERS[IDS.index("vti")]
    app, _state = _client(monkeypatch, commit, row, iface={"mirror": {}})
    with TestClient(app) as http:
        resp = http.get("/vyos/vti/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert iface["mirror_configured"] is True
    assert (iface["mirror_ingress"], iface["mirror_egress"]) == (None, None)


def test_vti_config_reports_a_bare_interface(monkeypatch, commit):
    """`set interfaces vti vti0` alone commits and reads back as an empty dict."""
    row = ROUTERS[IDS.index("vti")]

    class Bare:
        def get_version(self):
            return commit["version"]

        def get_full_config(self, refresh=False):
            return {"interfaces": {"vti": {"vti0": {}}}}

    app, _state = _client(monkeypatch, commit, row, session=lambda _req: Bare())
    with TestClient(app) as http:
        resp = http.get("/vyos/vti/config")
    assert resp.status_code == 200, resp.text
    assert [i["name"] for i in resp.json()["interfaces"]] == ["vti0"]


@pytest.mark.parametrize("full_config", [{}, {"interfaces": {}}, {"interfaces": {"vti": {}}}])
def test_vti_parse_config_without_interfaces(full_config):
    mapper = cast(VtiInterfaceMapper, CommandMapperRegistry.get_mapper("interface_vti", "1.4.3"))
    assert mapper.parse_config(full_config) == {
        "interfaces": [], "total": 0, "by_type": {"vti": 0}, "by_vrf": {},
    }


def test_vti_router_does_not_walk_the_config_tree():
    source = (BACKEND / "routers" / "interfaces" / "vti.py").read_text()
    assert "full_config.get(" not in source and "full_config[" not in source
    assert "VtiInterfacesConfigResponse(**mapper.parse_config(full_config))" in source


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_vti_capabilities_serve_the_lab_value_lists(monkeypatch, commit, version):
    commit["version"] = version
    row = ROUTERS[IDS.index("vti")]
    app, _state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.get("/vyos/vti/capabilities")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["values"] == {
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
        "source_validation": ["strict", "loose", "disable"],
        "ipv6_accept_dad": ["0", "1", "2"],
    }
    assert body["defaults"] == {"mtu": "1500"}
    # The screen never read version_info; the mapper answers the version question.
    assert "version_info" not in body
    # 1.4 validates `address` as ip-host (2001:db8::/64 rejected); 1.5 accepts it.
    assert body["features"]["address_ipv6_network"]["supported"] is (version == ROLLING)


def test_vti_builder_capabilities_ignore_the_version_string(monkeypatch):
    """Flags come from the mapper the registry returns, not from the version text."""
    builder = VtiInterfaceBuilderMixin(version="1.5")
    monkeypatch.setattr(builder._mapper(), "address_allows_ipv6_network", lambda: False)
    assert builder.get_capabilities()["features"]["address_ipv6_network"]["supported"] is False


@pytest.mark.parametrize("name", ["eth0", "vti", "vti0 ", "vti0\n", "vti0;x", "VTI0", "vti-1"])
def test_vti_batch_rejects_a_name_outside_the_lab_regex(monkeypatch, commit, name):
    row = ROUTERS[IDS.index("vti")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/vti/batch", json={
            "interface": name,
            "operations": [{"op": "set_interface_description", "value": "uplink"}],
        })
    assert resp.status_code == 400
    assert resp.json() == {"detail": "Invalid interface name"}
    assert state.executed == []


def test_vti_batch_creates_a_bare_interface(monkeypatch, commit):
    row = ROUTERS[IDS.index("vti")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/vti/batch", json={
            "interface": "vti7",
            "operations": [{"op": "set_interface"}],
        })
    assert resp.status_code == 200, resp.text
    assert resp.json()["success"] is True
    assert state.executed == [[{"op": "set", "path": ["interfaces", "vti", "vti7"]}]]


TUNNEL_TREE = {
    "encapsulation": "gre",
    "remote": "203.0.113.1",
    "source-address": "192.0.2.10",
    "source-interface": "eth0",
    "address": ["10.99.0.1/30", "2001:db8::1/64"],
    "description": "gre to branch",
    "vrf": "blue",
    "mtu": "1476",
    "disable": {},
    "disable-link-detect": {},
    "enable-multicast": {},
    "6rd-prefix": "2001:db8::/32",
    "6rd-relay-prefix": "192.0.2.0/24",
    "redirect": "ifb0",
    "ip": {
        "adjust-mss": "clamp-mss-to-pmtu",
        "arp-cache-timeout": "60",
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
        "accept-dad": "1",
        "adjust-mss": "1400",
        "base-reachable-time": "30",
        "disable-forwarding": {},
        "dup-addr-detect-transmits": "2",
        "source-validation": "loose",
        "address": {
            "autoconf": {},
            "eui64": ["2001:db8:1::/64", "2001:db8:2::/64"],
            "no-default-link-local": {},
        },
    },
    "parameters": {
        "erspan": {"direction": "egress", "hw-id": "5", "index": "3", "version": "2"},
        "ip": {"ignore-df": {}, "key": "10", "no-pmtu-discovery": {}, "tos": "16", "ttl": "0"},
        "ipv6": {"encaplimit": "none", "flowlabel": "0x1", "hoplimit": "64", "tclass": "0x10"},
    },
}


def test_tunnel_config_parses_every_leaf_through_the_response_model(monkeypatch, commit):
    commit["version"] = ROLLING
    row = ROUTERS[IDS.index("tunnel")]
    app, _state = _client(monkeypatch, commit, row, iface=TUNNEL_TREE)
    with TestClient(app) as http:
        resp = http.get("/vyos/tunnel/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "interfaces": [{
            "name": "tun0",
            "type": "tunnel",
            "encapsulation": "gre",
            "remote": "203.0.113.1",
            "source_address": "192.0.2.10",
            "source_interface": "eth0",
            "addresses": ["10.99.0.1/30", "2001:db8::1/64"],
            "description": "gre to branch",
            "mtu": "1476",
            "disable": True,
            "disable_link_detect": True,
            "enable_multicast": True,
            "vrf": "blue",
            "sixrd_prefix": "2001:db8::/32",
            "sixrd_relay_prefix": "192.0.2.0/24",
            "redirect": "ifb0",
            "mirror_configured": False,
            "mirror_ingress": None,
            "mirror_egress": None,
            "ip_adjust_mss": "clamp-mss-to-pmtu",
            "ip_arp_cache_timeout": "60",
            "ip_disable_arp_filter": True,
            "ip_disable_forwarding": True,
            "ip_enable_arp_accept": True,
            "ip_enable_arp_announce": True,
            "ip_enable_arp_ignore": True,
            "ip_enable_directed_broadcast": True,
            "ip_enable_proxy_arp": True,
            "ip_proxy_arp_pvlan": True,
            "ip_source_validation": "strict",
            "ipv6_accept_dad": "1",
            "ipv6_address_autoconf": True,
            "ipv6_address_eui64": ["2001:db8:1::/64", "2001:db8:2::/64"],
            "ipv6_address_no_default_link_local": True,
            "ipv6_adjust_mss": "1400",
            "ipv6_base_reachable_time": "30",
            "ipv6_disable_forwarding": True,
            "ipv6_dup_addr_detect_transmits": "2",
            "ipv6_source_validation": "loose",
            "parameters_erspan_direction": "egress",
            "parameters_erspan_hw_id": "5",
            "parameters_erspan_index": "3",
            "parameters_erspan_version": "2",
            "parameters_ip_ignore_df": True,
            "parameters_ip_key": "10",
            "parameters_ip_no_pmtu_discovery": True,
            "parameters_ip_tos": "16",
            "parameters_ip_ttl": "0",
            "parameters_ipv6_encaplimit": "none",
            "parameters_ipv6_flowlabel": "0x1",
            "parameters_ipv6_hoplimit": "64",
            "parameters_ipv6_tclass": "0x10",
        }],
        "total": 1,
    }


def test_tunnel_config_leaves_unset_flags_false(monkeypatch, commit):
    row = ROUTERS[IDS.index("tunnel")]
    app, _state = _client(monkeypatch, commit, row, iface={"mirror": {"ingress": "eth1", "egress": "eth2"}})
    with TestClient(app) as http:
        resp = http.get("/vyos/tunnel/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert (iface["mirror_ingress"], iface["mirror_egress"]) == ("eth1", "eth2")
    assert iface["mirror_configured"] is True
    assert iface["addresses"] == [] and iface["ipv6_address_eui64"] == []
    for key in (
        "disable", "disable_link_detect", "enable_multicast", "ip_disable_arp_filter",
        "ip_disable_forwarding", "ip_enable_arp_accept", "ip_enable_arp_announce",
        "ip_enable_arp_ignore", "ip_enable_directed_broadcast", "ip_enable_proxy_arp",
        "ip_proxy_arp_pvlan", "ipv6_disable_forwarding", "ipv6_address_autoconf",
        "ipv6_address_no_default_link_local", "parameters_ip_ignore_df",
        "parameters_ip_no_pmtu_discovery",
    ):
        assert iface[key] is False, key
    for key in (
        "encapsulation", "remote", "source_address", "source_interface", "description",
        "mtu", "vrf", "redirect", "sixrd_prefix", "sixrd_relay_prefix", "ip_adjust_mss",
        "ipv6_adjust_mss", "parameters_erspan_version", "parameters_ip_key",
        "parameters_ip_ttl", "parameters_ipv6_flowlabel",
    ):
        assert iface[key] is None, key


def test_tunnel_config_reports_a_bare_mirror_node(monkeypatch, commit):
    """Deleting both mirror leaves leaves `mirror {}`; it still blocks redirect."""
    row = ROUTERS[IDS.index("tunnel")]
    app, _state = _client(monkeypatch, commit, row, iface={"mirror": {}})
    with TestClient(app) as http:
        resp = http.get("/vyos/tunnel/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert iface["mirror_configured"] is True
    assert (iface["mirror_ingress"], iface["mirror_egress"]) == (None, None)


def test_tunnel_parse_config_reads_one_value_multi_leaves_and_an_empty_tag():
    """One `address` / `eui64` value comes back as a string; a bare tag as None."""
    mapper = cast(TunnelInterfaceMapper, CommandMapperRegistry.get_mapper("interface_tunnel", ROLLING))
    parsed = mapper.parse_config({"interfaces": {"tunnel": {
        "tun0": {"address": "10.99.0.1/30", "ipv6": {"address": {"eui64": "2001:db8:1::/64"}}},
        "tun1": None,
    }}})
    assert parsed["total"] == 2
    tun0, tun1 = parsed["interfaces"]
    assert tun0["addresses"] == ["10.99.0.1/30"]
    assert tun0["ipv6_address_eui64"] == ["2001:db8:1::/64"]
    assert tun1["name"] == "tun1" and tun1["addresses"] == [] and tun1["encapsulation"] is None


@pytest.mark.parametrize("full_config", [
    {}, {"interfaces": {}}, {"interfaces": {"tunnel": {}}}, {"interfaces": {"tunnel": None}},
])
def test_tunnel_parse_config_without_interfaces(full_config):
    mapper = cast(TunnelInterfaceMapper, CommandMapperRegistry.get_mapper("interface_tunnel", "1.4.3"))
    assert mapper.parse_config(full_config) == {"interfaces": [], "total": 0}


def test_tunnel_router_does_not_walk_the_config_tree():
    source = (BACKEND / "routers" / "interfaces" / "tunnel.py").read_text()
    assert "full_config.get(" not in source and "full_config[" not in source
    assert "TunnelInterfacesConfigResponse(**mapper.parse_config(full_config))" in source


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_tunnel_capabilities_serve_the_lab_value_lists(monkeypatch, commit, version):
    commit["version"] = version
    row = ROUTERS[IDS.index("tunnel")]
    app, _state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.get("/vyos/tunnel/capabilities")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["values"] == {
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
        "encaplimit_keywords": ["none"],
        "flowlabel_keywords": ["inherit"],
        "encapsulation": [
            "erspan", "gre", "gretap", "ip6erspan", "ip6gre", "ip6gretap", "ip6ip6", "ipip", "ipip6", "sit",
        ],
        "source_validation": ["strict", "loose", "disable"],
        "ipv6_accept_dad": ["0", "1", "2"],
        "erspan_direction": ["ingress", "egress"],
        "erspan_version": ["1", "2"],
    }
    assert body["defaults"] == {
        "mtu": "1476",
        "parameters_erspan_version": "1",
        "parameters_ip_ttl": "64",
        "parameters_ipv6_encaplimit": "4",
        "parameters_ipv6_hoplimit": "64",
    }
    # The screen never read version_info; the mapper answers the version question.
    assert "version_info" not in body
    # 1.4 validates `address` as ip-host (2001:db8::/64 rejected); 1.5 accepts it.
    assert body["features"] == {
        "address_ipv6_network": {
            "supported": version == ROLLING,
            "description": "An IPv6 network address (all-zero host bits) is a valid interface address",
        },
    }


def test_tunnel_builder_capabilities_ignore_the_version_string(monkeypatch):
    """Flags come from the mapper the registry returns, not from the version text."""
    builder = TunnelInterfaceBuilderMixin(version="1.5")
    monkeypatch.setattr(builder._mapper(), "address_allows_ipv6_network", lambda: False)
    assert builder.get_capabilities()["features"]["address_ipv6_network"]["supported"] is False


@pytest.mark.parametrize("name", ["eth0", "tun", "tun0 ", "tun0\n", "tun0;x", "TUN0", "tun-1", "tunnel0"])
def test_tunnel_batch_rejects_a_name_outside_the_lab_regex(monkeypatch, commit, name):
    row = ROUTERS[IDS.index("tunnel")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/tunnel/batch", json={
            "interface": name,
            "operations": [{"op": "set_interface_description", "value": "uplink"}],
        })
    assert resp.status_code == 400
    assert resp.json() == {"detail": "Invalid interface name"}
    assert state.executed == []


@pytest.mark.parametrize("operation", [
    {"op": "set_remote"},
    {"op": "set_remote", "value": ""},
    {"op": "set_parameters_ip_key", "value": ""},
])
def test_tunnel_batch_rejects_a_missing_value(monkeypatch, commit, operation):
    """A value op with no value is a 400, never a skipped op reported as success."""
    row = ROUTERS[IDS.index("tunnel")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/tunnel/batch", json={
            "interface": "tun0",
            "operations": [{"op": "set_encapsulation", "value": "gre"}, operation],
        })
    assert resp.status_code == 400
    assert resp.json() == {"detail": f"Operation '{operation['op']}' requires a value"}
    assert state.executed == []


@pytest.mark.parametrize("op", ["no_such_op", "_mapper", "add_set", "get_capabilities"])
def test_tunnel_batch_rejects_an_unknown_op(monkeypatch, commit, op):
    row = ROUTERS[IDS.index("tunnel")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/tunnel/batch", json={
            "interface": "tun0",
            "operations": [{"op": op}],
        })
    assert resp.status_code == 400
    assert state.executed == []


def test_tunnel_batch_creates_a_gre_tunnel_in_one_commit(monkeypatch, commit):
    row = ROUTERS[IDS.index("tunnel")]
    app, state = _client(monkeypatch, commit, row)
    with TestClient(app) as http:
        resp = http.post("/vyos/tunnel/batch", json={
            "interface": "tun7",
            "operations": [
                {"op": "set_encapsulation", "value": "gre"},
                {"op": "set_source_address", "value": "192.0.2.10"},
                {"op": "set_remote", "value": "203.0.113.1"},
                {"op": "set_interface_address", "value": "2001:db8:5::1/64"},
                {"op": "set_parameters_ip_ttl", "value": "0"},
                {"op": "set_parameters_ip_no_pmtu_discovery"},
            ],
        })
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": None, "error": None}
    base = ["interfaces", "tunnel", "tun7"]
    assert state.executed == [[
        {"op": "set", "path": base + ["encapsulation", "gre"]},
        {"op": "set", "path": base + ["source-address", "192.0.2.10"]},
        {"op": "set", "path": base + ["remote", "203.0.113.1"]},
        {"op": "set", "path": base + ["address", "2001:db8:5::1/64"]},
        {"op": "set", "path": base + ["parameters", "ip", "ttl", "0"]},
        {"op": "set", "path": base + ["parameters", "ip", "no-pmtu-discovery"]},
    ]]


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_input_config_returns_every_leaf(monkeypatch, commit, version):
    commit["version"] = version
    row = ROUTERS[IDS.index("input")]
    app, _state = _client(
        monkeypatch, commit, row,
        iface={"description": "shaper", "disable": {}, "redirect": "eth1"},
    )
    with TestClient(app) as http:
        resp = http.get("/vyos/input/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "interfaces": [
            {"name": "ifb0", "type": "input", "description": "shaper", "disable": True, "redirect": "eth1"},
        ],
        "total": 1,
        "by_type": {"input": 1},
    }


def test_input_parse_config_keeps_an_interface_with_no_leaves():
    mapper = cast(InputInterfaceMapper, CommandMapperRegistry.get_mapper("interface_input", "1.4.3"))
    parsed = mapper.parse_config({"interfaces": {"input": {"ifb0": None, "ifb1": {}}}})
    assert [(i["name"], i["disable"], i["redirect"]) for i in parsed["interfaces"]] == [
        ("ifb0", False, None), ("ifb1", False, None),
    ]
    assert parsed["total"] == 2 and parsed["by_type"] == {"input": 2}


@pytest.mark.parametrize("full_config", [
    {}, {"interfaces": {}}, {"interfaces": {"input": {}}}, {"interfaces": {"input": None}},
])
def test_input_parse_config_without_interfaces(full_config):
    mapper = cast(InputInterfaceMapper, CommandMapperRegistry.get_mapper("interface_input", "1.4.3"))
    assert mapper.parse_config(full_config) == {"interfaces": [], "total": 0, "by_type": {"input": 0}}


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_loopback_config_returns_every_leaf(monkeypatch, commit, version):
    commit["version"] = version
    row = ROUTERS[IDS.index("loopback")]
    app, _state = _client(
        monkeypatch, commit, row,
        iface={
            "address": ["192.0.2.1/32", "2001:db8::1/128"],
            "description": "router-id",
            "ip": {"source-validation": "strict"},
            "mirror": {"ingress": "eth1", "egress": "eth2"},
            "redirect": "ifb0",
        },
    )
    with TestClient(app) as http:
        resp = http.get("/vyos/loopback/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "interfaces": [{
            "name": "lo",
            "type": "loopback",
            "addresses": ["192.0.2.1/32", "2001:db8::1/128"],
            "description": "router-id",
            "ip_source_validation": "strict",
            "mirror_configured": True,
            "mirror_ingress": "eth1",
            "mirror_egress": "eth2",
            "redirect": "ifb0",
        }],
        "total": 1,
    }


def test_loopback_parse_config_reads_one_address_and_no_leaves():
    mapper = cast(LoopbackInterfaceMapper, CommandMapperRegistry.get_mapper("interface_loopback", "1.4.3"))
    one = mapper.parse_config({"interfaces": {"loopback": {"lo": {"address": "192.0.2.1/32"}}}})
    assert one["interfaces"][0]["addresses"] == ["192.0.2.1/32"]
    bare = mapper.parse_config({"interfaces": {"loopback": {"lo": None}}})
    assert bare["total"] == 1
    assert bare["interfaces"][0]["addresses"] == [] and bare["interfaces"][0]["mirror_ingress"] is None
    assert bare["interfaces"][0]["mirror_configured"] is False


def test_loopback_bare_mirror_node_is_reported(monkeypatch, commit):
    """Deleting both leaves leaves ``mirror {}``, which still blocks a redirect."""
    app, _state = _client(monkeypatch, commit, ROUTERS[IDS.index("loopback")], iface={"mirror": {}})
    with TestClient(app) as http:
        row = http.get("/vyos/loopback/config").json()["interfaces"][0]
    assert (row["mirror_configured"], row["mirror_ingress"], row["mirror_egress"]) == (True, None, None)


@pytest.mark.parametrize("full_config", [
    {}, {"interfaces": {}}, {"interfaces": {"loopback": {}}}, {"interfaces": {"loopback": None}},
])
def test_loopback_parse_config_without_interfaces(full_config):
    mapper = cast(LoopbackInterfaceMapper, CommandMapperRegistry.get_mapper("interface_loopback", "1.4.3"))
    assert mapper.parse_config(full_config) == {"interfaces": [], "total": 0}


@pytest.mark.parametrize("module, response_model", [
    ("input", "InputInterfacesConfigResponse"),
    ("loopback", "LoopbackInterfacesConfigResponse"),
    ("macsec", "MacsecInterfacesConfigResponse"),
    ("sstpc", "SstpcInterfacesConfigResponse"),
])
def test_input_loopback_macsec_and_sstpc_routers_do_not_walk_the_config_tree(module, response_model):
    source = (BACKEND / "routers" / "interfaces" / f"{module}.py").read_text()
    assert "full_config.get(" not in source and "full_config[" not in source
    assert "parse_interfaces_of_type" not in source
    assert f"{response_model}(**mapper.parse_config(full_config))" in source


@pytest.mark.parametrize("module, name", [
    ("input", ""), ("input", "ifb"), ("input", "ifb0 "), ("input", "eth0"),
    ("loopback", ""), ("loopback", "lo0"), ("loopback", "lo "), ("loopback", "eth0"),
    ("macsec", ""), ("macsec", "macsec"), ("macsec", "macsec0 "), ("macsec", "macsec0\n"),
    ("macsec", "MACSEC0"), ("macsec", "macsec0;x"), ("macsec", "eth0"),
    ("sstpc", ""), ("sstpc", "sstpc"), ("sstpc", "sstpc0 "), ("sstpc", "sstpc0\n"),
    ("sstpc", "SSTPC0"), ("sstpc", "sstpc0;x"), ("sstpc", "eth0"),
])
def test_input_loopback_macsec_and_sstpc_batch_reject_a_name_outside_the_lab_tag_regex(
    monkeypatch, commit, module, name,
):
    app, state = _client(monkeypatch, commit, ROUTERS[IDS.index(module)])
    with TestClient(app) as http:
        resp = http.post(f"/vyos/{module}/batch", json={
            "interface": name,
            "operations": [{"op": "set_interface_description", "value": "x"}],
        })
    assert resp.status_code == 400
    assert resp.json() == {"detail": "Invalid interface name"}
    assert state.executed == []


def test_interface_name_patterns_live_on_the_mappers():
    """Each lab tag regex is a mapper-module constant; no router defines its own."""
    for router in sorted((BACKEND / "routers" / "interfaces").glob("*.py")):
        tree = ast.parse(router.read_text())
        for node in tree.body:
            if isinstance(node, ast.Assign):
                names = [t.id for t in node.targets if isinstance(t, ast.Name)]
                assert not [n for n in names if n.endswith("_NAME_PATTERN")], router.name


MACSEC_TREE = {
    "address": ["192.0.2.1/24", "2001:db8::1/64"],
    "description": "l2 crypto",
    "disable": {},
    "mtu": "1460",
    "source-interface": "eth1",
    "vrf": "blue",
    "redirect": "ifb0",
    "mirror": {"ingress": "eth2", "egress": "eth3"},
    "security": {
        "cipher": "gcm-aes-128",
        "encrypt": {},
        "replay-window": "64",
        "mka": {"cak": "0123456789abcdef0123456789abcdef", "ckn": "0011", "priority": "10"},
    },
    "ip": {
        "adjust-mss": "clamp-mss-to-pmtu",
        "arp-cache-timeout": "60",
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
        "accept-dad": "1",
        "adjust-mss": "1400",
        "base-reachable-time": "30",
        "disable-forwarding": {},
        "dup-addr-detect-transmits": "2",
        "source-validation": "loose",
        "address": {
            "autoconf": {},
            "eui64": "2001:db8:1::/64",
            "no-default-link-local": {},
            "interface-identifier": "::1",
        },
    },
    "dhcp-options": {
        "client-id": "c1",
        "default-route-distance": "210",
        "host-name": "edge",
        "mtu": {},
        "no-default-route": {},
        "reject": ["192.0.2.9", "198.51.100.0/24"],
        "user-class": "uc",
        "vendor-class-id": "vc",
    },
    "dhcpv6-options": {
        "duid": "00:01",
        "no-release": {},
        "no-request-dns": {},
        "no-request-domain-name": {},
        "parameters-only": {},
        "rapid-commit": {},
        "temporary": {},
        "pd": {"0": {"length": "56", "interface": {"eth2": {"address": "1", "sla-id": "2"}}}},
    },
}


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_macsec_config_parses_every_leaf_through_the_response_model(monkeypatch, commit, version):
    commit["version"] = version
    row = ROUTERS[IDS.index("macsec")]
    app, _state = _client(monkeypatch, commit, row, iface=MACSEC_TREE)
    with TestClient(app) as http:
        resp = http.get("/vyos/macsec/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "interfaces": [{
            "name": "macsec0",
            "type": "macsec",
            "addresses": ["192.0.2.1/24", "2001:db8::1/64"],
            "description": "l2 crypto",
            "disabled": True,
            "mtu": "1460",
            "source_interface": "eth1",
            "vrf": "blue",
            "security": {
                "cipher": "gcm-aes-128",
                "encrypt": True,
                "replay_window": "64",
                "mka": {"cak": "***", "ckn": "0011", "priority": "10"},
                "static": None,
            },
            "ip": {
                "adjust_mss": "clamp-mss-to-pmtu",
                "arp_cache_timeout": "60",
                "disable_arp_filter": True,
                "disable_forwarding": True,
                "enable_arp_accept": True,
                "enable_arp_announce": True,
                "enable_arp_ignore": True,
                "enable_directed_broadcast": True,
                "enable_proxy_arp": True,
                "proxy_arp_pvlan": True,
                "source_validation": "strict",
            },
            "ipv6": {
                "accept_dad": "1",
                "address_autoconf": True,
                "address_eui64": ["2001:db8:1::/64"],
                "address_no_default_link_local": True,
                "address_interface_identifier": "::1",
                "adjust_mss": "1400",
                "base_reachable_time": "30",
                "disable_forwarding": True,
                "dup_addr_detect_transmits": "2",
                "source_validation": "loose",
            },
            "dhcp_options": {
                "client_id": "c1",
                "default_route_distance": "210",
                "host_name": "edge",
                "mtu": True,
                "no_default_route": True,
                "reject": ["192.0.2.9", "198.51.100.0/24"],
                "user_class": "uc",
                "vendor_class_id": "vc",
            },
            "dhcpv6_options": {
                "duid": "00:01",
                "no_release": True,
                "no_request_dns": True,
                "no_request_domain_name": True,
                "parameters_only": True,
                "rapid_commit": True,
                "temporary": True,
                "pd": {"0": {"length": "56", "interfaces": {"eth2": {"address": "1", "sla_id": "2"}}}},
            },
            "mirror_configured": True,
            "mirror_ingress": "eth2",
            "mirror_egress": "eth3",
            "redirect": "ifb0",
        }],
        "total": 1,
    }


@pytest.mark.parametrize("full_config", [
    {}, {"interfaces": {}}, {"interfaces": {"macsec": {}}}, {"interfaces": {"macsec": None}},
    {"interfaces": {"macsec": {"macsec0": None}}},
])
def test_macsec_parse_config_without_interfaces(full_config):
    mapper = cast(MacsecInterfaceMapper, CommandMapperRegistry.get_mapper("interface_macsec", "1.4.3"))
    assert mapper.parse_config(full_config) == {"interfaces": [], "total": 0}


SSTPC_TREE = {
    "description": "remote office",
    "disable": {},
    "server": "vpn.example.com",
    "port": "8443",
    "default-route-distance": "200",
    "no-default-route": {},
    "no-peer-dns": {},
    "mtu": "1400",
    "vrf": "blue",
    "authentication": {"username": "vyos", "password": "s3cret"},
    "ssl": {"ca-certificate": "office-ca"},
}


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_sstpc_config_parses_every_leaf_through_the_response_model(monkeypatch, commit, version):
    commit["version"] = version
    row = ROUTERS[IDS.index("sstpc")]
    app, _state = _client(monkeypatch, commit, row, iface=SSTPC_TREE)
    with TestClient(app) as http:
        resp = http.get("/vyos/sstpc/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "interfaces": [{
            "name": "sstpc0",
            "type": "sstpc",
            "description": "remote office",
            "disabled": True,
            "server": "vpn.example.com",
            "port": "8443",
            "default_route_distance": "200",
            "no_default_route": True,
            "no_peer_dns": True,
            "mtu": "1400",
            "vrf": "blue",
            "authentication": {"username": "vyos", "password": "***"},
            "ssl": {"ca_certificate": "office-ca"},
        }],
        "total": 1,
    }


def test_sstpc_config_leaves_unset_flags_false(monkeypatch, commit):
    row = ROUTERS[IDS.index("sstpc")]
    app, _state = _client(monkeypatch, commit, row, iface={"server": "vpn.example.com"})
    with TestClient(app) as http:
        resp = http.get("/vyos/sstpc/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    for key in ("disabled", "no_default_route", "no_peer_dns"):
        assert iface[key] is False, key
    for key in ("description", "port", "default_route_distance", "mtu", "vrf", "authentication", "ssl"):
        assert iface[key] is None, key


@pytest.mark.parametrize("full_config", [
    {}, {"interfaces": {}}, {"interfaces": {"sstpc": {}}}, {"interfaces": {"sstpc": None}},
    {"interfaces": {"sstpc": {"sstpc0": None}}},
])
def test_sstpc_parse_config_without_interfaces(full_config):
    mapper = cast(SstpcInterfaceMapper, CommandMapperRegistry.get_mapper("interface_sstpc", "1.4.3"))
    assert mapper.parse_config(full_config) == {"interfaces": [], "total": 0}


@pytest.mark.parametrize("module, mapper_cls", [
    ("macsec", MacsecInterfaceMapper),
    ("sstpc", SstpcInterfaceMapper),
])
def test_macsec_and_sstpc_mappers_keep_only_the_delegating_parse(module, mapper_cls):
    """The walk lives in `<type>_config_parse`, on the shared ethernet helpers."""
    for gone in ("parse_single_interface", "parse_interfaces_of_type", "_values", "_secret"):
        assert not hasattr(mapper_cls, gone), gone
    source = (BACKEND / "vyos_mappers" / "interfaces" / f"{module}.py").read_text()
    assert "MASKED_SECRET" not in source
    parse_source = (BACKEND / "vyos_mappers" / "interfaces" / f"{module}_config_parse.py").read_text()
    assert "from .ethernet_config_parse import" in parse_source


# Kept outside the interface packages on purpose: WireGuard, whose page is under VPN.
OUTSIDE_INTERFACE_PACKAGES = {"wireguard"}
# Every `interfaces <type>` node both labs have, as a module name.
INTERFACE_TYPES = sorted(name.replace("-", "_") for name in SECTIONS["interfaces"])


@pytest.mark.parametrize("package", ["vyos_mappers", "vyos_builders", "routers"])
def test_every_interface_type_backend_lives_in_the_interface_packages(package):
    """An interface type in a package of its own is a second home for one kind of work."""
    root = BACKEND / package
    missing = {name for name in INTERFACE_TYPES if not (root / "interfaces" / f"{name}.py").is_file()}
    own_package = {
        name for name in INTERFACE_TYPES if (root / f"{name}.py").is_file() or any((root / name).glob("*.py"))
    }
    assert missing == own_package == OUTSIDE_INTERFACE_PACKAGES


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
@pytest.mark.parametrize("feature", sorted(_INTERFACE_BUILDERS))
def test_no_interface_capabilities_carry_version_flags(feature, version):
    """The screens read feature flags, never a version split made from the version string."""
    capabilities = _INTERFACE_BUILDERS[feature](version=version).get_capabilities()
    assert "version_info" not in capabilities
    assert capabilities["version"] == version
