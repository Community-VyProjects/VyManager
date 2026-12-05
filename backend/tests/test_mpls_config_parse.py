"""MPLS GET /config parse lives on the shared mapper, with the password masked."""

from pathlib import Path

import pytest

from routers.mpls.mpls import MplsConfig
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.mpls import MplsMapper

MPLS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers" / "mpls"


def _mapper(version: str) -> MplsMapper:
    mapper = CommandMapperRegistry.get_mapper("mpls", version)
    assert isinstance(mapper, MplsMapper)
    return mapper


def _tree():
    return {
        "protocols": {
            "mpls": {
                "interface": ["eth1", "eth0"],
                "parameters": {
                    "maximum-ttl": "32",
                    "no-propagate-ttl": {},
                },
                "ldp": {
                    "router-id": "192.0.2.1",
                    "interface": {
                        "eth2": {"disable-establish-hello": {}},
                        "eth0": {},
                    },
                    "neighbor": {
                        "192.0.2.2": {
                            "password": "T-secret",
                            "session-holdtime": "30",
                            "ttl-security": "2",
                        },
                        "192.0.2.3": {"ttl-security": "3"},
                    },
                    "discovery": {
                        "hello-ipv4-holdtime": "15",
                        "hello-ipv4-interval": "5",
                        "hello-ipv6-holdtime": "16",
                        "hello-ipv6-interval": "6",
                        "session-ipv4-holdtime": "180",
                        "session-ipv6-holdtime": "181",
                        "transport-ipv4-address": "192.0.2.1",
                        "transport-ipv6-address": "2001:db8::1",
                    },
                    "allocation": {
                        "ipv4": {"access-list": "10"},
                        "ipv6": {"access-list6": "20"},
                    },
                    "export": {
                        "ipv4": {
                            "explicit-null": {},
                            "export-filter": {
                                "filter-access-list": "11",
                                "neighbor-access-list": "12",
                            },
                        },
                        "ipv6": {
                            "explicit-null": {},
                            "export-filter": {
                                "filter-access-list6": "21",
                                "neighbor-access-list6": "22",
                            },
                        },
                    },
                    "import": {
                        "ipv4": {
                            "import-filter": {
                                "filter-access-list": "13",
                                "neighbor-access-list": "14",
                            }
                        },
                        "ipv6": {
                            "import-filter": {
                                "filter-access-list6": "23",
                                "neighbor-access-list6": "24",
                            }
                        },
                    },
                    "targeted-neighbor": {
                        "ipv4": {
                            "enable": {},
                            "address": ["192.0.2.20", "192.0.2.10"],
                            "hello-holdtime": "40",
                            "hello-interval": "10",
                        },
                        "ipv6": {
                            "enable": {},
                            "address": ["2001:db8::2"],
                            "hello-holdtime": "41",
                            "hello-interval": "11",
                        },
                    },
                    "parameters": {
                        "cisco-interop-tlv": {},
                        "ordered-control": {},
                        "transport-prefer-ipv4": {},
                    },
                },
            }
        }
    }


def test_versions_package_is_gone_and_both_versions_get_the_shared_class():
    assert not (MPLS_DIR / "mpls_versions" / "__init__.py").exists()
    assert not (MPLS_DIR / "mpls_versions" / "v1_4.py").exists()
    assert not (MPLS_DIR / "mpls_versions" / "v1_5.py").exists()
    assert type(_mapper("1.4")) is MplsMapper
    assert type(_mapper("2026.09.23-0027-rolling")) is MplsMapper


def test_absent_mpls_is_disabled():
    for config in ({}, {"protocols": {}}, {"protocols": {"ospf": {}}}):
        parsed = _mapper("1.4").parse_config(config)
        assert parsed["enabled"] is False
        assert parsed["interfaces"] == []
        assert parsed["parameters"] == {"maximum_ttl": None, "no_propagate_ttl": False}
        assert parsed["ldp"] is None
        MplsConfig(**parsed)


def test_bare_mpls_node_is_enabled():
    parsed = _mapper("1.5").parse_config({"protocols": {"mpls": {}}})
    assert parsed["enabled"] is True
    assert parsed["interfaces"] == []
    assert parsed["ldp"] is None
    MplsConfig(**parsed)


