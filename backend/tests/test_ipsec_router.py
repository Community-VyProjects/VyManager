"""IPsec routes: the config response in its final shape with no secret in it, and the batch arguments."""

from types import SimpleNamespace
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


# Every leaf the walk reads, each with a value of its own.
FULL = {
    "esp-group": {"ESP": {
        "compression": {}, "disable-rekey": {}, "life-bytes": "1025", "life-packets": "1001", "lifetime": "3600",
        "mode": "tunnel", "pfs": "dh-group14",
        "proposal": {"1": {"encryption": "aes256", "hash": "sha256", "esn": "esn"}},
    }},
    "ike-group": {"IKE": {
        "close-action": "start",
        "dead-peer-detection": {"action": "restart", "interval": "30", "timeout": "120"},
        "disable-mobike": {}, "ikev2-reauth": {}, "key-exchange": "ikev2", "lifetime": "28800", "mode": "main",
        "proposal": {"1": {"dh-group": "19", "encryption": "aes128", "hash": "sha384", "prf": "prfsha512", "esn": "no-esn"}},
    }},
    "site-to-site": {"peer": {"PEER": {
        "authentication": {
            "local-id": "local", "mode": "rsa", "ppk": {"id": "ppk1", "required": {}}, "remote-id": "remote",
            "rsa": {"local-key": "LK", "passphrase": "T-1", "remote-key": "RK"}, "use-x509-id": {},
            "x509": {"ca-certificate": ["CA1", "CA2"], "certificate": "CRT", "passphrase": "T-2"},
        },
        "childless": "allow", "connection-type": "initiate", "default-esp-group": "ESPD", "description": "text",
        "dhcp-interface": "eth3", "disable": {}, "force-udp-encapsulation": {}, "ike-group": "IKE",
        "ikev2-reauth": "yes", "local-address": "192.0.2.1", "remote-address": ["192.0.2.2", "192.0.2.3"],
        "replay-window": "32", "unique": "keep", "virtual-address": "10.9.0.1",
        "tunnel": {"0": {
            "disable": {}, "esp-group": "ESPT", "local": {"port": "443", "prefix": "10.1.0.0/16"},
            "priority": "7", "protocol": "tcp", "remote": {"port": "80", "prefix": ["10.2.0.0/16", "10.3.0.0/16"]},
        }},
        "vti": {
            "bind": "vti0", "esp-group": "ESPV",
            "traffic-selector": {"local": {"prefix": "10.4.0.0/16"}, "remote": {"prefix": "10.5.0.0/16"}},
        },
    }}},
    "remote-access": {
        "connection": {"RW": {
            "authentication": {
                "always-send-cert": {}, "client-mode": "eap-tls", "eap-id": "%any", "local-id": "rw-local",
                "local-users": {"username": {"alice": {"disable": {}, "password": "T-3"}}},
                "ppk": {"id": "ppk2", "required": {}}, "pre-shared-secret": "T-4", "server-mode": "x509",
                "x509": {"ca-certificate": "CA3", "certificate": "CRT3", "passphrase": "T-5"},
            },
            "bind": "vti5", "childless": "never", "description": "road", "dhcp-interface": "eth4", "disable": {},
            "esp-group": "ESPR", "ike-group": "IKER", "local": {"port": "500", "prefix": "0.0.0.0/0"},
            "local-address": "192.0.2.9", "pool": ["P1", "P2"], "replay-window": "64", "timeout": "28", "unique": "replace",
        }},
        "pool": {"P1": {
            "exclude": "10.6.0.1", "name-server": ["9.9.9.9", "1.1.1.1"], "prefix": "10.6.0.0/24",
            "range": {"start": "10.6.0.10", "stop": "10.6.0.20"},
        }},
        "radius": {"server": {"192.0.2.7": {"disable": {}, "disable-accounting": {}, "key": "T-6", "port": "1812"}}},
    },
    "profile": {"NHRP": {"disable": {}}},
    "options": {
        "disable-route-autoinstall": {}, "flexvpn": {}, "interface": "dum1", "virtual-ip": {},
        "retransmission": {"attempts": "5", "base": "1.8", "timeout": "4"},
    },
}
FULL_PARSED = {
    "esp": [
        {
            "name": "ESP",
            "compression": True,
            "disable_rekey": True,
            "life_bytes": "1025",
            "life_packets": "1001",
            "lifetime": "3600",
            "mode": "tunnel",
            "pfs": "dh-group14",
            "proposals": [{"number": "1", "encryption": "aes256", "hash": "sha256", "esn": "esn"}],
        },
    ],
    "ike": [
        {
            "name": "IKE",
            "close_action": "start",
            "dpd_action": "restart",
            "dpd_interval": "30",
            "dpd_timeout": "120",
            "disable_mobike": True,
            "ikev2_reauth": True,
            "key_exchange": "ikev2",
            "lifetime": "28800",
            "mode": "main",
            "proposals": [
                {
                    "number": "1",
                    "dh_group": "19",
                    "encryption": "aes128",
                    "hash": "sha384",
                    "prf": "prfsha512",
                    "esn": "no-esn",
                },
            ],
        },
    ],
    "peer": [
        {
            "name": "PEER",
            "description": "text",
            "disabled": True,
            "ike_group": "IKE",
            "default_esp_group": "ESPD",
            "local_address": "192.0.2.1",
            "remote_address": ["192.0.2.2", "192.0.2.3"],
            "dhcp_interface": "eth3",
            "connection_type": "initiate",
            "force_udp_encapsulation": True,
            "ikev2_reauth": "yes",
            "replay_window": "32",
            "virtual_address": ["10.9.0.1"],
            "unique": "keep",
            "childless": "allow",
            "authentication": {
                "mode": "rsa",
                "ppk_id": "ppk1",
                "ppk_required": True,
                "local_id": "local",
                "remote_id": "remote",
                "use_x509_id": True,
                "x509": {"ca_certificate": ["CA1", "CA2"], "certificate": "CRT", "passphrase": MASK},
                "rsa": {"local_key": "LK", "remote_key": "RK", "passphrase": MASK},
            },
            "tunnels": [
                {
                    "number": "0",
                    "disabled": True,
                    "esp_group": "ESPT",
                    "local_prefix": ["10.1.0.0/16"],
                    "local_port": "443",
                    "remote_prefix": ["10.2.0.0/16", "10.3.0.0/16"],
                    "remote_port": "80",
                    "priority": "7",
                    "protocol": "tcp",
                },
            ],
            "vti": {
                "bind": "vti0",
                "esp_group": "ESPV",
                "traffic_selector": {"local_prefix": ["10.4.0.0/16"], "remote_prefix": ["10.5.0.0/16"]},
            },
        },
    ],
    "conn": [
        {
            "name": "RW",
            "description": "road",
            "esp_group": "ESPR",
            "ike_group": "IKER",
            "local_address": "192.0.2.9",
            "pools": ["P1", "P2"],
            "auth_server_mode": "x509",
            "auth_client_mode": "eap-tls",
            "auth_local_id": "rw-local",
            "auth_psk": MASK,
            "auth_always_send_cert": True,
            "auth_x509_ca_cert": ["CA3"],
            "auth_x509_cert": "CRT3",
            "auth_x509_passphrase": MASK,
            "auth_eap_id": "%any",
            "auth_ppk_id": "ppk2",
            "auth_ppk_required": True,
            "disabled": True,
            "dhcp_interface": "eth4",
            "replay_window": "64",
            "timeout": "28",
            "unique": "replace",
            "local_prefix": ["0.0.0.0/0"],
            "local_port": "500",
            "bind": "vti5",
            "childless": "never",
            "local_users": [{"username": "alice", "disabled": True, "password": MASK}],
        },
    ],
    "pools": [
        {
            "name": "P1",
            "prefix": "10.6.0.0/24",
            "name_servers": ["9.9.9.9", "1.1.1.1"],
            "exclude": ["10.6.0.1"],
            "range_start": "10.6.0.10",
            "range_stop": "10.6.0.20",
        },
    ],
    "radius": [
        {
            "address": "192.0.2.7",
            "key": MASK,
            "port": "1812",
            "disabled": True,
            "disable_accounting": True,
        },
    ],
    "options": {
        "disable_route_autoinstall": True,
        "flexvpn": True,
        "virtual_ip": True,
        "interface": "dum1",
        "retransmission_attempts": "5",
        "retransmission_base": "1.8",
        "retransmission_timeout": "4",
    },
}


