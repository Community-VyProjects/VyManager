"""VRF GET /config parse lives on the mapper (issue #966)."""

from vyos_mappers.failover.failover_versions import get_failover_mapper
from vyos_mappers.rpki.rpki_versions import get_rpki_mapper
from vyos_mappers.vrf.vrf_versions import get_vrf_mapper


def _bfd_tree(bfd):
    return {
        "vrf": {
            "name": {
                "BLUE": {
                    "protocols": {
                        "static": {
                            "route": {
                                "10.0.0.0/24": {
                                    "next-hop": {
                                        "192.0.2.1": {"bfd": bfd},
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }


def _hop(parsed):
    return parsed["instances"][0]["static"]["routes"][0]["next_hops"][0]


def _sources(parsed):
    return _hop(parsed)["bfd_multi_hop_sources"]


def test_empty_vrf_tree():
    for version in ("1.4", "1.5"):
        parsed = get_vrf_mapper(version).parse_config({})
        assert parsed == {"bind_to_all": False, "instances": []}
        parsed = get_vrf_mapper(version).parse_config({"vrf": {}})
        assert parsed == {"bind_to_all": False, "instances": []}


def test_1_5_bfd_reads_source_address():
    tree = _bfd_tree(
        {
            "profile": "fast",
            "multi-hop": {"source-address": "192.0.2.10"},
        }
    )
    parsed = get_vrf_mapper("1.5").parse_config(tree)
    assert _sources(parsed) == [{"address": "192.0.2.10", "profile": None}]
    assert _hop(parsed)["bfd_profile"] == "fast"
    assert _hop(parsed)["bfd_enable"] is True
    assert _hop(parsed)["bfd_multi_hop"] is True


def test_1_4_bfd_reads_every_source_tag():
    tree = _bfd_tree(
        {"multi-hop": {"source": {"10.9.9.9": {"profile": "slow"}, "10.9.9.8": {}}}}
    )
    parsed = get_vrf_mapper("1.4").parse_config(tree)
    assert _sources(parsed) == [
        {"address": "10.9.9.9", "profile": "slow"},
        {"address": "10.9.9.8", "profile": None},
    ]


def test_each_version_reads_only_its_own_source_form():
    tree = _bfd_tree(
        {
            "multi-hop": {
                "source-address": "192.0.2.10",
                "source": {"10.9.9.9": {}},
            }
        }
    )
    assert _sources(get_vrf_mapper("1.5").parse_config(tree)) == [{"address": "192.0.2.10", "profile": None}]
    assert _sources(get_vrf_mapper("1.4").parse_config(tree)) == [{"address": "10.9.9.9", "profile": None}]


def test_parse_instance_subtrees_and_int_coercion():
    tree = {
        "vrf": {
            "bind-to-all": {},
            "name": {
                "BLUE": {
                    "description": "blue",
                    "disable": {},
                    "table": "100",
                    "vni": "5000",
                    "ip": {
                        "disable-forwarding": {},
                        "nht": {"no-resolve-via-default": {}},
                        "protocol": {"bgp": {"route-map": "RM1"}},
                    },
                    "protocols": {
                        "static": {
                            "route": {
                                "10.0.0.0/24": {
                                    "description": "lan",
                                    "next-hop": {
                                        "192.0.2.1": {"distance": "10"},
                                    },
                                    "blackhole": {"distance": "255", "tag": "1"},
                                }
                            }
                        },
                        "ospf": {
                            "parameters": {"router-id": "1.1.1.1"},
                            "area": {"0": {}},
                            "interface": {"eth1": {}},
                            "redistribute": {"connected": {}},
                        },
                        "bgp": {
                            "system-as": "65000",
                            "parameters": {"router-id": "1.1.1.1"},
                            "neighbor": {"192.0.2.2": {}},
                            "address-family": {
                                "ipv4-unicast": {
                                    "network": {
                                        "10.1.0.0/24": {
                                            "route-map": "OUT",
                                            "backdoor": {},
                                        }
                                    }
                                }
                            },
                        },
                        "isis": {"net": "49.0001.1921.6800.1001.00"},
                    },
                    "service": {
                        "dhcp-server": {
                            "shared-network-name": {
                                "LAN": {
                                    "subnet": {
                                        "10.1.0.0/24": {
                                            "option": {"default-router": "10.1.0.1"},
                                            "range": {"r1": {}, "r2": {}},
                                        }
                                    }
                                }
                            }
                        }
                    },
                }
            },
        }
    }
    parsed = get_vrf_mapper("1.5").parse_config(tree)
    assert parsed["bind_to_all"] is True
    inst = parsed["instances"][0]
    assert inst["name"] == "BLUE"
    assert inst["disabled"] is True
    assert inst["table"] == 100
    assert inst["vni"] == 5000
    assert inst["ip"]["disable_forwarding"] is True
    assert inst["ip"]["nht_no_resolve_via_default"] is True
    assert inst["ip"]["protocol_route_maps"] == [
        {"protocol": "bgp", "route_map": "RM1"}
    ]
    assert inst["ipv6"]["disable_forwarding"] is False
    assert inst["static"]["routes"][0]["next_hops"][0]["distance"] == 10
    route = inst["static"]["routes"][0]
    assert route["route_type"] == "ipv4"
    assert route["description"] == "lan"
    assert (route["blackhole"], route["blackhole_distance"], route["blackhole_tag"]) == (True, 255, 1)
    assert route["reject"] is False
    assert inst["static"]["routes6"] == []
    assert inst["ospf"]["configured"] is True
    ospf = inst["ospf"]["config"]
    assert ospf["parameters"]["router_id"] == "1.1.1.1"
    assert [area["area_id"] for area in ospf["areas"]] == ["0"]
    assert [iface["name"] for iface in ospf["interfaces"]] == ["eth1"]
    assert [entry["protocol"] for entry in ospf["redistribute"]] == ["connected"]
    assert inst["bgp"]["configured"] is True
    assert inst["bgp"]["config"]["system_as"] == "65000"
    assert inst["bgp"]["config"]["parameters"]["router_id"] == "1.1.1.1"
    assert inst["bgp"]["config"]["address_families"][0]["networks"][0]["backdoor"] is True
    assert inst["isis"]["config"]["global_config"]["net"] == "49.0001.1921.6800.1001.00"
    for key in ("rpki", "failover"):
        assert inst[key]["configured"] is False and inst[key]["raw_config"] is None, key
    assert inst["ospfv3"]["configured"] is False
    assert inst["dhcpv6"] is None
    subnet = inst["dhcp"]["shared_networks"][0]["subnets"][0]
    assert subnet["default_router"] == "10.1.0.1"
    assert subnet["ranges"] == 2



def test_get_config_returns_mapper_parse(monkeypatch):
    tree = _bfd_tree({"multi-hop": {"source-address": "192.0.2.10"}})
    tree["vrf"]["bind-to-all"] = {}
    expected = get_vrf_mapper("1.5").parse_config(tree)

    async def allow(*_args, **_kwargs):
        return None

    class FakeService:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            return tree

    monkeypatch.setattr("routers.vrf.vrf.require_read_permission", allow)
    monkeypatch.setattr(
        "routers.vrf.vrf.get_session_vyos_service",
        lambda _req: FakeService(),
    )

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.vrf.vrf import router

    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    response = client.get("/vyos/vrf/config")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["bind_to_all"] is True
    assert body["instances"][0]["name"] == expected["instances"][0]["name"]
    hop = body["instances"][0]["static"]["routes"][0]["next_hops"][0]
    assert hop["bfd_multi_hop_sources"] == [{"address": "192.0.2.10", "profile": None}]
    assert hop["address"] == "192.0.2.1"


def _secret_tree():
    return {
        "vrf": {
            "name": {
                "BLUE": {
                    "protocols": {
                        "bgp": {
                            "system-as": "65000",
                            "neighbor": {"192.0.2.2": {"password": "nbr-pw", "remote-as": "65001"}},
                            "peer-group": {"PG": {"password": "pg-pw"}},
                        },
                        "isis": {
                            "net": "49.0001.1921.6800.1001.00",
                            "area-password": {"md5": "area-md5"},
                            "domain-password": {"plaintext-password": "dom-pw"},
                            "interface": {
                                "eth1": {"password": {"plaintext-password": "if-pw"}},
                                "eth2": {"password": {"md5": "if-md5"}},
                                "eth3": {},
                            },
                        },
                        "ospf": {
                            "interface": {
                                "eth1": {"authentication": {"plaintext-password": "ospf-pw"}},
                                "eth2": {
                                    "authentication": {
                                        "md5": {"key-id": {"1": {"md5-key": "k1"}, "2": {"md5-key": "k2"}}}
                                    }
                                },
                            },
                            "area": {
                                "0": {
                                    "virtual-link": {
                                        "1.1.1.1": {"authentication": {"plaintext-password": "vl-pw"}},
                                        "2.2.2.2": {
                                            "authentication": {"md5": {"key-id": {"5": {"md5-key": "vl-k5"}}}}
                                        },
                                    }
                                }
                            },
                        },
                    },
                    "service": {
                        "dhcp-server": {
                            "dynamic-dns-update": {
                                "send-updates": "enable",
                                "tsig-key": {
                                    "K1": {"algorithm": "hmac-sha256", "secret": "c2VjcmV0"},
                                },
                            },
                            "shared-network-name": {
                                "LAN": {
                                    "description": "lan",
                                    "disable": {},
                                    "subnet": {
                                        "10.1.0.0/24": {
                                            "option": {"default-router": "10.1.0.1"},
                                            "range": {"r1": {"start": "10.1.0.10", "stop": "10.1.0.20"}},
                                            "static-mapping": {"h1": {"ip-address": "10.1.0.5", "mac": "00:11:22:33:44:55"}},
                                        }
                                    },
                                }
                            },
                        }
                    },
                }
            }
        }
    }


SECRETS = ("nbr-pw", "pg-pw", "area-md5", "dom-pw", "if-pw", "if-md5", "ospf-pw", "k1", "k2", "vl-pw", "vl-k5", "c2VjcmV0")


def test_raw_configs_mask_every_secret_leaf():
    import json

    tree = _secret_tree()
    before = json.dumps(tree, sort_keys=True)
    for version in ("1.4", "1.5"):
        inst = get_vrf_mapper(version).parse_config(tree)["instances"][0]
        dumped = json.dumps(inst)
        for secret in SECRETS:
            assert secret not in dumped, (version, secret)

        bgp = inst["bgp"]["raw_config"]
        assert bgp["neighbor"]["192.0.2.2"] == {"password": "***", "remote-as": "65001"}
        assert bgp["peer-group"]["PG"]["password"] == "***"
        isis = inst["isis"]["raw_config"]
        assert isis["area-password"] == {"md5": "***"}
        assert isis["domain-password"] == {"plaintext-password": "***"}
        assert isis["interface"]["eth1"]["password"] == {"plaintext-password": "***"}
        assert isis["interface"]["eth2"]["password"] == {"md5": "***"}
        assert isis["interface"]["eth3"] == {}
        ospf = inst["ospf"]["raw_config"]
        assert ospf["interface"]["eth1"]["authentication"] == {"plaintext-password": "***"}
        assert ospf["interface"]["eth2"]["authentication"]["md5"]["key-id"] == {
            "1": {"md5-key": "***"},
            "2": {"md5-key": "***"},
        }
        links = ospf["area"]["0"]["virtual-link"]
        assert links["1.1.1.1"]["authentication"] == {"plaintext-password": "***"}
        assert links["2.2.2.2"]["authentication"]["md5"]["key-id"] == {"5": {"md5-key": "***"}}
        ddns = inst["dhcp"]["raw_config"]["dynamic-dns-update"]
        assert ddns["tsig-key"] == {"K1": {"algorithm": "hmac-sha256", "secret": "***"}}
        assert ddns["send-updates"] == "enable"
        assert inst["dhcp"]["ddns"]["tsig_keys"] == [{"name": "K1", "algorithm": "hmac-sha256", "secret": "***"}]
    # Masking copies; the cached device tree keeps its values.
    assert json.dumps(tree, sort_keys=True) == before


def test_dhcp_summary_comes_from_global_read_model():
    from vyos_mappers.dhcp_server.dhcp_server_versions import get_dhcp_server_mapper

    tree = _secret_tree()
    service = tree["vrf"]["name"]["BLUE"]["service"]
    inst = get_vrf_mapper("1.5").parse_config(tree)["instances"][0]
    dhcp = inst["dhcp"]
    assert dhcp["configured"] is True
    assert dhcp["disabled"] is False
    assert dhcp["shared_networks"] == [
        {
            "name": "LAN",
            "description": "lan",
            "disabled": True,
            "subnets": [
                {"prefix": "10.1.0.0/24", "default_router": "10.1.0.1", "ranges": 1, "static_mappings": 1}
            ],
        }
    ]
    glob = get_dhcp_server_mapper("1.5").parse_config({"service": service})
    assert [n["name"] for n in glob["shared_networks"]] == ["LAN"]
    assert dhcp["ddns"] == glob["ddns"]
    assert dhcp["ddns"]["present"] is True and dhcp["ddns"]["send_updates"] == "enable"


def test_bare_protocol_and_service_roots_are_present():
    tree = {
        "vrf": {
            "name": {
                "BLUE": {
                    "protocols": {"ospf": {}, "ospfv3": None, "isis": {}, "bgp": {}, "rpki": {}, "failover": {}},
                    "service": {"dhcpv6-server": {}},
                }
            }
        }
    }
    for version in ("1.4", "1.5"):
        inst = get_vrf_mapper(version).parse_config(tree)["instances"][0]
        for key in ("ospf", "ospfv3", "isis", "bgp", "rpki", "failover"):
            assert inst[key]["configured"] is True, (version, key)
            assert inst[key]["raw_config"] == {}, (version, key)
        assert inst["failover"]["config"] == {"routes": []}
        assert inst["rpki"]["config"]["configured"] is True
        assert inst["dhcpv6"]["configured"] is True
        assert inst["dhcpv6"]["shared_networks"] == []
    absent = {"vrf": {"name": {"BLUE": {"protocols": {}, "service": {}}}}}
    inst = get_vrf_mapper("1.5").parse_config(absent)["instances"][0]
    for key in ("dhcp", "dhcpv6"):
        assert inst[key] is None, key
    # Every shared protocol keeps one shape: the screen needs the empty read
    # model to configure the protocol.
    for key in ("ospf", "ospfv3", "isis", "bgp", "rpki", "failover"):
        assert inst[key]["configured"] is False, key
        assert inst[key]["raw_config"] is None, key
    assert inst["bgp"]["config"]["neighbors"] == []
    assert inst["failover"]["config"] == {"routes": []}
    assert inst["rpki"]["config"]["configured"] is False
    assert inst["rpki"]["config"]["cache_servers"] == []
    assert inst["ospf"]["config"]["configured"] is False
    assert inst["ospf"]["config"]["areas"] == []
    from routers.vrf.vrf import VrfInstance

    ospfv3 = VrfInstance(**inst).ospfv3.config
    assert ospfv3.configured is False
    assert ospfv3.areas == []


def test_bare_vrf_dhcp_server_is_configured():
    tree = {"vrf": {"name": {"BLUE": {"service": {"dhcp-server": {"disable": {}}}}}}}
    dhcp = get_vrf_mapper("1.5").parse_config(tree)["instances"][0]["dhcp"]
    assert dhcp == {
        "configured": True, "disabled": True, "shared_networks": [], "ddns": {"present": False}, "raw_config": {"disable": {}},
    }
    tree = {"vrf": {"name": {"BLUE": {"service": {"dhcp-server": None}}}}}
    dhcp = get_vrf_mapper("1.5").parse_config(tree)["instances"][0]["dhcp"]
    assert dhcp["configured"] is True and dhcp["raw_config"] == {}


def test_get_config_response_masks_secrets(monkeypatch):
    tree = _secret_tree()

    async def allow(*_args, **_kwargs):
        return None

    class SecretService:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            return tree

    monkeypatch.setattr("routers.vrf.vrf.require_read_permission", allow)
    monkeypatch.setattr("routers.vrf.vrf.get_session_vyos_service", lambda _req: SecretService())

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.vrf.vrf import router

    app = FastAPI()
    app.include_router(router)
    response = TestClient(app).get("/vyos/vrf/config")
    assert response.status_code == 200, response.text
    for secret in SECRETS:
        assert secret not in response.text, secret
    inst = response.json()["instances"][0]
    assert inst["dhcp"]["raw_config"]["dynamic-dns-update"]["tsig-key"]["K1"]["secret"] == "***"
    assert inst["dhcp"]["shared_networks"][0]["subnets"][0]["static_mappings"] == 1


def _failover_tree():
    """Every 1.5 failover leaf (VRF failover exists only on the 1.5 lab)."""
    target = {"192.0.2.10": {"interface": "eth1", "vrf": "BLUE"}, "192.0.2.11": {}}
    return {
        "route": {
            "198.51.100.0/24": {
                "next-hop": {
                    "192.0.2.1": {
                        "check": {
                            "policy": "any-available",
                            "port": "443",
                            "target": target,
                            "timeout": "5",
                            "type": "tcp",
                        },
                        "interface": "eth1",
                        "metric": "10",
                        "onlink": {},
                    },
                    "192.0.2.2": {"interface": "eth2"},
                },
                "dhcp-interface": {"eth3": {"check": {"target": target, "type": "icmp"}, "metric": "20"}},
            }
        }
    }


def _vrf_config(tree):
    """The GET /vyos/vrf/config response the router builds from ``tree``."""
    from routers.vrf.vrf import VrfConfig

    return VrfConfig(**get_vrf_mapper("1.5").parse_config(tree)).model_dump()["instances"][0]


def test_vrf_failover_uses_the_global_failover_parse():
    """``vrf name <vrf> protocols failover`` is read by the global walk plus the raw tree (#1660)."""
    failover = _failover_tree()
    tree = {"vrf": {"name": {"BLUE": {"protocols": {"failover": failover}}}}}
    inst = get_vrf_mapper("1.5").parse_config(tree)["instances"][0]
    glob = get_failover_mapper("1.5").parse_config({"protocols": {"failover": failover}})
    assert inst["failover"] == {"configured": True, "raw_config": failover, "config": glob}
    hops = inst["failover"]["config"]["routes"][0]["next_hops"]
    # A next-hop without a check has the empty check, as the global page reads it.
    assert hops[1]["check"] == {"policy": None, "port": None, "targets": [], "timeout": None, "type": None}
    assert (hops[0]["check"]["port"], hops[0]["metric"], hops[0]["onlink"]) == (443, 10, True)
    assert hops[0]["check"]["targets"][0] == {"address": "192.0.2.10", "interface": "eth1", "vrf": "BLUE"}
    dhcp = inst["failover"]["config"]["routes"][0]["dhcp_interfaces"]
    assert [(d["name"], d["metric"], d["check"]["type"]) for d in dhcp] == [("eth3", 20, "icmp")]
    assert _vrf_config(tree)["failover"] == inst["failover"]


def test_vrf_rpki_uses_the_global_rpki_parse():
    """``vrf name <vrf> protocols rpki`` is read by the global walk, keyed by cache name."""
    rpki = {
        "cache": {
            "192.0.2.5": {
                "port": "3323",
                "preference": "1",
                "source-address": "192.0.2.1",
                "ssh": {"key": "RPKI-KEY", "username": "rpki"},
            },
            "rpki.example.net": {"port": "8282", "preference": "2"},
        },
        "expire-interval": "7200",
        "polling-period": "300",
        "retry-interval": "600",
    }
    tree = {"vrf": {"name": {"BLUE": {"protocols": {"rpki": rpki}}}}}
    inst = get_vrf_mapper("1.5").parse_config(tree)["instances"][0]
    glob = get_rpki_mapper("1.5").parse_config({"protocols": {"rpki": rpki}})
    assert inst["rpki"] == {"configured": True, "raw_config": rpki, "config": glob}
    parsed = inst["rpki"]["config"]
    assert parsed["cache_servers"] == [
        {
            "address": "192.0.2.5",
            "port": 3323,
            "preference": 1,
            "source_address": "192.0.2.1",
            "ssh": {"key": "RPKI-KEY", "username": "rpki"},
        },
        {"address": "rpki.example.net", "port": 8282, "preference": 2, "source_address": None, "ssh": None},
    ]
    assert (parsed["expire_interval"], parsed["polling_period"], parsed["retry_interval"]) == (
        7200,
        300,
        600,
    )
    assert _vrf_config(tree)["rpki"] == inst["rpki"]
    bare = {"vrf": {"name": {"BLUE": {"protocols": {"rpki": None}}}}}
    assert _vrf_config(bare)["rpki"] == {
        "configured": True,
        "raw_config": {},
        "config": {
            "configured": True,
            "cache_servers": [],
            "expire_interval": None,
            "polling_period": None,
            "retry_interval": None,
        },
    }


def test_vrf_dhcpv6_uses_the_global_dhcpv6_parse():
    """``vrf name <vrf> service dhcpv6-server`` is summarised from the global walk."""
    dhcpv6 = {
        "disable": {},
        "shared-network-name": {
            "LAN6": {
                "description": "lan",
                "disable": {},
                "subnet": {
                    "2001:db8::/64": {
                        "subnet-id": "1",
                        "range": {"1": {"start": "2001:db8::100", "stop": "2001:db8::1ff"}, "2": {"prefix": "2001:db8::/80"}},
                        "static-mapping": {"H1": {"duid": "00:01:00:01", "ipv6-address": "2001:db8::5"}},
                    },
                    "2001:db8:1::/64": {"subnet-id": "2"},
                },
            }
        },
    }
    tree = {"vrf": {"name": {"BLUE": {"service": {"dhcpv6-server": dhcpv6}}}}}
    expected = {
        "configured": True,
        "disabled": True,
        "shared_networks": [
            {
                "name": "LAN6",
                "description": "lan",
                "disabled": True,
                "subnets": [
                    {"prefix": "2001:db8::/64", "ranges": 2, "static_mappings": 1},
                    {"prefix": "2001:db8:1::/64", "ranges": 0, "static_mappings": 0},
                ],
            }
        ],
        "raw_config": dhcpv6,
    }
    assert get_vrf_mapper("1.5").parse_config(tree)["instances"][0]["dhcpv6"] == expected
    assert _vrf_config(tree)["dhcpv6"] == expected


def test_instances_list_their_member_interfaces():
    """A VRF routing protocol takes only interfaces bound to the VRF, so each
    instance names its members, sub-interfaces as the kernel names them."""
    tree = {
        "interfaces": {
            "ethernet": {
                "eth1": {"vrf": "BLUE"},
                "eth2": {
                    "vif": {"10": {"vrf": "BLUE"}, "20": {}},
                    "vif-s": {"100": {"vrf": "RED", "vif-c": {"200": {"vrf": "BLUE"}}}},
                },
                "eth3": {},
            },
            "dummy": {"dum0": {"vrf": "RED"}, "dum1": None},
            "loopback": {"lo": {}},
        },
        "vrf": {"name": {"BLUE": {"table": "100"}, "RED": {"table": "200"}, "GREEN": {"table": "300"}}},
    }
    for version in ("1.4", "1.5"):
        instances = {i["name"]: i for i in get_vrf_mapper(version).parse_config(tree)["instances"]}
        assert instances["BLUE"]["interfaces"] == ["eth1", "eth2.10", "eth2.100.200"]
        assert instances["RED"]["interfaces"] == ["dum0", "eth2.100"]
        assert instances["GREEN"]["interfaces"] == []
    assert _vrf_config(tree)["interfaces"] == ["eth1", "eth2.10", "eth2.100.200"]


def _ospfv3_tree():
    """Every OSPFv3 leaf of the lab template tree, below a VRF."""
    return {
        "vrf": {
            "name": {
                "BLUE": {
                    "table": "100",
                    "protocols": {
                        "ospfv3": {
                            "parameters": {"router-id": "192.0.2.1"},
                            "area": {
                                "0.0.0.1": {
                                    "area-type": {"stub": {"no-summary": {}}},
                                    "range": {
                                        "2001:db8:10::/48": {"advertise": {}},
                                        "2001:db8:11::/48": {"not-advertise": {}},
                                    },
                                    "export-list": "AL6-OUT",
                                    "import-list": "AL6-IN",
                                },
                                "0.0.0.2": {
                                    "area-type": {
                                        "nssa": {"no-summary": {}, "default-information-originate": {}}
                                    }
                                },
                            },
                            "interface": {
                                "dum1": {
                                    "area": "0.0.0.0",
                                    "cost": "10",
                                    "priority": "5",
                                    "hello-interval": "5",
                                    "dead-interval": "20",
                                    "retransmit-interval": "6",
                                    "transmit-delay": "2",
                                    "network": "point-to-point",
                                    "passive": {},
                                    "bfd": {"profile": "BFD1"},
                                    "mtu-ignore": {},
                                    "ifmtu": "1400",
                                    "instance-id": "3",
                                }
                            },
                            "redistribute": {
                                "connected": {"metric": "20", "metric-type": "1", "route-map": "RM1"},
                                "static": {},
                            },
                            "default-information": {
                                "originate": {
                                    "always": {},
                                    "metric": "30",
                                    "metric-type": "1",
                                    "route-map": "RM1",
                                }
                            },
                            "distance": {
                                "global": "100",
                                "ospfv3": {"external": "110", "inter-area": "111", "intra-area": "112"},
                            },
                            "auto-cost": {"reference-bandwidth": "1000"},
                            "log-adjacency-changes": {"detail": {}},
                            "graceful-restart": {
                                "grace-period": "120",
                                "helper": {
                                    "enable": {"router-id": ["192.0.2.2", "192.0.2.3"]},
                                    "lsa-check-disable": {},
                                    "planned-only": {},
                                    "supported-grace-time": "300",
                                },
                            },
                        }
                    },
                }
            }
        }
    }


def test_vrf_ospfv3_is_the_global_read_model():
    """The VRF OSPFv3 tree parses through the global read model into the VRF response."""
    from routers.ospfv3.ospfv3 import Ospfv3Config
    from routers.vrf.vrf import VrfInstance
    from vyos_mappers.ospfv3.ospfv3 import Ospfv3Mapper

    tree = _ospfv3_tree()
    raw = tree["vrf"]["name"]["BLUE"]["protocols"]["ospfv3"]
    for version in ("1.4", "1.5"):
        inst = get_vrf_mapper(version).parse_config(tree)["instances"][0]
        ospfv3 = inst["ospfv3"]
        assert ospfv3["configured"] is True
        assert ospfv3["raw_config"] == raw
        glob = Ospfv3Mapper(version).parse_config({"protocols": {"ospfv3": raw}})
        assert ospfv3["config"] == glob
        model = VrfInstance(**inst).ospfv3
        assert model.config == Ospfv3Config(**glob)
        config = model.config
        assert config.configured is True
        assert config.parameters.router_id == "192.0.2.1"
        assert [area.area_id for area in config.areas] == ["0.0.0.1", "0.0.0.2", "0.0.0.0"]
        assert [iface.name for iface in config.interfaces] == ["dum1"]
        assert config.interfaces[0].bfd_profile == "BFD1"
        assert [entry.protocol for entry in config.redistribute] == ["connected", "static"]
        assert config.default_information.enabled is True
        assert config.default_information.route_map == "RM1"
        assert config.distance.ospfv3.inter_area == 111
        assert config.graceful_restart.helper.router_ids == ["192.0.2.2", "192.0.2.3"]
        assert config.log_adjacency_changes_detail is True
        assert config.auto_cost_reference_bandwidth == 1000
