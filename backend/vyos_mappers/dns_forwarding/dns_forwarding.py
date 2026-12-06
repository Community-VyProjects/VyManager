"""DNS Forwarding Service Command Mapper.

``service dns forwarding`` exists on both labs. This shared class is the 1.4
mapper and holds every path both versions have. The 1.5-only nodes
(``zone-cache``, ``minimum-ttl-override``, ``nothing-below-nxdomain``,
``recursion-exclude-address``, ``ttl-percent``) live on
``dns_forwarding_versions.v1_5.DNSForwardingMapperV1_5``. The builder calls
``require_node`` before it reads one of their paths, so 1.4 gets a
``ValueError``.

Value checks follow the lab validators: numeric leaves take ASCII digits in
the lab range, enumerated leaves take the lab ``allowed:`` values. Addresses
and names are left to the device.
"""

from __future__ import annotations

from typing import Any, Dict, FrozenSet, List, Tuple

from ..base import BaseFeatureMapper

BASE = ["service", "dns", "forwarding"]

# Version-only CLI nodes (1.5).
ZONE_CACHE_NODE = "zone-cache"
MINIMUM_TTL_OVERRIDE_NODE = "minimum-ttl-override"
NOTHING_BELOW_NXDOMAIN_NODE = "nothing-below-nxdomain"
RECURSION_EXCLUDE_ADDRESS_NODE = "recursion-exclude-address"
TTL_PERCENT_NODE = "ttl-percent"

# Lab node names under `authoritative-domain <d> records` (both labs).
RECORD_TYPES = ("a", "aaaa", "cname", "mx", "naptr", "ns", "ptr", "spf", "srv", "txt")

# Lab `allowed:` line for dnssec (both labs).
DNSSEC_VALUES = ("off", "process-no-validate", "process", "log-fail", "validate")

# Lab `numeric --range` validators both labs share. srv entry port follows
# val_help (0-65535); the validator itself accepts 65536.
RANGES: Dict[str, Dict[str, int]] = {
    "port": {"min": 1, "max": 65535},
    "cache_size": {"min": 0, "max": 2147483647},
    "negative_ttl": {"min": 0, "max": 7200},
    "timeout": {"min": 10, "max": 60000},
    "serve_stale_extension": {"min": 0, "max": 65535},
    "name_server_port": {"min": 1, "max": 65535},
    "ecs_ipv4_bits": {"min": 0, "max": 32},
    "record_ttl": {"min": 0, "max": 2147483647},
    "mx_priority": {"min": 1, "max": 999},
    "naptr_rule": {"min": 0, "max": 65535},
    "naptr_order": {"min": 0, "max": 65535},
    "naptr_preference": {"min": 0, "max": 65535},
    "srv_entry": {"min": 0, "max": 65535},
    "srv_port": {"min": 0, "max": 65535},
    "srv_priority": {"min": 0, "max": 65535},
    "srv_weight": {"min": 0, "max": 65535},
}

_LABELS: Dict[str, str] = {
    "port": "Port",
    "cache_size": "Cache size",
    "negative_ttl": "Negative TTL",
    "timeout": "Timeout",
    "serve_stale_extension": "Serve-stale extension",
    "name_server_port": "Name server port",
    "ecs_ipv4_bits": "ECS IPv4 bits",
    "record_ttl": "TTL",
    "mx_priority": "MX priority",
    "naptr_rule": "NAPTR rule",
    "naptr_order": "NAPTR order",
    "naptr_preference": "NAPTR preference",
    "srv_entry": "SRV entry",
    "srv_port": "SRV port",
    "srv_priority": "SRV priority",
    "srv_weight": "SRV weight",
    "minimum_ttl_override": "Minimum TTL override",
    "ttl_percent": "TTL percent",
    "zone_cache_max_zone_size": "Max zone size",
    "zone_cache_refresh_interval": "Refresh interval",
    "zone_cache_retry_interval": "Retry interval",
    "zone_cache_timeout": "Zone cache timeout",
}


def number(value: str, key: str, bounds: Dict[str, int]) -> str:
    """A numeric leaf: ASCII digits inside the lab range."""
    label = _LABELS[key]
    if not value.isascii() or not value.isdigit():
        raise ValueError(f"Invalid {label.lower()}")
    if not bounds["min"] <= int(value) <= bounds["max"]:
        raise ValueError(f"{label} must be {bounds['min']}-{bounds['max']}")
    return value


def choice(value: str, values: List[str], label: str) -> str:
    """An enumerated leaf: one of the lab `allowed:` values."""
    if value not in values:
        raise ValueError(f"Invalid {label}")
    return value


