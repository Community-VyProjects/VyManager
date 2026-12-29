"""VPP interface router: config walk on the mapper, registry lookup, 1.4 gate, 400 passthrough.

GET /config loads the mapper from ``CommandMapperRegistry`` and returns
``mapper.parse_config(full_config)`` through the response models; the router
no longer walks ``full_config`` itself (#1898) or imports the version factory
in a handler (#1631). Every route passes the no-session 400 through instead of
turning it into a 500 (#1644, #1843). A batch on 1.4 is a 400 and never
reaches the device.
"""

import ast
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.interfaces.vpp import VppConfigResponse
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.vpp import VppInterfaceMapper

MODULE = "routers.interfaces.vpp"
ROUTER = Path(__file__).resolve().parents[1] / "routers/interfaces/vpp.py"
ROLLING = "2026.09.23-0027-rolling"


def _tree():
    """Every VPP leaf on 1.5, in the JSON shape the device returns."""
    tree = {
        "interfaces": {
            "vpp": {
                "bonding": {
                    "vppbond0": {
                        "address": ["192.0.2.1/24", "2001:db8::1/64"],
                        "description": "uplink",
                        "disable": {},
                        "hash-policy": "layer3+4",
                        "mac": "00:11:22:33:44:55",
                        "member": {"interface": ["eth1", "eth2"]},
                        "mode": "active-backup",
                        "mtu": "9000",
                        "vif": {
                            "10": {"address": "dhcp", "description": "users", "disable": {}, "mtu": "1500"},
                            "20": {},
                        },
                    },
                    "vppbond1": {"member": {"interface": "eth3"}},
                },
                "bridge": {
                    "vppbr1": {
                        "description": "lan",
                        "member": {"interface": {"vpplo1": {"bvi": {}}, "vppbond0": {}}},
                    },
                },
                "gre": {
                    "vppgre0": {
                        "address": "10.0.0.1/30",
                        "description": "tun",
                        "disable": {},
                        "key": "42",
                        "mtu": "1476",
                        "remote": "203.0.113.2",
                        "source-address": "203.0.113.1",
                        "tunnel-type": "teb",
                    },
                },
                "ipip": {
                    "vppipip0": {
                        "address": "10.0.1.1/30",
                        "description": "ipip",
                        "disable": {},
                        "mtu": "1480",
                        "remote": "203.0.113.3",
                        "source-address": "203.0.113.1",
                    },
                },
                "loopback": {
                    "vpplo1": {
                        "address": "198.51.100.1/32",
                        "description": "bvi",
                        "disable": {},
                        "mac": "02:00:00:00:00:01",
                        "mtu": "1500",
                        "vif": {"5": {"address": ["192.0.2.9/32", "dhcpv6"]}},
                    },
                },
                "vxlan": {
                    "vppvxlan0": {
                        "address": "10.1.0.1/24",
                        "description": "overlay",
                        "disable": {},
                        "mtu": "1450",
                        "remote": "203.0.113.9",
                        "source-address": "203.0.113.1",
                        "vni": "100",
                    },
                },
                "xconnect": {
                    "vppxcon0": {
                        "description": "l2",
                        "disable": {},
                        "member": {"interface": ["eth4", "vppgre0"]},
                    },
                },
            }
        },
        "vpp": {
            "settings": {"interface": {"eth2": {}, "eth1": {}}},
            "nat": {
                "cgnat": {"interface": {"inside": "eth5", "outside": ["eth6", "eth7"]}},
                "nat44": {
                    "interface": {"inside": ["eth8"], "outside": "eth9"},
                    "address-pool": {
                        "translation": {"interface": "eth10"},
                        "twice-nat": {"interface": ["eth11"]},
                    },
                    "exclude": {"rule": {"10": {"external-interface": "eth12"}, "20": {}}},
                },
            },
            "acl": {"ip": {"interface": {"eth13": {}}}, "mac": {"interface": {"eth14": {}}}},
            "ipfix": {"interface": {"eth15": {}}},
            "sflow": {"interface": ["eth16", "eth5"]},
        },
        "service": {"pppoe-server": {"interface": {"vppbond0.10": {}, "eth3": {"vlan": "20"}}}},
    }
    tree["interfaces"]["ethernet"] = {
        "eth1": {
            "address": ["203.0.113.1/24", "dhcp", "2001:db8::1/64"],
            "vif": {"10": {"address": "198.51.100.5/24"}},
            # A vif-c address is no tunnel source either.
            "vif-s": {"20": {"address": ["192.0.2.33/28", "dhcpv6"], "vif-c": {"30": {"address": "192.0.2.65/28"}}}},
        },
        "eth2": {"address": "dhcp"},
        # Not a VPP settings interface: its address is no tunnel source.
        "eth0": {"address": "192.0.2.200/24"},
    }
    return tree


