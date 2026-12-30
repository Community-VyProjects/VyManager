"""
Firewall Groups Command Mapper

Path methods for the group types both labs have. ``remote-group`` exists
only on 1.5; its path methods live on the 1.5 subclass in
``groups_versions/v1_5.py``.
"""

from typing import Any, Dict, FrozenSet, List, Mapping, Tuple

from vyos_builders.value_checks import interface_names

from ..base import BaseFeatureMapper


# Lab tag syntax of a group name, without its ``+``: `set` takes one, but the
# commit fails on both labs (nftables has no such set name).
GROUP_NAME_PATTERN = r"[-_a-zA-Z0-9][-_.a-zA-Z0-9]*"
_OTHER_NAME_PATTERNS = {
    "domain-group": r"[a-zA-Z_][-_.a-zA-Z0-9]*",
    "dynamic-ipv6-address-group": r"[a-zA-Z0-9][-_.a-zA-Z0-9]*",
}

# Group types both labs have. The two dynamic ones are the ``address-group``
# and ``ipv6-address-group`` nodes under ``dynamic-group``.
_GROUP_TYPES = frozenset({
    "address-group",
    "ipv6-address-group",
    "network-group",
    "ipv6-network-group",
    "port-group",
    "interface-group",
    "mac-group",
    "domain-group",
    "dynamic-address-group",
    "dynamic-ipv6-address-group",
})


