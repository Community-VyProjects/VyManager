"""The vyos_builders package root is not a builder catalog (#990).

The root used to re-export a hand-kept subset of builders, so later features
(MPLS, QoS, VXLAN, ...) could not be imported from it and callers mixed both
styles. Builders are imported from the package that owns them.
"""

import ast
import inspect

import vyos_builders
from tests.backend_sources import backend_sources


def _root_imports(source: str) -> list[int]:
    """Line numbers of ``from vyos_builders import ...`` in ``source``."""
    return [
        node.lineno
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module == "vyos_builders"
    ]


def test_root_import_scan_flags_only_the_package_root():
    assert _root_imports("from vyos_builders import MplsBatchBuilder\n") == [1]
    assert _root_imports("x = 1\nfrom vyos_builders import (\n    A,\n)\n") == [2]
    assert _root_imports("from vyos_builders.mpls import MplsBatchBuilder\n") == []
    assert _root_imports("from vyos_builders.base import BatchBuilder\n") == []
    assert _root_imports("import vyos_builders.mpls\n") == []


def test_package_root_exports_no_builders():
    assert not hasattr(vyos_builders, "__all__")
    exported = sorted(
        name
        for name, value in vars(vyos_builders).items()
        if not name.startswith("_") and inspect.isclass(value)
    )
    assert exported == []


def test_backend_imports_builders_from_their_own_package():
    offenders = [
        f"{name}:{line}" for name, source in backend_sources(with_tests=True) for line in _root_imports(source)
    ]
    assert offenders == []
