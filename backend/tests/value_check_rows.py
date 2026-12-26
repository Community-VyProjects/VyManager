"""Checks the builder tests share for values that go through ``vyos_builders.value_checks``."""

import inspect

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


def check_padded_number_reaches_the_path(builder, method, args):
    """Both labs take ``010`` on a numeric leaf, and a numeric tag keeps the spelling it was created with."""
    getattr(builder, method)(*args)
    assert builder.get_operations()[0]["path"][-1] == args[-1]


def check_trimmed_value_reaches_the_path(builder, method, args, path):
    """An op that trimmed its value on beta still does, and the shared check sees the trimmed text."""
    getattr(builder, method)(*args)
    assert builder.get_operations() == [{"op": "set", "path": path}]
