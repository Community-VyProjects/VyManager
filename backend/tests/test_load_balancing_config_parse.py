"""Load-balancing parse walk lives in vyos_mappers/load_balancing/config_parse.py.

The mapper's parse_config only delegates. These tests feed sample trees for
both labs through parse_config and check the shapes the router's LBConfig
model declares.
"""

import inspect
from typing import cast

import pytest

from tests.test_load_balancing_router import TREE
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.load_balancing import LoadBalancingMapper
from vyos_mappers.load_balancing import config_parse
from vyos_mappers.load_balancing import load_balancing as mapper_module
from vyos_mappers.load_balancing.load_balancing_versions import v1_5 as v1_5_module
from vyos_mappers.load_balancing.load_balancing_versions.v1_5 import LoadBalancingMapperV1_5


def _mapper(version: str) -> LoadBalancingMapper:
    return cast(LoadBalancingMapper, CommandMapperRegistry.get_mapper("load_balancing", version))


def test_mapper_modules_hold_no_parse_helpers():
    for cls in (LoadBalancingMapper, LoadBalancingMapperV1_5):
        helpers = [name for name in vars(cls) if "parse" in name and name != "parse_config"]
        assert helpers == [], cls.__name__
    for module in (mapper_module, v1_5_module):
        functions = [name for name, _ in inspect.getmembers(module, inspect.isfunction)]
        assert [name for name in functions if "parse" in name] == [], module.__name__


def test_mapper_parse_config_delegates_to_config_parse(monkeypatch):
    seen = []

    def fake(mapper, full_config):
        seen.append((mapper, full_config))
        return {"delegated": True}

    monkeypatch.setattr(config_parse, "parse_config", fake)
    mapper = _mapper("1.5")
    tree = {"load-balancing": {}}
    assert mapper.parse_config(tree) == {"delegated": True}
    assert seen == [(mapper, tree)]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_unconfigured_returns_the_same_shape_with_empty_lists(version):
    parsed = _mapper(version).parse_config({})
    assert parsed == _mapper(version).parse_config({"load-balancing": {}})
    assert parsed["reverse_proxy"]["configured"] is False and parsed["wan"]["configured"] is False
    rp, wan = parsed["reverse_proxy"], parsed["wan"]
    assert rp["backends"] == [] and rp["services"] == []
    assert rp["global_parameters"]["ssl_bind_ciphers"] == []
    assert rp["global_parameters"]["logging"] == {}
    assert wan["interface_health"] == [] and wan["rules"] == []
    assert wan["sticky_connections"] == {"inbound": False}


def test_section_key_comes_from_the_mapper():
    assert _mapper("1.4").parse_config(TREE["1.4"])["reverse_proxy"]["vrf"] == "red"
    assert _mapper("1.5").parse_config(TREE["1.5"])["reverse_proxy"]["vrf"] == "red"
    # 1.4 does not read the 1.5 section and the other way round.
    assert _mapper("1.4").parse_config(TREE["1.5"])["reverse_proxy"]["vrf"] is None
    assert _mapper("1.5").parse_config(TREE["1.4"])["reverse_proxy"]["vrf"] is None


def test_listen_address_is_a_multi_leaf_on_1_4_and_a_tag_on_1_5():
    svc14 = _mapper("1.4").parse_config(TREE["1.4"])["reverse_proxy"]["services"][0]
    svc15 = _mapper("1.5").parse_config(TREE["1.5"])["reverse_proxy"]["services"][0]
    assert svc14["listen_addresses"] == [
        {"address": "192.0.2.1", "accept_proxy": False},
        {"address": "192.0.2.2", "accept_proxy": False},
    ]
    assert svc15["listen_addresses"] == [{"address": "192.0.2.1", "accept_proxy": True}]
    single = {"load-balancing": {"reverse-proxy": {"service": {"s": {"listen-address": "192.0.2.9"}}}}}
    assert _mapper("1.4").parse_config(single)["reverse_proxy"]["services"][0]["listen_addresses"] == [
        {"address": "192.0.2.9", "accept_proxy": False},
    ]


def test_logging_is_facility_to_level_everywhere():
    rp = _mapper("1.5").parse_config(TREE["1.5"])["reverse_proxy"]
    assert rp["global_parameters"]["logging"] == {"local0": {"level": "info"}}
    assert rp["backends"][0]["logging"] == {"local1": {"level": "err"}}
    assert rp["services"][0]["logging"] == {"local2": {"level": "debug"}}


