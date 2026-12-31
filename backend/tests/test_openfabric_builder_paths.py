"""Golden paths and version gates for OpenFabric.

``protocols openfabric`` exists only on VyOS 1.5. The 1.5 subclass holds the
paths; the shared class (returned on 1.4) has none, so every op raises.
"""

import inspect
import re
from pathlib import Path

import pytest

from tests.interface_name_ops import check_interface_argument, interface_ops, interface_rows
from tests.value_check_rows import check_padded_leaf_is_refused, number_refusal
from vyos_builders.openfabric import OpenfabricBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.openfabric import OpenfabricMapper, openfabric_versions
from vyos_mappers.openfabric.openfabric import OPENFABRIC_NODE
from vyos_mappers.openfabric.openfabric_versions import OpenfabricMapperV1_5

ROLLING = "2026.09.23-0027-rolling"
BASE = ["protocols", "openfabric"]
DOM = BASE + ["domain", "fab1"]
IF = DOM + ["interface", "eth1"]
NET = "49.0001.1921.6800.1001.00"


# Every op is 1.5-only: there is no both-versions list.
V15_CASES = [
    ("delete_openfabric", (), "delete", BASE),
    ("set_net", (NET,), "set", BASE + ["net", NET]),
    ("delete_net", (), "delete", BASE + ["net"]),
    ("set_domain", ("fab1",), "set", DOM),
    ("delete_domain", ("fab1",), "delete", DOM),
    ("set_domain_fabric_tier", ("fab1", "14"), "set", DOM + ["fabric-tier", "14"]),
    ("delete_domain_fabric_tier", ("fab1",), "delete", DOM + ["fabric-tier"]),
    ("set_domain_log_adjacency_changes", ("fab1",), "set", DOM + ["log-adjacency-changes"]),
    ("delete_domain_log_adjacency_changes", ("fab1",), "delete", DOM + ["log-adjacency-changes"]),
    ("set_domain_purge_originator", ("fab1",), "set", DOM + ["purge-originator"]),
    ("delete_domain_purge_originator", ("fab1",), "delete", DOM + ["purge-originator"]),
    ("set_domain_set_overload_bit", ("fab1",), "set", DOM + ["set-overload-bit"]),
    ("delete_domain_set_overload_bit", ("fab1",), "delete", DOM + ["set-overload-bit"]),
    ("set_domain_lsp_gen_interval", ("fab1", "120"), "set", DOM + ["lsp-gen-interval", "120"]),
    ("delete_domain_lsp_gen_interval", ("fab1",), "delete", DOM + ["lsp-gen-interval"]),
    ("set_domain_lsp_refresh_interval", ("fab1", "65235"), "set", DOM + ["lsp-refresh-interval", "65235"]),
    ("delete_domain_lsp_refresh_interval", ("fab1",), "delete", DOM + ["lsp-refresh-interval"]),
    ("set_domain_max_lsp_lifetime", ("fab1", "360"), "set", DOM + ["max-lsp-lifetime", "360"]),
    ("delete_domain_max_lsp_lifetime", ("fab1",), "delete", DOM + ["max-lsp-lifetime"]),
    ("set_domain_spf_interval", ("fab1", "1"), "set", DOM + ["spf-interval", "1"]),
    ("delete_domain_spf_interval", ("fab1",), "delete", DOM + ["spf-interval"]),
    ("set_domain_password_md5", ("fab1", "s3cr,et"), "set", DOM + ["domain-password", "md5", "s3cr,et"]),
    (
        "set_domain_password_plaintext",
        ("fab1", "pass word"),
        "set",
        DOM + ["domain-password", "plaintext-password", "pass word"],
    ),
    ("delete_domain_password", ("fab1",), "delete", DOM + ["domain-password"]),
    ("set_domain_interface", ("fab1", "eth1"), "set", IF),
    ("delete_domain_interface", ("fab1", "eth1"), "delete", IF),
    ("set_domain_interface_address_family_ipv4", ("fab1", "eth1"), "set", IF + ["address-family", "ipv4"]),
    ("delete_domain_interface_address_family_ipv4", ("fab1", "eth1"), "delete", IF + ["address-family", "ipv4"]),
    ("set_domain_interface_address_family_ipv6", ("fab1", "eth1"), "set", IF + ["address-family", "ipv6"]),
    ("delete_domain_interface_address_family_ipv6", ("fab1", "eth1"), "delete", IF + ["address-family", "ipv6"]),
    ("delete_domain_interface_address_family", ("fab1", "eth1"), "delete", IF + ["address-family"]),
    ("set_domain_interface_csnp_interval", ("fab1", "eth1", "600"), "set", IF + ["csnp-interval", "600"]),
    ("delete_domain_interface_csnp_interval", ("fab1", "eth1"), "delete", IF + ["csnp-interval"]),
    ("set_domain_interface_hello_interval", ("fab1", "eth1", "1"), "set", IF + ["hello-interval", "1"]),
    ("delete_domain_interface_hello_interval", ("fab1", "eth1"), "delete", IF + ["hello-interval"]),
    ("set_domain_interface_hello_multiplier", ("fab1", "eth1", "2"), "set", IF + ["hello-multiplier", "2"]),
    ("delete_domain_interface_hello_multiplier", ("fab1", "eth1"), "delete", IF + ["hello-multiplier"]),
    ("set_domain_interface_psnp_interval", ("fab1", "eth1", "0"), "set", IF + ["psnp-interval", "0"]),
    ("delete_domain_interface_psnp_interval", ("fab1", "eth1"), "delete", IF + ["psnp-interval"]),
    ("set_domain_interface_metric", ("fab1", "eth1", "16777215"), "set", IF + ["metric", "16777215"]),
    ("delete_domain_interface_metric", ("fab1", "eth1"), "delete", IF + ["metric"]),
    ("set_domain_interface_passive", ("fab1", "eth1"), "set", IF + ["passive"]),
    ("delete_domain_interface_passive", ("fab1", "eth1"), "delete", IF + ["passive"]),
    ("set_domain_interface_password_md5", ("fab1", "eth1", "k"), "set", IF + ["password", "md5", "k"]),
    (
        "set_domain_interface_password_plaintext",
        ("fab1", "eth1", "k,2"),
        "set",
        IF + ["password", "plaintext-password", "k,2"],
    ),
    ("delete_domain_interface_password", ("fab1", "eth1"), "delete", IF + ["password"]),
]


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_openfabric_builder_paths_v1_5(version, method, args, op, expected_path):
    builder = OpenfabricBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [(op, expected_path)]


