"""DHCPv6 Server Batch Builder.

Generates VyOS set/delete operations for ``service dhcpv6-server``.

Leaves both labs have run on every version. Version-only nodes go through
``_versioned_path``: the mapper allowlist decides, and a node this device
lacks raises ``ValueError``. Option leaves go through the mapper's
``option_path``, which raises ``ValueError`` for a leaf the scope lacks on this
device. Values the lab validators reject (numeric ranges, the shared-network,
range, static-mapping, NIS domain and DUID regexes, the subnet IPv6 prefix,
log-level values, description length) raise ``ValueError`` too, so the router
answers 400 before anything is sent.
"""

import ipaddress
import re
from typing import Any, Dict, List, Optional, Sequence, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcpv6_server.dhcpv6_server import (
    ADDRESS_RANGE_NODE,
    DISABLE_ROUTE_AUTOINSTALL_NODE,
    LISTEN_INTERFACE_NODE,
    LOG_LEVEL_NODE,
    NAME_PATTERN,
    NETWORK_INTERFACE_NODE,
    OPTION_SCOPES,
    PD_PREFIX_NODE,
    PD_START_NODE,
    RANGE,
    RANGE_NODE,
    SHARED_NETWORK,
    STATIC_MAPPING,
    STATIC_MAPPING_MAC_NODE,
    SUBNET,
    SUBNET_ID_NODE,
    SUBNET_INTERFACE_NODE,
    DHCPv6ServerMapper,
)

_LABELS: Dict[str, str] = {
    "preference": "Preference",
    "lease_time": "Lease time",
    "info_refresh_time": "Info refresh time",
    "subnet_id": "Subnet ID",
    "pd_delegated_length": "Delegated length",
    "pd_prefix_length": "Prefix length",
    "pd_excluded_prefix_length": "Excluded prefix length",
    "pd_start_prefix_length": "Prefix length",
}

# Option leaves whose value the builder checks against the lab validator.
_NAMED_OPTIONS = {"nis-domain": "NIS domain", "nisplus-domain": "NIS+ domain"}
_NUMERIC_OPTIONS = {"info-refresh-time": "info_refresh_time"}


