"""VRF instance leaves: names, tables, VNIs and descriptions the lab refuses are a 400.

Every rule was committed on both labs. A name is checked on every op, the
protocol and service ops included, because each one builds ``vrf name <name>``.
"""

import inspect
import re
from pathlib import Path

import pytest

from batch_dispatch import call_comma_batch_op
from vyos_builders.failover.failover_batch_builder import FailoverBatchBuilder
from vyos_builders.rpki.rpki_batch_builder import RpkiBatchBuilder
from vyos_builders.vrf.legacy_ops import LEGACY_OPS
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_builders.vrf.vrf_protocol import PROTOCOL_BUILDERS

VERSIONS = ["1.4", "1.5", "2026.09.23-0027-rolling"]
# Refused on every version. The 1.4 commit script puts the name unquoted into a
# shell command, so a shell character must never pass.
SHELL_NAMES = ["x;id", "$(id)", "`id`", "a|b", "a&b", "a>b", "a\\b", "a{b}", "T*x", "T%d", "#x"]
BAD_NAMES = [
    "A234567890123456", "1x", "lo", "eth9", "br0", "T V", "T'V", "default", "inet", "T/x",
    "T:x", "T@x", "T+x", "T~x", "T=x", ".", "..", "T\u00e9", *SHELL_NAMES,
]  # fmt: skip


def _run(version, op, value):
    builder = VrfBatchBuilder(version)
    call_comma_batch_op(builder, op, value)
    return [entry["path"] for entry in builder.get_operations()]


def _instance_ops():
    return sorted(
        name
        for name, method in inspect.getmembers(VrfBatchBuilder, inspect.isfunction)
        if name.startswith(("set_vrf", "delete_vrf")) and "name" in inspect.signature(method).parameters
    )


def _protocol_ops():
    """Every op that runs a global builder below a VRF."""
    ops = {name for name in LEGACY_OPS if "_vrf_" in name}
    for proto, builder in PROTOCOL_BUILDERS.items():
        for name in dir(builder):
            verb, _, suffix = name.partition("_")
            if verb in ("set", "delete"):
                ops.add(f"{verb}_vrf_{proto}_{suffix}")
    return ops


def _instance_value(op, name):
    if op.endswith("protocol_route_map"):
        return f"{name},bgp,T-RM" if op.startswith("set") else f"{name},bgp"
    if op in ("set_vrf_table", "set_vrf_vni", "set_vrf_description"):
        return f"{name},200"
    return name


@pytest.mark.parametrize("version", VERSIONS)
def test_every_instance_op_checks_the_name(version):
    ops = _instance_ops()
    assert len(ops) == 22
    for op in ops:
        assert _run(version, op, _instance_value(op, "T-V"))[0][:3] == ["vrf", "name", "T-V"], op
        for name in BAD_NAMES:
            with pytest.raises(ValueError, match="vrf name"):
                _run(version, op, _instance_value(op, name))


@pytest.mark.parametrize("version", VERSIONS)
def test_every_protocol_and_service_op_checks_the_name(version):
    for op in sorted(_protocol_ops()):
        for name in ("eth9", "x;id", "default"):
            with pytest.raises(ValueError, match="vrf name"):
                getattr(VrfBatchBuilder(version), op)(name, "1")


@pytest.mark.parametrize("version", VERSIONS)
def test_a_word_ip_link_reads_as_an_option_is_no_name(version):
    # The commit runs `ip link add <name> type vrf`; these were run on both labs.
    for name in ("master", "group", "state", "mode", "t", "ty", "m", "addr", "txq", "link-net", "nomaster"):
        with pytest.raises(ValueError, match="vrf name"):
            _run(version, "set_vrf", name)
    # Close to such a word, and taken by both labs.
    for name in ("na", "sta", "xd", "tr", "grou", "de", "T", "Master", "types", "set", "peer", "table"):
        assert _run(version, "set_vrf", name) == [["vrf", "name", name]]


def test_the_character_rule_is_the_device_s():
    # 1.4 has no character rule, but the commit fails on a leading hyphen (nft).
    assert _run("1.4", "set_vrf", "T.x") == [["vrf", "name", "T.x"]]
    assert _run("1.5", "set_vrf", "-x") == [["vrf", "name", "-x"]]
    for version, name in (("1.4", "-x"), ("1.5", "T.x")):
        with pytest.raises(ValueError, match="vrf name"):
            _run(version, "set_vrf", name)
    # Both validators take an underscore first.
    for version in VERSIONS:
        assert _run(version, "set_vrf", "_x")


