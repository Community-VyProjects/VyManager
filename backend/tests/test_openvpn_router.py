"""OpenVPN router: registry config parse, builder capabilities, shared batch dispatch, client export.

GET /config returns ``mapper.parse_config(full_config)`` through the response
models (containers by key membership, the stored password masked); GET
/capabilities is the builder's; POST /batch runs builder ops through
``run_interface_batch`` (colon-split values, the lab name regex, 400 for
missing values, unknown ops and version-gated ops, and no commit when any op
is refused). GET /export-options and POST /client-export read the config
through the mapper's parse functions; client-export validates every
client-supplied word before the device is asked to generate anything.
"""

import ast
import base64
import datetime
import re
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Dict, cast

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.interfaces.openvpn import (
    OPENVPN_NAME_PATTERN,
    REMOTE_HOST_PATTERN,
    OpenvpnInterfaceConfig,
    OpenvpnInterfacesConfigResponse,
)
from vyos_builders.interfaces.openvpn import OpenvpnInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces import ethernet_config_parse, openvpn_config_parse
from vyos_mappers.interfaces import openvpn as mapper_module
from vyos_mappers.interfaces.openvpn import OpenvpnInterfaceMapper

MODULE = "routers.interfaces.openvpn"
BACKEND = Path(__file__).resolve().parents[1]
ROUTER = BACKEND / "routers/interfaces/openvpn.py"
MAPPER = BACKEND / "vyos_mappers/interfaces/openvpn.py"
PARSE = BACKEND / "vyos_mappers/interfaces/openvpn_config_parse.py"
ROLLING = "2026.09.23-0027-rolling"
BASE = ["interfaces", "openvpn", "vtun1"]
URL = "/vyos/openvpn"
UNSUPPORTED = "Operation is not supported on this VyOS version: "
PASSWORD = "s3cret-Pa55:word"
FINGERPRINTS = [
    ":".join(f"{i:02X}" for i in range(0xA0, 0xC0)),
    ":".join(f"{i:02x}" for i in range(0x10, 0x30)),
]
TLS_SECRET = "0f" * 256
PRIVATE_KEY = "MIGHAgEAMBMGByqGSM49-private-key-material"


def _certificate(common_name):
    """A self-signed certificate as VyOS stores it: base64 DER on one line."""
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, common_name)])
    now = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
        .serial_number(1).not_valid_before(now).not_valid_after(now + datetime.timedelta(days=30))
        .sign(key, hashes.SHA256())
    )
    return base64.b64encode(cert.public_bytes(serialization.Encoding.DER)).decode()


def _full(version):
    """Every leaf of the version's tree set."""
    v15 = "1.4" not in version
    encryption: Dict[str, Any] = {"cipher": "aes256"}
    address: Dict[str, Any] = {"autoconf": {}, "eui64": ["2001:db8:1::/64", "2001:db8:2::/64"], "no-default-link-local": {}}
    config: Dict[str, Any] = {
        "description": "site: hq",
        "disable": {},
        "device-type": "tap",
        "mode": "server",
        "protocol": "tcp-passive",
        "vrf": "T-red",
        "persistent-tunnel": {},
        "use-lzo-compression": {},
        "redirect": "dum93",
        "replace-default-route": {"local": "x"},
        "offload": {"dco": {}},
        "openvpn-option": ["--persist-key", "--float"],
        "authentication": {"username": "user1", "password": PASSWORD},
        "local-address": {"192.0.2.1": {"subnet-mask": "255.255.255.0"}, "2001:db8::1": {}},
        "local-host": "192.0.2.10",
        "local-port": "1194",
        "remote-address": "192.0.2.2",
        "remote-host": ["vpn.example.com", "2001:db8::2"],
        "remote-port": "1195",
        "keep-alive": {"failure-count": "5", "interval": "20"},
        "shared-secret-key": "T-psk",
        "encryption": encryption,
        "hash": "sha512",
        "tls": {
            "auth-key": "T-ta", "ca-certificate": ["T-ca", "T-ca2"], "certificate": "T-srv", "crypt-key": "T-tc",
            "dh-params": "T-dh", "peer-fingerprint": list(FINGERPRINTS), "role": "passive",
            "tls-version-min": "1.2",
        },
        "server": {
            "subnet": ["10.8.0.0/24", "2001:db8:8::/64"],
            "topology": "subnet",
            "domain-name": "example.com",
            "max-connections": "250",
            "name-server": "192.0.2.53",
            "reject-unconfigured-clients": {},
            "push-route": {"10.9.0.0/24": {"metric": "10"}, "2001:db8:9::/48": {}},
            "bridge": {
                "gateway": "192.0.2.1", "start": "192.0.2.100", "stop": "192.0.2.200",
                "subnet-mask": "255.255.255.0", "disable": {},
            },
            "client-ip-pool": {
                "start": "10.8.0.10", "stop": "10.8.0.20", "subnet-mask": "255.255.255.0", "disable": {},
            },
            "client-ipv6-pool": {"base": "2001:db8:8::1000/112", "disable": {}},
            "client": {
                "client1": {
                    "disable": {}, "ip": ["10.8.0.5", "2001:db8:8::5"], "push-route": "10.20.0.0/24",
                    "subnet": ["10.30.0.0/24", "2001:db8:30::/64"],
                },
                "client2": {},
            },
            "mfa": {"totp": {"challenge": "disable", "digits": "8", "drift": "5", "slop": "60", "step": "60"}},
        },
        "ip": {
            "adjust-mss": "clamp-mss-to-pmtu", "arp-cache-timeout": "300", "disable-arp-filter": {},
            "disable-forwarding": {}, "enable-arp-accept": {}, "enable-arp-announce": {}, "enable-arp-ignore": {},
            "enable-directed-broadcast": {}, "enable-proxy-arp": {}, "proxy-arp-pvlan": {},
            "source-validation": "strict",
        },
        "ipv6": {
            "accept-dad": "2", "address": address, "adjust-mss": "1400", "base-reachable-time": "60",
            "disable-forwarding": {}, "dup-addr-detect-transmits": "2", "source-validation": "loose",
        },
        "mirror": {"ingress": "dum92", "egress": "dum93"},
    }
    if v15:
        config["ip-version"] = "dual-stack"
        encryption.update({"data-ciphers": ["aes256gcm", "aes128gcm"], "data-ciphers-fallback": "aes256"})
        address["interface-identifier"] = "::1:2"
    else:
        encryption["ncp-ciphers"] = ["aes256gcm", "aes128gcm"]
    return config


