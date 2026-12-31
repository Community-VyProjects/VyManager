"""NATMapper.parse_config returns the shape GET /vyos/nat/config serves."""

import pytest

from routers.nat.nat import NATConfigResponse
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.nat import NATMapper

V1_4 = "1.4.3"
V1_5 = "2026.09.23-0027-rolling"

FULL_NAT = {
    "nat": {
        "source": {"rule": {
            "20": {"translation": {"address": "masquerade"}},
            "10": {
                "description": "lan out",
                "source": {
                    "address": "!192.168.1.0/24",
                    "port": "1024-65535",
                    "group": {"address-group": "T-LAN", "port-group": "T-PORTS"},
                },
                "destination": {"fqdn": "example.com", "port": "!25", "group": {"network-group": "T-NET"}},
                "outbound-interface": {"name": "eth0"},
                "protocol": "tcp_udp",
                "packet-type": "host",
                "translation": {
                    "address": "203.0.113.1",
                    "port": "2000-3000",
                    "options": {"address-mapping": "persistent", "port-mapping": "random"},
                },
                "load-balance": {
                    "hash": ["source-address", "destination-port"],
                    "backend": {"203.0.113.2": {"weight": "60"}, "203.0.113.3": {}},
                },
                "disable": {},
                "exclude": {},
                "log": {},
            },
            "x": {},
        }},
        "destination": {"rule": {"100": {
            "description": "web",
            "source": {"address": "198.51.100.0/24", "fqdn": "src.example.com"},
            "destination": {"address": "203.0.113.10", "port": "443", "group": {"mac-group": "T-MAC"}},
            "inbound-interface": {"group": "T-WAN"},
            "protocol": "tcp",
            "packet-type": "broadcast",
            "translation": {
                "address": "10.0.0.10",
                "port": "8443",
                "options": {"address-mapping": "random", "port-mapping": "none"},
                "redirect": {"port": "8080"},
            },
            "load-balance": {"hash": "random", "backend": {"10.0.0.11": {"weight": "40"}}},
            "log": {},
        }}},
        "static": {"rule": {"5": {
            "description": "one to one",
            "destination": {"address": "203.0.113.50"},
            "inbound-interface": "eth1",
            "translation": {"address": "10.0.0.50"},
            "log": {},
        }}},
        "cgnat": {
            "log-allocation": {},
            "pool": {
                "external": {"EXT": {
                    "external-port-range": "1024-65535",
                    "per-user-limit": {"port": "2000"},
                    "range": {"203.0.113.0/30": {"seq": "1"}, "203.0.113.8/30": {}},
                }},
                "internal": {"INT": {"range": ["100.64.0.0/24", "100.64.1.0/24"]}, "ONE": {"range": "100.64.2.0/24"}},
            },
            "rule": {"20": {"source": {"pool": "INT"}, "translation": {"pool": "EXT"}}, "10": {"source": {"pool": "ONE"}}},
        },
    }
}


def _parse(config, version=V1_5):
    mapper = CommandMapperRegistry.get_mapper("nat", version)
    assert isinstance(mapper, NATMapper)
    return NATConfigResponse(**mapper.parse_config(config)).model_dump()


