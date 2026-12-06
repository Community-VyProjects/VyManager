"""Golden paths and version gates for SSH.

Samples were committed on both labs (1.4.3 and 2026.09 rolling), except
``listen-address``, a lone ``port``, a non-default ``vrf``,
``disable-password-authentication`` and ``delete service ssh``, which would cut
the lab's own SSH access; their paths were checked with ``validateTmplPath``. ``fido`` and
``trusted-user-ca`` exist only on 1.5; the 1.4 mapper raises ``ValueError``.
The cipher node is ``ciphers`` on 1.4 and ``cipher`` on 1.5.
"""

import inspect
from typing import cast

import pytest

from routers.ssh.ssh import SSHConfig
from vyos_builders.ssh import SSHBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ssh import SSHMapper
from vyos_mappers.ssh import ssh_versions
from vyos_mappers.ssh.ssh_versions import SSHMapperV1_5

BASE = ["service", "ssh"]
ROLLING = "2026.09.23-0027-rolling"

COMMON_CASES = [
    ("set_ssh", (), "set", BASE),
    ("delete_ssh", (), "delete", BASE),
    ("set_port", ("2222",), "set", BASE + ["port", "2222"]),
    ("delete_port", ("2222",), "delete", BASE + ["port", "2222"]),
    ("delete_all_ports", (), "delete", BASE + ["port"]),
    ("set_listen_address", ("192.0.2.1",), "set", BASE + ["listen-address", "192.0.2.1"]),
    ("delete_listen_address", ("fe80::1%eth0",), "delete", BASE + ["listen-address", "fe80::1%eth0"]),
    ("delete_all_listen_addresses", (), "delete", BASE + ["listen-address"]),
    ("set_vrf", ("default",), "set", BASE + ["vrf", "default"]),
    ("delete_vrf", ("default",), "delete", BASE + ["vrf", "default"]),
    ("delete_all_vrfs", (), "delete", BASE + ["vrf"]),
    ("set_mac", ("hmac-sha2-256",), "set", BASE + ["mac", "hmac-sha2-256"]),
    ("delete_mac", ("hmac-sha2-256",), "delete", BASE + ["mac", "hmac-sha2-256"]),
    ("delete_all_macs", (), "delete", BASE + ["mac"]),
    ("set_key_exchange", ("curve25519-sha256",), "set", BASE + ["key-exchange", "curve25519-sha256"]),
    ("delete_key_exchange", ("ecdh-sha2-nistp256",), "delete", BASE + ["key-exchange", "ecdh-sha2-nistp256"]),
    ("delete_all_key_exchanges", (), "delete", BASE + ["key-exchange"]),
    ("set_hostkey_algorithm", ("ssh-ed25519",), "set", BASE + ["hostkey-algorithm", "ssh-ed25519"]),
    ("delete_hostkey_algorithm", ("rsa-sha2-512",), "delete", BASE + ["hostkey-algorithm", "rsa-sha2-512"]),
    ("delete_all_hostkey_algorithms", (), "delete", BASE + ["hostkey-algorithm"]),
    ("set_pubkey_accepted_algorithm", ("ssh-ed25519",), "set", BASE + ["pubkey-accepted-algorithm", "ssh-ed25519"]),
    ("delete_pubkey_accepted_algorithm", ("ssh-ed25519",), "delete", BASE + ["pubkey-accepted-algorithm", "ssh-ed25519"]),
    ("delete_all_pubkey_accepted_algorithms", (), "delete", BASE + ["pubkey-accepted-algorithm"]),
    ("set_disable_host_validation", (), "set", BASE + ["disable-host-validation"]),
    ("delete_disable_host_validation", (), "delete", BASE + ["disable-host-validation"]),
    ("set_disable_password_authentication", (), "set", BASE + ["disable-password-authentication"]),
    ("delete_disable_password_authentication", (), "delete", BASE + ["disable-password-authentication"]),
    ("set_loglevel", ("verbose",), "set", BASE + ["loglevel", "verbose"]),
    ("delete_loglevel", (), "delete", BASE + ["loglevel"]),
    ("set_client_keepalive_interval", ("30",), "set", BASE + ["client-keepalive-interval", "30"]),
    ("delete_client_keepalive_interval", (), "delete", BASE + ["client-keepalive-interval"]),
    ("delete_access_control", (), "delete", BASE + ["access-control"]),
    ("delete_access_control_allow", (), "delete", BASE + ["access-control", "allow"]),
    ("delete_access_control_deny", (), "delete", BASE + ["access-control", "deny"]),
    ("set_access_control_allow_user", ("vyos",), "set", BASE + ["access-control", "allow", "user", "vyos"]),
    ("delete_access_control_allow_user", ("vyos",), "delete", BASE + ["access-control", "allow", "user", "vyos"]),
    ("set_access_control_allow_group", ("users",), "set", BASE + ["access-control", "allow", "group", "users"]),
    ("delete_access_control_allow_group", ("users",), "delete", BASE + ["access-control", "allow", "group", "users"]),
    ("set_access_control_deny_user", ("T-u",), "set", BASE + ["access-control", "deny", "user", "T-u"]),
    ("delete_access_control_deny_user", ("T-u",), "delete", BASE + ["access-control", "deny", "user", "T-u"]),
    ("set_access_control_deny_group", ("tg",), "set", BASE + ["access-control", "deny", "group", "tg"]),
    ("delete_access_control_deny_group", ("tg",), "delete", BASE + ["access-control", "deny", "group", "tg"]),
    ("set_dynamic_protection", (), "set", BASE + ["dynamic-protection"]),
    ("delete_dynamic_protection", (), "delete", BASE + ["dynamic-protection"]),
    ("set_dynamic_protection_allow_from", ("192.0.2.0/24",), "set", BASE + ["dynamic-protection", "allow-from", "192.0.2.0/24"]),
    ("delete_dynamic_protection_allow_from", ("2001:db8::1",), "delete", BASE + ["dynamic-protection", "allow-from", "2001:db8::1"]),
    ("delete_all_dynamic_protection_allow_from", (), "delete", BASE + ["dynamic-protection", "allow-from"]),
    ("set_dynamic_protection_block_time", ("300",), "set", BASE + ["dynamic-protection", "block-time", "300"]),
    ("delete_dynamic_protection_block_time", (), "delete", BASE + ["dynamic-protection", "block-time"]),
    ("set_dynamic_protection_detect_time", ("600",), "set", BASE + ["dynamic-protection", "detect-time", "600"]),
    ("delete_dynamic_protection_detect_time", (), "delete", BASE + ["dynamic-protection", "detect-time"]),
    ("set_dynamic_protection_threshold", ("10",), "set", BASE + ["dynamic-protection", "threshold", "10"]),
    ("delete_dynamic_protection_threshold", (), "delete", BASE + ["dynamic-protection", "threshold"]),
    ("delete_rekey", (), "delete", BASE + ["rekey"]),
    ("set_rekey_data", ("100",), "set", BASE + ["rekey", "data", "100"]),
    ("delete_rekey_data", (), "delete", BASE + ["rekey", "data"]),
    ("set_rekey_time", ("60",), "set", BASE + ["rekey", "time", "60"]),
    ("delete_rekey_time", (), "delete", BASE + ["rekey", "time"]),
]

