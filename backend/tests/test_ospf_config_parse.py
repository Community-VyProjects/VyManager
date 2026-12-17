"""OSPF GET /config parse lives on the mapper (issue #966)."""

from vyos_mappers.ospf.ospf_versions import get_ospf_mapper


def _tree():
    return {
        "protocols": {
            "ospf": {
                "parameters": {"router-id": "1.1.1.1", "opaque-lsa": {}},
                "area": {
                    "0": {
                        "area-type": {
                            "nssa": {"no-summary": {}, "default-cost": "20", "translate": "always"}
                        },
                        "network": {"10.0.0.0/24": {}},
                        "range": {"10.0.0.0/16": {"cost": "10", "not-advertise": {}}},
                        "virtual-link": {
                            "192.0.2.1": {
                                "retransmit-window": "8",
                                "hello-interval": "5",
                                "authentication": {"md5": {"key-id": {"2": {"md5-key": "vlsecret"}}}},
                            }
                        },
                        "authentication": "md5",
                    }
                },
                "interface": {
                    "eth0": {
                        "area": "1",
                        "cost": "10",
                        "ldp-sync": {"disable": {}, "holddown": "5"},
                        "retransmit-window": "5",
                        "authentication": {
                            "md5": {"key-id": {"1": {"md5-key": "secret"}}},
                            "plaintext-password": "pw",
                        },
                        "passive": {"disable": {}},
                        "bfd": {"profile": "P1"},
                    },
                    "eth1": {"area": "0"},
                },
                "redistribute": {
                    "connected": {"metric": "10", "metric-type": "2", "route-map": "RM"},
                    "table": {"100": {"metric": "5", "route-map": "T"}},
                },
                "default-information": {
                    "originate": {
                        "always": {},
                        "metric": "20",
                        "metric-type": "2",
                        "route-map": "DEF",
                    }
                },
                "distance": {
                    "global": "110",
                    "ospf": {"external": "120", "inter-area": "110", "intra-area": "100"},
                },
                "timers": {
                    "throttle": {
                        "spf": {
                            "delay": "200",
                            "initial-holdtime": "400",
                            "max-holdtime": "10000",
                        }
                    }
                },
                "max-metric": {"router-lsa": {"administrative": {}, "on-startup": "60"}},
                "graceful-restart": {
                    "grace-period": "120",
                    "helper": {
                        "enable": {"router-id": ["192.0.2.1", "192.0.2.2"]},
                        "planned-only": {},
                    },
                },
                "neighbor": {"192.0.2.9": {"poll-interval": "30", "priority": "1"}},
                "access-list": {"10": {"export": ["bgp", "static"]}, "20": {"export": "rip"}},
                "default-metric": "30",
                "mpls-te": {"enable": {}, "router-address": "192.0.2.1"},
                "summary-address": {"10.1.0.0/16": {"no-advertise": {}, "tag": "7"}},
                "segment-routing": {
                    "global-block": {
                        "low-label-value": "16000",
                        "high-label-value": "23999",
                    },
                    "maximum-label-depth": "3",
                    "prefix": {"10.0.0.1/32": {"index": {"value": "5", "explicit-null": {}}}},
                },
                "auto-cost": {"reference-bandwidth": "100000"},
                "log-adjacency-changes": {"detail": {}},
                "passive-interface": "default",
                "maximum-paths": "4",
                "ldp-sync": {"holddown": "15"},
                "refresh": {"timers": "10"},
                "aggregation": {"timer": "5"},
                "capability": {"opaque": {}},
            }
        }
    }


