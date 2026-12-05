"""SNMP GET /config parse lives on the shared mapper class; secrets come back masked."""

import inspect
from pathlib import Path

import pytest

from routers.snmp.snmp import SNMPConfig
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.snmp import SNMPMapper

VERSIONS = ("1.4", "1.5", "2026.09.23-0027-rolling")


def _mapper(version: str = "1.5") -> SNMPMapper:
    mapper = CommandMapperRegistry.get_mapper("snmp", version)
    assert isinstance(mapper, SNMPMapper)
    return mapper


def test_registry_returns_the_shared_class():
    for version in VERSIONS:
        mapper = CommandMapperRegistry.get_mapper("snmp", version)
        assert type(mapper) is SNMPMapper
        assert mapper.version == version
    assert "parse_config" in vars(SNMPMapper)
    assert "__init__" not in vars(SNMPMapper)
    versions_dir = Path(inspect.getfile(SNMPMapper)).parent / "snmp_versions"
    for name in ("__init__.py", "v1_4.py", "v1_5.py"):
        assert not (versions_dir / name).exists(), name


def _tree():
    return {
        "service": {
            "snmp": {
                "contact": "noc@example.com",
                "description": "core",
                "location": "rack-1",
                "protocol": "tcp",
                "trap-source": "192.0.2.1",
                "vrf": "MGMT",
                "oid-enable": ["ip-route-table", "ip-forward"],
                "listen-address": {
                    "10.0.0.2": {},
                    "10.0.0.1": {"port": "161"},
                },
                "community": {
                    "public": {
                        "authorization": "ro",
                        "client": ["10.1.0.2", "10.1.0.1"],
                        "network": ["10.2.0.0/24"],
                    },
                    "private": {},
                },
                "smux-peer": ["1.3.6.1.4.1.99", "1.3.6.1.4.1.1"],
                "mib": {
                    "interface": ["eth", "br"],
                    "interface-max": "100",
                },
                "script-extensions": {
                    "extension-name": {
                        "disk": {"script": "disk.sh"},
                        "empty": {},
                    }
                },
                "trap-target": {
                    "192.0.2.5": {"community": "T-secret-community", "port": "162"},
                    "192.0.2.6": {},
                },
                "v3": {
                    "engineid": "0123456789ab",
                    "group": {
                        "admins": {"mode": "rw", "seclevel": "priv", "view": "all"},
                        "blank": {},
                    },
                    "user": {
                        "alice": {
                            "group": "admins",
                            "mode": "rw",
                            "auth": {"type": "sha", "encrypted-password": "T-auth-hash"},
                            "privacy": {"type": "aes", "plaintext-password": "T-priv-plain"},
                        },
                        "bob": {},
                    },
                    "view": {
                        "all": {
                            "oid": {
                                "1.3.6": {"mask": "ff", "exclude": ["1.3.6.1.2", "1.3.6.1.1"]},
                                "1.3.6.1.2.1": {},
                            }
                        }
                    },
                    "trap-target": {
                        "192.0.2.9": {
                            "user": "alice",
                            "type": "inform",
                            "protocol": "udp",
                            "port": "162",
                            "auth": {"type": "md5", "plaintext-password": "T-tt-auth"},
                            "privacy": {"encrypted-password": "T-tt-priv"},
                        }
                    },
                },
            }
        }
    }


def _empty_v3(configured=False):
    return {
        "configured": configured,
        "engineid": None,
        "groups": [],
        "users": [],
        "views": [],
        "trap_targets": [],
    }


def _empty(configured=False):
    return {
        "configured": configured,
        "contact": None,
        "description": None,
        "location": None,
        "protocol": None,
        "trap_source": None,
        "vrf": None,
        "smux_peers": [],
        "oid_enable": [],
        "listen_addresses": [],
        "communities": [],
        "mib_interfaces": [],
        "mib_interface_max": None,
        "script_extensions": [],
        "trap_targets": [],
        "v3": _empty_v3(),
    }