def _full_row(version):
    v15 = "1.4" not in version
    ciphers = ["aes256gcm", "aes128gcm"]
    return {
        "name": "vtun1",
        "type": "openvpn",
        "description": "site: hq",
        "disabled": True,
        "device_type": "tap",
        "mode": "server",
        "protocol": "tcp-passive",
        "vrf": "T-red",
        "ip_version": "dual-stack" if v15 else None,
        "persistent_tunnel": True,
        "use_lzo_compression": True,
        "redirect": "dum93",
        "replace_default_route": {"local": "x"},
        "offload_dco": True,
        "openvpn_options": ["--persist-key", "--float"],
        "authentication": {"username": "user1", "password": "***"},
        "local_addresses": [
            {"address": "192.0.2.1", "subnet_mask": "255.255.255.0"},
            {"address": "2001:db8::1", "subnet_mask": None},
        ],
        "local_host": "192.0.2.10",
        "local_port": "1194",
        "remote_address": ["192.0.2.2"],
        "remote_host": ["vpn.example.com", "2001:db8::2"],
        "remote_port": "1195",
        "keep_alive": {"failure_count": "5", "interval": "20"},
        "shared_secret_key": "T-psk",
        "encryption": {
            "cipher": "aes256",
            "ncp_ciphers": [] if v15 else ciphers,
            "data_ciphers": ciphers if v15 else [],
            "data_ciphers_fallback": "aes256" if v15 else None,
        },
        "hash": "sha512",
        "tls": {
            "auth_key": "T-ta", "ca_certificates": ["T-ca", "T-ca2"], "certificate": "T-srv", "crypt_key": "T-tc",
            "dh_params": "T-dh", "peer_fingerprints": FINGERPRINTS, "role": "passive", "tls_version_min": "1.2",
        },
        "server": {
            "subnet": ["10.8.0.0/24", "2001:db8:8::/64"],
            "topology": "subnet",
            "domain_name": "example.com",
            "max_connections": "250",
            "name_server": ["192.0.2.53"],
            "reject_unconfigured_clients": True,
            "push_route": [
                {"route": "10.9.0.0/24", "metric": "10"},
                {"route": "2001:db8:9::/48", "metric": None},
            ],
            "bridge": {
                "gateway": "192.0.2.1", "start": "192.0.2.100", "stop": "192.0.2.200",
                "subnet_mask": "255.255.255.0", "disable": True,
            },
            "client_ip_pool": {
                "start": "10.8.0.10", "stop": "10.8.0.20", "subnet_mask": "255.255.255.0", "disable": True,
            },
            "client_ipv6_pool": {"base": "2001:db8:8::1000/112", "disable": True},
            "clients": [
                {
                    "name": "client1", "disable": True, "ip": ["10.8.0.5", "2001:db8:8::5"],
                    "push_route": ["10.20.0.0/24"], "subnet": ["10.30.0.0/24", "2001:db8:30::/64"],
                },
                {"name": "client2", "disable": False, "ip": [], "push_route": [], "subnet": []},
            ],
            "mfa_totp": {"challenge": "disable", "digits": "8", "drift": "5", "slop": "60", "step": "60"},
        },
        "ip": {
            "adjust_mss": "clamp-mss-to-pmtu", "arp_cache_timeout": "300", "disable_arp_filter": True,
            "disable_forwarding": True, "enable_arp_accept": True, "enable_arp_announce": True,
            "enable_arp_ignore": True, "enable_directed_broadcast": True, "enable_proxy_arp": True,
            "proxy_arp_pvlan": True, "source_validation": "strict",
        },
        "ipv6": {
            "accept_dad": "2", "address_autoconf": True, "address_eui64": ["2001:db8:1::/64", "2001:db8:2::/64"],
            "address_no_default_link_local": True, "address_interface_identifier": "::1:2" if v15 else None,
            "adjust_mss": "1400", "base_reachable_time": "60", "disable_forwarding": True,
            "dup_addr_detect_transmits": "2", "source_validation": "loose",
        },
        "mirror_configured": True,
        "mirror_ingress": "dum92",
        "mirror_egress": "dum93",
    }


EMPTY_IP = {
    "adjust_mss": None, "arp_cache_timeout": None, "disable_arp_filter": False, "disable_forwarding": False,
    "enable_arp_accept": False, "enable_arp_announce": False, "enable_arp_ignore": False,
    "enable_directed_broadcast": False, "enable_proxy_arp": False, "proxy_arp_pvlan": False,
    "source_validation": None,
}
EMPTY_IPV6 = {
    "accept_dad": None, "address_autoconf": False, "address_eui64": [], "address_no_default_link_local": False,
    "address_interface_identifier": None, "adjust_mss": None, "base_reachable_time": None,
    "disable_forwarding": False, "dup_addr_detect_transmits": None, "source_validation": None,
}
EMPTY_ROW = {
    "name": "vtun9", "type": "openvpn", "description": None, "disabled": False, "device_type": None, "mode": None,
    "protocol": None, "vrf": None, "ip_version": None, "persistent_tunnel": False, "use_lzo_compression": False,
    "redirect": None, "replace_default_route": None, "offload_dco": False, "openvpn_options": [],
    "authentication": None, "local_addresses": [], "local_host": None, "local_port": None, "remote_address": [],
    "remote_host": [], "remote_port": None, "keep_alive": None, "shared_secret_key": None, "encryption": None,
    "hash": None, "tls": None, "server": None, "ip": EMPTY_IP, "ipv6": EMPTY_IPV6, "mirror_configured": False,
    "mirror_ingress": None, "mirror_egress": None,
}

# Bare nodes left behind by last-leaf deletes, or set bare.
BARE = {
    "authentication": {}, "encryption": {}, "keep-alive": {}, "mirror": {}, "offload": {},
    "replace-default-route": {}, "tls": {}, "ip": {}, "ipv6": {"address": {}},
    "server": {"bridge": {}, "client-ip-pool": {}, "client-ipv6-pool": {}, "mfa": {"totp": {}}},
}
BARE_SERVER = {
    "subnet": [], "topology": None, "domain_name": None, "max_connections": None, "name_server": [],
    "reject_unconfigured_clients": False, "push_route": [],
    "bridge": {"gateway": None, "start": None, "stop": None, "subnet_mask": None, "disable": False},
    "client_ip_pool": {"start": None, "stop": None, "subnet_mask": None, "disable": False},
    "client_ipv6_pool": {"base": None, "disable": False},
    "clients": [],
    "mfa_totp": {"challenge": None, "digits": None, "drift": None, "slop": None, "step": None},
}
BARE_ROW = {
    **EMPTY_ROW,
    "name": "vtun2",
    "authentication": {"username": None, "password": None},
    "encryption": {"cipher": None, "ncp_ciphers": [], "data_ciphers": [], "data_ciphers_fallback": None},
    "keep_alive": {"failure_count": None, "interval": None},
    "mirror_configured": True,
    "replace_default_route": {"local": None},
    "tls": {
        "auth_key": None, "ca_certificates": [], "certificate": None, "crypt_key": None, "dh_params": None,
        "peer_fingerprints": [], "role": None, "tls_version_min": None,
    },
    "server": BARE_SERVER,
}

