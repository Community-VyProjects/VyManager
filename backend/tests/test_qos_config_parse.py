"""QoS GET /config parse lives on the mapper and feeds the router models."""

from typing import cast

from routers.qos.qos import QoSConfig
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.qos.qos import QoSMapper


def _mapper(version: str) -> QoSMapper:
    return cast(QoSMapper, CommandMapperRegistry.get_mapper("qos", version))


def _match(with_ether: bool = True):
    rule = {
        "description": "web",
        "mark": "10",
        "vif": "20",
        "ip": {
            "destination": {"address": "192.0.2.0/24", "port": "443"},
            "source": {"address": "198.51.100.1", "port": "1024"},
            "dscp": "EF",
            "max-length": "1500",
            "protocol": "tcp",
            "tcp": {"ack": {}, "syn": {}},
        },
        "ipv6": {
            "destination": {"address": "2001:db8::/64", "port": "80"},
            "source": {"address": "2001:db8:1::/64", "port": "8080"},
            "dscp": "10",
            "max-length": "9000",
            "protocol": "udp",
            "tcp": {"syn": {}},
        },
    }
    if with_ether:
        rule["interface"] = "eth0"
        rule["ether"] = {
            "destination": "00:11:22:33:44:55",
            "source": "00:11:22:33:44:66",
            "protocol": "802.1Q",
        }
    return rule


def _curve():
    return {"d": "10", "m1": "10mbit", "m2": "20%"}


def _tree():
    return {
        "qos": {
            "interface": {
                "eth1": {"ingress": "LIM1", "egress": "CAKE1"},
                "eth0": {"egress": "SH1"},
            },
            "policy": {
                "cake": {
                    "CAKE1": {
                        "bandwidth": "100mbit",
                        "description": "home",
                        "rtt": "50",
                        "ack-filter": {"aggressive": {}},
                        "no-split-gso": {},
                        "flow-isolation": "src-host",
                        "flow-isolation-nat": {},
                    }
                },
                "drop-tail": {"DT1": {"description": "d", "queue-limit": "100"}},
                "fair-queue": {"FQ1": {"hash-interval": "10", "queue-limit": "64"}},
                "fq-codel": {
                    "FC1": {
                        "codel-quantum": "1514", "flows": "1024", "interval": "100",
                        "queue-limit": "10240", "target": "5",
                    }
                },
                "network-emulator": {
                    "NE1": {
                        "bandwidth": "10mbit", "corruption": "1", "delay": "20",
                        "duplicate": "2", "loss": "3", "queue-limit": "50", "reordering": "4",
                    }
                },
                "rate-control": {"RC1": {"bandwidth": "5mbit", "burst": "15k", "latency": "50"}},
                "limiter": {
                    "LIM1": {
                        "class": {
                            "5": {
                                "bandwidth": "1mbit", "burst": "15k", "description": "c5",
                                "exceed": "drop", "not-exceed": "ok", "mtu": "1500",
                                "priority": "3", "match": {"M1": _match()},
                            }
                        },
                        "default": {"bandwidth": "10mbit", "exceed": "pipe"},
                    }
                },
                "shaper": {
                    "SH1": {
                        "bandwidth": "1gbit",
                        "class": {
                            "20": {
                                "bandwidth": "50%", "ceiling": "80%", "set-dscp": "CS1",
                                "average-packet": "1024", "mark-probability": "10",
                                "maximum-threshold": "18", "minimum-threshold": "9",
                                "codel-quantum": "1514", "flows": "1024", "interval": "100",
                                "target": "5", "queue-limit": "100", "queue-type": "fq-codel",
                                "match": {"10": _match()},
                            },
                            "10": {"priority": "1", "match-group": ["TG1", "TG2"]},
                        },
                        "default": {"bandwidth": "10%", "priority": "7"},
                    }
                },
                "shaper-hfsc": {
                    "H1": {
                        "bandwidth": "auto",
                        "class": {"10": {"linkshare": _curve(), "realtime": _curve(), "upperlimit": _curve()}},
                        "default": {"linkshare": {"m2": "50%"}},
                    }
                },
                "round-robin": {
                    "RR1": {"class": {"3": {"quantum": "1514", "queue-type": "fair-queue"}}, "default": {"flows": "10"}}
                },
                "priority-queue": {"PQ1": {"class": {"1": {"queue-type": "drop-tail"}}}},
                "random-detect": {
                    "RD1": {
                        "bandwidth": "10mbit",
                        "precedence": {
                            "1": {
                                "average-packet": "1024", "mark-probability": "10",
                                "maximum-threshold": "18", "minimum-threshold": "9",
                                "queue-limit": "100",
                            },
                            "3": {},
                        },
                    }
                },
            },
            "traffic-match-group": {
                "TG1": {"description": "web", "match-group": "TG2", "match": {"1": _match(False)}},
                "TG2": {},
            },
        }
    }


