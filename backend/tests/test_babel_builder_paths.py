"""Golden paths for every Babel builder op.

Each path matches a protocols babel node.def on the 1.4 and 1.5 labs (the
tree is identical on both, except the 1.5-only ``redistribute ipv4|ipv6 nhrp``).
"""

import inspect

import pytest

from tests.interface_name_ops import check_interface_argument, interface_ops, interface_rows
from tests.value_check_rows import check_padded_leaf_is_refused, check_stored_number_reaches_the_path, number_refusal, padded_argument_rows
from vyos_builders.babel import BabelBatchBuilder
from vyos_mappers.babel.babel import RANGES

VERSIONS = ["1.4", "1.5", "2026.09.23-0027-rolling"]
I = ["interface", "eth0"]
DL4 = ["distribute-list", "ipv4"]
DL6 = ["distribute-list", "ipv6"]
DL4I = DL4 + ["interface", "eth0"]
DL6I = DL6 + ["interface", "eth0"]

# method, args, op, path after protocols babel
CASES = [
    ("delete_babel", (), "delete", []),
    # interfaces
    ("set_interface", ("eth0",), "set", I),
    ("delete_interface", ("eth0",), "delete", I),
    ("set_interface_type", ("eth0", "wired"), "set", I + ["type", "wired"]),
    ("delete_interface_type", ("eth0",), "delete", I + ["type"]),
    ("set_interface_channel", ("eth0", "254"), "set", I + ["channel", "254"]),
    ("delete_interface_channel", ("eth0",), "delete", I + ["channel"]),
    ("set_interface_hello_interval", ("eth0", "20"), "set", I + ["hello-interval", "20"]),
    ("delete_interface_hello_interval", ("eth0",), "delete", I + ["hello-interval"]),
    ("set_interface_update_interval", ("eth0", "655340"), "set", I + ["update-interval", "655340"]),
    ("delete_interface_update_interval", ("eth0",), "delete", I + ["update-interval"]),
    ("set_interface_rxcost", ("eth0", "65534"), "set", I + ["rxcost", "65534"]),
    ("delete_interface_rxcost", ("eth0",), "delete", I + ["rxcost"]),
    ("set_interface_split_horizon", ("eth0", "disable"), "set", I + ["split-horizon", "disable"]),
    ("delete_interface_split_horizon", ("eth0",), "delete", I + ["split-horizon"]),
    ("set_interface_enable_timestamps", ("eth0",), "set", I + ["enable-timestamps"]),
    ("delete_interface_enable_timestamps", ("eth0",), "delete", I + ["enable-timestamps"]),
    ("set_interface_max_rtt_penalty", ("eth0", "0"), "set", I + ["max-rtt-penalty", "0"]),
    ("delete_interface_max_rtt_penalty", ("eth0",), "delete", I + ["max-rtt-penalty"]),
    ("set_interface_rtt_decay", ("eth0", "256"), "set", I + ["rtt-decay", "256"]),
    ("delete_interface_rtt_decay", ("eth0",), "delete", I + ["rtt-decay"]),
    ("set_interface_rtt_min", ("eth0", "1"), "set", I + ["rtt-min", "1"]),
    ("delete_interface_rtt_min", ("eth0",), "delete", I + ["rtt-min"]),
    ("set_interface_rtt_max", ("eth0", "65535"), "set", I + ["rtt-max", "65535"]),
    ("delete_interface_rtt_max", ("eth0",), "delete", I + ["rtt-max"]),
    # parameters
    ("set_parameters_diversity", (), "set", ["parameters", "diversity"]),
    ("delete_parameters_diversity", (), "delete", ["parameters", "diversity"]),
    ("set_parameters_diversity_factor", ("1",), "set", ["parameters", "diversity-factor", "1"]),
    ("delete_parameters_diversity_factor", (), "delete", ["parameters", "diversity-factor"]),
    ("set_parameters_resend_delay", ("2000",), "set", ["parameters", "resend-delay", "2000"]),
    ("delete_parameters_resend_delay", (), "delete", ["parameters", "resend-delay"]),
    ("set_parameters_smoothing_half_life", ("0",), "set", ["parameters", "smoothing-half-life", "0"]),
    ("delete_parameters_smoothing_half_life", (), "delete", ["parameters", "smoothing-half-life"]),
    # redistribute
    ("set_redistribute_ipv4", ("connected",), "set", ["redistribute", "ipv4", "connected"]),
    ("delete_redistribute_ipv4", ("connected",), "delete", ["redistribute", "ipv4", "connected"]),
    ("set_redistribute_ipv6", ("ospfv3",), "set", ["redistribute", "ipv6", "ospfv3"]),
    ("delete_redistribute_ipv6", ("ospfv3",), "delete", ["redistribute", "ipv6", "ospfv3"]),
    # distribute-list, global
    ("set_distribute_list_ipv4_access_list_in", ("10",), "set", DL4 + ["access-list", "in", "10"]),
    ("delete_distribute_list_ipv4_access_list_in", (), "delete", DL4 + ["access-list", "in"]),
    ("set_distribute_list_ipv4_access_list_out", ("4294967295",), "set", DL4 + ["access-list", "out", "4294967295"]),
    ("delete_distribute_list_ipv4_access_list_out", (), "delete", DL4 + ["access-list", "out"]),
    ("set_distribute_list_ipv4_prefix_list_in", ("PL-4_a",), "set", DL4 + ["prefix-list", "in", "PL-4_a"]),
    ("delete_distribute_list_ipv4_prefix_list_in", (), "delete", DL4 + ["prefix-list", "in"]),
    ("set_distribute_list_ipv4_prefix_list_out", ("PL4",), "set", DL4 + ["prefix-list", "out", "PL4"]),
    ("delete_distribute_list_ipv4_prefix_list_out", (), "delete", DL4 + ["prefix-list", "out"]),
    ("set_distribute_list_ipv6_access_list_in", ("ACL6.a+b",), "set", DL6 + ["access-list", "in", "ACL6.a+b"]),
    ("delete_distribute_list_ipv6_access_list_in", (), "delete", DL6 + ["access-list", "in"]),
    ("set_distribute_list_ipv6_access_list_out", ("ACL6",), "set", DL6 + ["access-list", "out", "ACL6"]),
    ("delete_distribute_list_ipv6_access_list_out", (), "delete", DL6 + ["access-list", "out"]),
    ("set_distribute_list_ipv6_prefix_list_in", ("PL6",), "set", DL6 + ["prefix-list", "in", "PL6"]),
    ("delete_distribute_list_ipv6_prefix_list_in", (), "delete", DL6 + ["prefix-list", "in"]),
    ("set_distribute_list_ipv6_prefix_list_out", ("PL6",), "set", DL6 + ["prefix-list", "out", "PL6"]),
    ("delete_distribute_list_ipv6_prefix_list_out", (), "delete", DL6 + ["prefix-list", "out"]),
    # distribute-list, per interface
    ("set_distribute_list_ipv4_iface_access_list_in", ("eth0", "1"), "set", DL4I + ["access-list", "in", "1"]),
    ("delete_distribute_list_ipv4_iface_access_list_in", ("eth0",), "delete", DL4I + ["access-list", "in"]),
    ("set_distribute_list_ipv4_iface_access_list_out", ("eth0", "2"), "set", DL4I + ["access-list", "out", "2"]),
    ("delete_distribute_list_ipv4_iface_access_list_out", ("eth0",), "delete", DL4I + ["access-list", "out"]),
    ("set_distribute_list_ipv4_iface_prefix_list_in", ("eth0", "PL4"), "set", DL4I + ["prefix-list", "in", "PL4"]),
    ("delete_distribute_list_ipv4_iface_prefix_list_in", ("eth0",), "delete", DL4I + ["prefix-list", "in"]),
    ("set_distribute_list_ipv4_iface_prefix_list_out", ("eth0", "PL4"), "set", DL4I + ["prefix-list", "out", "PL4"]),
    ("delete_distribute_list_ipv4_iface_prefix_list_out", ("eth0",), "delete", DL4I + ["prefix-list", "out"]),
    ("delete_distribute_list_ipv4_iface", ("eth0",), "delete", DL4I),
    ("set_distribute_list_ipv6_iface_access_list_in", ("eth0", "ACL6"), "set", DL6I + ["access-list", "in", "ACL6"]),
    ("delete_distribute_list_ipv6_iface_access_list_in", ("eth0",), "delete", DL6I + ["access-list", "in"]),
    ("set_distribute_list_ipv6_iface_access_list_out", ("eth0", "ACL6"), "set", DL6I + ["access-list", "out", "ACL6"]),
    ("delete_distribute_list_ipv6_iface_access_list_out", ("eth0",), "delete", DL6I + ["access-list", "out"]),
    ("set_distribute_list_ipv6_iface_prefix_list_in", ("eth0", "PL6"), "set", DL6I + ["prefix-list", "in", "PL6"]),
    ("delete_distribute_list_ipv6_iface_prefix_list_in", ("eth0",), "delete", DL6I + ["prefix-list", "in"]),
    ("set_distribute_list_ipv6_iface_prefix_list_out", ("eth0", "PL6"), "set", DL6I + ["prefix-list", "out", "PL6"]),
    ("delete_distribute_list_ipv6_iface_prefix_list_out", ("eth0",), "delete", DL6I + ["prefix-list", "out"]),
    ("delete_distribute_list_ipv6_iface", ("eth0",), "delete", DL6I),
]

