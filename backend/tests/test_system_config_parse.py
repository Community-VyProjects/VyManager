"""System GET /config parse lives on the mapper (issue #664).

GET /config returns every leaf a builder op writes, under a stable key, so a
screen can show it and diff an edit against it (issue #1434).
"""

import json
from pathlib import Path
from typing import Any

import pytest

from tests.system_config_expected import (
    EXPECTED_UNCONFIGURED_V1_4,
    EXPECTED_UNCONFIGURED_V1_5,
    EXPECTED_V1_4,
    EXPECTED_V1_5,
)
from tests.system_config_samples import TREE_UNCONFIGURED, TREE_V1_4, TREE_V1_5
from tests.system_router_client import SystemService, system_client
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.system import config_parse
from vyos_mappers.system.system_versions import get_system_mapper

ROLLING = "2026.09.23-0027-rolling"


@pytest.mark.parametrize(
    "version, tree, expected",
    [
        ("1.5", TREE_V1_5, EXPECTED_V1_5),
        (ROLLING, TREE_V1_5, EXPECTED_V1_5),
        ("1.4", TREE_V1_4, EXPECTED_V1_4),
        ("1.4.3", TREE_V1_4, EXPECTED_V1_4),
        ("1.5", TREE_UNCONFIGURED, EXPECTED_UNCONFIGURED_V1_5),
        ("1.4", TREE_UNCONFIGURED, EXPECTED_UNCONFIGURED_V1_4),
        ("1.5", {"system": {}}, EXPECTED_UNCONFIGURED_V1_5),
        ("1.4", {"system": None}, EXPECTED_UNCONFIGURED_V1_4),
    ],
)
def test_sample_tree_parses_into_the_router_model(version, tree, expected):
    """Every leaf the parse reads, through ``parse_config`` into ``SystemConfig``."""
    from routers.system.system import SystemConfig

    mapper = get_system_mapper(version)
    assert type(mapper) is type(CommandMapperRegistry.get_mapper("system", version))
    assert SystemConfig(**mapper.parse_config(tree)).model_dump() == expected


def test_the_two_versions_read_different_keys_from_the_samples():
    assert EXPECTED_V1_5["syslog"] != EXPECTED_V1_4["syslog"]
    assert EXPECTED_V1_5["flow_accounting"] != EXPECTED_V1_4["flow_accounting"]
    assert EXPECTED_V1_5["conntrack_global_timeouts"] is None
    assert EXPECTED_V1_4["conntrack_global_timeouts"] is not None
    assert EXPECTED_UNCONFIGURED_V1_5 == EXPECTED_UNCONFIGURED_V1_4


def _dump(version, tree):
    from routers.system.system import SystemConfig

    return SystemConfig(**get_system_mapper(version).parse_config(tree)).model_dump()


