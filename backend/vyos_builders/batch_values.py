"""What the splits of a packed batch value say when the last part kept a separator."""

from typing import Optional, Sequence


def kept_separator(parts: Sequence[str], separator: str) -> Optional[str]:
    """The arity of an op whose last part holds the separator, else None.

    A split into the op's value count leaves an extra part in the last value,
    where free text may hold the separator, so only a refused value shows that
    the part was one too many. A colon says nothing: IPv6 and MAC addresses
    are full of them.
    """
    if separator == ":" or not parts or separator not in parts[-1]:
        return None
    count = len(parts)
    values, last = ("value", "it") if count == 1 else ("values", "the last")
    return f"takes {count} {values} and reads any further '{separator}' as part of {last}"