def _client(monkeypatch, version, full_config=None, session_error=None, status=200):
    executed = []

    async def allow(*_args, **_kwargs):
        return None

    class Service:
        def get_version(self):
            return version

        def get_full_config(self, refresh=False):
            return full_config or {}

        def execute_batch(self, batch):
            executed.append([(item["op"], item["path"]) for item in batch.get_operations()])
            if status != 200:
                return SimpleNamespace(status=status, result=None, error="Commit failed")
            return SimpleNamespace(status=200, result={}, error=None)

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
    return TestClient(app), executed


def test_parse_config_fills_every_leaf_through_the_response_model():
    mapper = CommandMapperRegistry.get_mapper("interface_vpp", ROLLING)
    assert isinstance(mapper, VppInterfaceMapper)
    response = VppConfigResponse(**mapper.parse_config(_tree()))

    bond = {row.name: row for row in response.bonding}
    b0 = bond["vppbond0"]
    assert b0.addresses == ["192.0.2.1/24", "2001:db8::1/64"]
    assert (b0.description, b0.disabled, b0.hash_policy, b0.mac, b0.mode, b0.mtu) == (
        "uplink", True, "layer3+4", "00:11:22:33:44:55", "active-backup", "9000",
    )
    assert b0.members == ["eth1", "eth2"]
    vifs = {v.vlan_id: v for v in b0.vif}
    assert vifs["10"].addresses == ["dhcp"]
    assert (vifs["10"].description, vifs["10"].disabled, vifs["10"].mtu) == ("users", True, "1500")
    assert (vifs["20"].addresses, vifs["20"].disabled) == ([], False)
    assert bond["vppbond1"].members == ["eth3"]
    assert bond["vppbond1"].mode is None

    br = response.bridge[0]
    assert (br.name, br.description) == ("vppbr1", "lan")
    assert [(m.interface, m.bvi) for m in br.members] == [("vpplo1", True), ("vppbond0", False)]

    gre = response.gre[0]
    assert (gre.addresses, gre.description, gre.disabled, gre.key, gre.mtu) == (
        ["10.0.0.1/30"], "tun", True, "42", "1476",
    )
    assert (gre.remote, gre.source_address, gre.tunnel_type) == ("203.0.113.2", "203.0.113.1", "teb")

    ipip = response.ipip[0]
    assert (ipip.addresses, ipip.description, ipip.disabled, ipip.mtu, ipip.remote, ipip.source_address) == (
        ["10.0.1.1/30"], "ipip", True, "1480", "203.0.113.3", "203.0.113.1",
    )

    lo = response.loopback[0]
    assert (lo.addresses, lo.description, lo.disabled, lo.mac, lo.mtu) == (
        ["198.51.100.1/32"], "bvi", True, "02:00:00:00:00:01", "1500",
    )
    assert lo.vif[0].addresses == ["192.0.2.9/32", "dhcpv6"]

    vx = response.vxlan[0]
    assert (vx.addresses, vx.description, vx.disabled, vx.mtu, vx.remote, vx.source_address, vx.vni) == (
        ["10.1.0.1/24"], "overlay", True, "1450", "203.0.113.9", "203.0.113.1", "100",
    )

    xc = response.xconnect[0]
    assert (xc.description, xc.disabled, xc.members) == ("l2", True, ["eth4", "vppgre0"])

    assert response.total == 8
    assert response.settings_interfaces == ["eth1", "eth2"]
    assert response.feature_interfaces == [
        "eth10", "eth11", "eth12", "eth13", "eth14", "eth15", "eth16", "eth5", "eth6", "eth7", "eth8", "eth9",
    ]
    assert response.pppoe_server_interfaces == ["eth3", "vppbond0.10"]
    assert response.tunnel_source_addresses == ["192.0.2.33", "198.51.100.5", "2001:db8::1", "203.0.113.1"]


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_unconfigured_returns_the_same_shape(version):
    mapper = CommandMapperRegistry.get_mapper("interface_vpp", version)
    assert isinstance(mapper, VppInterfaceMapper)
    assert mapper.parse_config({}) == {
        "bonding": [],
        "bridge": [],
        "gre": [],
        "ipip": [],
        "loopback": [],
        "vxlan": [],
        "xconnect": [],
        "total": 0,
        "settings_interfaces": [],
        "feature_interfaces": [],
        "pppoe_server_interfaces": [],
        "tunnel_source_addresses": [],
    }


def test_get_config_returns_the_mapper_parse(monkeypatch):
    client, _ = _client(monkeypatch, ROLLING, _tree())
    response = client.get("/vyos/vpp/config")
    assert response.status_code == 200
    body = response.json()
    assert [row["name"] for row in body["bonding"]] == ["vppbond0", "vppbond1"]
    assert body["loopback"][0]["mac"] == "02:00:00:00:00:01"
    assert body["settings_interfaces"] == ["eth1", "eth2"]
    assert body["total"] == 8


