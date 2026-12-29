"""
BGP Protocol Command Mapper

Handles command path generation for BGP (Border Gateway Protocol) configuration.
Covers: system-as, parameters, timers, neighbors, peer-groups, address-families,
listen ranges, BMP, SID, SRv6, and interface MPLS settings.

Version-specific logic is in version-specific files.
"""

import ipaddress
from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import (
    bfd_profile_name,
    description,
    interface_name,
    ip_address,
    ipv4_address,
    number,
    padded_number,
    prefix as prefix_value,
    secret,
    word,
)

from ..base import BaseFeatureMapper


class BgpMapper(BaseFeatureMapper):
    """Shared BGP commands. 1.5-only path methods live on the subclass."""

    # protocols bgp address-family ipv4-unicast redistribute (both labs).
    _REDIST_IPV4 = (
        "babel", "connected", "isis", "kernel", "ospf", "rip", "static",
    )
    # protocols bgp address-family ipv6-unicast redistribute (both labs).
    _REDIST_IPV6 = (
        "babel", "connected", "isis", "kernel", "ospfv3", "ripng", "static",
    )

    # ipv4-unicast redistribute table exists on both labs. ipv6 table is 1.5.
    _TABLE_AFIS = ("ipv4-unicast",)

    # maximum-paths ebgp/ibgp on both labs. ipv6-labeled-unicast has no node.
    _MAXIMUM_PATHS_AFIS = (
        "ipv4-unicast", "ipv6-unicast", "ipv4-labeled-unicast",
    )

    # BMP monitor policies on both labs. local-rib is 1.5-only.
    _BMP_MONITOR_POLICIES = (
        "pre-policy", "post-policy",
    )

    # protocols bgp address-family <afi> leaves (both labs), plus the network
    # children, which differ by AFI: the vpn network node has only rd and
    # label. l2vpn-evpn path methods name the AFI themselves; maximum-paths
    # and redistribute have their own AFI lists above.
    _AF_UNICAST = (
        "aggregate-address", "distance", "export", "import", "label",
        "network", "nexthop", "rd", "route-map", "route-target", "sid",
    )
    _AF_LEAVES: Dict[str, tuple] = {
        # route-map vrf import is under ipv4-unicast only (both labs).
        "ipv4-unicast": _AF_UNICAST + ("network backdoor", "network route-map", "route-map vrf"),
        "ipv6-unicast": _AF_UNICAST + ("network path-limit", "network route-map"),
        "ipv4-multicast": ("aggregate-address", "distance", "network", "network backdoor", "network route-map"),
        "ipv6-multicast": ("aggregate-address", "distance", "network", "network path-limit", "network route-map"),
        "ipv4-labeled-unicast": ("aggregate-address", "network", "network backdoor", "network route-map"),
        "ipv6-labeled-unicast": ("aggregate-address", "network", "network backdoor", "network route-map"),
        "ipv4-vpn": ("network", "network label", "network rd"),
        "ipv6-vpn": ("network", "network label", "network rd"),
        "ipv4-flowspec": ("local-install",),
        "ipv6-flowspec": ("local-install",),
        "l2vpn-evpn": (),
    }

    # protocols bgp neighbor <x> address-family <afi> leaves (both labs).
    _NEIGHBOR_AF_COMMON = (
        "addpath-tx-all", "addpath-tx-per-as", "allowas-in", "as-override",
        "attribute-unchanged", "conditionally-advertise",
        "disable-send-community", "distribute-list", "filter-list",
        "maximum-prefix", "maximum-prefix-out", "nexthop-self", "prefix-list",
        "remove-private-as", "route-map", "route-reflector-client",
        "route-server-client", "soft-reconfiguration", "unsuppress-map",
        "weight",
    )
    _NEIGHBOR_AF_LEAVES: Dict[str, tuple] = {
        "ipv4-unicast": _NEIGHBOR_AF_COMMON + ("capability", "default-originate"),
        "ipv6-unicast": _NEIGHBOR_AF_COMMON + ("capability", "default-originate", "nexthop-local"),
        "ipv4-multicast": _NEIGHBOR_AF_COMMON + ("capability", "default-originate"),
        "ipv6-multicast": _NEIGHBOR_AF_COMMON + ("default-originate", "nexthop-local"),
        "ipv4-labeled-unicast": _NEIGHBOR_AF_COMMON + ("capability", "default-originate"),
        "ipv6-labeled-unicast": _NEIGHBOR_AF_COMMON + ("capability", "default-originate", "nexthop-local"),
        "ipv4-vpn": _NEIGHBOR_AF_COMMON,
        "ipv6-vpn": _NEIGHBOR_AF_COMMON + ("nexthop-local",),
        "ipv4-flowspec": (
            "filter-list", "prefix-list", "route-map", "route-reflector-client",
            "route-server-client", "soft-reconfiguration",
        ),
        "ipv6-flowspec": (
            "filter-list", "prefix-list", "route-map", "route-reflector-client",
            "route-server-client", "soft-reconfiguration",
        ),
        "l2vpn-evpn": (
            "allowas-in", "attribute-unchanged", "nexthop-self", "route-map",
            "route-reflector-client", "route-server-client",
            "soft-reconfiguration",
        ),
    }

    # protocols bgp peer-group <x> address-family <afi> (both labs; same
    # leaves per AFI as a neighbor). link-state is 1.5-only and gated as a
    # versioned node.
    _PEER_GROUP_AFIS = (
        "ipv4-unicast", "ipv6-unicast",
        "ipv4-labeled-unicast", "ipv6-labeled-unicast",
        "ipv4-vpn", "ipv6-vpn",
        "l2vpn-evpn",
    )

    # Leaves only 1.5 has, mapped to the path method the subclass defines.
    _VERSIONED_NODES = {
        "neighbor link-state": "get_neighbor_link_state",
        "peer-group link-state": "get_peer_group_link_state",
        "neighbor bfd strict": "get_neighbor_bfd_strict",
        "neighbor bfd strict hold-time": "get_neighbor_bfd_strict_hold_time",
        "peer-group bfd strict": "get_peer_group_bfd_strict",
        "peer-group bfd strict hold-time": "get_peer_group_bfd_strict_hold_time",
        "peer-group solo": "get_peer_group_solo",
        "as-notation": "get_parameters_as_notation",
        "input-queue-limit": "get_parameters_input_queue_limit",
        "output-queue-limit": "get_parameters_output_queue_limit",
        "update-delay establish-wait": "get_parameters_update_delay_establish_wait",
        "update-delay max-delay": "get_parameters_update_delay_max_delay",
        "update-delay": "get_parameters_update_delay_delete",
        "bmp source-interface": "get_bmp_target_source_interface",
        "remote-as auto": "get_neighbor_remote_as_auto",
    }

    # Valueless control leaves under address-family l2vpn-evpn. Present on
    # both 1.4 and 1.5 (global and VRF). advertise-pip takes an IPv4 address
    # and has its own path method.
    _L2VPN_EVPN_CONTROL_FLAGS = (
        "advertise-all-vni",
        "advertise-default-gw",
        "advertise-svi-ip",
        "rt-auto-derive",
        "disable-ead-evi-rx",
        "disable-ead-evi-tx",
    )

    # Valueless leaves under address-family l2vpn-evpn vni <n> (both labs).
    _L2VPN_EVPN_VNI_FLAGS = ("advertise-default-gw", "advertise-svi-ip")

    # neighbor|peer-group <x> local-role (both labs).
    _LOCAL_ROLES = ("customer", "peer", "provider", "rs-client", "rs-server")

    # bmp target <t> monitor <afi> (both labs).
    _BMP_MONITOR_AFIS = ("ipv4-unicast", "ipv6-unicast")

    # Inclusive bounds of the numeric leaves, from the lab val_help lines
    # (the same on 1.4 and 1.5, global and VRF). A leaf that also takes 0
    # ("disable") starts at 0. Neighbor and peer-group leaves share a key.
    _RANGES: Dict[str, Tuple[int, int]] = {
        # system-as, remote-as, local-as, confederation identifier and peers
        "asn": (1, 4294967294),
        "timers_keepalive": (1, 65535),
        "timers_holdtime": (0, 65535),
        "timers_connect": (0, 65535),
        "default_local_pref": (0, 4294967295),
        "minimum_holdtime": (1, 65535),
        "conditional_advertisement_timer": (5, 240),
        "dampening_half_life": (1, 45),
        "dampening_max_suppress_time": (1, 255),
        "dampening_re_use": (1, 20000),
        "dampening_start_suppress_time": (1, 20000),
        # parameters distance and address-family distance, global and prefix
        "distance": (1, 255),
        "graceful_restart_stalepath_time": (1, 3600),
        "tcp_keepalive_idle": (1, 65535),
        "tcp_keepalive_interval": (1, 65535),
        "tcp_keepalive_probes": (1, 30),
        # neighbor, peer-group and BMP target port
        "port": (1, 65535),
        "ebgp_multihop": (1, 255),
        "advertisement_interval": (0, 600),
        "ttl_security_hops": (1, 254),
        "path_attribute": (1, 255),
        "allowas_in_number": (1, 10),
        "distribute_list": (1, 65535),
        # maximum-prefix and maximum-prefix-out
        "maximum_prefix": (1, 4294967295),
        "weight": (1, 65535),
        "maximum_paths": (1, 256),
        "redistribute_metric": (1, 4294967295),
        "redistribute_table": (1, 200),
        # vpn network label and label vpn export
        "label": (0, 1048575),
        "network_path_limit": (0, 255),
        # sid vpn export (address-family) and sid vpn per-vrf export
        "sid_index": (1, 1048575),
        "evi_limit": (1, 1000),
        "vni": (1, 16777215),
        "listen_limit": (1, 5000),
        "bmp_mirror_buffer_limit": (0, 4294967294),
        "bmp_min_retry": (100, 86400000),
        "bmp_max_retry": (100, 4294967295),
    }

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """``{min, max}`` of every numeric leaf this device has."""
        return {key: {"min": low, "max": high} for key, (low, high) in self._RANGES.items()}

    def _number(self, key: str, label: str, value: str) -> str:
        """A numeric leaf inside its ``ranges()`` bounds; ``label`` is the CLI leaf."""
        return number(label, value, self.ranges()[key])

    def _stored_number(self, key: str, label: str, value: str) -> str:
        """A numeric tag that already exists, in its stored spelling.

        The CLI stores ``0100`` as its own tag, so a path that names an
        existing tag takes leading zeros.
        """
        return padded_number(label, value, self.ranges()[key])

    def export_keywords(self) -> List[str]:
        """Keywords ``label vpn export`` and the ``sid ... export`` leaves take
        instead of a number (both labs)."""
        return ["auto"]

    def _number_or_keyword(self, key: str, label: str, value: str) -> str:
        return value if value in self.export_keywords() else self._number(key, label, value)

    def remote_as_keywords(self) -> List[str]:
        """``remote-as`` values other than a number that both labs take."""
        return ["external", "internal"]

    def _prefix(self, label: str, family: str, value: str) -> str:
        """A prefix tag of one family, as the lab prefix validators take it."""
        return prefix_value(label, value, "ipv6" if family.startswith("ipv6") else "ipv4")

    def _any_prefix(self, label: str, value: str) -> str:
        """A prefix tag that is IPv4 or IPv6 (``listen range``)."""
        return self._prefix(label, "ipv6" if ":" in value else "ipv4", value)

    def _address_or_interface(self, label: str, value: str) -> str:
        """``update-source``: one of the router's addresses, or an interface."""
        try:
            return interface_name(label, value)
        except ValueError:
            raise ValueError(f"{label} must be an IP address or an interface name") from None

    def _words(self, label: str, value: str) -> str:
        """One value leaf that holds a space-separated list (``route-target vpn``)."""
        for item in value.split(" "):
            word(label, item)
        return value

    def local_roles(self) -> List[str]:
        return list(self._LOCAL_ROLES)

    def _require_local_role(self, role: str) -> None:
        if role not in self.local_roles():
            raise ValueError(f"local-role {role} is not supported on this device")

    def bmp_monitor_afis(self) -> List[str]:
        return list(self._BMP_MONITOR_AFIS)

    def _require_bmp_monitor_afi(self, afi: str) -> None:
        if afi not in self.bmp_monitor_afis():
            raise ValueError(f"BMP monitor address-family {afi} is not supported on this device")

    def path_attribute_discard_safe(self) -> bool:
        # FRR bgpd aborts when a stored path-attribute discard value is
        # removed or changed, on both labs (issue #1952).
        return False

    def redistribute_ipv4_protocols(self) -> FrozenSet[str]:
        return frozenset(self._REDIST_IPV4)

    def redistribute_ipv6_protocols(self) -> FrozenSet[str]:
        return frozenset(self._REDIST_IPV6)

    def redistribute_protocols(self, afi: str) -> FrozenSet[str]:
        if afi == "ipv6-unicast":
            return self.redistribute_ipv6_protocols()
        if afi == "ipv4-unicast":
            return self.redistribute_ipv4_protocols()
        return frozenset()

    def _require_redistribute(self, afi: str, protocol: str) -> None:
        if protocol not in self.redistribute_protocols(afi):
            raise ValueError(
                f"redistribute {protocol} is not supported on this device")

    def redistribute_table_afis(self) -> FrozenSet[str]:
        return frozenset(self._TABLE_AFIS)

    def vrf_l2vpn_evpn_advertise_pip(self) -> bool:
        """Whether ``address-family l2vpn-evpn advertise-pip`` commits below a
        VRF. It does on 1.4; the global leaf commits on both labs."""
        return True

    def vrf_redistribute_table_afis(self) -> FrozenSet[str]:
        """AFIs with ``redistribute table`` below a VRF. 1.4 fails the commit
        under ``vrf name <v> protocols bgp`` while the global leaf commits."""
        return frozenset()

    def _require_redistribute_table(self, afi: str) -> None:
        if afi not in self.redistribute_table_afis():
            raise ValueError(
                f"redistribute table is not supported for {afi} on this device")

    def maximum_paths_afis(self) -> FrozenSet[str]:
        return frozenset(self._MAXIMUM_PATHS_AFIS)

    def _require_maximum_paths(self, afi: str) -> None:
        if afi not in self.maximum_paths_afis():
            raise ValueError(
                f"maximum-paths is not supported for {afi} on this device")

    def address_families(self) -> List[str]:
        return list(self._AF_LEAVES)

    def af_leaves(self, afi: str) -> FrozenSet[str]:
        return frozenset(self._AF_LEAVES.get(afi, ()))

    def _require_af_leaf(self, afi: str, leaf: str) -> None:
        if leaf not in self.af_leaves(afi):
            raise ValueError(
                f"{leaf} is not supported for address-family {afi} on this device")

    def neighbor_address_families(self) -> List[str]:
        return list(self._NEIGHBOR_AF_LEAVES)

    def neighbor_af_leaves(self, afi: str) -> FrozenSet[str]:
        return frozenset(self._NEIGHBOR_AF_LEAVES.get(afi, ()))

    def _require_neighbor_af_leaf(self, afi: str, leaf: str) -> None:
        if leaf not in self.neighbor_af_leaves(afi):
            raise ValueError(
                f"{leaf} is not supported for neighbor address-family {afi} on this device")

    def peer_group_address_families(self) -> List[str]:
        return list(self._PEER_GROUP_AFIS)

    def peer_group_af_leaves(self, afi: str) -> FrozenSet[str]:
        if afi not in self._PEER_GROUP_AFIS:
            return frozenset()
        return self.neighbor_af_leaves(afi)

    def _require_peer_group_af_leaf(self, afi: str, leaf: str) -> None:
        if leaf not in self.peer_group_af_leaves(afi):
            raise ValueError(
                f"{leaf} is not supported for peer-group address-family {afi} on this device")

    def as_notation_values(self) -> List[str]:
        return []

    def bestpath_bandwidth_values(self) -> List[str]:
        return ["default-weight-for-missing", "ignore", "skip-missing"]

    def bestpath_med_values(self) -> List[str]:
        return ["confed", "missing-as-worst"]

    def graceful_restart_values(self) -> List[str]:
        """Neighbor and peer-group ``graceful-restart`` values (both labs)."""
        return ["enable", "disable", "restart-helper"]

    def labeled_unicast_values(self) -> List[str]:
        """``parameters labeled-unicast`` values (both labs)."""
        return ["explicit-null", "ipv4-explicit-null", "ipv6-explicit-null"]

    def _require_graceful_restart(self, value: str) -> None:
        if value not in self.graceful_restart_values():
            raise ValueError(
                f"graceful-restart {value} is not supported on this device")

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only leaves this device has.

        Each one is a path method on the version subclass. Capabilities and
        the builder read this set instead of the version string.
        """
        return frozenset(
            node
            for node, method in self._VERSIONED_NODES.items()
            if callable(getattr(self, method, None))
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"{node} is not supported on this device")

    def parse_config(self, full_config: Any) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_bgp_config

        return parse_bgp_config(self, full_config)

    def bmp_monitor_policies(self) -> FrozenSet[str]:
        return frozenset(self._BMP_MONITOR_POLICIES)

    def _require_bmp_monitor_policy(self, policy: str) -> None:
        if policy not in self.bmp_monitor_policies():
            raise ValueError(
                f"BMP monitor policy {policy} is not supported on this device")

    def l2vpn_evpn_control_flags(self) -> FrozenSet[str]:
        return frozenset(self._L2VPN_EVPN_CONTROL_FLAGS)

    def _require_l2vpn_evpn_control_flag(self, flag: str) -> None:
        if flag not in self.l2vpn_evpn_control_flags():
            raise ValueError(
                f"l2vpn-evpn flag {flag} is not supported on this device")

    def l2vpn_evpn_vni_flags(self) -> FrozenSet[str]:
        return frozenset(self._L2VPN_EVPN_VNI_FLAGS)

    def _require_l2vpn_evpn_vni_flag(self, flag: str) -> None:
        if flag not in self.l2vpn_evpn_vni_flags():
            raise ValueError(
                f"l2vpn-evpn vni flag {flag} is not supported on this device")

    # ========================================================================
    # Helper base paths
    # ========================================================================

    def _bgp(self) -> List[str]:
        return ["protocols", "bgp"]

    def _neighbor(self, neighbor: str) -> List[str]:
        return ["protocols", "bgp", "neighbor", word("neighbor", neighbor)]

    def _peer_group(self, name: str) -> List[str]:
        return ["protocols", "bgp", "peer-group", word("peer-group", name)]

    def _af(self, afi: str) -> List[str]:
        if afi not in self.address_families():
            raise ValueError(f"address-family {afi} is not supported on this device")
        return ["protocols", "bgp", "address-family", afi]

    def _neighbor_af(self, neighbor: str, afi: str) -> List[str]:
        if afi not in self.neighbor_address_families():
            raise ValueError(f"neighbor address-family {afi} is not supported on this device")
        return self._neighbor(neighbor) + ["address-family", afi]

    def _peer_group_af(self, name: str, afi: str) -> List[str]:
        if afi not in self.peer_group_address_families():
            raise ValueError(f"peer-group address-family {afi} is not supported on this device")
        return self._peer_group(name) + ["address-family", afi]

    def _bmp_target(self, name: str) -> List[str]:
        return ["protocols", "bgp", "bmp", "target", word("bmp target", name)]

    def _interface_node(self, interface: str) -> List[str]:
        return ["protocols", "bgp", "interface", interface_name("interface", interface)]

    # ========================================================================
    # System-level paths
    # ========================================================================

    def get_system_as(self, value: str) -> List[str]:
        return self._bgp() + ["system-as", self._number("asn", "system-as", value)]

    def get_system_as_delete(self) -> List[str]:
        return self._bgp() + ["system-as"]

    def get_bgp_delete(self) -> List[str]:
        """The whole protocol node."""
        return self._bgp()

    # ========================================================================
    # Timers
    # ========================================================================

    def get_timers_keepalive(self, value: str) -> List[str]:
        return self._bgp() + ["timers", "keepalive", self._number("timers_keepalive", "timers keepalive", value)]

    def get_timers_keepalive_delete(self) -> List[str]:
        return self._bgp() + ["timers", "keepalive"]

    def get_timers_holdtime(self, value: str) -> List[str]:
        return self._bgp() + ["timers", "holdtime", self._number("timers_holdtime", "timers holdtime", value)]

    def get_timers_holdtime_delete(self) -> List[str]:
        return self._bgp() + ["timers", "holdtime"]

    def get_timers_delete(self) -> List[str]:
        return self._bgp() + ["timers"]

    # ========================================================================
    # Parameters
    # ========================================================================

    def get_parameters_router_id(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "router-id", ipv4_address("parameters router-id", value)]

    def get_parameters_router_id_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "router-id"]

    def get_parameters_delete(self) -> List[str]:
        """The whole ``parameters`` node."""
        return self._bgp() + ["parameters"]

    def get_parameters_cluster_id(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "cluster-id", ipv4_address("parameters cluster-id", value)]

    def get_parameters_cluster_id_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "cluster-id"]

    def get_parameters_default_local_pref(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "default", "local-pref", self._number("default_local_pref", "parameters default local-pref", value)]

    def get_parameters_default_local_pref_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "default", "local-pref"]

    def get_parameters_default_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "default"]

    def get_parameters_minimum_holdtime(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "minimum-holdtime", self._number("minimum_holdtime", "parameters minimum-holdtime", value)]

    def get_parameters_minimum_holdtime_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "minimum-holdtime"]

    def get_parameters_labeled_unicast(self, value: str) -> List[str]:
        if value not in self.labeled_unicast_values():
            raise ValueError(
                f"labeled-unicast {value} is not supported on this device")
        return self._bgp() + ["parameters", "labeled-unicast", value]

    def get_parameters_labeled_unicast_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "labeled-unicast"]

    # Boolean parameter flags
    def get_parameters_flag(self, flag: str) -> List[str]:
        return self._bgp() + ["parameters", flag]

    # Bestpath parameters
    def get_parameters_bestpath_as_path(self, option: str) -> List[str]:
        return self._bgp() + ["parameters", "bestpath", "as-path", option]

    def get_parameters_bestpath_bandwidth(self, value: str) -> List[str]:
        if value not in self.bestpath_bandwidth_values():
            raise ValueError(
                f"bestpath bandwidth {value} is not supported on this device")
        return self._bgp() + ["parameters", "bestpath", "bandwidth", value]

    def get_parameters_bestpath_bandwidth_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "bestpath", "bandwidth"]

    def get_parameters_bestpath_compare_routerid(self) -> List[str]:
        return self._bgp() + ["parameters", "bestpath", "compare-routerid"]

    def get_parameters_bestpath_med(self, option: str) -> List[str]:
        if option not in self.bestpath_med_values():
            raise ValueError(
                f"bestpath med {option} is not supported on this device")
        return self._bgp() + ["parameters", "bestpath", "med", option]

    def get_parameters_bestpath_peer_type_multipath_relax(self) -> List[str]:
        return self._bgp() + ["parameters", "bestpath", "peer-type", "multipath-relax"]

    def get_parameters_bestpath_as_path_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "bestpath", "as-path"]

    def get_parameters_bestpath_peer_type_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "bestpath", "peer-type"]

    def get_parameters_bestpath_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "bestpath"]

    # Confederation
    def get_parameters_confederation_identifier(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "confederation", "identifier", self._number("asn", "parameters confederation identifier", value)]

    def get_parameters_confederation_identifier_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "confederation", "identifier"]

    def get_parameters_confederation_peers(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "confederation", "peers", self._number("asn", "parameters confederation peers", value)]

    def get_parameters_confederation_peers_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "confederation", "peers"]

    def get_parameters_confederation_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "confederation"]

    # Dampening
    def get_parameters_dampening_half_life(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "dampening", "half-life", self._number("dampening_half_life", "parameters dampening half-life", value)]

    def get_parameters_dampening_re_use(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "dampening", "re-use", self._number("dampening_re_use", "parameters dampening re-use", value)]

    def get_parameters_dampening_start_suppress_time(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "dampening", "start-suppress-time", self._number("dampening_start_suppress_time", "parameters dampening start-suppress-time", value)]

    def get_parameters_dampening_max_suppress_time(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "dampening", "max-suppress-time", self._number("dampening_max_suppress_time", "parameters dampening max-suppress-time", value)]

    def get_parameters_dampening_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "dampening"]

    # Distance
    def get_parameters_distance_global_external(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "distance", "global", "external", self._number("distance", "parameters distance global external", value)]

    def get_parameters_distance_global_internal(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "distance", "global", "internal", self._number("distance", "parameters distance global internal", value)]

    def get_parameters_distance_global_local(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "distance", "global", "local", self._number("distance", "parameters distance global local", value)]

    def get_parameters_distance_global_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "distance", "global"]

    def get_parameters_distance_prefix(self, prefix: str, distance: str) -> List[str]:
        return self._bgp() + ["parameters", "distance", "prefix", self._prefix("parameters distance prefix", "ipv4", prefix), "distance", self._number("distance", "parameters distance prefix distance", distance)]

    def get_parameters_distance_prefix_delete(self, prefix: str) -> List[str]:
        return self._bgp() + ["parameters", "distance", "prefix", word("parameters distance prefix", prefix)]

    def get_parameters_distance_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "distance"]

    # Graceful restart
    def get_parameters_graceful_restart_stalepath_time(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "graceful-restart", "stalepath-time", self._number("graceful_restart_stalepath_time", "parameters graceful-restart stalepath-time", value)]

    def get_parameters_graceful_restart_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "graceful-restart"]

    # Conditional advertisement
    def get_parameters_conditional_advertisement_timer(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "conditional-advertisement", "timer", self._number("conditional_advertisement_timer", "parameters conditional-advertisement timer", value)]

    def get_parameters_conditional_advertisement_timer_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "conditional-advertisement", "timer"]

    def get_parameters_conditional_advertisement_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "conditional-advertisement"]

    # TCP keepalive
    def get_parameters_tcp_keepalive_idle(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "tcp-keepalive", "idle", self._number("tcp_keepalive_idle", "parameters tcp-keepalive idle", value)]

    def get_parameters_tcp_keepalive_interval(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "tcp-keepalive", "interval", self._number("tcp_keepalive_interval", "parameters tcp-keepalive interval", value)]

    def get_parameters_tcp_keepalive_probes(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "tcp-keepalive", "probes", self._number("tcp_keepalive_probes", "parameters tcp-keepalive probes", value)]

    def get_parameters_tcp_keepalive_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "tcp-keepalive"]

    # ========================================================================
    # Neighbor paths
    # ========================================================================

    def get_neighbor(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor)

    def _require_remote_as(self, value: str) -> None:
        # Neighbor, peer-group and interface remote-as: 1.4 takes external,
        # internal or a number; 1.5 also takes auto.
        if value == "auto":
            self.require_node("remote-as auto")
        elif value not in self.remote_as_keywords():
            self._number("asn", "remote-as", value)

    def get_neighbor_remote_as(self, neighbor: str, value: str) -> List[str]:
        self._require_remote_as(value)
        return self._neighbor(neighbor) + ["remote-as", value]

    def get_neighbor_remote_as_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["remote-as"]

    def get_neighbor_description(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["description", description(value)]

    def get_neighbor_description_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["description"]

    def get_neighbor_peer_group(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["peer-group", word("peer-group", value)]

    def get_neighbor_peer_group_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["peer-group"]

    def get_neighbor_update_source(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["update-source", self._address_or_interface("update-source", value)]

    def get_neighbor_update_source_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["update-source"]

    def get_neighbor_password(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["password", secret("password", value)]

    def get_neighbor_password_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["password"]

    def get_neighbor_port(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["port", self._number("port", "port", value)]

    def get_neighbor_port_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["port"]

    def get_neighbor_shutdown(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["shutdown"]

    def get_neighbor_passive(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["passive"]

    def get_neighbor_solo(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["solo"]

    def get_neighbor_enforce_first_as(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["enforce-first-as"]

    def get_neighbor_override_capability(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["override-capability"]

    def get_neighbor_strict_capability_match(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["strict-capability-match"]

    def get_neighbor_disable_capability_negotiation(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["disable-capability-negotiation"]

    def get_neighbor_disable_connected_check(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["disable-connected-check"]

    def get_neighbor_ebgp_multihop(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["ebgp-multihop", self._number("ebgp_multihop", "ebgp-multihop", value)]

    def get_neighbor_ebgp_multihop_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["ebgp-multihop"]

    def get_neighbor_advertisement_interval(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["advertisement-interval", self._number("advertisement_interval", "advertisement-interval", value)]

    def get_neighbor_advertisement_interval_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["advertisement-interval"]

    # Neighbor BFD
    def get_neighbor_bfd(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["bfd"]

    def get_neighbor_bfd_check_control_plane_failure(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["bfd", "check-control-plane-failure"]

    def get_neighbor_bfd_profile(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["bfd", "profile", bfd_profile_name("bfd profile", value)]

    def get_neighbor_bfd_profile_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["bfd", "profile"]

    def get_neighbor_bfd_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["bfd"]

    # Neighbor capability
    def get_neighbor_capability_dynamic(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["capability", "dynamic"]

    def get_neighbor_capability_extended_nexthop(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["capability", "extended-nexthop"]

    def get_neighbor_capability_software_version(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["capability", "software-version"]

    def get_neighbor_capability_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["capability"]

    # Neighbor graceful-restart
    def get_neighbor_graceful_restart(self, neighbor: str, value: str) -> List[str]:
        self._require_graceful_restart(value)
        return self._neighbor(neighbor) + ["graceful-restart", value]

    def get_neighbor_graceful_restart_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["graceful-restart"]

    # Neighbor local-as
    def get_neighbor_local_as(self, neighbor: str, asn: str) -> List[str]:
        return self._neighbor(neighbor) + ["local-as", self._number("asn", "local-as", asn)]

    def get_neighbor_local_as_no_prepend(self, neighbor: str, asn: str) -> List[str]:
        return self.get_neighbor_local_as(neighbor, asn) + ["no-prepend"]

    def get_neighbor_local_as_no_prepend_replace_as(self, neighbor: str, asn: str) -> List[str]:
        return self.get_neighbor_local_as_no_prepend(neighbor, asn) + ["replace-as"]

    def get_neighbor_local_as_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["local-as"]

    # Neighbor local-role
    def get_neighbor_local_role(self, neighbor: str, role: str) -> List[str]:
        self._require_local_role(role)
        return self._neighbor(neighbor) + ["local-role", role]

    def get_neighbor_local_role_strict(self, neighbor: str, role: str) -> List[str]:
        return self.get_neighbor_local_role(neighbor, role) + ["strict"]

    def get_neighbor_local_role_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["local-role"]

    # Neighbor timers
    def get_neighbor_timers_connect(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["timers", "connect", self._number("timers_connect", "timers connect", value)]

    def get_neighbor_timers_keepalive(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["timers", "keepalive", self._number("timers_keepalive", "timers keepalive", value)]

    def get_neighbor_timers_holdtime(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["timers", "holdtime", self._number("timers_holdtime", "timers holdtime", value)]

    def get_neighbor_timers_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["timers"]

    # Neighbor TTL security
    def get_neighbor_ttl_security_hops(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["ttl-security", "hops", self._number("ttl_security_hops", "ttl-security hops", value)]

    def get_neighbor_ttl_security_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["ttl-security"]

    # Neighbor interface

    def get_neighbor_interface_remote_as(self, neighbor: str, value: str) -> List[str]:
        self._require_remote_as(value)
        return self._neighbor(neighbor) + ["interface", "remote-as", value]

    def get_neighbor_interface_peer_group(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["interface", "peer-group", word("interface peer-group", value)]

    def get_neighbor_interface_source_interface(self, neighbor: str, value: str) -> List[str]:
        # The device refuses the leaf for a neighbor named by an interface.
        try:
            ipaddress.ip_address(neighbor)
        except ValueError:
            raise ValueError("interface source-interface needs a neighbor that is an IP address") from None
        return self._neighbor(neighbor) + [
            "interface", "source-interface", interface_name("interface source-interface", value),
        ]

    def get_neighbor_interface_source_interface_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["interface", "source-interface"]

    def get_neighbor_interface_v6only_remote_as(self, neighbor: str, value: str) -> List[str]:
        self._require_remote_as(value)
        return self._neighbor(neighbor) + ["interface", "v6only", "remote-as", value]

    def get_neighbor_interface_v6only_peer_group(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["interface", "v6only", "peer-group", word("interface v6only peer-group", value)]

    def get_neighbor_interface_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["interface"]

    def get_neighbor_interface_remote_as_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["interface", "remote-as"]

    def get_neighbor_interface_peer_group_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["interface", "peer-group"]

    def get_neighbor_interface_v6only_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["interface", "v6only"]

    def get_neighbor_interface_v6only_remote_as_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["interface", "v6only", "remote-as"]

    def get_neighbor_interface_v6only_peer_group_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["interface", "v6only", "peer-group"]

    # Neighbor path-attribute
    def get_neighbor_path_attribute_discard(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["path-attribute", "discard", self._number("path_attribute", "path-attribute discard", value)]

    def get_neighbor_path_attribute_treat_as_withdraw(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["path-attribute", "treat-as-withdraw", self._number("path_attribute", "path-attribute treat-as-withdraw", value)]

    def get_neighbor_path_attribute_discard_delete(self, neighbor: str, value: str) -> List[str]:
        """One value of the ``multi:`` discard list; the others stay."""
        return self.get_neighbor_path_attribute_discard(neighbor, value)

    def get_neighbor_path_attribute_treat_as_withdraw_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["path-attribute", "treat-as-withdraw"]

    def get_neighbor_path_attribute_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["path-attribute"]

    # ========================================================================
    # Neighbor Address-Family paths (generic for any AFI)
    # ========================================================================

    def get_neighbor_af(self, neighbor: str, afi: str) -> List[str]:
        return self._neighbor_af(neighbor, afi)

    def get_neighbor_af_route_map_export(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "route-map")
        return self._neighbor_af(neighbor, afi) + ["route-map", "export", word("route-map export", value)]

    def get_neighbor_af_route_map_import(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "route-map")
        return self._neighbor_af(neighbor, afi) + ["route-map", "import", word("route-map import", value)]

    def get_neighbor_af_route_map_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "route-map")
        return self._neighbor_af(neighbor, afi) + ["route-map"]

    def get_neighbor_af_route_map_import_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "route-map")
        return self._neighbor_af(neighbor, afi) + ["route-map", "import"]

    def get_neighbor_af_route_map_export_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "route-map")
        return self._neighbor_af(neighbor, afi) + ["route-map", "export"]

    def get_neighbor_af_prefix_list_export(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "prefix-list")
        return self._neighbor_af(neighbor, afi) + ["prefix-list", "export", word("prefix-list export", value)]

    def get_neighbor_af_prefix_list_import(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "prefix-list")
        return self._neighbor_af(neighbor, afi) + ["prefix-list", "import", word("prefix-list import", value)]

    def get_neighbor_af_prefix_list_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "prefix-list")
        return self._neighbor_af(neighbor, afi) + ["prefix-list"]

    def get_neighbor_af_prefix_list_import_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "prefix-list")
        return self._neighbor_af(neighbor, afi) + ["prefix-list", "import"]

    def get_neighbor_af_prefix_list_export_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "prefix-list")
        return self._neighbor_af(neighbor, afi) + ["prefix-list", "export"]

    def get_neighbor_af_filter_list_export(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "filter-list")
        return self._neighbor_af(neighbor, afi) + ["filter-list", "export", word("filter-list export", value)]

    def get_neighbor_af_filter_list_import(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "filter-list")
        return self._neighbor_af(neighbor, afi) + ["filter-list", "import", word("filter-list import", value)]

    def get_neighbor_af_filter_list_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "filter-list")
        return self._neighbor_af(neighbor, afi) + ["filter-list"]

    def get_neighbor_af_filter_list_import_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "filter-list")
        return self._neighbor_af(neighbor, afi) + ["filter-list", "import"]

    def get_neighbor_af_filter_list_export_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "filter-list")
        return self._neighbor_af(neighbor, afi) + ["filter-list", "export"]

    def get_neighbor_af_distribute_list_export(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "distribute-list")
        return self._neighbor_af(neighbor, afi) + ["distribute-list", "export", self._number("distribute_list", "distribute-list export", value)]

    def get_neighbor_af_distribute_list_import(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "distribute-list")
        return self._neighbor_af(neighbor, afi) + ["distribute-list", "import", self._number("distribute_list", "distribute-list import", value)]

    def get_neighbor_af_distribute_list_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "distribute-list")
        return self._neighbor_af(neighbor, afi) + ["distribute-list"]

    def get_neighbor_af_distribute_list_import_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "distribute-list")
        return self._neighbor_af(neighbor, afi) + ["distribute-list", "import"]

    def get_neighbor_af_distribute_list_export_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "distribute-list")
        return self._neighbor_af(neighbor, afi) + ["distribute-list", "export"]

    def get_neighbor_af_soft_reconfiguration_inbound(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "soft-reconfiguration")
        return self._neighbor_af(neighbor, afi) + ["soft-reconfiguration", "inbound"]

    def get_neighbor_af_route_reflector_client(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "route-reflector-client")
        return self._neighbor_af(neighbor, afi) + ["route-reflector-client"]

    def get_neighbor_af_route_server_client(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "route-server-client")
        return self._neighbor_af(neighbor, afi) + ["route-server-client"]

    def get_neighbor_af_nexthop_self(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "nexthop-self")
        return self._neighbor_af(neighbor, afi) + ["nexthop-self"]

    def get_neighbor_af_nexthop_self_force(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "nexthop-self")
        return self._neighbor_af(neighbor, afi) + ["nexthop-self", "force"]

    def get_neighbor_af_addpath_tx_all(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "addpath-tx-all")
        return self._neighbor_af(neighbor, afi) + ["addpath-tx-all"]

    def get_neighbor_af_addpath_tx_per_as(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "addpath-tx-per-as")
        return self._neighbor_af(neighbor, afi) + ["addpath-tx-per-as"]

    def get_neighbor_af_allowas_in_number(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "allowas-in")
        return self._neighbor_af(neighbor, afi) + ["allowas-in", "number", self._number("allowas_in_number", "allowas-in number", value)]

    def get_neighbor_af_allowas_in_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "allowas-in")
        return self._neighbor_af(neighbor, afi) + ["allowas-in"]

    def get_neighbor_af_as_override(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "as-override")
        return self._neighbor_af(neighbor, afi) + ["as-override"]

    def get_neighbor_af_attribute_unchanged_as_path(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "attribute-unchanged")
        return self._neighbor_af(neighbor, afi) + ["attribute-unchanged", "as-path"]

    def get_neighbor_af_attribute_unchanged_med(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "attribute-unchanged")
        return self._neighbor_af(neighbor, afi) + ["attribute-unchanged", "med"]

    def get_neighbor_af_attribute_unchanged_next_hop(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "attribute-unchanged")
        return self._neighbor_af(neighbor, afi) + ["attribute-unchanged", "next-hop"]

    def get_neighbor_af_attribute_unchanged_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "attribute-unchanged")
        return self._neighbor_af(neighbor, afi) + ["attribute-unchanged"]

    def get_neighbor_af_default_originate(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "default-originate")
        return self._neighbor_af(neighbor, afi) + ["default-originate"]

    def get_neighbor_af_default_originate_route_map(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "default-originate")
        return self._neighbor_af(neighbor, afi) + ["default-originate", "route-map", word("default-originate route-map", value)]

    def get_neighbor_af_default_originate_route_map_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "default-originate")
        return self._neighbor_af(neighbor, afi) + ["default-originate", "route-map"]

    def get_neighbor_af_default_originate_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "default-originate")
        return self._neighbor_af(neighbor, afi) + ["default-originate"]

    def get_neighbor_af_maximum_prefix(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "maximum-prefix")
        return self._neighbor_af(neighbor, afi) + ["maximum-prefix", self._number("maximum_prefix", "maximum-prefix", value)]

    def get_neighbor_af_maximum_prefix_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "maximum-prefix")
        return self._neighbor_af(neighbor, afi) + ["maximum-prefix"]

    def get_neighbor_af_maximum_prefix_out(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "maximum-prefix-out")
        return self._neighbor_af(neighbor, afi) + ["maximum-prefix-out", self._number("maximum_prefix", "maximum-prefix-out", value)]

    def get_neighbor_af_maximum_prefix_out_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "maximum-prefix-out")
        return self._neighbor_af(neighbor, afi) + ["maximum-prefix-out"]

    def get_neighbor_af_remove_private_as(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "remove-private-as")
        return self._neighbor_af(neighbor, afi) + ["remove-private-as"]

    def get_neighbor_af_remove_private_as_all(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "remove-private-as")
        return self._neighbor_af(neighbor, afi) + ["remove-private-as", "all"]

    def get_neighbor_af_remove_private_as_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "remove-private-as")
        return self._neighbor_af(neighbor, afi) + ["remove-private-as"]

    def get_neighbor_af_disable_send_community_extended(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "disable-send-community")
        return self._neighbor_af(neighbor, afi) + ["disable-send-community", "extended"]

    def get_neighbor_af_disable_send_community_standard(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "disable-send-community")
        return self._neighbor_af(neighbor, afi) + ["disable-send-community", "standard"]

    def get_neighbor_af_disable_send_community_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "disable-send-community")
        return self._neighbor_af(neighbor, afi) + ["disable-send-community"]

    def get_neighbor_af_weight(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "weight")
        return self._neighbor_af(neighbor, afi) + ["weight", self._number("weight", "weight", value)]

    def get_neighbor_af_weight_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "weight")
        return self._neighbor_af(neighbor, afi) + ["weight"]

    def get_neighbor_af_unsuppress_map(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "unsuppress-map")
        return self._neighbor_af(neighbor, afi) + ["unsuppress-map", word("unsuppress-map", value)]

    def get_neighbor_af_unsuppress_map_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "unsuppress-map")
        return self._neighbor_af(neighbor, afi) + ["unsuppress-map"]

    def get_neighbor_af_conditionally_advertise_advertise_map(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "conditionally-advertise")
        return self._neighbor_af(neighbor, afi) + ["conditionally-advertise", "advertise-map", word("conditionally-advertise advertise-map", value)]

    def get_neighbor_af_conditionally_advertise_exist_map(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "conditionally-advertise")
        return self._neighbor_af(neighbor, afi) + ["conditionally-advertise", "exist-map", word("conditionally-advertise exist-map", value)]

    def get_neighbor_af_conditionally_advertise_non_exist_map(self, neighbor: str, afi: str, value: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "conditionally-advertise")
        return self._neighbor_af(neighbor, afi) + ["conditionally-advertise", "non-exist-map", word("conditionally-advertise non-exist-map", value)]

    def get_neighbor_af_conditionally_advertise_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "conditionally-advertise")
        return self._neighbor_af(neighbor, afi) + ["conditionally-advertise"]

    def get_neighbor_af_conditionally_advertise_exist_map_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "conditionally-advertise")
        return self._neighbor_af(neighbor, afi) + ["conditionally-advertise", "exist-map"]

    def get_neighbor_af_conditionally_advertise_non_exist_map_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "conditionally-advertise")
        return self._neighbor_af(neighbor, afi) + ["conditionally-advertise", "non-exist-map"]

    # IPv6-specific: nexthop-local unchanged
    def get_neighbor_af_nexthop_local_unchanged(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "nexthop-local")
        return self._neighbor_af(neighbor, afi) + ["nexthop-local", "unchanged"]

    # Capability ORF
    def get_neighbor_af_capability_orf_prefix_list_receive(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "capability")
        return self._neighbor_af(neighbor, afi) + ["capability", "orf", "prefix-list", "receive"]

    def get_neighbor_af_capability_orf_prefix_list_send(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "capability")
        return self._neighbor_af(neighbor, afi) + ["capability", "orf", "prefix-list", "send"]

    def get_neighbor_af_capability_orf_prefix_list_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "capability")
        return self._neighbor_af(neighbor, afi) + ["capability", "orf", "prefix-list"]

    def get_neighbor_af_capability_orf_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "capability")
        return self._neighbor_af(neighbor, afi) + ["capability", "orf"]

    def get_neighbor_af_capability_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "capability")
        return self._neighbor_af(neighbor, afi) + ["capability"]

    def get_neighbor_af_soft_reconfiguration_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "soft-reconfiguration")
        return self._neighbor_af(neighbor, afi) + ["soft-reconfiguration"]

    def get_neighbor_af_nexthop_local_delete(self, neighbor: str, afi: str) -> List[str]:
        self._require_neighbor_af_leaf(afi, "nexthop-local")
        return self._neighbor_af(neighbor, afi) + ["nexthop-local"]

    def get_neighbor_address_family_delete(self, neighbor: str) -> List[str]:
        """The ``address-family`` node that holds every family of the peer."""
        return self._neighbor(neighbor) + ["address-family"]

    # ========================================================================
    # Peer-group paths (mirror neighbor paths but under peer-group)
    # ========================================================================

    def get_peer_group(self, name: str) -> List[str]:
        return self._peer_group(name)

    def get_peer_group_remote_as(self, name: str, value: str) -> List[str]:
        self._require_remote_as(value)
        return self._peer_group(name) + ["remote-as", value]

    def get_peer_group_remote_as_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["remote-as"]

    def get_peer_group_description(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["description", description(value)]

    def get_peer_group_description_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["description"]

    def get_peer_group_update_source(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["update-source", self._address_or_interface("update-source", value)]

    def get_peer_group_update_source_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["update-source"]

    def get_peer_group_password(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["password", secret("password", value)]

    def get_peer_group_password_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["password"]

    def get_peer_group_port(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["port", self._number("port", "port", value)]

    def get_peer_group_port_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["port"]

    def get_peer_group_shutdown(self, name: str) -> List[str]:
        return self._peer_group(name) + ["shutdown"]

    def get_peer_group_passive(self, name: str) -> List[str]:
        return self._peer_group(name) + ["passive"]

    def get_peer_group_override_capability(self, name: str) -> List[str]:
        return self._peer_group(name) + ["override-capability"]

    def get_peer_group_disable_capability_negotiation(self, name: str) -> List[str]:
        return self._peer_group(name) + ["disable-capability-negotiation"]

    def get_peer_group_disable_connected_check(self, name: str) -> List[str]:
        return self._peer_group(name) + ["disable-connected-check"]

    def get_peer_group_ebgp_multihop(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["ebgp-multihop", self._number("ebgp_multihop", "ebgp-multihop", value)]

    def get_peer_group_ebgp_multihop_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["ebgp-multihop"]

    def get_peer_group_bfd(self, name: str) -> List[str]:
        return self._peer_group(name) + ["bfd"]

    def get_peer_group_bfd_check_control_plane_failure(self, name: str) -> List[str]:
        return self._peer_group(name) + ["bfd", "check-control-plane-failure"]

    def get_peer_group_bfd_profile(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["bfd", "profile", bfd_profile_name("bfd profile", value)]

    def get_peer_group_bfd_profile_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["bfd", "profile"]

    def get_peer_group_bfd_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["bfd"]

    def get_peer_group_capability_dynamic(self, name: str) -> List[str]:
        return self._peer_group(name) + ["capability", "dynamic"]

    def get_peer_group_capability_extended_nexthop(self, name: str) -> List[str]:
        return self._peer_group(name) + ["capability", "extended-nexthop"]

    def get_peer_group_capability_software_version(self, name: str) -> List[str]:
        return self._peer_group(name) + ["capability", "software-version"]

    def get_peer_group_capability_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["capability"]

    def get_peer_group_graceful_restart(self, name: str, value: str) -> List[str]:
        self._require_graceful_restart(value)
        return self._peer_group(name) + ["graceful-restart", value]

    def get_peer_group_graceful_restart_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["graceful-restart"]

    def get_peer_group_local_as(self, name: str, asn: str) -> List[str]:
        return self._peer_group(name) + ["local-as", self._number("asn", "local-as", asn)]

    def get_peer_group_local_as_no_prepend(self, name: str, asn: str) -> List[str]:
        return self.get_peer_group_local_as(name, asn) + ["no-prepend"]

    def get_peer_group_local_as_no_prepend_replace_as(self, name: str, asn: str) -> List[str]:
        return self.get_peer_group_local_as_no_prepend(name, asn) + ["replace-as"]

    def get_peer_group_local_as_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["local-as"]

    def get_peer_group_local_role(self, name: str, role: str) -> List[str]:
        self._require_local_role(role)
        return self._peer_group(name) + ["local-role", role]

    def get_peer_group_local_role_strict(self, name: str, role: str) -> List[str]:
        return self.get_peer_group_local_role(name, role) + ["strict"]

    def get_peer_group_local_role_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["local-role"]

    def get_peer_group_ttl_security_hops(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["ttl-security", "hops", self._number("ttl_security_hops", "ttl-security hops", value)]

    def get_peer_group_ttl_security_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["ttl-security"]

    def get_peer_group_path_attribute_discard(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["path-attribute", "discard", self._number("path_attribute", "path-attribute discard", value)]

    def get_peer_group_path_attribute_treat_as_withdraw(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["path-attribute", "treat-as-withdraw", self._number("path_attribute", "path-attribute treat-as-withdraw", value)]

    def get_peer_group_path_attribute_discard_delete(self, name: str, value: str) -> List[str]:
        """One value of the ``multi:`` discard list; the others stay."""
        return self.get_peer_group_path_attribute_discard(name, value)

    def get_peer_group_path_attribute_treat_as_withdraw_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["path-attribute", "treat-as-withdraw"]

    def get_peer_group_path_attribute_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["path-attribute"]

    # ========================================================================
    # Peer-group Address-Family paths
    # ========================================================================

    def get_peer_group_af(self, name: str, afi: str) -> List[str]:
        return self._peer_group_af(name, afi)

    def get_peer_group_af_route_map_export(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "route-map")
        return self._peer_group_af(name, afi) + ["route-map", "export", word("route-map export", value)]

    def get_peer_group_af_route_map_import(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "route-map")
        return self._peer_group_af(name, afi) + ["route-map", "import", word("route-map import", value)]

    def get_peer_group_af_route_map_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "route-map")
        return self._peer_group_af(name, afi) + ["route-map"]

    def get_peer_group_af_route_map_import_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "route-map")
        return self._peer_group_af(name, afi) + ["route-map", "import"]

    def get_peer_group_af_route_map_export_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "route-map")
        return self._peer_group_af(name, afi) + ["route-map", "export"]

    def get_peer_group_af_prefix_list_export(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "prefix-list")
        return self._peer_group_af(name, afi) + ["prefix-list", "export", word("prefix-list export", value)]

    def get_peer_group_af_prefix_list_import(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "prefix-list")
        return self._peer_group_af(name, afi) + ["prefix-list", "import", word("prefix-list import", value)]

    def get_peer_group_af_prefix_list_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "prefix-list")
        return self._peer_group_af(name, afi) + ["prefix-list"]

    def get_peer_group_af_filter_list_export(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "filter-list")
        return self._peer_group_af(name, afi) + ["filter-list", "export", word("filter-list export", value)]

    def get_peer_group_af_filter_list_import(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "filter-list")
        return self._peer_group_af(name, afi) + ["filter-list", "import", word("filter-list import", value)]

    def get_peer_group_af_filter_list_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "filter-list")
        return self._peer_group_af(name, afi) + ["filter-list"]

    def get_peer_group_af_soft_reconfiguration_inbound(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "soft-reconfiguration")
        return self._peer_group_af(name, afi) + ["soft-reconfiguration", "inbound"]

    def get_peer_group_af_route_reflector_client(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "route-reflector-client")
        return self._peer_group_af(name, afi) + ["route-reflector-client"]

    def get_peer_group_af_route_server_client(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "route-server-client")
        return self._peer_group_af(name, afi) + ["route-server-client"]

    def get_peer_group_af_nexthop_self(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "nexthop-self")
        return self._peer_group_af(name, afi) + ["nexthop-self"]

    def get_peer_group_af_nexthop_self_force(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "nexthop-self")
        return self._peer_group_af(name, afi) + ["nexthop-self", "force"]

    def get_peer_group_af_addpath_tx_all(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "addpath-tx-all")
        return self._peer_group_af(name, afi) + ["addpath-tx-all"]

    def get_peer_group_af_addpath_tx_per_as(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "addpath-tx-per-as")
        return self._peer_group_af(name, afi) + ["addpath-tx-per-as"]

    def get_peer_group_af_allowas_in_number(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "allowas-in")
        return self._peer_group_af(name, afi) + ["allowas-in", "number", self._number("allowas_in_number", "allowas-in number", value)]

    def get_peer_group_af_allowas_in_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "allowas-in")
        return self._peer_group_af(name, afi) + ["allowas-in"]

    def get_peer_group_af_as_override(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "as-override")
        return self._peer_group_af(name, afi) + ["as-override"]

    def get_peer_group_af_attribute_unchanged_as_path(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "attribute-unchanged")
        return self._peer_group_af(name, afi) + ["attribute-unchanged", "as-path"]

    def get_peer_group_af_attribute_unchanged_med(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "attribute-unchanged")
        return self._peer_group_af(name, afi) + ["attribute-unchanged", "med"]

    def get_peer_group_af_attribute_unchanged_next_hop(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "attribute-unchanged")
        return self._peer_group_af(name, afi) + ["attribute-unchanged", "next-hop"]

    def get_peer_group_af_attribute_unchanged_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "attribute-unchanged")
        return self._peer_group_af(name, afi) + ["attribute-unchanged"]

    def get_peer_group_af_default_originate(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "default-originate")
        return self._peer_group_af(name, afi) + ["default-originate"]

    def get_peer_group_af_default_originate_route_map(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "default-originate")
        return self._peer_group_af(name, afi) + ["default-originate", "route-map", word("default-originate route-map", value)]

    def get_peer_group_af_default_originate_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "default-originate")
        return self._peer_group_af(name, afi) + ["default-originate"]

    def get_peer_group_af_maximum_prefix(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "maximum-prefix")
        return self._peer_group_af(name, afi) + ["maximum-prefix", self._number("maximum_prefix", "maximum-prefix", value)]

    def get_peer_group_af_maximum_prefix_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "maximum-prefix")
        return self._peer_group_af(name, afi) + ["maximum-prefix"]

    def get_peer_group_af_remove_private_as(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "remove-private-as")
        return self._peer_group_af(name, afi) + ["remove-private-as"]

    def get_peer_group_af_remove_private_as_all(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "remove-private-as")
        return self._peer_group_af(name, afi) + ["remove-private-as", "all"]

    def get_peer_group_af_remove_private_as_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "remove-private-as")
        return self._peer_group_af(name, afi) + ["remove-private-as"]

    def get_peer_group_af_disable_send_community_extended(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "disable-send-community")
        return self._peer_group_af(name, afi) + ["disable-send-community", "extended"]

    def get_peer_group_af_disable_send_community_standard(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "disable-send-community")
        return self._peer_group_af(name, afi) + ["disable-send-community", "standard"]

    def get_peer_group_af_disable_send_community_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "disable-send-community")
        return self._peer_group_af(name, afi) + ["disable-send-community"]

    def get_peer_group_af_weight(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "weight")
        return self._peer_group_af(name, afi) + ["weight", self._number("weight", "weight", value)]

    def get_peer_group_af_weight_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "weight")
        return self._peer_group_af(name, afi) + ["weight"]

    def get_peer_group_af_unsuppress_map(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "unsuppress-map")
        return self._peer_group_af(name, afi) + ["unsuppress-map", word("unsuppress-map", value)]

    def get_peer_group_af_unsuppress_map_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "unsuppress-map")
        return self._peer_group_af(name, afi) + ["unsuppress-map"]

    # Peer-group AF leaves with the same node as the neighbor AF leaf above.
    def get_peer_group_af_prefix_list_import_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "prefix-list")
        return self._peer_group_af(name, afi) + ["prefix-list", "import"]

    def get_peer_group_af_prefix_list_export_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "prefix-list")
        return self._peer_group_af(name, afi) + ["prefix-list", "export"]

    def get_peer_group_af_filter_list_import_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "filter-list")
        return self._peer_group_af(name, afi) + ["filter-list", "import"]

    def get_peer_group_af_filter_list_export_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "filter-list")
        return self._peer_group_af(name, afi) + ["filter-list", "export"]

    def get_peer_group_af_distribute_list_export(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "distribute-list")
        return self._peer_group_af(name, afi) + ["distribute-list", "export", self._number("distribute_list", "distribute-list export", value)]

    def get_peer_group_af_distribute_list_import(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "distribute-list")
        return self._peer_group_af(name, afi) + ["distribute-list", "import", self._number("distribute_list", "distribute-list import", value)]

    def get_peer_group_af_distribute_list_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "distribute-list")
        return self._peer_group_af(name, afi) + ["distribute-list"]

    def get_peer_group_af_distribute_list_import_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "distribute-list")
        return self._peer_group_af(name, afi) + ["distribute-list", "import"]

    def get_peer_group_af_distribute_list_export_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "distribute-list")
        return self._peer_group_af(name, afi) + ["distribute-list", "export"]

    def get_peer_group_af_default_originate_route_map_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "default-originate")
        return self._peer_group_af(name, afi) + ["default-originate", "route-map"]

    def get_peer_group_af_maximum_prefix_out(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "maximum-prefix-out")
        return self._peer_group_af(name, afi) + ["maximum-prefix-out", self._number("maximum_prefix", "maximum-prefix-out", value)]

    def get_peer_group_af_maximum_prefix_out_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "maximum-prefix-out")
        return self._peer_group_af(name, afi) + ["maximum-prefix-out"]

    def get_peer_group_af_conditionally_advertise_advertise_map(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "conditionally-advertise")
        return self._peer_group_af(name, afi) + ["conditionally-advertise", "advertise-map", word("conditionally-advertise advertise-map", value)]

    def get_peer_group_af_conditionally_advertise_exist_map(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "conditionally-advertise")
        return self._peer_group_af(name, afi) + ["conditionally-advertise", "exist-map", word("conditionally-advertise exist-map", value)]

    def get_peer_group_af_conditionally_advertise_non_exist_map(self, name: str, afi: str, value: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "conditionally-advertise")
        return self._peer_group_af(name, afi) + ["conditionally-advertise", "non-exist-map", word("conditionally-advertise non-exist-map", value)]

    def get_peer_group_af_conditionally_advertise_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "conditionally-advertise")
        return self._peer_group_af(name, afi) + ["conditionally-advertise"]

    def get_peer_group_af_conditionally_advertise_exist_map_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "conditionally-advertise")
        return self._peer_group_af(name, afi) + ["conditionally-advertise", "exist-map"]

    def get_peer_group_af_conditionally_advertise_non_exist_map_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "conditionally-advertise")
        return self._peer_group_af(name, afi) + ["conditionally-advertise", "non-exist-map"]

    def get_peer_group_af_nexthop_local_unchanged(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "nexthop-local")
        return self._peer_group_af(name, afi) + ["nexthop-local", "unchanged"]

    def get_peer_group_af_capability_orf_prefix_list_receive(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "capability")
        return self._peer_group_af(name, afi) + ["capability", "orf", "prefix-list", "receive"]

    def get_peer_group_af_capability_orf_prefix_list_send(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "capability")
        return self._peer_group_af(name, afi) + ["capability", "orf", "prefix-list", "send"]

    def get_peer_group_af_capability_orf_prefix_list_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "capability")
        return self._peer_group_af(name, afi) + ["capability", "orf", "prefix-list"]

    def get_peer_group_af_capability_orf_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "capability")
        return self._peer_group_af(name, afi) + ["capability", "orf"]

    def get_peer_group_af_capability_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "capability")
        return self._peer_group_af(name, afi) + ["capability"]

    def get_peer_group_af_soft_reconfiguration_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "soft-reconfiguration")
        return self._peer_group_af(name, afi) + ["soft-reconfiguration"]

    def get_peer_group_af_nexthop_local_delete(self, name: str, afi: str) -> List[str]:
        self._require_peer_group_af_leaf(afi, "nexthop-local")
        return self._peer_group_af(name, afi) + ["nexthop-local"]

    def get_peer_group_address_family_delete(self, name: str) -> List[str]:
        """The ``address-family`` node that holds every family of the peer."""
        return self._peer_group(name) + ["address-family"]

    # ========================================================================
    # Global Address-Family paths
    # ========================================================================

    # Network
    def get_af_network(self, afi: str, prefix: str) -> List[str]:
        self._require_af_leaf(afi, "network")
        return self._af(afi) + ["network", self._prefix("network", afi, prefix)]

    def get_af_network_route_map(self, afi: str, prefix: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "network route-map")
        return self._af(afi) + ["network", self._prefix("network", afi, prefix), "route-map", word("network route-map", value)]

    def _stored_network(self, afi: str, prefix: str) -> List[str]:
        """A network that exists, in its stored spelling."""
        return self._af(afi) + ["network", word("network", prefix)]

    def get_af_network_route_map_delete(self, afi: str, prefix: str) -> List[str]:
        self._require_af_leaf(afi, "network route-map")
        return self._stored_network(afi, prefix) + ["route-map"]

    def get_af_network_backdoor(self, afi: str, prefix: str) -> List[str]:
        self._require_af_leaf(afi, "network backdoor")
        return self._af(afi) + ["network", self._prefix("network", afi, prefix), "backdoor"]

    def get_af_network_path_limit(self, afi: str, prefix: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "network path-limit")
        return self._af(afi) + ["network", self._prefix("network", afi, prefix), "path-limit", self._number("network_path_limit", "network path-limit", value)]

    def get_af_network_path_limit_delete(self, afi: str, prefix: str) -> List[str]:
        self._require_af_leaf(afi, "network path-limit")
        return self._stored_network(afi, prefix) + ["path-limit"]

    def get_af_network_label(self, afi: str, prefix: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "network label")
        return self._af(afi) + ["network", self._prefix("network", afi, prefix), "label", self._number("label", "network label", value)]

    def get_af_network_rd(self, afi: str, prefix: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "network rd")
        return self._af(afi) + ["network", self._prefix("network", afi, prefix), "rd", word("network rd", value)]

    def get_af_network_delete(self, afi: str, prefix: str) -> List[str]:
        self._require_af_leaf(afi, "network")
        return self._stored_network(afi, prefix)

    # Aggregate address
    def get_af_aggregate_address(self, afi: str, prefix: str) -> List[str]:
        self._require_af_leaf(afi, "aggregate-address")
        return self._af(afi) + ["aggregate-address", self._prefix("aggregate-address", afi, prefix)]

    def get_af_aggregate_address_as_set(self, afi: str, prefix: str) -> List[str]:
        self._require_af_leaf(afi, "aggregate-address")
        return self._af(afi) + ["aggregate-address", self._prefix("aggregate-address", afi, prefix), "as-set"]

    def get_af_aggregate_address_summary_only(self, afi: str, prefix: str) -> List[str]:
        self._require_af_leaf(afi, "aggregate-address")
        return self._af(afi) + ["aggregate-address", self._prefix("aggregate-address", afi, prefix), "summary-only"]

    def get_af_aggregate_address_route_map(self, afi: str, prefix: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "aggregate-address")
        return self._af(afi) + ["aggregate-address", self._prefix("aggregate-address", afi, prefix), "route-map", word("aggregate-address route-map", value)]

    def _stored_aggregate(self, afi: str, prefix: str) -> List[str]:
        """An aggregate that exists, in its stored spelling."""
        self._require_af_leaf(afi, "aggregate-address")
        return self._af(afi) + ["aggregate-address", word("aggregate-address", prefix)]

    def get_af_aggregate_address_as_set_delete(self, afi: str, prefix: str) -> List[str]:
        return self._stored_aggregate(afi, prefix) + ["as-set"]

    def get_af_aggregate_address_summary_only_delete(self, afi: str, prefix: str) -> List[str]:
        return self._stored_aggregate(afi, prefix) + ["summary-only"]

    def get_af_aggregate_address_route_map_delete(self, afi: str, prefix: str) -> List[str]:
        return self._stored_aggregate(afi, prefix) + ["route-map"]

    def get_af_aggregate_address_delete(self, afi: str, prefix: str) -> List[str]:
        return self._stored_aggregate(afi, prefix)

    # Maximum paths
    def get_af_maximum_paths_ebgp(self, afi: str, value: str) -> List[str]:
        self._require_maximum_paths(afi)
        return self._af(afi) + ["maximum-paths", "ebgp", self._number("maximum_paths", "maximum-paths ebgp", value)]

    def get_af_maximum_paths_ibgp(self, afi: str, value: str) -> List[str]:
        self._require_maximum_paths(afi)
        return self._af(afi) + ["maximum-paths", "ibgp", self._number("maximum_paths", "maximum-paths ibgp", value)]

    def get_af_maximum_paths_ebgp_delete(self, afi: str) -> List[str]:
        self._require_maximum_paths(afi)
        return self._af(afi) + ["maximum-paths", "ebgp"]

    def get_af_maximum_paths_ibgp_delete(self, afi: str) -> List[str]:
        self._require_maximum_paths(afi)
        return self._af(afi) + ["maximum-paths", "ibgp"]

    def get_af_maximum_paths_delete(self, afi: str) -> List[str]:
        self._require_maximum_paths(afi)
        return self._af(afi) + ["maximum-paths"]

    # Redistribute
    def get_af_redistribute(self, afi: str, protocol: str) -> List[str]:
        self._require_redistribute(afi, protocol)
        return self._af(afi) + ["redistribute", protocol]

    def get_af_redistribute_metric(self, afi: str, protocol: str, value: str) -> List[str]:
        self._require_redistribute(afi, protocol)
        return self._af(afi) + ["redistribute", protocol, "metric", self._number("redistribute_metric", "redistribute metric", value)]

    def get_af_redistribute_route_map(self, afi: str, protocol: str, value: str) -> List[str]:
        self._require_redistribute(afi, protocol)
        return self._af(afi) + ["redistribute", protocol, "route-map", word("redistribute route-map", value)]

    def get_af_redistribute_table(self, afi: str, table: str) -> List[str]:
        self._require_redistribute_table(afi)
        return self._af(afi) + ["redistribute", "table", self._number("redistribute_table", "redistribute table", table)]

    def get_af_redistribute_table_metric(self, afi: str, table: str, value: str) -> List[str]:
        return self.get_af_redistribute_table_delete(afi, table) + [
            "metric", self._number("redistribute_metric", "redistribute table metric", value),
        ]

    def get_af_redistribute_table_route_map(self, afi: str, table: str, value: str) -> List[str]:
        return self.get_af_redistribute_table_delete(afi, table) + ["route-map", word("redistribute table route-map", value)]

    def get_af_redistribute_metric_delete(self, afi: str, protocol: str) -> List[str]:
        return self.get_af_redistribute_delete(afi, protocol) + ["metric"]

    def get_af_redistribute_route_map_delete(self, afi: str, protocol: str) -> List[str]:
        return self.get_af_redistribute_delete(afi, protocol) + ["route-map"]

    def get_af_redistribute_table_metric_delete(self, afi: str, table: str) -> List[str]:
        return self.get_af_redistribute_table_delete(afi, table) + ["metric"]

    def get_af_redistribute_table_route_map_delete(self, afi: str, table: str) -> List[str]:
        return self.get_af_redistribute_table_delete(afi, table) + ["route-map"]

    def get_af_redistribute_table_delete(self, afi: str, table: str) -> List[str]:
        self._require_redistribute_table(afi)
        return self._af(afi) + ["redistribute", "table", self._stored_number("redistribute_table", "redistribute table", table)]

    def get_af_redistribute_delete(self, afi: str, protocol: str) -> List[str]:
        self._require_redistribute(afi, protocol)
        return self._af(afi) + ["redistribute", protocol]

    def get_af_redistribute_all_delete(self, afi: str) -> List[str]:
        """The ``redistribute`` node of a family that redistributes."""
        if not self.redistribute_protocols(afi):
            raise ValueError(f"redistribute is not supported for address-family {afi} on this device")
        return self._af(afi) + ["redistribute"]

    # Distance
    def get_af_distance_external(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "distance")
        return self._af(afi) + ["distance", "external", self._number("distance", "distance external", value)]

    def get_af_distance_internal(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "distance")
        return self._af(afi) + ["distance", "internal", self._number("distance", "distance internal", value)]

    def get_af_distance_local(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "distance")
        return self._af(afi) + ["distance", "local", self._number("distance", "distance local", value)]

    def get_af_distance_external_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "distance")
        return self._af(afi) + ["distance", "external"]

    def get_af_distance_internal_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "distance")
        return self._af(afi) + ["distance", "internal"]

    def get_af_distance_local_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "distance")
        return self._af(afi) + ["distance", "local"]

    def get_af_distance_prefix(self, afi: str, prefix: str, distance: str) -> List[str]:
        self._require_af_leaf(afi, "distance")
        return self._af(afi) + ["distance", "prefix", self._prefix("distance prefix", afi, prefix), "distance", self._number("distance", "distance prefix distance", distance)]

    def get_af_distance_prefix_delete(self, afi: str, prefix: str) -> List[str]:
        self._require_af_leaf(afi, "distance")
        return self._af(afi) + ["distance", "prefix", word("distance prefix", prefix)]

    def get_af_distance_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "distance")
        return self._af(afi) + ["distance"]

    # VPN export/import
    def get_af_export_vpn(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "export")
        return self._af(afi) + ["export", "vpn"]

    def get_af_import_vpn(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "import")
        return self._af(afi) + ["import", "vpn"]

    def get_af_import_vrf(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "import")
        return self._af(afi) + ["import", "vrf", word("import vrf", value)]

    def get_af_import_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "import")
        return self._af(afi) + ["import"]

    def get_af_import_vrf_delete(self, afi: str, value: str) -> List[str]:
        """One VRF of the ``multi:`` import list; the others stay."""
        return self.get_af_import_vrf(afi, value)

    # Label VPN
    def get_af_label_vpn_export(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "label")
        return self._af(afi) + ["label", "vpn", "export", self._number_or_keyword("label", "label vpn export", value)]

    def get_af_label_vpn_export_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "label")
        return self._af(afi) + ["label", "vpn", "export"]

    def get_af_label_vpn_allocation_mode_per_nexthop(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "label")
        return self._af(afi) + ["label", "vpn", "allocation-mode", "per-nexthop"]

    def get_af_label_vpn_allocation_mode_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "label")
        return self._af(afi) + ["label", "vpn", "allocation-mode"]

    def get_af_label_vpn_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "label")
        return self._af(afi) + ["label", "vpn"]

    # Nexthop/RD/Route-target VPN
    def get_af_nexthop_vpn_export(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "nexthop")
        return self._af(afi) + ["nexthop", "vpn", "export", ip_address("nexthop vpn export", value)]

    def get_af_nexthop_vpn_export_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "nexthop")
        return self._af(afi) + ["nexthop", "vpn", "export"]

    def get_af_rd_vpn_export(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "rd")
        return self._af(afi) + ["rd", "vpn", "export", word("rd vpn export", value)]

    def get_af_rd_vpn_export_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "rd")
        return self._af(afi) + ["rd", "vpn", "export"]

    def get_af_route_target_vpn_both(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "route-target")
        return self._af(afi) + ["route-target", "vpn", "both", self._words("route-target vpn both", value)]

    def get_af_route_target_vpn_both_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-target")
        return self._af(afi) + ["route-target", "vpn", "both"]

    def get_af_route_target_vpn_export(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "route-target")
        return self._af(afi) + ["route-target", "vpn", "export", self._words("route-target vpn export", value)]

    def get_af_route_target_vpn_export_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-target")
        return self._af(afi) + ["route-target", "vpn", "export"]

    def get_af_route_target_vpn_import(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "route-target")
        return self._af(afi) + ["route-target", "vpn", "import", self._words("route-target vpn import", value)]

    def get_af_route_target_vpn_import_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-target")
        return self._af(afi) + ["route-target", "vpn", "import"]

    def get_af_route_target_vpn_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-target")
        return self._af(afi) + ["route-target", "vpn"]

    # Route-map VPN/VRF
    def get_af_route_map_vpn_export(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "route-map")
        return self._af(afi) + ["route-map", "vpn", "export", word("route-map vpn export", value)]

    def get_af_route_map_vpn_export_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-map")
        return self._af(afi) + ["route-map", "vpn", "export"]

    def get_af_route_map_vpn_import(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "route-map")
        return self._af(afi) + ["route-map", "vpn", "import", word("route-map vpn import", value)]

    def get_af_route_map_vpn_import_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-map")
        return self._af(afi) + ["route-map", "vpn", "import"]

    def get_af_route_map_vrf_import(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "route-map vrf")
        return self._af(afi) + ["route-map", "vrf", "import", word("route-map vrf import", value)]

    def get_af_route_map_vrf_import_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-map vrf")
        return self._af(afi) + ["route-map", "vrf", "import"]

    # SID VPN
    def get_af_sid_vpn_export(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "sid")
        return self._af(afi) + ["sid", "vpn", "export", self._number_or_keyword("sid_index", "sid vpn export", value)]

    def get_af_sid_vpn_export_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "sid")
        return self._af(afi) + ["sid", "vpn", "export"]

    # Plain containers a leaf delete leaves bare (both labs).
    def get_af_export_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "export")
        return self._af(afi) + ["export"]

    def get_af_label_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "label")
        return self._af(afi) + ["label"]

    def get_af_nexthop_vpn_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "nexthop")
        return self._af(afi) + ["nexthop", "vpn"]

    def get_af_nexthop_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "nexthop")
        return self._af(afi) + ["nexthop"]

    def get_af_rd_vpn_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "rd")
        return self._af(afi) + ["rd", "vpn"]

    def get_af_rd_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "rd")
        return self._af(afi) + ["rd"]

    def get_af_route_map_vpn_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-map")
        return self._af(afi) + ["route-map", "vpn"]

    def get_af_route_map_vrf_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-map vrf")
        return self._af(afi) + ["route-map", "vrf"]

    def get_af_route_map_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-map")
        return self._af(afi) + ["route-map"]

    def get_af_route_target_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "route-target")
        return self._af(afi) + ["route-target"]

    def get_af_sid_vpn_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "sid")
        return self._af(afi) + ["sid", "vpn"]

    def get_af_sid_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "sid")
        return self._af(afi) + ["sid"]

    def get_af_delete(self, afi: str) -> List[str]:
        """One whole ``address-family <afi>``."""
        return self._af(afi)

    def get_address_family_delete(self) -> List[str]:
        """The ``address-family`` node that holds every family."""
        return self._bgp() + ["address-family"]

    # Flowspec
    def get_af_local_install_interface(self, afi: str, value: str) -> List[str]:
        self._require_af_leaf(afi, "local-install")
        return self._af(afi) + ["local-install", "interface", interface_name("local-install interface", value)]

    def get_af_local_install_interface_delete(self, afi: str, value: str) -> List[str]:
        """One interface of the ``multi:`` list; the others stay."""
        return self.get_af_local_install_interface(afi, value)

    def get_af_local_install_delete(self, afi: str) -> List[str]:
        self._require_af_leaf(afi, "local-install")
        return self._af(afi) + ["local-install"]

    # ========================================================================
    # L2VPN EVPN Address-Family paths
    # ========================================================================

    def get_af_l2vpn_evpn(self) -> List[str]:
        return self._af("l2vpn-evpn")

    def get_af_l2vpn_evpn_flag(self, flag: str) -> List[str]:
        self._require_l2vpn_evpn_control_flag(flag)
        return self._af("l2vpn-evpn") + [flag]

    def get_af_l2vpn_evpn_advertise_pip(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise-pip", ipv4_address("advertise-pip", value)]

    def get_af_l2vpn_evpn_advertise_pip_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise-pip"]

    def get_af_l2vpn_evpn_advertise_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise"]

    def get_af_l2vpn_evpn_advertise_ipv4_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise", "ipv4"]

    def get_af_l2vpn_evpn_advertise_ipv4_unicast(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise", "ipv4", "unicast"]

    def get_af_l2vpn_evpn_advertise_ipv4_unicast_route_map(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise", "ipv4", "unicast", "route-map", word("advertise ipv4 unicast route-map", value)]

    def get_af_l2vpn_evpn_advertise_ipv4_unicast_route_map_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise", "ipv4", "unicast", "route-map"]

    def get_af_l2vpn_evpn_advertise_ipv6_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise", "ipv6"]

    def get_af_l2vpn_evpn_advertise_ipv6_unicast(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise", "ipv6", "unicast"]

    def get_af_l2vpn_evpn_advertise_ipv6_unicast_route_map(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise", "ipv6", "unicast", "route-map", word("advertise ipv6 unicast route-map", value)]

    def get_af_l2vpn_evpn_advertise_ipv6_unicast_route_map_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["advertise", "ipv6", "unicast", "route-map"]

    def get_af_l2vpn_evpn_default_originate_ipv4(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["default-originate", "ipv4"]

    def get_af_l2vpn_evpn_default_originate_ipv6(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["default-originate", "ipv6"]

    def get_af_l2vpn_evpn_default_originate_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["default-originate"]

    def get_af_l2vpn_evpn_rd(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["rd", word("rd", value)]

    def get_af_l2vpn_evpn_rd_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["rd"]

    def get_af_l2vpn_evpn_route_target_both(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["route-target", "both", word("route-target", value)]

    def get_af_l2vpn_evpn_route_target_export(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["route-target", "export", word("route-target", value)]

    def get_af_l2vpn_evpn_route_target_import(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["route-target", "import", word("route-target", value)]

    def get_af_l2vpn_evpn_route_target_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["route-target"]

    def get_af_l2vpn_evpn_flooding_disable(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["flooding", "disable"]

    def get_af_l2vpn_evpn_flooding_head_end_replication(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["flooding", "head-end-replication"]

    def get_af_l2vpn_evpn_flooding_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["flooding"]

    def get_af_l2vpn_evpn_mac_vrf_soo(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["mac-vrf", "soo", word("soo", value)]

    def get_af_l2vpn_evpn_mac_vrf_soo_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["mac-vrf", "soo"]

    def get_af_l2vpn_evpn_mac_vrf_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["mac-vrf"]

    def get_af_l2vpn_evpn_ead_es_frag_evi_limit(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["ead-es-frag", "evi-limit", self._number("evi_limit", "ead-es-frag evi-limit", value)]

    def get_af_l2vpn_evpn_ead_es_frag_evi_limit_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["ead-es-frag", "evi-limit"]

    def get_af_l2vpn_evpn_ead_es_frag_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["ead-es-frag"]

    def get_af_l2vpn_evpn_ead_es_route_target_export(self, value: str) -> List[str]:
        return self._af("l2vpn-evpn") + ["ead-es-route-target", "export", word("route-target", value)]

    def get_af_l2vpn_evpn_ead_es_route_target_delete(self) -> List[str]:
        return self._af("l2vpn-evpn") + ["ead-es-route-target"]

    # VNI
    def get_af_l2vpn_evpn_vni(self, vni: str) -> List[str]:
        """Create a VNI: a plain number, so ``0100`` and ``100`` cannot be two tags."""
        return self._af("l2vpn-evpn") + ["vni", self._number("vni", "vni", vni)]

    def _vni(self, vni: str) -> List[str]:
        """A VNI tag that exists, in its stored spelling."""
        return self._af("l2vpn-evpn") + ["vni", self._stored_number("vni", "vni", vni)]

    def get_af_l2vpn_evpn_vni_flag(self, vni: str, flag: str) -> List[str]:
        self._require_l2vpn_evpn_vni_flag(flag)
        return self._vni(vni) + [flag]

    def get_af_l2vpn_evpn_vni_rd(self, vni: str, value: str) -> List[str]:
        return self._vni(vni) + ["rd", word("rd", value)]

    def get_af_l2vpn_evpn_vni_rd_delete(self, vni: str) -> List[str]:
        return self._vni(vni) + ["rd"]

    def get_af_l2vpn_evpn_vni_route_target_both(self, vni: str, value: str) -> List[str]:
        return self._vni(vni) + ["route-target", "both", word("route-target", value)]

    def get_af_l2vpn_evpn_vni_route_target_export(self, vni: str, value: str) -> List[str]:
        return self._vni(vni) + ["route-target", "export", word("route-target", value)]

    def get_af_l2vpn_evpn_vni_route_target_import(self, vni: str, value: str) -> List[str]:
        return self._vni(vni) + ["route-target", "import", word("route-target", value)]

    def get_af_l2vpn_evpn_vni_route_target_delete(self, vni: str) -> List[str]:
        return self._vni(vni) + ["route-target"]

    def get_af_l2vpn_evpn_vni_delete(self, vni: str) -> List[str]:
        return self._vni(vni)

    # ========================================================================
    # Listen (Dynamic Neighbors)
    # ========================================================================

    def get_listen_limit(self, value: str) -> List[str]:
        return self._bgp() + ["listen", "limit", self._number("listen_limit", "listen limit", value)]

    def get_listen_limit_delete(self) -> List[str]:
        return self._bgp() + ["listen", "limit"]

    def get_listen_range(self, prefix: str) -> List[str]:
        return self._bgp() + ["listen", "range", self._any_prefix("listen range", prefix)]

    def get_listen_range_peer_group(self, prefix: str, value: str) -> List[str]:
        return self._bgp() + ["listen", "range", self._any_prefix("listen range", prefix), "peer-group", word("listen range peer-group", value)]

    def get_listen_range_delete(self, prefix: str) -> List[str]:
        return self._bgp() + ["listen", "range", word("listen range", prefix)]

    def get_listen_delete(self) -> List[str]:
        return self._bgp() + ["listen"]

    # ========================================================================
    # BMP (BGP Monitoring Protocol)
    # ========================================================================

    def get_bmp_mirror_buffer_limit(self, value: str) -> List[str]:
        return self._bgp() + ["bmp", "mirror-buffer-limit", self._number("bmp_mirror_buffer_limit", "bmp mirror-buffer-limit", value)]

    def get_bmp_mirror_buffer_limit_delete(self) -> List[str]:
        return self._bgp() + ["bmp", "mirror-buffer-limit"]

    def get_bmp_target(self, name: str) -> List[str]:
        return self._bmp_target(name)

    def get_bmp_target_address(self, name: str, value: str) -> List[str]:
        return self._bmp_target(name) + ["address", ip_address("bmp target address", value)]

    def get_bmp_target_port(self, name: str, value: str) -> List[str]:
        return self._bmp_target(name) + ["port", self._number("port", "bmp target port", value)]

    def get_bmp_target_min_retry(self, name: str, value: str) -> List[str]:
        return self._bmp_target(name) + ["min-retry", self._number("bmp_min_retry", "bmp target min-retry", value)]

    def get_bmp_target_max_retry(self, name: str, value: str) -> List[str]:
        return self._bmp_target(name) + ["max-retry", self._number("bmp_max_retry", "bmp target max-retry", value)]

    def get_bmp_target_mirror(self, name: str) -> List[str]:
        return self._bmp_target(name) + ["mirror"]

    def get_bmp_target_monitor(self, name: str, afi: str, policy: str) -> List[str]:
        self._require_bmp_monitor_afi(afi)
        self._require_bmp_monitor_policy(policy)
        return self._bmp_target(name) + ["monitor", afi, policy]

    def get_bmp_target_delete(self, name: str) -> List[str]:
        return self._bmp_target(name)

    def get_bmp_target_address_delete(self, name: str) -> List[str]:
        return self._bmp_target(name) + ["address"]

    def get_bmp_target_port_delete(self, name: str) -> List[str]:
        return self._bmp_target(name) + ["port"]

    def get_bmp_target_min_retry_delete(self, name: str) -> List[str]:
        return self._bmp_target(name) + ["min-retry"]

    def get_bmp_target_max_retry_delete(self, name: str) -> List[str]:
        return self._bmp_target(name) + ["max-retry"]

    def get_bmp_target_mirror_delete(self, name: str) -> List[str]:
        return self._bmp_target(name) + ["mirror"]

    def get_bmp_target_monitor_afi_delete(self, name: str, afi: str) -> List[str]:
        self._require_bmp_monitor_afi(afi)
        return self._bmp_target(name) + ["monitor", afi]

    def get_bmp_target_monitor_all_delete(self, name: str) -> List[str]:
        return self._bmp_target(name) + ["monitor"]

    def get_bmp_delete(self) -> List[str]:
        return self._bgp() + ["bmp"]

    # ========================================================================
    # SID / SRv6
    # ========================================================================

    def get_sid_vpn_per_vrf_export(self, value: str) -> List[str]:
        return self._bgp() + ["sid", "vpn", "per-vrf", "export", self._number_or_keyword("sid_index", "sid vpn per-vrf export", value)]

    def get_sid_vpn_per_vrf_export_delete(self) -> List[str]:
        return self._bgp() + ["sid", "vpn", "per-vrf", "export"]

    def get_sid_vpn_per_vrf_delete(self) -> List[str]:
        return self._bgp() + ["sid", "vpn", "per-vrf"]

    def get_sid_vpn_delete(self) -> List[str]:
        return self._bgp() + ["sid", "vpn"]

    def get_sid_delete(self) -> List[str]:
        return self._bgp() + ["sid"]

    def get_srv6_locator(self, value: str) -> List[str]:
        return self._bgp() + ["srv6", "locator", word("srv6 locator", value)]

    def get_srv6_locator_delete(self) -> List[str]:
        return self._bgp() + ["srv6", "locator"]

    def get_srv6_delete(self) -> List[str]:
        return self._bgp() + ["srv6"]

    # ========================================================================
    # Interface MPLS
    # ========================================================================

    def get_interface_mpls_forwarding(self, interface: str) -> List[str]:
        return self._interface_node(interface) + ["mpls", "forwarding"]

    def get_interface_delete(self, interface: str) -> List[str]:
        return self._interface_node(interface)

    def get_interface_mpls_delete(self, interface: str) -> List[str]:
        return self._interface_node(interface) + ["mpls"]

    # ========================================================================
    # Op mode (dashboard status; the typed GraphQL op matches on both labs)
    # ========================================================================

    def get_summary_op(self) -> str:
        """``show bgp summary``."""
        return "ShowSummaryBgp"

    def summary_peers(self, full_config: Any) -> Dict[str, List[str]]:
        """``{"neighbors": [...], "listen_ranges": [...]}``: who ``show bgp summary`` can list."""
        from .config_parse import find_summary_peers

        return find_summary_peers(self, full_config)