PKI = {
    "ca": {"T-ca": {"certificate": _certificate("lab ca")}, "A-ca": {}},
    "certificate": {
        "T-srv": {"certificate": _certificate("server.example.com"), "private": {"key": PRIVATE_KEY}},
        "T-cli": {"certificate": _certificate("client1"), "private": {"key": PRIVATE_KEY}},
        "A-acme": {"acme": {"domain-name": "example.com"}},
        "T-bad": {"certificate": "not-base64-der"},
    },
    "openvpn": {"shared-secret": {"T-tc": {"key": TLS_SECRET, "version": "1"}, "T-ta": {"key": "aa" * 256}}},
}


def _tree(version=ROLLING):
    return {
        "interfaces": {
            "openvpn": {
                "vtun1": _full(version),
                "vtun2": {key: dict(value) for key, value in BARE.items()},
                "vtun3": {"mode": "site-to-site", "authentication": {"username": "only-user"}},
                "vtun9": {},
            },
            # A neighbour type the walk must not read.
            "ethernet": {"eth1": {"description": "physical"}},
        },
        "pki": PKI,
    }


def _mapper(version):
    return cast(OpenvpnInterfaceMapper, CommandMapperRegistry.get_mapper("interface_openvpn", version))


@pytest.fixture
def commit():
    return {"status": 200, "error": None}


def _client(monkeypatch, commit, version, tree=None, session_error=None, generate=None):
    state = SimpleNamespace(
        executed=[], refreshes=[], generated=[], loop_threads=set(), device_threads=[], permissions=[],
    )

    class Service:
        def get_version(self):
            return version

        def get_full_config(self, refresh=False):
            state.device_threads.append(threading.current_thread())
            state.refreshes.append(refresh)
            return tree if tree is not None else {}

        def create_openvpn_batch(self):
            return OpenvpnInterfaceBuilderMixin(version=version)

        def execute_batch(self, batch):
            state.device_threads.append(threading.current_thread())
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            if commit.get("raise"):
                raise commit["raise"]
            state.executed.append([(item["op"], item["path"]) for item in batch.get_operations()])
            return SimpleNamespace(status=commit["status"], result=None, error=commit["error"])

        def generate(self, path):
            state.device_threads.append(threading.current_thread())
            state.generated.append(path)
            if generate is not None:
                return generate
            return SimpleNamespace(status=200, result=OVPN, error=None)

    async def read(_request, feature):
        state.permissions.append(("read", feature.name))

    async def write(_request, feature):
        state.permissions.append(("write", feature.name))

    def session(_request):
        if session_error:
            raise session_error
        return Service()

    monkeypatch.setattr(f"{MODULE}.require_read_permission", read)
    monkeypatch.setattr(f"{MODULE}.require_write_permission", write)
    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", session)
    from routers.interfaces.openvpn import router

    app = FastAPI()

    @app.middleware("http")
    async def record_loop(request, call_next):
        state.loop_threads.add(threading.current_thread())
        return await call_next(request)

    app.include_router(router)
    return TestClient(app), state


def _batch(client, *ops, interface="vtun1"):
    return client.post(f"{URL}/batch", json={
        "interface": interface,
        "operations": [{"op": op, "value": value} if value is not None else {"op": op} for op, value in ops],
    })


# ==================== GET /config ====================


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_get_config_returns_every_leaf_through_the_response_model(monkeypatch, commit, version):
    client, state = _client(monkeypatch, commit, version, _tree(version))
    response = client.get(f"{URL}/config?refresh=true")
    assert response.status_code == 200
    body = response.json()
    assert body == _mapper(version).parse_config(_tree(version))
    assert set(body) == {"interfaces", "total"}
    assert body["total"] == 4
    vtun1, vtun2, vtun3, vtun9 = body["interfaces"]
    assert vtun1 == _full_row(version)
    assert vtun2 == BARE_ROW
    assert vtun9 == EMPTY_ROW
    assert vtun3 == {
        **EMPTY_ROW, "name": "vtun3", "mode": "site-to-site",
        "authentication": {"username": "only-user", "password": None},
    }
    assert state.refreshes == [True]
    assert state.permissions == [("read", "OPENVPN")]
    assert state.device_threads and not set(state.device_threads) & state.loop_threads


def test_the_stored_password_never_leaves_the_backend(monkeypatch, commit):
    client, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/config")
    assert PASSWORD not in response.text
    assert PASSWORD not in repr(_mapper(ROLLING).parse_config(_tree()))
    vtun1, vtun2, vtun3, vtun9 = response.json()["interfaces"]
    assert vtun1["authentication"] == {"username": "user1", "password": "***"}
    # No stored password: no mask. No node: no section.
    assert vtun2["authentication"] == {"username": None, "password": None}
    assert vtun3["authentication"] == {"username": "only-user", "password": None}
    assert vtun9["authentication"] is None


def test_mask_is_the_one_shared_constant():
    assert openvpn_config_parse.MASKED_SECRET is ethernet_config_parse.MASKED_SECRET
    assert openvpn_config_parse.MASKED_SECRET == "***"
    assert "MASKED_SECRET =" not in PARSE.read_text()
    assert '"***"' not in PARSE.read_text()


def test_parse_imports_the_shared_walk_helpers():
    source = PARSE.read_text()
    for helper in ("config_list", "config_section", "config_value", "parse_ip", "parse_ipv6"):
        assert getattr(openvpn_config_parse, helper) is getattr(ethernet_config_parse, helper), helper
    assert "_as_list" not in source