@pytest.mark.parametrize("version", VERSIONS)
def test_table_and_vni_bounds(version):
    for value in ("100", "253", "255", "65535"):
        assert _run(version, "set_vrf_table", f"T-V,{value}")[0][-1] == value
    # 254 is the main table; `ip` reads 0201 as octal.
    for value in ("99", "65536", "254", "0201", "1e3", "-200"):
        with pytest.raises(ValueError, match="vrf table"):
            _run(version, "set_vrf_table", f"T-V,{value}")
    for value in ("1", "16777214"):
        assert _run(version, "set_vrf_vni", f"T-V,{value}")[0][-1] == value
    # The template takes 0 and FRR then refuses the rendered line.
    for value in ("0", "16777215", "x"):
        with pytest.raises(ValueError, match="vrf vni"):
            _run(version, "set_vrf_vni", f"T-V,{value}")


@pytest.mark.parametrize("version", VERSIONS)
def test_description_and_route_map_values(version):
    assert _run(version, "set_vrf_description", "T-V,a, b")[0][-1] == "a, b"
    for value in ("it's", "x" * 256, "a\nb"):
        with pytest.raises(ValueError, match="description"):
            _run(version, "set_vrf_description", f"T-V,{value}")
    with pytest.raises(ValueError, match="route-map"):
        _run(version, "set_vrf_ip_protocol_route_map", "T-V,bgp,a b")


def test_capabilities_serve_the_same_rules():
    old, new = VrfBatchBuilder("1.4").get_capabilities(), VrfBatchBuilder("1.5").get_capabilities()
    for caps in (old, new):
        assert caps["ranges"] == {"table": {"min": 100, "max": 65535}, "vni": {"min": 1, "max": 16777214}}
        assert caps["instance"]["name_max_length"] == 15
        assert caps["instance"]["reserved_tables"] == [254]
        assert {"default", "inet", "vrf"} <= set(caps["instance"]["reserved_names"])
        assert {"eth", "br", "wg"} <= set(caps["instance"]["reserved_prefixes"])
    assert old["instance"]["name_pattern"] != new["instance"]["name_pattern"]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("proto, builder", [("rpki", RpkiBatchBuilder), ("failover", FailoverBatchBuilder)])
def test_rpki_and_failover_capabilities_are_the_global_ones(version, proto, builder):
    assert VrfBatchBuilder(version).get_capabilities()[proto] == builder(version).get_capabilities()


SAMPLES = {
    "destination": "10.9.0.0/24", "next_hop": "192.0.2.1", "target": "192.0.2.2", "interface": "eth1",
    "address": "192.0.2.5", "name": "eth1",
}  # fmt: skip
VALUES = [
    "10", "3323", "any-available", "icmp", "eth1", "RED", "192.0.2.9", "KEY", "7000",
]  # fmt: skip


def _global_paths(builder_cls, op):
    """The first sample value the global op takes, and its path."""
    params = list(inspect.signature(getattr(builder_cls, op)).parameters)[1:]
    for value in VALUES:
        args = [SAMPLES.get(param, value) for param in params]
        builder = builder_cls("1.5")
        try:
            getattr(builder, op)(*args)
        except ValueError:
            continue
        return args, [entry["path"] for entry in builder.get_operations()]
    raise AssertionError(f"no sample value for {op}{params}")