class DHCPv6ServerBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(DHCPv6ServerMapper, CommandMapperRegistry.get_mapper("dhcpv6_server", version))

    # -------------------------------------------------------------------------
    # Core
    # -------------------------------------------------------------------------

    def _versioned_path(self, node: str, method: str, *args: str, number: Optional[str] = None) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere.

        ``number`` names the lab range the last argument must fall in.
        """
        self.m.require_node(node)
        if number is not None:
            self._number(number, args[-1])
        return getattr(self.m, method)(*args)

    def _number(self, key: str, value: str) -> str:
        """A numeric leaf: ASCII digits inside the lab range."""
        label = _LABELS[key]
        bounds = self.m.ranges()[key]
        if not value.isascii() or not value.isdigit():
            raise ValueError(f"Invalid {label}")
        if not bounds["min"] <= int(value) <= bounds["max"]:
            raise ValueError(f"{label} must be {bounds['min']}-{bounds['max']}")
        return value

    @staticmethod
    def _name(value: str, label: str) -> str:
        """A name the lab checks with NAME_PATTERN."""
        if not re.fullmatch(NAME_PATTERN, value, re.ASCII):
            raise ValueError(f"Invalid {label}")
        return value

    def _net(self, name: str) -> str:
        return self._name(name, "shared network name")

    def _range(self, range_id: str) -> str:
        return self._name(range_id, "range name")

    def _mapping(self, mapping: str) -> str:
        """A static-mapping name the lab checks with the mapper's MAPPING_PATTERN."""
        if not re.fullmatch(self.m.MAPPING_PATTERN, mapping, re.ASCII):
            raise ValueError("Invalid static mapping name")
        return mapping

    @staticmethod
    def _subnet(subnet: str) -> str:
        """The subnet tag: an IPv6 network ``addr/len`` with no host bits (the lab ipv6-prefix validator)."""
        length = subnet.rpartition("/")[2]
        if "%" in subnet or "," in subnet or not length.isascii() or not length.isdigit() or length != str(int(length)):
            raise ValueError("Invalid subnet")
        try:
            ipaddress.IPv6Network(subnet)
        except ValueError:
            raise ValueError("Invalid subnet") from None
        return subnet

    def _option(
        self,
        verb: str,
        scope: str,
        anchors: Sequence[str],
        leaf: str,
        value: Optional[str] = None,
    ) -> "DHCPv6ServerBatchBuilder":
        """Set an option value, or delete it (a multi value, or the leaf)."""
        self._net(anchors[0])
        if scope != SHARED_NETWORK:
            self._subnet(anchors[1])
        if scope == RANGE:
            self._range(anchors[2])
        if scope == STATIC_MAPPING:
            self._mapping(anchors[2])
        path = self.m.option_path(scope, anchors, leaf, value)
        if value is not None and verb == "set":
            if leaf in _NUMERIC_OPTIONS:
                self._number(_NUMERIC_OPTIONS[leaf], value)
            if leaf in _NAMED_OPTIONS:
                self._name(value, _NAMED_OPTIONS[leaf])
        return self.add_set(path) if verb == "set" else self.add_delete(path)

    # -------------------------------------------------------------------------
    # Capabilities
    # -------------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        """Flags for the version-only nodes, option leaves, value lists, ranges and name patterns.

        Read from the mapper. Leaves both labs have get no flag.
        """
        m = self.m
        nodes = m.versioned_nodes()

        def feature(supported: bool, description: str) -> Dict[str, Any]:
            return {"supported": supported, "description": description}

        return {
            "version": self.version,
            "features": {
                "listen_interface": feature(LISTEN_INTERFACE_NODE in nodes, "Interfaces to listen on"),
                "log_level": feature(LOG_LEVEL_NODE in nodes, "Server log level"),
                "disable_route_autoinstall": feature(
                    DISABLE_ROUTE_AUTOINSTALL_NODE in nodes, "Do not install routes for delegated prefixes"
                ),
                "shared_network_interface": feature(
                    NETWORK_INTERFACE_NODE in nodes, "Interface bound to a shared network"
                ),
                "subnet_interface": feature(SUBNET_INTERFACE_NODE in nodes, "Interface bound to a subnet"),
                "subnet_id": feature(SUBNET_ID_NODE in nodes, "Unique subnet ID"),
                "address_ranges_named": feature(RANGE_NODE in nodes, "Named ranges with start/stop/prefix"),
                "address_ranges_classic": feature(
                    ADDRESS_RANGE_NODE in nodes, "address-range start/stop and prefix entries"
                ),
                "prefix_delegation_v15": feature(
                    PD_PREFIX_NODE in nodes, "Prefix delegation by prefix with lengths and exclusion"
                ),
                "prefix_delegation_v14": feature(
                    PD_START_NODE in nodes, "Prefix delegation by start/stop with prefix length"
                ),
                "static_mapping_mac": feature(STATIC_MAPPING_MAC_NODE in nodes, "MAC-based static mappings"),
                "static_mapping_multi_ipv6": feature(
                    m.static_mapping_multi_ipv6(), "Several IPv6 addresses and prefixes per static mapping"
                ),
            },
            "options": {scope: list(m.option_leaves(scope)) for scope in OPTION_SCOPES},
            "multi_options": list(m.multi_option_leaves()),
            "values": {"log_level": list(m.log_level_values())},
            "ranges": m.ranges(),
            "patterns": {"static_mapping_name": m.MAPPING_PATTERN},
        }

    # -------------------------------------------------------------------------
    # Global server
    # -------------------------------------------------------------------------

    def delete_dhcpv6_server(self) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_dhcpv6_server_delete())

    def set_disable(self) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self.m.get_global_disable())

    def delete_disable(self) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_global_disable())

    def set_preference(self, value: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self.m.get_global_preference(self._number("preference", value)))

    def delete_preference(self) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_global_preference_delete())

    def set_global_name_server(self, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self.m.get_global_name_server(ns))

    def delete_global_name_server(self, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_global_name_server(ns))

    def set_disable_route_autoinstall(self) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self._versioned_path(DISABLE_ROUTE_AUTOINSTALL_NODE, "get_disable_route_autoinstall"))

    def delete_disable_route_autoinstall(self) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(DISABLE_ROUTE_AUTOINSTALL_NODE, "get_disable_route_autoinstall")
        )

    def set_listen_interface(self, iface: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self._versioned_path(LISTEN_INTERFACE_NODE, "get_listen_interface", iface))

    def delete_listen_interface(self, iface: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self._versioned_path(LISTEN_INTERFACE_NODE, "get_listen_interface", iface))

    def set_log_level(self, level: str) -> "DHCPv6ServerBatchBuilder":
        path = self._versioned_path(LOG_LEVEL_NODE, "get_log_level", level)
        if level not in self.m.log_level_values():
            raise ValueError("Invalid log level")
        return self.add_set(path)

    def delete_log_level(self) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self._versioned_path(LOG_LEVEL_NODE, "get_log_level_delete"))

    # -------------------------------------------------------------------------
    # Shared network
    # -------------------------------------------------------------------------

    def set_shared_network(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self.m.get_shared_network(self._net(name)))

    def delete_shared_network(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_shared_network(self._net(name)))

    def set_network_description(self, name: str, desc: str) -> "DHCPv6ServerBatchBuilder":
        # The lab validator counts UTF-8 bytes.
        if len(desc.encode("utf-8")) > 255 or "\n" in desc:
            raise ValueError("Description must be one line of at most 255 bytes")
        return self.add_set(self.m.get_shared_network_description(self._net(name), desc))

    def delete_network_description(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_shared_network_description_delete(self._net(name)))

    def set_network_disable(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self.m.get_shared_network_disable(self._net(name)))

    def delete_network_disable(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_shared_network_disable(self._net(name)))

    def set_network_interface(self, name: str, iface: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(NETWORK_INTERFACE_NODE, "get_shared_network_interface", self._net(name), iface)
        )

    def delete_network_interface(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(NETWORK_INTERFACE_NODE, "get_shared_network_interface_delete", self._net(name))
        )

    # -------------------------------------------------------------------------
    # Subnet
    # -------------------------------------------------------------------------

    def set_subnet(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self.m.get_subnet(self._net(name), self._subnet(subnet)))

    def delete_subnet(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_subnet(self._net(name), self._subnet(subnet)))

    def delete_subnet_prefix_delegation(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_subnet_prefix_delegation_delete(self._net(name), self._subnet(subnet)))

    def set_subnet_interface(self, name: str, subnet: str, iface: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(SUBNET_INTERFACE_NODE, "get_subnet_interface", self._net(name), self._subnet(subnet), iface)
        )

    def delete_subnet_interface(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(SUBNET_INTERFACE_NODE, "get_subnet_interface_delete", self._net(name), self._subnet(subnet))
        )

    def set_subnet_id(self, name: str, subnet: str, sid: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(SUBNET_ID_NODE, "get_subnet_id", self._net(name), self._subnet(subnet), sid, number="subnet_id")
        )

    def delete_subnet_id(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self._versioned_path(SUBNET_ID_NODE, "get_subnet_id_delete", self._net(name), self._subnet(subnet)))

    def set_subnet_lease_default(self, name: str, subnet: str, value: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self.m.get_subnet_lease_default(self._net(name), self._subnet(subnet), self._number("lease_time", value))
        )

    def delete_subnet_lease_default(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_subnet_lease_default_delete(self._net(name), self._subnet(subnet)))

    def set_subnet_lease_minimum(self, name: str, subnet: str, value: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self.m.get_subnet_lease_minimum(self._net(name), self._subnet(subnet), self._number("lease_time", value))
        )

    def delete_subnet_lease_minimum(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_subnet_lease_minimum_delete(self._net(name), self._subnet(subnet)))

    def set_subnet_lease_maximum(self, name: str, subnet: str, value: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self.m.get_subnet_lease_maximum(self._net(name), self._subnet(subnet), self._number("lease_time", value))
        )

    def delete_subnet_lease_maximum(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_subnet_lease_maximum_delete(self._net(name), self._subnet(subnet)))

    # -------------------------------------------------------------------------
    # Named ranges (1.5)
    # -------------------------------------------------------------------------

    def set_subnet_range(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(RANGE_NODE, "get_subnet_range", self._net(name), self._subnet(subnet), self._range(range_id))
        )

    def delete_subnet_range(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(RANGE_NODE, "get_subnet_range", self._net(name), self._subnet(subnet), self._range(range_id))
        )

    def set_subnet_range_start(
        self, name: str, subnet: str, range_id: str, start: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                RANGE_NODE, "get_subnet_range_start", self._net(name), self._subnet(subnet), self._range(range_id), start
            )
        )

    def delete_subnet_range_start(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                RANGE_NODE, "get_subnet_range_start_delete", self._net(name), self._subnet(subnet), self._range(range_id)
            )
        )

    def set_subnet_range_stop(
        self, name: str, subnet: str, range_id: str, stop: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                RANGE_NODE, "get_subnet_range_stop", self._net(name), self._subnet(subnet), self._range(range_id), stop
            )
        )

    def delete_subnet_range_stop(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                RANGE_NODE, "get_subnet_range_stop_delete", self._net(name), self._subnet(subnet), self._range(range_id)
            )
        )

    def set_subnet_range_prefix(
        self, name: str, subnet: str, range_id: str, prefix: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                RANGE_NODE, "get_subnet_range_prefix", self._net(name), self._subnet(subnet), self._range(range_id), prefix
            )
        )

    def delete_subnet_range_prefix(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                RANGE_NODE, "get_subnet_range_prefix_delete", self._net(name), self._subnet(subnet), self._range(range_id)
            )
        )

    # -------------------------------------------------------------------------
    # address-range (1.4)
    # -------------------------------------------------------------------------

    def set_subnet_addr_range_start_stop(
        self, name: str, subnet: str, start: str, stop: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                ADDRESS_RANGE_NODE, "get_subnet_addr_range_start_stop", self._net(name), self._subnet(subnet), start, stop
            )
        )

    def delete_subnet_addr_range_start(self, name: str, subnet: str, start: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(ADDRESS_RANGE_NODE, "get_subnet_addr_range_start", self._net(name), self._subnet(subnet), start)
        )

    def set_subnet_addr_range_prefix(self, name: str, subnet: str, prefix: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(ADDRESS_RANGE_NODE, "get_subnet_addr_range_prefix", self._net(name), self._subnet(subnet), prefix)
        )

    def delete_subnet_addr_range_prefix(self, name: str, subnet: str, prefix: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(ADDRESS_RANGE_NODE, "get_subnet_addr_range_prefix", self._net(name), self._subnet(subnet), prefix)
        )

    def set_subnet_addr_range_prefix_temporary(
        self, name: str, subnet: str, prefix: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                ADDRESS_RANGE_NODE, "get_subnet_addr_range_prefix_temporary", self._net(name), self._subnet(subnet), prefix
            )
        )

    def delete_subnet_addr_range_prefix_temporary(
        self, name: str, subnet: str, prefix: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                ADDRESS_RANGE_NODE, "get_subnet_addr_range_prefix_temporary", self._net(name), self._subnet(subnet), prefix
            )
        )

    # -------------------------------------------------------------------------
    # Prefix delegation by prefix (1.5)
    # -------------------------------------------------------------------------

    def set_subnet_pd_prefix(self, name: str, subnet: str, prefix: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self._versioned_path(PD_PREFIX_NODE, "get_subnet_pd_prefix", self._net(name), self._subnet(subnet), prefix))

    def delete_subnet_pd_prefix(self, name: str, subnet: str, prefix: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(PD_PREFIX_NODE, "get_subnet_pd_prefix", self._net(name), self._subnet(subnet), prefix)
        )

    def set_subnet_pd_prefix_delegated_length(
        self, name: str, subnet: str, prefix: str, length: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                PD_PREFIX_NODE,
                "get_subnet_pd_prefix_delegated_length",
                self._net(name),
                self._subnet(subnet),
                prefix,
                length,
                number="pd_delegated_length",
            )
        )

    def delete_subnet_pd_prefix_delegated_length(
        self, name: str, subnet: str, prefix: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                PD_PREFIX_NODE, "get_subnet_pd_prefix_delegated_length_delete", self._net(name), self._subnet(subnet), prefix
            )
        )

    def set_subnet_pd_prefix_length(
        self, name: str, subnet: str, prefix: str, length: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                PD_PREFIX_NODE,
                "get_subnet_pd_prefix_length",
                self._net(name),
                self._subnet(subnet),
                prefix,
                length,
                number="pd_prefix_length",
            )
        )

    def delete_subnet_pd_prefix_length(self, name: str, subnet: str, prefix: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(PD_PREFIX_NODE, "get_subnet_pd_prefix_length_delete", self._net(name), self._subnet(subnet), prefix)
        )

    def set_subnet_pd_prefix_excluded_prefix(
        self, name: str, subnet: str, prefix: str, excluded: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                PD_PREFIX_NODE, "get_subnet_pd_prefix_excluded_prefix", self._net(name), self._subnet(subnet), prefix, excluded
            )
        )

    def delete_subnet_pd_prefix_excluded_prefix(
        self, name: str, subnet: str, prefix: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                PD_PREFIX_NODE, "get_subnet_pd_prefix_excluded_prefix_delete", self._net(name), self._subnet(subnet), prefix
            )
        )

    def set_subnet_pd_prefix_excluded_prefix_length(
        self, name: str, subnet: str, prefix: str, length: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                PD_PREFIX_NODE,
                "get_subnet_pd_prefix_excluded_prefix_length",
                self._net(name),
                self._subnet(subnet),
                prefix,
                length,
                number="pd_excluded_prefix_length",
            )
        )

    def delete_subnet_pd_prefix_excluded_prefix_length(
        self, name: str, subnet: str, prefix: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                PD_PREFIX_NODE, "get_subnet_pd_prefix_excluded_prefix_length_delete", self._net(name), self._subnet(subnet), prefix
            )
        )

    # -------------------------------------------------------------------------
    # Prefix delegation by start (1.4)
    # -------------------------------------------------------------------------

    def set_subnet_pd_start_stop(
        self, name: str, subnet: str, start: str, stop: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(PD_START_NODE, "get_subnet_pd_start_stop", self._net(name), self._subnet(subnet), start, stop)
        )

    def delete_subnet_pd_start(self, name: str, subnet: str, start: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self._versioned_path(PD_START_NODE, "get_subnet_pd_start", self._net(name), self._subnet(subnet), start))

    def set_subnet_pd_start_prefix_length(
        self, name: str, subnet: str, start: str, length: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(
                PD_START_NODE,
                "get_subnet_pd_start_prefix_length",
                self._net(name),
                self._subnet(subnet),
                start,
                length,
                number="pd_start_prefix_length",
            )
        )

    def delete_subnet_pd_start_prefix_length(
        self, name: str, subnet: str, start: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                PD_START_NODE, "get_subnet_pd_start_prefix_length_delete", self._net(name), self._subnet(subnet), start
            )
        )

    # -------------------------------------------------------------------------
    # Static mappings
    # -------------------------------------------------------------------------

    def set_static_mapping(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self.m.get_static_mapping(self._net(name), self._subnet(subnet), self._mapping(mapping)))

    def delete_static_mapping(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_static_mapping(self._net(name), self._subnet(subnet), self._mapping(mapping)))

    def set_static_mapping_disable(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(self.m.get_static_mapping_disable(self._net(name), self._subnet(subnet), self._mapping(mapping)))

    def delete_static_mapping_disable(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_static_mapping_disable(self._net(name), self._subnet(subnet), self._mapping(mapping)))

    def set_static_mapping_duid(
        self, name: str, subnet: str, mapping: str, duid: str
    ) -> "DHCPv6ServerBatchBuilder":
        if not re.fullmatch(self.m.DUID_PATTERN, duid, re.ASCII):
            raise ValueError("Invalid DUID")
        return self.add_set(self.m.get_static_mapping_duid(self._net(name), self._subnet(subnet), self._mapping(mapping), duid))

    def delete_static_mapping_duid(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(self.m.get_static_mapping_duid_delete(self._net(name), self._subnet(subnet), self._mapping(mapping)))

    def set_static_mapping_ipv6_address(
        self, name: str, subnet: str, mapping: str, addr: str
    ) -> "DHCPv6ServerBatchBuilder":
        """Add an address (1.5 keeps a list; on 1.4 the set replaces the one address)."""
        return self.add_set(self.m.get_static_mapping_ipv6_address(self._net(name), self._subnet(subnet), self._mapping(mapping), addr))

    def delete_static_mapping_ipv6_address(
        self, name: str, subnet: str, mapping: str
    ) -> "DHCPv6ServerBatchBuilder":
        """Delete every address of the mapping."""
        return self.add_delete(self.m.get_static_mapping_ipv6_address_delete(self._net(name), self._subnet(subnet), self._mapping(mapping)))

    def delete_static_mapping_ipv6_address_value(
        self, name: str, subnet: str, mapping: str, addr: str
    ) -> "DHCPv6ServerBatchBuilder":
        """Delete one address and keep the others."""
        return self.add_delete(self.m.get_static_mapping_ipv6_address(self._net(name), self._subnet(subnet), self._mapping(mapping), addr))

    def set_static_mapping_ipv6_prefix(
        self, name: str, subnet: str, mapping: str, prefix: str
    ) -> "DHCPv6ServerBatchBuilder":
        """Add a prefix (1.5 keeps a list; on 1.4 the set replaces the one prefix)."""
        return self.add_set(self.m.get_static_mapping_ipv6_prefix(self._net(name), self._subnet(subnet), self._mapping(mapping), prefix))

    def delete_static_mapping_ipv6_prefix(
        self, name: str, subnet: str, mapping: str
    ) -> "DHCPv6ServerBatchBuilder":
        """Delete every prefix of the mapping."""
        return self.add_delete(self.m.get_static_mapping_ipv6_prefix_delete(self._net(name), self._subnet(subnet), self._mapping(mapping)))

    def delete_static_mapping_ipv6_prefix_value(
        self, name: str, subnet: str, mapping: str, prefix: str
    ) -> "DHCPv6ServerBatchBuilder":
        """Delete one prefix and keep the others."""
        return self.add_delete(self.m.get_static_mapping_ipv6_prefix(self._net(name), self._subnet(subnet), self._mapping(mapping), prefix))

    def set_static_mapping_mac(
        self, name: str, subnet: str, mapping: str, mac: str
    ) -> "DHCPv6ServerBatchBuilder":
        return self.add_set(
            self._versioned_path(STATIC_MAPPING_MAC_NODE, "get_static_mapping_mac", self._net(name), self._subnet(subnet), self._mapping(mapping), mac)
        )

    def delete_static_mapping_mac(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self.add_delete(
            self._versioned_path(STATIC_MAPPING_MAC_NODE, "get_static_mapping_mac_delete", self._net(name), self._subnet(subnet), self._mapping(mapping))
        )

    # -------------------------------------------------------------------------
    # Shared-network options
    # -------------------------------------------------------------------------

    def set_network_captive_portal(self, name: str, url: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "captive-portal", url)

    def delete_network_captive_portal(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "captive-portal")

    def set_network_capwap_controller(self, name: str, address: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "capwap-controller", address)

    def delete_network_capwap_controller(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "capwap-controller")

    def set_network_domain_search(self, name: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "domain-search", domain)

    def delete_network_domain_search(self, name: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "domain-search", domain)

    def set_network_info_refresh_time(self, name: str, value: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "info-refresh-time", value)

    def delete_network_info_refresh_time(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "info-refresh-time")

    def set_network_name_server(self, name: str, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "name-server", ns)

    def delete_network_name_server(self, name: str, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "name-server", ns)

    def set_network_nis_domain(self, name: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "nis-domain", domain)

    def delete_network_nis_domain(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "nis-domain")

    def set_network_nisplus_domain(self, name: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "nisplus-domain", domain)

    def delete_network_nisplus_domain(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "nisplus-domain")

    def set_network_nis_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "nis-server", server)

    def delete_network_nis_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "nis-server", server)

    def set_network_nisplus_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "nisplus-server", server)

    def delete_network_nisplus_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "nisplus-server", server)

    def set_network_sip_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "sip-server", server)

    def delete_network_sip_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "sip-server", server)

    def set_network_sntp_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "sntp-server", server)

    def delete_network_sntp_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "sntp-server", server)

    def set_network_time_zone(self, name: str, zone: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "time-zone", zone)

    def delete_network_time_zone(self, name: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "time-zone")

    def set_network_cisco_tftp_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SHARED_NETWORK, (name,), "vendor-option cisco tftp-server", server)

    def delete_network_cisco_tftp_server(self, name: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SHARED_NETWORK, (name,), "vendor-option cisco tftp-server", server)

    # -------------------------------------------------------------------------
    # Subnet options
    # -------------------------------------------------------------------------

    def set_subnet_captive_portal(self, name: str, subnet: str, url: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "captive-portal", url)

    def delete_subnet_captive_portal(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "captive-portal")

    def set_subnet_capwap_controller(self, name: str, subnet: str, address: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "capwap-controller", address)

    def delete_subnet_capwap_controller(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "capwap-controller")

    def set_subnet_domain_search(self, name: str, subnet: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "domain-search", domain)

    def delete_subnet_domain_search(self, name: str, subnet: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "domain-search", domain)

    def set_subnet_info_refresh_time(self, name: str, subnet: str, value: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "info-refresh-time", value)

    def delete_subnet_info_refresh_time(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "info-refresh-time")

    def set_subnet_name_server(self, name: str, subnet: str, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "name-server", ns)

    def delete_subnet_name_server(self, name: str, subnet: str, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "name-server", ns)

    def set_subnet_nis_domain(self, name: str, subnet: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "nis-domain", domain)

    def delete_subnet_nis_domain(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "nis-domain")

    def set_subnet_nisplus_domain(self, name: str, subnet: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "nisplus-domain", domain)

    def delete_subnet_nisplus_domain(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "nisplus-domain")

    def set_subnet_nis_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "nis-server", server)

    def delete_subnet_nis_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "nis-server", server)

    def set_subnet_nisplus_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "nisplus-server", server)

    def delete_subnet_nisplus_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "nisplus-server", server)

    def set_subnet_sip_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "sip-server", server)

    def delete_subnet_sip_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "sip-server", server)

    def set_subnet_sntp_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "sntp-server", server)

    def delete_subnet_sntp_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "sntp-server", server)

    def set_subnet_time_zone(self, name: str, subnet: str, zone: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "time-zone", zone)

    def delete_subnet_time_zone(self, name: str, subnet: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "time-zone")

    def set_subnet_cisco_tftp_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", SUBNET, (name, subnet), "vendor-option cisco tftp-server", server)

    def delete_subnet_cisco_tftp_server(self, name: str, subnet: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", SUBNET, (name, subnet), "vendor-option cisco tftp-server", server)

    # -------------------------------------------------------------------------
    # Range options
    # -------------------------------------------------------------------------

    def set_subnet_range_captive_portal(self, name: str, subnet: str, range_id: str, url: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "captive-portal", url)

    def delete_subnet_range_captive_portal(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "captive-portal")

    def set_subnet_range_capwap_controller(self, name: str, subnet: str, range_id: str, address: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "capwap-controller", address)

    def delete_subnet_range_capwap_controller(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "capwap-controller")

    def set_subnet_range_domain_search(self, name: str, subnet: str, range_id: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "domain-search", domain)

    def delete_subnet_range_domain_search(self, name: str, subnet: str, range_id: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "domain-search", domain)

    def set_subnet_range_info_refresh_time(self, name: str, subnet: str, range_id: str, value: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "info-refresh-time", value)

    def delete_subnet_range_info_refresh_time(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "info-refresh-time")

    def set_subnet_range_name_server(self, name: str, subnet: str, range_id: str, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "name-server", ns)

    def delete_subnet_range_name_server(self, name: str, subnet: str, range_id: str, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "name-server", ns)

    def set_subnet_range_nis_domain(self, name: str, subnet: str, range_id: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "nis-domain", domain)

    def delete_subnet_range_nis_domain(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "nis-domain")

    def set_subnet_range_nisplus_domain(self, name: str, subnet: str, range_id: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "nisplus-domain", domain)

    def delete_subnet_range_nisplus_domain(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "nisplus-domain")

    def set_subnet_range_nis_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "nis-server", server)

    def delete_subnet_range_nis_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "nis-server", server)

    def set_subnet_range_nisplus_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "nisplus-server", server)

    def delete_subnet_range_nisplus_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "nisplus-server", server)

    def set_subnet_range_sip_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "sip-server", server)

    def delete_subnet_range_sip_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "sip-server", server)

    def set_subnet_range_sntp_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "sntp-server", server)

    def delete_subnet_range_sntp_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "sntp-server", server)

    def set_subnet_range_time_zone(self, name: str, subnet: str, range_id: str, zone: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "time-zone", zone)

    def delete_subnet_range_time_zone(self, name: str, subnet: str, range_id: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "time-zone")

    def set_subnet_range_cisco_tftp_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", RANGE, (name, subnet, range_id), "vendor-option cisco tftp-server", server)

    def delete_subnet_range_cisco_tftp_server(self, name: str, subnet: str, range_id: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", RANGE, (name, subnet, range_id), "vendor-option cisco tftp-server", server)

    # -------------------------------------------------------------------------
    # Static-mapping options
    # -------------------------------------------------------------------------

    def set_static_mapping_captive_portal(self, name: str, subnet: str, mapping: str, url: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "captive-portal", url)

    def delete_static_mapping_captive_portal(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "captive-portal")

    def set_static_mapping_capwap_controller(self, name: str, subnet: str, mapping: str, address: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "capwap-controller", address)

    def delete_static_mapping_capwap_controller(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "capwap-controller")

    def set_static_mapping_domain_search(self, name: str, subnet: str, mapping: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "domain-search", domain)

    def delete_static_mapping_domain_search(self, name: str, subnet: str, mapping: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "domain-search", domain)

    def set_static_mapping_info_refresh_time(self, name: str, subnet: str, mapping: str, value: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "info-refresh-time", value)

    def delete_static_mapping_info_refresh_time(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "info-refresh-time")

    def set_static_mapping_name_server(self, name: str, subnet: str, mapping: str, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "name-server", ns)

    def delete_static_mapping_name_server(self, name: str, subnet: str, mapping: str, ns: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "name-server", ns)

    def set_static_mapping_nis_domain(self, name: str, subnet: str, mapping: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "nis-domain", domain)

    def delete_static_mapping_nis_domain(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "nis-domain")

    def set_static_mapping_nisplus_domain(self, name: str, subnet: str, mapping: str, domain: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "nisplus-domain", domain)

    def delete_static_mapping_nisplus_domain(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "nisplus-domain")

    def set_static_mapping_nis_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "nis-server", server)

    def delete_static_mapping_nis_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "nis-server", server)

    def set_static_mapping_nisplus_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "nisplus-server", server)

    def delete_static_mapping_nisplus_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "nisplus-server", server)

    def set_static_mapping_sip_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "sip-server", server)

    def delete_static_mapping_sip_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "sip-server", server)

    def set_static_mapping_sntp_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "sntp-server", server)

    def delete_static_mapping_sntp_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "sntp-server", server)

    def set_static_mapping_time_zone(self, name: str, subnet: str, mapping: str, zone: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "time-zone", zone)

    def delete_static_mapping_time_zone(self, name: str, subnet: str, mapping: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "time-zone")

    def set_static_mapping_cisco_tftp_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("set", STATIC_MAPPING, (name, subnet, mapping), "vendor-option cisco tftp-server", server)

    def delete_static_mapping_cisco_tftp_server(self, name: str, subnet: str, mapping: str, server: str) -> "DHCPv6ServerBatchBuilder":
        return self._option("delete", STATIC_MAPPING, (name, subnet, mapping), "vendor-option cisco tftp-server", server)