def test_full_tree():
    parsed = _mapper().parse_config(_tree())
    assert type(parsed) is dict
    assert parsed["configured"] is True
    assert parsed["contact"] == "noc@example.com"
    assert parsed["description"] == "core"
    assert parsed["location"] == "rack-1"
    assert parsed["protocol"] == "tcp"
    assert parsed["trap_source"] == "192.0.2.1"
    assert parsed["vrf"] == "MGMT"
    assert parsed["oid_enable"] == ["ip-forward", "ip-route-table"]
    assert parsed["smux_peers"] == ["1.3.6.1.4.1.1", "1.3.6.1.4.1.99"]
    assert parsed["listen_addresses"] == [
        {"address": "10.0.0.1", "port": "161"},
        {"address": "10.0.0.2", "port": None},
    ]
    assert parsed["communities"] == [
        {"name": "private", "authorization": None, "clients": [], "networks": []},
        {
            "name": "public",
            "authorization": "ro",
            "clients": ["10.1.0.1", "10.1.0.2"],
            "networks": ["10.2.0.0/24"],
        },
    ]
    assert parsed["mib_interfaces"] == ["br", "eth"]
    assert parsed["mib_interface_max"] == "100"
    assert parsed["script_extensions"] == [
        {"name": "disk", "script": "disk.sh"},
        {"name": "empty", "script": None},
    ]
    assert parsed["trap_targets"] == [
        {"address": "192.0.2.5", "community": "***", "port": "162"},
        {"address": "192.0.2.6", "community": None, "port": None},
    ]
    v3 = parsed["v3"]
    assert v3["configured"] is True
    assert v3["engineid"] == "0123456789ab"
    assert v3["groups"] == [
        {"name": "admins", "mode": "rw", "seclevel": "priv", "view": "all"},
        {"name": "blank", "mode": None, "seclevel": None, "view": None},
    ]
    assert v3["users"] == [
        {
            "name": "alice",
            "group": "admins",
            "mode": "rw",
            "auth": {"type": "sha", "plaintext_password": None, "encrypted_password": "***"},
            "privacy": {"type": "aes", "plaintext_password": "***", "encrypted_password": None},
        },
        {"name": "bob", "group": None, "mode": None, "auth": None, "privacy": None},
    ]
    assert v3["views"] == [
        {
            "name": "all",
            "oids": [
                {"oid": "1.3.6", "mask": "ff", "exclude": ["1.3.6.1.1", "1.3.6.1.2"]},
                {"oid": "1.3.6.1.2.1", "mask": None, "exclude": []},
            ],
        }
    ]
    assert v3["trap_targets"] == [
        {
            "address": "192.0.2.9",
            "user": "alice",
            "type": "inform",
            "protocol": "udp",
            "port": "162",
            "auth": {"type": "md5", "plaintext_password": "***", "encrypted_password": None},
            "privacy": {"type": None, "plaintext_password": None, "encrypted_password": "***"},
        }
    ]
    for version in VERSIONS:
        assert _mapper(version).parse_config(_tree()) == parsed


def test_no_secret_reaches_the_parse():
    text = repr(_mapper().parse_config(_tree()))
    for secret in ("T-secret-community", "T-auth-hash", "T-priv-plain", "T-tt-auth", "T-tt-priv"):
        assert secret not in text


def test_parse_survives_the_response_model():
    parsed = _mapper().parse_config(_tree())
    assert SNMPConfig(**parsed).model_dump() == parsed
    assert SNMPConfig(**_mapper().parse_config({})).model_dump() == _empty()


def test_absent_service_is_empty_and_unconfigured():
    assert _mapper("1.4").parse_config({}) == _empty()
    assert _mapper("1.5").parse_config({"service": {}}) == _empty()


def test_bare_nodes_parse_by_key_membership():
    """A bare `service snmp` and a bare `v3` commit on both labs and parse as {}."""
    assert _mapper().parse_config({"service": {"snmp": {}}}) == _empty(configured=True)
    bare_v3 = _mapper().parse_config({"service": {"snmp": {"v3": {}}}})
    assert bare_v3["configured"] is True
    assert bare_v3["v3"] == _empty_v3(configured=True)
    bare_mib = _mapper().parse_config({"service": {"snmp": {"mib": {}, "script-extensions": {}}}})
    assert bare_mib["mib_interfaces"] == []
    assert bare_mib["mib_interface_max"] is None
    assert bare_mib["script_extensions"] == []


@pytest.mark.parametrize("version", VERSIONS)
def test_allowed_values_match_the_lab(version):
    mapper = _mapper(version)
    assert mapper.protocol_values() == ["udp", "tcp"]
    assert mapper.oid_enable_values() == [
        "ip-forward",
        "ip-route-table",
        "ip-net-to-media-table",
        "ip-net-to-physical-phys-address",
    ]
    assert mapper.mib_interface_values() == [
        "br", "bond", "dum", "eth", "gnv", "macsec", "peth", "sstpc",
        "tun", "veth", "vti", "vtun", "vxlan", "wg", "wlan", "wwan",
    ]
    assert mapper.access_mode_values() == ["ro", "rw"]
    assert mapper.seclevel_values() == ["noauth", "auth", "priv"]
    assert mapper.auth_type_values() == ["md5", "sha"]
    assert mapper.privacy_type_values() == ["des", "aes"]
    assert mapper.trap_type_values() == ["inform", "trap"]
