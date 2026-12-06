"""DHCPv6 server config parse: lab-shaped 1.4 and 1.5 trees into the router model.

Every leaf of each lab tree is in its sample. Multi leaves come back as lists
on both versions (a 1.4 static-mapping address is a one-element list); the
interfaces are one value (#1056).
"""

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcpv6_server.dhcpv6_server import DHCPv6ServerMapper
from routers.dhcpv6_server.dhcpv6_server import DHCPv6ServerConfig

EMPTY_OPTIONS = {
    "name_servers": [],
    "domain_search": [],
    "info_refresh_time": None,
    "capwap_controller": None,
    "captive_portal": None,
    "time_zone": None,
    "nis_domain": None,
    "nisplus_domain": None,
    "nis_servers": [],
    "nisplus_servers": [],
    "sip_servers": [],
    "sntp_servers": [],
    "cisco_tftp_servers": [],
}


def _parse(version, tree):
    mapper = CommandMapperRegistry.get_mapper("dhcpv6_server", version)
    assert isinstance(mapper, DHCPv6ServerMapper)
    return DHCPv6ServerConfig(**mapper.parse_config(tree)).model_dump()


def _full_options_15(tag):
    return {
        "captive-portal": f"https://{tag}.example/a,b",
        "capwap-controller": "2001:db8::6",
        "domain-search": ["a.example", "b.example"],
        "info-refresh-time": "3600",
        "name-server": ["2001:db8::53", "2001:db8::54"],
        "nis-domain": "nis.example",
        "nisplus-domain": "nisp.example",
        "nis-server": ["2001:db8::1"],
        "nisplus-server": ["2001:db8::2"],
        "sip-server": ["sip.example.com", "2001:db8::3"],
        "sntp-server": ["2001:db8::4"],
        "time-zone": "Europe/Berlin",
        "vendor-option": {"cisco": {"tftp-server": ["2001:db8::5"]}},
    }


def _expected_options_15(tag):
    return {
        "name_servers": ["2001:db8::53", "2001:db8::54"],
        "domain_search": ["a.example", "b.example"],
        "info_refresh_time": 3600,
        "capwap_controller": "2001:db8::6",
        "captive_portal": f"https://{tag}.example/a,b",
        "time_zone": "Europe/Berlin",
        "nis_domain": "nis.example",
        "nisplus_domain": "nisp.example",
        "nis_servers": ["2001:db8::1"],
        "nisplus_servers": ["2001:db8::2"],
        "sip_servers": ["sip.example.com", "2001:db8::3"],
        "sntp_servers": ["2001:db8::4"],
        "cisco_tftp_servers": ["2001:db8::5"],
    }


TREE_15 = {
    "service": {
        "dhcpv6-server": {
            "disable": {},
            "disable-route-autoinstall": {},
            "preference": "10",
            "log-level": "debug",
            "global-parameters": {"name-server": ["2001:db8::53", "2001:db8::54"]},
            "listen-interface": ["eth1", "eth2"],
            "shared-network-name": {
                "LAN6": {
                    "description": "lan, upstairs",
                    "disable": {},
                    "interface": "eth1",
                    "option": _full_options_15("net"),
                    "subnet": {
                        "2001:db8:96::/64": {
                            "subnet-id": "1",
                            "interface": "eth1",
                            "lease-time": {"default": "3600", "minimum": "600", "maximum": "7200"},
                            "option": _full_options_15("sub"),
                            "range": {
                                "r1": {
                                    "start": "2001:db8:96::100",
                                    "stop": "2001:db8:96::1ff",
                                    "prefix": "2001:db8:96:0:1::/80",
                                    "option": _full_options_15("rng"),
                                },
                            },
                            "prefix-delegation": {
                                "prefix": {
                                    "2001:db8:97::": {
                                        "delegated-length": "56",
                                        "prefix-length": "48",
                                        "excluded-prefix": "2001:db8:97:ff::",
                                        "excluded-prefix-length": "72",
                                    }
                                }
                            },
                            "static-mapping": {
                                "H1": {
                                    "disable": {},
                                    "duid": "00:01:00:01",
                                    "ipv6-address": ["2001:db8:96::10", "2001:db8:96::11"],
                                    "ipv6-prefix": ["2001:db8:99::/64", "2001:db8:9a::/64"],
                                    "option": _full_options_15("map"),
                                },
                                "H2": {"mac": "00:11:22:33:44:66", "ipv6-address": "2001:db8:96::12"},
                            },
                        }
                    },
                }
            },
        }
    }
}

