"""SLA GET /config parse lives on the shared mapper class."""

import inspect
from pathlib import Path

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.sla import SLAMapper


def _mapper(version: str) -> SLAMapper:
    mapper = CommandMapperRegistry.get_mapper("sla", version)
    assert isinstance(mapper, SLAMapper)
    return mapper


def _tree():
    return {
        "service": {
            "sla": {
                "owamp-server": {"port": "861"},
                "twamp-server": {"port": "not-a-port"},
            }
        }
    }


def _empty(configured: bool):
    return {
        "configured": configured,
        "owamp_server": {"enabled": False, "port": None},
        "twamp_server": {"enabled": False, "port": None},
    }


def test_registry_returns_the_shared_class():
    for version in ("1.4", "1.5", "2026.09.23-0027-rolling"):
        mapper = _mapper(version)
        assert type(mapper) is SLAMapper
        assert mapper.version == version
    assert "parse_config" in vars(SLAMapper)
    assert "__init__" not in vars(SLAMapper)


def test_no_version_package():
    package = Path(inspect.getfile(SLAMapper)).parent / "sla_versions"
    for name in ("__init__.py", "v1_4.py", "v1_5.py"):
        assert not (package / name).exists(), name


def test_servers_enabled_and_bad_port_dropped():
    parsed = _mapper("1.5").parse_config(_tree())
    assert type(parsed) is dict
    assert parsed["configured"] is True
    assert parsed["owamp_server"] == {"enabled": True, "port": 861}
    assert parsed["twamp_server"] == {"enabled": True, "port": None}
    assert _mapper("1.4").parse_config(_tree()) == parsed


def test_missing_server_stays_disabled_and_non_dict_enables():
    parsed = _mapper("1.4").parse_config({"service": {"sla": {"owamp-server": "on"}}})
    assert parsed["owamp_server"] == {"enabled": True, "port": None}
    assert parsed["twamp_server"] == {"enabled": False, "port": None}


def test_empty_tree():
    assert _mapper("1.4").parse_config({}) == _empty(False)
    assert _mapper("1.5").parse_config({"service": {}}) == _empty(False)
    # Removing the last server leaves a bare `service sla` on both labs; it
    # parses as {} and still counts as configured.
    assert _mapper("1.5").parse_config({"service": {"sla": {}}}) == _empty(True)


def test_bare_root_survives_the_response_model():
    from routers.sla.sla import SLAConfig

    parsed = _mapper("1.4").parse_config({"service": {"sla": {}}})
    assert SLAConfig(**parsed).model_dump() == _empty(True)
    parsed = _mapper("1.4").parse_config({"service": {}})
    assert SLAConfig(**parsed).model_dump() == _empty(False)
    parsed = _mapper("1.4").parse_config(_tree())
    assert SLAConfig(**parsed).model_dump() == parsed
