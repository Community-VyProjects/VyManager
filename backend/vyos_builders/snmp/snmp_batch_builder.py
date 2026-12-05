"""
SNMP Service Batch Builder

Generates VyOS set/delete operations for the SNMP service.

Configuration lives under: service snmp. The leaves are the same on VyOS 1.4
and 1.5; the allowed values come from the mapper.

Multi-argument builder methods receive their arguments comma-separated from the
router (e.g. set_community_authorization -> "community,ro"). The last argument
keeps any further commas, so a password with a comma is preserved.
"""

from typing import Dict, Any, cast
import re
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.snmp import SNMPMapper
from vyos_builders.base import BatchBuilder

# Lab script regex `[a-z0-9./_-]+` without `/`, and no leading dot: a file in
# /config/user-data (VyOS joins a relative name onto that directory).
SCRIPT_FILE_NAME = re.compile(r"[a-z0-9_-][a-z0-9._-]*")

# val_help on both labs
PORT_RANGE = {"min": 1, "max": 65535}
MIB_INTERFACE_MAX_RANGE = {"min": 1, "max": 4294967295}
# plaintext-password syntax `.{8,}` on both labs
PASSWORD_MIN_LENGTH = 8
# contact/location `.{1,255}`, description `.{0,255}`, community `{1,100}`
TEXT_MAX_LENGTH = 255
COMMUNITY_MAX_LENGTH = 100


class SNMPBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(SNMPMapper, CommandMapperRegistry.get_mapper("snmp", version))

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "snmp": {
                    "supported": True,
                    "description": "Simple Network Management Protocol service",
                    "text_max_length": TEXT_MAX_LENGTH,
                },
                "protocol": {
                    "supported": True,
                    "description": "Transport protocol for SNMP",
                    "values": self.m.protocol_values(),
                    "default": "udp",
                },
                "oid_enable": {
                    "supported": True,
                    "description": "Enable OIDs that are disabled by default",
                    "multi_value": True,
                    "values": self.m.oid_enable_values(),
                },
                "smux_peer": {
                    "supported": True,
                    "description": "Register a subtree for SMUX-based processing",
                    "multi_value": True,
                },
                "listen_address": {
                    "supported": True,
                    "description": "Addresses (and ports) to listen for SNMP requests",
                    "default_port": "161",
                    "port_range": dict(PORT_RANGE),
                },
                "community": {
                    "supported": True,
                    "description": "SNMPv1/v2c community configuration",
                    "authorization_values": self.m.access_mode_values(),
                    "default_authorization": "ro",
                    "name_max_length": COMMUNITY_MAX_LENGTH,
                },
                "mib": {
                    "supported": True,
                    "description": "IF-MIB data collection tuning",
                    "interface_prefixes": self.m.mib_interface_values(),
                    "interface_max_range": dict(MIB_INTERFACE_MAX_RANGE),
                },
                "script_extensions": {
                    "supported": True,
                    "description": "Extend SNMP agent with custom scripts",
                },
                "trap_target": {
                    "supported": True,
                    "description": "SNMPv1/v2c trap targets",
                    "default_port": "162",
                    "port_range": dict(PORT_RANGE),
                },
                "v3": {
                    "supported": True,
                    "description": "SNMPv3 (users, groups, views, trap targets)",
                    "auth_types": self.m.auth_type_values(),
                    "default_auth_type": "md5",
                    "privacy_types": self.m.privacy_type_values(),
                    "default_privacy_type": "des",
                    "mode_values": self.m.access_mode_values(),
                    "default_mode": "ro",
                    "seclevel_values": self.m.seclevel_values(),
                    "default_seclevel": "auth",
                    "trap_type_values": self.m.trap_type_values(),
                    "default_trap_type": "inform",
                    "trap_protocol_values": self.m.protocol_values(),
                    "default_trap_protocol": "udp",
                    "default_trap_port": "162",
                    "port_range": dict(PORT_RANGE),
                    "password_min_length": PASSWORD_MIN_LENGTH,
                },
            },
        }

    # =======================================================================
    # Global service
    # =======================================================================

    def delete_snmp(self) -> "SNMPBatchBuilder":
        """Delete the entire SNMP service configuration."""
        return self.add_delete(self.m.get_snmp())

    def set_contact(self, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_contact(value))

    def delete_contact(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_contact_delete())

    def set_description(self, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_description(value))

    def delete_description(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_description_delete())

    def set_location(self, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_location(value))

    def delete_location(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_location_delete())

    def set_protocol(self, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_protocol(value))

    def delete_protocol(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_protocol_delete())

    def set_trap_source(self, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_trap_source(value))

    def delete_trap_source(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_trap_source_delete())

    def set_vrf(self, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_vrf(value))

    def delete_vrf(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_vrf_delete())

    # ---------------------------------------------------------- smux-peer (multi)
    def set_smux_peer(self, oid: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_smux_peer(oid))

    def delete_smux_peer(self, oid: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_smux_peer(oid))

    def delete_all_smux_peers(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_smux_peers_delete())

    # -------------------------------------------------------- oid-enable (multi)
    def set_oid_enable(self, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_oid_enable(value))

    def delete_oid_enable(self, value: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_oid_enable(value))

    def delete_all_oid_enable(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_oid_enable_all_delete())

    # =======================================================================
    # Listen-address (tag node)
    # =======================================================================

    def set_listen_address(self, address: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_listen_address(address))

    def delete_listen_address(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_listen_address(address))

    def set_listen_address_port(self, address: str, port: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_listen_address_port(address, port))

    def delete_listen_address_port(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_listen_address_port_delete(address))

    # =======================================================================
    # Community (tag node)
    # =======================================================================

    def set_community(self, name: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_community(name))

    def delete_community(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_community(name))

    def set_community_authorization(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_community_authorization(name, value))

    def delete_community_authorization(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_community_authorization_delete(name))

    def set_community_client(self, name: str, client: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_community_client(name, client))

    def delete_community_client(self, name: str, client: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_community_client(name, client))

    def delete_all_community_clients(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_community_clients_delete(name))

    def set_community_network(self, name: str, network: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_community_network(name, network))

    def delete_community_network(self, name: str, network: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_community_network(name, network))

    def delete_all_community_networks(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_community_networks_delete(name))

    # =======================================================================
    # MIB
    # =======================================================================

    def delete_mib(self) -> "SNMPBatchBuilder":
        """Remove `mib`; deleting its last leaf leaves the bare node."""
        return self.add_delete(self.m.get_mib_delete())

    def set_mib_interface(self, prefix: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_mib_interface(prefix))

    def delete_mib_interface(self, prefix: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_mib_interface(prefix))

    def delete_all_mib_interfaces(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_mib_interfaces_delete())

    def set_mib_interface_max(self, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_mib_interface_max(value))

    def delete_mib_interface_max(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_mib_interface_max_delete())

    # =======================================================================
    # Script extensions (tag node)
    # =======================================================================

    def delete_script_extensions(self) -> "SNMPBatchBuilder":
        """Remove `script-extensions`; deleting the last extension leaves the bare node."""
        return self.add_delete(self.m.get_script_extensions_delete())

    def set_script_extension(self, name: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_script_extension(name))

    def delete_script_extension(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_script_extension(name))

    def set_script_extension_script(self, name: str, script: str) -> "SNMPBatchBuilder":
        """`script` is a file name in /config/user-data (the lab `allowed:` list).

        The lab regex also takes a path, and the agent runs (and chmods) that
        file as root, so a path is refused here.
        """
        if not SCRIPT_FILE_NAME.fullmatch(script):
            raise ValueError("Script must be a file name in /config/user-data")
        return self.add_set(self.m.get_script_extension_script(name, script))

    def delete_script_extension_script(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_script_extension_script_delete(name))

    # =======================================================================
    # Trap-target (tag node) — SNMPv1/v2c
    # =======================================================================

    def set_trap_target(self, address: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_trap_target(address))

    def delete_trap_target(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_trap_target(address))

    def set_trap_target_community(self, address: str, community: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_trap_target_community(address, community))

    def delete_trap_target_community(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_trap_target_community_delete(address))

    def set_trap_target_port(self, address: str, port: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_trap_target_port(address, port))

    def delete_trap_target_port(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_trap_target_port_delete(address))

    # =======================================================================
    # SNMPv3
    # =======================================================================

    def delete_v3(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3())

    def set_v3_engineid(self, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_engineid(value))

    def delete_v3_engineid(self) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_engineid_delete())

    # ----------------------------------------------------------- v3 group (tag)
    def set_v3_group(self, name: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_group(name))

    def delete_v3_group(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_group(name))

    def set_v3_group_mode(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_group_mode(name, value))

    def delete_v3_group_mode(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_group_mode_delete(name))

    def set_v3_group_seclevel(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_group_seclevel(name, value))

    def delete_v3_group_seclevel(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_group_seclevel_delete(name))

    def set_v3_group_view(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_group_view(name, value))

    def delete_v3_group_view(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_group_view_delete(name))

    # ------------------------------------------------------------ v3 user (tag)
    def set_v3_user(self, name: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_user(name))

    def delete_v3_user(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_user(name))

    def set_v3_user_group(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_user_group(name, value))

    def delete_v3_user_group(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_user_group_delete(name))

    def set_v3_user_mode(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_user_mode(name, value))

    def delete_v3_user_mode(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_user_mode_delete(name))

    def set_v3_user_auth_type(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_user_auth_type(name, value))

    def delete_v3_user_auth_type(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_user_auth_type_delete(name))

    def set_v3_user_auth_plaintext_password(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_user_auth_plaintext_password(name, value))

    def delete_v3_user_auth_plaintext_password(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_user_auth_plaintext_password_delete(name))

    def set_v3_user_auth_encrypted_password(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_user_auth_encrypted_password(name, value))

    def delete_v3_user_auth_encrypted_password(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_user_auth_encrypted_password_delete(name))

    def set_v3_user_privacy_type(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_user_privacy_type(name, value))

    def delete_v3_user_privacy_type(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_user_privacy_type_delete(name))

    def set_v3_user_privacy_plaintext_password(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_user_privacy_plaintext_password(name, value))

    def delete_v3_user_privacy_plaintext_password(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_user_privacy_plaintext_password_delete(name))

    def set_v3_user_privacy_encrypted_password(self, name: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_user_privacy_encrypted_password(name, value))

    def delete_v3_user_privacy_encrypted_password(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_user_privacy_encrypted_password_delete(name))

    # ------------------------------------------------------------ v3 view (tag)
    def set_v3_view(self, name: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_view(name))

    def delete_v3_view(self, name: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_view(name))

    def set_v3_view_oid(self, view: str, oid: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_view_oid(view, oid))

    def delete_v3_view_oid(self, view: str, oid: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_view_oid(view, oid))

    def set_v3_view_oid_mask(self, view: str, oid: str, mask: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_view_oid_mask(view, oid, mask))

    def delete_v3_view_oid_mask(self, view: str, oid: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_view_oid_mask_delete(view, oid))

    def set_v3_view_oid_exclude(self, view: str, oid: str, exclude: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_view_oid_exclude(view, oid, exclude))

    def delete_v3_view_oid_exclude(self, view: str, oid: str, exclude: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_view_oid_exclude(view, oid, exclude))

    def delete_all_v3_view_oid_excludes(self, view: str, oid: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_view_oid_excludes_delete(view, oid))

    # ----------------------------------------------------- v3 trap-target (tag)
    def set_v3_trap_target(self, address: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target(address))

    def delete_v3_trap_target(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target(address))

    def set_v3_trap_target_port(self, address: str, port: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_port(address, port))

    def delete_v3_trap_target_port(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_port_delete(address))

    def set_v3_trap_target_protocol(self, address: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_protocol(address, value))

    def delete_v3_trap_target_protocol(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_protocol_delete(address))

    def set_v3_trap_target_type(self, address: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_type(address, value))

    def delete_v3_trap_target_type(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_type_delete(address))

    def set_v3_trap_target_user(self, address: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_user(address, value))

    def delete_v3_trap_target_user(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_user_delete(address))

    def set_v3_trap_target_auth_type(self, address: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_auth_type(address, value))

    def delete_v3_trap_target_auth_type(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_auth_type_delete(address))

    def set_v3_trap_target_auth_plaintext_password(self, address: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_auth_plaintext_password(address, value))

    def delete_v3_trap_target_auth_plaintext_password(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_auth_plaintext_password_delete(address))

    def set_v3_trap_target_auth_encrypted_password(self, address: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_auth_encrypted_password(address, value))

    def delete_v3_trap_target_auth_encrypted_password(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_auth_encrypted_password_delete(address))

    def set_v3_trap_target_privacy_type(self, address: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_privacy_type(address, value))

    def delete_v3_trap_target_privacy_type(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_privacy_type_delete(address))

    def set_v3_trap_target_privacy_plaintext_password(self, address: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_privacy_plaintext_password(address, value))

    def delete_v3_trap_target_privacy_plaintext_password(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_privacy_plaintext_password_delete(address))

    def set_v3_trap_target_privacy_encrypted_password(self, address: str, value: str) -> "SNMPBatchBuilder":
        return self.add_set(self.m.get_v3_trap_target_privacy_encrypted_password(address, value))

    def delete_v3_trap_target_privacy_encrypted_password(self, address: str) -> "SNMPBatchBuilder":
        return self.add_delete(self.m.get_v3_trap_target_privacy_encrypted_password_delete(address))
