"""L2TP version wiring is a subclass factory, not a merge proxy.

validateTmplPath on VyOS 1.4 (100.64.64.4) and rolling 1.5 (100.64.64.5):
``vpn l2tp remote-access ppp-options ipv6-peer-interface-id-secret`` exists
only on 1.5; every other L2TP leaf is on both.
"""

from pathlib import Path

import pytest

from vyos_builders.l2tp import L2TPBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.l2tp import L2TPMapper, get_l2tp_mapper
from vyos_mappers.l2tp.l2tp_versions.v1_5 import L2TPMapperV1_5

BACKEND = Path(__file__).resolve().parents[1]
FACTORY = BACKEND / "vyos_mappers" / "l2tp" / "l2tp_versions" / "__init__.py"
BUILDER = BACKEND / "vyos_builders" / "l2tp" / "l2tp_batch_builder.py"
SECRET = "ppp_ipv6_peer_interface_id_secret"


def test_factory_returns_shared_on_1_4_and_subclass_otherwise():
    assert type(get_l2tp_mapper("1.4")) is L2TPMapper
    assert type(get_l2tp_mapper("1.4.3")) is L2TPMapper
    for version in ("1.5", "2026.09.23-0027-rolling", "latest"):
        assert isinstance(get_l2tp_mapper(version), L2TPMapperV1_5)
    assert type(CommandMapperRegistry.get_mapper("l2tp", "1.4.3")) is L2TPMapper
    assert isinstance(CommandMapperRegistry.get_mapper("l2tp", "1.5"), L2TPMapperV1_5)
    factory = FACTORY.read_text()
    assert "__getattr__" not in factory
    assert "MergedMapper" not in factory
    assert not (FACTORY.parent / "v1_4.py").exists()
    assert not (BUILDER.parent / "l2tp.py").exists()


def test_shared_class_has_no_1_5_leaf_and_ignores_the_version_string():
    shared = L2TPMapper("1.5")
    assert shared.versioned_nodes() == frozenset()
    assert not hasattr(shared, "get_ppp_ipv6_peer_interface_id_secret_path")
    with pytest.raises(ValueError, match="not supported on this device"):
        shared.require_node(SECRET)


def test_subclass_owns_the_leaf_not_the_version_string():
    mapper = L2TPMapperV1_5("1.4.3")
    assert mapper.versioned_nodes() == frozenset({SECRET})
    mapper.require_node(SECRET)


def test_capabilities_read_the_allowlist(monkeypatch):
    on_14 = L2TPBatchBuilder("1.4.3").get_capabilities()
    on_15 = L2TPBatchBuilder("2026.09.23-0027-rolling").get_capabilities()
    assert on_14["features"]["ipv6_peer_interface_id_secret"] is False
    assert on_15["features"]["ipv6_peer_interface_id_secret"] is True
    assert "version_info" not in on_15

    # A handwritten version check would still report 1.5 here.
    monkeypatch.setattr(L2TPMapperV1_5, "versioned_nodes", lambda self: frozenset())
    rolling = L2TPBatchBuilder("1.5").get_capabilities()
    assert rolling["features"]["ipv6_peer_interface_id_secret"] is False


def test_capability_lists_come_from_the_mapper():
    values = L2TPBatchBuilder("1.5").get_capabilities()["values"]
    mapper = L2TPMapper("1.5")
    assert values == {
        "auth_modes": mapper.auth_modes(),
        "auth_protocols": mapper.auth_protocols(),
        "ipsec_auth_modes": mapper.ipsec_auth_modes(),
        "ppp_negotiation_modes": mapper.ppp_negotiation_modes(),
        "mppe_modes": mapper.mppe_modes(),
        "ipv6_interface_id_keywords": mapper.ipv6_interface_id_keywords(),
        "ipv6_peer_interface_id_keywords": mapper.ipv6_peer_interface_id_keywords(),
        "thread_count_keywords": mapper.thread_count_keywords(),
        "log_levels": mapper.log_levels(),
    }
    # The lab ``allowed:`` lines, identical on 1.4 and 1.5.
    assert values["auth_modes"] == ["local", "radius", "noauth"]
    assert values["auth_protocols"] == ["pap", "chap", "mschap", "mschap-v2"]
    assert values["ipsec_auth_modes"] == ["pre-shared-secret", "x509"]
    assert values["ppp_negotiation_modes"] == ["deny", "allow", "prefer", "require"]
    assert values["mppe_modes"] == ["require", "prefer", "deny"]
    assert values["ipv6_interface_id_keywords"] == ["random"]
    assert values["ipv6_peer_interface_id_keywords"] == ["random", "calling-sid", "ipv4-addr"]
    assert values["thread_count_keywords"] == ["all", "half"]
    assert values["log_levels"] == ["0", "1", "2", "3", "4", "5"]
    assert L2TPBatchBuilder("1.4.3").get_capabilities()["values"] == values


LAB_RANGES = {
    "mtu": {"min": 128, "max": 16384},
    "max_concurrent_sessions": {"min": 0, "max": 65535},
    "thread_count": {"min": 1, "max": 512},
    "interface_cache": {"min": 1, "max": 256000},
    "ppp_min_mtu": {"min": 68, "max": 65535},
    "ppp_mru": {"min": 68, "max": 65535},
    "lcp_echo": {"min": 1, "max": 9999999999},
    "shaper_fwmark": {"min": 1, "max": 2147483647},
    "ipsec_lifetime": {"min": 30, "max": 86400},
    "ipv6_prefix_mask": {"min": 48, "max": 128},
    "ipv6_delegation_prefix": {"min": 32, "max": 64},
    "radius_timeout": {"min": 1, "max": 60},
    "radius_max_try": {"min": 1, "max": 20},
    "radius_acct_interim_interval": {"min": 1, "max": 3600},
    "radius_acct_interim_jitter": {"min": 1, "max": 60},
    "radius_acct_timeout": {"min": 0, "max": 60},
    "radius_rate_limit_multiplier": {"min": 0.001, "max": 1000},
    "port": {"min": 1, "max": 65535},
    "radius_fail_time": {"min": 0, "max": 600},
    "radius_priority": {"min": 1, "max": 255},
    "rate_limit": {"min": 1, "max": 10000000},
}


def test_ranges_match_the_lab_validators():
    from vyos_mappers.l2tp.l2tp_versions import get_l2tp_mapper

    assert get_l2tp_mapper("1.4.3").ranges() == LAB_RANGES
    assert get_l2tp_mapper("2026.09.23-0027-rolling").ranges() == LAB_RANGES


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_capabilities_serve_the_mapper_ranges(monkeypatch, version):
    from vyos_mappers.l2tp.l2tp_versions import get_l2tp_mapper

    served = {"port": {"min": 7, "max": 9}}
    monkeypatch.setattr(type(get_l2tp_mapper(version)), "ranges", lambda self: served)
    assert L2TPBatchBuilder(version=version).get_capabilities()["ranges"] == served
