"""
Dummy Interface Command Mapper

Handles dummy (virtual) interface commands.
Dummy interfaces do not support physical properties like speed/duplex.
Command paths live here; the config walk is ``dummy_config_parse``.
"""

from typing import FrozenSet, List, Dict, Any
from ..base import BaseFeatureMapper

# The lab tag regex for `interfaces dummy <name>` (same on 1.4 and 1.5).
DUMMY_NAME_PATTERN = r"dum[0-9]+"


class DummyInterfaceMapper(BaseFeatureMapper):
    """Dummy interface mapper with all dummy interface operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_type = "dummy"

    def versioned_interface_nodes(self) -> FrozenSet[str]:
        """1.5-only dummy leaves this device has.

        MAC and netns live on the 1.5 subclass as path methods. Capabilities
        and builders read this set instead of the version string.
        """
        nodes = []
        if callable(getattr(self, "get_mac", None)):
            nodes.append("mac")
        if callable(getattr(self, "get_netns", None)):
            nodes.append("netns")
        return frozenset(nodes)

    def _require_interface_node(self, node: str) -> None:
        if node not in self.versioned_interface_nodes():
            raise ValueError(f"dummy {node} is not supported on this device")

    def address_allows_ipv6_network(self) -> bool:
        """1.4 validates ``address`` as ``ip-host``: an IPv6 address whose host
        bits are all zero below /127 is rejected. The 1.5 subclass accepts it."""
        return False

    # ========================================================================
    # Internal helpers
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface]

    # ========================================================================
    # Config Parsing (for READ operations)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .dummy_config_parse import parse_config as parse_dummy_config

        return parse_dummy_config(self, full_config)

    # ========================================================================
    # Command Path Methods (for WRITE operations)
    # ========================================================================

    def get_interface(self, interface: str) -> List[str]:
        return self._base(interface)

    def get_description(self, interface: str, description: str) -> List[str]:
        return self._base(interface) + ["description", description]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]

    def get_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["address", address]

    def get_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["address"]

    def get_mtu(self, interface: str, mtu: str) -> List[str]:
        return self._base(interface) + ["mtu", mtu]

    def get_mtu_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mtu"]

    def get_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_vrf(self, interface: str, vrf: str) -> List[str]:
        return self._base(interface) + ["vrf", vrf]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    # --- IP settings ---
    def get_ip_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-forwarding"]

    def get_ip_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation", mode]

    def get_ip_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation"]

    # --- IPv6 settings ---
    def get_ipv6_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "disable-forwarding"]

    def get_ipv6_address_eui64(self, interface: str, prefix: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64", prefix]

    def get_ipv6_address_eui64_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64"]

    def get_ipv6_address_no_default_link_local(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "no-default-link-local"]

    # --- Mirror ---
    def get_mirror_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror"]

    def get_mirror_ingress(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress", destination]

    def get_mirror_ingress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress"]

    def get_mirror_egress(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress", destination]

    def get_mirror_egress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress"]

    # --- Redirect ---
    def get_redirect(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["redirect", destination]

    def get_redirect_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["redirect"]
