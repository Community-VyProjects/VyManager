"""NHRP Batch Builder.

Generates VyOS set/delete operations for ``protocols nhrp``.

The pass phrase, hold time and static map exist on both labs under different
names; the mapper subclass names them. The version-only nodes (1.4 map
``cisco``/``register``, ``dynamic-map``, ``non-caching``,
``shortcut-destination``, ``shortcut-target``; 1.5 ``nhs``, ``mtu``,
``network-id``, ``registration-no-unique``) go through ``_versioned_path``: the
mapper allowlist decides, and a node this device lacks raises ``ValueError``.

Multi-argument batch operations take their values comma-separated
("tun0,10.0.0.1"); the router splits them onto the method's parameters.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.nhrp import NhrpMapper
from vyos_mappers.nhrp.nhrp import (
    DYNAMIC_MAP_NODE,
    MAP_CISCO_NODE,
    MAP_REGISTER_NODE,
    MTU_NODE,
    NETWORK_ID_NODE,
    NHS_NODE,
    NON_CACHING_NODE,
    REGISTRATION_NO_UNIQUE_NODE,
    SHORTCUT_DESTINATION_NODE,
    SHORTCUT_TARGET_NODE,
)


class NhrpBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(NhrpMapper, CommandMapperRegistry.get_mapper("nhrp", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        """Feature flags, value lists and ranges, read from the mapper."""
        m = self.m
        nodes = m.versioned_nodes()

        def feature(supported: bool, description: str) -> Dict[str, Any]:
            return {"supported": supported, "description": description}

        return {
            "version": self.version,
            "features": {
                "nhrp": feature(True, "Next Hop Resolution Protocol (NHRP)"),
                "authentication": feature(True, "NHRP authentication passphrase"),
                "holding_time": feature(True, "NHRP holding time in seconds"),
                "map": feature(True, "Static NHRP tunnel-to-NBMA mappings"),
                "map_cisco": feature(
                    MAP_CISCO_NODE in nodes, "Cisco IOS peer flag on static map (VyOS 1.4 only)"
                ),
                "map_register": feature(
                    MAP_REGISTER_NODE in nodes, "Send registration request on startup (VyOS 1.4 only)"
                ),
                "dynamic_map": feature(
                    DYNAMIC_MAP_NODE in nodes, "Dynamic map with NBMA domain name (VyOS 1.4 only)"
                ),
                "nhs": feature(NHS_NODE in nodes, "Next Hop Server configuration (VyOS 1.5+)"),
                "mtu": feature(MTU_NODE in nodes, "Maximum Transmission Unit (VyOS 1.5+)"),
                "network_id": feature(NETWORK_ID_NODE in nodes, "NHRP network identifier (VyOS 1.5+)"),
                "registration_no_unique": feature(
                    REGISTRATION_NO_UNIQUE_NODE in nodes, "Don't set unique flag (VyOS 1.5+)"
                ),
                "multicast": feature(True, "Multicast NBMA mapping"),
                "redirect": feature(True, "Cisco style NHRP Traffic Indication packets"),
                "shortcut": feature(True, "Shortcut route creation via NHRP"),
                "non_caching": feature(
                    NON_CACHING_NODE in nodes, "Reduce memory on large NBMA subnets (VyOS 1.4 only)"
                ),
                "shortcut_destination": feature(
                    SHORTCUT_DESTINATION_NODE in nodes,
                    "Reply with authoritative answers on resolution requests (VyOS 1.4 only)",
                ),
                "shortcut_target": feature(
                    SHORTCUT_TARGET_NODE in nodes, "Off-NBMA network prefix gateway (VyOS 1.4 only)"
                ),
            },
            "values": {
                "multicast": m.multicast_values(),
                "map_nbma": m.map_nbma_values(),
                "nhs_tunnel_ip": m.nhs_tunnel_ip_values(),
            },
            "multicast_multi": m.multicast_multi(),
            "multicast_address": m.multicast_address(),
            "map_nbma_required": m.map_nbma_required(),
            "map_prefix_length": m.map_prefix_length(),
            "typed_addresses": m.typed_addresses(),
            "ranges": m.ranges(),
        }

    # -----------------------------------------------------------------------
    # NHRP and tunnel
    # -----------------------------------------------------------------------

    def delete_nhrp(self) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_nhrp_path())

    def set_tunnel(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_set(self.m.get_tunnel_path(tunnel))

    def delete_tunnel(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_tunnel_path(tunnel))

    # -----------------------------------------------------------------------
    # Pass phrase
    # -----------------------------------------------------------------------

    def set_authentication(self, tunnel: str, value: str) -> "NhrpBatchBuilder":
        return self.add_set(self.m.get_authentication_path(tunnel, value))

    def delete_authentication(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_authentication_base_path(tunnel))

    # -----------------------------------------------------------------------
    # Hold time
    # -----------------------------------------------------------------------

    def set_holding_time(self, tunnel: str, value: str) -> "NhrpBatchBuilder":
        return self.add_set(self.m.get_holding_time_path(tunnel, value))

    def delete_holding_time(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_holding_time_base_path(tunnel))

    # -----------------------------------------------------------------------
    # Static map
    # -----------------------------------------------------------------------

    def set_map(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        return self.add_set(self.m.get_map_path(tunnel, tunnel_ip))

    def delete_map(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_map_delete_path(tunnel, tunnel_ip))

    def delete_all_maps(self, tunnel: str) -> "NhrpBatchBuilder":
        """Every map of the tunnel, with the ``map`` node."""
        return self.add_delete(self.m.get_map_root_path(tunnel))

    def set_map_nbma(self, tunnel: str, tunnel_ip: str, nbma: str) -> "NhrpBatchBuilder":
        return self.add_set(self.m.get_map_nbma_path(tunnel, tunnel_ip, nbma))

    def delete_map_nbma(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_map_nbma_base_path(tunnel, tunnel_ip))

    # -----------------------------------------------------------------------
    # Map flags (1.4 only)
    # -----------------------------------------------------------------------

    def set_map_cisco(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        return self.add_set(self._versioned_path(MAP_CISCO_NODE, "get_map_cisco_path", tunnel, tunnel_ip))

    def delete_map_cisco(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        return self.add_delete(self._versioned_path(MAP_CISCO_NODE, "get_map_cisco_path", tunnel, tunnel_ip))

    def set_map_register(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        return self.add_set(self._versioned_path(MAP_REGISTER_NODE, "get_map_register_path", tunnel, tunnel_ip))

    def delete_map_register(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        return self.add_delete(
            self._versioned_path(MAP_REGISTER_NODE, "get_map_register_path", tunnel, tunnel_ip)
        )

    # -----------------------------------------------------------------------
    # Dynamic map (1.4 only)
    # -----------------------------------------------------------------------

    def set_dynamic_map(self, tunnel: str, network: str) -> "NhrpBatchBuilder":
        return self.add_set(self._versioned_path(DYNAMIC_MAP_NODE, "get_dynamic_map_path", tunnel, network))

    def delete_dynamic_map(self, tunnel: str, network: str) -> "NhrpBatchBuilder":
        return self.add_delete(self._versioned_path(DYNAMIC_MAP_NODE, "get_dynamic_map_path", tunnel, network))

    def set_dynamic_map_nbma_domain(self, tunnel: str, network: str, fqdn: str) -> "NhrpBatchBuilder":
        return self.add_set(
            self._versioned_path(DYNAMIC_MAP_NODE, "get_dynamic_map_nbma_domain_path", tunnel, network, fqdn)
        )

    def delete_dynamic_map_nbma_domain(self, tunnel: str, network: str) -> "NhrpBatchBuilder":
        return self.add_delete(
            self._versioned_path(DYNAMIC_MAP_NODE, "get_dynamic_map_nbma_domain_base_path", tunnel, network)
        )

    # -----------------------------------------------------------------------
    # NHS (1.5 only)
    # -----------------------------------------------------------------------

    def set_nhs(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        return self.add_set(self._versioned_path(NHS_NODE, "get_nhs_path", tunnel, tunnel_ip))

    def delete_nhs(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        return self.add_delete(self._versioned_path(NHS_NODE, "get_nhs_delete_path", tunnel, tunnel_ip))

    def set_nhs_nbma(self, tunnel: str, tunnel_ip: str, nbma: str) -> "NhrpBatchBuilder":
        return self.add_set(self._versioned_path(NHS_NODE, "get_nhs_nbma_path", tunnel, tunnel_ip, nbma))

    def delete_nhs_nbma(self, tunnel: str, tunnel_ip: str, nbma: str) -> "NhrpBatchBuilder":
        return self.add_delete(
            self._versioned_path(NHS_NODE, "get_nhs_nbma_delete_path", tunnel, tunnel_ip, nbma)
        )

    def delete_nhs_all_nbma(self, tunnel: str, tunnel_ip: str) -> "NhrpBatchBuilder":
        """Every NBMA address of one NHS entry."""
        return self.add_delete(self._versioned_path(NHS_NODE, "get_nhs_nbma_base_path", tunnel, tunnel_ip))

    def delete_all_nhs(self, tunnel: str) -> "NhrpBatchBuilder":
        """Every NHS entry of the tunnel."""
        return self.add_delete(self._versioned_path(NHS_NODE, "get_nhs_base_path", tunnel))

    # -----------------------------------------------------------------------
    # MTU (1.5 only)
    # -----------------------------------------------------------------------

    def set_mtu(self, tunnel: str, value: str) -> "NhrpBatchBuilder":
        return self.add_set(self._versioned_path(MTU_NODE, "get_mtu_path", tunnel, value))

    def delete_mtu(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(self._versioned_path(MTU_NODE, "get_mtu_base_path", tunnel))

    # -----------------------------------------------------------------------
    # Network ID (1.5 only)
    # -----------------------------------------------------------------------

    def set_network_id(self, tunnel: str, value: str) -> "NhrpBatchBuilder":
        return self.add_set(self._versioned_path(NETWORK_ID_NODE, "get_network_id_path", tunnel, value))

    def delete_network_id(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(self._versioned_path(NETWORK_ID_NODE, "get_network_id_base_path", tunnel))

    # -----------------------------------------------------------------------
    # Registration no-unique (1.5 only)
    # -----------------------------------------------------------------------

    def set_registration_no_unique(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_set(
            self._versioned_path(REGISTRATION_NO_UNIQUE_NODE, "get_registration_no_unique_path", tunnel)
        )

    def delete_registration_no_unique(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(
            self._versioned_path(REGISTRATION_NO_UNIQUE_NODE, "get_registration_no_unique_path", tunnel)
        )

    # -----------------------------------------------------------------------
    # Multicast (one value on 1.4, several on 1.5)
    # -----------------------------------------------------------------------

    def set_multicast(self, tunnel: str, value: str) -> "NhrpBatchBuilder":
        return self.add_set(self.m.get_multicast_path(tunnel, value))

    def delete_multicast(self, tunnel: str, value: str) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_multicast_delete_path(tunnel, value))

    def delete_all_multicast(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_multicast_base_path(tunnel))

    # -----------------------------------------------------------------------
    # Flags (both versions)
    # -----------------------------------------------------------------------

    def set_redirect(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_set(self.m.get_redirect_path(tunnel))

    def delete_redirect(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_redirect_path(tunnel))

    def set_shortcut(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_set(self.m.get_shortcut_path(tunnel))

    def delete_shortcut(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(self.m.get_shortcut_path(tunnel))

    # -----------------------------------------------------------------------
    # Non-caching (1.4 only)
    # -----------------------------------------------------------------------

    def set_non_caching(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_set(self._versioned_path(NON_CACHING_NODE, "get_non_caching_path", tunnel))

    def delete_non_caching(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(self._versioned_path(NON_CACHING_NODE, "get_non_caching_path", tunnel))

    # -----------------------------------------------------------------------
    # Shortcut destination (1.4 only)
    # -----------------------------------------------------------------------

    def set_shortcut_destination(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_set(
            self._versioned_path(SHORTCUT_DESTINATION_NODE, "get_shortcut_destination_path", tunnel)
        )

    def delete_shortcut_destination(self, tunnel: str) -> "NhrpBatchBuilder":
        return self.add_delete(
            self._versioned_path(SHORTCUT_DESTINATION_NODE, "get_shortcut_destination_path", tunnel)
        )

    # -----------------------------------------------------------------------
    # Shortcut target (1.4 only)
    # -----------------------------------------------------------------------

    def set_shortcut_target(self, tunnel: str, target: str) -> "NhrpBatchBuilder":
        return self.add_set(self._versioned_path(SHORTCUT_TARGET_NODE, "get_shortcut_target_path", tunnel, target))

    def delete_shortcut_target(self, tunnel: str, target: str) -> "NhrpBatchBuilder":
        return self.add_delete(
            self._versioned_path(SHORTCUT_TARGET_NODE, "get_shortcut_target_path", tunnel, target)
        )

    def set_shortcut_target_holding_time(self, tunnel: str, target: str, value: str) -> "NhrpBatchBuilder":
        return self.add_set(
            self._versioned_path(
                SHORTCUT_TARGET_NODE, "get_shortcut_target_holding_time_path", tunnel, target, value
            )
        )

    def delete_shortcut_target_holding_time(self, tunnel: str, target: str) -> "NhrpBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                SHORTCUT_TARGET_NODE, "get_shortcut_target_holding_time_base_path", tunnel, target
            )
        )
