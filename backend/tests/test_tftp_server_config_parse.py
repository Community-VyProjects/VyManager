"""TFTP server GET /config parse lives on the shared mapper class."""

import inspect
from pathlib import Path

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.tftp_server import TFTPServerMapper


def _mapper(version: str) -> TFTPServerMapper:
    mapper = CommandMapperRegistry.get_mapper("tftp_server", version)
    assert isinstance(mapper, TFTPServerMapper)
    return mapper


def _tree():
    return {
        "service": {
            "tftp-server": {
                "directory": "/config/tftp",
                "allow-upload": {},
                "port": "69",
                "listen-address": {
                    "192.0.2.10": {"vrf": "mgmt"},
                    "192.0.2.1": None,
                },
            }
        }
    }


def _empty(configured: bool):
    return {
        "configured": configured,
        "directory": None,
        "allow_upload": False,
        "port": None,
        "listen_addresses": [],
    }


def test_registry_returns_the_shared_class():
    for version in ("1.4", "1.5", "2026.09.23-0027-rolling"):
        mapper = _mapper(version)
        assert type(mapper) is TFTPServerMapper
        assert mapper.version == version
    assert "parse_config" in vars(TFTPServerMapper)
    assert "__init__" not in vars(TFTPServerMapper)


def test_no_version_package():
    package = Path(inspect.getfile(TFTPServerMapper)).parent / "tftp_server_versions"
    for name in ("__init__.py", "v1_4.py", "v1_5.py"):
        assert not (package / name).exists(), name


def test_listen_addresses_sorted_with_optional_vrf():
    parsed = _mapper("1.5").parse_config(_tree())
    assert type(parsed) is dict
    assert parsed["configured"] is True
    assert parsed["directory"] == "/config/tftp"
    assert parsed["allow_upload"] is True
    assert parsed["port"] == "69"
    assert parsed["listen_addresses"] == [
        {"address": "192.0.2.1", "vrf": None},
        {"address": "192.0.2.10", "vrf": "mgmt"},
    ]
    assert _mapper("1.4").parse_config(_tree()) == parsed


def test_non_dict_listen_addresses_are_dropped():
    tree = {"service": {"tftp-server": {"listen-address": ["192.0.2.1"]}}}
    parsed = _mapper("1.4").parse_config(tree)
    assert parsed["listen_addresses"] == []
    assert parsed["allow_upload"] is False


def test_empty_tree():
    assert _mapper("1.4").parse_config({}) == _empty(False)
    assert _mapper("1.5").parse_config({"service": {}}) == _empty(False)
    # A present `service tftp-server` node is configured even when empty:
    # the page then offers the service delete that removes it.
    assert _mapper("1.5").parse_config({"service": {"tftp-server": {}}}) == _empty(True)
    assert _mapper("1.5").parse_config({"service": {"tftp-server": "nope"}}) == _empty(True)


def test_parse_survives_the_response_model():
    from routers.tftp_server.tftp_server import TFTPServerConfig

    for tree in (_tree(), {}, {"service": {"tftp-server": {}}}):
        parsed = _mapper("1.4").parse_config(tree)
        assert TFTPServerConfig(**parsed).model_dump() == parsed
