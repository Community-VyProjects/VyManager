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
                "address_ipv6_network": feature(
                    m.address_allows_ipv6_network(), "An IPv6 network address (host bits zero) as an interface address"
                ),
            },
            "values": {
                "source_validation": m.source_validation_values(),
                "accept_dad": m.accept_dad_values(),
                "adjust_mss_keywords": m.adjust_mss_keywords(),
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
        """``ip adjust-mss``: ``clamp-mss-to-pmtu`` or 536-65534."""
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

    def set_interface_vrf(self, interface: str, vrf: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_vrf(interface, vrf))

    def delete_interface_vrf(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_vrf_delete(interface))

    def set_interface_redirect(self, interface: str, target: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_redirect(interface, target))

    def delete_interface_redirect(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_redirect_delete(interface))

    # ========================================================================
    # Mirror
    # ========================================================================

    def delete_interface_mirror(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_mirror_delete(interface))

    def set_interface_mirror_ingress(self, interface: str, target: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_mirror_ingress(interface, target))

    def delete_interface_mirror_ingress(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_mirror_ingress_delete(interface))

    def set_interface_mirror_egress(self, interface: str, target: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_mirror_egress(interface, target))

    def delete_interface_mirror_egress(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_mirror_egress_delete(interface))

    # ========================================================================
    # IPv4 options
    # ========================================================================

    def set_interface_ip_arp_cache_timeout(self, interface: str, seconds: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_arp_cache_timeout(interface, seconds))

    def delete_interface_ip_arp_cache_timeout(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_arp_cache_timeout_delete(interface))

    def set_interface_ip_disable_arp_filter(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_disable_arp_filter(interface))

    def delete_interface_ip_disable_arp_filter(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_disable_arp_filter(interface))

    def set_interface_ip_disable_forwarding(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_disable_forwarding(interface))

    def delete_interface_ip_disable_forwarding(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_disable_forwarding(interface))

    def set_interface_ip_enable_arp_accept(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_enable_arp_accept(interface))

    def delete_interface_ip_enable_arp_accept(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_enable_arp_accept(interface))

    def set_interface_ip_enable_arp_announce(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_enable_arp_announce(interface))

    def delete_interface_ip_enable_arp_announce(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_enable_arp_announce(interface))

    def set_interface_ip_enable_arp_ignore(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_enable_arp_ignore(interface))

    def delete_interface_ip_enable_arp_ignore(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_enable_arp_ignore(interface))

    def set_interface_ip_enable_directed_broadcast(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_enable_directed_broadcast(interface))

    def delete_interface_ip_enable_directed_broadcast(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_enable_directed_broadcast(interface))

    def set_interface_ip_enable_proxy_arp(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_enable_proxy_arp(interface))

    def delete_interface_ip_enable_proxy_arp(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_enable_proxy_arp(interface))

    def set_interface_ip_proxy_arp_pvlan(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_proxy_arp_pvlan(interface))

    def delete_interface_ip_proxy_arp_pvlan(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_proxy_arp_pvlan(interface))

    def set_interface_ip_source_validation(self, interface: str, mode: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ip_source_validation(interface, mode))

    def delete_interface_ip_source_validation(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ip_source_validation_delete(interface))

    # ========================================================================
    # IPv6 options
    # ========================================================================

    def set_interface_ipv6_accept_dad(self, interface: str, value: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ipv6_accept_dad(interface, value))

    def delete_interface_ipv6_accept_dad(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ipv6_accept_dad_delete(interface))

    def set_interface_ipv6_address_autoconf(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ipv6_address_autoconf(interface))

    def delete_interface_ipv6_address_autoconf(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ipv6_address_autoconf(interface))

    def set_interface_ipv6_address_eui64(self, interface: str, prefix: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ipv6_address_eui64(interface, prefix))

    def delete_interface_ipv6_address_eui64(self, interface: str, prefix: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ipv6_address_eui64(interface, prefix))

    def set_interface_ipv6_address_no_default_link_local(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ipv6_address_no_default_link_local(interface))

    def delete_interface_ipv6_address_no_default_link_local(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ipv6_address_no_default_link_local(interface))

    def set_interface_ipv6_adjust_mss(self, interface: str, value: str) -> "WireGuardBatchBuilder":
        """``ipv6 adjust-mss``: ``clamp-mss-to-pmtu`` or 536-65534."""
        return self.add_set(self.m.get_interface_ipv6_adjust_mss(interface, value))

    def delete_interface_ipv6_adjust_mss(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ipv6_adjust_mss_delete(interface))

    def set_interface_ipv6_base_reachable_time(self, interface: str, seconds: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ipv6_base_reachable_time(interface, seconds))

    def delete_interface_ipv6_base_reachable_time(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ipv6_base_reachable_time_delete(interface))

    def set_interface_ipv6_disable_forwarding(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ipv6_disable_forwarding(interface))

    def delete_interface_ipv6_disable_forwarding(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ipv6_disable_forwarding(interface))

    def set_interface_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ipv6_dup_addr_detect_transmits(interface, count))

    def delete_interface_ipv6_dup_addr_detect_transmits(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ipv6_dup_addr_detect_transmits_delete(interface))

    def set_interface_ipv6_source_validation(self, interface: str, mode: str) -> "WireGuardBatchBuilder":
        return self.add_set(self.m.get_interface_ipv6_source_validation(interface, mode))

    def delete_interface_ipv6_source_validation(self, interface: str) -> "WireGuardBatchBuilder":
        return self.add_delete(self.m.get_interface_ipv6_source_validation_delete(interface))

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