def test_single_values_of_multi_leaves_parse_as_lists():
    tree = {"load-balancing": {"haproxy": {
        "global-parameters": {"ssl-bind-ciphers": "aes128-gcm-sha256"},
        "service": {"s": {
            "backend": "bk",
            "ssl": {"certificate": "c1"},
            "http-compression": {"mime-type": "text/html"},
            "rule": {"5": {"domain-name": "a.example", "url-path": {"end": "/e", "exact": "/x"}}},
        }},
    }}}
    rp = _mapper("1.5").parse_config(tree)["reverse_proxy"]
    svc = rp["services"][0]
    assert rp["global_parameters"]["ssl_bind_ciphers"] == ["aes128-gcm-sha256"]
    assert svc["backends"] == ["bk"]
    assert svc["ssl"] == {"certificates": ["c1"]}
    assert svc["http_compression"] == {"algorithm": None, "mime_types": ["text/html"]}
    assert svc["rules"][0]["domain_name"] == ["a.example"]
    assert svc["rules"][0]["url_path"] == {"begin": [], "end": ["/e"], "exact": ["/x"]}


def test_rules_and_tests_sort_numerically():
    tree = {"load-balancing": {"wan": {
        "rule": {"20": {}, "3": {}, "100": {}},
        "interface-health": {"eth0": {"test": {"10": {}, "9": {}}}},
    }}}
    wan = _mapper("1.4").parse_config(tree)["wan"]
    assert [r["rule_id"] for r in wan["rules"]] == ["3", "20", "100"]
    assert [t["test_id"] for t in wan["interface_health"][0]["tests"]] == ["9", "10"]


def test_wan_rule_endpoints_and_groups():
    rule14 = _mapper("1.4").parse_config(TREE["1.4"])["wan"]["rules"][0]
    rule15 = _mapper("1.5").parse_config(TREE["1.5"])["wan"]["rules"][0]
    assert rule14["source"] == {"address": "192.0.2.0/24", "port": "80", "group": None}
    assert rule14["destination"] == {"address": "198.51.100.0/24", "port": "443", "group": None}
    assert rule15["source"] == {"address": None, "port": None, "group": {
        "address_group": "SRC", "network_group": None, "domain_group": None, "port_group": "SP",
    }}
    assert rule15["destination"] == {"address": None, "port": None, "group": {
        "address_group": None, "network_group": "DST", "domain_group": "DOM", "port_group": None,
    }}
    bare = {"load-balancing": {"wan": {"rule": {"1": {"interface": {"eth0": {}}}}}}}
    rule = _mapper("1.4").parse_config(bare)["wan"]["rules"][0]
    assert rule["source"] is None and rule["destination"] is None and rule["limit"] is None


@pytest.mark.parametrize("version,key", [("1.4", "reverse-proxy"), ("1.5", "haproxy")])
def test_a_bare_section_is_configured(version, key):
    """Deleting the last child leaves the empty node, which only a delete of the section removes."""
    parsed = _mapper(version).parse_config({"load-balancing": {key: {}, "wan": {}}})
    assert parsed["reverse_proxy"]["configured"] is True
    assert parsed["wan"]["configured"] is True


def test_the_leaves_only_1_5_has():
    parsed14 = _mapper("1.4").parse_config(TREE["1.4"])
    parsed15 = _mapper("1.5").parse_config(TREE["1.5"])
    assert parsed14["reverse_proxy"]["backends"][0]["http_server_close"] is False
    assert parsed14["wan"]["only_default_route"] is False
    assert parsed15["reverse_proxy"]["timeout"]["tunnel"] == "5"
    assert parsed15["reverse_proxy"]["backends"][0]["timeout"]["tunnel"] == "8"
    assert parsed15["reverse_proxy"]["backends"][0]["http_server_close"] is True
    assert parsed15["wan"]["only_default_route"] is True


def test_an_empty_container_is_there():
    """A bare ``http-check`` turns the check on, and a bare ``limit`` is refused beside ``exclude``."""
    tree = {"load-balancing": {
        "haproxy": {"backend": {"bk": {"http-check": {}}}},
        "wan": {"rule": {"10": {"limit": {}}}},
    }}
    parsed = _mapper("1.5").parse_config(tree)
    backend = parsed["reverse_proxy"]["backends"][0]
    assert backend["http_check"] == {"method": None, "uri": None, "expect": {"status": None, "string": None}}
    assert backend["ssl"] is None
    assert parsed["wan"]["rules"][0]["limit"] == {"burst": None, "period": None, "rate": None, "threshold": None}


def test_the_addresses_a_service_can_listen_on():
    tree = {"interfaces": {"ethernet": {"eth0": {"address": ["192.0.2.1/24", "dhcp"]}, "eth1": {"address": "2001:db8::1/64"}}}}
    assert _mapper("1.5").parse_config(tree)["local_addresses"] == ["192.0.2.1", "2001:db8::1"]
