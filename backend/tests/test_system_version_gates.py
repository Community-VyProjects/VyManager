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
from vyos_mappers.system import config_parse, system_versions
from vyos_mappers.system.system import (
    CONNTRACK_TIMEOUT_NODE,
    FRR_PROFILE_NODE,
    OPERATOR_GROUP_NODE,
    RESOURCE_LIMITS_NODE,
    SYSLOG_FILE_NODE,
    SYSLOG_MARKER_DISABLE_NODE,
    SYSLOG_USER_NODE,
    WATCHDOG_NODE,
    WIRELESS_NODE,
    SystemMapper,
)
from vyos_mappers.system.system_versions import SystemMapperV1_4, SystemMapperV1_5, get_system_mapper

ROLLING = "2026.09.23-0027-rolling"

FACILITIES = [
    "auth", "authpriv", "cron", "daemon", "kern", "lpr", "mail", "mark", "news", "syslog", "user", "uucp",
    "local0", "local1", "local2", "local3", "local4", "local5", "local6", "local7", "all",
]  # fmt: skip
LEVELS = ["emerg", "alert", "crit", "err", "warning", "notice", "info", "debug", "all"]

CAPS_V1_4 = {
    "syslog": {
        "local_target": "global",
        "remote_target": "host",
        "supports_console": True,
        "supports_file": True,
        "supports_user": True,
        "supports_marker_disable": False,
        "supports_remote_format": True,
        "facilities": FACILITIES,
        "levels": LEVELS,
    },
    "conntrack": {
        "available_modules": ["ftp", "h323", "nfs", "pptp", "sip", "sqlnet", "tftp"],
        "supports_global_timeouts": True,
    },
    "login": {"supports_operator_group": False},
    "features": {
        "watchdog": {"supported": False},
        "wireless": {"supported": False},
        "frr_profile": {"supported": False, "profiles": []},
        "standalone_sflow": {"supported": False},
        "resource_limits": {"supported": False},
    },
}

CAPS_V1_5 = {
    "syslog": {
        "local_target": "local",
        "remote_target": "remote",
        "supports_console": True,
        "supports_file": False,
        "supports_user": False,
        "supports_marker_disable": True,
        "supports_remote_format": True,
        "facilities": FACILITIES,
        "levels": LEVELS,
    },
    "conntrack": {
        "available_modules": ["ftp", "h323", "nfs", "pptp", "rtsp", "sip", "sqlnet", "tftp"],
        "supports_global_timeouts": False,
    },
    "login": {"supports_operator_group": True},
    "features": {
        "watchdog": {"supported": True},
        "wireless": {"supported": True},
        "frr_profile": {"supported": True, "profiles": ["traditional", "datacenter"]},
        "standalone_sflow": {"supported": True},
        "resource_limits": {"supported": True},
    },
}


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
    assert SystemBatchBuilder(version=version).get_capabilities() == expected


def test_capabilities_carry_no_version_keys():
    for version in ("1.4", "1.5", ROLLING):
        caps = SystemBatchBuilder(version=version).get_capabilities()
        assert "version" not in caps and "version_info" not in caps
        assert "operator_group" not in caps["features"]


FLAG_NODES = [
    (("syslog", "supports_file"), SYSLOG_FILE_NODE),
    (("syslog", "supports_user"), SYSLOG_USER_NODE),
    (("syslog", "supports_marker_disable"), SYSLOG_MARKER_DISABLE_NODE),
    (("conntrack", "supports_global_timeouts"), CONNTRACK_TIMEOUT_NODE),
    (("login", "supports_operator_group"), OPERATOR_GROUP_NODE),
    (("features", "watchdog", "supported"), WATCHDOG_NODE),
    (("features", "wireless", "supported"), WIRELESS_NODE),
    (("features", "frr_profile", "supported"), FRR_PROFILE_NODE),
    (("features", "resource_limits", "supported"), RESOURCE_LIMITS_NODE),
]


