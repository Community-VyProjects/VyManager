"""NTP GET /config parse lives on the mapper (issue #966).

Trees follow the lab node.def shapes: ``interface`` and ``source-interface``
are single values, ``source-address`` is multi, ``ptp`` and ``timestamp``
are plain nodes that can be bare, and a ``timestamp interface`` tag may
carry no receive-filter.
"""

from vyos_mappers.ntp.ntp import NTPMapper
from vyos_mappers.ntp.ntp_versions import get_ntp_mapper


def _tree():
    return {
        "service": {
            "ntp": {
                "allow-client": {"address": ["10.2.0.0/24", "10.1.0.0/24"]},
                "interface": "eth1",
                "leap-second": "smear",
                "listen-address": "192.0.2.1",
                "local-stratum": "10",
                "ptp": {"port": "320"},
                "server": {
                    "pool.ntp.org": {"pool": {}, "prefer": {}},
                    "time.example": None,
                    "nts.example": {"nts": {}, "noselect": {}},
                    "ptp.example": {"ptp": {}, "interleave": {}},
                },
                "source-address": ["192.0.2.9", "2001:db8::9"],
                "source-interface": "eth0",
                "timestamp": {
                    "interface": {
                        "eth2": {"receive-filter": "all"},
                        "eth0": "skip-me",
                        "eth1": {},
                        "eth3": {"receive-filter": "ptp"},
                    }
                },
                "vrf": "mgmt",
            }
        }
    }


def _empty():
    return {
        "configured": False,
        "allow_clients": [],
        "interface": None,
        "leap_second": None,
        "listen_addresses": [],
        "local_stratum": None,
        "ptp": False,
        "ptp_port": None,
        "servers": [],
        "source_addresses": [],
        "source_interface": None,
        "timestamp": False,
        "timestamp_interfaces": [],
        "vrf": None,
    }


def test_parse_config_is_on_the_subclass_instance():
    mapper = get_ntp_mapper("1.4")
    assert isinstance(mapper, NTPMapper)
    assert "parse_config" in NTPMapper.__dict__
    assert "__getattr__" not in type(mapper).__dict__
    assert mapper.version == "1.4"
    assert get_ntp_mapper("1.5").version == "1.5"


def test_every_leaf_parses():
    parsed = get_ntp_mapper("1.5").parse_config(_tree())
    assert type(parsed) is dict
    assert set(parsed) == set(_empty())
    assert parsed["configured"] is True
    assert parsed["allow_clients"] == ["10.1.0.0/24", "10.2.0.0/24"]
    assert parsed["interface"] == "eth1"
    assert parsed["leap_second"] == "smear"
    assert parsed["listen_addresses"] == ["192.0.2.1"]
    assert parsed["local_stratum"] == "10"
    assert parsed["ptp"] is True
    assert parsed["ptp_port"] == "320"
    assert parsed["source_addresses"] == ["192.0.2.9", "2001:db8::9"]
    assert parsed["source_interface"] == "eth0"
    assert parsed["vrf"] == "mgmt"
    by_name = {server["name"]: server for server in parsed["servers"]}
    assert list(by_name) == ["nts.example", "pool.ntp.org", "ptp.example", "time.example"]
    assert by_name["pool.ntp.org"]["pool"] is True
    assert by_name["pool.ntp.org"]["prefer"] is True
    assert by_name["pool.ntp.org"]["noselect"] is False
    assert by_name["nts.example"]["nts"] is True
    assert by_name["nts.example"]["noselect"] is True
    assert by_name["ptp.example"]["ptp"] is True
    assert by_name["ptp.example"]["interleave"] is True
    assert by_name["time.example"] == {
        "name": "time.example",
        "interleave": False,
        "noselect": False,
        "nts": False,
        "pool": False,
        "prefer": False,
        "ptp": False,
    }
    assert parsed["timestamp"] is True
    assert parsed["timestamp_interfaces"] == [
        {"interface": "eth0", "receive_filter": None},
        {"interface": "eth1", "receive_filter": None},
        {"interface": "eth2", "receive_filter": "all"},
        {"interface": "eth3", "receive_filter": "ptp"},
    ]
    assert get_ntp_mapper("1.4").parse_config(_tree()) == parsed


def test_multi_leaves_accept_string_and_list():
    tree = {"service": {"ntp": {"source-address": "192.0.2.9", "listen-address": ["b", "a"]}}}
    parsed = get_ntp_mapper("1.5").parse_config(tree)
    assert parsed["source_addresses"] == ["192.0.2.9"]
    assert parsed["listen_addresses"] == ["a", "b"]


def test_empty_tree():
    assert get_ntp_mapper("1.4").parse_config({}) == _empty()
    assert get_ntp_mapper("1.5").parse_config({"service": {}}) == _empty()


def test_bare_nodes_are_present():
    """A bare `service ntp {}`, `ptp {}` or `timestamp {}` still exists."""
    assert get_ntp_mapper("1.5").parse_config({"service": {"ntp": {}}}) == {
        **_empty(),
        "configured": True,
    }
    parsed = get_ntp_mapper("1.5").parse_config(
        {"service": {"ntp": {"ptp": {}, "timestamp": {}}}}
    )
    assert parsed["configured"] is True
    assert parsed["ptp"] is True
    assert parsed["ptp_port"] is None
    assert parsed["timestamp"] is True
    assert parsed["timestamp_interfaces"] == []


def test_get_config_returns_mapper_parse(monkeypatch):
    tree = _tree()
    expected = get_ntp_mapper("1.5").parse_config(tree)

    async def allow(*_args, **_kwargs):
        return None

    class FakeService:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            return tree

    monkeypatch.setattr("routers.ntp.ntp.require_read_permission", allow)
    monkeypatch.setattr(
        "routers.ntp.ntp.get_session_vyos_service",
        lambda _req: FakeService(),
    )

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.ntp.ntp import router

    app = FastAPI()
    app.include_router(router)
    response = TestClient(app).get("/vyos/ntp/config")
    assert response.status_code == 200, response.text
    assert response.json() == expected