def test_full_tree_parses_every_leaf():
    body = _parse(FULL_NAT)
    assert body["total"] == 6
    assert body["by_type"] == {"source": 2, "destination": 1, "static": 1, "cgnat": 2}

    src = body["source_rules"]
    assert [rule["rule_number"] for rule in src] == ["10", "20"]
    assert src[0] == {
        "rule_number": "10",
        "description": "lan out",
        "source": {
            "address": "!192.168.1.0/24",
            "fqdn": None,
            "port": "1024-65535",
            "group": {"address-group": "T-LAN", "port-group": "T-PORTS"},
        },
        "destination": {"address": None, "fqdn": "example.com", "port": "!25", "group": {"network-group": "T-NET"}},
        "outbound_interface": {"name": "eth0"},
        "protocol": "tcp_udp",
        "packet_type": "host",
        "translation": {
            "address": "203.0.113.1",
            "port": "2000-3000",
            "options": {"address_mapping": "persistent", "port_mapping": "random"},
            "redirect": None,
        },
        "load_balance": {
            "hash": ["source-address", "destination-port"],
            "backends": [{"name": "203.0.113.2", "weight": "60"}, {"name": "203.0.113.3", "weight": None}],
        },
        "disable": True,
        "exclude": True,
        "log": True,
    }
    assert src[1]["translation"]["address"] == "masquerade"
    assert src[1]["load_balance"] is None
    assert src[1]["disable"] is False and src[1]["log"] is False

    dst = body["destination_rules"][0]
    assert dst == {
        "rule_number": "100",
        "description": "web",
        "source": {"address": "198.51.100.0/24", "fqdn": "src.example.com", "port": None, "group": None},
        "destination": {"address": "203.0.113.10", "fqdn": None, "port": "443", "group": {"mac-group": "T-MAC"}},
        "inbound_interface": {"group": "T-WAN"},
        "protocol": "tcp",
        "packet_type": "broadcast",
        "translation": {
            "address": "10.0.0.10",
            "port": "8443",
            "options": {"address_mapping": "random", "port_mapping": "none"},
            "redirect": {"port": "8080"},
        },
        "load_balance": {"hash": ["random"], "backends": [{"name": "10.0.0.11", "weight": "40"}]},
        "disable": False,
        "exclude": False,
        "log": True,
    }

    assert body["static_rules"] == [{
        "rule_number": "5",
        "description": "one to one",
        "destination": {"address": "203.0.113.50"},
        "inbound_interface": "eth1",
        "translation": {"address": "10.0.0.50"},
        "log": True,
    }]

    assert body["cgnat"] == {
        "log_allocation": True,
        "external_pools": [{
            "name": "EXT",
            "external_port_range": "1024-65535",
            "per_user_limit_port": "2000",
            "ranges": [{"range": "203.0.113.0/30", "seq": "1"}, {"range": "203.0.113.8/30", "seq": None}],
        }],
        "internal_pools": [
            {"name": "INT", "ranges": ["100.64.0.0/24", "100.64.1.0/24"]},
            {"name": "ONE", "ranges": ["100.64.2.0/24"]},
        ],
        "rules": [
            {"rule_number": "10", "source_pool": "ONE", "translation_pool": None},
            {"rule_number": "20", "source_pool": "INT", "translation_pool": "EXT"},
        ],
    }


EMPTY = {
    "source_rules": [],
    "destination_rules": [],
    "static_rules": [],
    "cgnat": None,
    "total": 0,
    "by_type": {"source": 0, "destination": 0, "static": 0, "cgnat": 0},
}


@pytest.mark.parametrize("config", [{}, {"nat": {}}, {"nat": None}, {"system": {"host-name": "r1"}}])
@pytest.mark.parametrize("version", [V1_4, V1_5])
def test_unconfigured_nat_keeps_the_same_shape(config, version):
    assert _parse(config, version) == EMPTY


def test_single_hash_value_is_a_list():
    body = _parse({"nat": {"source": {"rule": {"1": {"load-balance": {"hash": "source-port"}}}}}})
    assert body["source_rules"][0]["load_balance"] == {"hash": ["source-port"], "backends": []}


def test_single_backend_without_weight():
    body = _parse({"nat": {"destination": {"rule": {"1": {"load-balance": {"backend": "10.0.0.1"}}}}}})
    assert body["destination_rules"][0]["load_balance"] == {
        "hash": [],
        "backends": [{"name": "10.0.0.1", "weight": None}],
    }


def test_source_rule_never_reports_a_redirect():
    body = _parse({"nat": {"source": {"rule": {"1": {"translation": {"redirect": {"port": "1"}}}}}}})
    assert body["source_rules"][0]["translation"]["redirect"] is None


def test_redirect_without_a_port_is_still_a_redirect():
    """`translation redirect {}` redirects to the router on the matched port; the node is reported, the port is not."""
    body = _parse({"nat": {"destination": {"rule": {"1": {"translation": {"redirect": {}}}}}}})
    assert body["destination_rules"][0]["translation"]["redirect"] == {"port": None}
