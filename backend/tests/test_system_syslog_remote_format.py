"""Syslog remote RFC 5424 format leaves: path per version, capability, 400.

Both labs have the two leaves: 1.4.3 as ``system syslog host HOST format
include-timezone|octet-counted``, 1.5 as ``system syslog remote HOST format
...``. The builder emits each version's path, the capability is on for both,
and the system batch handler maps a builder ``ValueError`` to HTTP 400 (not an
opaque 500).
"""

import ast
from pathlib import Path

import pytest

from vyos_builders.system.system_batch_builder import SystemBatchBuilder


HOST = "192.0.2.1"
ROLLING = "2026.09.23-0027-rolling"
TARGETS = [("1.4", "host"), ("1.4.3", "host"), ("1.5", "remote"), (ROLLING, "remote")]


@pytest.mark.parametrize("version, target", TARGETS)
@pytest.mark.parametrize(
    "method, op, leaf",
    [
        ("set_syslog_remote_format_include_timezone", "set", "include-timezone"),
        ("delete_syslog_remote_format_include_timezone", "delete", "include-timezone"),
        ("set_syslog_remote_format_octet_counted", "set", "octet-counted"),
        ("delete_syslog_remote_format_octet_counted", "delete", "octet-counted"),
    ],
)
def test_syslog_remote_format_paths(version, target, method, op, leaf):
    builder = SystemBatchBuilder(version=version)
    getattr(builder, method)(HOST)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [
        (op, ["system", "syslog", target, HOST, "format", leaf])
    ]


@pytest.mark.parametrize("version, _target", TARGETS)
def test_capability_is_on_for_both_versions(version, _target):
    assert SystemBatchBuilder(version=version).get_capabilities()["syslog"]["supports_remote_format"] is True


def test_system_batch_handler_maps_value_error_to_http_400():
    """The builder raises ValueError for a node the device lacks; the system
    batch route must return 400, not an opaque 500. Parse the source so this
    holds without a DB or device."""
    router_path = Path(__file__).resolve().parents[1] / "routers" / "system" / "system.py"
    tree = ast.parse(router_path.read_text())

    handler = next(
        node for node in ast.walk(tree)
        if isinstance(node, ast.AsyncFunctionDef) and node.name == "system_batch_configure"
    )

    def _handler_names(exc):
        names = set()
        etype = exc.type
        if isinstance(etype, ast.Name):
            names.add(etype.id)
        elif isinstance(etype, ast.Tuple):
            names.update(e.id for e in etype.elts if isinstance(e, ast.Name))
        return names

    value_error_handlers = [
        h for h in ast.walk(handler)
        if isinstance(h, ast.ExceptHandler) and "ValueError" in _handler_names(h)
    ]
    assert value_error_handlers, "system_batch_configure must catch ValueError"

    status_codes = set()
    for h in value_error_handlers:
        for node in ast.walk(h):
            if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "HTTPException":
                for kw in node.keywords:
                    if kw.arg == "status_code" and isinstance(kw.value, ast.Constant):
                        status_codes.add(kw.value.value)
    assert 400 in status_codes, "ValueError must map to HTTP 400"