def test_bare_ldp_node_is_present():
    parsed = _mapper("1.5").parse_config({"protocols": {"mpls": {"ldp": {}}}})
    ldp = parsed["ldp"]
    assert ldp is not None
    assert ldp["router_id"] is None
    assert ldp["interfaces"] == []
    assert ldp["targeted_neighbor_ipv4"]["enable"] is False
    assert ldp["parameters"]["ordered_control"] is False
    MplsConfig(**parsed)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_full_tree_parses_every_leaf(version):
    parsed = _mapper(version).parse_config(_tree())
    assert parsed["enabled"] is True
    assert parsed["interfaces"] == ["eth0", "eth1"]
    assert parsed["parameters"] == {"maximum_ttl": 32, "no_propagate_ttl": True}
    ldp = parsed["ldp"]
    assert ldp["router_id"] == "192.0.2.1"
    assert ldp["interfaces"] == [
        {"name": "eth0", "disable_establish_hello": False},
        {"name": "eth2", "disable_establish_hello": True},
    ]
    assert ldp["neighbors"] == [
        {"address": "192.0.2.2", "password": "***", "session_holdtime": 30, "ttl_security": "2"},
        {"address": "192.0.2.3", "password": None, "session_holdtime": None, "ttl_security": "3"},
    ]
    assert ldp["discovery"] == {
        "hello_ipv4_holdtime": 15,
        "hello_ipv4_interval": 5,
        "hello_ipv6_holdtime": 16,
        "hello_ipv6_interval": 6,
        "session_ipv4_holdtime": 180,
        "session_ipv6_holdtime": 181,
        "transport_ipv4_address": "192.0.2.1",
        "transport_ipv6_address": "2001:db8::1",
    }
    assert ldp["allocation"] == {"ipv4_access_list": "10", "ipv6_access_list": "20"}
    assert ldp["export"] == {
        "ipv4_explicit_null": True,
        "ipv4_export_filter": {"filter_access_list": "11", "neighbor_access_list": "12"},
        "ipv6_explicit_null": True,
        "ipv6_export_filter": {"filter_access_list": "21", "neighbor_access_list": "22"},
    }
    assert ldp["ldp_import"] == {
        "ipv4_import_filter": {"filter_access_list": "13", "neighbor_access_list": "14"},
        "ipv6_import_filter": {"filter_access_list": "23", "neighbor_access_list": "24"},
    }
    assert ldp["targeted_neighbor_ipv4"] == {
        "enable": True,
        "addresses": ["192.0.2.10", "192.0.2.20"],
        "hello_holdtime": 40,
        "hello_interval": 10,
    }
    assert ldp["targeted_neighbor_ipv6"] == {
        "enable": True,
        "addresses": ["2001:db8::2"],
        "hello_holdtime": 41,
        "hello_interval": 11,
    }
    assert ldp["parameters"] == {
        "cisco_interop_tlv": True,
        "ordered_control": True,
        "transport_prefer_ipv4": True,
    }
    assert MplsConfig(**parsed).model_dump() == parsed
    assert "T-secret" not in repr(parsed)


def test_bare_plain_nodes_parse_as_unset():
    tree = {
        "protocols": {
            "mpls": {
                "parameters": {},
                "ldp": {
                    "router-id": "192.0.2.1",
                    "interface": {"eth0": {}},
                    "discovery": {"transport-ipv4-address": "192.0.2.1"},
                    "allocation": {"ipv4": {}},
                    "export": {"ipv4": {"export-filter": {}}, "ipv6": {}},
                    "import": {"ipv6": {"import-filter": {}}},
                    "targeted-neighbor": {"ipv4": {}},
                    "parameters": {},
                },
            }
        }
    }
    parsed = _mapper("1.4").parse_config(tree)
    ldp = parsed["ldp"]
    assert ldp["allocation"] == {"ipv4_access_list": None, "ipv6_access_list": None}
    assert ldp["export"]["ipv4_explicit_null"] is False
    assert ldp["export"]["ipv4_export_filter"] == {"filter_access_list": None, "neighbor_access_list": None}
    assert ldp["ldp_import"]["ipv6_import_filter"] == {"filter_access_list": None, "neighbor_access_list": None}
    assert ldp["targeted_neighbor_ipv4"] == {
        "enable": False, "addresses": [], "hello_holdtime": None, "hello_interval": None,
    }
    MplsConfig(**parsed)
