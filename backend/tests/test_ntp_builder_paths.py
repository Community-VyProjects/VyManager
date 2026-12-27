"""NTP paths, and the 1.5-only nodes read the mapper allowlist.

validateTmplPath: ``local-stratum``, ``ptp`` (+ ``port``), ``source-address``,
``source-interface``, ``timestamp`` and the server ``interleave``/``ptp``
flags are absent on VyOS 1.4 (100.64.64.4) and present on 1.5
(100.64.64.5). Path methods live on the 1.5 subclass; the factory returns
the shared class on 1.4. Capabilities and builder ops read that set.
"""

import ast
import inspect
from pathlib import Path

import pytest

from vyos_builders.ntp import NTPBatchBuilder
from vyos_mappers.ntp.ntp import NTPMapper
from vyos_mappers.ntp.ntp_versions import get_ntp_mapper
from vyos_mappers.ntp.ntp_versions.v1_5 import NTPMapperV1_5

REPO = Path(__file__).resolve().parents[2]
MODAL = REPO / "frontend/src/components/service/ntp/NTPGlobalSettingsModal.tsx"
ROUTER = Path(__file__).resolve().parents[1] / "routers" / "ntp" / "ntp.py"
VERSIONS = Path(__file__).resolve().parents[1] / "vyos_mappers" / "ntp" / "ntp_versions"

