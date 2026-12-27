"""mDNS repeater parse_config feeds the router response model.

The mapper owns the tree walk (vyos_mappers/mdns/config_parse.py); the router
returns ``MdnsConfig(**mapper.parse_config(full_config))``. The trees are the
shapes ``show configuration json`` gives on both labs: a ``multi:`` leaf is a
list, a valueless leaf is ``{}``.
"""

from typing import cast

import pytest

from routers.mdns.mdns import MdnsConfig
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.mdns import MdnsMapper

ROLLING = "2026.09.23-0027-rolling"
VERSIONS = ["1.4", "1.5", ROLLING]

UNSET = {
    "configured": False,
    "repeater_configured": False,
    "disable": False,
    "vrrp_disable": False,
    "interfaces": [],
    "allow_services": [],
    "browse_domains": [],
    "cache_entries": None,
    "ip_version": None,
}


def _parse(version, tree):
    mapper = cast(MdnsMapper, CommandMapperRegistry.get_mapper("mdns", version))
    return MdnsConfig(**mapper.parse_config(tree)).model_dump()


@pytest.mark.parametrize("version", VERSIONS)
def test_parse_feeds_the_router_model(version):
    tree = {
        "service": {
            "mdns": {
                "repeater": {
                    "allow-service": ["_airplay._tcp", "_ipp._tcp"],
                    "browse-domain": ["example.com", "lab.example.net"],
                    "cache-entries": "0",
                    "disable": {},
                    "interface": ["dum92", "dum91"],
                    "ip-version": "ipv4",
                    "vrrp-disable": {},
                }
            }
        }
    }
    assert _parse(version, tree) == {
        "configured": True,
        "repeater_configured": True,
        "disable": True,
        "vrrp_disable": True,
        "interfaces": ["dum92", "dum91"],
        "allow_services": ["_airplay._tcp", "_ipp._tcp"],
        "browse_domains": ["example.com", "lab.example.net"],
        "cache_entries": "0",
        "ip_version": "ipv4",
    }


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("tree", [{}, {"service": {}}, {"service": {"lldp": {}}}])
def test_absent_node_is_unconfigured(version, tree):
    assert _parse(version, tree) == UNSET


@pytest.mark.parametrize("version", VERSIONS)
def test_bare_service_node_is_configured_without_a_repeater(version):
    """A refused commit leaves ``service mdns {}`` on both labs; it exists and can be removed."""
    assert _parse(version, {"service": {"mdns": {}}}) == {**UNSET, "configured": True}


@pytest.mark.parametrize("version", VERSIONS)
def test_a_disabled_repeater_with_no_other_leaf(version):
    """``repeater disable`` alone commits on both labs."""
    assert _parse(version, {"service": {"mdns": {"repeater": {"disable": {}}}}}) == {
        **UNSET,
        "configured": True,
        "repeater_configured": True,
        "disable": True,
    }


@pytest.mark.parametrize("version", VERSIONS)
def test_unset_leaves_stay_unset(version):
    """The lab defaults (both, 4096) are served by capabilities, not written into the parse."""
    parsed = _parse(version, {"service": {"mdns": {"repeater": {"interface": ["eth0", "eth1"]}}}})
    assert parsed == {
        **UNSET,
        "configured": True,
        "repeater_configured": True,
        "interfaces": ["eth0", "eth1"],
    }


def test_a_single_string_multi_leaf_is_a_list():
    """The boot-text parser gives a one-value multi leaf as a string."""
    parsed = _parse("1.4", {"service": {"mdns": {"repeater": {"interface": "eth0", "allow-service": "_ipp._tcp"}}}})
    assert parsed["interfaces"] == ["eth0"]
    assert parsed["allow_services"] == ["_ipp._tcp"]