def test_bare_containers_are_read_by_key_membership():
    """Beta's ``{...} if section else None`` reported a bare node as absent."""
    for version in ("1.4.3", ROLLING):
        _vtun1, vtun2, _vtun3, vtun9 = _mapper(version).parse_config(_tree(version))["interfaces"]
        assert vtun2 == BARE_ROW
        for key in ("authentication", "encryption", "keep_alive", "replace_default_route", "tls", "server"):
            assert vtun2[key] is not None and vtun9[key] is None, key
        assert vtun2["mirror_configured"] is True and vtun9["mirror_configured"] is False
    # A bare `server` without the inner containers reports each of them absent.
    (row,) = _mapper(ROLLING).parse_config({"interfaces": {"openvpn": {"vtun0": {"server": {}}}}})["interfaces"]
    assert row["server"] == {
        **BARE_SERVER, "bridge": None, "client_ip_pool": None, "client_ipv6_pool": None, "mfa_totp": None,
    }
    # A bare `server mfa` is not TOTP.
    (row,) = _mapper(ROLLING).parse_config({"interfaces": {"openvpn": {"vtun0": {"server": {"mfa": {}}}}}})["interfaces"]
    assert row["server"]["mfa_totp"] is None


def test_replace_default_route_local_is_a_value():
    rows = _mapper("1.4.3").parse_config({"interfaces": {"openvpn": {
        "vtun0": {"replace-default-route": {"local": "x"}},
        "vtun1": {"replace-default-route": {}},
        "vtun2": {},
    }}})["interfaces"]
    assert [row["replace_default_route"] for row in rows] == [{"local": "x"}, {"local": None}, None]


def test_flags_are_bools_and_multi_leaves_are_lists():
    """One value of a ``multi:`` leaf comes back from the device as a string."""
    single = {
        "openvpn-option": "--float", "remote-address": "192.0.2.2", "remote-host": "vpn.example.com",
        "encryption": {"data-ciphers": "aes256gcm"},
        "tls": {"ca-certificate": "T-ca", "peer-fingerprint": FINGERPRINTS[0]},
        "server": {
            "subnet": "10.8.0.0/24", "name-server": "192.0.2.53",
            "client": {"c1": {"ip": "10.8.0.5", "push-route": "10.20.0.0/24", "subnet": "10.30.0.0/24"}},
        },
        "ipv6": {"address": {"eui64": "2001:db8:1::/64"}},
    }
    (row,) = _mapper(ROLLING).parse_config({"interfaces": {"openvpn": {"vtun0": single}}})["interfaces"]
    assert row["openvpn_options"] == ["--float"]
    assert row["remote_address"] == ["192.0.2.2"] and row["remote_host"] == ["vpn.example.com"]
    assert row["encryption"]["data_ciphers"] == ["aes256gcm"]
    assert row["tls"]["ca_certificates"] == ["T-ca"] and row["tls"]["peer_fingerprints"] == [FINGERPRINTS[0]]
    assert row["server"]["subnet"] == ["10.8.0.0/24"] and row["server"]["name_server"] == ["192.0.2.53"]
    assert row["server"]["clients"] == [
        {"name": "c1", "disable": False, "ip": ["10.8.0.5"], "push_route": ["10.20.0.0/24"],
         "subnet": ["10.30.0.0/24"]},
    ]
    # Beta returned this multi leaf as a string; two values failed the response model.
    assert row["ipv6"]["address_eui64"] == ["2001:db8:1::/64"]
    full = _mapper(ROLLING).parse_config(_tree())["interfaces"][0]
    assert full["ipv6"]["address_eui64"] == ["2001:db8:1::/64", "2001:db8:2::/64"]
    OpenvpnInterfaceConfig(**full)


def test_row_keys_are_the_response_model_fields():
    for version in ("1.4.3", ROLLING):
        for row in _mapper(version).parse_config(_tree(version))["interfaces"]:
            assert set(row) == set(OpenvpnInterfaceConfig.model_fields) == set(EMPTY_ROW), row["name"]
    assert set(OpenvpnInterfacesConfigResponse.model_fields) == {"interfaces", "total"}


@pytest.mark.parametrize(
    "full_config",
    [{}, {"interfaces": {}}, {"interfaces": {"openvpn": {}}}, {"interfaces": {"openvpn": "x"}}],
)
def test_parse_config_without_interfaces(full_config):
    assert _mapper("1.4.3").parse_config(full_config) == {"interfaces": [], "total": 0}


def test_get_config_goes_through_the_registry_mapper(monkeypatch, commit):
    """A hand walk in the handler would not see this parse."""
    marker = {"interfaces": [{"name": "vtun7", "type": "openvpn"}], "total": 1}
    monkeypatch.setattr(OpenvpnInterfaceMapper, "parse_config", lambda self, full_config: marker)
    client, _ = _client(monkeypatch, commit, ROLLING, _tree())
    body = client.get(f"{URL}/config").json()
    assert body["total"] == 1 and [row["name"] for row in body["interfaces"]] == ["vtun7"]


def test_get_config_parse_failure_is_500(monkeypatch, commit):
    def boom(self, full_config):
        raise RuntimeError("boom")

    monkeypatch.setattr(OpenvpnInterfaceMapper, "parse_config", boom)
    client, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/config")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}


# ==================== GET /capabilities ====================


@pytest.mark.parametrize("version,v15", [("1.4.3", False), (ROLLING, True)])
def test_capabilities_route_is_the_builder(monkeypatch, commit, version, v15):
    client, state = _client(monkeypatch, commit, version)
    response = client.get(f"{URL}/capabilities")
    assert response.status_code == 200
    body = response.json()
    assert body == OpenvpnInterfaceBuilderMixin(version).get_capabilities()
    features = {key: value["supported"] for key, value in body["features"].items()}
    assert {key: value for key, value in features.items() if value is not True} == {
        key: False
        for key in (
            ["encryption_ncp_ciphers"] if v15 else [
                "ip_version", "encryption_data_ciphers", "encryption_data_ciphers_fallback",
                "ipv6_address_interface_identifier",
            ]
        )
    }
    assert features["encryption_ncp_ciphers"] is (not v15)
    assert features["ip_version"] is v15
    assert "version_info" not in body
    assert "syntax" not in body["features"]["encryption_data_ciphers"]
    assert state.permissions == [("read", "OPENVPN")]


# ==================== POST /batch ====================


