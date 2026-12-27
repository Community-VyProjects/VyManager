"""VyOS 1.5 DNS Forwarding mapper.

These nodes exist only on 1.5. Path methods do not re-check the node: the
builder already called ``require_node``.

  minimum-ttl-override <0-2147483647>
  nothing-below-nxdomain <no|dnssec|yes>
  recursion-exclude-address <[!]ipv4|ipv4net|ipv6|ipv6net>   multi
  ttl-percent <0-100>
  zone-cache <fqdn>
    source url <http(s) url>        exactly one of url / axfr (verify)
    source axfr <ip>
    options dnssec <ignore|validate|require>
    options max-zone-size <0-1024>
    options refresh interval <0-31536000>
    options refresh on-reload
    options retry-interval <1-86400>
    options timeout <1-3600>
    options zonemd <ignore|validate|require>
"""

from typing import Dict, List

from vyos_builders.value_checks import choice, padded_number

from ..dns_forwarding import BASE, LABELS, DNSForwardingMapper

# Lab `allowed:` lines.
NOTHING_BELOW_NXDOMAIN_VALUES = ("no", "dnssec", "yes")
ZONE_CACHE_DNSSEC_VALUES = ("ignore", "validate", "require")
ZONE_CACHE_ZONEMD_VALUES = ("ignore", "validate", "require")

# Lab `numeric --range` validators of the 1.5-only leaves.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "minimum_ttl_override": {"min": 0, "max": 2147483647},
    "ttl_percent": {"min": 0, "max": 100},
    "zone_cache_max_zone_size": {"min": 0, "max": 1024},
    "zone_cache_refresh_interval": {"min": 0, "max": 31536000},
    "zone_cache_retry_interval": {"min": 1, "max": 86400},
    "zone_cache_timeout": {"min": 1, "max": 3600},
}


def _n(value: str, key: str) -> str:
    return padded_number(LABELS[key], value, RANGES_V1_5[key])


class DNSForwardingMapperV1_5(DNSForwardingMapper):
    """DNS forwarding mapper for VyOS 1.5 with the 1.5-only nodes."""

    # ========================================================================
    # Value lists and ranges
    # ========================================================================

    def nothing_below_nxdomain_values(self) -> List[str]:
        return list(NOTHING_BELOW_NXDOMAIN_VALUES)

    def zone_cache_dnssec_values(self) -> List[str]:
        return list(ZONE_CACHE_DNSSEC_VALUES)

    def zone_cache_zonemd_values(self) -> List[str]:
        return list(ZONE_CACHE_ZONEMD_VALUES)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {
            **super().ranges(),
            **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()},
        }

    # ========================================================================
    # Top-level 1.5 leaves
    # ========================================================================

    def get_minimum_ttl_override(self, value: str) -> List[str]:
        return BASE + ["minimum-ttl-override", _n(value, "minimum_ttl_override")]

    def get_minimum_ttl_override_delete(self) -> List[str]:
        return BASE + ["minimum-ttl-override"]

    def get_nothing_below_nxdomain(self, value: str) -> List[str]:
        return BASE + [
            "nothing-below-nxdomain",
            choice("nothing-below-nxdomain value", value, tuple(self.nothing_below_nxdomain_values())),
        ]

    def get_nothing_below_nxdomain_delete(self) -> List[str]:
        return BASE + ["nothing-below-nxdomain"]

    def get_recursion_exclude_address(self, addr: str) -> List[str]:
        return BASE + ["recursion-exclude-address", addr]

    def get_recursion_exclude_address_delete(self, addr: str) -> List[str]:
        return BASE + ["recursion-exclude-address", addr]

    def get_recursion_exclude_addresses_delete(self) -> List[str]:
        return BASE + ["recursion-exclude-address"]

    def get_ttl_percent(self, value: str) -> List[str]:
        return BASE + ["ttl-percent", _n(value, "ttl_percent")]

    def get_ttl_percent_delete(self) -> List[str]:
        return BASE + ["ttl-percent"]

    # ========================================================================
    # Zone cache
    # ========================================================================

    @staticmethod
    def _zone(zone: str) -> List[str]:
        return BASE + ["zone-cache", zone]

    def get_zone_cache_delete(self, zone: str) -> List[str]:
        return self._zone(zone)

    def get_zone_caches_delete(self) -> List[str]:
        return BASE + ["zone-cache"]

    def get_zone_cache_url(self, zone: str, url: str) -> List[str]:
        return self._zone(zone) + ["source", "url", url]

    def get_zone_cache_url_delete(self, zone: str) -> List[str]:
        return self._zone(zone) + ["source", "url"]

    def get_zone_cache_axfr(self, zone: str, ip: str) -> List[str]:
        return self._zone(zone) + ["source", "axfr", ip]

    def get_zone_cache_axfr_delete(self, zone: str) -> List[str]:
        return self._zone(zone) + ["source", "axfr"]

    def get_zone_cache_dnssec(self, zone: str, mode: str) -> List[str]:
        return self._zone(zone) + [
            "options", "dnssec", choice("zone-cache DNSSEC mode", mode, tuple(self.zone_cache_dnssec_values())),
        ]

    def get_zone_cache_dnssec_delete(self, zone: str) -> List[str]:
        return self._zone(zone) + ["options", "dnssec"]

    def get_zone_cache_max_zone_size(self, zone: str, size: str) -> List[str]:
        return self._zone(zone) + ["options", "max-zone-size", _n(size, "zone_cache_max_zone_size")]

    def get_zone_cache_max_zone_size_delete(self, zone: str) -> List[str]:
        return self._zone(zone) + ["options", "max-zone-size"]

    def get_zone_cache_refresh_interval(self, zone: str, interval: str) -> List[str]:
        return self._zone(zone) + [
            "options", "refresh", "interval", _n(interval, "zone_cache_refresh_interval"),
        ]

    def get_zone_cache_refresh_interval_delete(self, zone: str) -> List[str]:
        return self._zone(zone) + ["options", "refresh", "interval"]

    def get_zone_cache_refresh_on_reload(self, zone: str) -> List[str]:
        return self._zone(zone) + ["options", "refresh", "on-reload"]

    def get_zone_cache_retry_interval(self, zone: str, interval: str) -> List[str]:
        return self._zone(zone) + ["options", "retry-interval", _n(interval, "zone_cache_retry_interval")]

    def get_zone_cache_retry_interval_delete(self, zone: str) -> List[str]:
        return self._zone(zone) + ["options", "retry-interval"]

    def get_zone_cache_timeout(self, zone: str, timeout: str) -> List[str]:
        return self._zone(zone) + ["options", "timeout", _n(timeout, "zone_cache_timeout")]

    def get_zone_cache_timeout_delete(self, zone: str) -> List[str]:
        return self._zone(zone) + ["options", "timeout"]

    def get_zone_cache_zonemd(self, zone: str, mode: str) -> List[str]:
        return self._zone(zone) + [
            "options", "zonemd", choice("zone-cache ZONEMD mode", mode, tuple(self.zone_cache_zonemd_values())),
        ]

    def get_zone_cache_zonemd_delete(self, zone: str) -> List[str]:
        return self._zone(zone) + ["options", "zonemd"]
