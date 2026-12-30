"""Interface-name checks for the golden rows of a routing builder test, and the
rule that says which parameter of a builder op or mapper path method holds an
interface name (the project lock in ``test_interface_names_checked.py`` reads it too)."""

import inspect
import re

from tests.value_check_rows import argument_rows, check_refused_argument

# Parameter names the routing builders and mappers give an interface name.
INTERFACE_PARAMETERS = ("iface", "interface", "dhcp_interface", "interface_name", "excl_iface")
# A method of an interface leaf takes the name as its value: ``set_..._interface(..., value)``,
# and the mapper's ``get_..._interface_delete(..., value)`` / ``..._interface_path(..., value)``.
# A further leaf below an interface (``..._interface_distance``) takes that leaf's value instead.
INTERFACE_LEAF = re.compile(r"_interface(?:_delete|_path)*\Z")

VERSIONS = ("1.4", "1.5")

# A space (inside and leading), a comma, a quote, a line break, control characters (DEL too),
# a non-ASCII letter and an empty name.
BAD_NAMES = ("eth 0", " eth0", "eth0,eth1", "eth'0", 'eth"0', "eth\n0", "eth0\x00", "eth0\x07", "eth\x7f", "eth\u00e9", "")
# pim6reg exists on both labs outside the template regex; the labs take it.
GOOD_NAMES = ("pim6reg", "eth0.100", "pod-test")


def names_an_interface(method, parameter):
    """Whether this parameter of a builder op or mapper path method holds an interface name."""
    return parameter in INTERFACE_PARAMETERS or (parameter == "value" and INTERFACE_LEAF.search(method) is not None)


def interface_ops(builder_cls):
    """Every set/delete op of the builder that takes an interface name."""
    return {
        name
        for name, func in inspect.getmembers(builder_cls, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
        and any(names_an_interface(name, parameter) for parameter in inspect.signature(func).parameters)
    }


def interface_rows(builder_cls, cases, versions=VERSIONS):
    """``(version, method, args, index)`` for each interface argument of the golden rows, on each version."""
    return argument_rows(builder_cls, cases, names_an_interface, versions)


def check_interface_argument(builder_cls, version, method, args, index, bad_names=BAD_NAMES):
    """A bad name raises before any op is queued; a name the labs take reaches the path."""

    def make_builder():
        return builder_cls(version=version)

    def run(name):
        builder = make_builder()
        getattr(builder, method)(*args[:index], name, *args[index + 1 :])
        return builder.get_operations()

    check_refused_argument(make_builder, method, args, index, bad_names, " must be an interface name$")
    expected = run(args[index])
    for name in GOOD_NAMES:
        operations = run(name)
        assert any(name in operation["path"] for operation in operations)
        restored = [
            {**operation, "path": [args[index] if part == name else part for part in operation["path"]]}
            for operation in operations
        ]
        assert restored == expected