def _mapper(version: str) -> IPSecMapper:
    return cast(IPSecMapper, CommandMapperRegistry.get_mapper("ipsec", version))


@pytest.fixture
def client(monkeypatch):
    class Service:
        config = TREE
        version = ROLLING

        def __init__(self):
            self.executed = []

        def get_version(self):
            return self.version

        def execute_batch(self, batch):
            self.executed.append(batch.get_operations())
            return SimpleNamespace(status=200, result="", error=None)

        def get_full_config(self, refresh=False):
            return self.config

    async def allow(_request, _feature):
        return None

    service = Service()
    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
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


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_every_leaf_lands_under_its_own_key(version):
    config = _mapper(version).parse_config({"vpn": {"ipsec": FULL}})
    remote = config["remote_access"]
    assert {
        "esp": config["esp_groups"],
        "ike": config["ike_groups"],
        "peer": config["site_to_site_peers"],
        "conn": remote["connections"],
        "pools": remote["pools"],
        "radius": remote["radius"]["servers"],
        "options": config["options"],
    } == FULL_PARSED
    assert config["profiles"][0]["disabled"] is True


def _batch(test_client, op, value=None, item="N", op_item=None):
    operation = {"op": op, "value": value, "item_name": op_item}
    return test_client.post("/vyos/vpn/ipsec/batch", json={"item_name": item, "operations": [operation]})


