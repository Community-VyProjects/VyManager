"""
Firewall Groups Batch Builder

Provides all firewall group batch operations following the standard pattern.
"""

import re
from typing import Any, Dict, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.groups import FirewallGroupsMapper
from vyos_mappers.firewall.groups_config_parse import has_masked_credentials
from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import (
    address_or_range,
    fqdn,
    http_url,
    mac_address,
    port_or_range,
    prefix,
    seconds_or_units,
    word,
)
from vyos_builders.value_checks import description as _description


# (capability key, group type, description, member type, member op suffix, has include)
_GROUP_TYPES = (
    ("address_group", "address-group", "IPv4 address group", "address", "address", True),
    ("ipv6_address_group", "ipv6-address-group", "IPv6 address group", "address", "address", True),
    ("network_group", "network-group", "IPv4 network group", "network", "network", True),
    ("ipv6_network_group", "ipv6-network-group", "IPv6 network group", "network", "network", True),
    ("port_group", "port-group", "Port group (TCP/UDP ports)", "port", "port", True),
    ("interface_group", "interface-group", "Interface group", "interface", "interface", True),
    ("mac_group", "mac-group", "MAC address group", "mac", "mac", True),
    ("domain_group", "domain-group", "Domain name group", "domain", "address", False),
    ("remote_group", "remote-group", "Remote address group", "url", "url", False),
    ("dynamic_address_group", "dynamic-address-group", "Dynamic IPv4 address group", None, None, False),
    ("dynamic_ipv6_address_group", "dynamic-ipv6-address-group", "Dynamic IPv6 address group", None, None, False),
)


def _url(value: str) -> str:
    if has_masked_credentials(value):
        raise ValueError("url holds the masked credentials; give the real ones")
    return http_url("url", value)