def test_batch_splits_values_onto_builder_paths(monkeypatch, commit):
    client, state = _client(monkeypatch, commit, ROLLING)
    response = _batch(
        client,
        ("set_interface_description", "site: hq"),
        ("set_mode", "server"),
        ("set_replace_default_route", None),
        ("set_replace_default_route_local", "x"),
        ("delete_replace_default_route_local", None),
        ("set_ip_adjust_mss", "clamp-mss-to-pmtu"),
        ("set_ipv6_adjust_mss", "1400"),
        ("set_local_address", "2001:db8::1"),
        ("set_local_address_subnet_mask", "255.255.255.0:192.0.2.1"),
        ("delete_local_address_subnet_mask", "192.0.2.1"),
        ("delete_local_address", "2001:db8::1"),
        ("set_remote_address", "2001:db8::2"),
        ("delete_remote_address", "2001:db8::2"),
        ("delete_remote_addresses", None),
        ("set_remote_host", "2001:db8::3"),
        ("delete_remote_hosts", None),
        ("set_openvpn_option", "--push route 10.0.0.0 255.0.0.0"),
        ("set_authentication_password", "a:b:c d"),
        ("set_tls_peer_fingerprint", FINGERPRINTS[0]),
        ("delete_tls_peer_fingerprint", FINGERPRINTS[1]),
        ("delete_tls_ca_certificates", None),
        ("set_server_push_route", "2001:db8:9::/48"),
        ("set_server_push_route_metric", "10:2001:db8:9::/48"),
        ("delete_server_push_route_metric", "2001:db8:9::/48"),
        ("delete_server_push_route", "2001:db8:9::/48"),
        ("set_server_client", "client1"),
        ("set_server_client_disable", "client1"),
        ("set_server_client_ip", "client1:2001:db8:8::5"),
        ("delete_server_client_ip", "client1:2001:db8:8::5"),
        ("delete_server_client_ips", "client1"),
        ("set_server_client_push_route", "client1:2001:db8:20::/64"),
        ("delete_server_client_push_routes", "client1"),
        ("set_server_client_subnet", "client1:2001:db8:30::/64"),
        ("delete_server_client_subnet", "client1:10.30.0.0/24"),
        ("delete_server_client", "client1"),
        ("set_server_mfa_totp", None),
        ("delete_server_mfa_totp", None),
        ("set_ipv6_address_eui64", "2001:db8:1::/64"),
        ("delete_ipv6_address_eui64", "2001:db8:1::/64"),
        ("delete_ipv6_address_eui64s", None),
        ("set_encryption_data_cipher", "aes256gcm"),
        ("delete_encryption_data_cipher", "aes128gcm"),
        ("delete_encryption_data_ciphers", None),
        ("set_encryption_data_ciphers_fallback", "aes256"),
        ("set_ipv6_address_interface_identifier", "::1:2"),
        ("set_ip_version", "dual-stack"),
        ("delete_ip_version", None),
        ("delete_encryption", None),
        ("delete_offload", None),
        ("delete_mirror", None),
        ("delete_ipv6_address", None),
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"success": True, "data": None, "error": None}
    server = BASE + ["server"]
    client1 = server + ["client", "client1"]
    assert state.executed == [[
        ("set", BASE + ["description", "site: hq"]),
        ("set", BASE + ["mode", "server"]),
        ("set", BASE + ["replace-default-route"]),
        ("set", BASE + ["replace-default-route", "local", "x"]),
        ("delete", BASE + ["replace-default-route", "local"]),
        ("set", BASE + ["ip", "adjust-mss", "clamp-mss-to-pmtu"]),
        ("set", BASE + ["ipv6", "adjust-mss", "1400"]),
        ("set", BASE + ["local-address", "2001:db8::1"]),
        ("set", BASE + ["local-address", "192.0.2.1", "subnet-mask", "255.255.255.0"]),
        ("delete", BASE + ["local-address", "192.0.2.1", "subnet-mask"]),
        ("delete", BASE + ["local-address", "2001:db8::1"]),
        ("set", BASE + ["remote-address", "2001:db8::2"]),
        ("delete", BASE + ["remote-address", "2001:db8::2"]),
        ("delete", BASE + ["remote-address"]),
        ("set", BASE + ["remote-host", "2001:db8::3"]),
        ("delete", BASE + ["remote-host"]),
        ("set", BASE + ["openvpn-option", "--push route 10.0.0.0 255.0.0.0"]),
        ("set", BASE + ["authentication", "password", "a:b:c d"]),
        ("set", BASE + ["tls", "peer-fingerprint", FINGERPRINTS[0]]),
        ("delete", BASE + ["tls", "peer-fingerprint", FINGERPRINTS[1]]),
        ("delete", BASE + ["tls", "ca-certificate"]),
        ("set", server + ["push-route", "2001:db8:9::/48"]),
        ("set", server + ["push-route", "2001:db8:9::/48", "metric", "10"]),
        ("delete", server + ["push-route", "2001:db8:9::/48", "metric"]),
        ("delete", server + ["push-route", "2001:db8:9::/48"]),
        ("set", client1),
        ("set", client1 + ["disable"]),
        ("set", client1 + ["ip", "2001:db8:8::5"]),
        ("delete", client1 + ["ip", "2001:db8:8::5"]),
        ("delete", client1 + ["ip"]),
        ("set", client1 + ["push-route", "2001:db8:20::/64"]),
        ("delete", client1 + ["push-route"]),
        ("set", client1 + ["subnet", "2001:db8:30::/64"]),
        ("delete", client1 + ["subnet", "10.30.0.0/24"]),
        ("delete", client1),
        ("set", server + ["mfa", "totp"]),
        ("delete", server + ["mfa", "totp"]),
        ("set", BASE + ["ipv6", "address", "eui64", "2001:db8:1::/64"]),
        ("delete", BASE + ["ipv6", "address", "eui64", "2001:db8:1::/64"]),
        ("delete", BASE + ["ipv6", "address", "eui64"]),
        ("set", BASE + ["encryption", "data-ciphers", "aes256gcm"]),
        ("delete", BASE + ["encryption", "data-ciphers", "aes128gcm"]),
        ("delete", BASE + ["encryption", "data-ciphers"]),
        ("set", BASE + ["encryption", "data-ciphers-fallback", "aes256"]),
        ("set", BASE + ["ipv6", "address", "interface-identifier", "::1:2"]),
        ("set", BASE + ["ip-version", "dual-stack"]),
        ("delete", BASE + ["ip-version"]),
        ("delete", BASE + ["encryption"]),
        ("delete", BASE + ["offload"]),
        ("delete", BASE + ["mirror"]),
        ("delete", BASE + ["ipv6", "address"]),
    ]]
    assert state.permissions == [("write", "OPENVPN")]
    assert len(state.loop_threads) == 1
    assert state.device_threads and not set(state.device_threads) & state.loop_threads


