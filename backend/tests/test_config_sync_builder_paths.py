"""Config-sync paths, the section tree, and the 1.5-only section system login.

validateTmplPath: ``service config-sync section system login`` is absent on
VyOS 1.4 (100.64.64.4) and present on 1.5 (100.64.64.5). Path methods live
on the 1.5 subclass. The factory returns the shared mapper on 1.4.
Capabilities and builder ops read that allowlist.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.config_sync.config_sync_batch_builder import ConfigSyncBatchBuilder
from vyos_mappers.config_sync.config_sync import SECTIONS, ConfigSyncMapper
from vyos_mappers.config_sync.config_sync_versions import get_config_sync_mapper
from vyos_mappers.config_sync.config_sync_versions.v1_5 import ConfigSyncMapperV1_5


REPO = Path(__file__).resolve().parents[2]
SAVE_OPS = REPO / "frontend/src/lib/api/config-sync-save-ops.ts"

BASE = ["service", "config-sync"]

# `find section -name node.def` on both labs, without the 1.5-only system login.
LAB_SECTIONS = {
    "firewall": [],
    "interfaces": [
        "bonding", "bridge", "dummy", "ethernet", "geneve", "input", "l2tpv3",
        "loopback", "macsec", "openvpn", "pppoe", "pseudo-ethernet", "sstpc",
        "tunnel", "virtual-ethernet", "vti", "vxlan", "wireguard", "wireless", "wwan",
    ],
    "nat": [],
    "nat66": [],
    "pki": [],
    "policy": [],
    "protocols": [
        "babel", "bfd", "bgp", "failover", "igmp-proxy", "isis", "mpls", "nhrp",
        "ospf", "ospfv3", "pim", "pim6", "rip", "ripng", "rpki", "segment-routing", "static",
    ],
    "qos": ["interface", "policy"],
    "service": [
        "console-server", "dhcp-relay", "dhcp-server", "dhcpv6-relay", "dhcpv6-server",
        "dns", "lldp", "mdns", "monitoring", "ndp-proxy", "ntp", "snmp", "tftp-server", "webproxy",
    ],
    "system": [
        "conntrack", "flow-accounting", "option", "sflow", "static-host-mapping", "sysctl", "time-zone",
    ],
    "vpn": [],
    "vrf": [],
}

CASES = [
    ("delete_config_sync", (), "delete", BASE),
    ("set_mode", ("load",), "set", BASE + ["mode", "load"]),
    ("delete_mode", (), "delete", BASE + ["mode"]),
    ("set_secondary_address", ("192.0.2.1",), "set", BASE + ["secondary", "address", "192.0.2.1"]),
    ("delete_secondary_address", (), "delete", BASE + ["secondary", "address"]),
    ("set_secondary_key", ("secret",), "set", BASE + ["secondary", "key", "secret"]),
    ("delete_secondary_key", (), "delete", BASE + ["secondary", "key"]),
    ("set_secondary_port", ("443",), "set", BASE + ["secondary", "port", "443"]),
    ("delete_secondary_port", (), "delete", BASE + ["secondary", "port"]),
    ("set_secondary_timeout", ("30",), "set", BASE + ["secondary", "timeout", "30"]),
    ("delete_secondary_timeout", (), "delete", BASE + ["secondary", "timeout"]),
    ("set_section", ("firewall",), "set", BASE + ["section", "firewall"]),
    ("delete_section", ("firewall",), "delete", BASE + ["section", "firewall"]),
    ("set_section_sub", ("system", "conntrack"), "set", BASE + ["section", "system", "conntrack"]),
    ("delete_section_sub", ("system", "conntrack"), "delete", BASE + ["section", "system", "conntrack"]),
]

LOGIN_CASES = [
    ("set_section_system_login", (), "set", BASE + ["section", "system", "login"]),
    ("delete_section_system_login", (), "delete", BASE + ["section", "system", "login"]),
]


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_config_sync_builder_paths(method, args, op, expected_path, version):
    builder = ConfigSyncBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(ConfigSyncBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {row[0] for row in CASES + LOGIN_CASES}


def test_section_tree_matches_the_lab():
    assert {name: list(children) for name, children in SECTIONS.items()} == LAB_SECTIONS
    assert get_config_sync_mapper("1.4").section_tree() == LAB_SECTIONS
    assert get_config_sync_mapper("1.5").section_tree() == LAB_SECTIONS


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("op", ["set_section", "delete_section"])
def test_unknown_section_is_rejected(version, op):
    builder = ConfigSyncBatchBuilder(version=version)
    with pytest.raises(ValueError, match=f"^section must be one of: {', '.join(SECTIONS)}$"):
        getattr(builder, op)("login")
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("op", ["set_section_sub", "delete_section_sub"])
@pytest.mark.parametrize("parent, child, message", [
    ("system", "login", "section system must be one of: conntrack, flow-accounting, option, sflow, static-host-mapping, sysctl, time-zone"),
    # A section without children takes no sub.
    ("firewall", "name", "section firewall takes no subtype"),
    ("nope", "x", "section must be one of: firewall, interfaces, nat, nat66, pki, policy, protocols, qos, service, system, vpn, vrf"),
])
def test_section_sub_outside_the_tree_is_rejected(version, op, parent, child, message):
    builder = ConfigSyncBatchBuilder(version=version)
    with pytest.raises(ValueError, match=f"^{message}$"):
        getattr(builder, op)(parent, child)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_masked_key_is_rejected(version):
    """GET /config returns "***" for the key; writing it back would replace the real key."""
    builder = ConfigSyncBatchBuilder(version=version)
    with pytest.raises(ValueError, match="not the masked one"):
        builder.set_secondary_key("***")
    assert builder.get_operations() == []


def test_v14_mapper_is_the_shared_class():
    mapper = get_config_sync_mapper("1.4.3")
    assert type(mapper) is ConfigSyncMapper
    assert mapper.versioned_nodes() == frozenset()
    assert not hasattr(mapper, "get_section_system_login")
    assert not hasattr(mapper, "get_section_system_login_delete")


def test_mappers_keep_no_init_override():
    for cls in (ConfigSyncMapper, ConfigSyncMapperV1_5):
        assert "__init__" not in vars(cls)


def test_v15_mapper_emits_system_login():
    mapper = get_config_sync_mapper("1.5")
    assert isinstance(mapper, ConfigSyncMapperV1_5)
    assert mapper.versioned_nodes() == frozenset({"system_login"})
    assert mapper.get_section_system_login() == BASE + ["section", "system", "login"]
    assert mapper.get_section_system_login_delete() == BASE + ["section", "system", "login"]


def test_versioned_node_needs_every_path_method(monkeypatch):
    """A mapper missing the delete path does not report the node."""
    monkeypatch.delattr(ConfigSyncMapperV1_5, "get_section_system_login_delete")
    mapper = get_config_sync_mapper("1.5")
    assert mapper.versioned_nodes() == frozenset()
    with pytest.raises(ValueError, match="not supported on this device"):
        mapper.require_node("system_login")


def test_factory_defaults_rolling_to_v1_5():
    assert isinstance(get_config_sync_mapper("2026.09.23-0027-rolling"), ConfigSyncMapperV1_5)
    assert type(get_config_sync_mapper("1.4.2")) is ConfigSyncMapper


@pytest.mark.parametrize("method, args, op, expected_path", LOGIN_CASES)
def test_v15_builder_ops_emit_system_login(method, args, op, expected_path):
    builder = ConfigSyncBatchBuilder(version="1.5")
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", LOGIN_CASES)
def test_v14_builder_ops_reject_system_login(method, args, op, expected_path):
    builder = ConfigSyncBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_v14_capabilities_tree_has_no_login():
    caps = ConfigSyncBatchBuilder(version="1.4").get_capabilities()
    assert caps["features"]["sections"]["tree"] == LAB_SECTIONS
    assert "system_login" not in caps["features"]
    assert "version_info" not in caps


def test_v15_capabilities_tree_lists_login():
    caps = ConfigSyncBatchBuilder(version="1.5").get_capabilities()
    tree = caps["features"]["sections"]["tree"]
    assert tree["system"] == sorted(LAB_SECTIONS["system"] + ["login"])
    assert {name: children for name, children in tree.items() if name != "system"} == {
        name: children for name, children in LAB_SECTIONS.items() if name != "system"
    }


def test_system_login_capability_reads_the_mapper(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(ConfigSyncMapper, "versioned_nodes", lambda self: frozenset())
    caps = ConfigSyncBatchBuilder(version="1.5").get_capabilities()
    assert "login" not in caps["features"]["sections"]["tree"]["system"]
    builder = ConfigSyncBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_section_system_login()
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_capabilities_lists_come_from_the_mapper(version):
    caps = ConfigSyncBatchBuilder(version=version).get_capabilities()
    features = caps["features"]
    assert features["mode"]["values"] == ["load", "set"]
    assert caps["ranges"] == {"port": {"min": 1, "max": 65535}, "timeout": {"min": 1, "max": 3600}}
    assert features["secondary"]["port"] == {"default": 443}
    assert features["secondary"]["timeout"] == {"default": 60}


def test_capability_tree_is_a_copy():
    """Adding login to the 1.5 tree must not change the shared table."""
    ConfigSyncBatchBuilder(version="1.5").get_capabilities()
    assert "login" not in SECTIONS["system"]
    assert ConfigSyncBatchBuilder(version="1.4").get_capabilities()["features"]["sections"]["tree"] == LAB_SECTIONS


def test_save_ops_emit_the_login_op():
    text = SAVE_OPS.read_text()
    assert "set_section_system_login" in text
    assert "delete_section_system_login" in text
    assert "version_info" not in text
    assert "is_1_5" not in text
