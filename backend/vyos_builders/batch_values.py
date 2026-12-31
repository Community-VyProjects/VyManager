"""What a refused batch value says when its last part kept a separator."""

from typing import Any, Callable, Optional, Sequence

from vyos_builders.base import BatchBuilder


def extra_part_note(
    builder: BatchBuilder, call: Callable[..., Any], parts: Sequence[str], separator: str, refusal: ValueError
) -> Optional[str]:
    """The arity of an op refused because of an extra part, else None.

    A split into the op's value count leaves an extra part in the last value,
    where free text may hold the separator, so only a refusal shows that the
    part was one too many: with the first text of the last value alone, ``call``
    refuses in other words or not at all. The same words mean another value, or
    the op itself, was refused. A colon is never looked at: IPv6 and MAC addresses are full of
    them.
    """
    if separator == ":" or not parts or separator not in parts[-1]:
        return None
    last = next((text for text in parts[-1].split(separator) if text), None)
    if last is None or _refusal(builder, call, [*parts[:-1], last]) == str(refusal):
        return None
    count = len(parts)
    values, where = ("value", "it") if count == 1 else ("values", "the last")
    return f"takes {count} {values} and reads any further '{separator}' as part of {where}"


def _refusal(builder: BatchBuilder, call: Callable[..., Any], parts: Sequence[str]) -> Optional[str]:
    """The text ``call`` refuses the parts with; what it queues is taken back."""
    queued = builder.get_operations()
    try:
        call(*parts)
    except ValueError as e:
        return str(e)
    finally:
        builder._operations[:] = queued
    return None
