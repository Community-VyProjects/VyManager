"""Batch getattr dispatch must go through resolve_batch_method."""

import importlib
import inspect
import pkgutil
import re

import pytest
from fastapi import HTTPException

import vyos_builders

from batch_dispatch import (
    INTERNAL_BUILDER_METHODS,
    call_comma_batch_op,
    call_item_batch_op,
    internal_builder_methods,
    resolve_batch_method,
)
from vyos_builders.base import BatchBuilder
from vyos_builders.ospf.ospf_batch_builder import OspfBatchBuilder
from vyos_builders.value_checks import choice, number, supported
from tests.kept_separator_detail import kept_separator_detail


def test_rejects_plumbing_names():
    builder = OspfBatchBuilder(version="1.4")
    for op in ("add_set", "get_operations", "get_capabilities", "is_empty"):
        with pytest.raises(HTTPException) as ei:
            resolve_batch_method(builder, op)
        assert ei.value.status_code == 400
        assert "Invalid" in ei.value.detail


def test_rejects_underscore_and_empty():
    builder = OspfBatchBuilder(version="1.4")
    for op in ("_operations", "_check", ""):
        with pytest.raises(HTTPException) as ei:
            resolve_batch_method(builder, op)
        assert ei.value.status_code == 400


def test_rejects_unknown():
    builder = OspfBatchBuilder(version="1.4")
    with pytest.raises(HTTPException) as ei:
        resolve_batch_method(builder, "not_a_real_method")
    assert ei.value.status_code == 400
    assert "Unknown" in ei.value.detail


def test_allows_real_builder_method():
    builder = OspfBatchBuilder(version="1.4")
    method = resolve_batch_method(builder, "set_redistribute")
    assert callable(method)
    assert "add_set" in INTERNAL_BUILDER_METHODS


def _builder_classes():
    """Every class defined in a module under ``vyos_builders``."""
    found = set()
    for info in pkgutil.walk_packages(vyos_builders.__path__, "vyos_builders."):
        module = importlib.import_module(info.name)
        found |= {cls for _, cls in inspect.getmembers(module, inspect.isclass) if cls.__module__ == info.name}
    return found


def test_a_builder_names_only_internal_methods_of_its_own():
    """``_INTERNAL_BUILDER_METHODS`` adds to the shared denylist; repeating a shared name does nothing."""
    declaring = [cls for cls in _builder_classes() if "_INTERNAL_BUILDER_METHODS" in vars(cls)]
    assert declaring
    for cls in declaring:
        own = cls._INTERNAL_BUILDER_METHODS
        assert own and not own & INTERNAL_BUILDER_METHODS, cls.__name__
        assert all(callable(getattr(cls, name, None)) and not name.startswith("_") for name in own), cls.__name__
        assert internal_builder_methods(cls) == INTERNAL_BUILDER_METHODS | own


class _CommaBuilder(BatchBuilder):
    """Records the calls call_comma_batch_op makes."""

    def __init__(self):
        super().__init__("1.5")
        self.calls = []

    def delete_all(self):
        self.calls.append(("delete_all",))

    def delete_one(self, name):
        self.calls.append(("delete_one", name))

    def set_pair(self, name, value):
        self.calls.append(("set_pair", name, value))

    def set_packed(self, name, value=None):
        self.calls.append(("set_packed", name, value))


class _ItemBuilder:
    """Records the calls call_item_batch_op makes."""

    def __init__(self):
        self.calls = []

    def delete_all(self):
        self.calls.append(("delete_all",))

    def delete_item(self, item):
        self.calls.append(("delete_item", item))

    def set_leaf(self, item, value):
        self.calls.append(("set_leaf", item, value))

    def set_pair(self, item, key, value):
        self.calls.append(("set_pair", item, key, value))


def test_item_op_binds_the_item_and_splits_the_rest():
    builder = _ItemBuilder()
    call_item_batch_op(builder, "delete_item", "eth1", None)
    call_item_batch_op(builder, "delete_item", "eth1", "")
    call_item_batch_op(builder, "set_leaf", "eth1", "a|b")
    call_item_batch_op(builder, "set_pair", "eth1", "k|v|w")
    assert builder.calls == [
        ("delete_item", "eth1"),
        ("delete_item", "eth1"),
        ("set_leaf", "eth1", "a|b"),
        ("set_pair", "eth1", "k", "v|w"),
    ]


@pytest.mark.parametrize("value", ["mode", "  "])
def test_item_only_op_with_a_value_is_400(value):
    """A value on an item-only op must not run the wider op."""
    builder = _ItemBuilder()
    with pytest.raises(HTTPException) as ei:
        call_item_batch_op(builder, "delete_item", "eth1", value)
    assert ei.value.status_code == 400
    assert ei.value.detail == "Operation delete_item takes no value"
    assert builder.calls == []


