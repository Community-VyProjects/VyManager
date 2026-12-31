"""Resolve client-supplied batch operation names onto a builder.

Routers must not getattr(builder, operation.op) themselves. The denylist
lived in each file and drifted; one helper is the only allowed dispatch.
"""

import inspect
import re
from contextlib import contextmanager
from typing import Any, Callable, Collection, FrozenSet, Iterator, List, Mapping, Optional, Sequence, Union

from fastapi import HTTPException

from vyos_builders.batch_values import kept_separator

# Plumbing every batch builder exposes. Underscore-prefixed names are also
# rejected. If a builder defines _INTERNAL_BUILDER_METHODS, those names are
# unioned in.
INTERNAL_BUILDER_METHODS: FrozenSet[str] = frozenset({
    "add_set",
    "add_delete",
    "add_multiple_sets",
    "get_operations",
    "is_empty",
    "clear",
    "operation_count",
    "get_capabilities",
    "get_version",
    "build",
})


def internal_builder_methods(builder: Any) -> FrozenSet[str]:
    """Names a builder (class or instance) exposes that are never batch ops."""
    extra = getattr(builder, "_INTERNAL_BUILDER_METHODS", None)
    return INTERNAL_BUILDER_METHODS | frozenset(extra) if extra else INTERNAL_BUILDER_METHODS


def resolve_batch_method(builder: Any, op: str) -> Callable[..., Any]:
    """Return builder.op if it is a public callable, else HTTP 400."""
    if not isinstance(op, str) or not op or op.startswith("_"):
        raise HTTPException(status_code=400, detail=f"Invalid operation: {op}")
    if op in internal_builder_methods(builder):
        raise HTTPException(status_code=400, detail=f"Invalid operation: {op}")
    method = getattr(builder, op, None)
    if not callable(method):
        raise HTTPException(status_code=400, detail=f"Unknown operation: {op}")
    return method


@contextmanager
def naming_a_kept_separator(
    op: str, method: Callable[..., Any], parts: Sequence[str], separator: str
) -> Iterator[None]:
    """Run method with parts split from a value; a refused value says when an extra part caused it.

    The builder's text names the last value alone ("redistribute bgp,10 is not
    supported"), so op and its value count go in front. A method with a
    defaulted parameter counts its values itself (a packed VRF protocol op, a
    DHCP catalog option), and its text stays as it is.
    """
    try:
        yield
    except ValueError as e:
        note = kept_separator(parts, separator)
        optional = any(
            param.default is not inspect.Parameter.empty for param in inspect.signature(method).parameters.values()
        )
        if note is None or optional:
            raise
        raise ValueError(f"Operation {op} {note}: {e}") from e


def call_comma_batch_op(
    builder: Any,
    op: str,
    value: Optional[str],
    *,
    may_be_empty: Collection[str] = (),
    name_pattern: Optional[re.Pattern[str]] = None,
) -> None:
    """Resolve op and call it with value split on commas, else HTTP 400.

    The value is split into as many parts as the method has parameters, so a
    comma inside the last argument is kept; when the builder then refuses the
    value, the error names the op's value count. A zero-arg op rejects a value:
    calling it anyway drops the value and runs the wider op (delete_interfaces
    for a delete_interface that lost its name).

    may_be_empty names parameters of a multi-arg op whose part may be an empty
    string, for a leaf the device commits with an empty value (an event-handler
    environment variable). Every other part, and the whole value, must be set.

    name_pattern, when given, must match the whole first argument the method
    receives (an object name), so a single-arg op cannot take "name,extra".

    Trailing parameters with a default (a packed VRF protocol op takes
    ``(vrf_name, value=None)``) may be left out of the value; every parameter
    without one must be given.
    """
    method = resolve_batch_method(builder, op)
    parameters = inspect.signature(method).parameters
    params = list(parameters)
    count = len(params)
    required = sum(1 for param in parameters.values() if param.default is inspect.Parameter.empty)
    if count == 0:
        if value:
            raise HTTPException(status_code=400, detail=f"Operation {op} takes no value")
        method()
        return
    if not value:
        raise HTTPException(status_code=400, detail=f"Operation {op} requires a value")
    parts = value.split(",", count - 1)
    if len(parts) < required or not all(
        part or name in may_be_empty for name, part in zip(params, parts)
    ):
        raise HTTPException(status_code=400, detail=f"Operation {op} requires {required} values")
    if name_pattern is not None and not name_pattern.fullmatch(parts[0]):
        detail = f"Invalid name in operation '{op}'."
        note = kept_separator(parts, ",") if count == 1 else None
        raise HTTPException(status_code=400, detail=f"Operation {op} {note}: {detail}" if note else detail)
    with naming_a_kept_separator(op, method, parts, ","):
        method(*parts)


def call_item_batch_op(
    builder: Any,
    op: str,
    item_name: Union[str, int],
    value: Optional[str],
    *,
    blank_is_missing: bool = True,
    separator: str = "|",
    bound: Optional[Mapping[str, Optional[Union[str, int]]]] = None,
) -> None:
    """Resolve op and call it with item_name plus value split on separator, else HTTP 400.

    The first parameter is the request's item_name (a name, or a rule number);
    the value fills the rest, split into as many parts as remain, so the
    separator inside the last argument is kept; when the builder then refuses
    the value, the error names the op's value count. An item-only op rejects a
    value: calling it anyway drops the value and runs the wider op
    (delete_interface for a delete that lost its leaf). A whitespace-only value
    or part counts as missing unless blank_is_missing is False, for a feature
    whose leaves (passwords, secrets) accept spaces.

    bound maps a later parameter name to a request-level id (a pool number
    under a rule). An op with that parameter requires the id; an op without
    it rejects one, for the same reason an item-only op rejects a value.
    """
    method = resolve_batch_method(builder, op)
    params = list(inspect.signature(method).parameters)
    if not params:
        # Not an item op: there is no parameter to bind item_name to.
        raise HTTPException(status_code=400, detail=f"Invalid operation: {op}")
    bound = bound or {}
    for name, bound_value in bound.items():
        if name in params[1:] and bound_value is None:
            raise HTTPException(status_code=400, detail=f"Operation {op} requires {name}")
        if name not in params[1:] and bound_value is not None:
            raise HTTPException(status_code=400, detail=f"Operation {op} takes no {name}")
    count = len([name for name in params[1:] if name not in bound])
    if count == 0:
        if value:
            raise HTTPException(status_code=400, detail=f"Operation {op} takes no value")
        parts: List[str] = []
    else:
        def present(text: str) -> bool:
            return bool(text.strip()) if blank_is_missing else bool(text)

        if value is None or not present(value):
            raise HTTPException(status_code=400, detail=f"Operation {op} requires a value")
        parts = value.split(separator, count - 1)
        if len(parts) != count or not all(present(part) for part in parts):
            raise HTTPException(status_code=400, detail=f"Operation {op} requires {count} values")
    values = iter(parts)
    with naming_a_kept_separator(op, method, parts, separator):
        method(item_name, *(bound[name] if name in bound else next(values) for name in params[1:]))