def _flag(caps, keys):
    for key in keys:
        caps = caps[key]
    return caps


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
@pytest.mark.parametrize("keys, node", FLAG_NODES)
def test_each_flag_follows_the_mapper_allowlist(monkeypatch, version, keys, node):
    builder = SystemBatchBuilder(version=version)
    monkeypatch.setattr(builder.mapper, "versioned_nodes", lambda: frozenset({node}))
    assert _flag(builder.get_capabilities(), keys) is True
    others = [other for other_keys, other in FLAG_NODES if other != node]
    monkeypatch.setattr(builder.mapper, "versioned_nodes", lambda: frozenset(others))
    assert _flag(builder.get_capabilities(), keys) is False


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_targets_lists_and_sflow_flag_follow_the_mapper(monkeypatch, version):
    builder = SystemBatchBuilder(version=version)
    monkeypatch.setattr(type(builder.mapper), "SYSLOG_LOCAL", "here")
    monkeypatch.setattr(type(builder.mapper), "SYSLOG_REMOTE", "there")
    monkeypatch.setattr(builder.mapper, "syslog_facilities", lambda: ("f1",))
    monkeypatch.setattr(builder.mapper, "syslog_levels", lambda: ("l1",))
    monkeypatch.setattr(builder.mapper, "conntrack_modules", lambda: ("m1",))
    monkeypatch.setattr(builder.mapper, "frr_profiles", lambda: ("p1",))
    caps = builder.get_capabilities()
    assert caps["syslog"]["local_target"] == "here"
    assert caps["syslog"]["remote_target"] == "there"
    assert caps["syslog"]["facilities"] == ["f1"]
    assert caps["syslog"]["levels"] == ["l1"]
    assert caps["conntrack"]["available_modules"] == ["m1"]
    assert caps["features"]["frr_profile"]["profiles"] == ["p1"]

    monkeypatch.setattr(type(builder.mapper), "SFLOW_EXPORT_ROOT", ("system", "sflow"))
    assert builder.get_capabilities()["features"]["standalone_sflow"]["supported"] is True
    monkeypatch.setattr(type(builder.mapper), "SFLOW_EXPORT_ROOT", ("system", "flow-accounting", "sflow"))
    assert builder.get_capabilities()["features"]["standalone_sflow"]["supported"] is False


# -----------------------------------------------------------------------------
# Builder gate
# -----------------------------------------------------------------------------


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_a_versioned_op_follows_the_allowlist_not_the_version_string(monkeypatch, version):
    builder = SystemBatchBuilder(version=version)
    monkeypatch.setattr(builder.mapper, "versioned_nodes", lambda: frozenset())
    for method, args in (
        ("set_watchdog_timeout", ("30",)),
        ("set_syslog_file_facility", ("router.log", "kern", "info")),
        ("set_conntrack_timeout_icmp", ("_", "30")),
        ("set_frr_profile", ("datacenter",)),
    ):
        with pytest.raises(ValueError, match="is not supported on this device"):
            getattr(builder, method)(*args)
    assert builder.is_empty()