@pytest.mark.parametrize("op, value, detail", [
    ("delete_all", None, "Invalid operation: delete_all"),
    ("delete_all", "x", "Invalid operation: delete_all"),
    ("set_leaf", None, "Operation set_leaf requires a value"),
    ("set_leaf", "", "Operation set_leaf requires a value"),
    ("set_leaf", "  ", "Operation set_leaf requires a value"),
    ("set_pair", "k", "Operation set_pair requires 2 values"),
    ("set_pair", "k|", "Operation set_pair requires 2 values"),
    ("set_pair", " |v", "Operation set_pair requires 2 values"),
    ("no_such_op", "x", "Unknown operation: no_such_op"),
    ("_private", None, "Invalid operation: _private"),
])
def test_item_op_bad_input_is_400(op, value, detail):
    builder = _ItemBuilder()
    with pytest.raises(HTTPException) as ei:
        call_item_batch_op(builder, op, "eth1", value)
    assert ei.value.status_code == 400
    assert ei.value.detail == detail
    assert builder.calls == []


def test_item_op_keeps_a_blank_value_when_blank_is_not_missing():
    builder = _ItemBuilder()
    call_item_batch_op(builder, "set_leaf", "eth1", "  ", blank_is_missing=False)
    call_item_batch_op(builder, "set_pair", "eth1", " | ", blank_is_missing=False)
    assert builder.calls == [
        ("set_leaf", "eth1", "  "),
        ("set_pair", "eth1", " ", " "),
    ]


@pytest.mark.parametrize("op, value, detail", [
    ("set_leaf", None, "Operation set_leaf requires a value"),
    ("set_leaf", "", "Operation set_leaf requires a value"),
    ("set_pair", "k|", "Operation set_pair requires 2 values"),
    ("set_pair", "|v", "Operation set_pair requires 2 values"),
    ("delete_item", " ", "Operation delete_item takes no value"),
])
def test_item_op_without_blank_check_still_rejects_missing_parts(op, value, detail):
    builder = _ItemBuilder()
    with pytest.raises(HTTPException) as ei:
        call_item_batch_op(builder, op, "eth1", value, blank_is_missing=False)
    assert ei.value.status_code == 400
    assert ei.value.detail == detail
    assert builder.calls == []


def test_item_op_splits_on_the_given_separator():
    builder = _ItemBuilder()
    call_item_batch_op(builder, "set_pair", 100, "address-group:T-A:B", separator=":")
    call_item_batch_op(builder, "set_leaf", 100, "a|b:c", separator=":")
    assert builder.calls == [
        ("set_pair", 100, "address-group", "T-A:B"),
        ("set_leaf", 100, "a|b:c"),
    ]
    with pytest.raises(HTTPException) as ei:
        call_item_batch_op(builder, "set_pair", 100, "k|v", separator=":")
    assert ei.value.detail == "Operation set_pair requires 2 values"
    with pytest.raises(HTTPException) as ei:
        call_item_batch_op(builder, "delete_item", 100, "x", separator=":")
    assert ei.value.detail == "Operation delete_item takes no value"


class _BoundBuilder(_ItemBuilder):
    """Item ops plus ops under a request-level sub-id (a pool of a rule)."""

    def delete_pool(self, item, pool):
        self.calls.append(("delete_pool", item, pool))

    def set_pool_leaf(self, item, pool, value):
        self.calls.append(("set_pool_leaf", item, pool, value))


def test_item_op_binds_a_named_request_id():
    builder = _BoundBuilder()
    call_item_batch_op(builder, "delete_pool", 100, None, bound={"pool": 2})
    call_item_batch_op(builder, "set_pool_leaf", 100, "1-65535|x", bound={"pool": 2})
    call_item_batch_op(builder, "delete_item", 100, None, bound={"pool": None})
    call_item_batch_op(builder, "set_leaf", 100, "v", bound={"pool": None})
    assert builder.calls == [
        ("delete_pool", 100, 2),
        ("set_pool_leaf", 100, 2, "1-65535|x"),
        ("delete_item", 100),
        ("set_leaf", 100, "v"),
    ]


