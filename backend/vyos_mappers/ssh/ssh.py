"""SSH service command mapper.

Config tree (1.5-only leaves are on ``SSHMapperV1_5``):
  service ssh
    access-control
      allow { user <name>, group <name> }   (multi)
      deny  { user <name>, group <name> }   (multi)
    ciphers <algo>                          (multi; 1.5 names it ``cipher``)
    client-keepalive-interval <1-65535>
    disable-host-validation                 (valueless)
    disable-password-authentication         (valueless)
    dynamic-protection                      (valueless parent)
      allow-from <ip|prefix>                (multi)
      block-time | detect-time | threshold <1-65535>
    fido { pin-required, touch-required }   (1.5 only, valueless)
    hostkey-algorithm <algo>                (multi)
    key-exchange <algo>                     (multi)
    listen-address <ip>                     (multi)
    loglevel <quiet|fatal|error|info|verbose>
    mac <algo>                              (multi)
    port <1-65535>                          (multi)
    pubkey-accepted-algorithm <algo>        (multi)
    rekey { data <1-65535>, time <1-65535> } (needs data)
    trusted-user-ca <pki openssh name>      (1.5 only)
    vrf <default|name>                      (multi)
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from ..base import BaseFeatureMapper

BASE = ["service", "ssh"]

FIDO = "fido"
TRUSTED_USER_CA = "trusted-user-ca"

# `allowed:` on both labs. The cipher list is the 1.5 list: 1.4 also lists
# rijndael-cbc@lysator.liu.se, which passes 1.4 verify and then stops sshd
# (`sshd -t` rejects it; the lab refused SSH until it was deleted), so it is
# never offered.
CIPHER_VALUES = [
    "3des-cbc", "aes128-cbc", "aes192-cbc", "aes256-cbc", "aes128-ctr",
    "aes192-ctr", "aes256-ctr", "aes128-gcm@openssh.com",
    "aes256-gcm@openssh.com", "chacha20-poly1305@openssh.com",
]
MAC_VALUES = [
    "hmac-sha1", "hmac-sha1-96", "hmac-sha2-256", "hmac-sha2-512", "hmac-md5",
    "hmac-md5-96", "umac-64@openssh.com", "umac-128@openssh.com",
    "hmac-sha1-etm@openssh.com", "hmac-sha1-96-etm@openssh.com",
    "hmac-sha2-256-etm@openssh.com", "hmac-sha2-512-etm@openssh.com",
    "hmac-md5-etm@openssh.com", "hmac-md5-96-etm@openssh.com",
    "umac-64-etm@openssh.com", "umac-128-etm@openssh.com",
]
KEY_EXCHANGE_VALUES = [
    "diffie-hellman-group1-sha1", "diffie-hellman-group14-sha1",
    "diffie-hellman-group14-sha256", "diffie-hellman-group16-sha512",
    "diffie-hellman-group18-sha512", "diffie-hellman-group-exchange-sha1",
    "diffie-hellman-group-exchange-sha256", "ecdh-sha2-nistp256",
    "ecdh-sha2-nistp384", "ecdh-sha2-nistp521", "curve25519-sha256",
    "curve25519-sha256@libssh.org",
]
HOSTKEY_ALGORITHM_VALUES = [
    "ssh-ed25519", "ssh-ed25519-cert-v01@openssh.com",
    "sk-ssh-ed25519@openssh.com", "sk-ssh-ed25519-cert-v01@openssh.com",
    "ssh-rsa", "rsa-sha2-256", "rsa-sha2-512", "ssh-dss",
    "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521",
    "sk-ecdsa-sha2-nistp256@openssh.com",
    "webauthn-sk-ecdsa-sha2-nistp256@openssh.com",
    "ssh-rsa-cert-v01@openssh.com", "rsa-sha2-256-cert-v01@openssh.com",
    "rsa-sha2-512-cert-v01@openssh.com", "ssh-dss-cert-v01@openssh.com",
    "ecdsa-sha2-nistp256-cert-v01@openssh.com",
    "ecdsa-sha2-nistp384-cert-v01@openssh.com",
    "ecdsa-sha2-nistp521-cert-v01@openssh.com",
    "sk-ecdsa-sha2-nistp256-cert-v01@openssh.com",
]
PUBKEY_ACCEPTED_ALGORITHM_VALUES = [
    "ssh-ed25519", "ssh-ed25519-cert-v01@openssh.com",
    "sk-ssh-ed25519@openssh.com", "sk-ssh-ed25519-cert-v01@openssh.com",
    "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp256-cert-v01@openssh.com",
    "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp384-cert-v01@openssh.com",
    "ecdsa-sha2-nistp521", "ecdsa-sha2-nistp521-cert-v01@openssh.com",
    "sk-ecdsa-sha2-nistp256@openssh.com",
    "sk-ecdsa-sha2-nistp256-cert-v01@openssh.com",
    "webauthn-sk-ecdsa-sha2-nistp256@openssh.com", "ssh-dss",
    "ssh-dss-cert-v01@openssh.com", "ssh-rsa", "ssh-rsa-cert-v01@openssh.com",
    "rsa-sha2-256", "rsa-sha2-256-cert-v01@openssh.com", "rsa-sha2-512",
    "rsa-sha2-512-cert-v01@openssh.com",
]
LOGLEVEL_VALUES = ["quiet", "fatal", "error", "info", "verbose"]

# Validator ranges (`numeric --range`) both labs share.
RANGES: Dict[str, Dict[str, int]] = {
    "port": {"min": 1, "max": 65535},
    "client_keepalive_interval": {"min": 1, "max": 65535},
    "dynamic_protection_block_time": {"min": 1, "max": 65535},
    "dynamic_protection_detect_time": {"min": 1, "max": 65535},
    "dynamic_protection_threshold": {"min": 1, "max": 65535},
    "rekey_data": {"min": 1, "max": 65535},
    "rekey_time": {"min": 1, "max": 65535},
}

# vyos.xml_ref.get_defaults on both labs; not written to the config tree.
DEFAULTS: Dict[str, str] = {
    "port": "22",
    "vrf": "default",
    "loglevel": "info",
    "dynamic_protection_block_time": "120",
    "dynamic_protection_detect_time": "1800",
    "dynamic_protection_threshold": "30",
}


class SSHMapper(BaseFeatureMapper):
    """SSH commands both labs share; returned as-is on 1.4.

    ``fido`` and ``trusted-user-ca`` live on ``SSHMapperV1_5``. ``versioned_nodes``
    reports a node when every path method under it is on this mapper, so the
    builder and capabilities never read the version string. The cipher node is
    ``ciphers`` here and ``cipher`` on the subclass.
    """

    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        FIDO: ("get_fido", "get_fido_pin_required", "get_fido_touch_required"),
        TRUSTED_USER_CA: ("get_trusted_user_ca", "get_trusted_user_ca_delete"),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only nodes this device has."""
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"ssh {node} is not supported on this device")

    def cipher_node(self) -> str:
        """The cipher leaf: ``ciphers`` on 1.4."""
        return "ciphers"

    # ========================================================================
    # Allowed values, ranges and defaults (lab templates)
    # ========================================================================

    def loglevel_values(self) -> List[str]:
        return list(LOGLEVEL_VALUES)

    def cipher_values(self) -> List[str]:
        return list(CIPHER_VALUES)

    def mac_values(self) -> List[str]:
        return list(MAC_VALUES)

    def key_exchange_values(self) -> List[str]:
        return list(KEY_EXCHANGE_VALUES)

    def hostkey_algorithm_values(self) -> List[str]:
        return list(HOSTKEY_ALGORITHM_VALUES)

    def pubkey_accepted_algorithm_values(self) -> List[str]:
        return list(PUBKEY_ACCEPTED_ALGORITHM_VALUES)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {name: dict(bounds) for name, bounds in RANGES.items()}

    def defaults(self) -> Dict[str, str]:
        return dict(DEFAULTS)

    # ========================================================================
    # Parse
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config

        return parse_config(self, full_config)

    # ========================================================================
    # Service
    # ========================================================================

    def get_ssh(self) -> List[str]:
        return list(BASE)

    def get_ssh_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # Multi-value leaves
    # ========================================================================

    def get_port(self, port: str) -> List[str]:
        return BASE + ["port", port]

    def get_port_delete(self, port: str) -> List[str]:
        return BASE + ["port", port]

    def get_all_ports_delete(self) -> List[str]:
        return BASE + ["port"]

    def get_listen_address(self, address: str) -> List[str]:
        return BASE + ["listen-address", address]

    def get_listen_address_delete(self, address: str) -> List[str]:
        return BASE + ["listen-address", address]

    def get_all_listen_addresses_delete(self) -> List[str]:
        return BASE + ["listen-address"]

    def get_vrf(self, name: str) -> List[str]:
        return BASE + ["vrf", name]

    def get_vrf_delete(self, name: str) -> List[str]:
        return BASE + ["vrf", name]

    def get_all_vrfs_delete(self) -> List[str]:
        return BASE + ["vrf"]

    def get_cipher(self, algo: str) -> List[str]:
        return BASE + [self.cipher_node(), algo]

    def get_cipher_delete(self, algo: str) -> List[str]:
        return BASE + [self.cipher_node(), algo]

    def get_all_ciphers_delete(self) -> List[str]:
        return BASE + [self.cipher_node()]

    def get_mac(self, algo: str) -> List[str]:
        return BASE + ["mac", algo]

    def get_mac_delete(self, algo: str) -> List[str]:
        return BASE + ["mac", algo]

    def get_all_macs_delete(self) -> List[str]:
        return BASE + ["mac"]

    def get_key_exchange(self, algo: str) -> List[str]:
        return BASE + ["key-exchange", algo]

    def get_key_exchange_delete(self, algo: str) -> List[str]:
        return BASE + ["key-exchange", algo]

    def get_all_key_exchanges_delete(self) -> List[str]:
        return BASE + ["key-exchange"]

    def get_hostkey_algorithm(self, algo: str) -> List[str]:
        return BASE + ["hostkey-algorithm", algo]

    def get_hostkey_algorithm_delete(self, algo: str) -> List[str]:
        return BASE + ["hostkey-algorithm", algo]

    def get_all_hostkey_algorithms_delete(self) -> List[str]:
        return BASE + ["hostkey-algorithm"]

    def get_pubkey_accepted_algorithm(self, algo: str) -> List[str]:
        return BASE + ["pubkey-accepted-algorithm", algo]

    def get_pubkey_accepted_algorithm_delete(self, algo: str) -> List[str]:
        return BASE + ["pubkey-accepted-algorithm", algo]

    def get_all_pubkey_accepted_algorithms_delete(self) -> List[str]:
        return BASE + ["pubkey-accepted-algorithm"]

    # ========================================================================
    # Valueless flags
    # ========================================================================

    def get_disable_host_validation(self) -> List[str]:
        return BASE + ["disable-host-validation"]

    def get_disable_password_authentication(self) -> List[str]:
        return BASE + ["disable-password-authentication"]

    # ========================================================================
    # Single-value leaves
    # ========================================================================

    def get_loglevel(self, value: str) -> List[str]:
        return BASE + ["loglevel", value]

    def get_loglevel_delete(self) -> List[str]:
        return BASE + ["loglevel"]

    def get_client_keepalive_interval(self, value: str) -> List[str]:
        return BASE + ["client-keepalive-interval", value]

    def get_client_keepalive_interval_delete(self) -> List[str]:
        return BASE + ["client-keepalive-interval"]

    # ========================================================================
    # Access control
    # ========================================================================

    def get_access_control_delete(self) -> List[str]:
        return BASE + ["access-control"]

    def get_access_control_allow_delete(self) -> List[str]:
        return BASE + ["access-control", "allow"]

    def get_access_control_deny_delete(self) -> List[str]:
        return BASE + ["access-control", "deny"]

    def get_access_control_allow_user(self, name: str) -> List[str]:
        return BASE + ["access-control", "allow", "user", name]

    def get_access_control_allow_user_delete(self, name: str) -> List[str]:
        return BASE + ["access-control", "allow", "user", name]

    def get_access_control_allow_group(self, name: str) -> List[str]:
        return BASE + ["access-control", "allow", "group", name]

    def get_access_control_allow_group_delete(self, name: str) -> List[str]:
        return BASE + ["access-control", "allow", "group", name]

    def get_access_control_deny_user(self, name: str) -> List[str]:
        return BASE + ["access-control", "deny", "user", name]

    def get_access_control_deny_user_delete(self, name: str) -> List[str]:
        return BASE + ["access-control", "deny", "user", name]

    def get_access_control_deny_group(self, name: str) -> List[str]:
        return BASE + ["access-control", "deny", "group", name]

    def get_access_control_deny_group_delete(self, name: str) -> List[str]:
        return BASE + ["access-control", "deny", "group", name]

    # ========================================================================
    # Dynamic protection
    # ========================================================================

    def get_dynamic_protection(self) -> List[str]:
        return BASE + ["dynamic-protection"]

    def get_dynamic_protection_delete(self) -> List[str]:
        return BASE + ["dynamic-protection"]

    def get_dynamic_protection_allow_from(self, value: str) -> List[str]:
        return BASE + ["dynamic-protection", "allow-from", value]

    def get_dynamic_protection_allow_from_delete(self, value: str) -> List[str]:
        return BASE + ["dynamic-protection", "allow-from", value]

    def get_all_dynamic_protection_allow_from_delete(self) -> List[str]:
        return BASE + ["dynamic-protection", "allow-from"]

    def get_dynamic_protection_block_time(self, value: str) -> List[str]:
        return BASE + ["dynamic-protection", "block-time", value]

    def get_dynamic_protection_block_time_delete(self) -> List[str]:
        return BASE + ["dynamic-protection", "block-time"]

    def get_dynamic_protection_detect_time(self, value: str) -> List[str]:
        return BASE + ["dynamic-protection", "detect-time", value]

    def get_dynamic_protection_detect_time_delete(self) -> List[str]:
        return BASE + ["dynamic-protection", "detect-time"]

    def get_dynamic_protection_threshold(self, value: str) -> List[str]:
        return BASE + ["dynamic-protection", "threshold", value]

    def get_dynamic_protection_threshold_delete(self) -> List[str]:
        return BASE + ["dynamic-protection", "threshold"]

    # ========================================================================
    # Rekey
    # ========================================================================

    def get_rekey_delete(self) -> List[str]:
        return BASE + ["rekey"]

    def get_rekey_data(self, value: str) -> List[str]:
        return BASE + ["rekey", "data", value]

    def get_rekey_data_delete(self) -> List[str]:
        return BASE + ["rekey", "data"]

    def get_rekey_time(self, value: str) -> List[str]:
        return BASE + ["rekey", "time", value]

    def get_rekey_time_delete(self) -> List[str]:
        return BASE + ["rekey", "time"]
