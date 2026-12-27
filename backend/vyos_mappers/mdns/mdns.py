"""mDNS repeater command mapper.

``service mdns`` is the same on VyOS 1.4 and 1.5. One class holds the commands.

Config tree:
  service mdns
    repeater
      allow-service <name>          (multi)
      browse-domain <domain>        (multi)
      cache-entries <0-65535>       (0 turns caching off)
      disable                       (valueless)
      interface <name>              (multi)
      ip-version <ipv4|ipv6|both>
      vrrp-disable                  (valueless)
"""

import re
from typing import Any, Dict, List

from vyos_builders.value_checks import choice, fqdn, interface_name, padded_number

from ..base import BaseFeatureMapper

BASE = ["service", "mdns"]
REPEATER = BASE + ["repeater"]

# `allowed:` on both labs.
IP_VERSIONS = ("ipv4", "ipv6", "both")
# The lab `numeric --range` of cache-entries.
CACHE_ENTRIES = {"min": 0, "max": 65535}
# The lab regex of allow-service.
_SERVICE_NAME = re.compile(r"[-_.a-zA-Z0-9]+")


def _service_name(value: str) -> str:
    if not _SERVICE_NAME.fullmatch(value):
        raise ValueError("allow-service must contain only letters, digits, hyphens, underscores and dots")
    return value


class MdnsMapper(BaseFeatureMapper):
    """Mapper for service mdns. Identical on VyOS 1.4 and 1.5."""

    # ========================================================================
    # Allowed values (lab templates)
    # ========================================================================

    def ip_versions(self) -> List[str]:
        return list(IP_VERSIONS)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {"cache_entries": dict(CACHE_ENTRIES)}

    def defaults(self) -> Dict[str, str]:
        """Values the repeater applies to an unset leaf (not written to the tree)."""
        return {"cache_entries": "4096", "ip_version": "both"}

    # ========================================================================
    # Parse
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config

        return parse_config(self, full_config)

    # ========================================================================
    # Service
    # ========================================================================

    def get_mdns_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # Flags (valueless)
    # ========================================================================

    def get_disable(self) -> List[str]:
        return REPEATER + ["disable"]

    def get_vrrp_disable(self) -> List[str]:
        return REPEATER + ["vrrp-disable"]

    # ========================================================================
    # Interface (multi)
    # ========================================================================

    def get_interface(self, interface: str) -> List[str]:
        return REPEATER + ["interface", interface_name("interface", interface)]

    def get_interfaces_delete(self) -> List[str]:
        return REPEATER + ["interface"]

    # ========================================================================
    # Allowed services (multi)
    # ========================================================================

    def get_allow_service(self, service: str) -> List[str]:
        return REPEATER + ["allow-service", _service_name(service)]

    def get_allow_services_delete(self) -> List[str]:
        return REPEATER + ["allow-service"]

    # ========================================================================
    # Browse domains (multi)
    # ========================================================================

    def get_browse_domain(self, domain: str) -> List[str]:
        return REPEATER + ["browse-domain", fqdn("browse-domain", domain)]

    def get_browse_domains_delete(self) -> List[str]:
        return REPEATER + ["browse-domain"]

    # ========================================================================
    # Cache entries
    # ========================================================================

    def get_cache_entries(self, value: str) -> List[str]:
        return REPEATER + ["cache-entries", padded_number("cache-entries", value, CACHE_ENTRIES)]

    def get_cache_entries_delete(self) -> List[str]:
        return REPEATER + ["cache-entries"]

    # ========================================================================
    # IP version
    # ========================================================================

    def get_ip_version(self, value: str) -> List[str]:
        return REPEATER + ["ip-version", choice("ip-version", value, IP_VERSIONS)]

    def get_ip_version_delete(self) -> List[str]:
        return REPEATER + ["ip-version"]