def test_ncp_cipher_ops_commit_on_14(monkeypatch, commit):
    client, state = _client(monkeypatch, commit, "1.4.3")
    response = _batch(
        client,
        ("set_encryption_ncp_cipher", "aes256gcm"),
        ("delete_encryption_ncp_cipher", "des"),
        ("delete_encryption_ncp_ciphers", None),
    )
    assert response.status_code == 200
    assert state.executed == [[
        ("set", BASE + ["encryption", "ncp-ciphers", "aes256gcm"]),
        ("delete", BASE + ["encryption", "ncp-ciphers", "des"]),
        ("delete", BASE + ["encryption", "ncp-ciphers"]),
    ]]


@pytest.mark.parametrize(
    "op,value,detail",
    [
        ("set_mode", None, "Operation 'set_mode' requires a value"),
        ("set_mode", "", "Operation 'set_mode' requires a value"),
        ("set_replace_default_route_local", None, "Operation 'set_replace_default_route_local' requires a value"),
        ("delete_remote_address", None, "Operation 'delete_remote_address' requires a value"),
        ("delete_local_address", "", "Operation 'delete_local_address' requires a value"),
        ("delete_ipv6_address_eui64", None, "Operation 'delete_ipv6_address_eui64' requires a value"),
        ("set_server_push_route_metric", "10",
         "Operation 'set_server_push_route_metric' requires value in 'param1:param2' format"),
        ("set_server_push_route_metric", "10:",
         "Operation 'set_server_push_route_metric' requires value in 'param1:param2' format"),
        ("set_server_client_ip", ":10.8.0.5",
         "Operation 'set_server_client_ip' requires value in 'param1:param2' format"),
        ("delete_server_client_ip", "client1",
         "Operation 'delete_server_client_ip' requires value in 'param1:param2' format"),
        ("set_local_address_subnet_mask", "255.255.255.0",
         "Operation 'set_local_address_subnet_mask' requires value in 'param1:param2' format"),
        ("set_nope", "1", "Unknown operation: set_nope"),
        # Leaves the openvpn tree does not have on either lab.
        ("set_interface_address", "192.0.2.1/24", "Unknown operation: set_interface_address"),
        ("set_mtu", "1400", "Unknown operation: set_mtu"),
        # A second op for the one `adjust-mss` leaf.
        ("set_ip_adjust_mss_clamp_to_pmtu", None, "Unknown operation: set_ip_adjust_mss_clamp_to_pmtu"),
        ("set_ipv6_adjust_mss_clamp_to_pmtu", None, "Unknown operation: set_ipv6_adjust_mss_clamp_to_pmtu"),
        ("_mapper", None, "Invalid operation: _mapper"),
        ("_versioned_path", "x", "Invalid operation: _versioned_path"),
        ("get_capabilities", None, "Invalid operation: get_capabilities"),
    ],
)
def test_batch_rejects_bad_ops_without_commit(monkeypatch, commit, op, value, detail):
    client, state = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == detail
    assert state.executed == []


@pytest.mark.parametrize(
    "op,value,node",
    [
        ("set_encryption_data_cipher", "aes256gcm", "encryption data-ciphers"),
        ("delete_encryption_data_cipher", "aes256gcm", "encryption data-ciphers"),
        ("delete_encryption_data_ciphers", None, "encryption data-ciphers"),
        ("set_encryption_data_ciphers_fallback", "aes256", "encryption data-ciphers-fallback"),
        ("delete_encryption_data_ciphers_fallback", None, "encryption data-ciphers-fallback"),
        ("set_ipv6_address_interface_identifier", "::1:2", "ipv6 address interface-identifier"),
        ("delete_ipv6_address_interface_identifier", None, "ipv6 address interface-identifier"),
        ("set_ip_version", "ipv6", "ip-version"),
        ("delete_ip_version", None, "ip-version"),
    ],
)
def test_v15_only_ops_are_400_on_14_without_commit(monkeypatch, commit, op, value, node):
    client, state = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == f"{UNSUPPORTED}openvpn {node} is not supported on this device"
    assert state.executed == []


@pytest.mark.parametrize("op,value", [
    ("set_encryption_ncp_cipher", "aes256gcm"),
    ("delete_encryption_ncp_cipher", "aes256gcm"),
    ("delete_encryption_ncp_ciphers", None),
])
def test_v14_only_ops_are_400_on_rolling_without_commit(monkeypatch, commit, op, value):
    client, state = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == (
        f"{UNSUPPORTED}openvpn encryption ncp-ciphers is not supported on this device"
    )
    assert state.executed == []


def test_failed_commit_is_success_false(monkeypatch, commit):
    commit.update(status=400, error="Must specify \"remote-host\" in client mode")
    client, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_mode", "client"))
    assert response.status_code == 200
    assert response.json() == {
        "success": False, "data": None, "error": "Must specify \"remote-host\" in client mode",
    }


def test_empty_batch_stays_500(monkeypatch, commit):
    client, state = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client)
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}
    assert state.executed == []


def test_commit_exception_is_500(monkeypatch, commit):
    commit.update({"raise": RuntimeError("device unreachable")})
    client, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"))
    assert response.status_code == 500
    assert response.json()["detail"] == "Internal server error"


EXPORT_BODY = {"interface": "vtun1", "certificate": "T-cli"}


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", f"{URL}/capabilities", None),
        ("get", f"{URL}/config", None),
        ("post", f"{URL}/batch", {"interface": "vtun1", "operations": [{"op": "delete_interface"}]}),
        ("get", f"{URL}/export-options", None),
        ("post", f"{URL}/client-export", EXPORT_BODY),
    ],
)
def test_no_session_400_passes_through(monkeypatch, commit, method, path, body):
    error = HTTPException(status_code=400, detail="No active VyOS session")
    client, state = _client(monkeypatch, commit, "1.4.3", session_error=error)
    response = client.request(method.upper(), path, json=body)
    assert response.status_code == 400
    assert response.json()["detail"] == "No active VyOS session"
    assert state.executed == [] and state.generated == []


