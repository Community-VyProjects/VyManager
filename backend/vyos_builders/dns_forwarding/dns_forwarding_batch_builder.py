"""DNS Forwarding Service Batch Builder.

Generates VyOS set/delete operations for ``service dns forwarding``.

Key sections:
  - Global settings: listen-address, allow-from, port, cache-size, dnssec, etc.
  - Name servers: upstream DNS servers with optional per-server port
  - Domain forwarders: per-domain upstream resolvers
  - Authoritative domains: local zones with A/AAAA/CNAME/MX/NAPTR/NS/PTR/SPF/SRV/TXT records
  - Options/ECS: EDNS Client Subnet settings
  - 1.5 only: zone-cache, minimum-ttl-override, nothing-below-nxdomain,
    recursion-exclude-address, ttl-percent

The 1.5-only nodes go through ``_versioned_path``: the mapper allowlist
decides, and a node this device lacks raises ``ValueError``.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dns_forwarding.dns_forwarding import (
    MINIMUM_TTL_OVERRIDE_NODE,
    NOTHING_BELOW_NXDOMAIN_NODE,
    RECURSION_EXCLUDE_ADDRESS_NODE,
    TTL_PERCENT_NODE,
    ZONE_CACHE_NODE,
    DNSForwardingMapper,
)


class DNSForwardingBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(DNSForwardingMapper, CommandMapperRegistry.get_mapper("dns_forwarding", version))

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
                "listen_address": feature(True, "Local IP addresses to listen on (multi-value)"),
                "allow_from": feature(True, "Networks allowed to query this server (multi-value)"),
                "name_server": feature(True, "Upstream DNS servers to forward queries to (tagged, optional port)"),
                "port": feature(True, "Listening port"),
                "cache_size": feature(True, "DNS cache size"),
                "dnssec": feature(True, "DNSSEC validation mode"),
                "system": feature(True, "Use system name servers"),
                "negative_ttl": feature(True, "Maximum time negative entries are cached in seconds"),
                "timeout": feature(True, "Timeout waiting for remote authoritative server in milliseconds"),
                "dhcp": feature(True, "Interfaces whose DHCP client nameservers to forward to (multi-value)"),
                "ignore_hosts_file": feature(True, "Do not use local /etc/hosts file"),
                "no_serve_rfc1918": feature(True, "Authoritatively not aware of RFC1918 addresses"),
                "source_address": feature(True, "Source IP address for outbound queries (multi-value)"),
                "serve_stale_extension": feature(True, "Times to extend expired TTL by 30s when serving stale"),
                "dns64_prefix": feature(True, "DNS64 prefix for IPv6-only to IPv4-only communication (/96 only)"),
                "exclude_throttle_address": feature(True, "IP addresses/subnets excluded from throttling (multi-value)"),
                "domain": feature(True, "Per-domain DNS forwarders"),
                "authoritative_domain": feature(True, "Local authoritative DNS zones"),
                "auth_naptr": feature(True, "NAPTR records on authoritative domains"),
                "auth_spf": feature(True, "SPF records on authoritative domains"),
                "auth_srv": feature(True, "SRV records on authoritative domains"),
                "options_ecs": feature(True, "EDNS Client Subnet options"),
                "zone_cache": feature(ZONE_CACHE_NODE in nodes, "Cached remote zones loaded via URL or AXFR"),
                "minimum_ttl_override": feature(
                    MINIMUM_TTL_OVERRIDE_NODE in nodes, "Minimum cached record TTL in seconds"
                ),
                "nothing_below_nxdomain": feature(
                    NOTHING_BELOW_NXDOMAIN_NODE in nodes, "RFC 8020 NXDOMAIN processing"
                ),
                "recursion_exclude_address": feature(
                    RECURSION_EXCLUDE_ADDRESS_NODE in nodes,
                    "Addresses/prefixes excluded from recursive queries (multi-value, ! for an exception)",
                ),
                "ttl_percent": feature(
                    TTL_PERCENT_NODE in nodes, "Percentage of original TTL remaining before refresh"
                ),
            },
            "values": {
                "dnssec": m.dnssec_values(),
                "nothing_below_nxdomain": m.nothing_below_nxdomain_values(),
                "zone_cache_dnssec": m.zone_cache_dnssec_values(),
                "zone_cache_zonemd": m.zone_cache_zonemd_values(),
            },
            "ranges": m.ranges(),
        }

    # -----------------------------------------------------------------------
    # Global delete
    # -----------------------------------------------------------------------

    def delete_forwarding(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_forwarding_delete())

    # -----------------------------------------------------------------------
    # Listen address
    # -----------------------------------------------------------------------

    def set_listen_address(self, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_listen_address(addr))

    def delete_listen_address(self, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_listen_address_delete(addr))

    def delete_listen_addresses(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_listen_addresses_delete())

    # -----------------------------------------------------------------------
    # Allow-from
    # -----------------------------------------------------------------------

    def set_allow_from(self, network: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_allow_from(network))

    def delete_allow_from(self, network: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_allow_from_delete(network))

    def delete_allow_from_all(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_allow_from_all_delete())

    # -----------------------------------------------------------------------
    # Name servers
    # -----------------------------------------------------------------------

    def set_name_server(self, ip: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_name_server(ip))

    def set_name_server_port(self, ip: str, port: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_name_server_port(ip, port))

    def delete_name_server_port(self, ip: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_name_server_port_delete(ip))

    def delete_name_server(self, ip: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_name_server_delete(ip))

    def delete_name_servers(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_name_servers_delete())

    # -----------------------------------------------------------------------
    # Scalar settings
    # -----------------------------------------------------------------------

    def set_port(self, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_port(value))

    def delete_port(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_port_delete())

    def set_cache_size(self, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_cache_size(value))

    def delete_cache_size(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_cache_size_delete())

    def set_dnssec(self, mode: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_dnssec(mode))

    def delete_dnssec(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_dnssec_delete())

    def set_negative_ttl(self, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_negative_ttl(value))

    def delete_negative_ttl(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_negative_ttl_delete())

    def set_timeout(self, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_timeout(value))

    def delete_timeout(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_timeout_delete())

    def set_serve_stale_extension(self, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_serve_stale_extension(value))

    def delete_serve_stale_extension(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_serve_stale_extension_delete())

    def set_dns64_prefix(self, prefix: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_dns64_prefix(prefix))

    def delete_dns64_prefix(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_dns64_prefix_delete())

    # -----------------------------------------------------------------------
    # Presence flags
    # -----------------------------------------------------------------------

    def set_system(self) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_system())

    def delete_system(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_system())

    def set_ignore_hosts_file(self) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_ignore_hosts_file())

    def delete_ignore_hosts_file(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_ignore_hosts_file())

    def set_no_serve_rfc1918(self) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_no_serve_rfc1918())

    def delete_no_serve_rfc1918(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_no_serve_rfc1918())

    # -----------------------------------------------------------------------
    # DHCP interfaces
    # -----------------------------------------------------------------------

    def set_dhcp_interface(self, iface: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_dhcp_interface(iface))

    def delete_dhcp_interface(self, iface: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_dhcp_interface_delete(iface))

    def delete_dhcp_interfaces(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_dhcp_interfaces_delete())

    # -----------------------------------------------------------------------
    # Source address
    # -----------------------------------------------------------------------

    def set_source_address(self, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_source_address(addr))

    def delete_source_address(self, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_source_address_delete(addr))

    def delete_source_addresses(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_source_addresses_delete())

    # -----------------------------------------------------------------------
    # Exclude throttle address
    # -----------------------------------------------------------------------

    def set_exclude_throttle_address(self, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_exclude_throttle_address(addr))

    def delete_exclude_throttle_address(self, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_exclude_throttle_address_delete(addr))

    def delete_exclude_throttle_addresses(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_exclude_throttle_addresses_delete())

    # -----------------------------------------------------------------------
    # 1.5-only top-level leaves
    # -----------------------------------------------------------------------

    def set_minimum_ttl_override(self, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(
            self._versioned_path(MINIMUM_TTL_OVERRIDE_NODE, "get_minimum_ttl_override", value)
        )

    def delete_minimum_ttl_override(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(
            self._versioned_path(MINIMUM_TTL_OVERRIDE_NODE, "get_minimum_ttl_override_delete")
        )

    def set_nothing_below_nxdomain(self, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(
            self._versioned_path(NOTHING_BELOW_NXDOMAIN_NODE, "get_nothing_below_nxdomain", value)
        )

    def delete_nothing_below_nxdomain(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(
            self._versioned_path(NOTHING_BELOW_NXDOMAIN_NODE, "get_nothing_below_nxdomain_delete")
        )

    def set_recursion_exclude_address(self, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(
            self._versioned_path(RECURSION_EXCLUDE_ADDRESS_NODE, "get_recursion_exclude_address", addr)
        )

    def delete_recursion_exclude_address(self, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(
            self._versioned_path(RECURSION_EXCLUDE_ADDRESS_NODE, "get_recursion_exclude_address_delete", addr)
        )

    def delete_recursion_exclude_addresses(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(
            self._versioned_path(RECURSION_EXCLUDE_ADDRESS_NODE, "get_recursion_exclude_addresses_delete")
        )

    def set_ttl_percent(self, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(TTL_PERCENT_NODE, "get_ttl_percent", value))

    def delete_ttl_percent(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(TTL_PERCENT_NODE, "get_ttl_percent_delete"))

    # -----------------------------------------------------------------------
    # Domain forwarders
    # -----------------------------------------------------------------------

    def set_domain_name_server(self, domain: str, ip: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_domain_name_server(domain, ip))

    def set_domain_name_server_port(self, domain: str, ip: str, port: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_domain_name_server_port(domain, ip, port))

    def delete_domain_name_server_port(self, domain: str, ip: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_domain_name_server_port_delete(domain, ip))

    def delete_domain_name_server(self, domain: str, ip: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_domain_name_server_delete(domain, ip))

    def set_domain_addnta(self, domain: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_domain_addnta(domain))

    def delete_domain_addnta(self, domain: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_domain_addnta(domain))

    def set_domain_recursion_desired(self, domain: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_domain_recursion_desired(domain))

    def delete_domain_recursion_desired(self, domain: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_domain_recursion_desired(domain))

    def delete_domain(self, domain: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_domain_delete(domain))

    def delete_domains(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_domains_delete())

    # -----------------------------------------------------------------------
    # Authoritative domains
    # -----------------------------------------------------------------------

    def set_authoritative_domain(self, domain: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_authoritative_domain(domain))

    def set_authoritative_domain_disable(self, domain: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_authoritative_domain_disable(domain))

    def delete_authoritative_domain_disable(self, domain: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_authoritative_domain_disable(domain))

    def delete_authoritative_domain(self, domain: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_authoritative_domain_delete(domain))

    def delete_authoritative_domains(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_authoritative_domains_delete())

    # A records (address is multi; a record needs at least one)
    def set_auth_a_address(self, domain: str, hostname: str, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_a_address(domain, hostname, addr))

    def delete_auth_a_address(self, domain: str, hostname: str, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_a_address_delete(domain, hostname, addr))

    def set_auth_a_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "a", hostname, ttl))

    def delete_auth_a_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "a", hostname))

    def set_auth_a_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "a", hostname))

    def delete_auth_a_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "a", hostname))

    def delete_auth_a(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "a", hostname))

    # AAAA records (address is multi; a record needs at least one)
    def set_auth_aaaa_address(self, domain: str, hostname: str, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_aaaa_address(domain, hostname, addr))

    def delete_auth_aaaa_address(self, domain: str, hostname: str, addr: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_aaaa_address_delete(domain, hostname, addr))

    def set_auth_aaaa_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "aaaa", hostname, ttl))

    def delete_auth_aaaa_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "aaaa", hostname))

    def set_auth_aaaa_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "aaaa", hostname))

    def delete_auth_aaaa_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "aaaa", hostname))

    def delete_auth_aaaa(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "aaaa", hostname))

    # CNAME records
    def set_auth_cname_target(self, domain: str, hostname: str, target: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_cname_target(domain, hostname, target))

    def set_auth_cname_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "cname", hostname, ttl))

    def delete_auth_cname_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "cname", hostname))

    def set_auth_cname_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "cname", hostname))

    def delete_auth_cname_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "cname", hostname))

    def delete_auth_cname(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "cname", hostname))

    # MX records (server tag; priority optional)
    def set_auth_mx_server(self, domain: str, hostname: str, server: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_mx_server(domain, hostname, server))

    def set_auth_mx_server_priority(self, domain: str, hostname: str, server: str, priority: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_mx_server_priority(domain, hostname, server, priority))

    def delete_auth_mx_server_priority(self, domain: str, hostname: str, server: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_mx_server_priority_delete(domain, hostname, server))

    def delete_auth_mx_server(self, domain: str, hostname: str, server: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_mx_server_delete(domain, hostname, server))

    def set_auth_mx_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "mx", hostname, ttl))

    def delete_auth_mx_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "mx", hostname))

    def set_auth_mx_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "mx", hostname))

    def delete_auth_mx_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "mx", hostname))

    def delete_auth_mx(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "mx", hostname))

    # TXT records (value is multi; keep it the last parameter so a comma survives the batch split)
    def set_auth_txt_value(self, domain: str, hostname: str, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_txt_value(domain, hostname, value))

    def delete_auth_txt_value(self, domain: str, hostname: str, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_txt_value_delete(domain, hostname, value))

    def set_auth_txt_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "txt", hostname, ttl))

    def delete_auth_txt_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "txt", hostname))

    def set_auth_txt_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "txt", hostname))

    def delete_auth_txt_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "txt", hostname))

    def delete_auth_txt(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "txt", hostname))

    # NS records (target is multi)
    def set_auth_ns_target(self, domain: str, hostname: str, target: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_ns_target(domain, hostname, target))

    def delete_auth_ns_target(self, domain: str, hostname: str, target: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_ns_target_delete(domain, hostname, target))

    def set_auth_ns_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "ns", hostname, ttl))

    def delete_auth_ns_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "ns", hostname))

    def set_auth_ns_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "ns", hostname))

    def delete_auth_ns_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "ns", hostname))

    def delete_auth_ns(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "ns", hostname))

    # PTR records
    def set_auth_ptr_target(self, domain: str, hostname: str, target: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_ptr_target(domain, hostname, target))

    def set_auth_ptr_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "ptr", hostname, ttl))

    def delete_auth_ptr_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "ptr", hostname))

    def set_auth_ptr_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "ptr", hostname))

    def delete_auth_ptr_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "ptr", hostname))

    def delete_auth_ptr(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "ptr", hostname))

    # NAPTR records
    def set_auth_naptr_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "naptr", hostname, ttl))

    def delete_auth_naptr_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "naptr", hostname))

    def set_auth_naptr_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "naptr", hostname))

    def delete_auth_naptr_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "naptr", hostname))

    def delete_auth_naptr(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "naptr", hostname))

    def set_auth_naptr_rule(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule(domain, hostname, rule))

    def delete_auth_naptr_rule(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_delete(domain, hostname, rule))

    def set_auth_naptr_rule_order(self, domain: str, hostname: str, rule: str, order: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule_order(domain, hostname, rule, order))

    def delete_auth_naptr_rule_order(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_order_delete(domain, hostname, rule))

    def set_auth_naptr_rule_preference(self, domain: str, hostname: str, rule: str, preference: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule_preference(domain, hostname, rule, preference))

    def delete_auth_naptr_rule_preference(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_preference_delete(domain, hostname, rule))

    def set_auth_naptr_rule_regexp(self, domain: str, hostname: str, rule: str, regexp: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule_regexp(domain, hostname, rule, regexp))

    def delete_auth_naptr_rule_regexp(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_regexp_delete(domain, hostname, rule))

    def set_auth_naptr_rule_replacement(self, domain: str, hostname: str, rule: str, replacement: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule_replacement(domain, hostname, rule, replacement))

    def delete_auth_naptr_rule_replacement(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_replacement_delete(domain, hostname, rule))

    def set_auth_naptr_rule_service(self, domain: str, hostname: str, rule: str, service: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule_service(domain, hostname, rule, service))

    def delete_auth_naptr_rule_service(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_service_delete(domain, hostname, rule))

    def set_auth_naptr_rule_lookup_a(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule_lookup_a(domain, hostname, rule))

    def delete_auth_naptr_rule_lookup_a(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_lookup_a(domain, hostname, rule))

    def set_auth_naptr_rule_lookup_srv(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule_lookup_srv(domain, hostname, rule))

    def delete_auth_naptr_rule_lookup_srv(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_lookup_srv(domain, hostname, rule))

    def set_auth_naptr_rule_protocol_specific(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule_protocol_specific(domain, hostname, rule))

    def delete_auth_naptr_rule_protocol_specific(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_protocol_specific(domain, hostname, rule))

    def set_auth_naptr_rule_resolve_uri(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_naptr_rule_resolve_uri(domain, hostname, rule))

    def delete_auth_naptr_rule_resolve_uri(self, domain: str, hostname: str, rule: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_naptr_rule_resolve_uri(domain, hostname, rule))

    # SPF records
    def set_auth_spf_value(self, domain: str, hostname: str, value: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_spf_value(domain, hostname, value))

    def set_auth_spf_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "spf", hostname, ttl))

    def delete_auth_spf_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "spf", hostname))

    def set_auth_spf_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "spf", hostname))

    def delete_auth_spf_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "spf", hostname))

    def delete_auth_spf(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "spf", hostname))

    # SRV records
    def set_auth_srv_ttl(self, domain: str, hostname: str, ttl: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_ttl(domain, "srv", hostname, ttl))

    def delete_auth_srv_ttl(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_ttl_delete(domain, "srv", hostname))

    def set_auth_srv_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_record_disable(domain, "srv", hostname))

    def delete_auth_srv_disable(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_disable(domain, "srv", hostname))

    def delete_auth_srv(self, domain: str, hostname: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_record_delete(domain, "srv", hostname))

    def set_auth_srv_entry(self, domain: str, hostname: str, entry: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_srv_entry(domain, hostname, entry))

    def delete_auth_srv_entry(self, domain: str, hostname: str, entry: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_srv_entry_delete(domain, hostname, entry))

    def set_auth_srv_entry_hostname(self, domain: str, hostname: str, entry: str, target: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_srv_entry_hostname(domain, hostname, entry, target))

    def delete_auth_srv_entry_hostname(self, domain: str, hostname: str, entry: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_srv_entry_hostname_delete(domain, hostname, entry))

    def set_auth_srv_entry_port(self, domain: str, hostname: str, entry: str, port: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_srv_entry_port(domain, hostname, entry, port))

    def delete_auth_srv_entry_port(self, domain: str, hostname: str, entry: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_srv_entry_port_delete(domain, hostname, entry))

    def set_auth_srv_entry_priority(self, domain: str, hostname: str, entry: str, priority: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_srv_entry_priority(domain, hostname, entry, priority))

    def delete_auth_srv_entry_priority(self, domain: str, hostname: str, entry: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_srv_entry_priority_delete(domain, hostname, entry))

    def set_auth_srv_entry_weight(self, domain: str, hostname: str, entry: str, weight: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_auth_srv_entry_weight(domain, hostname, entry, weight))

    def delete_auth_srv_entry_weight(self, domain: str, hostname: str, entry: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_auth_srv_entry_weight_delete(domain, hostname, entry))

    # -----------------------------------------------------------------------
    # Zone cache (1.5 only)
    # -----------------------------------------------------------------------

    def delete_zone_cache(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_delete", zone))

    def delete_zone_caches(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_caches_delete"))

    def set_zone_cache_url(self, zone: str, url: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_url", zone, url))

    def delete_zone_cache_url(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_url_delete", zone))

    def set_zone_cache_axfr(self, zone: str, ip: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_axfr", zone, ip))

    def delete_zone_cache_axfr(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_axfr_delete", zone))

    def set_zone_cache_dnssec(self, zone: str, mode: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_dnssec", zone, mode))

    def delete_zone_cache_dnssec(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_dnssec_delete", zone))

    def set_zone_cache_max_zone_size(self, zone: str, size: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_max_zone_size", zone, size))

    def delete_zone_cache_max_zone_size(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_max_zone_size_delete", zone))

    def set_zone_cache_refresh_interval(self, zone: str, interval: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_refresh_interval", zone, interval))

    def delete_zone_cache_refresh_interval(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_refresh_interval_delete", zone))

    def set_zone_cache_refresh_on_reload(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_refresh_on_reload", zone))

    def delete_zone_cache_refresh_on_reload(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_refresh_on_reload", zone))

    def set_zone_cache_retry_interval(self, zone: str, interval: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_retry_interval", zone, interval))

    def delete_zone_cache_retry_interval(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_retry_interval_delete", zone))

    def set_zone_cache_timeout(self, zone: str, timeout: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_timeout", zone, timeout))

    def delete_zone_cache_timeout(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_timeout_delete", zone))

    def set_zone_cache_zonemd(self, zone: str, mode: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_zonemd", zone, mode))

    def delete_zone_cache_zonemd(self, zone: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self._versioned_path(ZONE_CACHE_NODE, "get_zone_cache_zonemd_delete", zone))

    # -----------------------------------------------------------------------
    # Options / ECS
    # -----------------------------------------------------------------------

    def delete_options(self) -> "DNSForwardingBatchBuilder":
        """The whole ``options`` node (deleting its last leaf leaves it bare)."""
        return self.add_delete(self.m.get_options_delete())

    def set_options_ecs_add_for(self, network: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_options_ecs_add_for(network))

    def delete_options_ecs_add_for(self, network: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_options_ecs_add_for_delete(network))

    def delete_options_ecs_add_for_all(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_options_ecs_add_for_all_delete())

    def set_options_ecs_ipv4_bits(self, bits: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_options_ecs_ipv4_bits(bits))

    def delete_options_ecs_ipv4_bits(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_options_ecs_ipv4_bits_delete())

    def set_options_edns_subnet_allow_list(self, item: str) -> "DNSForwardingBatchBuilder":
        return self.add_set(self.m.get_options_edns_subnet_allow_list(item))

    def delete_options_edns_subnet_allow_list(self, item: str) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_options_edns_subnet_allow_list_delete(item))

    def delete_options_edns_subnet_allow_list_all(self) -> "DNSForwardingBatchBuilder":
        return self.add_delete(self.m.get_options_edns_subnet_allow_list_all_delete())