@pytest.mark.parametrize("op, pool, value, detail", [
    ("delete_pool", None, None, "Operation delete_pool requires pool"),
    ("set_pool_leaf", None, "v", "Operation set_pool_leaf requires pool"),
    ("delete_item", 1, None, "Operation delete_item takes no pool"),
    ("set_leaf", 1, "v", "Operation set_leaf takes no pool"),
    ("delete_pool", 1, "address", "Operation delete_pool takes no value"),
    ("set_pool_leaf", 1, None, "Operation set_pool_leaf requires a value"),
    ("set_pool_leaf", 1, " ", "Operation set_pool_leaf requires a value"),
])
def test_item_op_bound_id_bad_input_is_400(op, pool, value, detail):
    builder = _BoundBuilder()
    with pytest.raises(HTTPException) as ei:
        call_item_batch_op(builder, op, 100, value, bound={"pool": pool})
    assert ei.value.status_code == 400
    assert ei.value.detail == detail
    assert builder.calls == []


def test_comma_op_splits_into_the_parameter_count():
    builder = _CommaBuilder()
    call_comma_batch_op(builder, "delete_all", None)
    call_comma_batch_op(builder, "delete_all", "")
    call_comma_batch_op(builder, "delete_one", "a,b")
    call_comma_batch_op(builder, "set_pair", "eth0,192.0.2.1,9")
    assert builder.calls == [
        ("delete_all",),
        ("delete_all",),
        ("delete_one", "a,b"),
        ("set_pair", "eth0", "192.0.2.1,9"),
    ]


def test_comma_op_allows_an_empty_part_only_for_named_params():
    """may_be_empty lets the named part be blank; the other parts and the whole value stay required."""
    builder = _CommaBuilder()
    call_comma_batch_op(builder, "set_pair", "eth0,", may_be_empty=("value",))
    assert builder.calls == [("set_pair", "eth0", "")]
    for value, detail in (
        (",x", "Operation set_pair requires 2 values"),
        ("eth0", "Operation set_pair requires 2 values"),
        ("", "Operation set_pair requires a value"),
        (None, "Operation set_pair requires a value"),
    ):
        with pytest.raises(HTTPException) as ei:
            call_comma_batch_op(builder, "set_pair", value, may_be_empty=("value",))
        assert ei.value.status_code == 400
        assert ei.value.detail == detail
    with pytest.raises(HTTPException) as ei:
        call_comma_batch_op(builder, "delete_one", "", may_be_empty=("name",))
    assert ei.value.detail == "Operation delete_one requires a value"
    assert builder.calls == [("set_pair", "eth0", "")]


def test_comma_op_name_pattern_matches_the_whole_first_argument():
    """name_pattern checks the part the method receives, so a one-arg op cannot take "a,b"."""
    pattern = re.compile(r"[a-z0-9]+")
    builder = _CommaBuilder()
    call_comma_batch_op(builder, "delete_one", "eth0", name_pattern=pattern)
    call_comma_batch_op(builder, "set_pair", "eth0,x,y", name_pattern=pattern)
    call_comma_batch_op(builder, "delete_all", None, name_pattern=pattern)
    assert builder.calls == [
        ("delete_one", "eth0"),
        ("set_pair", "eth0", "x,y"),
        ("delete_all",),
    ]
    for op, value, extra in (
        ("delete_one", "eth0,x", True),
        ("delete_one", "eth0\n", False),
        ("set_pair", "ETH0,x", False),
        ("set_pair", " eth0,x", False),
        # The name is a part of its own here: the comma in the value is not why it is refused.
        ("set_pair", "ETH0,x,y", False),
    ):
        with pytest.raises(ValueError) as error:
            call_comma_batch_op(builder, op, value, name_pattern=pattern)
        refusal = f"Invalid name in operation '{op}'."
        assert str(error.value) == (kept_separator_detail(op, 1, refusal) if extra else refusal)
    # The one-value op was tried once more without the extra part.
    assert builder.calls[3:] == [("delete_one", "eth0")]


class _RefusingBuilder(BatchBuilder):
    """Refuses a protocol or a metric like the routing builders do."""

    def __init__(self):
        super().__init__("1.5")
        self.add_set(["earlier"])

    def set_metric(self, protocol, metric):
        choice("protocol", protocol, ("bgp", "ospf"))
        return self.add_set(["redistribute", protocol, "metric", number("metric", metric, {"min": 1, "max": 16})])

    def delete_metric(self, protocol):
        return self.add_delete(["redistribute", supported("redistribute", protocol, ("bgp", "ospf")), "metric"])

    def delete_gated(self, protocol):
        raise ValueError("gated is not supported on this device")

    def set_packed(self, name, value=None):
        return self.set_metric(name, value)


METRIC = "metric must be a number from 1 to 16"
PROTOCOL = "protocol must be one of: bgp, ospf"


