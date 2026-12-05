"""Event handler GET /config parse lives on the shared mapper class."""

import inspect
from pathlib import Path

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.event_handler import EventHandlerMapper


def _mapper(version: str) -> EventHandlerMapper:
    mapper = CommandMapperRegistry.get_mapper("event_handler", version)
    assert isinstance(mapper, EventHandlerMapper)
    return mapper


def _tree():
    return {
        "service": {
            "event-handler": {
                "event": {
                    "zeta": "not-a-dict",
                    "alpha": {
                        "filter": {
                            "pattern": "link down",
                            "syslog-identifier": "netlink",
                        },
                        "script": {
                            "path": "/config/scripts/notify.sh",
                            "arguments": "--now",
                            "environment": {
                                "zeta": {"value": "1"},
                                "alpha": {},
                                "beta": None,
                            },
                        },
                    },
                }
            }
        }
    }


def test_registry_returns_the_shared_class():
    for version in ("1.4", "1.5", "2026.09.23-0027-rolling"):
        mapper = _mapper(version)
        assert type(mapper) is EventHandlerMapper
        assert mapper.version == version
    assert "parse_config" in vars(EventHandlerMapper)
    assert "__init__" not in vars(EventHandlerMapper)


def test_no_version_package():
    package = Path(inspect.getfile(EventHandlerMapper)).parent / "event_handler_versions"
    for name in ("__init__.py", "v1_4.py", "v1_5.py"):
        assert not (package / name).exists(), name


def test_events_filter_and_environment():
    parsed = _mapper("1.5").parse_config(_tree())
    assert type(parsed) is dict
    assert parsed["configured"] is True
    assert [event["name"] for event in parsed["events"]] == ["alpha", "zeta"]
    alpha = parsed["events"][0]
    assert alpha["filter"] == {
        "pattern": "link down",
        "syslog_identifier": "netlink",
    }
    assert alpha["script"]["path"] == "/config/scripts/notify.sh"
    assert alpha["script"]["arguments"] == "--now"
    assert alpha["script"]["environment"] == [
        {"name": "alpha", "value": None},
        {"name": "beta", "value": None},
        {"name": "zeta", "value": "1"},
    ]
    zeta = parsed["events"][1]
    assert zeta["filter"] == {"pattern": None, "syslog_identifier": None}
    assert zeta["script"] == {"path": None, "arguments": None, "environment": []}
    assert _mapper("1.4").parse_config(_tree()) == parsed


def test_empty_tree():
    absent = {"configured": False, "events": []}
    bare = {"configured": True, "events": []}
    assert _mapper("1.4").parse_config({}) == absent
    assert _mapper("1.5").parse_config({"service": {}}) == absent
    # Deleting the last event leaves a bare `service event-handler` on the
    # device; it parses as {} and still counts as configured.
    assert _mapper("1.5").parse_config({"service": {"event-handler": {}}}) == bare
    assert (
        _mapper("1.5").parse_config(
            {"service": {"event-handler": {"event": ["x"]}}}
        )
        == bare
    )


def test_bare_root_survives_the_response_model():
    from routers.event_handler.event_handler import EventHandlerConfig

    parsed = _mapper("1.4").parse_config({"service": {"event-handler": {}}})
    assert EventHandlerConfig(**parsed).model_dump() == {"configured": True, "events": []}
    parsed = _mapper("1.4").parse_config({"service": {}})
    assert EventHandlerConfig(**parsed).model_dump() == {"configured": False, "events": []}



def test_get_config_returns_mapper_parse(monkeypatch):
    tree = _tree()
    expected = _mapper("1.5").parse_config(tree)

    async def allow(*_args, **_kwargs):
        return None

    class FakeService:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            return tree

    monkeypatch.setattr(
        "routers.event_handler.event_handler.require_read_permission", allow
    )
    monkeypatch.setattr(
        "routers.event_handler.event_handler.get_session_vyos_service",
        lambda _req: FakeService(),
    )

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.event_handler.event_handler import router

    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    response = client.get("/vyos/event-handler/config")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["configured"] is True
    assert body["events"][0]["name"] == expected["events"][0]["name"] == "alpha"
    assert body["events"][0]["filter"]["syslog_identifier"] == "netlink"
    assert body["events"][0]["script"]["environment"][2]["value"] == "1"
    assert body["events"][0]["script"]["environment"][1]["value"] is None
    assert body["events"][1]["script"]["environment"] == []