@pytest.mark.parametrize("version, tree", [("1.4", TREE_V1_4), ("1.5", TREE_V1_5)])
def test_no_required_secret_is_returned(version, tree):
    """RADIUS/TACACS server keys, user passwords and one-time password keys never leave the router."""
    text = json.dumps(_dump(version, tree))
    for secret in ("secret", "secret2", '"k"', "$6$abc", "proxypass", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"):
        assert secret not in text, secret
    assert _dump(version, tree)["proxy"]["password"] == "***"


def test_an_unset_proxy_password_is_null():
    tree = {"system": {"proxy": {"url": "http://proxy.example.net"}}}
    assert _dump("1.5", tree)["proxy"]["password"] is None


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_bare_containers_read_by_key_membership(version):
    """A flag or an empty node parses as ``{}``; the key alone turns it on."""
    tree = {
        "system": {
            "acceleration": {"qat": {}},
            "update-check": {"auto-check": {}},
            "console": {"powersave": {}},
            "conntrack": {"flow-accounting": {}, "log": {"timestamp": {}}},
            "frr": {"bmp": {}, "irdp": {}},
            "flow-accounting": {"enable-egress": {}, "disable-imt": {}},
            "sflow": {"enable-egress": {}, "vpp": {}},
            "login": {"radius": {}, "tacacs": {}},
            "ip": {},
            "watchdog": {},
        }
    }
    parsed = _dump(version, tree)
    assert parsed["acceleration"] == {"qat": True}
    assert parsed["update_check"]["auto_check"] is True
    assert parsed["console_powersave"] is True
    assert parsed["conntrack"]["flow_accounting"] is True
    assert parsed["conntrack_log"]["timestamp"] is True
    assert parsed["frr"]["bmp"] is True and parsed["frr"]["irdp"] is True
    assert parsed["flow_accounting"]["enable_egress"] is True
    assert parsed["flow_accounting"]["disable_imt"] is True
    assert parsed["sflow"]["enable_egress"] is True and parsed["sflow"]["vpp"] is True
    assert parsed["login_radius"] == {"servers": [], "security_mode": None, "source_addresses": [], "vrf": None}
    assert parsed["login_tacacs"]["servers"] == []
    assert parsed["ip"]["disable_forwarding"] is False
    assert parsed["watchdog"] == {"timeout": None, "reboot_timeout": None, "shutdown_timeout": None, "module": None}


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_a_single_multi_value_parses_as_a_list(version):
    tree = {
        "system": {
            "name-server": "192.0.2.53",
            "domain-search": "example.net",
            "login": {"radius": {"source-address": "192.0.2.1"}},
            "config-management": {"commit-archive": {"location": "sftp://b/cfg/"}},
            "sflow": {"interface": "eth0"},
        }
    }
    parsed = _dump(version, tree)
    assert parsed["name_servers"] == ["192.0.2.53"]
    assert parsed["domain_search"] == ["example.net"]
    assert parsed["login_radius"]["source_addresses"] == ["192.0.2.1"]
    assert parsed["config_management"]["archive_locations"] == ["sftp://b/cfg/"]
    assert parsed["sflow"]["interfaces"] == ["eth0"]


def test_the_principals_and_operator_groups_of_a_user():
    def user(**nodes):
        return _dump("1.5", {"system": {"login": {"user": {"alice": nodes}}}})["login"]["users"][0]

    several = user(authentication={"principal": ["ann", "bob"]}, operator={"group": ["noc", "audit"]})
    assert several["principals"] == ["ann", "bob"] and several["operator_groups"] == ["noc", "audit"]
    one = user(authentication={"principal": "ann"}, operator={"group": "noc"})
    assert one["principals"] == ["ann"] and one["operator_groups"] == ["noc"]
    assert one["otp"] is None and one["disabled"] is False


def test_every_op_leaf_has_a_key():
    """A spot check of leaves GET /config did not return before #1434."""
    v15 = EXPECTED_V1_5
    assert v15["login_radius"]["servers"][0] == {
        "server": "192.0.2.20", "port": 1812, "priority": 2, "timeout": 5, "disable": True,
    }  # fmt: skip
    assert v15["login_radius"]["security_mode"] == "mandatory" and v15["login_radius"]["vrf"] == "MGMT"
    assert v15["login_tacacs"]["servers"][0] == {"server": "192.0.2.30", "port": 49, "disable": True}
    assert v15["login_tacacs"]["timeout"] == 8 and v15["login_tacacs"]["security_mode"] == "optional"
    assert v15["login"]["operator_groups"][0] == {"name": "noc", "allow": ["show *", "ping *"]}
    assert v15["conntrack_log"]["level"] == "info" and v15["conntrack_log"]["queue_size"] == 1000
    assert v15["conntrack_ignore"][1]["description"] == "skip"
    custom = v15["conntrack_timeout_custom"][1]
    assert custom["destination_port"] == "443" and custom["inbound_interface"] == "eth0"
    assert custom["udp"] == {"replied": 30, "unreplied": 180}
    assert v15["ip"]["import_tables"] == ["100", "200"] and v15["ip"]["tcp_mss_probing"] == "force"
    kernel = v15["options"]["kernel"]
    assert kernel["quiet"] and kernel["debug_wireguard"] and kernel["amd_pstate_driver"] == "passive"
    assert kernel["memory"]["hugepage_sizes"] == [{"size": "1G", "count": 4}, {"size": "2M", "count": None}]
    assert v15["options"]["reboot_on_upgrade_failure"] == 10
    assert v15["watchdog"]["shutdown_timeout"] == 300 and v15["watchdog"]["module"] == "softdog"
    assert v15["frr"] == {"profile": "datacenter", "bmp": True, "descriptors": 4096, "irdp": True, "snmp": ["bgpd", "zebra"]}
    assert v15["lcd"] == {"device": "ttyS1", "model": "cfa-533"}
    netflow = v15["flow_accounting"]["netflow"]
    assert netflow["active_timeout"] == 120 and netflow["servers"][0]["source_interface"] == "eth0"
    assert v15["flow_accounting"]["vrf"] == "MGMT" and v15["flow_accounting"]["enable_egress"] is True
    assert v15["sflow"]["agent_interface"] == "eth0" and v15["sflow"]["polling"] == 30
    assert v15["sflow"]["drop_monitor_limit"] == 50 and v15["sflow"]["interfaces"] == ["eth0", "eth1"]
    assert v15["sflow"]["vrf"] == "MGMT" and v15["sflow"]["enable_egress"] is True
    assert v15["acceleration"] == {"qat": True} and v15["update_check"]["auto_check"] is True
    assert EXPECTED_V1_4["flow_accounting"]["netflow"]["engine_id"] == "7:1"


def test_keys_no_lab_has_are_gone():
    v15 = EXPECTED_V1_5
    assert "timeout" not in v15["login_radius"] and "source_address" not in v15["login_radius"]
    assert "timeout" not in v15["login_tacacs"]["servers"][0]
    assert "no_proxy" not in v15["proxy"]
    assert "address" not in v15["lcd"]
    assert "auto_install" not in v15["update_check"]
    assert "qat_devices" not in v15["acceleration"]
    assert "powersave" not in v15["console_devices"][0]
    assert "protocol" not in v15["conntrack_timeout_custom"][0]
    assert "source_address" not in v15["sflow"]["servers"][0]


def _tree_with_versioned_nodes():
    return {
        "system": {
            "sflow": {
                "agent-address": "10.0.0.1",
                "sampling-rate": "64",
                "server": {"192.0.2.8": {"port": "6343"}},
            },
            "host-name": "edge",
            "syslog": {
                "local": {
                    "facility": {"all": {"level": "info"}},
                    "preserve-fqdn": {},
                },
                "remote": {
                    "192.0.2.10": {
                        "facility": {"auth": {"level": "err"}},
                        "port": "514",
                    }
                },
                "global": {
                    "facility": {"kern": {"level": "warning"}},
                    "marker": {"interval": "60"},
                },
                "host": {
                    "192.0.2.11": {
                        "facility": {"daemon": {"level": "notice"}},
                    }
                },
            },
            "conntrack": {
                "timeout": {
                    "icmp": "30",
                    "tcp": {"established": "7440"},
                }
            },
            "flow-accounting": {
                "interface": ["eth0"],
                "sflow": {
                    "agent-address": "10.0.0.2",
                    "server": {"192.0.2.9": {"port": "6343"}},
                },
                "netflow": {
                    "interface": ["eth1"],
                    "version": "9",
                },
            },
            "config-management": {
                "commit-revisions": "20",
                "commit-archive": {
                    "location": ["scp://backup.example/cfg"],
                },
            },
        },
    }


def test_1_5_syslog_uses_local_and_remote_keys():
    parsed = get_system_mapper("1.5").parse_config(_tree_with_versioned_nodes())
    assert [f["facility"] for f in parsed["syslog"]["local_facilities"]] == ["all"]
    assert parsed["syslog"]["remote_hosts"][0]["host"] == "192.0.2.10"
    assert parsed["syslog_marker"] is None
    assert parsed["conntrack_global_timeouts"] is None
    assert parsed["sflow"]["agent_address"] == "10.0.0.1"
    assert parsed["flow_accounting"]["interfaces"] == ["eth1"]
    assert parsed["flow_accounting"]["sflow"] is None


def test_1_4_syslog_uses_global_and_host_keys():
    parsed = get_system_mapper("1.4").parse_config(_tree_with_versioned_nodes())
    assert [f["facility"] for f in parsed["syslog"]["local_facilities"]] == ["kern"]
    assert parsed["syslog"]["remote_hosts"][0]["host"] == "192.0.2.11"
    assert parsed["syslog_marker"]["interval"] == 60
    assert parsed["conntrack_global_timeouts"]["icmp"] == 30
    assert parsed["sflow"]["agent_address"] == "10.0.0.1"
    assert parsed["flow_accounting"]["interfaces"] == ["eth0"]
    assert parsed["flow_accounting"]["sflow"]["agent_address"] == "10.0.0.2"


def test_parse_config_management_archive_locations():
    system = _tree_with_versioned_nodes()["system"]
    cm = config_parse.parse_config_management(system)
    assert cm["commit_revisions"] == 20
    assert cm["archive_locations"] == ["scp://backup.example/cfg"]
    assert get_system_mapper("1.5").archive_locations(system) == ["scp://backup.example/cfg"]


def test_system_router_has_no_parse_helpers():
    text = Path(__file__).resolve().parents[1].joinpath("routers/system/system.py").read_text()
    assert "def _parse_" not in text


def test_get_config_returns_mapper_parse(monkeypatch):
    tree = _tree_with_versioned_nodes()
    expected = get_system_mapper("1.5").parse_config(tree)

    response = system_client(monkeypatch, SystemService(config=tree)).get("/vyos/system/config")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["hostname"] == expected["hostname"]
    assert body["syslog"]["local_facilities"][0]["facility"] == "all"
    assert body["sflow"]["agent_address"] == "10.0.0.1"
    assert body["conntrack_global_timeouts"] is None


def _granting(*granted):
    """A permission check that allows only these feature groups, recording each check."""
    from fastapi import HTTPException

    checked = []

    async def check(_request, feature):
        checked.append(feature)
        if feature not in granted:
            raise HTTPException(status_code=403, detail="Forbidden")

    return check, checked


def test_the_archive_diff_needs_system_and_configuration_read(monkeypatch):
    """The archive is SYSTEM data; the diff carries the whole config (CONFIGURATION)."""
    from rbac_permissions import FeatureGroup

    read, checked = _granting(FeatureGroup.SYSTEM)
    client = system_client(monkeypatch, object(), read=read)
    response = client.get("/vyos/system/config/archive-diff",
                          params={"archive_location": "sftp://b/cfg/", "filename": "config.boot"})

    assert response.status_code == 403
    assert checked == [FeatureGroup.SYSTEM, FeatureGroup.CONFIGURATION]


def test_a_restore_needs_configuration_write(monkeypatch):
    """The load commits a whole config, like save and discard."""
    from rbac_permissions import FeatureGroup

    class FakeService:
        def load_config_file(self, url):
            raise AssertionError("loaded without CONFIGURATION write")

    write, checked = _granting(FeatureGroup.SYSTEM)
    client = system_client(monkeypatch, FakeService(), write=write)
    response = client.post("/vyos/system/config/restore",
                           json={"archive_location": "sftp://b/cfg/", "filename": "config.boot.2026-11-27-0800"})

    assert response.status_code == 403
    assert checked == [FeatureGroup.SYSTEM, FeatureGroup.CONFIGURATION]


def test_a_restore_whose_reply_data_is_text_is_still_a_success(monkeypatch):
    """VyOS's /config-file load answers with its commit output as a string."""
    from pyvyos.core.rest_client import ApiResponse

    class FakeService:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            return {"system": {"config-management": {"commit-archive": {"location": ["sftp://b/cfg/"]}}}}

        def load_config_file(self, url):
            text: Any = "commit will be called in the background\n"
            return ApiResponse(status=200, request={}, result=text, error="")

    client = system_client(monkeypatch, FakeService())
    response = client.post("/vyos/system/config/restore",
                           json={"archive_location": "sftp://b/cfg/", "filename": "config.boot.2026-11-27-0800"})

    assert response.status_code == 200, response.text
    assert response.json()["success"] is True
