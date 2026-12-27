"""LLDP parse_config feeds the router response model.

The mapper owns the tree walk (vyos_mappers/lldp/config_parse.py); the router
returns ``LLDPConfig(**mapper.parse_config(full_config))``.
"""

from typing import cast

from routers.lldp.lldp import LLDPConfig
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.lldp import LLDPMapper

ROLLING = "2026.09.23-0027-rolling"


def test_parse_feeds_the_router_model():
    tree = {
        "service": {
            "lldp": {
                "management-address": ["192.0.2.1", "2001:db8::7"],
                "snmp": {},
                "legacy-protocols": {"cdp": {}, "sonmp": {}},
                "interface": {
                    "eth1": {"disable": {}},
                    "eth0": {
                        "mode": "rx",
                        "location": {
                            "coordinate-based": {
                                "altitude": "10",
                                "datum": "NAD83",
                                "latitude": "37.524449N",
                                "longitude": "122.267255W",
                            },
                            "elin": "1234567890",
                        },
                    },
                    "all": {"location": {}},
                },
            }
        }
    }
    mapper = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", ROLLING))
    parsed = LLDPConfig(**mapper.parse_config(tree)).model_dump()
    assert parsed == {
        "configured": True,
        "management_addresses": ["192.0.2.1", "2001:db8::7"],
        "snmp_enabled": True,
        "legacy_protocols": {"cdp": True, "edp": False, "fdp": False, "sonmp": True},
        "interfaces": [
            {
                "name": "all",
                "mode": None,
                "disable": False,
                "location": {"coordinate_based": None, "elin": None},
            },
            {
                "name": "eth0",
                "mode": "rx",
                "disable": False,
                "location": {
                    "coordinate_based": {
                        "altitude": "10",
                        "datum": "NAD83",
                        "latitude": "37.524449N",
                        "longitude": "122.267255W",
                    },
                    "elin": "1234567890",
                },
            },
            {"name": "eth1", "mode": None, "disable": True, "location": None},
        ],
    }


def test_parse_bare_service_is_configured():
    mapper = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", "1.4"))
    parsed = LLDPConfig(**mapper.parse_config({"service": {"lldp": {}}})).model_dump()
    assert parsed["configured"] is True
    assert parsed["interfaces"] == []
    assert parsed["legacy_protocols"] == {"cdp": False, "edp": False, "fdp": False, "sonmp": False}


def test_parse_absent_service_has_the_same_shape():
    mapper = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", "1.4"))
    parsed = LLDPConfig(**mapper.parse_config({})).model_dump()
    assert parsed == {
        "configured": False,
        "management_addresses": [],
        "snmp_enabled": False,
        "legacy_protocols": {"cdp": False, "edp": False, "fdp": False, "sonmp": False},
        "interfaces": [],
    }


def test_parse_single_management_address_string():
    mapper = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", "1.4"))
    parsed = mapper.parse_config({"service": {"lldp": {"management-address": "192.0.2.1"}}})
    assert parsed["management_addresses"] == ["192.0.2.1"]