BASE = ["service", "ntp"]
CASES = [
    ("delete_ntp", (), "delete", BASE),
    ("set_allow_client", ("192.0.2.0/24",), "set", BASE + ["allow-client", "address", "192.0.2.0/24"]),
    ("delete_allow_client", ("192.0.2.0/24",), "delete", BASE + ["allow-client", "address", "192.0.2.0/24"]),
    ("delete_all_allow_clients", (), "delete", BASE + ["allow-client"]),
    ("set_interface", ("eth0",), "set", BASE + ["interface", "eth0"]),
    ("delete_interface", (), "delete", BASE + ["interface"]),
    ("set_leap_second", ("smear",), "set", BASE + ["leap-second", "smear"]),
    ("delete_leap_second", (), "delete", BASE + ["leap-second"]),
    ("set_listen_address", ("192.0.2.1",), "set", BASE + ["listen-address", "192.0.2.1"]),
    ("delete_listen_address", ("192.0.2.1",), "delete", BASE + ["listen-address", "192.0.2.1"]),
    ("delete_all_listen_addresses", (), "delete", BASE + ["listen-address"]),
    ("set_server", ("time.example",), "set", BASE + ["server", "time.example"]),
    ("delete_server", ("time.example",), "delete", BASE + ["server", "time.example"]),
    ("set_server_noselect", ("time.example",), "set", BASE + ["server", "time.example", "noselect"]),
    ("delete_server_noselect", ("time.example",), "delete", BASE + ["server", "time.example", "noselect"]),
    ("set_server_nts", ("time.example",), "set", BASE + ["server", "time.example", "nts"]),
    ("delete_server_nts", ("time.example",), "delete", BASE + ["server", "time.example", "nts"]),
    ("set_server_pool", ("time.example",), "set", BASE + ["server", "time.example", "pool"]),
    ("delete_server_pool", ("time.example",), "delete", BASE + ["server", "time.example", "pool"]),
    ("set_server_prefer", ("time.example",), "set", BASE + ["server", "time.example", "prefer"]),
    ("delete_server_prefer", ("time.example",), "delete", BASE + ["server", "time.example", "prefer"]),
    ("set_vrf", ("mgmt",), "set", BASE + ["vrf", "mgmt"]),
    ("delete_vrf", (), "delete", BASE + ["vrf"]),
]
V15_CASES = [
    ("set_local_stratum", ("10",), "set", BASE + ["local-stratum", "10"]),
    ("delete_local_stratum", (), "delete", BASE + ["local-stratum"]),
    ("set_ptp", (), "set", BASE + ["ptp"]),
    ("delete_ptp", (), "delete", BASE + ["ptp"]),
    ("set_ptp_port", ("320",), "set", BASE + ["ptp", "port", "320"]),
    ("delete_ptp_port", (), "delete", BASE + ["ptp", "port"]),
    ("set_server_interleave", ("time.example",), "set", BASE + ["server", "time.example", "interleave"]),
    ("delete_server_interleave", ("time.example",), "delete", BASE + ["server", "time.example", "interleave"]),
    ("set_server_ptp", ("time.example",), "set", BASE + ["server", "time.example", "ptp"]),
    ("delete_server_ptp", ("time.example",), "delete", BASE + ["server", "time.example", "ptp"]),
    ("set_source_address", ("192.0.2.1",), "set", BASE + ["source-address", "192.0.2.1"]),
    ("delete_source_address", ("192.0.2.1",), "delete", BASE + ["source-address", "192.0.2.1"]),
    ("delete_all_source_addresses", (), "delete", BASE + ["source-address"]),
    ("set_source_interface", ("eth0",), "set", BASE + ["source-interface", "eth0"]),
    ("delete_source_interface", (), "delete", BASE + ["source-interface"]),
    ("delete_timestamp", (), "delete", BASE + ["timestamp"]),
    ("set_timestamp_interface", ("all",), "set", BASE + ["timestamp", "interface", "all"]),
    ("delete_timestamp_interface", ("eth0",), "delete", BASE + ["timestamp", "interface", "eth0"]),
    (
        "set_timestamp_interface_receive_filter",
        ("eth0", "none"),
        "set",
        BASE + ["timestamp", "interface", "eth0", "receive-filter", "none"],
    ),
    (
        "delete_timestamp_interface_receive_filter",
        ("eth0",),
        "delete",
        BASE + ["timestamp", "interface", "eth0", "receive-filter"],
    ),
]


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_builder_paths(method, args, op, expected_path, version):
    builder = NTPBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(NTPBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    covered = {row[0] for row in CASES + V15_CASES}
    assert ops == covered


V15_NODES = frozenset(
    {
        "local_stratum",
        "ptp",
        "server_interleave",
        "server_ptp",
        "source_address",
        "source_interface",
        "timestamp",
    }
)
V15_FEATURES = sorted(V15_NODES)


def test_v14_mapper_is_the_shared_class():
    mapper = get_ntp_mapper("1.4")
    assert type(mapper) is NTPMapper
    assert mapper.versioned_nodes() == frozenset()
    assert mapper.receive_filter_values() == []
    assert mapper.value_ranges() == {}
    for methods in NTPMapper._VERSIONED_NODES.values():
        for method in methods:
            assert not hasattr(mapper, method), method


def test_no_empty_v14_version_file():
    names = {path.name for path in VERSIONS.glob("*.py")}
    assert names == {"__init__.py", "v1_5.py"}


def test_mappers_keep_no_init_override():
    for cls in (NTPMapper, NTPMapperV1_5):
        assert "__init__" not in vars(cls)


def test_v15_mapper_reports_every_versioned_node():
    mapper = get_ntp_mapper("1.5")
    assert isinstance(mapper, NTPMapperV1_5)
    assert mapper.versioned_nodes() == V15_NODES
    assert set(NTPMapper._VERSIONED_NODES) == V15_NODES
    assert mapper.value_ranges() == {
        "local_stratum": {"min": 1, "max": 15},
        "ptp_port": {"min": 1, "max": 65535},
    }


@pytest.mark.parametrize("node", V15_FEATURES)
def test_versioned_node_needs_every_path_method(monkeypatch, node):
    """A mapper missing one path method of a node does not report it."""
    monkeypatch.delattr(NTPMapperV1_5, NTPMapper._VERSIONED_NODES[node][-1])
    mapper = get_ntp_mapper("1.5")
    assert node not in mapper.versioned_nodes()
    with pytest.raises(ValueError, match="not supported on this device"):
        mapper.require_node(node)


def test_factory_defaults_rolling_to_v1_5():
    assert isinstance(get_ntp_mapper("2025.rolling"), NTPMapperV1_5)
    assert type(get_ntp_mapper("1.4.2")) is NTPMapper


@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_v15_builder_ops_emit(method, args, op, expected_path):
    builder = NTPBatchBuilder(version="1.5")
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_v14_builder_ops_rejected(method, args, op, expected_path):
    builder = NTPBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_v14_capabilities_hide_v15_nodes():
    caps = NTPBatchBuilder(version="1.4").get_capabilities()
    for feature in V15_FEATURES:
        assert caps["features"][feature]["supported"] is False, feature
    assert caps["features"]["timestamp"]["values"] == []
    assert caps["ranges"] == {}
    assert caps["features"]["server"]["supported"] is True
    assert caps["features"]["interface"]["multi_value"] is False
    assert "version_info" not in caps


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_leap_second_values_come_from_the_mapper(version):
    caps = NTPBatchBuilder(version=version).get_capabilities()
    assert caps["features"]["leap_second"]["values"] == ["ignore", "smear", "system", "timezone"]


def test_v15_capabilities_advertise_v15_nodes():
    caps = NTPBatchBuilder(version="1.5").get_capabilities()
    for feature in V15_FEATURES:
        assert caps["features"][feature]["supported"] is True, feature
    assert caps["features"]["timestamp"]["values"] == ["all", "ntp", "ptp", "none"]
    assert caps["ranges"] == {
        "local_stratum": {"min": 1, "max": 15},
        "ptp_port": {"min": 1, "max": 65535},
    }


def test_capabilities_read_the_mapper(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(NTPMapper, "versioned_nodes", lambda self: frozenset())
    caps = NTPBatchBuilder(version="1.5").get_capabilities()
    for feature in V15_FEATURES:
        assert caps["features"][feature]["supported"] is False, feature
    builder = NTPBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_timestamp_interface_receive_filter("eth0", "none")
    assert builder.get_operations() == []


def test_modal_gates_timestamp_on_capability():
    text = MODAL.read_text()
    assert "features.timestamp.supported" in text
    assert "version_info" not in text
    assert "is_1_5" not in text
    assert "set_timestamp_interface_receive_filter" not in text


def _handler_names(exc):
    names = set()
    etype = exc.type
    if isinstance(etype, ast.Name):
        names.add(etype.id)
    elif isinstance(etype, ast.Tuple):
        names.update(e.id for e in etype.elts if isinstance(e, ast.Name))
    return names


def test_value_error_is_caught_only_around_the_op_loop():
    """A missing leaf is HTTP 400. An empty batch ValueError stays a 500."""
    tree = ast.parse(ROUTER.read_text())
    handler = next(
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.AsyncFunctionDef) and node.name == "ntp_batch_configure"
    )

    value_error_tries = []
    for node in ast.walk(handler):
        if not isinstance(node, ast.Try):
            continue
        for exc in node.handlers:
            if isinstance(exc, ast.ExceptHandler) and "ValueError" in _handler_names(exc):
                value_error_tries.append(node)

    assert value_error_tries, "ntp_batch_configure must catch ValueError"

    status_codes = set()
    for try_node in value_error_tries:
        for exc in try_node.handlers:
            if "ValueError" not in _handler_names(exc):
                continue
            for call in ast.walk(exc):
                if isinstance(call, ast.Call) and getattr(call.func, "id", None) == "HTTPException":
                    for kw in call.keywords:
                        if kw.arg == "status_code" and isinstance(kw.value, ast.Constant):
                            status_codes.add(kw.value.value)
        for call in ast.walk(try_node):
            if not isinstance(call, ast.Call):
                continue
            func = call.func
            name = getattr(func, "attr", None) or getattr(func, "id", None)
            assert name != "execute_batch", "ValueError handler must not wrap execute_batch"
        for exc in try_node.handlers:
            assert "AttributeError" not in _handler_names(exc)

    assert 400 in status_codes, "ValueError must map to HTTP 400"

    direct_calls = [
        node
        for node in ast.walk(handler)
        if isinstance(node, ast.Call) and getattr(node.func, "attr", None) == "execute_batch"
    ]
    assert not direct_calls, "execute_batch must not run on the event loop"

    offloaded = []
    for node in ast.walk(handler):
        if not isinstance(node, ast.Await):
            continue
        call = node.value
        if not isinstance(call, ast.Call):
            continue
        func = call.func
        if not (isinstance(func, ast.Name) and func.id == "run_in_threadpool"):
            continue
        if (
            call.args
            and isinstance(call.args[0], ast.Attribute)
            and call.args[0].attr == "execute_batch"
        ):
            offloaded.append(node)
    assert len(offloaded) == 1, "execute_batch must go through run_in_threadpool"

    value_error_lines = set()
    for try_node in value_error_tries:
        value_error_lines.update(range(try_node.lineno, try_node.end_lineno + 1))
    for node in offloaded:
        assert node.lineno not in value_error_lines, (
            "ValueError handler must not wrap execute_batch"
        )
