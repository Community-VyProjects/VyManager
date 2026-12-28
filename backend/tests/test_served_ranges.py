"""Every builder serves its numeric bounds from the mapper, in one shape.

The bounds of a numeric leaf live on the mapper (``ranges()``) and reach the
screen as ``{"min": .., "max": ..}`` under a ``ranges`` key of
``get_capabilities()``. The checks walk every builder class that takes only a
version, and every mapper class:

* a ``{min, max}`` pair has those two keys only and sits under ``ranges``,
  except the tables ``EXEMPT`` names;
* ``ranges`` is what the builder's mapper answers, not a table of the builder;
* a mapper answers with copies.

A number a builder serves in any other form (a lone maximum, a length limit)
is not read here.
"""

import importlib
import inspect
import json
import pkgutil
from typing import Any, Dict, Iterator, List, Set, Tuple

import pytest

import vyos_builders
from vyos_mappers import CommandMapperRegistry
from vyos_mappers import __path__ as MAPPERS_PATH

VERSIONS = ["1.4", "2026.09.23-0027-rolling"]

# (builder, top-level capabilities key) whose pairs sit outside ``ranges``, and why.
_BY_UNIT = "one bound per unit of an add-to-group timeout, not per leaf"
EXEMPT: Dict[Tuple[str, str], str] = {
    ("AccessListBatchBuilder", "extended_ranges"): "the list numbers that take a destination, not the bound of a leaf",
    ("DHCPServerBatchBuilder", "catalog"): "a catalog row carries the bound of its own leaf",
    ("FirewallFamilyBatchBuilder", "timeout_ranges"): _BY_UNIT,
    ("FirewallIPv4BatchBuilder", "timeout_ranges"): _BY_UNIT,
    ("FirewallIPv6BatchBuilder", "timeout_ranges"): _BY_UNIT,
    ("QoSBatchBuilder", "leaves"): "one table per scope, policy type and leaf",
}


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


def _bounds(value: Any, path: Tuple[str, ...] = ()) -> Iterator[Tuple[Tuple[str, ...], Dict[str, Any]]]:
    """Every dict of a capabilities response with a ``min`` or a ``max``, or an ``x_min`` and an ``x_max``."""
    if isinstance(value, dict):
        split = any(
            key.endswith("_min") and f"{key[:-4]}_max" in value and not isinstance(bound, dict)
            for key, bound in value.items()
        )
        if "min" in value or "max" in value or split:
            yield path, value
        for key, child in value.items():
            yield from _bounds(child, (*path, key))
    elif isinstance(value, (list, tuple)):
        for index, child in enumerate(value):
            yield from _bounds(child, (*path, str(index)))


def _shape_problem(builder: str, path: Tuple[str, ...], bounds: Dict[str, Any]) -> str:
    """Why a served pair is out of shape, or an empty string."""
    if set(bounds) != {"min", "max"}:
        return "not a {min, max} pair"
    if bounds["min"] > bounds["max"]:
        return "min above max"
    if path[-2:-1] != ("ranges",) and (builder, path[0]) not in EXEMPT:
        return "not under `ranges`"
    return ""


def _served_ranges(value: Any) -> Iterator[Dict[str, Any]]:
    """Every ``ranges`` table of a capabilities response, at any depth."""
    if isinstance(value, dict):
        for key, child in value.items():
            if key == "ranges" and all(isinstance(pair, dict) for pair in child.values()):
                yield child
            else:
                yield from _served_ranges(child)


def _own_mappers(builder: Any) -> List[Any]:
    """The mappers a builder holds, on an attribute or in its ``mappers`` table."""
    held: List[Any] = []
    for attribute in vars(builder).values():
        held.extend(attribute.values() if isinstance(attribute, dict) else [attribute])
    return [value for value in held if callable(getattr(value, "ranges", None))]


def _classes_with_ranges() -> Set[type]:
    """Every mapper class whose own body defines ``ranges()``."""
    found = set()
    for info in pkgutil.walk_packages(MAPPERS_PATH, "vyos_mappers."):
        module = importlib.import_module(info.name)
        for _, cls in inspect.getmembers(module, inspect.isclass):
            if cls.__module__ == info.name and "ranges" in vars(cls):
                found.add(cls)
    return found


