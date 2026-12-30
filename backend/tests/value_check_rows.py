"""Checks the builder tests share for values that go through ``vyos_builders.value_checks``."""

import inspect
import re

import pytest

# Names the lab tag regex of ``protocols bfd profile`` refuses: empty, 33
# characters, a dot, a space and a non-ASCII letter.
BAD_BFD_PROFILE_NAMES = ("", "a" * 33, "core.1", "core 1", "cor\u00e9")
BFD_PROFILE_REFUSAL = " must be 1-32 letters, digits, hyphens or underscores$"
# Names the lab ``policy route-map`` tag regex refuses.
BAD_ROUTE_MAP_NAMES = ("", ".RM", "RM 1", "RM,1", "RM\u00e9", "RM\n")
ROUTE_MAP_REFUSAL = (
    " must start with a letter, digit, hyphen or underscore and contain only "
    "letters, digits, hyphen, underscore, dot and plus$"
)


def named(*parameters):
    """A test for ``argument_rows``: the parameter has one of these names, whatever the method."""
    return lambda _method, parameter: parameter in parameters


def argument_rows(builder_cls, cases, selects, versions):
    """``(version, method, args, index)`` for each golden-row argument that ``selects(method, parameter)`` picks."""
    rows = []
    for method, args, *_ in cases:
        parameters = list(inspect.signature(getattr(builder_cls, method)).parameters)[1:]
        for index, parameter in enumerate(parameters[: len(args)]):
            if selects(method, parameter):
                rows.append((method, tuple(args), index))
    return [(version, *row) for version in versions for row in dict.fromkeys(rows)]


def padded_argument_rows(builder_cls, cases, selects, versions):
    """``(version, method, args, stored)``: each golden-row number ``selects`` picks, written with a leading zero."""
    rows = []
    for version, method, args, index in argument_rows(builder_cls, cases, selects, versions):
        assert args[index].isascii() and args[index].isdigit(), f"{method}: {args[index]!r} is not a number"
        stored = "0" + args[index]
        rows.append((version, method, (*args[:index], stored, *args[index + 1 :]), stored))
    return rows


def check_refused_argument(make_builder, method, args, index, bad_values, refusal):
    """Each bad value raises with the shared text before an op is queued; the golden value is queued."""
    builder = make_builder()
    getattr(builder, method)(*args)
    assert builder.get_operations()
    for bad in bad_values:
        builder = make_builder()
        with pytest.raises(ValueError, match=refusal):
            getattr(builder, method)(*args[:index], bad, *args[index + 1 :])
        assert builder.get_operations() == []


def number_refusal(label, low, high):
    """The text the shared ``number`` and ``stored_number`` refuse with, as a pattern of the whole message."""
    return f"^{re.escape(label)} must be a number from {low} to {high}$"


def check_padded_leaf_is_refused(make_builder, method, args, plain, refusal):
    """A number an op writes is a plain decimal (the shared ``number``): no leading zero.

    ``args`` end in the padded value of a numeric leaf. It raises with the
    refusal text before an op is queued; the same number without its zeros
    (``plain``) is queued, so the zero is what is refused.
    """
    assert args[-1] != plain and plain.strip() == plain
    builder = make_builder()
    with pytest.raises(ValueError, match=refusal):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []
    getattr(builder, method)(*args[:-1], plain)
    assert builder.get_operations()


def check_stored_number_reaches_the_path(builder, method, args, stored):
    """A number that names what the router may hold (the shared ``stored_number``) keeps its spelling.

    ``stored`` is the argument with leading zeros: a numeric tag, a leaf that
    picks such a tag, or the value a delete names. The CLI stores ``010`` as
    its own node beside ``10``, so every queued path holds it unchanged.
    """
    assert stored in args and stored.startswith("0") and len(stored) > 1
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert operations and all(stored in operation["path"] for operation in operations)


def check_trimmed_value_reaches_the_path(builder, method, args, path):
    """An op that trimmed its value on beta still does, and the shared check sees the trimmed text."""
    getattr(builder, method)(*args)
    assert builder.get_operations() == [{"op": "set", "path": path}]
