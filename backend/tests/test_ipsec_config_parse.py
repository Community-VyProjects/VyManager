"""IPsec config read-model: the final response shape, and no secret in it."""

from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ipsec import IPSecMapper

ROLLING = "2026.09.23-0027-rolling"
ROUTER = "routers.ipsec.ipsec"
MASK = "***"

TREE = {
    "vpn": {
        "ipsec": {
            "authentication": {
                "psk": {"K1": {"id": ["a", "b"], "secret": "T-s1", "secret-type": "plaintext", "dhcp-interface": "eth0"}, "K2": {}},
                "ppk": {"P1": {"id": "p", "secret": "T-s2"}, "P2": {}},
            },
            "disable-uniqreqids": {},
            "esp-group": {
                "ESP": {
                    "compression": {},
                    "lifetime": "3600",
                    "pfs": "enable",
                    "proposal": {
                        "10": {"encryption": "aes256", "hash": "sha256"},
                        "2": {"encryption": "aes128", "hash": "sha1", "esn": "esn"},
                    },
                },
            },
            "ike-group": {
                "IKE": {
                    "dead-peer-detection": {"action": "restart", "interval": "30", "timeout": "120"},
                    "ikev2-reauth": {},
                    "key-exchange": "ikev2",
                    "proposal": {"10": {"dh-group": "14"}, "2": {"dh-group": "2", "prf": "prfsha256"}},
                },
            },
            "interface": ["eth0", "eth1"],
            "log": {"level": "1", "subsystem": "ike"},
            "options": {"flexvpn": {}, "interface": "dum0", "retransmission": {"attempts": "5"}},
            "profile": {
                "NHRP": {
                    "authentication": {"mode": "pre-shared-secret", "pre-shared-secret": "T-s3"},
                    "bind": {"tunnel": "tun0"},
                    "esp-group": "ESP",
                    "ike-group": "IKE",
                },
                "BARE": {},
            },
            "remote-access": {
                "connection": {
                    "RW": {
                        "authentication": {
                            "local-users": {"username": {"u1": {"password": "T-s4"}, "u2": {"disable": {}}}},
                            "pre-shared-secret": "T-s5",
                            "ppk": {"id": "p", "required": {}},
                            "x509": {"ca-certificate": "CA", "certificate": "CRT", "passphrase": "T-s6"},
                        },
                        "local": {"port": "500", "prefix": "10.0.0.0/8"},
                        "pool": "POOL",
                    },
                    "PLAIN": {},
                },
                "dhcp": {"interface": "eth1", "server": "192.0.2.9"},
                "pool": {"POOL": {"exclude": "10.1.0.1", "name-server": ["9.9.9.9"], "prefix": "10.1.0.0/24", "range": {"start": "a", "stop": "b"}}},
                "radius": {"nas-identifier": "nas", "server": {"192.0.2.1": {"key": "T-s7", "disable": {}}, "192.0.2.2": {}}, "timeout": "3"},
            },
            "site-to-site": {
                "peer": {
                    "PEER": {
                        "authentication": {
                            "local-id": "l",
                            "mode": "x509",
                            "rsa": {"local-key": "L", "passphrase": "T-s8", "remote-key": "R"},
                            "x509": {"ca-certificate": ["CA"], "certificate": "CRT", "passphrase": "T-s9"},
                        },
                        "remote-address": "203.0.113.1",
                        "tunnel": {"10": {"local": {"prefix": "10.2.0.0/16"}}, "2": {"disable": {}, "remote": {"port": "80"}}},
                        "vti": {"bind": "vti0", "traffic-selector": {"local": {"prefix": "0.0.0.0/0"}}},
                    },
                    "OPEN": {},
                },
            },
        },
    },
}


def _mapper(version: str) -> IPSecMapper:
    return cast(IPSecMapper, CommandMapperRegistry.get_mapper("ipsec", version))


@pytest.fixture
def client(monkeypatch):
    class Service:
        config = TREE

        def get_version(self):
            return ROLLING

        def get_full_config(self, refresh=False):
            return self.config

    async def allow(_request, _feature):
        return None

    service = Service()
    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _request: service)
    from routers.ipsec.ipsec import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app), service


