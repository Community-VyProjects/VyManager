"""SNMP Service Command Mapper.

service snmp has the same leaves on VyOS 1.4 and 1.5. One class holds the
commands and the allowed values.

  service snmp
    contact <txt>
    description <txt>
    location <txt>
    protocol <udp|tcp>
    trap-source <ip>
    smux-peer <oid>                       # multi
    oid-enable <oid-name>                 # multi
    vrf <name>
    listen-address <ip>                   # tag
      port <1-65535>
    community <name>                      # tag
      authorization <ro|rw>
      client <ip>                         # multi
      network <ipnet>                     # multi
    mib
      interface <prefix>                  # multi
      interface-max <1-4294967295>
    script-extensions
      extension-name <name>               # tag
        script <path>
    trap-target <ip>                      # tag
      community <txt>
      port <1-65535>
    v3
      engineid <hex>
      group <name>                        # tag
        mode <ro|rw>
        seclevel <noauth|auth|priv>
        view <name>
      user <name>                         # tag
        auth { type, plaintext-password, encrypted-password }
        privacy { type, plaintext-password, encrypted-password }
        group <name>
        mode <ro|rw>
      view <name>                         # tag
        oid <oid>                         # tag
          exclude <oid>                   # multi
          mask <hex>
      trap-target <ip>                    # tag
        auth { type, plaintext-password, encrypted-password }
        privacy { type, plaintext-password, encrypted-password }
        port <1-65535>
        protocol <udp|tcp>
        type <inform|trap>
        user <name>
"""
import re
from typing import Any, Dict, List

from ..base import BaseFeatureMapper

BASE = ["service", "snmp"]

# `allowed:` lines, identical on both labs.
PROTOCOL_VALUES = ["udp", "tcp"]
OID_ENABLE_VALUES = [
    "ip-forward",
    "ip-route-table",
    "ip-net-to-media-table",
    "ip-net-to-physical-phys-address",
]
MIB_INTERFACE_VALUES = [
    "br", "bond", "dum", "eth", "gnv", "macsec", "peth", "sstpc",
    "tun", "veth", "vti", "vtun", "vxlan", "wg", "wlan", "wwan",
]
ACCESS_MODE_VALUES = ["ro", "rw"]
SECLEVEL_VALUES = ["noauth", "auth", "priv"]
AUTH_TYPE_VALUES = ["md5", "sha"]
PRIVACY_TYPE_VALUES = ["des", "aes"]
TRAP_TYPE_VALUES = ["inform", "trap"]

# Tag regexes from the lab node.def, the same on 1.4 and 1.5. The lab takes a
# comma in a v3 user or view name and any text as a v3 group name; a comma is
# refused in all three because the batch value splits on it.
COMMUNITY_NAME_MAX_LENGTH = 100
_COMMUNITY_NAME = re.compile(rf"[A-Za-z0-9\-_!@*#]{{1,{COMMUNITY_NAME_MAX_LENGTH}}}")
_EXTENSION_NAME = re.compile(r"[a-z0-9.\-_]+")
_V3_USER_OR_VIEW_NAME = re.compile(r"[^(),|\-]+")
_V3_GROUP_NAME = re.compile(r"[^,]+")

# Numeric bounds from the lab val_help, the same on 1.4 and 1.5.
RANGES: Dict[str, Dict[str, int]] = {
    "listen_port": {"min": 1, "max": 65535},
    "trap_port": {"min": 1, "max": 65535},
    "v3_trap_port": {"min": 1, "max": 65535},
    "mib_interface_max": {"min": 1, "max": 4294967295},
}