def test_empty_tree_leaves_absent_flags_unset():
    absent = get_ospf_mapper("1.5").parse_config({})
    # The same shape as a configured tree, so a host (a VRF) can show the screen empty.
    assert absent["configured"] is False
    assert absent["areas"] == [] and absent["interfaces"] == [] and absent["redistribute"] == []
    assert absent["ldp_sync"] is False and absent["log_adjacency_changes"] is False
    assert set(absent) == set(get_ospf_mapper("1.5").parse_config(_tree()))
    empty_node = get_ospf_mapper("1.4").parse_config({"protocols": {"ospf": {}}})
    assert empty_node["configured"] is True
    assert empty_node["areas"] == [] and empty_node["interfaces"] == []
    assert empty_node["log_adjacency_changes"] is False


def test_present_node_without_log_flag_is_false():
    parsed = get_ospf_mapper("1.5").parse_config(
        {"protocols": {"ospf": {"parameters": {"router-id": "1.1.1.1"}}}}
    )
    assert parsed["log_adjacency_changes"] is False
    assert parsed["parameters"]["router_id"] == "1.1.1.1"
    assert parsed["configured"] is True


def test_configured_flag_reaches_the_response_model():
    from routers.ospf.ospf import OspfConfig

    assert OspfConfig(**get_ospf_mapper("1.5").parse_config({})).configured is False
    tree = {"protocols": {"ospf": {"parameters": {"router-id": "1.1.1.1"}}}}
    assert OspfConfig(**get_ospf_mapper("1.5").parse_config(tree)).configured is True


def test_parse_nested_ospf_config():
    parsed_15 = get_ospf_mapper("1.5").parse_config(_tree())
    parsed_14 = get_ospf_mapper("1.4").parse_config(_tree())
    assert parsed_14 == parsed_15
    parsed = parsed_15
    assert parsed["parameters"]["router_id"] == "1.1.1.1"
    assert parsed["parameters"]["opaque_lsa"] is True
    area0 = next(area for area in parsed["areas"] if area["area_id"] == "0")
    assert area0["area_type"] == "nssa"
    assert area0["area_type_no_summary"] is True
    assert area0["area_type_default_cost"] == 20
    assert area0["networks"] == ["10.0.0.0/24"]
    assert area0["ranges"][0]["cost"] == 10
    assert area0["virtual_links"][0]["retransmit_window"] == 8
    synthesized = next(area for area in parsed["areas"] if area["area_id"] == "1")
    assert synthesized == {"area_id": "1", "configured": False}
    assert area0["configured"] is True
    eth0 = next(iface for iface in parsed["interfaces"] if iface["name"] == "eth0")
    assert eth0["cost"] == 10
    assert eth0["ldp_sync"] is True
    assert eth0["ldp_sync_disable"] is True
    assert eth0["ldp_sync_holddown"] == 5
    assert eth0["passive"] is False
    assert eth0["passive_disable"] is True
    assert eth0["authentication"] == {
        "md5_key_ids": {"1": "***"},
        "plaintext_password": "***",
        "null": False,
    }
    assert eth0["bfd"] is True
    assert eth0["bfd_profile"] == "P1"
    assert area0["area_type_translate"] == "always"
    assert area0["virtual_links"][0]["authentication"] == {
        "md5_key_ids": {"2": "***"},
        "plaintext_password": None,
        "null": False,
    }
    assert parsed["access_lists"] == [
        {"acl": "10", "export": ["bgp", "static"]},
        {"acl": "20", "export": ["rip"]},
    ]
    assert parsed["default_metric"] == 30
    tables = [item for item in parsed["redistribute"] if item["protocol"] == "table"]
    assert tables[0]["table"] == "100"
    assert tables[0]["metric"] == "5"
    assert parsed["default_information"]["enabled"] is True
    assert parsed["default_information"]["metric"] == 20
    assert parsed["distance"]["ospf"]["external"] == 120
    assert parsed["timers_throttle_spf"]["delay"] == 200
    assert parsed["max_metric_router_lsa"]["administrative"] is True
    assert parsed["max_metric_router_lsa"]["on_startup"] == 60
    assert parsed["graceful_restart"]["helper"]["router_ids"] == [
        "192.0.2.1",
        "192.0.2.2",
    ]
    assert parsed["neighbors"][0]["poll_interval"] == 30
    assert parsed["mpls_te"]["enable"] is True
    assert parsed["summary_addresses"][0]["tag"] == 7
    assert parsed["segment_routing"]["global_block_low"] == 16000
    assert parsed["auto_cost_reference_bandwidth"] == 100000
    assert parsed["log_adjacency_changes"] is True
    assert parsed["log_adjacency_changes_detail"] is True
    assert parsed["passive_interface_default"] is True
    assert parsed["maximum_paths"] == 4
    assert parsed["ldp_sync"] is True
    assert parsed["ldp_sync_holddown"] == 15
    assert parsed["refresh_timers"] == 10
    assert parsed["aggregation_timer"] == 5
    assert parsed["capability_opaque"] is True