def test_the_route_returns_the_parsed_tree_and_no_secret(client):
    test_client, _ = client
    response = test_client.get("/vyos/vpn/ipsec/config")
    assert response.status_code == 200, response.text
    assert response.json() == _mapper(ROLLING).parse_config(TREE)
    # Every secret in the tree is spelled `T-s<n>`; an unmasked one names itself here.
    assert "T-s" not in response.text


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_each_stored_secret_is_masked_and_an_absent_one_is_none(version):
    config = _mapper(version).parse_config(TREE)
    peer, open_peer = config["site_to_site_peers"]
    remote, plain = config["remote_access"]["connections"]
    stored = [
        config["authentication"]["psk"][0]["secret"],
        config["authentication"]["ppk"][0]["secret"],
        config["profiles"][0]["auth_psk"],
        config["remote_access"]["radius"]["servers"][0]["key"],
        remote["auth_psk"],
        remote["auth_x509_passphrase"],
        remote["local_users"][0]["password"],
        peer["authentication"]["x509"]["passphrase"],
        peer["authentication"]["rsa"]["passphrase"],
    ]
    absent = [
        config["authentication"]["psk"][1]["secret"],
        config["authentication"]["ppk"][1]["secret"],
        config["profiles"][1]["auth_psk"],
        config["remote_access"]["radius"]["servers"][1]["key"],
        plain["auth_psk"],
        plain["auth_x509_passphrase"],
        remote["local_users"][1]["password"],
        open_peer["authentication"]["x509"]["passphrase"],
        open_peer["authentication"]["rsa"]["passphrase"],
    ]
    assert stored == [MASK] * len(stored)
    assert absent == [None] * len(absent)


def test_names_keep_the_config_order_and_numbers_sort_as_numbers():
    config = _mapper(ROLLING).parse_config(TREE)
    assert [row["number"] for row in config["ike_groups"][0]["proposals"]] == ["2", "10"]
    assert [row["number"] for row in config["esp_groups"][0]["proposals"]] == ["2", "10"]
    assert [row["number"] for row in config["site_to_site_peers"][0]["tunnels"]] == ["2", "10"]
    assert [row["name"] for row in config["remote_access"]["connections"]] == ["RW", "PLAIN"]
    assert config["totals"] == {
        "ike_groups": 1,
        "esp_groups": 1,
        "site_to_site_peers": 2,
        "remote_access_connections": 2,
        "remote_access_pools": 1,
        "profiles": 2,
    }


def test_the_plain_leaves():
    config = _mapper(ROLLING).parse_config(TREE)
    assert config["authentication"]["psk"][0] == {
        "name": "K1", "identities": ["a", "b"], "secret": MASK, "secret_type": "plaintext", "dhcp_interface": ["eth0"],
    }
    assert config["authentication"]["ppk"][0] == {
        "name": "P1", "identities": ["p"], "secret": MASK, "secret_type": None,
    }
    assert config["profiles"][0] == {
        "name": "NHRP", "disabled": False, "ike_group": "IKE", "esp_group": "ESP",
        "auth_mode": "pre-shared-secret", "auth_psk": MASK, "bind_tunnels": ["tun0"],
    }
    assert config["remote_access"]["dhcp"] == {"interface": "eth1", "server": "192.0.2.9"}
    assert config["remote_access"]["radius"] == {
        "nas_identifier": "nas", "timeout": "3",
        "servers": [
            {"address": "192.0.2.1", "key": MASK, "port": None, "disabled": True, "disable_accounting": False},
            {"address": "192.0.2.2", "key": None, "port": None, "disabled": False, "disable_accounting": False},
        ],
    }
    assert config["options"] == {
        "disable_route_autoinstall": False, "flexvpn": True, "virtual_ip": False, "interface": "dum0",
        "retransmission_attempts": "5", "retransmission_base": None, "retransmission_timeout": None,
    }
    assert config["log"] == {"level": "1", "subsystems": ["ike"]}
    assert config["interfaces"] == ["eth0", "eth1"]
    assert config["disable_uniqreqids"] is True


@pytest.mark.parametrize("tree", [{}, {"vpn": {}}, {"vpn": {"ipsec": {}}}])
def test_an_unconfigured_device_has_the_same_keys(client, tree):
    test_client, service = client
    service.config = tree
    body = test_client.get("/vyos/vpn/ipsec/config").json()
    full = _mapper(ROLLING).parse_config(TREE)
    assert body.keys() == full.keys()
    for section in ("options", "log", "remote_access", "authentication"):
        assert body[section].keys() == full[section].keys()
    assert body["remote_access"]["radius"] == {"nas_identifier": None, "timeout": None, "servers": []}
    assert body["ike_groups"] == body["site_to_site_peers"] == body["interfaces"] == []
    assert set(body["totals"].values()) == {0}