def test_router_builds_no_paths_and_walks_no_config():
    source = ROUTER.read_text()
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef):
            for inner in ast.walk(node):
                assert not isinstance(inner, (ast.Import, ast.ImportFrom)), node.name
        if isinstance(node, ast.Try):
            caught = [ast.unparse(handler.type) if handler.type else "" for handler in node.handlers]
            assert caught[0] == "HTTPException" or caught == ["Exception"] and _is_cn_decode(node), caught
    assert "full_config.get(" not in source and '.get("pki"' not in source and '.get("tls"' not in source
    assert "openvpn_versions" not in source
    assert "parse_interfaces_of_type" not in source
    assert '"client-config"' not in source
    assert 'CommandMapperRegistry.get_mapper("interface_openvpn"' in source
    assert "OpenvpnInterfacesConfigResponse(**mapper.parse_config(full_config))" in source
    assert "name_pattern=OPENVPN_NAME_PATTERN" in source
    assert "service.create_openvpn_batch()" in source
    assert "OpenvpnInterfaceBuilderMixin(version=service.get_version())" in source
    assert source.count("FeatureGroup.OPENVPN") == 5
    assert "await run_in_threadpool(service.get_full_config, refresh)" in source
    assert source.count("await run_in_threadpool(service.get_full_config)") == 2
    assert "await run_in_threadpool(service.generate, path)" in source


def _is_cn_decode(node):
    """The one try without an HTTPException arm: X.509 decoding in a plain helper."""
    return "load_der_x509_certificate" in ast.unparse(node)


def test_name_pattern_is_the_lab_tag_regex_defined_once():
    assert OPENVPN_NAME_PATTERN == r"vtun[0-9]+"
    assert OPENVPN_NAME_PATTERN is mapper_module.OPENVPN_NAME_PATTERN
    assert re.fullmatch(OPENVPN_NAME_PATTERN, "vtun0")
    assert "vtun[" not in ROUTER.read_text()
    assert MAPPER.read_text().count('r"vtun[0-9]+"') == 1


@pytest.mark.parametrize(
    "name",
    ["", " ", "vtun1a", "eth0", "vtun1\n", "vtun", "vtunX", "vtun1.100", "VTUN1", "vtun1;x", " vtun1"],
)
def test_batch_rejects_a_name_the_lab_regex_refuses(monkeypatch, commit, name):
    client, state = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid interface name"
    assert state.executed == []


@pytest.mark.parametrize("name", ["vtun0", "vtun1", "vtun98", "vtun00"])
def test_batch_accepts_every_lab_name_form(monkeypatch, commit, name):
    client, state = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 200
    assert state.executed == [[("delete", ["interfaces", "openvpn", name])]]


# ==================== GET /export-options ====================


def test_export_options_returns_names_and_common_names_only(monkeypatch, commit):
    client, state = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/export-options")
    assert response.status_code == 200
    assert response.json() == {
        "cas": ["A-ca", "T-ca"],
        "certificates": [
            {"name": "A-acme", "cn": None},
            {"name": "T-bad", "cn": None},
            {"name": "T-cli", "cn": "client1"},
            {"name": "T-srv", "cn": "server.example.com"},
        ],
    }
    for secret in (PRIVATE_KEY, TLS_SECRET, PKI["certificate"]["T-cli"]["certificate"]):
        assert secret not in response.text
    assert state.permissions == [("read", "OPENVPN")]
    assert state.device_threads and not set(state.device_threads) & state.loop_threads


def test_export_options_parse_never_carries_a_private_key():
    options = _mapper(ROLLING).parse_export_options(_tree())
    assert options["cas"] == ["A-ca", "T-ca"]
    assert [item["name"] for item in options["certificates"]] == ["A-acme", "T-bad", "T-cli", "T-srv"]
    assert all(set(item) == {"name", "certificate"} for item in options["certificates"])
    assert options["certificates"][0]["certificate"] is None
    assert PRIVATE_KEY not in repr(options)
    assert _mapper("1.4.3").parse_export_options({}) == {"cas": [], "certificates": []}


def test_export_options_failure_is_500(monkeypatch, commit):
    def boom(self, full_config):
        raise RuntimeError("boom")

    monkeypatch.setattr(OpenvpnInterfaceMapper, "parse_export_options", boom)
    client, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/export-options")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}


# ==================== POST /client-export ====================

OVPN = "client\ndev tun\nremote x.x.x.x 1194\nproto udp\n<ca>\nCA\n</ca>\n"
GENERATE = ["openvpn", "client-config", "interface", "vtun1", "ca", "T-ca", "certificate", "T-cli"]
CRYPT_BLOCK = (
    "<tls-crypt>\n-----BEGIN OpenVPN Static key V1-----\n"
    f"{TLS_SECRET}\n-----END OpenVPN Static key V1-----\n</tls-crypt>\n"
)


def _export(client, **overrides):
    return client.post(f"{URL}/client-export", json={**EXPORT_BODY, **overrides})


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_client_export_generates_with_the_exact_op_mode_path(monkeypatch, commit, version):
    client, state = _client(monkeypatch, commit, version, _tree(version))
    response = _export(client)
    assert response.status_code == 200, response.text
    # The CA defaults to the interface's first `tls ca-certificate`.
    assert state.generated == [GENERATE]
    assert response.json() == {
        "success": True,
        "filename": "vtun1-T-cli.ovpn",
        # `tls crypt-key` wins over `tls auth-key`; no remote host sent, so the placeholder stays.
        "config": OVPN + "\n" + CRYPT_BLOCK,
        "error": None,
    }
    assert state.permissions == [("write", "OPENVPN")]
    assert state.refreshes == [False]
    assert len(state.device_threads) == 2 and not set(state.device_threads) & state.loop_threads


def test_client_export_passes_ca_key_and_remote_host(monkeypatch, commit):
    client, state = _client(monkeypatch, commit, ROLLING, _tree())
    response = _export(client, ca="A-ca", key="T-srv", remote_host="vpn.example.com")
    assert response.status_code == 200, response.text
    assert state.generated == [[
        "openvpn", "client-config", "interface", "vtun1", "ca", "A-ca", "certificate", "T-cli", "key", "T-srv",
    ]]
    assert "remote vpn.example.com 1194\n" in response.json()["config"]
    assert "x.x.x.x" not in response.json()["config"]


@pytest.mark.parametrize("host", ["192.0.2.1", "2001:db8::1", "::1", "vpn-1.example.com", "a"])
def test_client_export_accepts_a_host_token(monkeypatch, commit, host):
    assert re.fullmatch(REMOTE_HOST_PATTERN, host)
    client, state = _client(monkeypatch, commit, ROLLING, _tree())
    response = _export(client, remote_host=host)
    assert response.status_code == 200
    assert f"remote {host} 1194\n" in response.json()["config"]