@pytest.mark.parametrize("proto, builder_cls, unsent", [
    ("rpki", RpkiBatchBuilder, set()),
    # Every check needs a target, so the screen never clears them all.
    ("failover", FailoverBatchBuilder, {
        "delete_next_hop_check_target_all", "delete_dhcp_interface_check_target_all",
    }),
])  # fmt: skip
def test_every_global_op_runs_below_the_vrf(proto, builder_cls, unsent):
    """The names the VRF tab sends (vrf.ts) reach the same leaf the global screen's op does."""
    ops = [name for name in dir(builder_cls) if name.startswith(("set_", "delete_"))]
    assert len(ops) > 10
    for op in ops:
        verb, suffix = op.split("_", 1)
        if op in unsent:
            continue
        args, paths = _global_paths(builder_cls, op)
        if proto == "failover":
            suffix = "route" if suffix == "route" else f"route_{suffix}"
        name = f"{verb}_vrf_{proto}" if suffix == proto else f"{verb}_vrf_{proto}_{suffix}"
        assert _run("1.5", name, ",".join(["T-V", *args])) == [["vrf", "name", "T-V", *path] for path in paths], op


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_no_packed_value_raises_anything_but_a_value_error(version):
    """A value that does not fit the op is a 400, never a TypeError turned into a 500."""
    for op in sorted(_protocol_ops()):
        for count in range(1, 7):
            try:
                _run(version, op, ",".join(["T-V", *["1"] * (count - 1)]))
            except ValueError:
                continue  # the batch route answers 400


@pytest.mark.parametrize("op, value, tail", [
    ("vrf_dhcp", "", ["dhcp-server"]),
    ("vrf_dhcpv6", "", ["dhcpv6-server"]),
    ("vrf_dhcp_shared_network", "LAN", []),
    ("vrf_dhcp_subnet", "LAN,10.0.0.0/24", ["10.0.0.0/24"]),
    ("vrf_dhcp_subnet_range", "LAN,10.0.0.0/24,R1", ["R1"]),
    ("vrf_dhcp_static_mapping", "LAN,10.0.0.0/24,HOST", ["HOST"]),
    ("vrf_dhcp_client_class", "CLASS", ["CLASS"]),
    ("vrf_dhcpv6_shared_network", "LAN", []),
    ("vrf_dhcpv6_subnet", "LAN,2001:db8::/64", ["2001:db8::/64"]),
    ("vrf_dhcpv6_subnet_range", "LAN,2001:db8::/64,R1", ["R1"]),
    ("vrf_dhcpv6_subnet_static_mapping", "LAN,2001:db8::/64,HOST", ["HOST"]),
    ("vrf_dhcpv6_subnet_pd_prefix", "LAN,2001:db8::/64,2001:db8:1::", ["2001:db8:1::"]),
])  # fmt: skip
def test_every_dhcp_entity_the_vrf_tab_adds_can_be_created_alone(op, value, tail):
    paths = _run("1.5", f"set_{op}", f"T-V,{value}".rstrip(","))
    assert len(paths) == 1 and paths[0][:4] == ["vrf", "name", "T-V", "service"]
    assert paths[0][-1:] == (tail or ["LAN"])


SCHEMA_DIR = Path(__file__).resolve().parents[2] / "frontend" / "src" / "components" / "vrf" / "schema"
# The entity ids in front of a schema value, outermost first.
SCHEMA_IDS = ["LAN", "10.9.0.0/24", "X1"]
SCHEMA_IDS_V6 = ["LAN", "2001:db8::/64", "2001:db8:1::"]
SCHEMA_VALUES = ["1", "10.9.0.5", "2001:db8::5", "00:11:22:33:44:55", "active-active", "primary", "eth1", "C1", "64"]


def _schema_value_fields():
    text = "".join((SCHEMA_DIR / name).read_text() for name in ("schemas.ts", "dhcpEntities.ts", "dhcpv6Entities.ts"))
    return re.findall(r'op: "(vrf_dhcp\w+)", label: "[^"]*", type: "(?:text|number|select)"', text)


def _accepts(op, parts):
    try:
        _run("1.5", op, ",".join(parts))
    except ValueError:
        return False
    return True


def test_every_dhcp_value_field_of_the_vrf_tab_can_be_cleared():
    """The editor clears a field with the ids alone: a delete that also wants the value is refused."""
    fields = _schema_value_fields()
    assert len(fields) > 30
    for op in fields:
        ids = SCHEMA_IDS_V6 if "dhcpv6" in op else SCHEMA_IDS
        prefixes = [["T-V", *ids[:depth]] for depth in range(4)] + [["T-V", *ids[:2], "X1"]]
        # The shortest that fits: too few ids are refused, and one too many ends up in the value.
        fits = next((p for p in prefixes if any(_accepts(f"set_{op}", [*p, v]) for v in SCHEMA_VALUES)), None)
        assert fits, f"no sample fits set_{op}"
        assert _accepts(f"delete_{op}", fits), op
