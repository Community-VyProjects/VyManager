"""DNS Dynamic Service Command Mapper.

service dns dynamic has the same leaves on VyOS 1.4 and 1.5. This class holds
the commands and the 1.4 values; the 1.5 subclass overrides the values that
differ (the protocol list and the password length).
"""
from typing import Any, Dict, List

from vyos_builders.value_checks import interface_name, prefix_list_name

from ..base import BaseFeatureMapper

BASE = ["service", "dns", "dynamic"]

# `name <tag> protocol` allowed: completion output on the 1.4 lab.
PROTOCOL_VALUES = [
    "1984",
    "changeip",
    "cloudflare",
    "digitalocean",
    "dinahosting",
    "dnsexit2",
    "dnsmadeeasy",
    "domeneshop",
    "dondominio",
    "dslreports1",
    "duckdns",
    "dyndns1",
    "dyndns2",
    "easydns",
    "enom",
    "freedns",
    "freemyip",
    "gandi",
    "godaddy",
    "googledomains",
    "hetzner",
    "infomaniak",
    "keysystems",
    "mythicdyn",
    "namecheap",
    "nfsn",
    "njalla",
    "noip",
    "nsupdate",
    "ovh",
    "regfishde",
    "sitelutions",
    "woima",
    "yandex",
    "zoneedit1",
]

# `name <tag> ip-version` allowed: on both labs.
IP_VERSION_VALUES = ["ipv4", "ipv6", "both"]

# Numeric bounds from the lab val_help (both labs), in seconds.
RANGES: Dict[str, Dict[str, int]] = {
    "interval": {"min": 60, "max": 3600},
    "ttl": {"min": 0, "max": 2147483647},
    "expiry_time": {"min": 300, "max": 2160000},
    "wait_time": {"min": 60, "max": 86400},
}


class DNSDynamicMapper(BaseFeatureMapper):
    """Mapper for service dns dynamic (VyOS 1.4 values)."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_dns_dynamic_config

        return parse_dns_dynamic_config(self, full_config)

    # ========================================================================
    # Allowed values
    # ========================================================================

    def protocol_values(self) -> List[str]:
        """The protocols the lab `allowed:` completion lists."""
        return list(PROTOCOL_VALUES)

    def ip_version_values(self) -> List[str]:
        return list(IP_VERSION_VALUES)

    def password_max_length(self) -> int:
        """`name <tag> password` length limit."""
        return 128

    def vrf_keywords(self) -> List[str]:
        """What ``vrf`` takes beside a VRF name."""
        return ["default"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def defaults(self) -> Dict[str, int]:
        """The value the device uses while the leaf is unset."""
        return {"interval": 300}

    # ========================================================================
    # Global settings
    # ========================================================================

    def get_dynamic_delete(self) -> List[str]:
        return BASE[:]

    def get_interval(self, value: str) -> List[str]:
        return BASE + ["interval", value]

    def get_interval_delete(self) -> List[str]:
        return BASE + ["interval"]

    def get_vrf(self, name: str) -> List[str]:
        return BASE + ["vrf", name]

    def get_vrf_delete(self) -> List[str]:
        return BASE + ["vrf"]

    # ========================================================================
    # Named Dynamic DNS entries (tagged: name/<name>/...)
    # ========================================================================

    @staticmethod
    def _name(name: str) -> List[str]:
        # The lab tag regex of `name` is the prefix-list name one (1.4 and 1.5).
        return BASE + ["name", prefix_list_name("name", name)]

    def get_name_delete(self, name: str) -> List[str]:
        return self._name(name)

    def get_name_protocol(self, name: str, protocol: str) -> List[str]:
        return self._name(name) + ["protocol", protocol]

    def get_name_protocol_delete(self, name: str) -> List[str]:
        return self._name(name) + ["protocol"]

    def get_name_server(self, name: str, server: str) -> List[str]:
        return self._name(name) + ["server", server]

    def get_name_server_delete(self, name: str) -> List[str]:
        return self._name(name) + ["server"]

    def get_name_username(self, name: str, username: str) -> List[str]:
        return self._name(name) + ["username", username]

    def get_name_username_delete(self, name: str) -> List[str]:
        return self._name(name) + ["username"]

    def get_name_password(self, name: str, password: str) -> List[str]:
        return self._name(name) + ["password", password]

    def get_name_password_delete(self, name: str) -> List[str]:
        return self._name(name) + ["password"]

    def get_name_hostname(self, name: str, hostname: str) -> List[str]:
        """One `host-name` value (multi); the set and the per-value delete share it."""
        return self._name(name) + ["host-name", hostname]

    def get_name_hostnames_delete(self, name: str) -> List[str]:
        return self._name(name) + ["host-name"]

    def get_name_ip_version(self, name: str, version: str) -> List[str]:
        return self._name(name) + ["ip-version", version]

    def get_name_ip_version_delete(self, name: str) -> List[str]:
        return self._name(name) + ["ip-version"]

    def get_name_address_interface(self, name: str, iface: str) -> List[str]:
        return self._name(name) + ["address", "interface", interface_name("address interface", iface)]

    def get_name_address_interface_delete(self, name: str) -> List[str]:
        return self._name(name) + ["address", "interface"]

    def get_name_address_web(self, name: str) -> List[str]:
        """The `address web` node: set bare (ddclient's default lookup) or deleted whole."""
        return self._name(name) + ["address", "web"]

    def get_name_address_web_url(self, name: str, url: str) -> List[str]:
        return self._name(name) + ["address", "web", "url", url]

    def get_name_address_web_url_delete(self, name: str) -> List[str]:
        return self._name(name) + ["address", "web", "url"]

    def get_name_address_web_skip(self, name: str, skip: str) -> List[str]:
        return self._name(name) + ["address", "web", "skip", skip]

    def get_name_address_web_skip_delete(self, name: str) -> List[str]:
        return self._name(name) + ["address", "web", "skip"]

    def get_name_description(self, name: str, description: str) -> List[str]:
        return self._name(name) + ["description", description]

    def get_name_description_delete(self, name: str) -> List[str]:
        return self._name(name) + ["description"]

    def get_name_ttl(self, name: str, ttl: str) -> List[str]:
        return self._name(name) + ["ttl", ttl]

    def get_name_ttl_delete(self, name: str) -> List[str]:
        return self._name(name) + ["ttl"]

    def get_name_key(self, name: str, key: str) -> List[str]:
        return self._name(name) + ["key", key]

    def get_name_key_delete(self, name: str) -> List[str]:
        return self._name(name) + ["key"]

    def get_name_expiry_time(self, name: str, value: str) -> List[str]:
        return self._name(name) + ["expiry-time", value]

    def get_name_expiry_time_delete(self, name: str) -> List[str]:
        return self._name(name) + ["expiry-time"]

    def get_name_wait_time(self, name: str, value: str) -> List[str]:
        return self._name(name) + ["wait-time", value]

    def get_name_wait_time_delete(self, name: str) -> List[str]:
        return self._name(name) + ["wait-time"]

    def get_name_zone(self, name: str, zone: str) -> List[str]:
        return self._name(name) + ["zone", zone]

    def get_name_zone_delete(self, name: str) -> List[str]:
        return self._name(name) + ["zone"]
