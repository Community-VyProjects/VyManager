"""Golden paths and version gates for Salt Minion.

``service salt-minion`` exists only on VyOS 1.4. The 1.4 subclass holds the
paths; the shared class (returned on 1.5) has none, so every op raises.
"""

import inspect
import re
from pathlib import Path

import pytest

from routers.salt_minion.salt_minion import SaltMinionConfig
from tests.value_check_rows import check_padded_leaf_is_refused, number_refusal
from vyos_builders.salt_minion import SaltMinionBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.salt_minion import SaltMinionMapper, salt_minion_versions
from vyos_mappers.salt_minion.salt_minion import SALT_MINION_NODE
from vyos_mappers.salt_minion.salt_minion_versions import SaltMinionMapperV1_4


BASE = ["service", "salt-minion"]


CASES = [
    ("delete_salt_minion", (), "delete", BASE),
    ("set_hash", ("sha512",), "set", BASE + ["hash", "sha512"]),
    ("delete_hash", (), "delete", BASE + ["hash"]),
    ("set_id", ("edge-1",), "set", BASE + ["id", "edge-1"]),
    ("delete_id", (), "delete", BASE + ["id"]),
    ("set_interval", ("30",), "set", BASE + ["interval", "30"]),
    ("delete_interval", (), "delete", BASE + ["interval"]),
    (
        "set_master_key",
        ("https://salt.example.com/master.pub",),
        "set",
        BASE + ["master-key", "https://salt.example.com/master.pub"],
    ),
    ("delete_master_key", (), "delete", BASE + ["master-key"]),
    ("set_master", ("192.0.2.10",), "set", BASE + ["master", "192.0.2.10"]),
    ("delete_master", ("salt.example.com",), "delete", BASE + ["master", "salt.example.com"]),
    ("delete_all_masters", (), "delete", BASE + ["master"]),
    ("set_source_interface", ("eth0.10",), "set", BASE + ["source-interface", "eth0.10"]),
    ("delete_source_interface", (), "delete", BASE + ["source-interface"]),
]


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
def test_salt_minion_builder_paths_v1_4(method, args, op, expected_path):
    builder = SaltMinionBatchBuilder(version="1.4")
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


@pytest.mark.parametrize("version", ["1.5", "2026.09.23-0027-rolling"])
@pytest.mark.parametrize("method, args, op, expected_path", CASES)
def test_salt_minion_builder_rejects_1_5(version, method, args, op, expected_path):
    builder = SaltMinionBatchBuilder(version=version)
    with pytest.raises(ValueError, match="^Salt Minion is not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(SaltMinionBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in CASES}


def test_capabilities_follow_the_device():
    v14 = SaltMinionBatchBuilder(version="1.4").get_capabilities()
    v15 = SaltMinionBatchBuilder(version="1.5").get_capabilities()
    assert "version_info" not in v14
    for name, feature in v14["features"].items():
        assert feature["supported"] is True, name
    for name, feature in v15["features"].items():
        assert feature["supported"] is False, name
    assert v14["features"]["hash"]["values"] == [
        "md5", "sha1", "sha224", "sha256", "sha384", "sha512",
    ]
    assert v15["features"]["hash"]["values"] == []
    assert v14["ranges"] == {"interval": {"min": 1, "max": 1440}}
    assert v15["ranges"] == {}


@pytest.mark.parametrize(
    "method, args, detail",
    [
        ("set_hash", ("sha128",), "hash must be one of: md5, sha1, sha224, sha256, sha384, sha512"),
        ("set_hash", ("SHA256",), "hash must be one of: md5, sha1, sha224, sha256, sha384, sha512"),
        ("set_interval", ("0",), "Interval in minutes must be a number from 1 to 1440"),
        ("set_interval", ("1441",), "Interval in minutes must be a number from 1 to 1440"),
        ("set_interval", ("-5",), "Interval in minutes must be a number from 1 to 1440"),
        ("set_interval", ("1.5",), "Interval in minutes must be a number from 1 to 1440"),
        ("set_interval", ("\u0661\u0660",), "Interval in minutes must be a number from 1 to 1440"),
        ("set_id", ("edge\n1",), "minion ID must not be empty or contain control characters"),
        ("set_id", ("edge\u2028startup_states: highstate",), "minion ID must not be empty or contain control characters"),
        ("set_id", ("edge\u0085x",), "minion ID must not be empty or contain control characters"),
        ("set_id", ("edge\tx",), "minion ID must not be empty or contain control characters"),
        ("set_master_key", ("https://x\n",), "master key URL must not be empty or contain control characters"),
        ("set_master_key", ("https://x\u2028y",), "master key URL must not be empty or contain control characters"),
        ("set_id", ("",), "minion ID must not be empty or contain control characters"),
        ("set_id", ("edge'1",), "minion ID must not contain a quote character"),
        ("set_id", ('edge"1',), "minion ID must not contain a quote character"),
        ("set_master_key", ("https://x/'k'",), "master key URL must not contain a quote character"),
        ("set_master_key", ('https://x/"k"',), "master key URL must not contain a quote character"),
        ("set_master", ("-salt",), "Invalid Salt master address"),
        ("set_master", ("salt.example.com\n",), "Invalid Salt master address"),
        ("set_master", ("salt_master",), "Invalid Salt master address"),
        ("set_master", ("fe80::1%eth0",), "Invalid Salt master address"),
        ("set_master", ("::ffff:192.0.2.1",), "Invalid Salt master address"),
        ("set_master", ("64:ff9b::192.0.2.1",), "Invalid Salt master address"),
        ("set_master", ("10.0.0.1,10.0.0.2",), "Invalid Salt master address"),
        ("delete_master", ("a b",), "Invalid Salt master address"),
        ("set_source_interface", ("eth0\n",), "source-interface must be an interface name"),
        ("set_source_interface", ("eth0 x",), "source-interface must be an interface name"),
        ("set_source_interface", ("eth0,x",), "source-interface must be an interface name"),
        ("set_source_interface", ("eth'0",), "source-interface must be an interface name"),
        ("set_source_interface", ("",), "source-interface must be an interface name"),
    ],
)
def test_salt_minion_rejects_values_the_device_rejects(method, args, detail):
    builder = SaltMinionBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match=f"^{re.escape(detail)}$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize(
    "value", ["eth0", "eth0.10", "eth0.10.20", "eth0v1", "pod-web", "lo", "wg0", "pim6reg", "tailscale0"]
)
def test_salt_source_interface_leaves_existence_to_the_device(value):
    """1.4 takes a name its regex matches or one in /sys/class/net (`pim6reg`)."""
    builder = SaltMinionBatchBuilder(version="1.4")
    builder.set_source_interface(value)
    assert builder.get_operations()[0]["path"] == BASE + ["source-interface", value]


