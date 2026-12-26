"""Interface-name checks for the golden rows of a routing builder test."""

import inspect

import pytest

# Parameter names the routing builders give an interface name.
INTERFACE_PARAMETERS = ("iface", "interface", "dhcp_interface", "excl_iface")
# An op that sets an interface leaf takes the name as its value: ``set_..._interface(..., value)``.
INTERFACE_LEAF_SUFFIX = "_interface"

VERSIONS = ("1.4", "1.5")

# A space (inside and leading), a comma, a quote, a line break, control characters and an empty name.
BAD_NAMES = ("eth 0", " eth0", "eth0,eth1", "eth'0", 'eth"0', "eth\n0", "eth0\x00", "eth0\x07", "")
# pim6reg exists on both labs outside the template regex; the labs take it.
GOOD_NAMES = ("pim6reg", "eth0.100", "pod-test")


def names_an_interface(method, parameter):
    """Whether this parameter of a builder op holds an interface name."""
    return parameter in INTERFACE_PARAMETERS or (parameter == "value" and method.endswith(INTERFACE_LEAF_SUFFIX))


def interface_ops(builder_cls):
    """Every set/delete op of the builder that takes an interface name."""
    return {
        name
        for name, func in inspect.getmembers(builder_cls, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
        and any(names_an_interface(name, parameter) for parameter in inspect.signature(func).parameters)
    }


def interface_arguments(builder_cls, cases):
    """``(method, args, index)`` for each golden-row argument that names an interface."""
    rows = []
    for method, args, *_ in cases:
        parameters = list(inspect.signature(getattr(builder_cls, method)).parameters)[1:]
        for index, name in enumerate(parameters[: len(args)]):
            if names_an_interface(method, name):
                rows.append((method, tuple(args), index))
    return list(dict.fromkeys(rows))


def interface_rows(builder_cls, cases, versions=VERSIONS):
    """``(version, method, args, index)`` for each interface argument of the golden rows, on each version."""
    return [(version, *row) for version in versions for row in interface_arguments(builder_cls, cases)]


def check_interface_argument(builder_cls, version, method, args, index, bad_names=BAD_NAMES):
    """A bad name raises before any op is queued; a name the labs take reaches the path."""

    def run(name):
        builder = builder_cls(version=version)
        getattr(builder, method)(*args[:index], name, *args[index + 1 :])
        return builder.get_operations()

    expected = run(args[index])
    assert expected
    for name in bad_names:
        builder = builder_cls(version=version)
        with pytest.raises(ValueError, match=" must be an interface name$"):
            getattr(builder, method)(*args[:index], name, *args[index + 1 :])
        assert builder.get_operations() == []
    for name in GOOD_NAMES:
        operations = run(name)
        assert any(name in operation["path"] for operation in operations)
        restored = [
            {**operation, "path": [args[index] if part == name else part for part in operation["path"]]}
            for operation in operations
        ]
        assert restored == expected