def _n(value: str, key: str) -> str:
    return number(value, key, RANGES[key])


class DNSForwardingMapper(BaseFeatureMapper):
    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        ZONE_CACHE_NODE: (
            "get_zone_cache_url",
            "get_zone_cache_url_delete",
            "get_zone_cache_axfr",
            "get_zone_cache_axfr_delete",
            "get_zone_cache_dnssec",
            "get_zone_cache_dnssec_delete",
            "get_zone_cache_max_zone_size",
            "get_zone_cache_max_zone_size_delete",
            "get_zone_cache_refresh_interval",
            "get_zone_cache_refresh_interval_delete",
            "get_zone_cache_refresh_on_reload",
            "get_zone_cache_retry_interval",
            "get_zone_cache_retry_interval_delete",
            "get_zone_cache_timeout",
            "get_zone_cache_timeout_delete",
            "get_zone_cache_zonemd",
            "get_zone_cache_zonemd_delete",
            "get_zone_cache_delete",
            "get_zone_caches_delete",
        ),
        MINIMUM_TTL_OVERRIDE_NODE: (
            "get_minimum_ttl_override",
            "get_minimum_ttl_override_delete",
        ),
        NOTHING_BELOW_NXDOMAIN_NODE: (
            "get_nothing_below_nxdomain",
            "get_nothing_below_nxdomain_delete",
        ),
        RECURSION_EXCLUDE_ADDRESS_NODE: (
            "get_recursion_exclude_address",
            "get_recursion_exclude_address_delete",
            "get_recursion_exclude_addresses_delete",
        ),
        TTL_PERCENT_NODE: (
            "get_ttl_percent",
            "get_ttl_percent_delete",
        ),
    }

    # ========================================================================
    # Version allowlist
    # ========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """DNS forwarding nodes only some VyOS versions have.

        A node counts when every path method below it is on this mapper.
        Capabilities and the builder read this set instead of the version
        string.
        """
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"dns forwarding {node} is not supported on this device")

    # ========================================================================
    # Value lists and ranges (lab templates)
    # ========================================================================

    def dnssec_values(self) -> List[str]:
        return list(DNSSEC_VALUES)

    def nothing_below_nxdomain_values(self) -> List[str]:
        """``nothing-below-nxdomain`` values. The leaf does not exist on 1.4."""
        return []

    def zone_cache_dnssec_values(self) -> List[str]:
        """zone-cache ``options dnssec`` values. The node does not exist on 1.4."""
        return []

    def zone_cache_zonemd_values(self) -> List[str]:
        """zone-cache ``options zonemd`` values. The node does not exist on 1.4."""
        return []

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ========================================================================
    # Config read
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_dns_forwarding_config

        return parse_dns_forwarding_config(self, full_config)

    # ========================================================================
    # Global delete
    # ========================================================================

    def get_forwarding_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # Listen address (multi-value)
    # ========================================================================

    def get_listen_address(self, addr: str) -> List[str]:
        return BASE + ["listen-address", addr]

    def get_listen_address_delete(self, addr: str) -> List[str]:
        return BASE + ["listen-address", addr]

    def get_listen_addresses_delete(self) -> List[str]:
        return BASE + ["listen-address"]

    # ========================================================================
    # Allow-from (multi-value)
    # ========================================================================

    def get_allow_from(self, network: str) -> List[str]:
        return BASE + ["allow-from", network]

    def get_allow_from_delete(self, network: str) -> List[str]:
        return BASE + ["allow-from", network]

    def get_allow_from_all_delete(self) -> List[str]:
        return BASE + ["allow-from"]

    # ========================================================================
    # Name servers (tagged with optional port)
    # ========================================================================

    def get_name_server(self, ip: str) -> List[str]:
        return BASE + ["name-server", ip]

    def get_name_server_port(self, ip: str, port: str) -> List[str]:
        return BASE + ["name-server", ip, "port", _n(port, "name_server_port")]

    def get_name_server_port_delete(self, ip: str) -> List[str]:
        return BASE + ["name-server", ip, "port"]

    def get_name_server_delete(self, ip: str) -> List[str]:
        return BASE + ["name-server", ip]

    def get_name_servers_delete(self) -> List[str]:
        return BASE + ["name-server"]

    # ========================================================================
    # Scalar settings
    # ========================================================================

    def get_port(self, value: str) -> List[str]:
        return BASE + ["port", _n(value, "port")]

    def get_port_delete(self) -> List[str]:
        return BASE + ["port"]

    def get_cache_size(self, value: str) -> List[str]:
        return BASE + ["cache-size", _n(value, "cache_size")]

    def get_cache_size_delete(self) -> List[str]:
        return BASE + ["cache-size"]

    def get_dnssec(self, mode: str) -> List[str]:
        return BASE + ["dnssec", choice(mode, self.dnssec_values(), "DNSSEC mode")]

    def get_dnssec_delete(self) -> List[str]:
        return BASE + ["dnssec"]

    def get_negative_ttl(self, value: str) -> List[str]:
        return BASE + ["negative-ttl", _n(value, "negative_ttl")]

    def get_negative_ttl_delete(self) -> List[str]:
        return BASE + ["negative-ttl"]

    def get_timeout(self, value: str) -> List[str]:
        return BASE + ["timeout", _n(value, "timeout")]

    def get_timeout_delete(self) -> List[str]:
        return BASE + ["timeout"]

    def get_serve_stale_extension(self, value: str) -> List[str]:
        return BASE + ["serve-stale-extension", _n(value, "serve_stale_extension")]

    def get_serve_stale_extension_delete(self) -> List[str]:
        return BASE + ["serve-stale-extension"]

    def get_dns64_prefix(self, prefix: str) -> List[str]:
        return BASE + ["dns64-prefix", prefix]

    def get_dns64_prefix_delete(self) -> List[str]:
        return BASE + ["dns64-prefix"]

    # ========================================================================
    # Presence flags
    # ========================================================================

    def get_system(self) -> List[str]:
        return BASE + ["system"]

    def get_ignore_hosts_file(self) -> List[str]:
        return BASE + ["ignore-hosts-file"]

    def get_no_serve_rfc1918(self) -> List[str]:
        return BASE + ["no-serve-rfc1918"]

    # ========================================================================
    # DHCP interfaces (multi-value)
    # ========================================================================

    def get_dhcp_interface(self, iface: str) -> List[str]:
        return BASE + ["dhcp", iface]

    def get_dhcp_interface_delete(self, iface: str) -> List[str]:
        return BASE + ["dhcp", iface]

    def get_dhcp_interfaces_delete(self) -> List[str]:
        return BASE + ["dhcp"]

    # ========================================================================
    # Source address (multi-value)
    # ========================================================================

    def get_source_address(self, addr: str) -> List[str]:
        return BASE + ["source-address", addr]

    def get_source_address_delete(self, addr: str) -> List[str]:
        return BASE + ["source-address", addr]

    def get_source_addresses_delete(self) -> List[str]:
        return BASE + ["source-address"]

    # ========================================================================
    # Exclude throttle address (multi-value)
    # ========================================================================

    def get_exclude_throttle_address(self, addr: str) -> List[str]:
        return BASE + ["exclude-throttle-address", addr]

    def get_exclude_throttle_address_delete(self, addr: str) -> List[str]:
        return BASE + ["exclude-throttle-address", addr]

    def get_exclude_throttle_addresses_delete(self) -> List[str]:
        return BASE + ["exclude-throttle-address"]

    # ========================================================================
    # Domain forwarders (tagged)
    # ========================================================================

    def get_domain_name_server(self, domain: str, ip: str) -> List[str]:
        return BASE + ["domain", domain, "name-server", ip]

    def get_domain_name_server_port(self, domain: str, ip: str, port: str) -> List[str]:
        return BASE + ["domain", domain, "name-server", ip, "port", _n(port, "name_server_port")]

    def get_domain_name_server_port_delete(self, domain: str, ip: str) -> List[str]:
        return BASE + ["domain", domain, "name-server", ip, "port"]

    def get_domain_name_server_delete(self, domain: str, ip: str) -> List[str]:
        return BASE + ["domain", domain, "name-server", ip]

    def get_domain_addnta(self, domain: str) -> List[str]:
        return BASE + ["domain", domain, "addnta"]

    def get_domain_recursion_desired(self, domain: str) -> List[str]:
        return BASE + ["domain", domain, "recursion-desired"]

    def get_domain_delete(self, domain: str) -> List[str]:
        return BASE + ["domain", domain]

    def get_domains_delete(self) -> List[str]:
        return BASE + ["domain"]

    # ========================================================================
    # Authoritative domains (tagged)
    # ========================================================================

    def get_authoritative_domain(self, domain: str) -> List[str]:
        return BASE + ["authoritative-domain", domain]

    def get_authoritative_domain_disable(self, domain: str) -> List[str]:
        return BASE + ["authoritative-domain", domain, "disable"]

    def get_authoritative_domain_delete(self, domain: str) -> List[str]:
        return BASE + ["authoritative-domain", domain]

    def get_authoritative_domains_delete(self) -> List[str]:
        return BASE + ["authoritative-domain"]

    @staticmethod
    def _record(domain: str, kind: str, hostname: str) -> List[str]:
        if kind not in RECORD_TYPES:
            raise ValueError(f"Invalid record type: {kind}")
        return BASE + ["authoritative-domain", domain, "records", kind, hostname]

    def get_auth_record_delete(self, domain: str, kind: str, hostname: str) -> List[str]:
        return self._record(domain, kind, hostname)

    def get_auth_record_ttl(self, domain: str, kind: str, hostname: str, ttl: str) -> List[str]:
        return self._record(domain, kind, hostname) + ["ttl", _n(ttl, "record_ttl")]

    def get_auth_record_ttl_delete(self, domain: str, kind: str, hostname: str) -> List[str]:
        return self._record(domain, kind, hostname) + ["ttl"]

    def get_auth_record_disable(self, domain: str, kind: str, hostname: str) -> List[str]:
        return self._record(domain, kind, hostname) + ["disable"]

    # A / AAAA records: `address` is multi
    def get_auth_a_address(self, domain: str, hostname: str, addr: str) -> List[str]:
        return self._record(domain, "a", hostname) + ["address", addr]

    def get_auth_a_address_delete(self, domain: str, hostname: str, addr: str) -> List[str]:
        return self._record(domain, "a", hostname) + ["address", addr]

    def get_auth_aaaa_address(self, domain: str, hostname: str, addr: str) -> List[str]:
        return self._record(domain, "aaaa", hostname) + ["address", addr]

    def get_auth_aaaa_address_delete(self, domain: str, hostname: str, addr: str) -> List[str]:
        return self._record(domain, "aaaa", hostname) + ["address", addr]

    # CNAME / PTR records: `target` is single
    def get_auth_cname_target(self, domain: str, hostname: str, target: str) -> List[str]:
        return self._record(domain, "cname", hostname) + ["target", target]

    def get_auth_ptr_target(self, domain: str, hostname: str, target: str) -> List[str]:
        return self._record(domain, "ptr", hostname) + ["target", target]

    # NS records: `target` is multi
    def get_auth_ns_target(self, domain: str, hostname: str, target: str) -> List[str]:
        return self._record(domain, "ns", hostname) + ["target", target]

    def get_auth_ns_target_delete(self, domain: str, hostname: str, target: str) -> List[str]:
        return self._record(domain, "ns", hostname) + ["target", target]

    # TXT records: `value` is multi. SPF `value` is single.
    def get_auth_txt_value(self, domain: str, hostname: str, value: str) -> List[str]:
        return self._record(domain, "txt", hostname) + ["value", value]

    def get_auth_txt_value_delete(self, domain: str, hostname: str, value: str) -> List[str]:
        return self._record(domain, "txt", hostname) + ["value", value]

    def get_auth_spf_value(self, domain: str, hostname: str, value: str) -> List[str]:
        return self._record(domain, "spf", hostname) + ["value", value]

    # MX records: `server <name>` tag with optional `priority`
    def get_auth_mx_server(self, domain: str, hostname: str, server: str) -> List[str]:
        return self._record(domain, "mx", hostname) + ["server", server]

    def get_auth_mx_server_priority(self, domain: str, hostname: str, server: str, priority: str) -> List[str]:
        return self.get_auth_mx_server(domain, hostname, server) + ["priority", _n(priority, "mx_priority")]

    def get_auth_mx_server_priority_delete(self, domain: str, hostname: str, server: str) -> List[str]:
        return self.get_auth_mx_server(domain, hostname, server) + ["priority"]

    def get_auth_mx_server_delete(self, domain: str, hostname: str, server: str) -> List[str]:
        return self.get_auth_mx_server(domain, hostname, server)

    # NAPTR records: `rule <0-65535>` tag
    def get_auth_naptr_rule(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self._record(domain, "naptr", hostname) + ["rule", _n(rule, "naptr_rule")]

    def get_auth_naptr_rule_delete(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule)

    def get_auth_naptr_rule_order(self, domain: str, hostname: str, rule: str, order: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["order", _n(order, "naptr_order")]

    def get_auth_naptr_rule_preference(self, domain: str, hostname: str, rule: str, preference: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + [
            "preference", _n(preference, "naptr_preference"),
        ]

    def get_auth_naptr_rule_regexp(self, domain: str, hostname: str, rule: str, regexp: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["regexp", regexp]

    def get_auth_naptr_rule_replacement(self, domain: str, hostname: str, rule: str, replacement: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["replacement", replacement]

    def get_auth_naptr_rule_service(self, domain: str, hostname: str, rule: str, service: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["service", service]

    def get_auth_naptr_rule_order_delete(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["order"]

    def get_auth_naptr_rule_preference_delete(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["preference"]

    def get_auth_naptr_rule_regexp_delete(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["regexp"]

    def get_auth_naptr_rule_replacement_delete(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["replacement"]

    def get_auth_naptr_rule_service_delete(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["service"]

    def get_auth_naptr_rule_lookup_a(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["lookup-a"]

    def get_auth_naptr_rule_lookup_srv(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["lookup-srv"]

    def get_auth_naptr_rule_protocol_specific(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["protocol-specific"]

    def get_auth_naptr_rule_resolve_uri(self, domain: str, hostname: str, rule: str) -> List[str]:
        return self.get_auth_naptr_rule(domain, hostname, rule) + ["resolve-uri"]

    # SRV records: `entry <0-65535>` tag
    def get_auth_srv_entry(self, domain: str, hostname: str, entry: str) -> List[str]:
        return self._record(domain, "srv", hostname) + ["entry", _n(entry, "srv_entry")]

    def get_auth_srv_entry_delete(self, domain: str, hostname: str, entry: str) -> List[str]:
        return self.get_auth_srv_entry(domain, hostname, entry)

    def get_auth_srv_entry_hostname(self, domain: str, hostname: str, entry: str, target: str) -> List[str]:
        return self.get_auth_srv_entry(domain, hostname, entry) + ["hostname", target]

    def get_auth_srv_entry_port(self, domain: str, hostname: str, entry: str, port: str) -> List[str]:
        return self.get_auth_srv_entry(domain, hostname, entry) + ["port", _n(port, "srv_port")]

    def get_auth_srv_entry_priority(self, domain: str, hostname: str, entry: str, priority: str) -> List[str]:
        return self.get_auth_srv_entry(domain, hostname, entry) + ["priority", _n(priority, "srv_priority")]

    def get_auth_srv_entry_weight(self, domain: str, hostname: str, entry: str, weight: str) -> List[str]:
        return self.get_auth_srv_entry(domain, hostname, entry) + ["weight", _n(weight, "srv_weight")]

    def get_auth_srv_entry_hostname_delete(self, domain: str, hostname: str, entry: str) -> List[str]:
        return self.get_auth_srv_entry(domain, hostname, entry) + ["hostname"]

    def get_auth_srv_entry_port_delete(self, domain: str, hostname: str, entry: str) -> List[str]:
        return self.get_auth_srv_entry(domain, hostname, entry) + ["port"]

    def get_auth_srv_entry_priority_delete(self, domain: str, hostname: str, entry: str) -> List[str]:
        return self.get_auth_srv_entry(domain, hostname, entry) + ["priority"]

    def get_auth_srv_entry_weight_delete(self, domain: str, hostname: str, entry: str) -> List[str]:
        return self.get_auth_srv_entry(domain, hostname, entry) + ["weight"]

    # ========================================================================
    # Options / ECS
    # ========================================================================

    def get_options_delete(self) -> List[str]:
        return BASE + ["options"]

    def get_options_ecs_add_for(self, network: str) -> List[str]:
        return BASE + ["options", "ecs-add-for", network]

    def get_options_ecs_add_for_delete(self, network: str) -> List[str]:
        return BASE + ["options", "ecs-add-for", network]

    def get_options_ecs_add_for_all_delete(self) -> List[str]:
        return BASE + ["options", "ecs-add-for"]

    def get_options_ecs_ipv4_bits(self, bits: str) -> List[str]:
        return BASE + ["options", "ecs-ipv4-bits", _n(bits, "ecs_ipv4_bits")]

    def get_options_ecs_ipv4_bits_delete(self) -> List[str]:
        return BASE + ["options", "ecs-ipv4-bits"]

    def get_options_edns_subnet_allow_list(self, item: str) -> List[str]:
        return BASE + ["options", "edns-subnet-allow-list", item]

    def get_options_edns_subnet_allow_list_delete(self, item: str) -> List[str]:
        return BASE + ["options", "edns-subnet-allow-list", item]

    def get_options_edns_subnet_allow_list_all_delete(self) -> List[str]:
        return BASE + ["options", "edns-subnet-allow-list"]