TREE_14 = {
    "service": {
        "dhcpv6-server": {
            "disable": {},
            "preference": "10",
            "global-parameters": {"name-server": "2001:db8::53"},
            "shared-network-name": {
                "LAN6": {
                    "description": "LAN",
                    "disable": {},
                    "common-options": {
                        "name-server": "2001:db8::53",
                        "domain-search": ["example.com"],
                        "info-refresh-time": "3600",
                    },
                    "subnet": {
                        "2001:db8:96::/64": {
                            "lease-time": {"default": "3600", "minimum": "600", "maximum": "7200"},
                            "name-server": "2001:db8::53",
                            "domain-search": "example.com",
                            "nis-domain": "nis.example",
                            "nisplus-domain": "nisp.example",
                            "nis-server": "2001:db8::1",
                            "nisplus-server": "2001:db8::2",
                            "sip-server": ["2001:db8::3", "sip.example.com"],
                            "sntp-server": "2001:db8::4",
                            "vendor-option": {"cisco": {"tftp-server": "2001:db8::5"}},
                            "address-range": {
                                "start": {"2001:db8:96::100": {"stop": "2001:db8:96::1ff"}},
                                "prefix": {"2001:db8:96:0:1::/80": {"temporary": {}}, "2001:db8:96:0:2::/80": {}},
                            },
                            "prefix-delegation": {
                                "start": {"2001:db8:97::": {"stop": "2001:db8:98::", "prefix-length": "56"}}
                            },
                            "static-mapping": {
                                "H1": {
                                    "disable": {},
                                    "identifier": "00:01:00:01",
                                    "ipv6-address": "2001:db8:96::10",
                                    "ipv6-prefix": "2001:db8:99::/64",
                                }
                            },
                        }
                    },
                }
            },
        }
    }
}


def test_1_5_tree_with_every_leaf():
    body = _parse("1.5", TREE_15)
    network = body["shared_networks"][0]
    subnet = network["subnets"][0]
    assert {k: v for k, v in body.items() if k != "shared_networks"} == {
        "configured": True,
        "disabled": True,
        "disable_route_autoinstall": True,
        "preference": 10,
        "log_level": "debug",
        "global_name_servers": ["2001:db8::53", "2001:db8::54"],
        "listen_interfaces": ["eth1", "eth2"],
        "total_subnets": 1,
        "total_static_mappings": 2,
    }
    assert network["name"] == "LAN6"
    assert network["description"] == "lan, upstairs"
    assert network["disabled"] is True
    assert network["interface"] == "eth1"
    assert network["options"] == _expected_options_15("net")
    assert subnet["subnet"] == "2001:db8:96::/64"
    assert subnet["subnet_id"] == 1
    assert subnet["interface"] == "eth1"
    assert (subnet["lease_default"], subnet["lease_minimum"], subnet["lease_maximum"]) == (3600, 600, 7200)
    assert subnet["options"] == _expected_options_15("sub")
    assert subnet["address_ranges"] == [
        {
            "range_id": "r1",
            "start": "2001:db8:96::100",
            "stop": "2001:db8:96::1ff",
            "prefix": "2001:db8:96:0:1::/80",
            "temporary": False,
            "options": _expected_options_15("rng"),
        }
    ]
    assert subnet["prefix_delegations"] == [
        {
            "prefix": "2001:db8:97::",
            "delegated_length": 56,
            "prefix_length": 48,
            "excluded_prefix": "2001:db8:97:ff::",
            "excluded_prefix_length": 72,
            "start": None,
            "stop": None,
        }
    ]
    assert subnet["static_mappings"] == [
        {
            "name": "H1",
            "disabled": True,
            "duid": "00:01:00:01",
            "mac": None,
            "ipv6_addresses": ["2001:db8:96::10", "2001:db8:96::11"],
            "ipv6_prefixes": ["2001:db8:99::/64", "2001:db8:9a::/64"],
            "options": _expected_options_15("map"),
        },
        {
            "name": "H2",
            "disabled": False,
            "duid": None,
            "mac": "00:11:22:33:44:66",
            "ipv6_addresses": ["2001:db8:96::12"],
            "ipv6_prefixes": [],
            "options": EMPTY_OPTIONS,
        },
    ]


