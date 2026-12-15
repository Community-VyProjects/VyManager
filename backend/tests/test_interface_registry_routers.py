"""GENEVE, input, L2TPv3, loopback, MACsec, SSTPC and VTI routers: registry mapper, 400 passthrough, batch off the loop.

GET /config loads the mapper from ``CommandMapperRegistry`` for 1.4 and for
the rolling 1.5 string. A stub service records what the handlers send; the app
middleware records the event-loop thread so a device call made on it is caught.
"""

import ast
import importlib
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from vyos_builders.interfaces.geneve import GeneveInterfaceBuilderMixin
from vyos_builders.interfaces.input import InputInterfaceBuilderMixin
from vyos_builders.interfaces.l2tpv3 import L2TPv3InterfaceBuilderMixin
from vyos_builders.interfaces.loopback import LoopbackInterfaceBuilderMixin
from vyos_builders.interfaces.macsec import MacsecInterfaceBuilderMixin
from vyos_builders.interfaces.sstpc import SstpcInterfaceBuilderMixin
from vyos_builders.interfaces.vti import VtiInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.geneve import GeneveInterfaceMapper
from vyos_mappers.interfaces.l2tpv3 import L2TPv3InterfaceMapper

BACKEND = Path(__file__).resolve().parents[1]
ROLLING = "2026.09.23-0027-rolling"

# (module, url prefix, CLI type, sample name, service batch factory or None when
#  the router builds the mixin itself, builder, feature group)
ROUTERS = [
    ("geneve", "/vyos/geneve", "geneve", "gnv0", "create_geneve_batch",
     GeneveInterfaceBuilderMixin, "GENEVE"),
    ("input", "/vyos/input", "input", "ifb0", "create_input_batch",
     InputInterfaceBuilderMixin, "INPUT_IFACE"),
    ("l2tpv3", "/vyos/l2tpv3", "l2tpv3", "l2tpeth0", "create_l2tpv3_batch",
     L2TPv3InterfaceBuilderMixin, "INTERFACES"),
    ("loopback", "/vyos/loopback", "loopback", "lo", "create_loopback_batch",
     LoopbackInterfaceBuilderMixin, "LOOPBACK"),
    ("macsec", "/vyos/macsec", "macsec", "macsec0", None,
     MacsecInterfaceBuilderMixin, "MACSEC"),
    ("sstpc", "/vyos/sstpc", "sstpc", "sstpc0", None,
     SstpcInterfaceBuilderMixin, "SSTPC"),
    ("vti", "/vyos/vti", "vti", "vti0", "create_vti_batch",
     VtiInterfaceBuilderMixin, "VTI"),
]
IDS = [row[0] for row in ROUTERS]


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.4"}


def _client(monkeypatch, commit, row, session=None, iface=None):
    module, _prefix, cli, name, factory, builder_cls, _group = row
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

    if factory:
        setattr(Service, factory, lambda self: builder_cls(version=commit["version"]))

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
        "source_validation": ["strict", "loose", "disable"],
        "parameters_ip_df": ["set", "unset", "inherit"],
        "ipv6_accept_dad": ["0", "1", "2"],
    }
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
            "mirror_configured": True,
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
        "ipv6_address_no_default_link_local", "mirror_configured",
    ):
        assert iface[key] is False, key
    for key in ("encapsulation", "destination_port", "source_port", "ipv6_address_interface_identifier"):
        assert iface[key] is None, key


def test_l2tpv3_config_reports_a_bare_mirror_node(monkeypatch, commit):
    """Deleting both mirror leaves leaves `mirror {}`; the screen deletes it by this flag."""
    row = ROUTERS[IDS.index("l2tpv3")]
    app, _state = _client(monkeypatch, commit, row, iface={**L2TPV3_REQUIRED, "mirror": {}})
    with TestClient(app) as http:
        resp = http.get("/vyos/l2tpv3/config")
    assert resp.status_code == 200, resp.text
    iface = resp.json()["interfaces"][0]
    assert iface["mirror_configured"] is True
    assert (iface["mirror_ingress"], iface["mirror_egress"]) == (None, None)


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
