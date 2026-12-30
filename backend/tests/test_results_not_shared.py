"""Project-wide lock: no mapper method and no builder's capabilities hand out an object they keep.

A method that returns a module-level path (``return BASE``) gives every caller
the same list, so one caller that changes it changes the path of every later
call. Every public method of every registered mapper is called again with the
same arguments, on the same mapper and on another one: no list, dict or set of
the first result, at any depth, may turn up in the later results.

``calls`` of ``test_interface_names_checked`` has the arguments, and that file
fails for a method it finds none for. It leaves out the ``require_`` checks that
take an argument, which return nothing. A method is read with those sample
arguments only, not on every branch, and ``parse_config`` with no config.
The capabilities of every builder are read twice the same way.
"""

import copy
import inspect
from typing import Any, Callable, Dict, Iterator, List, Mapping, Tuple

import pytest

from tests.interface_name_ops import VERSIONS
from tests.test_interface_names_checked import FEATURES, calls
from tests.test_served_ranges import BUILDERS, Served
from vyos_mappers import CommandMapperRegistry


def mutable_parts(value: Any) -> Dict[int, Any]:
    """Every list, dict and set of a result by id, the result itself among them."""
    found = {id(value): value} if isinstance(value, (list, dict, set)) else {}
    parts: Tuple[Any, ...] = ()
    if isinstance(value, Mapping):
        parts = tuple(value.values())
    elif isinstance(value, (list, tuple)):
        parts = tuple(value)
    for part in parts:
        found.update(mutable_parts(part))
    return found


def shares_a_part(first: Callable[..., Any], again: Callable[..., Any], arguments: Tuple[Any, ...]) -> bool:
    """Whether two calls return a common list, dict or set. Each call gets its own arguments."""
    # Both results are held here, so no id is given out twice.
    before = mutable_parts(first(*copy.deepcopy(arguments)))
    after = mutable_parts(again(*copy.deepcopy(arguments)))
    return not before.keys().isdisjoint(after)


def method_calls(feature: str, version: str) -> Iterator[Tuple[str, Tuple[Any, ...]]]:
    """(method, arguments) of every public method of a feature's mapper."""
    for name, method in inspect.getmembers(CommandMapperRegistry.get_mapper(feature, version), inspect.ismethod):
        if name.startswith("_"):
            continue
        if not inspect.signature(method).parameters:
            yield name, ()
        for arguments in calls(version)[feature].get(name, []):
            yield name, arguments


@pytest.mark.parametrize("feature, version", FEATURES)
def test_no_method_returns_an_object_it_keeps(feature: str, version: str) -> None:
    mapper = CommandMapperRegistry.get_mapper(feature, version)
    other = CommandMapperRegistry.get_mapper(feature, version)
    shared: List[str] = [
        name
        for name, arguments in method_calls(feature, version)
        if any(shares_a_part(getattr(mapper, name), getattr(again, name), arguments) for again in (mapper, other))
    ]
    assert not shared, f"{type(mapper).__name__} returns its own object; return a copy, as in list(BASE) or dict(TABLE): {shared}"


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("served", BUILDERS, ids=str)
def test_no_capabilities_return_an_object_the_builder_keeps(served: Served, version: str) -> None:
    builder = served.build(version)
    for again in (builder, served.build(version)):
        assert not shares_a_part(builder.get_capabilities, again.get_capabilities, ())


def test_a_shared_object_is_found() -> None:
    kept = ["service", "sample"]
    for returned in (lambda: kept, lambda: {"path": kept}, lambda: (kept, "sample"), lambda: [{"rows": [kept]}]):
        assert shares_a_part(returned, returned, ())
    for returned in (lambda: list(kept), lambda: kept + ["leaf"], lambda: tuple(kept), lambda: {"path": kept[:]}):
        assert not shares_a_part(returned, returned, ())