def test_get_config_returns_mapper_parse(monkeypatch):
    tree = _tree()
    expected = get_ospf_mapper("1.5").parse_config(tree)

    async def allow(*_args, **_kwargs):
        return None

    class FakeService:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            return tree

    monkeypatch.setattr("routers.ospf.ospf.require_read_permission", allow)
    monkeypatch.setattr(
        "routers.ospf.ospf.get_session_vyos_service",
        lambda _req: FakeService(),
    )

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.ospf.ospf import router

    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    response = client.get("/vyos/ospf/config")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["parameters"]["router_id"] == expected["parameters"]["router_id"]
    assert body["log_adjacency_changes"] is True
    assert body["log_adjacency_changes_detail"] is True
    area_ids = {area["area_id"] for area in body["areas"]}
    assert area_ids == {"0", "1"}
    assert body["auto_cost_reference_bandwidth"] == 100000
    assert "secret" not in response.text
    assert "vlsecret" not in response.text
    assert '"pw"' not in response.text
    eth0 = next(iface for iface in body["interfaces"] if iface["name"] == "eth0")
    assert eth0["authentication"]["md5_key_ids"] == {"1": "***"}
    assert eth0["bfd_profile"] == "P1"
    assert body["access_lists"][0] == {"acl": "10", "export": ["bgp", "static"]}
    assert body["default_metric"] == 30
    area0 = next(area for area in body["areas"] if area["area_id"] == "0")
    assert area0["virtual_links"][0]["authentication"]["md5_key_ids"] == {"2": "***"}
    assert body["segment_routing"]["prefixes"] == [
        {"prefix": "10.0.0.1/32", "index_value": 5, "explicit_null": True, "no_php_flag": False}
    ]


def test_bare_graceful_restart_and_originate_parse_as_enabled():
    """Both bare nodes commit on 1.4 and 1.5 and come back as {}."""
    parsed = get_ospf_mapper("1.4").parse_config({
        "protocols": {"ospf": {"graceful-restart": {}, "default-information": {"originate": {}}}}
    })
    assert parsed["graceful_restart"]["enabled"] is True
    assert parsed["default_information"]["enabled"] is True
    assert parsed["default_information"]["always"] is False


def test_null_authentication_parses_by_key_membership():
    parsed = get_ospf_mapper("1.5").parse_config({
        "protocols": {"ospf": {"interface": {"eth0": {"authentication": {"null": {}}}}}}
    })
    assert parsed["interfaces"][0]["authentication"] == {
        "md5_key_ids": {},
        "plaintext_password": None,
        "null": True,
    }


def test_bare_ldp_sync_parses_by_key_membership():
    """A bare router-level `ldp-sync` node commits globally and comes back as {}."""
    from routers.ospf.ospf import OspfConfig

    parsed = get_ospf_mapper("1.4").parse_config({"protocols": {"ospf": {"ldp-sync": {}}}})
    assert parsed["ldp_sync"] is True
    assert parsed["ldp_sync_holddown"] is None
    assert OspfConfig(**parsed).ldp_sync is True
    assert get_ospf_mapper("1.4").parse_config({"protocols": {"ospf": {}}})["ldp_sync"] is False