@pytest.mark.parametrize(
    "value", ["2001:db8::1", "192.0.2.1", "salt", "salt-1.example.com", "1.2.3.04"]
)
def test_salt_master_accepts_addresses_and_host_names(value):
    builder = SaltMinionBatchBuilder(version="1.4")
    builder.set_master(value)
    assert builder.get_operations()[0]["path"] == BASE + ["master", value]


@pytest.mark.parametrize(
    "version, cls",
    [
        ("1.4", SaltMinionMapperV1_4),
        ("1.4.3", SaltMinionMapperV1_4),
        ("1.5", SaltMinionMapper),
        ("2026.09.23-0027-rolling", SaltMinionMapper),
    ],
)
def test_factory_returns_the_class_for_the_device(version, cls):
    mapper = CommandMapperRegistry.get_mapper("salt_minion", version)
    assert type(mapper) is cls


def test_shared_class_has_no_salt_minion_paths():
    shared = SaltMinionMapper("1.5")
    assert shared.versioned_nodes() == frozenset()
    assert shared.hash_values() == []
    for methods in SaltMinionMapper._VERSIONED_NODES.values():
        for method in methods:
            assert not hasattr(shared, method), method
            assert callable(getattr(SaltMinionMapperV1_4, method)), method
    assert SaltMinionMapperV1_4("1.4").versioned_nodes() == frozenset({SALT_MINION_NODE})


def test_no_empty_1_5_version_file():
    package = Path(salt_minion_versions.__file__).parent
    assert not (package / "v1_5.py").exists()


def test_capabilities_and_ops_follow_the_mapper_not_the_version(monkeypatch):
    # A 1.4 mapper missing one path method under the node no longer reports it.
    monkeypatch.delattr(SaltMinionMapperV1_4, "get_source_interface_delete")
    builder = SaltMinionBatchBuilder(version="1.4")
    caps = builder.get_capabilities()
    assert caps["features"]["salt_minion"]["supported"] is False
    with pytest.raises(ValueError, match="not supported"):
        builder.set_id("edge-1")
    assert builder.get_operations() == []


def test_capabilities_on_1_5_follow_a_mapper_with_the_paths(monkeypatch):
    monkeypatch.setattr(
        "vyos_mappers.salt_minion.salt_minion_versions.SaltMinionMapper", SaltMinionMapperV1_4
    )
    builder = SaltMinionBatchBuilder(version="1.5")
    caps = builder.get_capabilities()
    assert caps["features"]["salt_minion"]["supported"] is True
    assert caps["features"]["hash"]["values"] == SaltMinionMapperV1_4("1.4").hash_values()
    builder.set_id("edge-1")
    assert builder.get_operations()[0]["path"] == BASE + ["id", "edge-1"]


def test_parse_reaches_the_router_model():
    mapper = CommandMapperRegistry.get_mapper("salt_minion", "1.4")
    assert isinstance(mapper, SaltMinionMapper)
    tree = {
        "service": {
            "salt-minion": {
                "hash": "sha384",
                "id": "edge-1",
                "interval": "30",
                "master-key": "https://salt.example.com/master.pub",
                "master": ["salt.example.com", "192.0.2.10"],
                "source-interface": "eth0",
            }
        }
    }
    parsed = SaltMinionConfig(**mapper.parse_config(tree))
    assert parsed.configured is True
    assert parsed.hash == "sha384"
    assert parsed.interval == 30
    assert parsed.masters == ["salt.example.com", "192.0.2.10"]
    assert parsed.source_interface == "eth0"


@pytest.mark.parametrize("method, args, plain, refusal", [
    ("set_interval", ("010",), "10", number_refusal("Interval in minutes", 1, 1440)),
])
def test_a_padded_leaf_is_refused(method, args, plain, refusal):
    check_padded_leaf_is_refused(lambda: SaltMinionBatchBuilder(version="1.4"), method, args, plain, refusal)