def test_1_4_tree_with_every_leaf():
    body = _parse("1.4", TREE_14)
    network = body["shared_networks"][0]
    subnet = network["subnets"][0]
    assert body["configured"] is True
    assert body["disabled"] is True
    assert body["disable_route_autoinstall"] is False
    assert body["preference"] == 10
    assert body["log_level"] is None
    assert body["global_name_servers"] == ["2001:db8::53"]
    assert body["listen_interfaces"] == []
    assert (body["total_subnets"], body["total_static_mappings"]) == (1, 1)
    assert network["description"] == "LAN"
    assert network["disabled"] is True
    assert network["interface"] is None
    assert network["options"] == {
        **EMPTY_OPTIONS,
        "name_servers": ["2001:db8::53"],
        "domain_search": ["example.com"],
        "info_refresh_time": 3600,
    }
    assert subnet["subnet_id"] is None
    assert subnet["interface"] is None
    assert (subnet["lease_default"], subnet["lease_minimum"], subnet["lease_maximum"]) == (3600, 600, 7200)
    assert subnet["options"] == {
        **EMPTY_OPTIONS,
        "name_servers": ["2001:db8::53"],
        "domain_search": ["example.com"],
        "nis_domain": "nis.example",
        "nisplus_domain": "nisp.example",
        "nis_servers": ["2001:db8::1"],
        "nisplus_servers": ["2001:db8::2"],
        "sip_servers": ["2001:db8::3", "sip.example.com"],
        "sntp_servers": ["2001:db8::4"],
        "cisco_tftp_servers": ["2001:db8::5"],
    }
    assert subnet["address_ranges"] == [
        {"range_id": "start_2001:db8:96::100", "start": "2001:db8:96::100", "stop": "2001:db8:96::1ff",
         "prefix": None, "temporary": False, "options": EMPTY_OPTIONS},
        {"range_id": "prefix_2001:db8:96:0:1::/80", "start": None, "stop": None,
         "prefix": "2001:db8:96:0:1::/80", "temporary": True, "options": EMPTY_OPTIONS},
        {"range_id": "prefix_2001:db8:96:0:2::/80", "start": None, "stop": None,
         "prefix": "2001:db8:96:0:2::/80", "temporary": False, "options": EMPTY_OPTIONS},
    ]
    assert subnet["prefix_delegations"] == [
        {"prefix": None, "delegated_length": None, "prefix_length": 56, "excluded_prefix": None,
         "excluded_prefix_length": None, "start": "2001:db8:97::", "stop": "2001:db8:98::"},
    ]
    assert subnet["static_mappings"] == [
        {
            "name": "H1",
            "disabled": True,
            "duid": "00:01:00:01",
            "mac": None,
            "ipv6_addresses": ["2001:db8:96::10"],
            "ipv6_prefixes": ["2001:db8:99::/64"],
            "options": EMPTY_OPTIONS,
        }
    ]


def test_1_4_direct_subnet_children_are_not_options():
    """1.4 subnet options sit on the subnet itself: lease-time and ranges stay out of them."""
    body = _parse("1.4", TREE_14)
    options = body["shared_networks"][0]["subnets"][0]["options"]
    assert set(options) == set(EMPTY_OPTIONS)


def test_unconfigured_is_the_same_shape_with_empty_lists():
    for version in ("1.4", "1.5"):
        body = _parse(version, {"service": {}})
        assert body == {
            "configured": False,
            "disabled": False,
            "disable_route_autoinstall": False,
            "preference": None,
            "log_level": None,
            "global_name_servers": [],
            "listen_interfaces": [],
            "shared_networks": [],
            "total_subnets": 0,
            "total_static_mappings": 0,
        }
        assert _parse(version, {}) == body


def test_bare_node_is_configured():
    body = _parse("1.5", {"service": {"dhcpv6-server": {}}})
    assert body["configured"] is True
    assert body["shared_networks"] == []


def test_bare_shared_network_and_subnet():
    tree = {"service": {"dhcpv6-server": {"shared-network-name": {"LAN": {"subnet": {"2001:db8::/64": {}}}}}}}
    body = _parse("1.5", tree)
    network = body["shared_networks"][0]
    assert network["interface"] is None
    assert network["options"] == EMPTY_OPTIONS
    assert network["subnets"][0]["address_ranges"] == []
    assert network["subnets"][0]["static_mappings"] == []
