"""Version gates for the system mapper, builder capabilities and batch route.

The mapper allowlist (``versioned_nodes``), its class constants and its
value-list methods decide; the version string never does. The tests
monkeypatch the mapper, so a handwritten version check would fail them.
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.system import system_batch_builder
from vyos_builders.system.system_batch_builder import SystemBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ip_protocols import IP_PROTOCOLS
from vyos_mappers.system import config_parse, system_versions
from vyos_mappers.system.system import (
    CONNTRACK_GLOBAL_TIMEOUT_NODES,
    FLOW_ACCOUNTING_SFLOW_NODE,
    PASSWORD_HASHES,
    SYSLOG_FILE_NODE,
    WATCHDOG_NODE,
    SystemMapper,
)
from vyos_mappers.system.system_versions import SystemMapperV1_4, SystemMapperV1_5, get_system_mapper
from tests.system_router_client import SystemService, system_client

ROLLING = "2026.09.23-0027-rolling"

FACILITIES = [
    "auth", "authpriv", "cron", "daemon", "kern", "lpr", "mail", "mark", "news", "syslog", "user", "uucp",
    "local0", "local1", "local2", "local3", "local4", "local5", "local6", "local7", "all",
]  # fmt: skip
LEVELS = ["emerg", "alert", "crit", "err", "warning", "notice", "info", "debug", "all"]

# The commit takes no domain-group or port-group on an IPv6 rule, and drops a mac-group from it (both labs).
IGNORE_GROUPS = {
    "ipv4": ["address-group", "domain-group", "network-group", "port-group"],
    "ipv6": ["address-group", "network-group"],
}

CAPS_V1_4 = {
    "syslog": {
        "local_target": "global",
        "remote_target": "host",
        "facilities": FACILITIES,
        "levels": LEVELS,
        "protocols": ["udp", "tcp"],
        "tls_auth_modes": [],
    },
    "conntrack": {
        "available_modules": ["ftp", "h323", "nfs", "pptp", "sip", "sqlnet", "tftp"],
        "ignore_groups": IGNORE_GROUPS,
    },
    "features": {"frr_profile": {"profiles": []}},
    "performance_multi": False,
    "password_hashes": list(PASSWORD_HASHES),
    "netflow_optional": True,
}

CAPS_V1_5 = {
    "syslog": {
        "local_target": "local",
        "remote_target": "remote",
        "facilities": FACILITIES,
        "levels": LEVELS,
        "protocols": ["udp", "tcp"],
        "tls_auth_modes": ["anon", "fingerprint", "certvalid", "name"],
    },
    "conntrack": {
        "available_modules": ["ftp", "h323", "nfs", "pptp", "rtsp", "sip", "sqlnet", "tftp"],
        "ignore_groups": IGNORE_GROUPS,
    },
    "features": {"frr_profile": {"profiles": ["traditional", "datacenter"]}},
    "performance_multi": True,
    "password_hashes": [*PASSWORD_HASHES, r"\$y\$[./A-Za-z0-9]+\$[./A-Za-z0-9]{0,86}\$[./A-Za-z0-9]{43}"],
    "netflow_optional": False,
}


V14_NODES = {
    "conntrack timeout icmp",
    "conntrack timeout other",
    "conntrack timeout tcp",
    "conntrack timeout udp",
    "flow-accounting buffer-size",
    "flow-accounting disable-imt",
    "flow-accounting netflow source-address",
    "flow-accounting netflow timeout",
    "flow-accounting packet-length",
    "flow-accounting sflow",
    "flow-accounting syslog-facility",
    "syslog file",
    "syslog user",
    "syslog vrf",
}
V15_NODES = {
    "flow-accounting netflow active-timeout",
    "flow-accounting netflow inactive-timeout",
    "flow-accounting netflow server source-address",
    "flow-accounting netflow server source-interface",
    "frr profile",
    "login operator-group",
    "login user authentication principal",
    "login user operator",
    "option kernel cpu",
    "option kernel disable-hpet",
    "option kernel disable-mce",
    "option kernel disable-softlockup",
    "option kernel memory",
    "option reboot-on-upgrade-failure",
    "option resource-limits",
    "sflow enable-egress",
    "sflow vpp",
    "syslog marker disable",
    "syslog remote tls",
    "syslog remote vrf",
    "watchdog",
    "wireless",
}

# Value lists both labs share (lab ``allowed:`` lines).
SHARED_VALUES = {
    "conntrack_inbound_interface_keywords": ["any"],
    "security_modes": ["mandatory", "optional"],
    "ssh_key_types": [
        "ssh-dss", "ssh-rsa", "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521", "ssh-ed25519",
        "sk-ecdsa-sha2-nistp256@openssh.com", "sk-ssh-ed25519@openssh.com",
    ],
    "conntrack_log_events": ["destroy", "new", "update"],
    "conntrack_log_protocols": ["icmp", "other", "tcp", "udp"],
    "conntrack_log_levels": ["info", "debug"],
    "conntrack_tcp_loose": ["enable", "disable"],
    "conntrack_rule_families": ["ipv4", "ipv6"],
    "conntrack_tcp_flags": ["ack", "cwr", "ecn", "fin", "psh", "rst", "syn", "urg"],
    "conntrack_tcp_states": [
        "close", "close-wait", "established", "fin-wait", "last-ack", "syn-recv", "syn-sent", "time-wait",
    ],
    "conntrack_rule_udp_states": ["replied", "unreplied"],
    "console_speeds": ["1200", "2400", "4800", "9600", "19200", "38400", "57600", "115200"],
    "frr_snmp_daemons": ["bgpd", "isisd", "ldpd", "ospf6d", "ospfd", "ripd", "zebra"],
    "table_sizes": ["1024", "2048", "4096", "8192", "16384", "32768"],
    "tcp_mss_probing": ["on-icmp-black-hole", "force"],
    "keyboard_layouts": ["us", "uk", "fr", "de", "es", "fi", "it", "jp106", "no", "dk", "se-latin1", "dvorak"],
    "time_formats": ["12-hour", "24-hour"],
    "ctrl_alt_delete_actions": ["ignore", "reboot", "poweroff"],
    "amd_pstate_drivers": ["active", "passive", "guided"],
    "netflow_versions": ["5", "9", "10"],
}  # fmt: skip
LCD_MODELS_V1_4 = ["cfa-533", "cfa-631", "cfa-633", "cfa-635", "hd44780", "sdec"]
# ``conntrack ignore`` rule protocol: the shared IP protocol table (checked against the lab
# completion and validator in test_ip_protocols.py); 1.5 adds all, tcp_udp.
IGNORE_PROTOCOLS_V1_4 = list(IP_PROTOCOLS)


# -----------------------------------------------------------------------------
# Factory and class shape
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "version, expected",
    [
        ("1.4", SystemMapperV1_4),
        ("1.4.3", SystemMapperV1_4),
        ("VyOS 1.4-rolling-202301", SystemMapperV1_4),
        ("1.5", SystemMapperV1_5),
        ("1.5-rolling-202601010000", SystemMapperV1_5),
        (ROLLING, SystemMapperV1_5),
    ],
)
def test_registry_returns_the_version_subclass(version, expected):
    mapper = CommandMapperRegistry.get_mapper("system", version)
    assert type(mapper) is expected
    assert isinstance(mapper, SystemMapper)
    assert type(get_system_mapper(version)) is expected


def test_the_mapper_lives_in_the_feature_named_module():
    package = Path(inspect.getfile(SystemMapper)).parent
    assert Path(inspect.getfile(SystemMapper)).name == "system.py"
    assert not (package / "system_mapper.py").exists()
    assert sorted(p.name for p in (package / "system_versions").glob("*.py")) == ["__init__.py", "v1_4.py", "v1_5.py"]


def test_no_merge_proxy_and_no_version_string_checks():
    factory = inspect.getsource(system_versions)
    assert "MergedMapper" not in factory and "__getattr__" not in factory and "type: ignore" not in factory
    for module in (config_parse, system_batch_builder):
        source = inspect.getsource(module)
        assert not re.search(r"\.version\b", source), module.__name__
        assert "startswith" not in source and "version_info" not in source, module.__name__
        assert "supports_" not in source.replace('"supports_', ""), module.__name__


def test_version_only_methods_stay_on_their_subclass():
    v14_only, v15_only = set(), set()
    for node, methods in SystemMapper._VERSIONED_NODES.items():
        owners = {cls for cls in (SystemMapperV1_4, SystemMapperV1_5) if hasattr(cls, methods[0])}
        assert len(owners) == 1, node
        owner = owners.pop()
        other = SystemMapperV1_5 if owner is SystemMapperV1_4 else SystemMapperV1_4
        for method in methods:
            assert method in vars(owner), (node, method)
            assert not hasattr(SystemMapper, method), (node, method)
            assert not hasattr(other, method), (node, method)
        (v14_only if owner is SystemMapperV1_4 else v15_only).add(node)
    assert SystemMapperV1_4("1.4").versioned_nodes() == v14_only
    assert SystemMapperV1_5("1.5").versioned_nodes() == v15_only
    assert v14_only and v15_only


def test_every_subclass_path_method_is_in_the_allowlist():
    listed = {method for methods in SystemMapper._VERSIONED_NODES.values() for method in methods}
    for cls in (SystemMapperV1_4, SystemMapperV1_5):
        own = {name for name in vars(cls) if name.startswith("get_")}
        assert own <= listed, sorted(own - listed)


def test_the_shared_class_has_no_stubs_or_flags():
    names = [name for name in dir(SystemMapper) if not name.startswith("_")]
    assert not [name for name in names if name.startswith("supports_")]
    assert not [name for name in names if name.endswith("_config_key") or name.endswith("_config_root")]
    assert "__init__" not in vars(SystemMapper)
    assert "__init__" not in vars(SystemMapperV1_4) and "__init__" not in vars(SystemMapperV1_5)
    assert "raise ValueError" not in inspect.getsource(SystemMapperV1_4)
    assert "return []" not in inspect.getsource(SystemMapperV1_4)


def test_one_path_method_per_leaf():
    """No ``get_delete_X_path`` that returns what ``get_X_path`` returns for the same arguments."""
    for cls in (SystemMapperV1_4, SystemMapperV1_5):
        mapper = cls("x")
        for name in dir(cls):
            if not (name.startswith("get_delete_") and name.endswith("_path")):
                continue
            twin = "get_" + name[len("get_delete_") :]
            if not hasattr(cls, twin):
                continue
            arity = len(inspect.signature(getattr(mapper, name)).parameters)
            if len(inspect.signature(getattr(mapper, twin)).parameters) != arity:
                continue
            args = [f"a{i}" for i in range(arity)]
            assert getattr(mapper, name)(*args) != getattr(mapper, twin)(*args), (cls.__name__, name)


def test_require_node_names_the_node():
    with pytest.raises(ValueError, match="system watchdog is not supported on this device"):
        SystemMapperV1_4("1.4").require_node(WATCHDOG_NODE)
    with pytest.raises(ValueError, match="system syslog file is not supported on this device"):
        SystemMapperV1_5("1.5").require_node(SYSLOG_FILE_NODE)
    SystemMapperV1_5("1.5").require_node(WATCHDOG_NODE)


# -----------------------------------------------------------------------------
# Capabilities
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "version, expected",
    [("1.4", CAPS_V1_4), ("1.4.3", CAPS_V1_4), ("1.5", CAPS_V1_5), (ROLLING, CAPS_V1_5)],
)
def test_capabilities_per_version(version, expected):
    caps = SystemBatchBuilder(version=version).get_capabilities()
    assert {key: caps[key] for key in expected} == expected
    assert set(caps) == set(expected) | {"versioned_nodes", "values", "ranges"}


@pytest.mark.parametrize(
    "version, present",
    [("1.4", V14_NODES), ("1.4.3", V14_NODES), ("1.5", V15_NODES), (ROLLING, V15_NODES)],
)
def test_versioned_nodes_capability_names_every_node(version, present):
    caps = SystemBatchBuilder(version=version).get_capabilities()
    assert caps["versioned_nodes"] == {node: node in present for node in sorted(V14_NODES | V15_NODES)}


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.5", ROLLING])
def test_value_lists_per_version(version):
    values = SystemBatchBuilder(version=version).get_capabilities()["values"]
    assert {key: values[key] for key in SHARED_VALUES} == SHARED_VALUES
    # Both labs' ``timedatectl list-timezones`` (the ``time-zone`` allowed: script).
    zones = values["time_zones"]
    assert len(zones) == 598 and zones[0] == "Africa/Abidjan" and zones[-1] == "Zulu"
    assert {"UTC", "Etc/GMT+5", "Europe/Amsterdam"} <= set(zones)
    if "1.4" in version:
        assert values["lcd_models"] == LCD_MODELS_V1_4
        assert values["conntrack_ignore_protocols"] == IGNORE_PROTOCOLS_V1_4
        assert values["conntrack_timeout_udp_states"] == ["other", "stream"]
        assert values["hugepage_sizes"] == [] and values["wireless_country_codes"] == []
        assert values["performance_profiles"] == ["throughput", "latency"]
        assert values["flow_syslog_facilities"] == [*FACILITIES[:9], "protocols", "security", *FACILITIES[9:]]
        assert values["netflow_timeouts"] == [
            "expiry-interval", "flow-generic", "icmp", "max-active-life", "tcp-fin", "tcp-generic", "tcp-rst", "udp",
        ]  # fmt: skip
    else:
        assert values["lcd_models"] == LCD_MODELS_V1_4 + ["mtc-s16209x"]
        assert values["conntrack_ignore_protocols"] == ["all", "tcp_udp"] + IGNORE_PROTOCOLS_V1_4
        assert values["conntrack_timeout_udp_states"] == []
        assert values["flow_syslog_facilities"] == [] and values["netflow_timeouts"] == []
        assert values["hugepage_sizes"] == ["2M", "1G"]
        codes = values["wireless_country_codes"]
        assert len(codes) == 174 and codes[:3] == ["00", "ad", "ae"] and codes[-1] == "zw"
        assert values["performance_profiles"] == [
            "network-throughput", "network-latency", "power-save", "virtual-host", "virtual-guest",
        ]  # fmt: skip
    assert set(values) == set(SHARED_VALUES) | {
        "time_zones",
        "lcd_models",
        "conntrack_ignore_protocols",
        "conntrack_timeout_udp_states",
        "flow_syslog_facilities",
        "netflow_timeouts",
        "hugepage_sizes",
        "wireless_country_codes",
        "performance_profiles",
    }


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_versioned_nodes_capability_follows_the_mapper(monkeypatch, version):
    builder = SystemBatchBuilder(version=version)
    monkeypatch.setattr(builder.mapper, "versioned_nodes", lambda: frozenset({"watchdog"}))
    flags = builder.get_capabilities()["versioned_nodes"]
    assert [node for node, on in flags.items() if on] == ["watchdog"]


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_version_value_lists_follow_the_mapper(monkeypatch, version):
    builder = SystemBatchBuilder(version=version)
    monkeypatch.setattr(builder.mapper, "lcd_models", lambda: ("l1",))
    monkeypatch.setattr(builder.mapper, "hugepage_sizes", lambda: ("h1",))
    monkeypatch.setattr(builder.mapper, "wireless_country_codes", lambda: ("w1",))
    monkeypatch.setattr(builder.mapper, "conntrack_timeout_udp_states", lambda: ("u1",))
    monkeypatch.setattr(builder.mapper, "performance_profiles", lambda: ("p1",))
    monkeypatch.setattr(builder.mapper, "flow_syslog_facilities", lambda: ("s1",))
    monkeypatch.setattr(builder.mapper, "netflow_timeouts", lambda: ("n1",))
    monkeypatch.setattr(builder.mapper, "performance_is_multi", lambda: True)
    monkeypatch.setattr(builder.mapper, "ranges", lambda: {"r1": {"min": 2, "max": 3}})
    caps = builder.get_capabilities()
    values = caps["values"]
    assert values["lcd_models"] == ["l1"] and values["hugepage_sizes"] == ["h1"]
    assert values["wireless_country_codes"] == ["w1"] and values["conntrack_timeout_udp_states"] == ["u1"]
    assert values["performance_profiles"] == ["p1"] and caps["performance_multi"] is True
    assert values["flow_syslog_facilities"] == ["s1"] and values["netflow_timeouts"] == ["n1"]
    assert caps["ranges"] == {"r1": {"min": 2, "max": 3}}


def test_capabilities_carry_no_version_keys():
    for version in ("1.4", "1.5", ROLLING):
        caps = SystemBatchBuilder(version=version).get_capabilities()
        assert "version" not in caps and "version_info" not in caps
        assert "operator_group" not in caps["features"]


def _keys(node):
    if isinstance(node, dict):
        for key, value in node.items():
            yield key
            yield from _keys(value)


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_version_only_nodes_are_answered_only_by_the_allowlist_map(version):
    """No per-node flag beside ``versioned_nodes`` (one answer per version-only node)."""
    caps = SystemBatchBuilder(version=version).get_capabilities()
    outside = {key: value for key, value in caps.items() if key != "versioned_nodes"}
    keys = set(_keys(outside))
    assert not {key for key in keys if key.startswith("supports_") or key == "supported"}
    assert "login" not in caps
    assert set(caps["versioned_nodes"]) == set(SystemMapper._VERSIONED_NODES)


def test_netflow_optional_is_a_1_4_override():
    """Like ``performance_is_multi`` on 1.5: the shared class answers 1.5, the 1.4 subclass overrides."""
    assert "netflow_is_optional" in vars(SystemMapperV1_4)
    assert "netflow_is_optional" not in vars(SystemMapperV1_5)
    assert "FLOW_INTERFACE_PARENT" not in inspect.getsource(SystemMapper.netflow_is_optional)
    assert SystemMapperV1_4("1.4").netflow_is_optional() is True
    assert SystemMapperV1_5("1.5").netflow_is_optional() is False


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_targets_and_lists_follow_the_mapper(monkeypatch, version):
    builder = SystemBatchBuilder(version=version)
    monkeypatch.setattr(type(builder.mapper), "SYSLOG_LOCAL", "here")
    monkeypatch.setattr(type(builder.mapper), "SYSLOG_REMOTE", "there")
    monkeypatch.setattr(builder.mapper, "syslog_facilities", lambda: ("f1",))
    monkeypatch.setattr(builder.mapper, "syslog_levels", lambda: ("l1",))
    monkeypatch.setattr(builder.mapper, "syslog_protocols", lambda: ("t1",))
    monkeypatch.setattr(builder.mapper, "syslog_tls_auth_modes", lambda: ("a1",))
    monkeypatch.setattr(builder.mapper, "conntrack_modules", lambda: ("m1",))
    monkeypatch.setattr(builder.mapper, "frr_profiles", lambda: ("p1",))
    caps = builder.get_capabilities()
    assert caps["syslog"]["local_target"] == "here"
    assert caps["syslog"]["remote_target"] == "there"
    assert caps["syslog"]["facilities"] == ["f1"]
    assert caps["syslog"]["levels"] == ["l1"]
    assert caps["syslog"]["protocols"] == ["t1"]
    assert caps["syslog"]["tls_auth_modes"] == ["a1"]
    assert caps["conntrack"]["available_modules"] == ["m1"]
    assert caps["features"]["frr_profile"]["profiles"] == ["p1"]
    assert "standalone_sflow" not in caps["features"]


# -----------------------------------------------------------------------------
# Builder gate
# -----------------------------------------------------------------------------


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_a_versioned_op_follows_the_allowlist_not_the_version_string(monkeypatch, version):
    builder = SystemBatchBuilder(version=version)
    monkeypatch.setattr(builder.mapper, "versioned_nodes", lambda: frozenset())
    for method, args in (
        ("set_watchdog_timeout", ("_", "30")),
        ("set_syslog_file_facility", ("router.log", "kern", "info")),
        ("set_conntrack_timeout_icmp", ("_", "30")),
        ("set_frr_profile", ("_", "datacenter")),
    ):
        with pytest.raises(ValueError, match="is not supported on this device"):
            getattr(builder, method)(*args)
    assert builder.is_empty()


def test_a_versioned_op_runs_when_the_mapper_has_the_node(monkeypatch):
    """A 1.4 string with a mapper that has the 1.5 node emits the 1.5 path."""
    builder = SystemBatchBuilder(version="1.4")
    monkeypatch.setattr(builder, "mapper", SystemMapperV1_5("1.4"))
    builder.set_watchdog_timeout("_", "30")
    assert builder.get_operations() == [{"op": "set", "path": ["system", "watchdog", "timeout", "30"]}]


def test_every_versioned_op_goes_through_the_one_helper():
    source = inspect.getsource(SystemBatchBuilder)
    assert source.count("require_node(") == 1
    assert "getattr(self.mapper, method)" in source
    for methods in SystemMapper._VERSIONED_NODES.values():
        for method in methods:
            assert f'"{method}"' in source, method
            assert f"self.mapper.{method}(" not in source, method


# -----------------------------------------------------------------------------
# Config parse gate
# -----------------------------------------------------------------------------


def test_parse_reads_keys_from_the_mapper_not_the_version(monkeypatch):
    tree = {
        "system": {
            "syslog": {
                "here": {"facility": {"kern": {"level": "err"}}, "marker": {"interval": "9"}},
                "there": {"192.0.2.1": {}},
            },
            "conntrack": {"timeout": {"icmp": "30"}},
            "flow-accounting": {"x": {"interface": ["eth9"]}, "sflow": {"agent-address": "192.0.2.2"}},
            "sflow": {"agent-address": "192.0.2.3"},
        }
    }
    for version in ("1.4", "1.5"):
        mapper = get_system_mapper(version)
        monkeypatch.setattr(type(mapper), "SYSLOG_LOCAL", "here")
        monkeypatch.setattr(type(mapper), "SYSLOG_REMOTE", "there")
        monkeypatch.setattr(type(mapper), "SYSLOG_SETTINGS_PARENT", ("here",))
        monkeypatch.setattr(type(mapper), "FLOW_INTERFACE_PARENT", ("x",))
        monkeypatch.setattr(
            mapper, "versioned_nodes", lambda: frozenset({*CONNTRACK_GLOBAL_TIMEOUT_NODES, FLOW_ACCOUNTING_SFLOW_NODE})
        )
        parsed = mapper.parse_config(tree)
        assert parsed["syslog"]["local_facilities"] == [{"facility": "kern", "level": "err"}]
        assert [host["host"] for host in parsed["syslog"]["remote_hosts"]] == ["192.0.2.1"]
        assert parsed["syslog_marker"] == {"interval": 9, "disabled": False}
        assert parsed["conntrack_global_timeouts"]["icmp"] == 30
        assert parsed["flow_accounting"]["interfaces"] == ["eth9"]
        assert parsed["flow_accounting"]["sflow"]["agent_address"] == "192.0.2.2"
        assert parsed["sflow"]["agent_address"] == "192.0.2.3"

        monkeypatch.setattr(mapper, "versioned_nodes", lambda: frozenset())
        parsed = mapper.parse_config(tree)
        assert parsed["conntrack_global_timeouts"] is None
        assert parsed["flow_accounting"]["sflow"] is None
        assert parsed["sflow"]["agent_address"] == "192.0.2.3"


# -----------------------------------------------------------------------------
# Batch route
# -----------------------------------------------------------------------------


def _batch(client, item, *ops):
    return client.post(
        "/vyos/system/batch",
        json={"item_name": item, "operations": [{"op": op, "value": value} for op, value in ops]},
    )


@pytest.mark.parametrize(
    "version, item, op, value, node",
    [
        ("1.4", "_", "set_watchdog_timeout", "30", "watchdog"),
        ("1.4", "_", "set_wireless_country_code", "nl", "wireless"),
        ("1.4", "_", "set_frr_profile", "datacenter", "frr profile"),
        ("1.4", "_", "set_option_resource_limits_shmmax", "8589934592", "option resource-limits"),
        ("1.4", "_", "set_syslog_marker_disable", None, "syslog marker disable"),
        ("1.4", "192.0.2.10", "set_syslog_remote_tls", None, "syslog remote tls"),
        ("1.4", "192.0.2.10", "set_syslog_remote_vrf", "MGMT", "syslog remote vrf"),
        ("1.4", "alice", "set_user_principal", "ann", "login user authentication principal"),
        ("1.4", "alice", "set_user_operator_group", "noc", "login user operator"),
        ("1.4", "alice", "delete_user_operator", None, "login user operator"),
        ("1.5", "_", "set_syslog_vrf", "MGMT", "syslog vrf"),
        ("1.5", "router.log", "set_syslog_file_archive_size", "10", "syslog file"),
        ("1.5", "router.log", "set_syslog_file_facility", "kern,info", "syslog file"),
        ("1.5", "_", "set_conntrack_timeout_tcp", "established,60", "conntrack timeout tcp"),
        ("1.5", "_", "set_conntrack_timeout_icmp", "30", "conntrack timeout icmp"),
        ("1.4", "_", "set_flow_accounting_netflow_inactive_timeout", "15", "flow-accounting netflow inactive-timeout"),
        (
            "1.4",
            "192.0.2.40",
            "set_flow_accounting_netflow_server_source_interface",
            "eth0",
            "flow-accounting netflow server source-interface",
        ),
        (ROLLING, "_", "set_flow_accounting_netflow_source_address", "192.0.2.1", "flow-accounting netflow source-address"),
        (ROLLING, "_", "set_flow_accounting_sflow_agent_address", "192.0.2.1", "flow-accounting sflow"),
    ],
)
def test_batch_answers_400_for_a_node_the_device_lacks(monkeypatch, version, item, op, value, node):
    service = SystemService(version)
    response = _batch(system_client(monkeypatch, service), item, (op, value))
    assert response.status_code == 400, response.text
    assert response.json()["detail"] == f"system {node} is not supported on this device"
    assert service.batches == []


def test_batch_answers_400_for_a_value_outside_the_lab_list(monkeypatch):
    service = SystemService("1.4")
    response = _batch(system_client(monkeypatch, service), "_", ("add_conntrack_module", "rtsp"))
    assert response.status_code == 400
    detail = response.json()["detail"]
    assert detail.startswith("conntrack module must be one of: ") and "rtsp" not in detail
    assert service.batches == []


@pytest.mark.parametrize(
    "version, item, op, value, refused",
    [
        ("1.4", "ipv4", "set_conntrack_ignore_rule_protocol", "10,tcp_udp", "tcp_udp"),
        ("1.5", "ipv4", "set_conntrack_ignore_rule_protocol", "10,bogus", "bogus"),
    ],
)
def test_batch_answers_400_for_an_ignore_protocol_outside_the_lab_list(monkeypatch, version, item, op, value, refused):
    service = SystemService(version)
    response = _batch(system_client(monkeypatch, service), item, (op, value))
    assert response.status_code == 400
    prefix = "conntrack ignore protocol must be a number from 0 to 255, or a name, one of: "
    assert response.json()["detail"].startswith(prefix)
    listed = response.json()["detail"].removeprefix(prefix).split(", ")
    assert "tcp" in listed and refused not in listed
    assert service.batches == []


def test_batch_splits_an_ignore_group_and_flag_onto_the_rule(monkeypatch):
    service = SystemService("1.5")
    response = _batch(
        system_client(monkeypatch, service),
        "ipv4",
        ("set_conntrack_ignore_rule_src_group", "10,port-group,!WEB"),
        ("delete_conntrack_ignore_rule_dst_group", "10,address-group"),
        ("set_conntrack_ignore_rule_tcp_flag_not", "10,ack"),
        ("delete_conntrack_ignore_rule_tcp_flags", "10"),
    )
    assert response.status_code == 200, response.text
    rule = ["system", "conntrack", "ignore", "ipv4", "rule", "10"]
    assert service.batches == [
        [
            {"op": "set", "path": [*rule, "source", "group", "port-group", "!WEB"]},
            {"op": "delete", "path": [*rule, "destination", "group", "address-group"]},
            {"op": "set", "path": [*rule, "tcp", "flags", "not", "ack"]},
            {"op": "delete", "path": [*rule, "tcp", "flags"]},
        ]
    ]


@pytest.mark.parametrize(
    "op, value, detail",
    [
        ("set_conntrack_ignore_rule_src_group", "10,mac-group,PHONES", "conntrack ignore ipv4 group must be one of: "),
        ("set_conntrack_ignore_rule_tcp_flag", "10,sin", "tcp flag must be one of: "),
    ],
)
def test_batch_answers_400_for_an_ignore_group_or_flag_the_lab_lacks(monkeypatch, op, value, detail):
    service = SystemService("1.5")
    response = _batch(system_client(monkeypatch, service), "ipv4", (op, value))
    assert response.status_code == 400
    assert response.json()["detail"].startswith(detail)
    assert service.batches == []


def test_batch_runs_the_same_ops_on_each_version_path(monkeypatch):
    for version, expected in (
        ("1.4", ["system", "flow-accounting", "netflow", "source-address", "192.0.2.1"]),
        ("1.4.3", ["system", "flow-accounting", "netflow", "source-address", "192.0.2.1"]),
    ):
        service = SystemService(version)
        response = _batch(
            system_client(monkeypatch, service), "_", ("set_flow_accounting_netflow_source_address", "192.0.2.1")
        )
        assert response.status_code == 200, response.text
        assert service.batches == [[{"op": "set", "path": expected}]]

    for version, expected in (
        ("1.4", ["system", "syslog", "host", "192.0.2.10", "facility", "all", "level", "info"]),
        (ROLLING, ["system", "syslog", "remote", "192.0.2.10", "facility", "all", "level", "info"]),
    ):
        service = SystemService(version)
        response = _batch(system_client(monkeypatch, service), "192.0.2.10", ("set_syslog_remote_facility", "all,info"))
        assert response.status_code == 200, response.text
        assert service.batches == [[{"op": "set", "path": expected}]]


@pytest.mark.parametrize("op", ["set_frr_bmp_target", "add_proxy_no_proxy"])
def test_batch_does_not_know_the_ops_of_paths_no_lab_has(monkeypatch, op):
    service = SystemService("1.5")
    response = _batch(system_client(monkeypatch, service), "collector", (op, None))
    assert response.status_code == 400
    assert service.batches == []


# -----------------------------------------------------------------------------
# What the convenience routes did, through /batch
# -----------------------------------------------------------------------------


def test_general_settings_go_in_one_batch_per_version(monkeypatch):
    for version, profile in (("1.4", "throughput"), (ROLLING, "network-latency")):
        service = SystemService(version)
        response = _batch(
            system_client(monkeypatch, service),
            "_",
            ("set_hostname", "edge1"),
            ("delete_domain_name", None),
            ("set_time_zone", "UTC"),
            ("set_performance", profile),
            ("delete_name_server", "192.0.2.54"),
            ("add_name_server", "192.0.2.53"),
        )
        assert response.status_code == 200, response.text
        assert service.batches == [
            [
                {"op": "set", "path": ["system", "host-name", "edge1"]},
                {"op": "delete", "path": ["system", "domain-name"]},
                {"op": "set", "path": ["system", "time-zone", "UTC"]},
                {"op": "set", "path": ["system", "option", "performance", profile]},
                {"op": "delete", "path": ["system", "name-server", "192.0.2.54"]},
                {"op": "set", "path": ["system", "name-server", "192.0.2.53"]},
            ]
        ]


@pytest.mark.parametrize("version, profile", [("1.4", "network-latency"), (ROLLING, "latency")])
def test_the_other_versions_performance_profile_is_a_400(monkeypatch, version, profile):
    service = SystemService(version)
    response = _batch(system_client(monkeypatch, service), "_", ("set_hostname", "edge1"), ("set_performance", profile))
    assert response.status_code == 400
    prefix = "performance profile must be one of: "
    assert response.json()["detail"].startswith(prefix)
    listed = response.json()["detail"].removeprefix(prefix).split(", ")
    assert len(listed) > 1 and profile not in listed
    assert service.batches == []


@pytest.mark.parametrize("version", ["1.4", ROLLING])
def test_clearing_the_performance_profile(monkeypatch, version):
    service = SystemService(version)
    response = _batch(system_client(monkeypatch, service), "_", ("delete_performance", None))
    assert response.status_code == 200, response.text
    assert service.batches == [[{"op": "delete", "path": ["system", "option", "performance"]}]]


def test_one_1_5_profile_is_deleted_by_value(monkeypatch):
    """1.5 ``option performance`` is ``multi:``: dropping one profile keeps the others."""
    service = SystemService(ROLLING)
    response = _batch(
        system_client(monkeypatch, service),
        "_",
        ("delete_performance_profile", "power-save"),
        ("set_performance", "virtual-guest"),
    )
    assert response.status_code == 200, response.text
    assert service.batches == [
        [
            {"op": "delete", "path": ["system", "option", "performance", "power-save"]},
            {"op": "set", "path": ["system", "option", "performance", "virtual-guest"]},
        ]
    ]


def test_login_settings_go_in_one_batch(monkeypatch):
    for version in ("1.4", "1.5"):
        service = SystemService(version)
        response = _batch(
            system_client(monkeypatch, service),
            "_",
            ("set_login_timeout", "600"),
            ("set_pre_login_banner", "Hello"),
            ("delete_post_login_banner", None),
        )
        assert response.status_code == 200, response.text
        assert service.batches == [
            [
                {"op": "set", "path": ["system", "login", "timeout", "600"]},
                {"op": "set", "path": ["system", "login", "banner", "pre-login", "Hello"]},
                {"op": "delete", "path": ["system", "login", "banner", "post-login"]},
            ]
        ]


def test_watchdog_settings_on_1_5(monkeypatch):
    service = SystemService(ROLLING)
    response = _batch(
        system_client(monkeypatch, service),
        "_",
        ("set_watchdog_timeout", "30"),
        ("set_watchdog_reboot_timeout", "120"),
        ("delete_watchdog_shutdown_timeout", None),
    )
    assert response.status_code == 200, response.text
    assert service.batches == [
        [
            {"op": "set", "path": ["system", "watchdog", "timeout", "30"]},
            {"op": "set", "path": ["system", "watchdog", "reboot-timeout", "120"]},
            {"op": "delete", "path": ["system", "watchdog", "shutdown-timeout"]},
        ]
    ]


def test_watchdog_settings_on_1_4_are_a_400_and_nothing_is_sent(monkeypatch):
    """1.4 has no ``system watchdog``: the builder's gate answers 400 before any commit."""
    service = SystemService("1.4")
    response = _batch(system_client(monkeypatch, service), "_", ("set_watchdog_timeout", "30"))
    assert response.status_code == 400
    assert response.json()["detail"] == "system watchdog is not supported on this device"
    assert service.batches == []


def test_capabilities_route_returns_the_builder_capabilities(monkeypatch):
    """The route adds nothing: profiles, ranges and the multi flag come from the builder."""
    for version, caps in (("1.4.3", CAPS_V1_4), (ROLLING, CAPS_V1_5)):
        response = system_client(monkeypatch, SystemService(version)).get("/vyos/system/capabilities")
        assert response.status_code == 200, response.text
        body = response.json()
        assert body == SystemBatchBuilder(version=version).get_capabilities()
        assert {key: body[key] for key in caps} == caps
        assert set(body) == set(caps) | {"versioned_nodes", "values", "ranges"}