class FirewallGroupsMapper(BaseFeatureMapper):
    """Firewall groups mapper for the group types both labs have."""

    # ========================================================================
    # Core
    # ========================================================================

    # Version-only group type -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "remote-group": (
            "get_remote_group",
            "get_remote_group_description",
            "get_remote_group_description_path",
            "get_remote_group_url",
            "get_remote_group_url_path",
            "get_remote_group_interval",
            "get_remote_group_interval_path",
        ),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """Group type nodes only one VyOS version has.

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
            raise ValueError(f"firewall group {node} is not supported on this device")

    def supported_group_types(self) -> FrozenSet[str]:
        """Group types this device has."""
        return _GROUP_TYPES | self.versioned_nodes()

    def name_pattern(self, group_type: str) -> str:
        """The names this group type commits with."""
        return _OTHER_NAME_PATTERNS.get(group_type, GROUP_NAME_PATTERN)

    def interface_patterns(self) -> bool:
        """Whether an interface group member may be a pattern such as ``eth*``.

        1.4 has no validator on the leaf; 1.5 takes interface names only.
        """
        return True

    def ranges(self) -> Dict[str, Mapping[str, int]]:
        """Bounds of the numeric leaves this device has."""
        return {}

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .groups_config_parse import parse_config as parse_groups_config

        return parse_groups_config(self, full_config)

    # ========================================================================
    # Address Group Operations (IPv4)
    # ========================================================================

    def get_address_group(self, group_name: str) -> List[str]:
        """Get command path for creating address group."""
        return ["firewall", "group", "address-group", group_name]

    def get_address_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting address group description."""
        return ["firewall", "group", "address-group", group_name, "description", description]

    def get_address_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for address group description (for deletion)."""
        return ["firewall", "group", "address-group", group_name, "description"]

    def get_address_group_address(self, group_name: str, address: str) -> List[str]:
        """Get command path for adding address to group."""
        return ["firewall", "group", "address-group", group_name, "address", address]

    def get_address_group_include(self, group_name: str, include_group: str) -> List[str]:
        """Get command path for including another address group."""
        return ["firewall", "group", "address-group", group_name, "include", include_group]

    # ========================================================================
    # IPv6 Address Group Operations
    # ========================================================================

    def get_ipv6_address_group(self, group_name: str) -> List[str]:
        """Get command path for creating IPv6 address group."""
        return ["firewall", "group", "ipv6-address-group", group_name]

    def get_ipv6_address_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting IPv6 address group description."""
        return ["firewall", "group", "ipv6-address-group", group_name, "description", description]

    def get_ipv6_address_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for IPv6 address group description (for deletion)."""
        return ["firewall", "group", "ipv6-address-group", group_name, "description"]

    def get_ipv6_address_group_address(self, group_name: str, address: str) -> List[str]:
        """Get command path for adding IPv6 address to group."""
        return ["firewall", "group", "ipv6-address-group", group_name, "address", address]

    def get_ipv6_address_group_include(self, group_name: str, include_group: str) -> List[str]:
        """Get command path for including another IPv6 address group."""
        return ["firewall", "group", "ipv6-address-group", group_name, "include", include_group]

    # ========================================================================
    # Network Group Operations (IPv4)
    # ========================================================================

    def get_network_group(self, group_name: str) -> List[str]:
        """Get command path for creating network group."""
        return ["firewall", "group", "network-group", group_name]

    def get_network_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting network group description."""
        return ["firewall", "group", "network-group", group_name, "description", description]

    def get_network_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for network group description (for deletion)."""
        return ["firewall", "group", "network-group", group_name, "description"]

    def get_network_group_network(self, group_name: str, network: str) -> List[str]:
        """Get command path for adding network to group."""
        return ["firewall", "group", "network-group", group_name, "network", network]

    def get_network_group_include(self, group_name: str, include_group: str) -> List[str]:
        """Get command path for including another network group."""
        return ["firewall", "group", "network-group", group_name, "include", include_group]

    # ========================================================================
    # IPv6 Network Group Operations
    # ========================================================================

    def get_ipv6_network_group(self, group_name: str) -> List[str]:
        """Get command path for creating IPv6 network group."""
        return ["firewall", "group", "ipv6-network-group", group_name]

    def get_ipv6_network_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting IPv6 network group description."""
        return ["firewall", "group", "ipv6-network-group", group_name, "description", description]

    def get_ipv6_network_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for IPv6 network group description (for deletion)."""
        return ["firewall", "group", "ipv6-network-group", group_name, "description"]

    def get_ipv6_network_group_network(self, group_name: str, network: str) -> List[str]:
        """Get command path for adding IPv6 network to group."""
        return ["firewall", "group", "ipv6-network-group", group_name, "network", network]

    def get_ipv6_network_group_include(self, group_name: str, include_group: str) -> List[str]:
        """Get command path for including another IPv6 network group."""
        return ["firewall", "group", "ipv6-network-group", group_name, "include", include_group]

    # ========================================================================
    # Port Group Operations
    # ========================================================================

    def get_port_group(self, group_name: str) -> List[str]:
        """Get command path for creating port group."""
        return ["firewall", "group", "port-group", group_name]

    def get_port_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting port group description."""
        return ["firewall", "group", "port-group", group_name, "description", description]

    def get_port_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for port group description (for deletion)."""
        return ["firewall", "group", "port-group", group_name, "description"]

    def get_port_group_port(self, group_name: str, port: str) -> List[str]:
        """Get command path for adding port to group."""
        return ["firewall", "group", "port-group", group_name, "port", port]

    def get_port_group_include(self, group_name: str, include_group: str) -> List[str]:
        """Get command path for including another port group."""
        return ["firewall", "group", "port-group", group_name, "include", include_group]

    # ========================================================================
    # Interface Group Operations
    # ========================================================================

    def get_interface_group(self, group_name: str) -> List[str]:
        """Get command path for creating interface group."""
        return ["firewall", "group", "interface-group", group_name]

    def get_interface_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting interface group description."""
        return ["firewall", "group", "interface-group", group_name, "description", description]

    def get_interface_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for interface group description (for deletion)."""
        return ["firewall", "group", "interface-group", group_name, "description"]

    def get_interface_group_interface(self, group_name: str, interface: str) -> List[str]:
        """Get command path for adding interface to group."""
        return ["firewall", "group", "interface-group", group_name, "interface", interface_names("interface", interface)]

    def get_interface_group_include(self, group_name: str, include_group: str) -> List[str]:
        """Get command path for including another interface group."""
        return ["firewall", "group", "interface-group", group_name, "include", include_group]

    # ========================================================================
    # MAC Group Operations
    # ========================================================================

    def get_mac_group(self, group_name: str) -> List[str]:
        """Get command path for creating MAC group."""
        return ["firewall", "group", "mac-group", group_name]

    def get_mac_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting MAC group description."""
        return ["firewall", "group", "mac-group", group_name, "description", description]

    def get_mac_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for MAC group description (for deletion)."""
        return ["firewall", "group", "mac-group", group_name, "description"]

    def get_mac_group_mac(self, group_name: str, mac: str) -> List[str]:
        """Get command path for adding MAC address to group."""
        return ["firewall", "group", "mac-group", group_name, "mac-address", mac]

    def get_mac_group_include(self, group_name: str, include_group: str) -> List[str]:
        """Get command path for including another MAC group."""
        return ["firewall", "group", "mac-group", group_name, "include", include_group]

    # ========================================================================
    # Domain Group Operations
    # ========================================================================

    def get_domain_group(self, group_name: str) -> List[str]:
        """Get command path for creating a domain group."""
        return ["firewall", "group", "domain-group", group_name]

    def get_domain_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting a domain group description."""
        return ["firewall", "group", "domain-group", group_name, "description", description]

    def get_domain_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for a domain group description (for deletion)."""
        return ["firewall", "group", "domain-group", group_name, "description"]

    def get_domain_group_address(self, group_name: str, address: str) -> List[str]:
        """Get command path for adding a domain to a group."""
        return ["firewall", "group", "domain-group", group_name, "address", address]

    # ========================================================================
    # Dynamic Address Group Operations (IPv4)
    # ========================================================================

    def get_dynamic_address_group(self, group_name: str) -> List[str]:
        """Get command path for a dynamic address group."""
        return ["firewall", "group", "dynamic-group", "address-group", group_name]

    def get_dynamic_address_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting a dynamic address group description."""
        return ["firewall", "group", "dynamic-group", "address-group", group_name, "description", description]

    def get_dynamic_address_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for a dynamic address group description (for deletion)."""
        return ["firewall", "group", "dynamic-group", "address-group", group_name, "description"]

    # ========================================================================
    # Dynamic IPv6 Address Group Operations
    # ========================================================================

    def get_dynamic_ipv6_address_group(self, group_name: str) -> List[str]:
        """Get command path for a dynamic IPv6 address group."""
        return ["firewall", "group", "dynamic-group", "ipv6-address-group", group_name]

    def get_dynamic_ipv6_address_group_description(self, group_name: str, description: str) -> List[str]:
        """Get command path for setting a dynamic IPv6 address group description."""
        return ["firewall", "group", "dynamic-group", "ipv6-address-group", group_name, "description", description]

    def get_dynamic_ipv6_address_group_description_path(self, group_name: str) -> List[str]:
        """Get command path for a dynamic IPv6 address group description (for deletion)."""
        return ["firewall", "group", "dynamic-group", "ipv6-address-group", group_name, "description"]