def test_router_does_not_walk_the_config_or_import_in_handlers():
    tree = ast.parse(ROUTER.read_text())
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef):
            for inner in ast.walk(node):
                assert not isinstance(inner, (ast.Import, ast.ImportFrom)), node.name
    source = ROUTER.read_text()
    assert "full_config.get(" not in source
    assert "vpp_versions" not in source
    assert 'CommandMapperRegistry.get_mapper("interface_vpp"' in source


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", "/vyos/vpp/capabilities", None),
        ("get", "/vyos/vpp/config", None),
        ("post", "/vyos/vpp/batch", {"interface": "vpplo1", "operations": [{"op": "delete_loopback"}]}),
    ],
)
def test_no_session_400_passes_through(monkeypatch, method, path, body):
    error = HTTPException(status_code=400, detail="No active VyOS session")
    client, executed = _client(monkeypatch, ROLLING, session_error=error)
    response = client.request(method.upper(), path, json=body)
    assert response.status_code == 400
    assert response.json()["detail"] == "No active VyOS session"
    assert executed == []


def test_capabilities_route_reports_the_1_4_gate(monkeypatch):
    client, _ = _client(monkeypatch, "1.4.3")
    body = client.get("/vyos/vpp/capabilities").json()
    assert body["supported"] is False
    client, _ = _client(monkeypatch, ROLLING)
    assert client.get("/vyos/vpp/capabilities").json()["supported"] is True


def test_batch_on_1_4_is_a_400_and_never_reaches_the_device(monkeypatch):
    client, executed = _client(monkeypatch, "1.4.3")
    response = client.post(
        "/vyos/vpp/batch",
        json={"interface": "vpplo1", "operations": [{"op": "set_loopback_mtu", "value": "1500"}]},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "VPP interfaces are not supported on this device"
    assert executed == []


def test_batch_splits_colon_values_onto_vif_paths(monkeypatch):
    client, executed = _client(monkeypatch, ROLLING)
    response = client.post(
        "/vyos/vpp/batch",
        json={
            "interface": "vppbond0",
            "operations": [
                {"op": "set_bonding_vif", "value": "10"},
                {"op": "set_bonding_vif_address", "value": "10:2001:db8::1/64"},
                {"op": "set_bonding_vif_description", "value": "10:a:b"},
                {"op": "set_bonding_member", "value": "eth1"},
            ],
        },
    )
    assert response.status_code == 200
    assert response.json()["success"] is True
    base = ["interfaces", "vpp", "bonding", "vppbond0"]
    assert executed == [[
        ("set", base + ["vif", "10"]),
        ("set", base + ["vif", "10", "address", "2001:db8::1/64"]),
        ("set", base + ["vif", "10", "description", "a:b"]),
        ("set", base + ["member", "interface", "eth1"]),
    ]]


@pytest.mark.parametrize(
    "operation,detail",
    [
        ({"op": "set_loopback_mac"}, "Operation 'set_loopback_mac' requires a value"),
        ({"op": "set_loopback_vif_mtu", "value": "10"}, "Operation 'set_loopback_vif_mtu' requires value in 'param1:param2' format"),
        ({"op": "set_nothing", "value": "x"}, None),
    ],
)
def test_bad_ops_are_400(monkeypatch, operation, detail):
    client, executed = _client(monkeypatch, ROLLING)
    response = client.post("/vyos/vpp/batch", json={"interface": "vpplo1", "operations": [operation]})
    assert response.status_code == 400
    if detail is not None:
        assert response.json()["detail"] == detail
    assert executed == []


def test_failed_commit_reports_the_device_error(monkeypatch):
    client, _ = _client(monkeypatch, ROLLING, status=400)
    response = client.post(
        "/vyos/vpp/batch",
        json={"interface": "vpplo1", "operations": [{"op": "set_loopback", "value": None}]},
    )
    assert response.status_code == 200
    assert response.json() == {"success": False, "data": None, "error": "Commit failed"}


@pytest.mark.parametrize("name", [
    "vppbond0", "vppbr1", "vppbr10", "vppgre0", "vppipip3", "vpplo1", "vppvxlan7", "vppxcon2",
])
def test_batch_accepts_every_lab_vpp_name(monkeypatch, name):
    client, executed = _client(monkeypatch, ROLLING)
    response = client.post(
        "/vyos/vpp/batch",
        json={"interface": name, "operations": [{"op": "set_loopback", "value": None}]},
    )
    assert response.status_code == 200, response.text
    assert len(executed) == 1


@pytest.mark.parametrize("name", [
    "", " ", "vppbr0", "vpplo", "vpplo1 ", "vpplo1\n", "lo", "eth0", "vppfoo1", "vpplo1;x",
])
def test_batch_rejects_a_name_outside_the_lab_tag_regexes(monkeypatch, name):
    client, executed = _client(monkeypatch, ROLLING)
    response = client.post(
        "/vyos/vpp/batch",
        json={"interface": name, "operations": [{"op": "set_loopback", "value": None}]},
    )
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid interface name"}
    assert executed == []