@pytest.mark.parametrize("op, value, refusal, count", [
    ("delete_metric", "rip", "redistribute rip is not supported on this device", None),
    ("delete_metric", "bgp,10", "redistribute bgp,10 is not supported on this device", 1),
    ("delete_metric", "bgp,", "redistribute bgp, is not supported on this device", 1),
    ("delete_metric", ",bgp", "redistribute ,bgp is not supported on this device", 1),
    ("set_metric", "bgp,17", METRIC, None),
    ("set_metric", "bgp,10,20", METRIC, 2),
    # Refused without the extra part as well: the metric, another argument, the op itself.
    ("set_metric", "bgp,17,20", METRIC, None),
    ("set_metric", "rip,10,20", PROTOCOL, None),
    # The last value starts with the comma, or is nothing else.
    ("set_metric", "bgp,,10", METRIC, 2),
    ("set_metric", "rip,,10", PROTOCOL, None),
    ("set_metric", "bgp,,", METRIC, None),
    ("set_metric", "rip,,", PROTOCOL, None),
    ("delete_gated", "bgp,10", "gated is not supported on this device", None),
    # A defaulted parameter: the method counts its values itself.
    ("set_packed", "bgp,10,20", METRIC, None),
])
def test_comma_op_refused_for_an_extra_part_names_the_value_count(op, value, refusal, count):
    builder = _RefusingBuilder()
    with pytest.raises(ValueError) as error:
        call_comma_batch_op(builder, op, value)
    assert str(error.value) == (kept_separator_detail(op, count, refusal) if count else refusal)
    # Nothing of the op is queued, the try without the extra part included.
    assert builder.get_operations() == [{"op": "set", "path": ["earlier"]}]


@pytest.mark.parametrize("item, value, separator, refusal, extra", [
    ("bgp", "17", "|", METRIC, False),
    ("bgp", "10|20", "|", METRIC, True),
    ("bgp", "10,20", ",", METRIC, True),
    ("bgp", "10,20", "|", METRIC, False),
    # The item is refused, not the value.
    ("rip", "10|20", "|", PROTOCOL, False),
    # IPv6 and MAC addresses are full of colons, so one says nothing about the count.
    ("bgp", "10:20", ":", METRIC, False),
])
def test_item_op_refused_for_an_extra_part_names_the_value_count(item, value, separator, refusal, extra):
    builder = _RefusingBuilder()
    with pytest.raises(ValueError) as error:
        call_item_batch_op(builder, "set_metric", item, value, separator=separator)
    assert str(error.value) == (kept_separator_detail("set_metric", 1, refusal, separator) if extra else refusal)
    assert builder.get_operations() == [{"op": "set", "path": ["earlier"]}]


def test_comma_op_zero_arg_with_a_value_is_400():
    """A value on a zero-arg op must not run the wider op."""
    builder = _CommaBuilder()
    with pytest.raises(HTTPException) as ei:
        call_comma_batch_op(builder, "delete_all", "eth0")
    assert ei.value.status_code == 400
    assert ei.value.detail == "Operation delete_all takes no value"
    assert builder.calls == []


@pytest.mark.parametrize("op, value, detail", [
    ("delete_one", None, "Operation delete_one requires a value"),
    ("delete_one", "", "Operation delete_one requires a value"),
    ("set_pair", "eth0", "Operation set_pair requires 2 values"),
    ("set_pair", "eth0,", "Operation set_pair requires 2 values"),
    ("set_pair", ",x", "Operation set_pair requires 2 values"),
    ("no_such_op", "x", "Unknown operation: no_such_op"),
    ("_private", None, "Invalid operation: _private"),
])
def test_comma_op_bad_input_is_400(op, value, detail):
    builder = _CommaBuilder()
    with pytest.raises(HTTPException) as ei:
        call_comma_batch_op(builder, op, value)
    assert ei.value.status_code == 400
    assert ei.value.detail == detail
    assert builder.calls == []


def test_comma_op_optional_trailing_param_may_be_left_out():
    """A defaulted parameter (a packed VRF op's value) is optional; a comma inside it is kept."""
    builder = _CommaBuilder()
    call_comma_batch_op(builder, "set_packed", "T-V")
    call_comma_batch_op(builder, "set_packed", "T-V,a,b")
    assert builder.calls == [
        ("set_packed", "T-V", None),
        ("set_packed", "T-V", "a,b"),
    ]


@pytest.mark.parametrize("value, detail", [
    (None, "Operation set_packed requires a value"),
    ("", "Operation set_packed requires a value"),
    ("T-V,", "Operation set_packed requires 1 values"),
    (",x", "Operation set_packed requires 1 values"),
])
def test_comma_op_optional_trailing_param_bad_input_is_400(value, detail):
    builder = _CommaBuilder()
    with pytest.raises(HTTPException) as ei:
        call_comma_batch_op(builder, "set_packed", value)
    assert ei.value.status_code == 400
    assert ei.value.detail == detail
    assert builder.calls == []