def test_the_walk_finds_the_builders():
    names = {cls.__name__ for cls in BUILDERS}
    assert {"WebProxyBatchBuilder", "IsisBatchBuilder", "ContainerBatchBuilder"} <= names
    assert len(BUILDERS) > 50


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("cls", BUILDERS, ids=lambda cls: cls.__name__)
def test_every_bound_is_a_finite_pair_under_ranges(cls, version):
    capabilities = cls(version).get_capabilities()
    # A bound JSON cannot carry (infinity) would reach the screen as an error.
    json.dumps(capabilities, allow_nan=False)
    problems = {
        ".".join(path): problem
        for path, bounds in _bounds(capabilities)
        if (problem := _shape_problem(cls.__name__, path, bounds))
    }
    assert not problems


def test_every_exemption_is_used():
    used = {
        (cls.__name__, path[0])
        for cls in BUILDERS
        for version in VERSIONS
        for path, _ in _bounds(cls(version).get_capabilities())
        if path[-2:-1] != ("ranges",)
    }
    assert used == set(EXEMPT)


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("cls", BUILDERS, ids=lambda cls: cls.__name__)
def test_the_served_ranges_are_the_answer_of_the_mapper(monkeypatch, cls, version):
    """Other bounds on the mapper are other bounds in the answer; a table the builder holds does not follow."""
    builder = cls(version)
    served = builder.get_capabilities().get("ranges")
    if served is None:
        return
    mappers = [mapper for mapper in _own_mappers(builder) if mapper.ranges() == served]
    assert len(mappers) == 1, "the builder serves the ranges() of none of its mappers"
    other = {**{key: {"min": 3, "max": 4} for key in served}, "added": {"min": 5, "max": 6}}
    monkeypatch.setattr(mappers[0], "ranges", lambda: other)
    assert builder.get_capabilities()["ranges"] == other


def _all_ranges(mapper: Any) -> Dict[str, Any]:
    """What ``ranges()`` and its narrower siblings (``route_ranges()``, ``option_ranges()``) of a mapper answer."""
    answer: Dict[str, Any] = {}
    for name, method in inspect.getmembers(mapper, inspect.ismethod):
        if name == "ranges" or name.endswith("_ranges"):
            answer.update(method())
    return answer


@pytest.mark.parametrize("version", VERSIONS)
def test_nested_ranges_are_the_answer_of_a_mapper_too(version):
    """The VRF capabilities carry the ranges of each protocol, without the leaves a VRF does not have."""
    answers = [_all_ranges(mapper) for mapper in CommandMapperRegistry.get_all_mappers(version).values()]
    for cls in BUILDERS:
        for ranges in _served_ranges(cls(version).get_capabilities()):
            assert any(ranges.items() <= answer.items() for answer in answers), f"{cls.__name__}: {sorted(ranges)}"


def test_a_mapper_hands_out_copies_of_its_bounds():
    """A caller that edits the answer must not change the next one, on any class with ``ranges()``."""
    checked: Set[type] = set()
    for version in VERSIONS:
        for key, mapper in CommandMapperRegistry.get_all_mappers(version).items():
            if not hasattr(mapper, "ranges"):
                continue
            before = json.dumps(mapper.ranges(), sort_keys=True)
            for bounds in mapper.ranges().values():
                bounds["min"] = -1
            mapper.ranges().clear()
            assert json.dumps(mapper.ranges(), sort_keys=True) == before, key
            checked.update(type(mapper).__mro__)
    assert _classes_with_ranges() - checked == set()


@pytest.mark.parametrize(
    "path, bounds, problem",
    [
        (("ranges", "x"), {"min": 1, "max": 2}, ""),
        (("failover", "ranges", "x"), {"min": 1, "max": 2}, ""),
        (("ranges", "x"), {"min": 1, "max": 2, "default": 1}, "not a {min, max} pair"),
        (("ranges", "x"), {"min": 1}, "not a {min, max} pair"),
        (("features", "x"), {"token_min": 1, "token_max": 2}, "not a {min, max} pair"),
        (("ranges", "x"), {"min": 2, "max": 1}, "min above max"),
        (("features", "x", "range"), {"min": 1, "max": 2}, "not under `ranges`"),
        (("x",), {"min": 1, "max": 2}, "not under `ranges`"),
    ],
)
def test_the_shape_check_sees_each_wrong_form(path, bounds, problem):
    capabilities: Any = bounds
    for key in reversed(path):
        capabilities = {key: capabilities}
    assert [_shape_problem("AnyBuilder", *pair) for pair in _bounds(capabilities)] == [problem]
