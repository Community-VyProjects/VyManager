"""
MPLS Mapper

All MPLS configuration lives under protocols mpls. VyOS 1.4 and 1.5 have the
same leaves, so one class serves both.

Value leaves have a set path that ends with the value and a `_delete` path
without it.
"""

from typing import Any, Dict, List

from vyos_builders.value_checks import interface_name, ipv4_address

from ..base import BaseFeatureMapper

BASE = ["protocols", "mpls"]
LDP = BASE + ["ldp"]

# val_help on both labs.
RANGES: Dict[str, Dict[str, int]] = {
    "maximum_ttl": {"min": 1, "max": 255},
    "hello_timer": {"min": 1, "max": 65535},
    "session_holdtime": {"min": 15, "max": 65535},
    # The leaf also allows `disable`, but that value fails at apply on both labs
    # (the FRR template reads it as a dict), so the screen offers only a hop count.
    "ttl_security_hops": {"min": 1, "max": 254},
    "access_list": {"min": 1, "max": 2699},
}


class MplsMapper(BaseFeatureMapper):
    """Mapper for protocols mpls. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_mpls_config

        return parse_mpls_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # -----------------------------------------------------------------------
    # Root — delete entire MPLS config
    # -----------------------------------------------------------------------

    def get_mpls_path(self) -> List[str]:
        return list(BASE)

    # -----------------------------------------------------------------------
    # Global — MPLS-enabled interfaces (multi-value leaf)
    # -----------------------------------------------------------------------

    def get_interface_path(self, iface: str) -> List[str]:
        return BASE + ["interface", interface_name("interface", iface)]

    # -----------------------------------------------------------------------
    # Global — Parameters
    # -----------------------------------------------------------------------

    def get_parameters_path(self) -> List[str]:
        return BASE + ["parameters"]

    def get_parameters_maximum_ttl_path(self, val: str) -> List[str]:
        return BASE + ["parameters", "maximum-ttl", val]

    def get_parameters_maximum_ttl_delete_path(self) -> List[str]:
        return BASE + ["parameters", "maximum-ttl"]

    def get_parameters_no_propagate_ttl_path(self) -> List[str]:
        return BASE + ["parameters", "no-propagate-ttl"]

    # -----------------------------------------------------------------------
    # LDP — root
    # -----------------------------------------------------------------------

    def get_ldp_path(self) -> List[str]:
        return list(LDP)

    def get_ldp_router_id_path(self, router_id: str) -> List[str]:
        return LDP + ["router-id", router_id]

    def get_ldp_router_id_delete_path(self) -> List[str]:
        return LDP + ["router-id"]

    # -----------------------------------------------------------------------
    # LDP — Interfaces
    # -----------------------------------------------------------------------

    def _ldp_interface(self, iface: str) -> List[str]:
        return LDP + ["interface", interface_name("ldp interface", iface)]

    def get_ldp_interface_path(self, iface: str) -> List[str]:
        return self._ldp_interface(iface)

    def get_ldp_interface_disable_hello_path(self, iface: str) -> List[str]:
        return self._ldp_interface(iface) + ["disable-establish-hello"]

    # -----------------------------------------------------------------------
    # LDP — Neighbors
    # -----------------------------------------------------------------------

    def _ldp_neighbor(self, address: str) -> List[str]:
        return LDP + ["neighbor", ipv4_address("neighbor", address)]

    def get_ldp_neighbor_path(self, address: str) -> List[str]:
        return self._ldp_neighbor(address)

    def get_ldp_neighbor_password_path(self, address: str, password: str) -> List[str]:
        return self._ldp_neighbor(address) + ["password", password]

    def get_ldp_neighbor_password_delete_path(self, address: str) -> List[str]:
        return self._ldp_neighbor(address) + ["password"]

    def get_ldp_neighbor_session_holdtime_path(self, address: str, val: str) -> List[str]:
        return self._ldp_neighbor(address) + ["session-holdtime", val]

    def get_ldp_neighbor_session_holdtime_delete_path(self, address: str) -> List[str]:
        return self._ldp_neighbor(address) + ["session-holdtime"]

    def get_ldp_neighbor_ttl_security_path(self, address: str, val: str) -> List[str]:
        return self._ldp_neighbor(address) + ["ttl-security", val]

    def get_ldp_neighbor_ttl_security_delete_path(self, address: str) -> List[str]:
        return self._ldp_neighbor(address) + ["ttl-security"]

    # -----------------------------------------------------------------------
    # LDP — Discovery
    # -----------------------------------------------------------------------

    def get_ldp_discovery_path(self) -> List[str]:
        return LDP + ["discovery"]

    def get_ldp_discovery_hello_ipv4_holdtime_path(self, val: str) -> List[str]:
        return LDP + ["discovery", "hello-ipv4-holdtime", val]

    def get_ldp_discovery_hello_ipv4_holdtime_delete_path(self) -> List[str]:
        return LDP + ["discovery", "hello-ipv4-holdtime"]

    def get_ldp_discovery_hello_ipv4_interval_path(self, val: str) -> List[str]:
        return LDP + ["discovery", "hello-ipv4-interval", val]

    def get_ldp_discovery_hello_ipv4_interval_delete_path(self) -> List[str]:
        return LDP + ["discovery", "hello-ipv4-interval"]

    def get_ldp_discovery_hello_ipv6_holdtime_path(self, val: str) -> List[str]:
        return LDP + ["discovery", "hello-ipv6-holdtime", val]

    def get_ldp_discovery_hello_ipv6_holdtime_delete_path(self) -> List[str]:
        return LDP + ["discovery", "hello-ipv6-holdtime"]

    def get_ldp_discovery_hello_ipv6_interval_path(self, val: str) -> List[str]:
        return LDP + ["discovery", "hello-ipv6-interval", val]

    def get_ldp_discovery_hello_ipv6_interval_delete_path(self) -> List[str]:
        return LDP + ["discovery", "hello-ipv6-interval"]

    def get_ldp_discovery_session_ipv4_holdtime_path(self, val: str) -> List[str]:
        return LDP + ["discovery", "session-ipv4-holdtime", val]

    def get_ldp_discovery_session_ipv4_holdtime_delete_path(self) -> List[str]:
        return LDP + ["discovery", "session-ipv4-holdtime"]

    def get_ldp_discovery_session_ipv6_holdtime_path(self, val: str) -> List[str]:
        return LDP + ["discovery", "session-ipv6-holdtime", val]

    def get_ldp_discovery_session_ipv6_holdtime_delete_path(self) -> List[str]:
        return LDP + ["discovery", "session-ipv6-holdtime"]

    def get_ldp_discovery_transport_ipv4_address_path(self, addr: str) -> List[str]:
        return LDP + ["discovery", "transport-ipv4-address", addr]

    def get_ldp_discovery_transport_ipv4_address_delete_path(self) -> List[str]:
        return LDP + ["discovery", "transport-ipv4-address"]

    def get_ldp_discovery_transport_ipv6_address_path(self, addr: str) -> List[str]:
        return LDP + ["discovery", "transport-ipv6-address", addr]

    def get_ldp_discovery_transport_ipv6_address_delete_path(self) -> List[str]:
        return LDP + ["discovery", "transport-ipv6-address"]

    # -----------------------------------------------------------------------
    # LDP — Allocation
    # -----------------------------------------------------------------------

    def get_ldp_allocation_path(self) -> List[str]:
        return LDP + ["allocation"]

    def get_ldp_allocation_ipv4_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["allocation", "ipv4", "access-list", acl]

    def get_ldp_allocation_ipv4_path(self) -> List[str]:
        return LDP + ["allocation", "ipv4"]

    def get_ldp_allocation_ipv6_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["allocation", "ipv6", "access-list6", acl]

    def get_ldp_allocation_ipv6_path(self) -> List[str]:
        return LDP + ["allocation", "ipv6"]

    # -----------------------------------------------------------------------
    # LDP — Export
    # -----------------------------------------------------------------------

    def get_ldp_export_path(self) -> List[str]:
        return LDP + ["export"]

    def get_ldp_export_ipv4_explicit_null_path(self) -> List[str]:
        return LDP + ["export", "ipv4", "explicit-null"]

    def get_ldp_export_ipv4_filter_path(self) -> List[str]:
        return LDP + ["export", "ipv4", "export-filter"]

    def get_ldp_export_ipv4_filter_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["export", "ipv4", "export-filter", "filter-access-list", acl]

    def get_ldp_export_ipv4_filter_access_list_delete_path(self) -> List[str]:
        return LDP + ["export", "ipv4", "export-filter", "filter-access-list"]

    def get_ldp_export_ipv4_neighbor_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["export", "ipv4", "export-filter", "neighbor-access-list", acl]

    def get_ldp_export_ipv4_neighbor_access_list_delete_path(self) -> List[str]:
        return LDP + ["export", "ipv4", "export-filter", "neighbor-access-list"]

    def get_ldp_export_ipv4_path(self) -> List[str]:
        return LDP + ["export", "ipv4"]

    def get_ldp_export_ipv6_explicit_null_path(self) -> List[str]:
        return LDP + ["export", "ipv6", "explicit-null"]

    def get_ldp_export_ipv6_filter_path(self) -> List[str]:
        return LDP + ["export", "ipv6", "export-filter"]

    def get_ldp_export_ipv6_filter_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["export", "ipv6", "export-filter", "filter-access-list6", acl]

    def get_ldp_export_ipv6_filter_access_list_delete_path(self) -> List[str]:
        return LDP + ["export", "ipv6", "export-filter", "filter-access-list6"]

    def get_ldp_export_ipv6_neighbor_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["export", "ipv6", "export-filter", "neighbor-access-list6", acl]

    def get_ldp_export_ipv6_neighbor_access_list_delete_path(self) -> List[str]:
        return LDP + ["export", "ipv6", "export-filter", "neighbor-access-list6"]

    def get_ldp_export_ipv6_path(self) -> List[str]:
        return LDP + ["export", "ipv6"]

    # -----------------------------------------------------------------------
    # LDP — Import
    # -----------------------------------------------------------------------

    def get_ldp_import_path(self) -> List[str]:
        return LDP + ["import"]

    def get_ldp_import_ipv4_filter_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["import", "ipv4", "import-filter", "filter-access-list", acl]

    def get_ldp_import_ipv4_filter_access_list_delete_path(self) -> List[str]:
        return LDP + ["import", "ipv4", "import-filter", "filter-access-list"]

    def get_ldp_import_ipv4_neighbor_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["import", "ipv4", "import-filter", "neighbor-access-list", acl]

    def get_ldp_import_ipv4_neighbor_access_list_delete_path(self) -> List[str]:
        return LDP + ["import", "ipv4", "import-filter", "neighbor-access-list"]

    def get_ldp_import_ipv4_path(self) -> List[str]:
        return LDP + ["import", "ipv4"]

    def get_ldp_import_ipv6_filter_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["import", "ipv6", "import-filter", "filter-access-list6", acl]

    def get_ldp_import_ipv6_filter_access_list_delete_path(self) -> List[str]:
        return LDP + ["import", "ipv6", "import-filter", "filter-access-list6"]

    def get_ldp_import_ipv6_neighbor_access_list_path(self, acl: str) -> List[str]:
        return LDP + ["import", "ipv6", "import-filter", "neighbor-access-list6", acl]

    def get_ldp_import_ipv6_neighbor_access_list_delete_path(self) -> List[str]:
        return LDP + ["import", "ipv6", "import-filter", "neighbor-access-list6"]

    def get_ldp_import_ipv6_path(self) -> List[str]:
        return LDP + ["import", "ipv6"]

    # -----------------------------------------------------------------------
    # LDP — Targeted Neighbors
    # -----------------------------------------------------------------------

    def get_ldp_targeted_neighbor_path(self) -> List[str]:
        return LDP + ["targeted-neighbor"]

    # -----------------------------------------------------------------------
    # LDP — Targeted Neighbors IPv4
    # -----------------------------------------------------------------------

    def get_ldp_targeted_neighbor_ipv4_path(self) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv4"]

    def get_ldp_targeted_neighbor_ipv4_enable_path(self) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv4", "enable"]

    def get_ldp_targeted_neighbor_ipv4_address_path(self, addr: str) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv4", "address", addr]

    def get_ldp_targeted_neighbor_ipv4_hello_holdtime_path(self, val: str) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv4", "hello-holdtime", val]

    def get_ldp_targeted_neighbor_ipv4_hello_holdtime_delete_path(self) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv4", "hello-holdtime"]

    def get_ldp_targeted_neighbor_ipv4_hello_interval_path(self, val: str) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv4", "hello-interval", val]

    def get_ldp_targeted_neighbor_ipv4_hello_interval_delete_path(self) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv4", "hello-interval"]

    # -----------------------------------------------------------------------
    # LDP — Targeted Neighbors IPv6
    # -----------------------------------------------------------------------

    def get_ldp_targeted_neighbor_ipv6_path(self) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv6"]

    def get_ldp_targeted_neighbor_ipv6_enable_path(self) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv6", "enable"]

    def get_ldp_targeted_neighbor_ipv6_address_path(self, addr: str) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv6", "address", addr]

    def get_ldp_targeted_neighbor_ipv6_hello_holdtime_path(self, val: str) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv6", "hello-holdtime", val]

    def get_ldp_targeted_neighbor_ipv6_hello_holdtime_delete_path(self) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv6", "hello-holdtime"]

    def get_ldp_targeted_neighbor_ipv6_hello_interval_path(self, val: str) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv6", "hello-interval", val]

    def get_ldp_targeted_neighbor_ipv6_hello_interval_delete_path(self) -> List[str]:
        return LDP + ["targeted-neighbor", "ipv6", "hello-interval"]

    # -----------------------------------------------------------------------
    # LDP — Parameters
    # -----------------------------------------------------------------------

    def get_ldp_parameters_path(self) -> List[str]:
        return LDP + ["parameters"]

    def get_ldp_parameters_cisco_interop_tlv_path(self) -> List[str]:
        return LDP + ["parameters", "cisco-interop-tlv"]

    def get_ldp_parameters_ordered_control_path(self) -> List[str]:
        return LDP + ["parameters", "ordered-control"]

    def get_ldp_parameters_transport_prefer_ipv4_path(self) -> List[str]:
        return LDP + ["parameters", "transport-prefer-ipv4"]
