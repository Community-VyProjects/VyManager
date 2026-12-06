"""Salt Minion GET /config parse lives on the mapper (issue #966)."""

from vyos_mappers.salt_minion import SaltMinionMapper
from vyos_mappers.salt_minion.salt_minion_versions import get_salt_minion_mapper


def _tree():
    return {
        "service": {
            "salt-minion": {
                "hash": "sha256",
                "id": "edge-1",
                "interval": "30",
                "master-key": "abc",
                "master": ["10.0.0.2", "10.0.0.1"],
                "source-interface": "eth0",
            }
        }
    }


def _empty(configured):
    return {
        "configured": configured,
        "hash": None,
        "id": None,
        "interval": None,
        "master_key": None,
        "masters": [],
        "source_interface": None,
    }


def _parse(version, tree):
    return get_salt_minion_mapper(version).parse_config(tree)


def test_parse_config_is_on_the_shared_class():
    assert "parse_config" in SaltMinionMapper.__dict__
    assert get_salt_minion_mapper("1.4").version == "1.4"
    assert get_salt_minion_mapper("1.5").version == "1.5"


def test_masters_keep_device_order_and_interval_coerced():
    parsed = _parse("1.4", _tree())
    assert type(parsed) is dict
    assert parsed == {
        "configured": True,
        "hash": "sha256",
        "id": "edge-1",
        "interval": 30,
        "master_key": "abc",
        "masters": ["10.0.0.2", "10.0.0.1"],
        "source_interface": "eth0",
    }
    assert _parse("1.5", _tree()) == parsed


def test_invalid_interval_and_scalar_master():
    tree = {
        "service": {
            "salt-minion": {
                "interval": "nope",
                "master": {"10.2.0.1": {}, "10.1.0.1": {}},
            }
        }
    }
    parsed = _parse("1.4", tree)
    assert parsed["interval"] is None
    assert parsed["masters"] == ["10.2.0.1", "10.1.0.1"]
    scalar = _parse("1.4", {"service": {"salt-minion": {"master": "10.9.0.1"}}})
    assert scalar["masters"] == ["10.9.0.1"]


def test_absent_node_is_unconfigured():
    assert _parse("1.4", {}) == _empty(False)
    assert _parse("1.5", {"service": {}}) == _empty(False)


def test_bare_node_is_configured():
    """Deleting every leaf leaves `service salt-minion {}`, which still exists."""
    assert _parse("1.4", {"service": {"salt-minion": {}}}) == _empty(True)