def test_unconfigured_qos_is_the_same_shape():
    parsed = _mapper("1.5").parse_config({})
    assert parsed == {
        "configured": False,
        "interfaces": [],
        "policies": [],
        "traffic_match_groups": [],
    }
    assert _mapper("1.4.3").parse_config({"qos": "nope"})["policies"] == []


def test_bare_qos_root_is_configured():
    """Deleting the last child leaves `qos {}`, which still needs a delete."""
    parsed = _mapper("1.4.3").parse_config({"qos": {}})
    assert parsed["configured"] is True
    assert QoSConfig(**parsed).configured is True


def test_every_leaf_parses_into_the_router_model():
    config = QoSConfig(**_mapper("1.5").parse_config(_tree()))
    assert config.configured is True
    assert [i.name for i in config.interfaces] == ["eth0", "eth1"]
    assert config.interfaces[1].ingress == "LIM1"
    by_name = {p.name: p for p in config.policies}
    cake = by_name["CAKE1"]
    assert (cake.ack_filter, cake.no_split_gso) == ("aggressive", True)
    assert cake.flow_isolation_modes == ["src-host"]
    assert cake.flow_isolation_nat is True
    assert cake.rtt == "50"
    assert by_name["FQ1"].hash_interval == "10"
    assert by_name["NE1"].reordering == "4"
    assert by_name["RC1"].latency == "50"
    shaper = by_name["SH1"]
    assert [c.class_id for c in shaper.classes] == ["10", "20"]
    assert shaper.classes[0].match_groups == ["TG1", "TG2"]
    match = shaper.classes[1].matches[0]
    assert match.interface == "eth0"
    assert match.ether is not None and match.ether.protocol == "802.1Q"
    assert match.ip is not None and (match.ip.tcp_ack, match.ip.tcp_syn) == (True, True)
    assert match.ipv6 is not None and (match.ipv6.tcp_ack, match.ipv6.tcp_syn) == (False, True)
    assert match.ipv6.source_port == "8080"
    assert shaper.default is not None and shaper.default.priority == "7"
    hfsc = by_name["H1"].classes[0]
    assert hfsc.upperlimit is not None and hfsc.upperlimit.m2 == "20%"
    assert by_name["LIM1"].classes[0].not_exceed == "ok"
    assert [p.precedence for p in by_name["RD1"].precedences] == ["1", "3"]
    assert by_name["RD1"].precedences[0].average_packet == "1024"
    tmg = {g.name: g for g in config.traffic_match_groups}
    assert tmg["TG1"].match_groups == ["TG2"]
    assert tmg["TG1"].matches[0].ether is None
    assert tmg["TG2"].matches == []


def test_v14_cake_flow_isolation_children():
    """1.4 keeps every mode and nat as valueless children; several can be set."""
    tree = {"qos": {"policy": {"cake": {"C1": {"flow-isolation": {"host": {}, "flow": {}, "nat": {}}}}}}}
    cake = QoSConfig(**_mapper("1.4.3").parse_config(tree)).policies[0]
    assert cake.flow_isolation_modes == ["flow", "host"]
    assert cake.flow_isolation_nat is True
    bare = {"qos": {"policy": {"cake": {"C1": {"flow-isolation": {}}}}}}
    cake = QoSConfig(**_mapper("1.4.3").parse_config(bare)).policies[0]
    assert (cake.flow_isolation_modes, cake.flow_isolation_nat) == ([], False)


def test_classes_sort_numerically():
    tree = {"qos": {"policy": {"shaper": {"S1": {"class": {"10": {}, "2": {}, "3": {}}}}}}}
    policy = QoSConfig(**_mapper("1.4.3").parse_config(tree)).policies[0]
    assert [c.class_id for c in policy.classes] == ["2", "3", "10"]


def test_get_config_returns_mapper_parse(monkeypatch):
    tree = _tree()
    expected = QoSConfig(**_mapper("1.5").parse_config(tree)).model_dump()

    async def allow(*_args, **_kwargs):
        return None

    class FakeService:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            return tree

    monkeypatch.setattr("routers.qos.qos.require_read_permission", allow)
    monkeypatch.setattr("routers.qos.qos.get_session_vyos_service", lambda _req: FakeService())

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.qos.qos import router

    app = FastAPI()
    app.include_router(router)
    response = TestClient(app).get("/vyos/qos/config")
    assert response.status_code == 200, response.text
    assert response.json() == expected
