"""Dummy interface router: config walk on the mapper, registry lookup, 400 passthrough.

GET /config loads the mapper from ``CommandMapperRegistry`` and returns
``mapper.parse_config(full_config)`` through the response models; the router
no longer walks ``full_config`` itself (#1455). Every route passes the
no-session 400 through instead of turning it into a 500 (#1644).
"""

import ast
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.interfaces.dummy import DummyInterfacesConfigResponse
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.dummy import DummyInterfaceMapper

MODULE = "routers.interfaces.dummy"
ROUTER = Path(__file__).resolve().parents[1] / "routers/interfaces/dummy.py"
ROLLING = "2026.09.23-0027-rolling"


def _tree():
    """Every dummy leaf on 1.5, in the JSON shape the device returns."""
    return {
        "interfaces": {
            "dummy": {
                "dum0": {
                    "address": ["192.0.2.1/32", "2001:db8::1/128"],
                    "description": "loop",
                    "vrf": "red",
                    "mtu": "1500",
                    "disable": {},
                    "ip": {"disable-forwarding": {}, "source-validation": "strict"},
                    "ipv6": {
                        "disable-forwarding": {},
                        "address": {"eui64": "2001:db8:1::/64", "no-default-link-local": {}},
                    },
                    "mirror": {"ingress": "eth0", "egress": "eth1"},
                    "mac": "00:11:22:33:44:55",
                    "netns": "ns1",
                },
                "dum1": {"address": "198.51.100.1/32", "redirect": "eth0"},
                # Both mirror leaves deleted: the bare node stays.
                "dum2": {"mirror": {}},
                "dum3": {},
            }
        },
        "netns": {"name": {"ns2": {}, "ns1": {}}},
    }


def _client(monkeypatch, version, full_config=None, session_error=None):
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
    mapper = CommandMapperRegistry.get_mapper("interface_dummy", ROLLING)
    assert isinstance(mapper, DummyInterfaceMapper)
    response = DummyInterfacesConfigResponse(**mapper.parse_config(_tree()))
    rows = {row.name: row for row in response.interfaces}

    dum0 = rows["dum0"]
    assert dum0.addresses == ["192.0.2.1/32", "2001:db8::1/128"]
    assert (dum0.description, dum0.vrf, dum0.mtu) == ("loop", "red", "1500")
    assert dum0.disable is True
    assert dum0.ip_disable_forwarding is True
    assert dum0.ip_source_validation == "strict"
    assert dum0.ipv6_disable_forwarding is True
    assert dum0.ipv6_address_eui64 == ["2001:db8:1::/64"]
    assert dum0.ipv6_address_no_default_link_local is True
    assert dum0.mirror_configured is True
    assert (dum0.mirror_ingress, dum0.mirror_egress) == ("eth0", "eth1")
    assert (dum0.mac, dum0.netns) == ("00:11:22:33:44:55", "ns1")

    dum1 = rows["dum1"]
    assert dum1.addresses == ["198.51.100.1/32"]
    assert dum1.redirect == "eth0"
    assert dum1.mirror_configured is False
    assert dum1.disable is False

    assert rows["dum2"].mirror_configured is True
    assert rows["dum2"].mirror_ingress is None
    assert rows["dum3"].addresses == []

    assert response.total == 4
    assert response.by_type == {"dummy": 4}
    assert response.by_vrf == {"red": 1}
    assert response.netns_names == ["ns1", "ns2"]


def test_unconfigured_returns_the_same_shape():
    mapper = CommandMapperRegistry.get_mapper("interface_dummy", "1.4")
    assert isinstance(mapper, DummyInterfaceMapper)
    assert mapper.parse_config({}) == {
        "interfaces": [],
        "total": 0,
        "by_type": {"dummy": 0},
        "by_vrf": {},
        "netns_names": [],
    }


@pytest.mark.parametrize("version", ["1.4", ROLLING])
def test_get_config_returns_the_mapper_parse(monkeypatch, version):
    client, _ = _client(monkeypatch, version, _tree())
    response = client.get("/vyos/dummy/config")
    assert response.status_code == 200
    body = response.json()
    assert [row["name"] for row in body["interfaces"]] == ["dum0", "dum1", "dum2", "dum3"]
    assert body["netns_names"] == ["ns1", "ns2"]


def test_router_does_not_walk_the_config_or_import_in_handlers():
    tree = ast.parse(ROUTER.read_text())
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef):
            for inner in ast.walk(node):
                assert not isinstance(inner, (ast.Import, ast.ImportFrom)), node.name
    source = ROUTER.read_text()
    assert 'full_config.get(' not in source
    assert "dummy_versions" not in source
    assert 'CommandMapperRegistry.get_mapper("interface_dummy"' in source


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", "/vyos/dummy/capabilities", None),
        ("get", "/vyos/dummy/config", None),
        ("post", "/vyos/dummy/batch", {"interface": "dum0", "operations": [{"op": "delete_interface"}]}),
    ],
)
def test_no_session_400_passes_through(monkeypatch, method, path, body):
    error = HTTPException(status_code=400, detail="No active VyOS session")
    client, executed = _client(monkeypatch, "1.4", session_error=error)
    response = client.request(method.upper(), path, json=body)
    assert response.status_code == 400
    assert response.json()["detail"] == "No active VyOS session"
    assert executed == []


def test_delete_mirror_reaches_the_device(monkeypatch):
    client, executed = _client(monkeypatch, "1.4")
    response = client.post(
        "/vyos/dummy/batch",
        json={"interface": "dum2", "operations": [{"op": "delete_mirror"}, {"op": "set_redirect", "value": "eth0"}]},
    )
    assert response.status_code == 200
    assert executed == [[
        ("delete", ["interfaces", "dummy", "dum2", "mirror"]),
        ("set", ["interfaces", "dummy", "dum2", "redirect", "eth0"]),
    ]]


@pytest.mark.parametrize("name", ["", "dum", "dum0 ", "dummy0", "eth0", "dum0.10"])
def test_batch_rejects_a_name_outside_the_lab_tag_regex(monkeypatch, name):
    client, executed = _client(monkeypatch, "1.4.3")
    response = client.post(
        "/vyos/dummy/batch",
        json={"interface": name, "operations": [{"op": "set_interface_description", "value": "x"}]},
    )
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid interface name"}
    assert executed == []