def test_a_versioned_op_runs_when_the_mapper_has_the_node(monkeypatch):
    """A 1.4 string with a mapper that has the 1.5 node emits the 1.5 path."""
    builder = SystemBatchBuilder(version="1.4")
    monkeypatch.setattr(builder, "mapper", SystemMapperV1_5("1.4"))
    builder.set_watchdog_timeout("30")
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
        }
    }
    for version in ("1.4", "1.5"):
        mapper = get_system_mapper(version)
        monkeypatch.setattr(type(mapper), "SYSLOG_LOCAL", "here")
        monkeypatch.setattr(type(mapper), "SYSLOG_REMOTE", "there")
        monkeypatch.setattr(type(mapper), "SYSLOG_SETTINGS_PARENT", ("here",))
        monkeypatch.setattr(type(mapper), "FLOW_INTERFACE_PARENT", ("x",))
        monkeypatch.setattr(type(mapper), "SFLOW_EXPORT_ROOT", ("system", "flow-accounting", "sflow"))
        monkeypatch.setattr(mapper, "versioned_nodes", lambda: frozenset({CONNTRACK_TIMEOUT_NODE}))
        parsed = mapper.parse_config(tree)
        assert parsed["syslog"]["local_facilities"] == [{"facility": "kern", "level": "err"}]
        assert [host["host"] for host in parsed["syslog"]["remote_hosts"]] == ["192.0.2.1"]
        assert parsed["syslog_marker"] == {"interval": 9, "disabled": False}
        assert parsed["conntrack_global_timeouts"]["icmp"] == 30
        assert parsed["flow_accounting"]["interfaces"] == ["eth9"]
        assert parsed["flow_accounting"]["sflow"]["agent_address"] == "192.0.2.2"
        assert parsed["sflow"] is None

        monkeypatch.setattr(mapper, "versioned_nodes", lambda: frozenset())
        assert mapper.parse_config(tree)["conntrack_global_timeouts"] is None


# -----------------------------------------------------------------------------
# Batch route
# -----------------------------------------------------------------------------


class _Response:
    status = 200
    error = ""


class _Service:
    def __init__(self, version):
        self.version = version
        self.batches = []

    def get_version(self):
        return self.version

    def execute_batch(self, builder):
        self.batches.append(builder.get_operations())
        return _Response()


def _client(monkeypatch, service):
    async def allow(*_args, **_kwargs):
        return None

    monkeypatch.setattr("routers.system.system.require_read_permission", allow)
    monkeypatch.setattr("routers.system.system.require_write_permission", allow)
    monkeypatch.setattr("routers.system.system.get_session_vyos_service", lambda _req: service)

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers.system.system import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def _batch(client, item, *ops):
    return client.post(
        "/vyos/system/batch",
        json={"item_name": item, "operations": [{"op": op, "value": value} for op, value in ops]},
    )


@pytest.mark.parametrize(
    "version, item, op, value, node",
    [
        ("1.4", "30", "set_watchdog_timeout", None, "watchdog"),
        ("1.4", "nl", "set_wireless_country_code", None, "wireless"),
        ("1.4", "datacenter", "set_frr_profile", None, "frr profile"),
        ("1.4", "_", "set_option_resource_limits_shmmax", "8589934592", "option resource-limits"),
        ("1.4", "_", "set_syslog_marker_disable", None, "syslog marker disable"),
        ("1.5", "router.log", "set_syslog_file_facility", "kern,info", "syslog file"),
        ("1.5", "established", "set_conntrack_timeout_tcp", "60", "conntrack timeout"),
        (ROLLING, "_", "set_flow_accounting_netflow_source_address", "192.0.2.1", "flow-accounting netflow source-address"),
    ],
)
def test_batch_answers_400_for_a_node_the_device_lacks(monkeypatch, version, item, op, value, node):
    service = _Service(version)
    response = _batch(_client(monkeypatch, service), item, (op, value))
    assert response.status_code == 400, response.text
    assert response.json()["detail"] == f"system {node} is not supported on this device"
    assert service.batches == []


def test_batch_answers_400_for_a_value_outside_the_lab_list(monkeypatch):
    service = _Service("1.4")
    response = _batch(_client(monkeypatch, service), "rtsp", ("add_conntrack_module", None))
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid conntrack module: rtsp"
    assert service.batches == []