PEER = ["vpn", "ipsec", "site-to-site", "peer", "N"]


@pytest.mark.parametrize("op, value, path", [
    ("delete_ra_connection", None, ["vpn", "ipsec", "remote-access", "connection", "N"]),
    ("set_s2s_peer_ike_group", "IKE", [*PEER, "ike-group", "IKE"]),
    ("set_s2s_peer_tunnel_local_prefix", "0|10.0.0.0/8", [*PEER, "tunnel", "0", "local", "prefix", "10.0.0.0/8"]),
    # A secret may be spaces, and may hold the separator.
    ("set_s2s_peer_auth_x509_passphrase", "  ", [*PEER, "authentication", "x509", "passphrase", "  "]),
    ("set_s2s_peer_auth_x509_passphrase", "a|b", [*PEER, "authentication", "x509", "passphrase", "a|b"]),
    ("delete_log_level", None, ["vpn", "ipsec", "log", "level"]),
])
def test_an_op_gets_the_item_and_its_values(client, op, value, path):
    test_client, service = client
    response = _batch(test_client, op, value)
    assert response.json()["success"] is True, response.text
    assert [operation["path"] for operation in service.executed[0]] == [path]


def test_an_op_may_name_its_own_item(client):
    test_client, service = client
    assert _batch(test_client, "set_interface", op_item="eth1").status_code == 200
    assert service.executed[0][0]["path"] == ["vpn", "ipsec", "interface", "eth1"]


@pytest.mark.parametrize("op, value, detail", [
    # The value is dropped otherwise, and the delete takes the whole connection.
    ("delete_ra_connection", "local-user-1", "Operation delete_ra_connection takes no value"),
    ("delete_log_level", "1", "Operation delete_log_level takes no value"),
    ("set_s2s_peer_ike_group", None, "Operation set_s2s_peer_ike_group requires a value"),
    ("set_s2s_peer_ike_group", "", "Operation set_s2s_peer_ike_group requires a value"),
    ("set_s2s_peer_tunnel_local_prefix", "0", "Operation set_s2s_peer_tunnel_local_prefix requires 2 values"),
    ("delete_s2s_peer_tunnel_local_prefix", "0|", "Operation delete_s2s_peer_tunnel_local_prefix requires 2 values"),
    ("set_s2s_peer_tunnel_local_prefix", "|10.0.0.0/8", "Operation set_s2s_peer_tunnel_local_prefix requires 2 values"),
    ("no_such_op", None, "Unknown operation: no_such_op"),
])
def test_a_missing_or_stray_value_is_refused(client, op, value, detail):
    test_client, service = client
    response = _batch(test_client, op, value)
    assert (response.status_code, response.json()["detail"]) == (400, detail)
    assert service.executed == []


@pytest.mark.parametrize("op, detail", [
    ("set_s2s_peer_dhcp_interface", "dhcp-interface must be an interface name"),
    ("set_s2s_peer_vti_bind", "vti bind must be an interface name"),
    ("set_profile_bind_tunnel", "bind tunnel must be an interface name"),
])
def test_a_refused_interface_name_is_a_400(client, op, detail):
    test_client, service = client
    response = _batch(test_client, op, "eth 0")
    assert (response.status_code, response.json()["detail"]) == (400, detail)
    assert service.executed == []


def test_an_op_the_version_lacks_is_a_400(client):
    test_client, service = client
    service.version = "1.4.3"
    response = _batch(test_client, "set_auth_ppk_id", "p")
    assert (response.status_code, response.json()["detail"]) == (
        400, "ipsec ppk is not supported on this device",
    )
    assert service.executed == []