# Ops whose path exists only on 1.5.
CASES_1_5 = [
    ("set_redistribute_ipv4", ("nhrp",), "set", ["redistribute", "ipv4", "nhrp"]),
    ("delete_redistribute_ipv6", ("nhrp",), "delete", ["redistribute", "ipv6", "nhrp"]),
]


def _ops(builder):
    return [(op["op"], op["path"]) for op in builder.get_operations()]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("method,args,op,path", CASES, ids=[c[0] for c in CASES])
def test_op_path(version, method, args, op, path):
    builder = BabelBatchBuilder(version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, ["protocols", "babel"] + path)]


@pytest.mark.parametrize("method,args,op,path", CASES_1_5, ids=[c[0] for c in CASES_1_5])
def test_1_5_only_op_path(method, args, op, path):
    builder = BabelBatchBuilder("1.5")
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, ["protocols", "babel"] + path)]


def test_every_op_has_a_golden_path():
    ops = {
        name for name, _ in inspect.getmembers(BabelBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {c[0] for c in CASES}


@pytest.mark.parametrize("method,args", [
    ("set_interface_hello_interval", ("eth0", "19")),
    ("set_interface_hello_interval", ("eth0", "655341")),
    ("set_interface_update_interval", ("eth0", "1e3")),
    ("set_interface_rxcost", ("eth0", "0")),
    ("set_interface_rxcost", ("eth0", "65535")),
    ("set_interface_max_rtt_penalty", ("eth0", "-1")),
    ("set_interface_max_rtt_penalty", ("eth0", "65536")),
    ("set_interface_rtt_decay", ("eth0", "257")),
    ("set_interface_rtt_min", ("eth0", "0")),
    ("set_interface_rtt_max", ("eth0", "\u0663")),
    ("set_interface_channel", ("eth0", "255")),
    ("set_interface_channel", ("eth0", "0")),
    ("set_interface_type", ("eth0", "fiber")),
    ("set_interface_split_horizon", ("eth0", "on")),
    ("set_parameters_diversity_factor", ("0",)),
    ("set_parameters_resend_delay", ("19",)),
    ("set_parameters_smoothing_half_life", ("65535",)),
    ("set_distribute_list_ipv4_access_list_in", ("ACL",)),
    ("set_distribute_list_ipv4_access_list_out", ("4294967296",)),
    ("set_distribute_list_ipv4_iface_access_list_in", ("eth0", "1 2")),
    ("set_distribute_list_ipv6_access_list_in", ("a b",)),
    ("set_distribute_list_ipv6_iface_access_list_out", ("eth0", "a\x07b")),
    ("set_distribute_list_ipv4_prefix_list_in", ("P.L",)),
    ("set_distribute_list_ipv6_iface_prefix_list_out", ("eth0", "P L")),
    ("set_redistribute_ipv4", ("ospfv3",)),
    ("delete_redistribute_ipv6", ("rip",)),
    # Both labs refuse a quote in any value at set.
    ("set_distribute_list_ipv6_access_list_in", ("A'CL",)),
    ("set_distribute_list_ipv6_iface_access_list_out", ("eth0", 'A"CL')),
])
def test_bad_value_raises_before_any_op(method, args):
    builder = BabelBatchBuilder("1.5")
    with pytest.raises(ValueError):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_ranges_match_the_lab():
    assert RANGES == {
        "interval": {"min": 20, "max": 655340},
        "rxcost": {"min": 1, "max": 65534},
        "max_rtt_penalty": {"min": 0, "max": 65535},
        "decay": {"min": 1, "max": 256},
        "rtt": {"min": 1, "max": 65535},
        "smoothing_half_life": {"min": 0, "max": 65534},
        "channel": {"min": 1, "max": 254},
        "access_list": {"min": 0, "max": 4294967295},
    }


@pytest.mark.parametrize("version", VERSIONS)
def test_capabilities_serve_a_copy_of_the_ranges(version):
    served = BabelBatchBuilder(version).get_capabilities()["ranges"]
    assert served == RANGES
    served["rxcost"]["max"] = 1
    assert RANGES["rxcost"]["max"] == 65534


INTERFACE_ROWS = interface_rows(BabelBatchBuilder, CASES) + interface_rows(BabelBatchBuilder, CASES_1_5, versions=("1.5",))


@pytest.mark.parametrize(
    "version, method, args, index", INTERFACE_ROWS, ids=[f"{row[0]}-{row[1]}-{row[3]}" for row in INTERFACE_ROWS]
)
def test_interface_name_is_checked_on_every_op(version, method, args, index):
    check_interface_argument(BabelBatchBuilder, version, method, args, index)


def test_every_interface_op_is_in_the_interface_rows():
    assert {row[1] for row in INTERFACE_ROWS} == interface_ops(BabelBatchBuilder)


@pytest.mark.parametrize("method, args, plain, refusal", [
    ("set_interface_rxcost", ("eth0", "010"), "10", number_refusal("rxcost", 1, 65534)),
    ("set_interface_channel", ("eth0", "010"), "10", number_refusal("channel", 1, 254)),
])
def test_a_padded_leaf_is_refused(method, args, plain, refusal):
    check_padded_leaf_is_refused(lambda: BabelBatchBuilder("1.5"), method, args, plain, refusal)


# ``distribute-list ipv4 ... access-list`` picks a ``policy access-list`` by its number, which is a tag.
STORED_ROWS = padded_argument_rows(
    BabelBatchBuilder, CASES, lambda method, parameter: parameter == "acl" and "_ipv4_" in method, VERSIONS
)



@pytest.mark.parametrize(
    "version, method, args, stored", STORED_ROWS, ids=[f"{row[0]}-{row[1]}-{row[3]}" for row in STORED_ROWS]
)
def test_a_stored_number_reaches_the_path_unchanged(version, method, args, stored):
    check_stored_number_reaches_the_path(BabelBatchBuilder(version), method, args, stored)


def test_every_op_that_picks_an_ipv4_access_list_is_in_the_stored_rows():
    assert {row[1] for row in STORED_ROWS} == {
        name
        for name, method in inspect.getmembers(BabelBatchBuilder, inspect.isfunction)
        if "_ipv4_" in name and "acl" in inspect.signature(method).parameters
    }