@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_openfabric_builder_rejects_1_4(version, method, args, op, expected_path):
    builder = OpenfabricBatchBuilder(version=version)
    with pytest.raises(ValueError, match="^OpenFabric is not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(OpenfabricBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in V15_CASES}


def test_no_delete_path_ends_in_an_empty_value():
    builder = OpenfabricBatchBuilder(version="1.5")
    for method, args, _op, _path in V15_CASES:
        getattr(builder, method)(*args)
    for item in builder.get_operations():
        assert all(item["path"]), item


EXPECTED_RANGES = {
    "fabric_tier": {"min": 0, "max": 14},
    "lsp_gen_interval": {"min": 1, "max": 120},
    "lsp_refresh_interval": {"min": 1, "max": 65235},
    "max_lsp_lifetime": {"min": 360, "max": 65535},
    "spf_interval": {"min": 1, "max": 120},
    "csnp_interval": {"min": 1, "max": 600},
    "hello_interval": {"min": 1, "max": 600},
    "hello_multiplier": {"min": 2, "max": 100},
    "psnp_interval": {"min": 0, "max": 120},
    "metric": {"min": 0, "max": 16777215},
}


def test_capabilities_follow_the_device():
    v14 = OpenfabricBatchBuilder(version="1.4").get_capabilities()
    v15 = OpenfabricBatchBuilder(version=ROLLING).get_capabilities()
    assert "version_info" not in v14
    # One node holds every leaf, so one flag: it is the only feature key.
    assert v14["features"] == {
        "openfabric": {"supported": False, "description": "OpenFabric routing protocol"}
    }
    assert v15["features"] == {
        "openfabric": {"supported": True, "description": "OpenFabric routing protocol"}
    }
    assert set(v15) == {"version", "features", "ranges", "patterns"}
    assert v15["ranges"] == EXPECTED_RANGES
    assert OpenfabricBatchBuilder(version="1.4").get_capabilities()["ranges"] == {}
    assert v15["patterns"] == {"net": r"[a-fA-F0-9]{2}(\.[a-fA-F0-9]{4}){3,9}\.[a-fA-F0-9]{2}"}


def test_capabilities_and_ops_follow_the_mapper_not_the_version(monkeypatch):
    # A 1.5 mapper missing one path method under the node no longer reports it.
    monkeypatch.delattr(OpenfabricMapperV1_5, "get_domain_interface_metric_delete_path")
    builder = OpenfabricBatchBuilder(version="1.5")
    assert builder.get_capabilities()["features"]["openfabric"]["supported"] is False
    with pytest.raises(ValueError, match="not supported"):
        builder.set_domain("fab1")
    assert builder.get_operations() == []


def test_capabilities_on_1_4_follow_a_mapper_with_the_paths(monkeypatch):
    monkeypatch.setattr(
        CommandMapperRegistry, "get_mapper", lambda _feature, version: OpenfabricMapperV1_5(version)
    )
    builder = OpenfabricBatchBuilder(version="1.4")
    assert builder.get_capabilities()["features"]["openfabric"]["supported"] is True
    builder.set_domain("fab1")
    assert builder.get_operations()[0]["path"] == DOM


@pytest.mark.parametrize(
    "method, args, detail",
    [
        ("set_net", ("49.0001.1921.6800.1001",), "Invalid NET"),
        ("set_net", ("49.0001.1921.6800.1001.00\n",), "Invalid NET"),
        ("set_net", ("4g.0001.1921.6800.1001.00",), "Invalid NET"),
        ("set_net", ("49.0001.0001.0001.0001.0001.0001.0001.0001.0001.0001.00",), "Invalid NET"),
        ("set_domain_fabric_tier", ("fab1", "15"), "fabric-tier must be a number from 0 to 14"),
        ("set_domain_fabric_tier", ("fab1", "-1"), "fabric-tier must be a number from 0 to 14"),
        ("set_domain_lsp_gen_interval", ("fab1", "0"), "lsp-gen-interval must be a number from 1 to 120"),
        ("set_domain_lsp_gen_interval", ("fab1", "121"), "lsp-gen-interval must be a number from 1 to 120"),
        ("set_domain_lsp_refresh_interval", ("fab1", "65236"), "lsp-refresh-interval must be a number from 1 to 65235"),
        ("set_domain_max_lsp_lifetime", ("fab1", "359"), "max-lsp-lifetime must be a number from 360 to 65535"),
        ("set_domain_max_lsp_lifetime", ("fab1", "65536"), "max-lsp-lifetime must be a number from 360 to 65535"),
        ("set_domain_spf_interval", ("fab1", "1.5"), "spf-interval must be a number from 1 to 120"),
        ("set_domain_spf_interval", ("fab1", "\u0661\u0660"), "spf-interval must be a number from 1 to 120"),
        ("set_domain_interface_csnp_interval", ("fab1", "eth1", "0"), "csnp-interval must be a number from 1 to 600"),
        ("set_domain_interface_hello_interval", ("fab1", "eth1", "601"), "hello-interval must be a number from 1 to 600"),
        ("set_domain_interface_hello_multiplier", ("fab1", "eth1", "1"), "hello-multiplier must be a number from 2 to 100"),
        ("set_domain_interface_psnp_interval", ("fab1", "eth1", "121"), "psnp-interval must be a number from 0 to 120"),
        ("set_domain_interface_metric", ("fab1", "eth1", "16777216"), "metric must be a number from 0 to 16777215"),
        ("set_domain_interface_metric", ("fab1", "eth1", " 5"), "metric must be a number from 0 to 16777215"),
        ("set_domain", ("",), "domain name must not be empty or contain whitespace or control characters"),
        ("set_domain", ("fab,1",), "domain name must not contain a comma or a non-printable character"),
        ("delete_domain", ("fab,1",), "domain name must not contain a comma or a non-printable character"),
        ("set_domain_interface", ("fab,1", "eth1"), "domain name must not contain a comma or a non-printable character"),
        ("set_domain", ("fab\u200b1",), "domain name must not contain a comma or a non-printable character"),
        ("set_domain_interface", ("fab1", "eth1,eth2"), "interface must be an interface name"),
        ("set_domain_interface_metric", ("fab1", "eth,1", "5"), "interface must be an interface name"),
        ("set_domain", ("fab\n1",), "domain name must not be empty or contain whitespace or control characters"),
        ("delete_domain", ("fab\u20281",), "domain name must not be empty or contain whitespace or control characters"),
        ("set_domain", ("fab 1",), "domain name must not be empty or contain whitespace or control characters"),
        ("delete_domain", ("fab 1",), "domain name must not be empty or contain whitespace or control characters"),
        ("set_domain", ("fab\x071",), "domain name must not be empty or contain whitespace or control characters"),
        ("set_domain_interface", ("fab\x7f", "eth1"), "domain name must not be empty or contain whitespace or control characters"),
        ("set_domain", ("fab'1",), "domain name must not contain a quote character"),
        ("delete_domain", ('fab"1',), "domain name must not contain a quote character"),
        ("set_domain_fabric_tier", ("fab'1", "3"), "domain name must not contain a quote character"),
        ("set_domain_interface", ("fab1", "eth 1"), "interface must be an interface name"),
        ("set_domain_interface", ("fab1", "eth'1"), "interface must be an interface name"),
        ("set_domain_interface", ("fab1", ""), "interface must be an interface name"),
        ("set_domain_password_md5", ("fab1", "pw'x"), "password must not contain a quote character"),
        ("delete_domain_interface", ("fab1", "eth1\n"), "interface must be an interface name"),
        ("set_domain_password_md5", ("fab1", "pw\n"), "password must not be empty or contain control characters"),
        ("set_domain_interface_password_plaintext", ("fab1", "eth1", ""), "password must not be empty or contain control characters"),
    ],
)
def test_openfabric_rejects_values_the_device_rejects(method, args, detail):
    builder = OpenfabricBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match=f"^{re.escape(detail)}$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("name", ["fab1", "Fab-1.core_A", "f\u00e4b", "1"])
def test_a_domain_name_of_one_cli_word_reaches_the_path(name):
    builder = OpenfabricBatchBuilder(version="1.5")
    builder.set_domain(name).delete_domain(name)
    assert [operation["path"] for operation in builder.get_operations()] == [BASE + ["domain", name]] * 2


def test_value_checks_live_on_the_mapper():
    """The mapper path methods check values; the builder only resolves paths."""
    mapper = OpenfabricMapperV1_5("1.5")
    with pytest.raises(ValueError, match="^domain name must not contain a comma or a non-printable character$"):
        mapper.get_domain_path("a,b")
    with pytest.raises(ValueError, match="^interface must be an interface name$"):
        mapper.get_domain_interface_path("fab1", "eth1,x")
    with pytest.raises(ValueError, match="^metric must be a number from 0 to 16777215$"):
        mapper.get_domain_interface_metric_path("fab1", "eth1", "16777216")
    with pytest.raises(ValueError, match="^Invalid NET$"):
        mapper.get_net_path("49")
    with pytest.raises(ValueError, match="^password must not be empty or contain control characters$"):
        mapper.get_domain_password_md5_path("fab1", "")
    own = {name for name in vars(OpenfabricBatchBuilder) if name.startswith("_") and not name.startswith("__")}
    assert own == {"_versioned_path"}


@pytest.mark.parametrize(
    "net", ["49.0001.1921.6800.1001.00", "AB.CDEF.0000.0000.0000.0000.0000.0000.0000.0000.00"]
)
def test_net_accepts_the_lab_regex(net):
    builder = OpenfabricBatchBuilder(version="1.5")
    builder.set_net(net)
    assert builder.get_operations()[0]["path"] == BASE + ["net", net]


@pytest.mark.parametrize(
    "version, cls",
    [
        ("1.4", OpenfabricMapper),
        ("1.4.3", OpenfabricMapper),
        ("1.5", OpenfabricMapperV1_5),
        (ROLLING, OpenfabricMapperV1_5),
    ],
)
def test_factory_returns_the_class_for_the_device(version, cls):
    mapper = CommandMapperRegistry.get_mapper("openfabric", version)
    assert type(mapper) is cls
    assert isinstance(mapper, OpenfabricMapper)


def test_shared_class_has_no_openfabric_paths():
    shared = OpenfabricMapper("1.4")
    assert shared.versioned_nodes() == frozenset()
    for methods in OpenfabricMapper._VERSIONED_NODES.values():
        for method in methods:
            assert not hasattr(shared, method), method
            assert callable(getattr(OpenfabricMapperV1_5, method)), method
    assert OpenfabricMapperV1_5("1.5").versioned_nodes() == frozenset({OPENFABRIC_NODE})


def test_every_subclass_path_method_is_in_the_allowlist():
    own = {
        name
        for name, _ in inspect.getmembers(OpenfabricMapperV1_5, inspect.isfunction)
        if name.startswith("get_") and name not in vars(OpenfabricMapper)
    }
    assert own == set(OpenfabricMapper._VERSIONED_NODES[OPENFABRIC_NODE])


def test_shared_mapper_has_no_version_init_or_merge_proxy():
    for cls in (OpenfabricMapper, OpenfabricMapperV1_5):
        assert "__init__" not in vars(cls), cls
        assert "__getattr__" not in vars(cls), cls


def test_removed_version_files_stay_removed():
    package = Path(openfabric_versions.__file__).parent
    assert not (package / "v1_4.py").exists()
    assert sorted(p.name for p in package.glob("*.py")) == ["__init__.py", "v1_5.py"]
    assert "MergedMapper" not in inspect.getsource(openfabric_versions)


INTERFACE_ROWS = interface_rows(OpenfabricBatchBuilder, V15_CASES, versions=("1.5",))


@pytest.mark.parametrize(
    "version, method, args, index", INTERFACE_ROWS, ids=[f"{row[0]}-{row[1]}-{row[3]}" for row in INTERFACE_ROWS]
)
def test_interface_name_is_checked_on_every_op(version, method, args, index):
    check_interface_argument(OpenfabricBatchBuilder, version, method, args, index)


def test_every_interface_op_is_in_the_interface_rows():
    assert {row[1] for row in INTERFACE_ROWS} == interface_ops(OpenfabricBatchBuilder)


@pytest.mark.parametrize("method, args, plain, refusal", [
    ("set_domain_interface_metric", ("fab1", "eth1", "05"), "5", number_refusal("metric", 0, 16777215)),
    ("set_domain_fabric_tier", ("fab1", "03"), "3", number_refusal("fabric-tier", 0, 14)),
])
def test_a_padded_leaf_is_refused(method, args, plain, refusal):
    check_padded_leaf_is_refused(lambda: OpenfabricBatchBuilder(version="1.5"), method, args, plain, refusal)