class FirewallGroupsBatchBuilder(BatchBuilder):
    """Complete batch builder for firewall group operations"""

    def __init__(self, version: str):
        """Initialize firewall groups batch builder."""
        super().__init__(version)

        self.mapper_key = "firewall_groups"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    # ========================================================================
    # Core Batch Operations
    # ========================================================================

    def _m(self) -> FirewallGroupsMapper:
        return cast(FirewallGroupsMapper, self.mappers[self.mapper_key])

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a group type only one VyOS version has; ValueError elsewhere."""
        mapper = self._m()
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    def _name(self, group_type: str, name: str) -> str:
        """A name this group type commits with."""
        if not re.fullmatch(self._m().name_pattern(group_type), name):
            raise ValueError(f"'{name}' is not a valid {group_type} name")
        return name

    def _included(self, group_type: str, group_name: str, include_group: str) -> str:
        """An included group's name; the device refuses a group that includes itself."""
        if include_group == group_name:
            raise ValueError(f"{group_type} {group_name} cannot include itself")
        return self._name(group_type, include_group)

    def _interface(self, value: str) -> str:
        """An interface name or, on 1.4, a pattern (``eth*``). A leading ``!`` fails the commit."""
        word("interface", value)
        if value.startswith("!") or ("*" in value and not self._m().interface_patterns()):
            raise ValueError(f"interface {value} is not an interface name this version takes")
        return value

    def clear(self) -> None:
        """Clear all operations from the batch."""
        self._operations = []

    def operation_count(self) -> int:
        """Get the number of operations in the batch."""
        return len(self._operations)

    # ========================================================================
    # Address Group Operations (IPv4)
    # ========================================================================

    def set_address_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create address group."""
        path = self._m().get_address_group(self._name("address-group", group_name))
        return self.add_set(path)

    def delete_address_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete address group."""
        path = self._m().get_address_group(group_name)
        return self.add_delete(path)

    def set_address_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set address group description."""
        path = self._m().get_address_group_description(
            self._name("address-group", group_name), _description(description)
        )
        return self.add_set(path)

    def delete_address_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete address group description."""
        path = self._m().get_address_group_description_path(group_name)
        return self.add_delete(path)

    def set_address_group_address(
        self, group_name: str, address: str
    ) -> "FirewallGroupsBatchBuilder":
        """Add address to address group."""
        path = self._m().get_address_group_address(
            self._name("address-group", group_name), address_or_range("address", address, "ipv4")
        )
        return self.add_set(path)

    def delete_address_group_address(
        self, group_name: str, address: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove address from address group."""
        path = self._m().get_address_group_address(group_name, address)
        return self.add_delete(path)

    def set_address_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Include another address group."""
        path = self._m().get_address_group_include(
            self._name("address-group", group_name), self._included("address-group", group_name, include_group)
        )
        return self.add_set(path)

    def delete_address_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove included address group."""
        path = self._m().get_address_group_include(group_name, include_group)
        return self.add_delete(path)

    # ========================================================================
    # IPv6 Address Group Operations
    # ========================================================================

    def set_ipv6_address_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create IPv6 address group."""
        path = self._m().get_ipv6_address_group(self._name("ipv6-address-group", group_name))
        return self.add_set(path)

    def delete_ipv6_address_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete IPv6 address group."""
        path = self._m().get_ipv6_address_group(group_name)
        return self.add_delete(path)

    def set_ipv6_address_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set IPv6 address group description."""
        path = self._m().get_ipv6_address_group_description(
            self._name("ipv6-address-group", group_name), _description(description)
        )
        return self.add_set(path)

    def delete_ipv6_address_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete IPv6 address group description."""
        path = self._m().get_ipv6_address_group_description_path(
            group_name
        )
        return self.add_delete(path)

    def set_ipv6_address_group_address(
        self, group_name: str, address: str
    ) -> "FirewallGroupsBatchBuilder":
        """Add address to IPv6 address group."""
        path = self._m().get_ipv6_address_group_address(
            self._name("ipv6-address-group", group_name), address_or_range("address", address, "ipv6")
        )
        return self.add_set(path)

    def delete_ipv6_address_group_address(
        self, group_name: str, address: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove address from IPv6 address group."""
        path = self._m().get_ipv6_address_group_address(
            group_name, address
        )
        return self.add_delete(path)

    def set_ipv6_address_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Include another IPv6 address group."""
        path = self._m().get_ipv6_address_group_include(
            self._name("ipv6-address-group", group_name),
            self._included("ipv6-address-group", group_name, include_group),
        )
        return self.add_set(path)

    def delete_ipv6_address_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove included IPv6 address group."""
        path = self._m().get_ipv6_address_group_include(group_name, include_group)
        return self.add_delete(path)

    # ========================================================================
    # Network Group Operations (IPv4)
    # ========================================================================

    def set_network_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create network group."""
        path = self._m().get_network_group(self._name("network-group", group_name))
        return self.add_set(path)

    def delete_network_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete network group."""
        path = self._m().get_network_group(group_name)
        return self.add_delete(path)

    def set_network_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set network group description."""
        path = self._m().get_network_group_description(
            self._name("network-group", group_name), _description(description)
        )
        return self.add_set(path)

    def delete_network_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete network group description."""
        path = self._m().get_network_group_description_path(group_name)
        return self.add_delete(path)

    def set_network_group_network(
        self, group_name: str, network: str
    ) -> "FirewallGroupsBatchBuilder":
        """Add network to network group."""
        path = self._m().get_network_group_network(
            self._name("network-group", group_name), prefix("network", network, "ipv4")
        )
        return self.add_set(path)

    def delete_network_group_network(
        self, group_name: str, network: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove network from network group."""
        path = self._m().get_network_group_network(group_name, network)
        return self.add_delete(path)

    def set_network_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Include another network group."""
        path = self._m().get_network_group_include(
            self._name("network-group", group_name), self._included("network-group", group_name, include_group)
        )
        return self.add_set(path)

    def delete_network_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove included network group."""
        path = self._m().get_network_group_include(group_name, include_group)
        return self.add_delete(path)

    # ========================================================================
    # IPv6 Network Group Operations
    # ========================================================================

    def set_ipv6_network_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create IPv6 network group."""
        path = self._m().get_ipv6_network_group(self._name("ipv6-network-group", group_name))
        return self.add_set(path)

    def delete_ipv6_network_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete IPv6 network group."""
        path = self._m().get_ipv6_network_group(group_name)
        return self.add_delete(path)

    def set_ipv6_network_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set IPv6 network group description."""
        path = self._m().get_ipv6_network_group_description(
            self._name("ipv6-network-group", group_name), _description(description)
        )
        return self.add_set(path)

    def delete_ipv6_network_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete IPv6 network group description."""
        path = self._m().get_ipv6_network_group_description_path(
            group_name
        )
        return self.add_delete(path)

    def set_ipv6_network_group_network(
        self, group_name: str, network: str
    ) -> "FirewallGroupsBatchBuilder":
        """Add network to IPv6 network group."""
        path = self._m().get_ipv6_network_group_network(
            self._name("ipv6-network-group", group_name), prefix("network", network, "ipv6")
        )
        return self.add_set(path)

    def delete_ipv6_network_group_network(
        self, group_name: str, network: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove network from IPv6 network group."""
        path = self._m().get_ipv6_network_group_network(
            group_name, network
        )
        return self.add_delete(path)

    def set_ipv6_network_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Include another IPv6 network group."""
        path = self._m().get_ipv6_network_group_include(
            self._name("ipv6-network-group", group_name),
            self._included("ipv6-network-group", group_name, include_group),
        )
        return self.add_set(path)

    def delete_ipv6_network_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove included IPv6 network group."""
        path = self._m().get_ipv6_network_group_include(group_name, include_group)
        return self.add_delete(path)

    # ========================================================================
    # Port Group Operations
    # ========================================================================

    def set_port_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create port group."""
        path = self._m().get_port_group(self._name("port-group", group_name))
        return self.add_set(path)

    def delete_port_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete port group."""
        path = self._m().get_port_group(group_name)
        return self.add_delete(path)

    def set_port_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set port group description."""
        path = self._m().get_port_group_description(self._name("port-group", group_name), _description(description))
        return self.add_set(path)

    def delete_port_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete port group description."""
        path = self._m().get_port_group_description_path(group_name)
        return self.add_delete(path)

    def set_port_group_port(
        self, group_name: str, port: str
    ) -> "FirewallGroupsBatchBuilder":
        """Add port to port group."""
        path = self._m().get_port_group_port(self._name("port-group", group_name), port_or_range("port", port))
        return self.add_set(path)

    def delete_port_group_port(
        self, group_name: str, port: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove port from port group."""
        path = self._m().get_port_group_port(group_name, port)
        return self.add_delete(path)

    def set_port_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Include another port group."""
        path = self._m().get_port_group_include(
            self._name("port-group", group_name), self._included("port-group", group_name, include_group)
        )
        return self.add_set(path)

    def delete_port_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove included port group."""
        path = self._m().get_port_group_include(group_name, include_group)
        return self.add_delete(path)

    # ========================================================================
    # Interface Group Operations
    # ========================================================================

    def set_interface_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create interface group."""
        path = self._m().get_interface_group(self._name("interface-group", group_name))
        return self.add_set(path)

    def delete_interface_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete interface group."""
        path = self._m().get_interface_group(group_name)
        return self.add_delete(path)

    def set_interface_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set interface group description."""
        path = self._m().get_interface_group_description(
            self._name("interface-group", group_name), _description(description)
        )
        return self.add_set(path)

    def delete_interface_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete interface group description."""
        path = self._m().get_interface_group_description_path(
            group_name
        )
        return self.add_delete(path)

    def set_interface_group_interface(
        self, group_name: str, interface: str
    ) -> "FirewallGroupsBatchBuilder":
        """Add interface to interface group."""
        path = self._m().get_interface_group_interface(
            self._name("interface-group", group_name), self._interface(interface)
        )
        return self.add_set(path)

    def delete_interface_group_interface(
        self, group_name: str, interface: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove interface from interface group."""
        path = self._m().get_interface_group_interface(
            group_name, interface
        )
        return self.add_delete(path)

    def set_interface_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Include another interface group."""
        path = self._m().get_interface_group_include(
            self._name("interface-group", group_name), self._included("interface-group", group_name, include_group)
        )
        return self.add_set(path)

    def delete_interface_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove included interface group."""
        path = self._m().get_interface_group_include(group_name, include_group)
        return self.add_delete(path)

    # ========================================================================
    # MAC Group Operations
    # ========================================================================

    def set_mac_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create MAC group."""
        path = self._m().get_mac_group(self._name("mac-group", group_name))
        return self.add_set(path)

    def delete_mac_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete MAC group."""
        path = self._m().get_mac_group(group_name)
        return self.add_delete(path)

    def set_mac_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set MAC group description."""
        path = self._m().get_mac_group_description(self._name("mac-group", group_name), _description(description))
        return self.add_set(path)

    def delete_mac_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete MAC group description."""
        path = self._m().get_mac_group_description_path(group_name)
        return self.add_delete(path)

    def set_mac_group_mac(
        self, group_name: str, mac: str
    ) -> "FirewallGroupsBatchBuilder":
        """Add MAC address to MAC group."""
        path = self._m().get_mac_group_mac(self._name("mac-group", group_name), mac_address("MAC address", mac))
        return self.add_set(path)

    def delete_mac_group_mac(
        self, group_name: str, mac: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove MAC address from MAC group."""
        path = self._m().get_mac_group_mac(group_name, mac)
        return self.add_delete(path)

    def set_mac_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Include another MAC group."""
        path = self._m().get_mac_group_include(
            self._name("mac-group", group_name), self._included("mac-group", group_name, include_group)
        )
        return self.add_set(path)

    def delete_mac_group_include(
        self, group_name: str, include_group: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove included MAC group."""
        path = self._m().get_mac_group_include(group_name, include_group)
        return self.add_delete(path)

    # ========================================================================
    # Domain Group Operations
    # ========================================================================

    def set_domain_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create a domain group."""
        path = self._m().get_domain_group(self._name("domain-group", group_name))
        return self.add_set(path)

    def delete_domain_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete a domain group."""
        path = self._m().get_domain_group(group_name)
        return self.add_delete(path)

    def set_domain_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set a domain group description."""
        path = self._m().get_domain_group_description(self._name("domain-group", group_name), _description(description))
        return self.add_set(path)

    def delete_domain_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete a domain group description."""
        path = self._m().get_domain_group_description_path(group_name)
        return self.add_delete(path)

    def set_domain_group_address(
        self, group_name: str, address: str
    ) -> "FirewallGroupsBatchBuilder":
        """Add a domain to a domain group."""
        path = self._m().get_domain_group_address(self._name("domain-group", group_name), fqdn("domain", address))
        return self.add_set(path)

    def delete_domain_group_address(
        self, group_name: str, address: str
    ) -> "FirewallGroupsBatchBuilder":
        """Remove a domain from a domain group."""
        path = self._m().get_domain_group_address(group_name, address)
        return self.add_delete(path)

    # ========================================================================
    # Dynamic Address Group Operations (IPv4)
    # ========================================================================

    def set_dynamic_address_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create a dynamic address group, which firewall rules fill."""
        path = self._m().get_dynamic_address_group(self._name("dynamic-address-group", group_name))
        return self.add_set(path)

    def delete_dynamic_address_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete a dynamic address group."""
        path = self._m().get_dynamic_address_group(group_name)
        return self.add_delete(path)

    def set_dynamic_address_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set a dynamic address group description."""
        path = self._m().get_dynamic_address_group_description(
            self._name("dynamic-address-group", group_name), _description(description)
        )
        return self.add_set(path)

    def delete_dynamic_address_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete a dynamic address group description."""
        path = self._m().get_dynamic_address_group_description_path(group_name)
        return self.add_delete(path)

    # ========================================================================
    # Dynamic IPv6 Address Group Operations
    # ========================================================================

    def set_dynamic_ipv6_address_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create a dynamic IPv6 address group, which firewall rules fill."""
        path = self._m().get_dynamic_ipv6_address_group(self._name("dynamic-ipv6-address-group", group_name))
        return self.add_set(path)

    def delete_dynamic_ipv6_address_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete a dynamic IPv6 address group."""
        path = self._m().get_dynamic_ipv6_address_group(group_name)
        return self.add_delete(path)

    def set_dynamic_ipv6_address_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set a dynamic IPv6 address group description."""
        path = self._m().get_dynamic_ipv6_address_group_description(
            self._name("dynamic-ipv6-address-group", group_name), _description(description)
        )
        return self.add_set(path)

    def delete_dynamic_ipv6_address_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete a dynamic IPv6 address group description."""
        path = self._m().get_dynamic_ipv6_address_group_description_path(group_name)
        return self.add_delete(path)

    # ========================================================================
    # Remote Group Operations (1.5 only)
    # ========================================================================

    def set_remote_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Create a remote group."""
        path = self._versioned_path("remote-group", "get_remote_group", self._name("remote-group", group_name))
        return self.add_set(path)

    def delete_remote_group(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete a remote group."""
        path = self._versioned_path("remote-group", "get_remote_group", group_name)
        return self.add_delete(path)

    def set_remote_group_description(
        self, group_name: str, description: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set a remote group description."""
        path = self._versioned_path(
            "remote-group",
            "get_remote_group_description",
            self._name("remote-group", group_name),
            _description(description),
        )
        return self.add_set(path)

    def delete_remote_group_description(
        self, group_name: str
    ) -> "FirewallGroupsBatchBuilder":
        """Delete a remote group description."""
        path = self._versioned_path(
            "remote-group", "get_remote_group_description_path", group_name
        )
        return self.add_delete(path)

    def set_remote_group_url(
        self, group_name: str, url: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set a remote group URL."""
        path = self._versioned_path(
            "remote-group", "get_remote_group_url", self._name("remote-group", group_name), _url(url)
        )
        return self.add_set(path)

    def delete_remote_group_url(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete a remote group URL."""
        path = self._versioned_path("remote-group", "get_remote_group_url_path", group_name)
        return self.add_delete(path)

    def set_remote_group_interval(
        self, group_name: str, interval: str
    ) -> "FirewallGroupsBatchBuilder":
        """Set how often a remote group is fetched, in seconds or with time units (4h)."""
        path = self._versioned_path(
            "remote-group", "get_remote_group_interval", self._name("remote-group", group_name), interval
        )
        seconds_or_units("interval", interval, self._m().ranges()["remote_group_interval"])
        return self.add_set(path)

    def delete_remote_group_interval(self, group_name: str) -> "FirewallGroupsBatchBuilder":
        """Delete a remote group update interval, back to the global resolver interval."""
        path = self._versioned_path("remote-group", "get_remote_group_interval_path", group_name)
        return self.add_delete(path)

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """Group type flags and batch ops, read from the mapper allowlist."""
        mapper = self._m()
        types = mapper.supported_group_types()

        ranges = mapper.ranges()
        group_types: Dict[str, Dict[str, Any]] = {}
        operations: Dict[str, List[str]] = {}
        for key, node, description, member_type, member_suffix, has_include in _GROUP_TYPES:
            group_types[key] = {
                "supported": node in types,
                "description": description,
                "member_type": member_type,
                "include": has_include,
                "name_pattern": mapper.name_pattern(node),
            }
            if node not in types:
                continue
            leaves = [key, f"{key}_description"]
            if member_suffix:
                leaves.append(f"{key}_{member_suffix}")
            if has_include:
                leaves.append(f"{key}_include")
            if f"{key}_interval" in ranges:
                leaves.append(f"{key}_interval")
            operations[key] = [f"{action}_{leaf}" for leaf in leaves for action in ("set", "delete")]

        return {
            "version": self.version,
            "group_types": group_types,
            "features": {"interface_patterns": mapper.interface_patterns()},
            "ranges": ranges,
            "operations": operations,
            "statistics": {
                "total_group_types": sum(1 for flag in group_types.values() if flag["supported"]),
                "total_operations": sum(len(ops) for ops in operations.values()),
            },
        }


__all__ = ["FirewallGroupsBatchBuilder"]