# Same op, version-specific node name.
CIPHER_CASES = [
    ("set_cipher", ("aes256-ctr",), "set", ["aes256-ctr"]),
    ("delete_cipher", ("chacha20-poly1305@openssh.com",), "delete", ["chacha20-poly1305@openssh.com"]),
    ("delete_all_ciphers", (), "delete", []),
]

V15_CASES = [
    ("delete_fido", (), "delete", BASE + ["fido"]),
    ("set_fido_pin_required", (), "set", BASE + ["fido", "pin-required"]),
    ("delete_fido_pin_required", (), "delete", BASE + ["fido", "pin-required"]),
    ("set_fido_touch_required", (), "set", BASE + ["fido", "touch-required"]),
    ("delete_fido_touch_required", (), "delete", BASE + ["fido", "touch-required"]),
    ("set_trusted_user_ca", ("T-ca",), "set", BASE + ["trusted-user-ca", "T-ca"]),
    ("delete_trusted_user_ca", (), "delete", BASE + ["trusted-user-ca"]),
]


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
def test_ssh_common_paths(version, method, args, op, expected_path):
    builder = SSHBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


@pytest.mark.parametrize("version, node", [("1.4", "ciphers"), ("1.5", "cipher"), (ROLLING, "cipher")])
@pytest.mark.parametrize("method, args, op, tail", CIPHER_CASES)
def test_ssh_cipher_node_follows_the_version(version, node, method, args, op, tail):
    builder = SSHBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, BASE + [node] + tail)]


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_ssh_v1_5_paths(version, method, args, op, expected_path):
    builder = SSHBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_ssh_1_5_leaves_rejected_on_1_4(method, args, op, expected_path):
    builder = SSHBatchBuilder(version="1.4")
    node = "fido" if "fido" in method else "trusted-user-ca"
    with pytest.raises(ValueError, match=f"^ssh {node} is not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(SSHBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in COMMON_CASES + CIPHER_CASES + V15_CASES}


@pytest.mark.parametrize(
    "version, expected",
    [("1.4", SSHMapper), ("1.4.3", SSHMapper), ("1.5", SSHMapperV1_5), (ROLLING, SSHMapperV1_5)],
)
def test_registry_returns_the_version_class(version, expected):
    assert type(CommandMapperRegistry.get_mapper("ssh", version)) is expected


def test_version_only_methods_stay_on_the_subclass():
    for name in ("get_fido", "get_fido_pin_required", "get_trusted_user_ca"):
        assert not hasattr(SSHMapper, name), name
    assert "MergedMapper" not in inspect.getsource(ssh_versions)


def test_no_1_4_version_file():
    from pathlib import Path

    package = Path(inspect.getfile(ssh_versions)).parent
    assert sorted(p.name for p in package.glob("*.py")) == ["__init__.py", "v1_5.py"]


def test_capabilities_follow_the_mapper():
    v14 = SSHBatchBuilder(version="1.4").get_capabilities()
    v15 = SSHBatchBuilder(version=ROLLING).get_capabilities()
    assert "version_info" not in v14
    assert v14["features"] == {"fido": False, "trusted_user_ca": False}
    assert v15["features"] == {"fido": True, "trusted_user_ca": True}
    assert v14["values"] == v15["values"]
    assert "rijndael-cbc@lysator.liu.se" not in v14["values"]["ciphers"]
    assert len(v14["values"]["ciphers"]) == 10
    assert v14["values"]["loglevels"] == ["quiet", "fatal", "error", "info", "verbose"]
    assert v14["defaults"] == {
        "port": "22",
        "vrf": "default",
        "loglevel": "info",
        "dynamic_protection_block_time": "120",
        "dynamic_protection_detect_time": "1800",
        "dynamic_protection_threshold": "30",
    }
    assert v14["ranges"]["port"] == {"min": 1, "max": 65535}
    assert set(v14["ranges"]) == {
        "port",
        "client_keepalive_interval",
        "dynamic_protection_block_time",
        "dynamic_protection_detect_time",
        "dynamic_protection_threshold",
        "rekey_data",
        "rekey_time",
    }


def test_capabilities_read_the_allowlist_not_the_version(monkeypatch):
    monkeypatch.setattr(
        CommandMapperRegistry, "get_mapper", lambda _feature, version: SSHMapperV1_5(version)
    )
    caps = SSHBatchBuilder(version="1.4").get_capabilities()
    assert caps["features"] == {"fido": True, "trusted_user_ca": True}


def _tree(cipher_node):
    return {
        "service": {
            "ssh": {
                "port": ["2222", "22"],
                "listen-address": ["192.0.2.10", "fe80::1%eth0"],
                "vrf": ["default"],
                "disable-host-validation": {},
                "disable-password-authentication": {},
                "loglevel": "verbose",
                "client-keepalive-interval": "60",
                cipher_node: ["chacha20-poly1305@openssh.com", "aes256-ctr"],
                "mac": ["hmac-sha2-256"],
                "key-exchange": ["curve25519-sha256", "ecdh-sha2-nistp256"],
                "hostkey-algorithm": ["ssh-ed25519"],
                "pubkey-accepted-algorithm": ["ssh-ed25519"],
                "trusted-user-ca": "T-ca",
                "access-control": {
                    "allow": {"user": ["vyos"], "group": ["users"]},
                    "deny": {"user": ["T-u"], "group": ["tg"]},
                },
                "dynamic-protection": {
                    "allow-from": ["192.0.2.0/24"],
                    "block-time": "300",
                    "detect-time": "600",
                    "threshold": "10",
                },
                "fido": {"pin-required": {}, "touch-required": {}},
                "rekey": {"data": "100", "time": "60"},
            }
        }
    }


@pytest.mark.parametrize("version, node", [("1.4", "ciphers"), (ROLLING, "cipher")])
def test_parse_feeds_the_router_model(version, node):
    mapper = cast(SSHMapper, CommandMapperRegistry.get_mapper("ssh", version))
    parsed = SSHConfig(**mapper.parse_config(_tree(node))).model_dump()
    assert parsed == {
        "configured": True,
        "ports": ["2222", "22"],
        "listen_addresses": ["192.0.2.10", "fe80::1%eth0"],
        "vrfs": ["default"],
        "disable_host_validation": True,
        "disable_password_authentication": True,
        "loglevel": "verbose",
        "client_keepalive_interval": "60",
        "ciphers": ["chacha20-poly1305@openssh.com", "aes256-ctr"],
        "macs": ["hmac-sha2-256"],
        "key_exchanges": ["curve25519-sha256", "ecdh-sha2-nistp256"],
        "hostkey_algorithms": ["ssh-ed25519"],
        "pubkey_accepted_algorithms": ["ssh-ed25519"],
        "trusted_user_ca": "T-ca",
        "access_control": {
            "allow_users": ["vyos"],
            "allow_groups": ["users"],
            "deny_users": ["T-u"],
            "deny_groups": ["tg"],
        },
        "dynamic_protection": {
            "enabled": True,
            "allow_from": ["192.0.2.0/24"],
            "block_time": "300",
            "detect_time": "600",
            "threshold": "10",
        },
        "fido": {"pin_required": True, "touch_required": True},
        "rekey": {"data": "100", "time": "60"},
    }


def test_parse_reads_only_this_version_cipher_node():
    tree = {"service": {"ssh": {"ciphers": ["aes256-ctr"]}}}
    v15 = cast(SSHMapper, CommandMapperRegistry.get_mapper("ssh", ROLLING))
    assert v15.parse_config(tree)["ciphers"] == []


def test_parse_bare_nodes_are_present():
    mapper = cast(SSHMapper, CommandMapperRegistry.get_mapper("ssh", "1.4"))
    parsed = SSHConfig(**mapper.parse_config({"service": {"ssh": {"dynamic-protection": {}}}})).model_dump()
    assert parsed["configured"] is True
    assert parsed["dynamic_protection"]["enabled"] is True
    assert parsed["ports"] == []


def test_parse_absent_service_has_the_same_shape():
    mapper = cast(SSHMapper, CommandMapperRegistry.get_mapper("ssh", "1.4"))
    parsed = SSHConfig(**mapper.parse_config({})).model_dump()
    assert parsed["configured"] is False
    assert parsed == SSHConfig(**mapper.parse_config({"service": {"ssh": {}}})).model_dump() | {"configured": False}
