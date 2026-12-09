"""WireGuard Batch Builder.

Generates VyOS set/delete operations for ``interfaces wireguard``.

Every op takes the interface first; peer ops take the peer second and at
most one value after it. The 1.5-only leaves (``max-dns-retry`` and peer
``host-name``) go through ``_versioned_path``: the mapper allowlist decides,
and a node this device lacks raises ``ValueError``.

``private-key``, peer ``public-key`` and peer ``allowed-ips`` are required by
verify on both labs, so ``delete_interface_private_key``,
``delete_peer_public_key`` and ``delete_all_peer_allowed_ips`` commit only
together with the parent delete; the screen replaces those leaves with a set.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.wireguard.wireguard import (
    MAX_DNS_RETRY_NODE,
    PEER_HOST_NAME_NODE,
    WireGuardMapper,
)


class WireGuardBatchBuilder(BatchBuilder):
    """Batch builder for WireGuard interfaces and peers."""

    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(WireGuardMapper, CommandMapperRegistry.get_mapper("wireguard", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """Flags, value lists, ranges and limits, read from the mapper."""
        m = self.m
        nodes = m.versioned_nodes()

        def feature(supported: bool, description: str) -> Dict[str, Any]:
            return {"supported": supported, "description": description}

        return {
            "version": self.version,
            "features": {
                "peer_host_name": feature(PEER_HOST_NAME_NODE in nodes, "Peer endpoint hostname"),
                "max_dns_retry": feature(MAX_DNS_RETRY_NODE in nodes, "DNS retries when a peer host name fails to resolve"),
                "peer_required_on_create": feature(m.requires_peer(), "The interface needs at least one peer"),
            },
            "values": {
                "adjust_mss": m.adjust_mss_values(),
            },
            "ranges": m.ranges(),
            "limits": m.limits(),
        }

    # ========================================================================
    # Interface
    # ========================================================================

    def create_interface(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_path(interface))

    def delete_interface(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_path(interface))

    def set_interface_address(self, interface: str, address: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_address(interface, address))

    def delete_interface_address(self, interface: str, address: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_address(interface, address))

    def set_interface_description(self, interface: str, description: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_description(interface, description))

    def delete_interface_description(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_description_delete(interface))

    def set_interface_port(self, interface: str, port: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_port(interface, port))

    def delete_interface_port(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_port_delete(interface))

    def set_interface_private_key(self, interface: str, private_key: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_private_key(interface, private_key))

    def delete_interface_private_key(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_private_key_delete(interface))

    def set_interface_mtu(self, interface: str, mtu: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_mtu(interface, mtu))

    def delete_interface_mtu(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_mtu_delete(interface))

    def set_interface_fwmark(self, interface: str, fwmark: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_fwmark(interface, fwmark))

    def delete_interface_fwmark(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_fwmark_delete(interface))

    def set_interface_mss_clamping(self, interface: str, value: str) -> "WireGuardBatchBuilder":
        """``ip adjust-mss``: ``clamp-mss-to-pmtu`` or 536-65535."""
        return self.add_set(self.m.get_interface_adjust_mss(interface, value))

    def delete_interface_mss_clamping(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_adjust_mss_delete(interface))

    def set_interface_max_dns_retry(self, interface: str, retries: str) -> "WireGuardBatchBuilder":
        return self.add_set(
            self._versioned_path(MAX_DNS_RETRY_NODE, "get_interface_max_dns_retry", interface, retries)
        )

    def delete_interface_max_dns_retry(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(
            self._versioned_path(MAX_DNS_RETRY_NODE, "get_interface_max_dns_retry_delete", interface)
        )

    def set_interface_per_client_thread(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_per_client_thread(interface))

    def delete_interface_per_client_thread(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_per_client_thread(interface))

    def set_interface_disable(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_disable(interface))

    def delete_interface_disable(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_disable(interface))

    # ========================================================================
    # Peer
    # ========================================================================

    def create_peer(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_peer_path(interface, peer))

    def delete_peer(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_path(interface, peer))

    def set_peer_public_key(self, interface: str, peer: str, public_key: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_peer_public_key(interface, peer, public_key))

    def delete_peer_public_key(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_public_key_delete(interface, peer))

    def set_peer_preshared_key(self, interface: str, peer: str, psk: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_peer_preshared_key(interface, peer, psk))

    def delete_peer_preshared_key(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_preshared_key_delete(interface, peer))

    def set_peer_allowed_ips(self, interface: str, peer: str, allowed_ip: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_peer_allowed_ip(interface, peer, allowed_ip))

    def delete_peer_allowed_ips(self, interface: str, peer: str, allowed_ip: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_allowed_ip(interface, peer, allowed_ip))

    def delete_all_peer_allowed_ips(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_allowed_ips_delete(interface, peer))

    def set_peer_address(self, interface: str, peer: str, address: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_peer_address(interface, peer, address))

    def delete_peer_address(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_address_delete(interface, peer))

    def set_peer_port(self, interface: str, peer: str, port: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_peer_port(interface, peer, port))

    def delete_peer_port(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_port_delete(interface, peer))

    def set_peer_persistent_keepalive(self, interface: str, peer: str, interval: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_peer_persistent_keepalive(interface, peer, interval))

    def delete_peer_persistent_keepalive(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_persistent_keepalive_delete(interface, peer))

    def set_peer_description(self, interface: str, peer: str, description: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_peer_description(interface, peer, description))

    def delete_peer_description(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_description_delete(interface, peer))

    def set_peer_disable(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_peer_disable(interface, peer))

    def delete_peer_disable(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_peer_disable(interface, peer))

    def set_peer_host_name(self, interface: str, peer: str, hostname: str) -> "WireGuardBatchBuilder":
        return self.add_set(
            self._versioned_path(PEER_HOST_NAME_NODE, "get_peer_host_name", interface, peer, hostname)
        )

    def delete_peer_host_name(self, interface: str, peer: str) -> "WireGuardBatchBuilder":
        return self.add_delete(
            self._versioned_path(PEER_HOST_NAME_NODE, "get_peer_host_name_delete", interface, peer)
        )