def test_batch_runs_the_same_ops_on_each_version_path(monkeypatch):
    for version, expected in (
        ("1.4", ["system", "flow-accounting", "netflow", "source-address", "192.0.2.1"]),
        ("1.4.3", ["system", "flow-accounting", "netflow", "source-address", "192.0.2.1"]),
    ):
        service = _Service(version)
        response = _batch(
            _client(monkeypatch, service), "_", ("set_flow_accounting_netflow_source_address", "192.0.2.1")
        )
        assert response.status_code == 200, response.text
        assert service.batches == [[{"op": "set", "path": expected}]]

    for version, expected in (
        ("1.4", ["system", "syslog", "host", "192.0.2.10", "facility", "all", "level", "info"]),
        (ROLLING, ["system", "syslog", "remote", "192.0.2.10", "facility", "all", "level", "info"]),
    ):
        service = _Service(version)
        response = _batch(_client(monkeypatch, service), "192.0.2.10", ("set_syslog_remote_facility", "all,info"))
        assert response.status_code == 200, response.text
        assert service.batches == [[{"op": "set", "path": expected}]]


@pytest.mark.parametrize("op", ["set_frr_bmp_target", "add_proxy_no_proxy"])
def test_batch_does_not_know_the_ops_of_paths_no_lab_has(monkeypatch, op):
    service = _Service("1.5")
    response = _batch(_client(monkeypatch, service), "collector", (op, None))
    assert response.status_code == 400
    assert service.batches == []


# -----------------------------------------------------------------------------
# Convenience routes
# -----------------------------------------------------------------------------


def test_general_settings_route_builds_one_batch_per_version(monkeypatch):
    for version, profile in (("1.4", "throughput"), (ROLLING, "network-latency")):
        service = _Service(version)
        response = _client(monkeypatch, service).post(
            "/vyos/system/general",
            json={
                "hostname": "edge1",
                "clear_domain_name": True,
                "time_zone": "UTC",
                "performance": profile,
                "name_servers_add": ["192.0.2.53"],
                "name_servers_remove": ["192.0.2.54"],
            },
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


def test_login_settings_route_builds_one_batch(monkeypatch):
    for version in ("1.4", "1.5"):
        service = _Service(version)
        response = _client(monkeypatch, service).post(
            "/vyos/system/login-settings",
            json={"timeout": 600, "pre_login_banner": "Hello", "clear_post_login_banner": True},
        )
        assert response.status_code == 200, response.text
        assert service.batches == [
            [
                {"op": "set", "path": ["system", "login", "timeout", "600"]},
                {"op": "set", "path": ["system", "login", "banner", "pre-login", "Hello"]},
                {"op": "delete", "path": ["system", "login", "banner", "post-login"]},
            ]
        ]


def test_watchdog_settings_route_on_1_5(monkeypatch):
    service = _Service(ROLLING)
    response = _client(monkeypatch, service).post(
        "/vyos/system/watchdog-settings", json={"timeout": 30, "reboot_timeout": 120}
    )
    assert response.status_code == 200, response.text
    assert service.batches == [
        [
            {"op": "set", "path": ["system", "watchdog", "timeout", "30"]},
            {"op": "set", "path": ["system", "watchdog", "reboot-timeout", "120"]},
        ]
    ]


def test_watchdog_settings_route_on_1_4_sends_nothing(monkeypatch):
    """The route does not catch the builder's ValueError, so 1.4 answers 500.

    Beta sent ``system watchdog timeout`` to the 1.4 device, which has no such
    node and rejected the commit.
    """
    service = _Service("1.4")
    response = _client(monkeypatch, service).post("/vyos/system/watchdog-settings", json={"timeout": 30})
    assert response.status_code == 500
    assert service.batches == []


def test_capabilities_route_adds_the_performance_options(monkeypatch):
    for version, caps, values in (
        ("1.4.3", CAPS_V1_4, ["throughput", "latency"]),
        (
            ROLLING,
            CAPS_V1_5,
            ["network-throughput", "network-latency", "power-save", "virtual-host", "virtual-guest"],
        ),
    ):
        response = _client(monkeypatch, _Service(version)).get("/vyos/system/capabilities")
        assert response.status_code == 200, response.text
        body = response.json()
        assert [option["value"] for option in body.pop("performance_options")] == values
        assert body == caps
