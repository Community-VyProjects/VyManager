"""Every builder serves its numeric bounds from the mapper, in one shape.

The bounds of a numeric leaf live on the mapper and reach the screen as
``{"min": .., "max": ..}`` in ``get_capabilities()``. The checks walk every
builder in the project, so a new one cannot serve another shape.
"""

import importlib
import inspect
import json
import pkgutil
from typing import Any, Dict, Iterator, List, Tuple

import pytest

import vyos_builders
from vyos_mappers import CommandMapperRegistry

VERSIONS = ["1.4", "2026.09.23-0027-rolling"]


def _builder_classes() -> List[type]:
    """Every builder class that takes only a version and serves capabilities."""
    found = {}
    for info in pkgutil.walk_packages(vyos_builders.__path__, "vyos_builders."):
        module = importlib.import_module(info.name)
        for name, cls in inspect.getmembers(module, inspect.isclass):
            if cls.__module__ != info.name or not callable(getattr(cls, "get_capabilities", None)):
                continue
            if getattr(cls, "kind", None) == "":
                continue  # the shared base of the policy list families
            required = [
                key for key, parameter in inspect.signature(cls).parameters.items()
                if parameter.default is inspect.Parameter.empty
                and parameter.kind not in (parameter.VAR_POSITIONAL, parameter.VAR_KEYWORD)
            ]
            if required == ["version"]:
                found[f"{info.name}.{name}"] = cls
    return [found[key] for key in sorted(found)]


BUILDERS = _builder_classes()


def _bounds(value: Any, path: str = "") -> Iterator[Tuple[str, Dict[str, Any]]]:
    """Every ``{min, max}`` pair in a capabilities response."""
    if isinstance(value, dict):
        if "min" in value or "max" in value:
            yield path, value
        for key, child in value.items():
            yield from _bounds(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from _bounds(child, f"{path}[{index}]")


def test_the_walk_finds_the_builders():
    names = {cls.__name__ for cls in BUILDERS}
    assert {"WebProxyBatchBuilder", "IsisBatchBuilder", "ContainerBatchBuilder"} <= names
    assert len(BUILDERS) > 50


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("cls", BUILDERS, ids=lambda cls: cls.__name__)
def test_every_bound_is_a_finite_min_and_max(cls, version):
    capabilities = cls(version).get_capabilities()
    # A bound JSON cannot carry (infinity) would reach the screen as an error.
    json.dumps(capabilities, allow_nan=False)
    for path, bounds in _bounds(capabilities):
        assert {"min", "max"} <= set(bounds), f"{cls.__name__}{path}"
        assert bounds["min"] <= bounds["max"], f"{cls.__name__}{path}"
    for key, bounds in capabilities.get("ranges", {}).items():
        assert set(bounds) == {"min", "max"}, f"{cls.__name__}.ranges.{key}"


@pytest.mark.parametrize("version", VERSIONS)
def test_a_mapper_hands_out_copies_of_its_bounds(version):
    """A caller that edits the answer must not change the next one."""
    checked = 0
    for key, mapper in CommandMapperRegistry.get_all_mappers(version).items():
        ranges = getattr(mapper, "ranges", None)
        if not callable(ranges) or not ranges():
            continue
        before = json.dumps(ranges(), sort_keys=True)
        for bounds in ranges().values():
            bounds["min"] = -1
        assert json.dumps(ranges(), sort_keys=True) == before, key
        checked += 1
    assert checked > 30
