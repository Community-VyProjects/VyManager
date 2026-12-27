"""SSH parse_config feeds the router response model.

The mapper owns the tree walk (vyos_mappers/ssh/config_parse.py); the router
returns ``SSHConfig(**mapper.parse_config(full_config))``.
"""

from typing import cast

import pytest

from routers.ssh.ssh import SSHConfig
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ssh import SSHMapper

ROLLING = "2026.09.23-0027-rolling"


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