def test_client_export_appends_the_tls_auth_block(monkeypatch, commit):
    tree = _tree()
    del tree["interfaces"]["openvpn"]["vtun1"]["tls"]["crypt-key"]
    client, _ = _client(monkeypatch, commit, ROLLING, tree)
    config = _export(client).json()["config"]
    assert config == OVPN + "\n" + (
        "<tls-auth>\n-----BEGIN OpenVPN Static key V1-----\n"
        f"{'aa' * 256}\n-----END OpenVPN Static key V1-----\n</tls-auth>\nkey-direction 1\n"
    )


def test_client_export_without_a_tls_key_appends_nothing(monkeypatch, commit):
    tree = _tree()
    tls = tree["interfaces"]["openvpn"]["vtun1"]["tls"]
    del tls["crypt-key"]
    tls["auth-key"] = "T-missing"
    client, _ = _client(monkeypatch, commit, ROLLING, tree)
    assert _export(client).json()["config"] == OVPN


@pytest.mark.parametrize(
    "overrides,detail",
    [
        ({"interface": "vtun1a"}, "Invalid interface name"),
        ({"interface": "eth0"}, "Invalid interface name"),
        ({"interface": "vtun1\n"}, "Invalid interface name"),
        ({"interface": "vtun1 ca x"}, "Invalid interface name"),
        ({"ca": "nope"}, "Unknown CA certificate"),
        # A certificate name is not a CA name.
        ({"ca": "T-srv"}, "Unknown CA certificate"),
        ({"certificate": "nope"}, "Unknown certificate"),
        ({"certificate": "T-ca"}, "Unknown certificate"),
        ({"certificate": "T-cli key x"}, "Unknown certificate"),
        ({"key": "nope"}, "Unknown certificate key"),
        ({"key": "T-ca"}, "Unknown certificate key"),
        ({"remote_host": "vpn.example.com\nscript-security 2"}, "Invalid remote host"),
        ({"remote_host": "vpn.example.com 1194\nup /bin/sh"}, "Invalid remote host"),
        ({"remote_host": "vpn example.com"}, "Invalid remote host"),
        ({"remote_host": "vpn.example.com\t"}, "Invalid remote host"),
        ({"remote_host": "vpn.example.com\n"}, "Invalid remote host"),
        ({"remote_host": " "}, "Invalid remote host"),
        ({"remote_host": "--up"}, "Invalid remote host"),
        ({"remote_host": "a" * 254}, "Invalid remote host"),
    ],
)
def test_client_export_validates_before_the_device_generates(monkeypatch, commit, overrides, detail):
    client, state = _client(monkeypatch, commit, ROLLING, _tree())
    response = _export(client, **overrides)
    assert response.status_code == 400
    assert response.json() == {"detail": detail}
    assert state.generated == []


def test_client_export_rejects_a_defaulted_ca_that_is_not_in_pki(monkeypatch, commit):
    tree = _tree()
    tree["interfaces"]["openvpn"]["vtun1"]["tls"]["ca-certificate"] = "T-gone"
    client, state = _client(monkeypatch, commit, ROLLING, tree)
    response = _export(client)
    assert response.status_code == 400
    assert response.json() == {"detail": "Unknown CA certificate"}
    assert state.generated == []


def test_client_export_without_any_ca_is_400(monkeypatch, commit):
    tree = _tree()
    del tree["interfaces"]["openvpn"]["vtun1"]["tls"]["ca-certificate"]
    client, state = _client(monkeypatch, commit, ROLLING, tree)
    response = _export(client)
    assert response.status_code == 400
    assert response.json() == {"detail": "No CA certificate specified and none configured on the interface"}
    assert state.generated == []


def test_client_export_unknown_interface_is_404(monkeypatch, commit):
    client, state = _client(monkeypatch, commit, ROLLING, _tree())
    response = _export(client, interface="vtun77")
    assert response.status_code == 404
    assert response.json() == {"detail": "OpenVPN interface 'vtun77' not found"}
    assert state.generated == []


@pytest.mark.parametrize("interface", ["vtun3", "vtun9"])
def test_client_export_non_server_interface_is_400(monkeypatch, commit, interface):
    client, state = _client(monkeypatch, commit, ROLLING, _tree())
    response = _export(client, interface=interface)
    assert response.status_code == 400
    assert response.json() == {"detail": "Client export is only available for server-mode interfaces"}
    assert state.generated == []


@pytest.mark.parametrize(
    "generate,error",
    [
        (SimpleNamespace(status=400, result=None, error="Certificate not found"), "Certificate not found"),
        (SimpleNamespace(status=500, result=None, error=None), "Failed to generate client config"),
        (SimpleNamespace(status=200, result={"x": 1}, error=None), "Failed to generate client config"),
        (SimpleNamespace(status=200, result="OpenVPN not configured\n", error=None), "OpenVPN not configured"),
        (SimpleNamespace(status=200, result=" \n", error=None), "Empty client config"),
    ],
)
def test_client_export_failed_generate_is_success_false(monkeypatch, commit, generate, error):
    client, state = _client(monkeypatch, commit, ROLLING, _tree(), generate=generate)
    response = _export(client)
    assert response.status_code == 200
    assert response.json() == {"success": False, "filename": None, "config": None, "error": error}
    assert state.generated == [GENERATE]
    assert TLS_SECRET not in response.text


def test_client_export_source_is_the_minimal_shape():
    source = _mapper(ROLLING).parse_client_export_source(_tree(), "vtun1")
    assert source == {
        "mode": "server",
        "ca_certificates": ["T-ca", "T-ca2"],
        "tls_key": {"kind": "crypt", "secret": TLS_SECRET},
        "pki_cas": ["T-ca", "A-ca"],
        "pki_certificates": ["T-srv", "T-cli", "A-acme", "T-bad"],
    }
    assert PRIVATE_KEY not in repr(source)
    assert _mapper(ROLLING).parse_client_export_source(_tree(), "vtun77") is None
    assert _mapper(ROLLING).parse_client_export_source({}, "vtun1") is None
    assert _mapper("1.4.3").parse_client_export_source(_tree(), "vtun9") == {
        "mode": None, "ca_certificates": [], "tls_key": None,
        "pki_cas": ["T-ca", "A-ca"], "pki_certificates": ["T-srv", "T-cli", "A-acme", "T-bad"],
    }


def test_client_export_failure_is_500_with_a_fixed_detail(monkeypatch, commit):
    def boom(self, *args):
        raise RuntimeError(TLS_SECRET)

    monkeypatch.setattr(OpenvpnInterfaceMapper, "client_config_generate_path", boom)
    client, state = _client(monkeypatch, commit, ROLLING, _tree())
    response = _export(client)
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}
    assert TLS_SECRET not in response.text
    assert state.generated == []
