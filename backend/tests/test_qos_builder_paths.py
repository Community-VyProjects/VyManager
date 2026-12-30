"""QoS builder: every op's CLI path, the 1.5-only nodes, and the leaf tables.

Paths were committed on both labs (VyOS 1.4.3 and 1.5 rolling). The leaf
tables are the lab ``node.def`` lists; a leaf outside them raises ValueError
before anything reaches the device.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.qos.qos_batch_builder import QoSBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.qos.qos import QoSMapper
from vyos_mappers.qos.qos_versions import QoSMapperV1_5, get_qos_mapper

Q = ["qos"]
SH = Q + ["policy", "shaper", "SH1"]
CAKE = Q + ["policy", "cake", "CK1"]
RD = Q + ["policy", "random-detect", "RD1"]
TMG = Q + ["traffic-match-group", "TG1"]

BOTH = [
    ("delete_qos", (), "delete", Q),
    ("set_interface_ingress", ("eth1", "LIM1"), "set", Q + ["interface", "eth1", "ingress", "LIM1"]),
    ("delete_interface_ingress", ("eth1",), "delete", Q + ["interface", "eth1", "ingress"]),
    ("set_interface_egress", ("eth1", "SH1"), "set", Q + ["interface", "eth1", "egress", "SH1"]),
    ("delete_interface_egress", ("eth1",), "delete", Q + ["interface", "eth1", "egress"]),
    ("delete_interface", ("eth1",), "delete", Q + ["interface", "eth1"]),
    ("set_policy", ("shaper", "SH1"), "set", SH),
    ("delete_policy", ("shaper", "SH1"), "delete", SH),
    ("set_policy_field", ("shaper", "SH1", "bandwidth", "100mbit"), "set", SH + ["bandwidth", "100mbit"]),
    ("delete_policy_field", ("shaper", "SH1", "bandwidth"), "delete", SH + ["bandwidth"]),
    ("set_cake_flow_isolation", ("CK1", "host"), "set", CAKE + ["flow-isolation", "host"]),
    ("delete_cake_flow_isolation_mode", ("CK1", "host"), "delete", CAKE + ["flow-isolation", "host"]),
    ("delete_cake_flow_isolation", ("CK1",), "delete", CAKE + ["flow-isolation"]),
    ("set_precedence", ("RD1", "3"), "set", RD + ["precedence", "3"]),
    ("delete_precedence", ("RD1", "3"), "delete", RD + ["precedence", "3"]),
    ("set_precedence_field", ("RD1", "3", "queue-limit", "5"), "set", RD + ["precedence", "3", "queue-limit", "5"]),
    ("delete_precedence_field", ("RD1", "3", "queue-limit"), "delete", RD + ["precedence", "3", "queue-limit"]),
    ("set_class", ("shaper", "SH1", "10"), "set", SH + ["class", "10"]),
    ("delete_class", ("shaper", "SH1", "default"), "delete", SH + ["default"]),
    ("set_class_field", ("shaper", "SH1", "10", "set-dscp", "EF"), "set", SH + ["class", "10", "set-dscp", "EF"]),
    ("delete_class_field", ("shaper", "SH1", "default", "queue-type"), "delete", SH + ["default", "queue-type"]),
    ("set_class_match", ("shaper", "SH1", "10", "M1"), "set", SH + ["class", "10", "match", "M1"]),
    ("delete_class_match", ("shaper", "SH1", "10", "M1"), "delete", SH + ["class", "10", "match", "M1"]),
    (
        "set_class_match_field",
        ("shaper", "SH1", "10", "M1", "ip/destination/port", "443"),
        "set",
        SH + ["class", "10", "match", "M1", "ip", "destination", "port", "443"],
    ),
    (
        "delete_class_match_field",
        ("shaper", "SH1", "10", "M1", "ip"),
        "delete",
        SH + ["class", "10", "match", "M1", "ip"],
    ),
    (
        "set_class_match_flag",
        ("shaper", "SH1", "10", "M1", "ipv6/tcp/syn"),
        "set",
        SH + ["class", "10", "match", "M1", "ipv6", "tcp", "syn"],
    ),
    (
        "delete_class_match_flag",
        ("shaper", "SH1", "10", "M1", "ipv6/tcp/syn"),
        "delete",
        SH + ["class", "10", "match", "M1", "ipv6", "tcp", "syn"],
    ),
]

V14_ONLY = [
    ("set_cake_flow_isolation_nat", ("CK1",), "set", CAKE + ["flow-isolation", "nat"]),
    ("delete_cake_flow_isolation_nat", ("CK1",), "delete", CAKE + ["flow-isolation", "nat"]),
]

V15_ONLY = [
    ("set_cake_flow_isolation_nat", ("CK1",), "set", CAKE + ["flow-isolation-nat"]),
    ("delete_cake_flow_isolation_nat", ("CK1",), "delete", CAKE + ["flow-isolation-nat"]),
    ("set_policy_flag", ("cake", "CK1", "ack-filter/aggressive"), "set", CAKE + ["ack-filter", "aggressive"]),
    ("delete_policy_flag", ("cake", "CK1", "no-split-gso"), "delete", CAKE + ["no-split-gso"]),
    ("set_class_match_group", ("shaper", "SH1", "10", "TG1"), "set", SH + ["class", "10", "match-group", "TG1"]),
    ("delete_class_match_group", ("shaper", "SH1", "10", "TG1"), "delete", SH + ["class", "10", "match-group", "TG1"]),
    ("set_tmg", ("TG1",), "set", TMG),
    ("delete_tmg", ("TG1",), "delete", TMG),
    ("set_tmg_description", ("TG1", "web, video"), "set", TMG + ["description", "web, video"]),
    ("delete_tmg_description", ("TG1",), "delete", TMG + ["description"]),
    ("set_tmg_match_group", ("TG1", "TG2"), "set", TMG + ["match-group", "TG2"]),
    ("delete_tmg_match_group", ("TG1", "TG2"), "delete", TMG + ["match-group", "TG2"]),
    ("set_tmg_match", ("TG1", "M1"), "set", TMG + ["match", "M1"]),
    ("delete_tmg_match", ("TG1", "M1"), "delete", TMG + ["match", "M1"]),
    ("set_tmg_match_field", ("TG1", "M1", "mark", "7"), "set", TMG + ["match", "M1", "mark", "7"]),
    ("delete_tmg_match_field", ("TG1", "M1", "ipv6/source"), "delete", TMG + ["match", "M1", "ipv6", "source"]),
    ("set_tmg_match_flag", ("TG1", "M1", "ip/tcp/ack"), "set", TMG + ["match", "M1", "ip", "tcp", "ack"]),
    ("delete_tmg_match_flag", ("TG1", "M1", "ip/tcp/ack"), "delete", TMG + ["match", "M1", "ip", "tcp", "ack"]),
]


def _ops(version, method, args):
    builder = QoSBatchBuilder(version)
    getattr(builder, method)(*args)
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize("version", ["1.4.3", "1.5-rolling-202512010000"])
@pytest.mark.parametrize("method, args, op, path", BOTH, ids=[row[0] for row in BOTH])
def test_shared_paths(version, method, args, op, path):
    assert _ops(version, method, args) == [(op, path)]


@pytest.mark.parametrize("method, args, op, path", V14_ONLY, ids=[row[0] for row in V14_ONLY])
def test_v14_paths(method, args, op, path):
    assert _ops("1.4.3", method, args) == [(op, path)]


@pytest.mark.parametrize("method, args, op, path", V15_ONLY, ids=[row[0] for row in V15_ONLY])
def test_v15_paths(method, args, op, path):
    assert _ops("1.5-rolling-202512010000", method, args) == [(op, path)]


V15_REJECTED_ON_14 = [row for row in V15_ONLY if not row[0].endswith("flow_isolation_nat")]


@pytest.mark.parametrize("method, args, op, path", V15_REJECTED_ON_14, ids=[row[0] for row in V15_REJECTED_ON_14])
def test_v15_only_ops_raise_on_v14(method, args, op, path):
    with pytest.raises(ValueError, match="is not supported on this device$"):
        _ops("1.4.3", method, args)


def test_every_builder_op_has_a_row():
    covered = {row[0] for row in BOTH + V14_ONLY + V15_ONLY}
    ops = {
        name
        for name, _ in inspect.getmembers(QoSBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops - covered == set()


@pytest.mark.parametrize("method, args", [
    ("set_policy", ("bogus", "P1")),
    ("set_policy_field", ("shaper", "SH1", "rtt", "5")),
    ("set_policy_field", ("cake", "CK1", "flow-isolation", "host")),
    ("set_policy_field", ("shaper", "SH1", "class/10/bandwidth", "1mbit")),
    ("set_policy_field", ("shaper", "SH1", "../system", "x")),
    ("delete_policy_field", ("drop-tail", "D1", "bandwidth")),
    ("set_policy_flag", ("shaper", "SH1", "bandwidth")),
    ("set_class", ("cake", "CK1", "10")),
    ("set_class", ("shaper", "SH1", "1")),
    ("set_class", ("priority-queue", "PQ1", "8")),
    ("set_class", ("shaper", "SH1", "10 ")),
    ("set_class_field", ("shaper", "SH1", "default", "description", "x")),
    ("set_class_field", ("limiter", "L1", "default", "priority", "1")),
    ("set_class_field", ("round-robin", "R1", "default", "quantum", "1")),
    ("set_class_field", ("shaper", "SH1", "10", "linkshare/m1", "1mbit")),
    ("delete_class_field", ("shaper-hfsc", "H1", "10", "linkshare/x")),
    ("set_class_match", ("shaper", "SH1", "default", "M1")),
    ("set_class_match_field", ("shaper", "SH1", "10", "M1", "ip/tcp/ack", "x")),
    ("set_class_match_field", ("shaper", "SH1", "10", "M1", "ip", "x")),
    ("set_class_match_flag", ("shaper", "SH1", "10", "M1", "ip/protocol")),
    ("delete_class_match_field", ("shaper", "SH1", "10", "M1", "ip/tcp/ack")),
    ("delete_class_match_field", ("shaper", "SH1", "10", "M1", "nope")),
    ("set_cake_flow_isolation", ("CK1", "nat")),
    ("set_precedence", ("RD1", "8")),
    ("set_precedence_field", ("RD1", "3", "bandwidth", "1")),
])
@pytest.mark.parametrize("version", ["1.4.3", "1.5-rolling-202512010000"])
def test_leaf_outside_the_lab_tables_raises(version, method, args):
    with pytest.raises(ValueError):
        _ops(version, method, args)


QOS_POLICY_TYPE = (
    "qos policy type must be one of: cake, drop-tail, fair-queue, fq-codel, limiter, network-emulator, "
    "priority-queue, random-detect, rate-control, round-robin, shaper, shaper-hfsc"
)
QOS_CLASS_POLICY_TYPE = (
    "qos policy type with classes must be one of: limiter, priority-queue, round-robin, shaper, shaper-hfsc"
)
CAKE_FLOW_ISOLATION = (
    "cake flow-isolation must be one of: blind, dst-host, dual-dst-host, dual-src-host, flow, host, "
    "src-host, triple-isolate"
)


@pytest.mark.parametrize("method, args, message", [
    ("set_policy", ("bogus", "P1"), QOS_POLICY_TYPE),
    ("delete_policy", ("", "P1"), QOS_POLICY_TYPE),
    ("set_class", ("cake", "CK1", "10"), QOS_CLASS_POLICY_TYPE),
    ("set_class", ("bogus", "P1", "10"), QOS_CLASS_POLICY_TYPE),
    ("set_cake_flow_isolation", ("CK1", "nat"), CAKE_FLOW_ISOLATION),
    ("set_cake_flow_isolation", ("CK1", "Host"), CAKE_FLOW_ISOLATION),
])
@pytest.mark.parametrize("version", ["1.4.3", "1.5-rolling-202512010000"])
def test_a_value_outside_the_lab_list_is_refused(version, method, args, message):
    with pytest.raises(ValueError, match=f"^{message}$"):
        _ops(version, method, args)


@pytest.mark.parametrize("method, args", [
    ("set_tmg_match_field", ("TG1", "M1", "interface", "eth0")),
    ("set_tmg_match_field", ("TG1", "M1", "ether/source", "00:11:22:33:44:55")),
    ("delete_tmg_match_field", ("TG1", "M1", "ether")),
    ("set_class_match_group", ("shaper", "SH1", "default", "TG1")),
])
def test_v15_leaf_outside_the_lab_tables_raises(method, args):
    with pytest.raises(ValueError):
        _ops("1.5-rolling-202512010000", method, args)


@pytest.mark.parametrize("method, args", [
    ("set_policy", ("shaper", "-SH1")),
    ("set_policy", ("shaper", "_SH1")),
    ("set_policy", ("shaper", "SH 1")),
    ("set_policy", ("shaper", "SH1,x")),
    ("set_policy", ("shaper", "SÉ1")),
    ("set_policy", ("shaper", "SH1\n")),
    ("set_interface_egress", ("eth1", "-SH1")),
    ("set_interface_ingress", ("eth1", "")),
    ("set_cake_flow_isolation_nat", ("-CK1",)),
    ("set_precedence", ("R D", "3")),
    ("set_class_match", ("shaper", "SH1", "10", "-M1")),
    ("set_class_match", ("shaper", "SH1", "10", "")),
])
@pytest.mark.parametrize("version", ["1.4.3", "1.5-rolling-202512010000"])
def test_names_outside_the_lab_rule_raise(version, method, args):
    with pytest.raises(ValueError, match="Invalid qos"):
        _ops(version, method, args)


@pytest.mark.parametrize("method, args", [
    ("set_tmg", ("-TG1",)),
    ("set_tmg_match", ("TG1", "-M1")),
    ("set_tmg_match_group", ("TG1", "-TG2")),
    ("set_class_match_group", ("shaper", "SH1", "10", "-TG1")),
])
def test_v15_names_outside_the_lab_rule_raise(method, args):
    with pytest.raises(ValueError, match="Invalid qos"):
        _ops("1.5-rolling-202512010000", method, args)


# A class and a precedence are tags: the op names the one the device holds, in its spelling (#2310).
PADDED_CLASS_OPS = [
    ("set_class", (), "set", []),
    ("delete_class", (), "delete", []),
    ("set_class_field", ("set-dscp", "EF"), "set", ["set-dscp", "EF"]),
    ("delete_class_field", ("set-dscp",), "delete", ["set-dscp"]),
    ("set_class_match", ("M1",), "set", ["match", "M1"]),
    ("delete_class_match", ("M1",), "delete", ["match", "M1"]),
]
PADDED_PRECEDENCE_OPS = [
    ("set_precedence", (), "set", []),
    ("delete_precedence", (), "delete", []),
    ("set_precedence_field", ("queue-limit", "5"), "set", ["queue-limit", "5"]),
    ("delete_precedence_field", ("queue-limit",), "delete", ["queue-limit"]),
]


@pytest.mark.parametrize("version", ["1.4.3", "1.5-rolling-202512010000"])
@pytest.mark.parametrize("method, rest, op, tail", PADDED_CLASS_OPS, ids=[row[0] for row in PADDED_CLASS_OPS])
def test_a_padded_class_reaches_the_path_as_stored(version, method, rest, op, tail):
    low, high = QoSMapper(version).class_id_ranges()["shaper"]
    for cls in ("010", f"00{low}", f"0{high}"):
        assert _ops(version, method, ("shaper", "SH1", cls, *rest)) == [(op, SH + ["class", cls, *tail])]
    for bad in (str(high + 1), f"0{high + 1}", str(low - 1), "000", "", "x", "１０", " 10", "-1"):
        with pytest.raises(ValueError, match=f"^qos policy shaper class must be a number from {low} to {high}$"):
            _ops(version, method, ("shaper", "SH1", bad, *rest))


@pytest.mark.parametrize("version", ["1.4.3", "1.5-rolling-202512010000"])
@pytest.mark.parametrize("method, rest, op, tail", PADDED_PRECEDENCE_OPS, ids=[row[0] for row in PADDED_PRECEDENCE_OPS])
def test_a_padded_precedence_reaches_the_path_as_stored(version, method, rest, op, tail):
    low, high = QoSMapper(version).precedence_id_range()
    for precedence in ("03", f"00{low}", f"0{high}"):
        assert _ops(version, method, ("RD1", precedence, *rest)) == [(op, RD + ["precedence", precedence, *tail])]
    for bad in (str(high + 1), f"0{high + 1}", "", "x", "３", " 3", "-1"):
        with pytest.raises(ValueError, match=f"^qos precedence must be a number from {low} to {high}$"):
            _ops(version, method, ("RD1", bad, *rest))


def test_class_container_delete_is_the_curve():
    assert _ops("1.4.3", "delete_class_field", ("shaper-hfsc", "H1", "default", "upperlimit")) == [
        ("delete", Q + ["policy", "shaper-hfsc", "H1", "default", "upperlimit"])
    ]


def test_factory_returns_the_shared_class_on_14_and_subclass_elsewhere():
    assert type(get_qos_mapper("1.4.3")) is QoSMapper
    assert type(get_qos_mapper("1.5-rolling-202512010000")) is QoSMapperV1_5
    assert type(get_qos_mapper("circinus")) is QoSMapperV1_5
    assert isinstance(CommandMapperRegistry.get_mapper("qos", "1.4.3"), QoSMapper)


def test_no_v14_version_file():
    package = Path(__file__).resolve().parents[1] / "vyos_mappers/qos/qos_versions"
    assert not (package / "v1_4.py").exists()


def test_capabilities_read_the_mapper():
    caps14 = QoSBatchBuilder("1.4.3").get_capabilities()
    caps15 = QoSBatchBuilder("1.5-rolling-202512010000").get_capabilities()
    assert "version_info" not in caps14
    assert caps14["features"] == {
        "traffic_match_group": False,
        "class_match_group": False,
        "cake_flow_isolation_single": False,
    }
    assert caps15["features"] == {
        "traffic_match_group": True,
        "class_match_group": True,
        "cake_flow_isolation_single": True,
    }
    assert caps14["leaves"]["policy_flags"] == {}
    assert caps15["leaves"]["policy_flags"] == {"cake": ["ack-filter", "ack-filter/aggressive", "no-split-gso"]}
    assert caps14["leaves"]["policy"]["cake"]["rtt"] == {"min": 1, "max": 3600000}
    assert caps15["leaves"]["policy"]["cake"]["rtt"] == {"min": 1, "max": 1000000000}
    assert caps14["leaves"]["policy"]["fair-queue"]["hash-interval"] == {"min": 0, "max": 127}
    assert caps15["leaves"]["policy"]["fair-queue"]["hash-interval"] == {"min": 0, "max": 2147483647}
    assert caps14["leaves"]["tmg_match"] == {}
    assert caps14["leaves"]["tmg_match_flags"] == []
    assert "interface" not in caps15["leaves"]["tmg_match"]
    assert "ether/protocol" not in caps15["leaves"]["tmg_match"]
    assert caps15["leaves"]["match"]["interface"] is None
    assert caps14["leaves"]["class_id"]["shaper"] == {"min": 2, "max": 4095}
    assert caps14["leaves"]["default"]["shaper"]["priority"] == {"min": 0, "max": 7}
    assert caps14["leaves"]["class"]["shaper"]["priority"] == {"min": 0, "max": 20}
    assert caps14["values"]["ingress_policy_types"] == ["limiter"]
    assert "limiter" not in caps14["values"]["egress_policy_types"]


def test_capabilities_do_not_read_the_version_string(monkeypatch):
    """Capabilities follow the mapper class, not the version text."""
    monkeypatch.setattr(
        CommandMapperRegistry, "get_mapper",
        classmethod(lambda cls, feature, version: QoSMapperV1_5(version)),
    )
    caps = QoSBatchBuilder("1.4.3").get_capabilities()
    assert caps["features"]["traffic_match_group"] is True
    assert caps["features"]["cake_flow_isolation_single"] is True
