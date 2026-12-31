"""
SSH Service Batch Builder

Generates VyOS set/delete operations for ``service ssh``.

The 1.5-only leaves (``fido``, ``trusted-user-ca``) go through
``_versioned_path``: the mapper allowlist decides, and a leaf this device lacks
raises ``ValueError``. The cipher node name (1.4 ``ciphers``, 1.5 ``cipher``)
comes from the mapper.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ssh import SSHMapper
from vyos_mappers.ssh.ssh import FIDO, TRUSTED_USER_CA


class SSHBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(SSHMapper, CommandMapperRegistry.get_mapper("ssh", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a leaf only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    def get_capabilities(self) -> Dict[str, Any]:
        """Version-only leaves, value lists, ranges and defaults, read from the mapper."""
        m = self.m
        nodes = m.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                "fido": FIDO in nodes,
                "trusted_user_ca": TRUSTED_USER_CA in nodes,
            },
            "values": {
                "vrf_keywords": m.vrf_keywords(),
                "loglevels": m.loglevel_values(),
                "ciphers": m.cipher_values(),
                "macs": m.mac_values(),
                "key_exchanges": m.key_exchange_values(),
                "hostkey_algorithms": m.hostkey_algorithm_values(),
                "pubkey_accepted_algorithms": m.pubkey_accepted_algorithm_values(),
            },
            "ranges": m.ranges(),
            "defaults": m.defaults(),
        }

    # =======================================================================
    # Service
    # =======================================================================

    def set_ssh(self) -> "SSHBatchBuilder":
        """The bare ``service ssh`` node: sshd on port 22 with its defaults."""
        return self.add_set(self.m.get_ssh())

    def delete_ssh(self) -> "SSHBatchBuilder":
        """The whole ``service ssh`` node (stops sshd)."""
        return self.add_delete(self.m.get_ssh_delete())

    # =======================================================================
    # Multi-value leaves
    # =======================================================================

    def set_port(self, port: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_port(port))

    def delete_port(self, port: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_port_delete(port))

    def delete_all_ports(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_all_ports_delete())

    def set_listen_address(self, address: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_listen_address(address))

    def delete_listen_address(self, address: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_listen_address_delete(address))

    def delete_all_listen_addresses(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_all_listen_addresses_delete())

    def set_vrf(self, name: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_vrf(name))

    def delete_vrf(self, name: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_vrf_delete(name))

    def delete_all_vrfs(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_all_vrfs_delete())

    def set_cipher(self, algo: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_cipher(algo))

    def delete_cipher(self, algo: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_cipher_delete(algo))

    def delete_all_ciphers(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_all_ciphers_delete())

    def set_mac(self, algo: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_mac(algo))

    def delete_mac(self, algo: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_mac_delete(algo))

    def delete_all_macs(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_all_macs_delete())

    def set_key_exchange(self, algo: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_key_exchange(algo))

    def delete_key_exchange(self, algo: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_key_exchange_delete(algo))

    def delete_all_key_exchanges(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_all_key_exchanges_delete())

    def set_hostkey_algorithm(self, algo: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_hostkey_algorithm(algo))

    def delete_hostkey_algorithm(self, algo: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_hostkey_algorithm_delete(algo))

    def delete_all_hostkey_algorithms(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_all_hostkey_algorithms_delete())

    def set_pubkey_accepted_algorithm(self, algo: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_pubkey_accepted_algorithm(algo))

    def delete_pubkey_accepted_algorithm(self, algo: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_pubkey_accepted_algorithm_delete(algo))

    def delete_all_pubkey_accepted_algorithms(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_all_pubkey_accepted_algorithms_delete())

    # =======================================================================
    # Valueless flags
    # =======================================================================

    def set_disable_host_validation(self) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_disable_host_validation())

    def delete_disable_host_validation(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_disable_host_validation())

    def set_disable_password_authentication(self) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_disable_password_authentication())

    def delete_disable_password_authentication(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_disable_password_authentication())

    # =======================================================================
    # Single-value leaves
    # =======================================================================

    def set_loglevel(self, value: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_loglevel(value))

    def delete_loglevel(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_loglevel_delete())

    def set_client_keepalive_interval(self, value: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_client_keepalive_interval(value))

    def delete_client_keepalive_interval(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_client_keepalive_interval_delete())

    def set_trusted_user_ca(self, name: str) -> "SSHBatchBuilder":
        return self.add_set(self._versioned_path(TRUSTED_USER_CA, "get_trusted_user_ca", name))

    def delete_trusted_user_ca(self) -> "SSHBatchBuilder":
        return self.add_delete(self._versioned_path(TRUSTED_USER_CA, "get_trusted_user_ca_delete"))

    # =======================================================================
    # Access control
    # =======================================================================

    def delete_access_control(self) -> "SSHBatchBuilder":
        """``access-control`` itself (deleting its last entry leaves the bare node)."""
        return self.add_delete(self.m.get_access_control_delete())

    def delete_access_control_allow(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_access_control_allow_delete())

    def delete_access_control_deny(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_access_control_deny_delete())

    def set_access_control_allow_user(self, name: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_access_control_allow_user(name))

    def delete_access_control_allow_user(self, name: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_access_control_allow_user_delete(name))

    def set_access_control_allow_group(self, name: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_access_control_allow_group(name))

    def delete_access_control_allow_group(self, name: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_access_control_allow_group_delete(name))

    def set_access_control_deny_user(self, name: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_access_control_deny_user(name))

    def delete_access_control_deny_user(self, name: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_access_control_deny_user_delete(name))

    def set_access_control_deny_group(self, name: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_access_control_deny_group(name))

    def delete_access_control_deny_group(self, name: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_access_control_deny_group_delete(name))

    # =======================================================================
    # Dynamic protection
    # =======================================================================

    def set_dynamic_protection(self) -> "SSHBatchBuilder":
        """The bare node: sshguard with its default block, detect and threshold."""
        return self.add_set(self.m.get_dynamic_protection())

    def delete_dynamic_protection(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_dynamic_protection_delete())

    def set_dynamic_protection_allow_from(self, value: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_dynamic_protection_allow_from(value))

    def delete_dynamic_protection_allow_from(self, value: str) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_dynamic_protection_allow_from_delete(value))

    def delete_all_dynamic_protection_allow_from(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_all_dynamic_protection_allow_from_delete())

    def set_dynamic_protection_block_time(self, value: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_dynamic_protection_block_time(value))

    def delete_dynamic_protection_block_time(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_dynamic_protection_block_time_delete())

    def set_dynamic_protection_detect_time(self, value: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_dynamic_protection_detect_time(value))

    def delete_dynamic_protection_detect_time(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_dynamic_protection_detect_time_delete())

    def set_dynamic_protection_threshold(self, value: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_dynamic_protection_threshold(value))

    def delete_dynamic_protection_threshold(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_dynamic_protection_threshold_delete())

    # =======================================================================
    # FIDO (1.5)
    # =======================================================================

    def delete_fido(self) -> "SSHBatchBuilder":
        """``fido`` itself (deleting its last flag leaves the bare node)."""
        return self.add_delete(self._versioned_path(FIDO, "get_fido"))

    def set_fido_pin_required(self) -> "SSHBatchBuilder":
        return self.add_set(self._versioned_path(FIDO, "get_fido_pin_required"))

    def delete_fido_pin_required(self) -> "SSHBatchBuilder":
        return self.add_delete(self._versioned_path(FIDO, "get_fido_pin_required"))

    def set_fido_touch_required(self) -> "SSHBatchBuilder":
        return self.add_set(self._versioned_path(FIDO, "get_fido_touch_required"))

    def delete_fido_touch_required(self) -> "SSHBatchBuilder":
        return self.add_delete(self._versioned_path(FIDO, "get_fido_touch_required"))

    # =======================================================================
    # Rekey (needs data)
    # =======================================================================

    def delete_rekey(self) -> "SSHBatchBuilder":
        """``rekey`` itself: it cannot stay without ``data``."""
        return self.add_delete(self.m.get_rekey_delete())

    def set_rekey_data(self, value: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_rekey_data(value))

    def delete_rekey_data(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_rekey_data_delete())

    def set_rekey_time(self, value: str) -> "SSHBatchBuilder":
        return self.add_set(self.m.get_rekey_time(value))

    def delete_rekey_time(self) -> "SSHBatchBuilder":
        return self.add_delete(self.m.get_rekey_time_delete())
