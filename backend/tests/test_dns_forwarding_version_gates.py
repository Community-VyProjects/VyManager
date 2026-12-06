"""DNS forwarding 1.5-only nodes are gated by the mapper allowlist.

The shared mapper (1.4) has no zone-cache, minimum-ttl-override,
nothing-below-nxdomain, recursion-exclude-address or ttl-percent paths; the
builder calls ``require_node`` before it reads one, so 1.4 gets a
``ValueError`` (a 400 at the router) instead of an ``AttributeError`` (a 500).
"""

import pytest

from vyos_builders.dns_forwarding.dns_forwarding_batch_builder import (
    DNSForwardingBatchBuilder,
)
from vyos_mappers.dns_forwarding.dns_forwarding_versions import get_dns_forwarding_mapper
from vyos_mappers.dns_forwarding.dns_forwarding import (
    MINIMUM_TTL_OVERRIDE_NODE,
    NOTHING_BELOW_NXDOMAIN_NODE,
    RECURSION_EXCLUDE_ADDRESS_NODE,
    TTL_PERCENT_NODE,
    ZONE_CACHE_NODE,
)

NODES_15 = {
    ZONE_CACHE_NODE,
    MINIMUM_TTL_OVERRIDE_NODE,
    NOTHING_BELOW_NXDOMAIN_NODE,
    RECURSION_EXCLUDE_ADDRESS_NODE,
    TTL_PERCENT_NODE,
}


def _mapper(version):
    return get_dns_forwarding_mapper(version)


def test_1_4_mapper_reports_no_1_5_node():
    mapper = _mapper("1.4")
    assert mapper.versioned_nodes() == frozenset()
    for node in NODES_15:
        with pytest.raises(ValueError, match=f"^dns forwarding {node} is not supported on this device$"):
            mapper.require_node(node)


def test_1_5_mapper_reports_every_1_5_node():
    mapper = _mapper("1.5")
    assert mapper.versioned_nodes() == frozenset(NODES_15)
    for node in NODES_15:
        mapper.require_node(node)


def test_1_4_has_no_zone_cache_path_method():
    mapper = _mapper("1.4")
    assert not hasattr(mapper, "get_zone_cache_url")
    assert not hasattr(mapper, "get_zone_cache_delete")


def test_1_4_builder_zone_cache_delete_is_gated_too():
    builder = DNSForwardingBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="^dns forwarding zone-cache is not supported on this device$"):
        builder.delete_zone_caches()
    assert builder.get_operations() == []


def test_1_4_ecs_options_are_shared():
    builder = DNSForwardingBatchBuilder(version="1.4")
    builder.set_options_ecs_add_for("192.0.2.0/24")
    assert builder.get_operations()[0]["path"] == [
        "service", "dns", "forwarding", "options", "ecs-add-for", "192.0.2.0/24",
    ]


def test_1_4_and_1_5_share_authoritative_record_types():
    """NAPTR/SPF/SRV records and ECS options exist on both labs: no flag, and the ops run on 1.4."""
    for version in ("1.4", "1.5"):
        builder = DNSForwardingBatchBuilder(version=version)
        for key in ("auth_naptr", "auth_spf", "auth_srv", "options_ecs"):
            assert key not in builder.get_capabilities()["features"]
        builder.set_auth_naptr_rule("example.com", "www", "10")
        builder.set_auth_spf_value("example.com", "www", "v=spf1 -all")
        builder.set_auth_srv_entry("example.com", "www", "10")
        assert len(builder.get_operations()) == 3