class SNMPMapper(BaseFeatureMapper):
    """Mapper for service snmp. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_snmp_config

        return parse_snmp_config(self, full_config)

    def vrf_keywords(self) -> List[str]:
        """What ``vrf`` takes beside a VRF name."""
        return ["default"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ========================================================================
    # Allowed values
    # ========================================================================

    def protocol_values(self) -> List[str]:
        """`protocol` and `v3 trap-target <a> protocol` values."""
        return list(PROTOCOL_VALUES)

    def oid_enable_values(self) -> List[str]:
        return list(OID_ENABLE_VALUES)

    def mib_interface_values(self) -> List[str]:
        return list(MIB_INTERFACE_VALUES)

    def access_mode_values(self) -> List[str]:
        """Community `authorization` and v3 group/user `mode` values."""
        return list(ACCESS_MODE_VALUES)

    def seclevel_values(self) -> List[str]:
        return list(SECLEVEL_VALUES)

    def auth_type_values(self) -> List[str]:
        return list(AUTH_TYPE_VALUES)

    def privacy_type_values(self) -> List[str]:
        return list(PRIVACY_TYPE_VALUES)

    def trap_type_values(self) -> List[str]:
        return list(TRAP_TYPE_VALUES)

    def community_name_max_length(self) -> int:
        return COMMUNITY_NAME_MAX_LENGTH

    # ========================================================================
    # Global service
    # ========================================================================

    def get_snmp(self) -> List[str]:
        """The service node itself; a bare `service snmp` commits."""
        return BASE[:]

    def get_contact(self, value: str) -> List[str]:
        return BASE + ["contact", value]

    def get_contact_delete(self) -> List[str]:
        return BASE + ["contact"]

    def get_description(self, value: str) -> List[str]:
        return BASE + ["description", value]

    def get_description_delete(self) -> List[str]:
        return BASE + ["description"]

    def get_location(self, value: str) -> List[str]:
        return BASE + ["location", value]

    def get_location_delete(self) -> List[str]:
        return BASE + ["location"]

    def get_protocol(self, value: str) -> List[str]:
        return BASE + ["protocol", value]

    def get_protocol_delete(self) -> List[str]:
        return BASE + ["protocol"]

    def get_trap_source(self, value: str) -> List[str]:
        return BASE + ["trap-source", value]

    def get_trap_source_delete(self) -> List[str]:
        return BASE + ["trap-source"]

    def get_vrf(self, value: str) -> List[str]:
        return BASE + ["vrf", value]

    def get_vrf_delete(self) -> List[str]:
        return BASE + ["vrf"]

    # smux-peer and oid-enable are multi: the value path deletes one value.
    def get_smux_peer(self, oid: str) -> List[str]:
        return BASE + ["smux-peer", oid]

    def get_smux_peers_delete(self) -> List[str]:
        return BASE + ["smux-peer"]

    def get_oid_enable(self, value: str) -> List[str]:
        return BASE + ["oid-enable", value]

    def get_oid_enable_all_delete(self) -> List[str]:
        return BASE + ["oid-enable"]

    # ========================================================================
    # Listen-address (tag node)
    # ========================================================================

    def get_listen_address(self, address: str) -> List[str]:
        return BASE + ["listen-address", address]

    def get_listen_address_port(self, address: str, port: str) -> List[str]:
        return BASE + ["listen-address", address, "port", port]

    def get_listen_address_port_delete(self, address: str) -> List[str]:
        return BASE + ["listen-address", address, "port"]

    # ========================================================================
    # Community (tag node)
    # ========================================================================

    def _community(self, name: str) -> List[str]:
        if not _COMMUNITY_NAME.fullmatch(name):
            raise ValueError(
                f"community name must be 1-{COMMUNITY_NAME_MAX_LENGTH} letters, digits or any of - _ ! @ * #"
            )
        return BASE + ["community", name]

    def get_community(self, name: str) -> List[str]:
        return self._community(name)

    def get_community_authorization(self, name: str, value: str) -> List[str]:
        return self._community(name) + ["authorization", value]

    def get_community_authorization_delete(self, name: str) -> List[str]:
        return self._community(name) + ["authorization"]

    def get_community_client(self, name: str, client: str) -> List[str]:
        return self._community(name) + ["client", client]

    def get_community_clients_delete(self, name: str) -> List[str]:
        return self._community(name) + ["client"]

    def get_community_network(self, name: str, network: str) -> List[str]:
        return self._community(name) + ["network", network]

    def get_community_networks_delete(self, name: str) -> List[str]:
        return self._community(name) + ["network"]

    # ========================================================================
    # MIB (plain node; deleting its last leaf leaves a bare `mib`)
    # ========================================================================

    def get_mib_delete(self) -> List[str]:
        return BASE + ["mib"]

    def get_mib_interface(self, prefix: str) -> List[str]:
        return BASE + ["mib", "interface", prefix]

    def get_mib_interfaces_delete(self) -> List[str]:
        return BASE + ["mib", "interface"]

    def get_mib_interface_max(self, value: str) -> List[str]:
        return BASE + ["mib", "interface-max", value]

    def get_mib_interface_max_delete(self) -> List[str]:
        return BASE + ["mib", "interface-max"]

    # ========================================================================
    # Script extensions (plain node holding a tag node)
    # ========================================================================

    def get_script_extensions_delete(self) -> List[str]:
        return BASE + ["script-extensions"]

    def _script_extension(self, name: str) -> List[str]:
        if not _EXTENSION_NAME.fullmatch(name):
            raise ValueError(
                "extension name may only contain lowercase letters, digits, dot, hyphen and underscore"
            )
        return BASE + ["script-extensions", "extension-name", name]

    def get_script_extension(self, name: str) -> List[str]:
        return self._script_extension(name)

    def get_script_extension_script(self, name: str, script: str) -> List[str]:
        return self._script_extension(name) + ["script", script]

    def get_script_extension_script_delete(self, name: str) -> List[str]:
        return self._script_extension(name) + ["script"]

    # ========================================================================
    # Trap-target (tag node) — SNMPv1/v2c
    # ========================================================================

    def get_trap_target(self, address: str) -> List[str]:
        return BASE + ["trap-target", address]

    def get_trap_target_community(self, address: str, community: str) -> List[str]:
        return BASE + ["trap-target", address, "community", community]

    def get_trap_target_community_delete(self, address: str) -> List[str]:
        return BASE + ["trap-target", address, "community"]

    def get_trap_target_port(self, address: str, port: str) -> List[str]:
        return BASE + ["trap-target", address, "port", port]

    def get_trap_target_port_delete(self, address: str) -> List[str]:
        return BASE + ["trap-target", address, "port"]

    # ========================================================================
    # SNMPv3
    # ========================================================================

    def get_v3(self) -> List[str]:
        """The v3 node; a bare `service snmp v3` commits."""
        return BASE + ["v3"]

    def get_v3_engineid(self, value: str) -> List[str]:
        return BASE + ["v3", "engineid", value]

    def get_v3_engineid_delete(self) -> List[str]:
        return BASE + ["v3", "engineid"]

    # ----------------------------------------------------------- v3 group (tag)
    def _v3_group(self, name: str) -> List[str]:
        if not _V3_GROUP_NAME.fullmatch(name):
            raise ValueError("v3 group name must not be empty or contain a comma")
        return BASE + ["v3", "group", name]

    def get_v3_group(self, name: str) -> List[str]:
        return self._v3_group(name)

    def get_v3_group_mode(self, name: str, value: str) -> List[str]:
        return self._v3_group(name) + ["mode", value]

    def get_v3_group_mode_delete(self, name: str) -> List[str]:
        return self._v3_group(name) + ["mode"]

    def get_v3_group_seclevel(self, name: str, value: str) -> List[str]:
        return self._v3_group(name) + ["seclevel", value]

    def get_v3_group_seclevel_delete(self, name: str) -> List[str]:
        return self._v3_group(name) + ["seclevel"]

    def get_v3_group_view(self, name: str, value: str) -> List[str]:
        return self._v3_group(name) + ["view", value]

    def get_v3_group_view_delete(self, name: str) -> List[str]:
        return self._v3_group(name) + ["view"]

    # ------------------------------------------------------------ v3 user (tag)
    def _v3_user(self, name: str) -> List[str]:
        if not _V3_USER_OR_VIEW_NAME.fullmatch(name):
            raise ValueError("v3 user name must not be empty or contain a parenthesis, comma, hyphen or |")
        return BASE + ["v3", "user", name]

    def get_v3_user(self, name: str) -> List[str]:
        return self._v3_user(name)

    def get_v3_user_group(self, name: str, value: str) -> List[str]:
        return self._v3_user(name) + ["group", value]

    def get_v3_user_group_delete(self, name: str) -> List[str]:
        return self._v3_user(name) + ["group"]

    def get_v3_user_mode(self, name: str, value: str) -> List[str]:
        return self._v3_user(name) + ["mode", value]

    def get_v3_user_mode_delete(self, name: str) -> List[str]:
        return self._v3_user(name) + ["mode"]

    def get_v3_user_auth_type(self, name: str, value: str) -> List[str]:
        return self._v3_user(name) + ["auth", "type", value]

    def get_v3_user_auth_type_delete(self, name: str) -> List[str]:
        return self._v3_user(name) + ["auth", "type"]

    def get_v3_user_auth_plaintext_password(self, name: str, value: str) -> List[str]:
        return self._v3_user(name) + ["auth", "plaintext-password", value]

    def get_v3_user_auth_plaintext_password_delete(self, name: str) -> List[str]:
        return self._v3_user(name) + ["auth", "plaintext-password"]

    def get_v3_user_auth_encrypted_password(self, name: str, value: str) -> List[str]:
        return self._v3_user(name) + ["auth", "encrypted-password", value]

    def get_v3_user_auth_encrypted_password_delete(self, name: str) -> List[str]:
        return self._v3_user(name) + ["auth", "encrypted-password"]

    def get_v3_user_privacy_type(self, name: str, value: str) -> List[str]:
        return self._v3_user(name) + ["privacy", "type", value]

    def get_v3_user_privacy_type_delete(self, name: str) -> List[str]:
        return self._v3_user(name) + ["privacy", "type"]

    def get_v3_user_privacy_plaintext_password(self, name: str, value: str) -> List[str]:
        return self._v3_user(name) + ["privacy", "plaintext-password", value]

    def get_v3_user_privacy_plaintext_password_delete(self, name: str) -> List[str]:
        return self._v3_user(name) + ["privacy", "plaintext-password"]

    def get_v3_user_privacy_encrypted_password(self, name: str, value: str) -> List[str]:
        return self._v3_user(name) + ["privacy", "encrypted-password", value]

    def get_v3_user_privacy_encrypted_password_delete(self, name: str) -> List[str]:
        return self._v3_user(name) + ["privacy", "encrypted-password"]

    # ------------------------------------------------------------ v3 view (tag)
    def _v3_view(self, name: str) -> List[str]:
        if not _V3_USER_OR_VIEW_NAME.fullmatch(name):
            raise ValueError("v3 view name must not be empty or contain a parenthesis, comma, hyphen or |")
        return BASE + ["v3", "view", name]

    def get_v3_view(self, name: str) -> List[str]:
        return self._v3_view(name)

    def get_v3_view_oid(self, view: str, oid: str) -> List[str]:
        return self._v3_view(view) + ["oid", oid]

    def get_v3_view_oid_mask(self, view: str, oid: str, mask: str) -> List[str]:
        return self._v3_view(view) + ["oid", oid, "mask", mask]

    def get_v3_view_oid_mask_delete(self, view: str, oid: str) -> List[str]:
        return self._v3_view(view) + ["oid", oid, "mask"]

    def get_v3_view_oid_exclude(self, view: str, oid: str, exclude: str) -> List[str]:
        return self._v3_view(view) + ["oid", oid, "exclude", exclude]

    def get_v3_view_oid_excludes_delete(self, view: str, oid: str) -> List[str]:
        return self._v3_view(view) + ["oid", oid, "exclude"]

    # ----------------------------------------------------- v3 trap-target (tag)
    def get_v3_trap_target(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address]

    def get_v3_trap_target_port(self, address: str, port: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "port", port]

    def get_v3_trap_target_port_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "port"]

    def get_v3_trap_target_protocol(self, address: str, value: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "protocol", value]

    def get_v3_trap_target_protocol_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "protocol"]

    def get_v3_trap_target_type(self, address: str, value: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "type", value]

    def get_v3_trap_target_type_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "type"]

    def get_v3_trap_target_user(self, address: str, value: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "user", value]

    def get_v3_trap_target_user_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "user"]

    def get_v3_trap_target_auth_type(self, address: str, value: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "auth", "type", value]

    def get_v3_trap_target_auth_type_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "auth", "type"]

    def get_v3_trap_target_auth_plaintext_password(self, address: str, value: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "auth", "plaintext-password", value]

    def get_v3_trap_target_auth_plaintext_password_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "auth", "plaintext-password"]

    def get_v3_trap_target_auth_encrypted_password(self, address: str, value: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "auth", "encrypted-password", value]

    def get_v3_trap_target_auth_encrypted_password_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "auth", "encrypted-password"]

    def get_v3_trap_target_privacy_type(self, address: str, value: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "privacy", "type", value]

    def get_v3_trap_target_privacy_type_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "privacy", "type"]

    def get_v3_trap_target_privacy_plaintext_password(self, address: str, value: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "privacy", "plaintext-password", value]

    def get_v3_trap_target_privacy_plaintext_password_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "privacy", "plaintext-password"]

    def get_v3_trap_target_privacy_encrypted_password(self, address: str, value: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "privacy", "encrypted-password", value]

    def get_v3_trap_target_privacy_encrypted_password_delete(self, address: str) -> List[str]:
        return BASE + ["v3", "trap-target", address, "privacy", "encrypted-password"]
