"""
Wireless (WiFi) Interface Mapper

Paths for ``interfaces wireless <wlanN>`` and its ``vif``, ``vif-s`` and
``vif-s <s> vif-c`` sub-interfaces. The interface has the leaf set an ethernet
interface shares with its sub-interfaces without ``mtu`` (its tree has none),
plus the radio, ``security`` and ``capabilities`` leaves of its own; each
sub-interface has the ethernet sub-interface leaves. The leaves both VyOS 1.4
and 1.5 have live here. ``country-code`` exists only on 1.4 (1.5 moved it to
``system wireless country-code``) and is a path method on
``wireless_versions.v1_4.WirelessMapper_v1_4``. ``bssid``, ``security wpa
username``, ``dhcpv6-options no-request-dns`` / ``no-request-domain-name`` and
``ipv6 address interface-identifier`` exist only on 1.5 and are path methods on
``wireless_versions.v1_5.WirelessMapper_v1_5``. Capabilities and the builder
read ``versioned_nodes()`` instead of the version string.
"""

from typing import Any, Dict, List, Tuple

from vyos_builders.value_checks import choice, interface_name

from ..base import VersionedNodeMapper
from .ip_ranges import ADJUST_MSS_RANGE, DAD_TRANSMITS_RANGE

# ``interfaces wireless`` tag syntax on both labs (node.def validate-value regex).
WIRELESS_NAME_PATTERN = r"wlan[0-9]+"


class WirelessInterfaceMapper(VersionedNodeMapper):
    """Wireless interface paths shared by VyOS 1.4 and 1.5."""

    interface_type = "wireless"

    # Every path method under a node only some versions have. A node counts as
    # present when all of its methods are on this mapper.
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "country-code": (
            "get_country_code",
            "get_country_code_path",
        ),
        "bssid": (
            "get_bssid",
            "get_bssid_path",
        ),
        "security wpa username": (
            "get_security_wpa_username",
            "get_security_wpa_username_path",
        ),
        "dhcpv6-options no-request-dns": (
            "get_dhcpv6_options_no_request_dns",
            "get_vif_dhcpv6_options_no_request_dns",
            "get_vif_s_dhcpv6_options_no_request_dns",
            "get_vif_c_dhcpv6_options_no_request_dns",
        ),
        "dhcpv6-options no-request-domain-name": (
            "get_dhcpv6_options_no_request_domain_name",
            "get_vif_dhcpv6_options_no_request_domain_name",
            "get_vif_s_dhcpv6_options_no_request_domain_name",
            "get_vif_c_dhcpv6_options_no_request_domain_name",
        ),
        "ipv6 address interface-identifier": (
            "get_ipv6_address_interface_identifier",
            "get_ipv6_address_interface_identifier_path",
            "get_vif_ipv6_address_interface_identifier",
            "get_vif_ipv6_address_interface_identifier_path",
            "get_vif_s_ipv6_address_interface_identifier",
            "get_vif_s_ipv6_address_interface_identifier_path",
            "get_vif_c_ipv6_address_interface_identifier",
            "get_vif_c_ipv6_address_interface_identifier_path",
        ),
    }
    _NODE_LABEL = "wireless {node}"

    # ========================================================================
    # Value lists, ranges, defaults and limits (lab ``allowed:`` / ``val_help``)
    # ========================================================================

    def source_validation_values(self) -> List[str]:
        return ["strict", "loose", "disable"]

    def accept_dad_values(self) -> List[str]:
        return ["0", "1", "2"]

    def address_keywords(self) -> List[str]:
        return ["dhcp", "dhcpv6"]

    def adjust_mss_keywords(self) -> List[str]:
        return ["clamp-mss-to-pmtu"]

    def address_allows_ipv6_network(self) -> bool:
        """1.4 validates ``address`` as ``ip-host``: an IPv6 address whose host
        bits are all zero below /127 is rejected. The 1.5 subclass accepts it."""
        return False

    def vif_s_protocol_values(self) -> List[str]:
        return ["802.1ad", "802.1q"]

    def type_values(self) -> List[str]:
        return ["access-point", "station", "monitor"]

    def mode_values(self) -> List[str]:
        return ["a", "b", "g", "n", "ac", "ax"]

    def mgmt_frame_protection_values(self) -> List[str]:
        return ["disabled", "optional", "required"]

    def country_code_values(self) -> List[str]:
        """``country-code`` exists only on 1.4; the 1.4 subclass holds its list."""
        return []

    def wpa_mode_values(self) -> List[str]:
        return ["wpa", "wpa2", "wpa+wpa2", "wpa3"]

    def wpa_cipher_values(self) -> List[str]:
        """``security wpa cipher`` and ``group-cipher`` take the same values."""
        return ["GCMP-256", "GCMP", "CCMP-256", "CCMP", "TKIP"]

    def wpa_group_mgmt_cipher_values(self) -> List[str]:
        return ["AES-128-CMAC", "BIP-CMAC-256", "BIP-GMAC-128", "BIP-GMAC-256"]

    def station_address_mode_values(self) -> List[str]:
        return ["accept", "deny"]

    def ht_channel_set_width_values(self) -> List[str]:
        return ["ht20", "ht40+", "ht40-"]

    def ht_max_amsdu_values(self) -> List[str]:
        return ["3839", "7935"]

    def ht_short_gi_values(self) -> List[str]:
        return ["20", "40"]

    def ht_smps_values(self) -> List[str]:
        return ["static", "dynamic"]

    def vht_beamform_values(self) -> List[str]:
        return [
            "single-user-beamformer",
            "single-user-beamformee",
            "multi-user-beamformer",
            "multi-user-beamformee",
        ]

    def vht_channel_set_width_values(self) -> List[str]:
        return ["0", "1", "2", "3"]

    def vht_link_adaptation_values(self) -> List[str]:
        return ["unsolicited", "both"]

    def vht_max_mpdu_values(self) -> List[str]:
        return ["7991", "11454"]

    def vht_short_gi_values(self) -> List[str]:
        return ["80", "160"]

    def he_beamform_values(self) -> List[str]:
        """The valueless children of ``capabilities he beamform``."""
        return ["multi-user-beamformer", "single-user-beamformee", "single-user-beamformer"]

    def he_channel_set_width_values(self) -> List[str]:
        return ["81", "83", "84", "131", "132", "133", "134", "135"]

    def he_coding_scheme_values(self) -> List[str]:
        return ["0", "1", "2", "3"]

    def patterns(self) -> Dict[str, str]:
        """Lab validate-value regexes of the leaves that are neither a list nor a range."""
        return {
            "ht_stbc_rx": r"[1-3]+",
            "vht_stbc_rx": r"[1-4]+",
            "wep_key": r"([a-fA-F0-9]{10}|[a-fA-F0-9]{26}|[a-fA-F0-9]{32})",
        }

    def default_values(self) -> Dict[str, str]:
        """Lab ``node.def`` defaults (same on 1.4 and 1.5)."""
        return {
            "type": "monitor",
            "mode": "g",
            "channel": "0",
            "physical_device": "phy0",
            "mgmt_frame_protection": "disabled",
            "wpa_mode": "wpa+wpa2",
            "station_address_mode": "accept",
            "radius_port": "1812",
            "dhcpv6_pd_length": "64",
        }

    def limits(self) -> Dict[str, int]:
        """Longest value the lab validators take: ``ssid`` in UTF-8 bytes, ``radius_key`` in ASCII characters."""
        return {"ssid": 32, "radius_key": 128}

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Numeric bounds from the lab validators.

        ``ip_ranges`` bounds the two leaves whose top fails only at apply.
        ``wpa_passphrase`` is the WPA-Personal length both versions enforce
        (1.4 at set time, 1.5 at commit). ``mtu`` and ``vlan_id`` bound the
        sub-interfaces; the interface has no ``mtu``. The 1.5 subclass adds the
        WPA-Enterprise length it takes beside ``security wpa username``.
        """
        return {
            "mtu": {"min": 68, "max": 16000},
            "vlan_id": {"min": 0, "max": 4094},
            "description_bytes": {"min": 0, "max": 255},
            "adjust_mss": dict(ADJUST_MSS_RANGE),
            "arp_cache_timeout": {"min": 1, "max": 86400},
            "base_reachable_time": {"min": 1, "max": 86400},
            "dup_addr_detect_transmits": dict(DAD_TRANSMITS_RANGE),
            "dhcp_default_route_distance": {"min": 1, "max": 255},
            "pd_id": {"min": 0, "max": 4294967295},
            "pd_length": {"min": 32, "max": 64},
            "pd_interface_address": {"min": 0, "max": 4294967295},
            "pd_sla_id": {"min": 0, "max": 65535},
            "channel": {"min": 0, "max": 233},
            "max_stations": {"min": 1, "max": 2007},
            "reduce_transmit_power": {"min": 0, "max": 255},
            "wpa_passphrase": {"min": 8, "max": 63},
            "radius_port": {"min": 1, "max": 65535},
            "vht_antenna_count": {"min": 1, "max": 8},
            "vht_center_channel_freq": {"min": 34, "max": 177},
            "vht_max_mpdu_exp": {"min": 0, "max": 7},
            "he_bss_color": {"min": 1, "max": 63},
            "he_center_channel_freq": {"min": 1, "max": 233},
        }

    # ========================================================================
    # Base paths
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    def _vif_base(self, interface: str, vlan_id: str) -> List[str]:
        return self._base(interface) + ["vif", vlan_id]

    def _vif_s_base(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._base(interface) + ["vif-s", s_vlan_id]

    def _vif_c_base(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["vif-c", c_vlan_id]

    def get_interface(self, interface: str) -> List[str]:
        return self._base(interface)

    def get_vif(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id)

    def get_vif_s(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id)

    def get_vif_c(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id)

    # ========================================================================
    # Interface paths shared with ethernet
    # ========================================================================

    def get_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["address", address]

    def get_description(self, interface: str, description: str) -> List[str]:
        return self._base(interface) + ["description", description]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]

    def get_vrf(self, interface: str, vrf: str) -> List[str]:
        return self._base(interface) + ["vrf", vrf]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    def get_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_disable_link_detect(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable-link-detect"]

    def get_redirect(self, interface: str, target: str) -> List[str]:
        return self._base(interface) + ["redirect", interface_name("redirect", target)]

    def get_redirect_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["redirect"]

    def get_mirror_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror"]

    def get_mirror_ingress(self, interface: str, target: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress", interface_name("mirror ingress", target)]

    def get_mirror_ingress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress"]

    def get_mirror_egress(self, interface: str, target: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress", interface_name("mirror egress", target)]

    def get_mirror_egress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress"]

    def get_dhcp_options_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options"]

    def get_dhcp_options_client_id(self, interface: str, client_id: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "client-id", client_id]

    def get_dhcp_options_client_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "client-id"]

    def get_dhcp_options_default_route_distance(self, interface: str, distance: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "default-route-distance", distance]

    def get_dhcp_options_default_route_distance_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "default-route-distance"]

    def get_dhcp_options_host_name(self, interface: str, host_name: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "host-name", host_name]

    def get_dhcp_options_host_name_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "host-name"]

    def get_dhcp_options_mtu(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "mtu"]

    def get_dhcp_options_no_default_route(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "no-default-route"]

    def get_dhcp_options_reject(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "reject", address]

    def get_dhcp_options_user_class(self, interface: str, user_class: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "user-class", user_class]

    def get_dhcp_options_user_class_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "user-class"]

    def get_dhcp_options_vendor_class_id(self, interface: str, vendor_class_id: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "vendor-class-id", vendor_class_id]

    def get_dhcp_options_vendor_class_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "vendor-class-id"]

    def get_dhcpv6_options_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options"]

    def get_dhcpv6_options_duid(self, interface: str, duid: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "duid", duid]

    def get_dhcpv6_options_duid_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "duid"]

    def get_dhcpv6_options_no_release(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-release"]

    def get_dhcpv6_options_parameters_only(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "parameters-only"]

    def get_dhcpv6_options_rapid_commit(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "rapid-commit"]

    def get_dhcpv6_options_temporary(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "temporary"]

    def get_dhcpv6_options_pd(self, interface: str, pd_id: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", pd_id]

    def get_dhcpv6_options_pd_length(self, interface: str, pd_id: str, length: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", pd_id, "length", length]

    def get_dhcpv6_options_pd_length_path(self, interface: str, pd_id: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", pd_id, "length"]

    def get_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> List[str]:
        return self._base(interface) + [
            "dhcpv6-options", "pd", pd_id, "interface", interface_name("dhcpv6-options pd interface", pd_interface),
        ]

    def get_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str, address: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface) + ["address", address]

    def get_dhcpv6_options_pd_interface_address_path(self, interface: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface) + ["address"]

    def get_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str, sla_id: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface) + ["sla-id", sla_id]

    def get_dhcpv6_options_pd_interface_sla_id_path(self, interface: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface) + ["sla-id"]

    def get_ip_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip"]

    def get_ip_adjust_mss(self, interface: str, mss: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss", mss]

    def get_ip_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss"]

    def get_ip_arp_cache_timeout(self, interface: str, timeout: str) -> List[str]:
        return self._base(interface) + ["ip", "arp-cache-timeout", timeout]

    def get_ip_arp_cache_timeout_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "arp-cache-timeout"]

    def get_ip_disable_arp_filter(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-arp-filter"]

    def get_ip_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-forwarding"]

    def get_ip_enable_arp_accept(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-accept"]

    def get_ip_enable_arp_announce(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-announce"]

    def get_ip_enable_arp_ignore(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-ignore"]

    def get_ip_enable_directed_broadcast(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-directed-broadcast"]

    def get_ip_enable_proxy_arp(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-proxy-arp"]

    def get_ip_proxy_arp_pvlan(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "proxy-arp-pvlan"]

    def get_ip_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation", mode]

    def get_ip_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation"]

    def get_ipv6_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6"]

    def get_ipv6_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address"]

    def get_ipv6_accept_dad(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad", count]

    def get_ipv6_accept_dad_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad"]

    def get_ipv6_address_autoconf(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "autoconf"]

    def get_ipv6_address_eui64(self, interface: str, prefix: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64", prefix]

    def get_ipv6_address_no_default_link_local(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "no-default-link-local"]

    def get_ipv6_adjust_mss(self, interface: str, mss: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss", mss]

    def get_ipv6_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss"]

    def get_ipv6_base_reachable_time(self, interface: str, seconds: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time", seconds]

    def get_ipv6_base_reachable_time_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time"]

    def get_ipv6_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "disable-forwarding"]

    def get_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits", count]

    def get_ipv6_dup_addr_detect_transmits_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits"]

    def get_ipv6_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation", mode]

    def get_ipv6_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation"]

    # ========================================================================
    # Radio
    # ========================================================================

    def get_mac(self, interface: str, mac: str) -> List[str]:
        return self._base(interface) + ["mac", mac]

    def get_mac_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mac"]

    def get_type(self, interface: str, wireless_type: str) -> List[str]:
        return self._base(interface) + ["type", wireless_type]

    def get_type_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["type"]

    def get_mode(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["mode", mode]

    def get_mode_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mode"]

    def get_ssid(self, interface: str, ssid: str) -> List[str]:
        return self._base(interface) + ["ssid", ssid]

    def get_ssid_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ssid"]

    def get_channel(self, interface: str, channel: str) -> List[str]:
        return self._base(interface) + ["channel", channel]

    def get_channel_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["channel"]

    def get_hw_id(self, interface: str, hw_id: str) -> List[str]:
        return self._base(interface) + ["hw-id", hw_id]

    def get_hw_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["hw-id"]

    def get_physical_device(self, interface: str, phy: str) -> List[str]:
        return self._base(interface) + ["physical-device", phy]

    def get_physical_device_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["physical-device"]

    def get_disable_broadcast_ssid(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable-broadcast-ssid"]

    def get_expunge_failing_stations(self, interface: str) -> List[str]:
        return self._base(interface) + ["expunge-failing-stations"]

    def get_isolate_stations(self, interface: str) -> List[str]:
        return self._base(interface) + ["isolate-stations"]

    def get_max_stations(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["max-stations", count]

    def get_max_stations_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["max-stations"]

    def get_mgmt_frame_protection(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["mgmt-frame-protection", mode]

    def get_mgmt_frame_protection_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mgmt-frame-protection"]

    def get_per_client_thread(self, interface: str) -> List[str]:
        return self._base(interface) + ["per-client-thread"]

    def get_reduce_transmit_power(self, interface: str, dbm: str) -> List[str]:
        return self._base(interface) + ["reduce-transmit-power", dbm]

    def get_reduce_transmit_power_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["reduce-transmit-power"]

    def get_stationary_ap(self, interface: str) -> List[str]:
        return self._base(interface) + ["stationary-ap"]

    def get_enable_bf_protection(self, interface: str) -> List[str]:
        return self._base(interface) + ["enable-bf-protection"]

    # ========================================================================
    # Security
    # ========================================================================

    def get_security_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security"]

    def get_security_wpa_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wpa"]

    def get_security_wpa_mode(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "mode", mode]

    def get_security_wpa_mode_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "mode"]

    def get_security_wpa_passphrase(self, interface: str, passphrase: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "passphrase", passphrase]

    def get_security_wpa_passphrase_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "passphrase"]

    def get_security_wpa_cipher(self, interface: str, cipher: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "cipher", cipher]

    def get_security_wpa_cipher_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "cipher"]

    def get_security_wpa_group_cipher(self, interface: str, cipher: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "group-cipher", cipher]

    def get_security_wpa_group_cipher_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "group-cipher"]

    def get_security_wpa_group_mgmt_cipher(self, interface: str, cipher: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "group-mgmt-cipher", cipher]

    def get_security_wpa_group_mgmt_cipher_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "group-mgmt-cipher"]

    def get_security_wpa_radius_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "radius"]

    def get_security_wpa_radius_server(self, interface: str, server: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "radius", "server", server]

    def get_security_wpa_radius_server_key(self, interface: str, server: str, key: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "radius", "server", server, "key", key]

    def get_security_wpa_radius_server_port(self, interface: str, server: str, port: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "radius", "server", server, "port", port]

    def get_security_wpa_radius_server_port_path(self, interface: str, server: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "radius", "server", server, "port"]

    def get_security_wpa_radius_server_accounting(self, interface: str, server: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "radius", "server", server, "accounting"]

    def get_security_wpa_radius_server_disable(self, interface: str, server: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "radius", "server", server, "disable"]

    def get_security_wpa_radius_source_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "radius", "source-address", address]

    def get_security_wpa_radius_source_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "radius", "source-address"]

    def get_security_wep_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wep"]

    def get_security_wep_key(self, interface: str, key: str) -> List[str]:
        return self._base(interface) + ["security", "wep", "key", key]

    def get_security_wep_key_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wep", "key"]

    def get_security_station_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "station-address"]

    def get_security_station_address_mode(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["security", "station-address", "mode", mode]

    def get_security_station_address_mode_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "station-address", "mode"]

    def get_security_station_accept_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "station-address", "accept"]

    def get_security_station_accept_mac(self, interface: str, mac: str) -> List[str]:
        return self._base(interface) + ["security", "station-address", "accept", "mac", mac]

    def get_security_station_deny_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "station-address", "deny"]

    def get_security_station_deny_mac(self, interface: str, mac: str) -> List[str]:
        return self._base(interface) + ["security", "station-address", "deny", "mac", mac]

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities"]

    def get_cap_require_ht(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "require-ht"]

    def get_cap_require_vht(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "require-vht"]

    def get_cap_require_he(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "require-he"]

    # ========================================================================
    # Capabilities: HT (802.11n)
    # ========================================================================

    def get_cap_ht_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht"]

    def get_cap_ht_40mhz_incapable(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "40mhz-incapable"]

    def get_cap_ht_auto_powersave(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "auto-powersave"]

    def get_cap_ht_channel_set_width(self, interface: str, width: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "channel-set-width", width]

    def get_cap_ht_channel_set_width_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "channel-set-width"]

    def get_cap_ht_delayed_block_ack(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "delayed-block-ack"]

    def get_cap_ht_dsss_cck_40(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "dsss-cck-40"]

    def get_cap_ht_greenfield(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "greenfield"]

    def get_cap_ht_ldpc(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "ldpc"]

    def get_cap_ht_lsig_protection(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "lsig-protection"]

    def get_cap_ht_max_amsdu(self, interface: str, size: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "max-amsdu", size]

    def get_cap_ht_max_amsdu_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "max-amsdu"]

    def get_cap_ht_short_gi(self, interface: str, width: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "short-gi", width]

    def get_cap_ht_short_gi_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "short-gi"]

    def get_cap_ht_smps(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "smps", mode]

    def get_cap_ht_smps_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "smps"]

    def get_cap_ht_stbc_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "stbc"]

    def get_cap_ht_stbc_rx(self, interface: str, streams: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "stbc", "rx", streams]

    def get_cap_ht_stbc_rx_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "stbc", "rx"]

    def get_cap_ht_stbc_tx(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "ht", "stbc", "tx"]

    # ========================================================================
    # Capabilities: VHT (802.11ac)
    # ========================================================================

    def get_cap_vht_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht"]

    def get_cap_vht_antenna_count(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "antenna-count", count]

    def get_cap_vht_antenna_count_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "antenna-count"]

    def get_cap_vht_antenna_pattern_fixed(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "antenna-pattern-fixed"]

    def get_cap_vht_beamform(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "beamform", mode]

    def get_cap_vht_beamform_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "beamform"]

    def get_cap_vht_center_channel_freq_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "center-channel-freq"]

    def get_cap_vht_center_channel_freq_1(self, interface: str, channel: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "center-channel-freq", "freq-1", channel]

    def get_cap_vht_center_channel_freq_1_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "center-channel-freq", "freq-1"]

    def get_cap_vht_center_channel_freq_2(self, interface: str, channel: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "center-channel-freq", "freq-2", channel]

    def get_cap_vht_center_channel_freq_2_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "center-channel-freq", "freq-2"]

    def get_cap_vht_channel_set_width(self, interface: str, width: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "channel-set-width", width]

    def get_cap_vht_channel_set_width_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "channel-set-width"]

    def get_cap_vht_ldpc(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "ldpc"]

    def get_cap_vht_link_adaptation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "link-adaptation", mode]

    def get_cap_vht_link_adaptation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "link-adaptation"]

    def get_cap_vht_max_mpdu_exp(self, interface: str, exponent: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "max-mpdu-exp", exponent]

    def get_cap_vht_max_mpdu_exp_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "max-mpdu-exp"]

    def get_cap_vht_max_mpdu(self, interface: str, size: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "max-mpdu", size]

    def get_cap_vht_max_mpdu_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "max-mpdu"]

    def get_cap_vht_short_gi(self, interface: str, width: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "short-gi", width]

    def get_cap_vht_short_gi_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "short-gi"]

    def get_cap_vht_stbc_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "stbc"]

    def get_cap_vht_stbc_rx(self, interface: str, streams: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "stbc", "rx", streams]

    def get_cap_vht_stbc_rx_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "stbc", "rx"]

    def get_cap_vht_stbc_tx(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "stbc", "tx"]

    def get_cap_vht_tx_powersave(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "tx-powersave"]

    def get_cap_vht_vht_cf(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "vht", "vht-cf"]

    # ========================================================================
    # Capabilities: HE (802.11ax)
    # ========================================================================

    def get_cap_he_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he"]

    def get_cap_he_antenna_pattern_fixed(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "antenna-pattern-fixed"]

    def get_cap_he_beamform(self, interface: str, mode: str) -> List[str]:
        choice("capabilities he beamform", mode, tuple(self.he_beamform_values()))
        return self._base(interface) + ["capabilities", "he", "beamform", mode]

    def get_cap_he_beamform_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "beamform"]

    def get_cap_he_bss_color(self, interface: str, color: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "bss-color", color]

    def get_cap_he_bss_color_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "bss-color"]

    def get_cap_he_center_channel_freq_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "center-channel-freq"]

    def get_cap_he_center_channel_freq_1(self, interface: str, channel: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "center-channel-freq", "freq-1", channel]

    def get_cap_he_center_channel_freq_1_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "center-channel-freq", "freq-1"]

    def get_cap_he_center_channel_freq_2(self, interface: str, channel: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "center-channel-freq", "freq-2", channel]

    def get_cap_he_center_channel_freq_2_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "center-channel-freq", "freq-2"]

    def get_cap_he_channel_set_width(self, interface: str, width: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "channel-set-width", width]

    def get_cap_he_channel_set_width_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "channel-set-width"]

    def get_cap_he_coding_scheme(self, interface: str, scheme: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "coding-scheme", scheme]

    def get_cap_he_coding_scheme_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["capabilities", "he", "coding-scheme"]

    # ========================================================================
    # VIF (802.1q VLAN) paths
    # ========================================================================

    def get_vif_address(self, interface: str, vlan_id: str, address: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["address", address]

    def get_vif_description(self, interface: str, vlan_id: str, description: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["description", description]

    def get_vif_description_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["description"]

    def get_vif_mtu(self, interface: str, vlan_id: str, mtu: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mtu", mtu]

    def get_vif_mtu_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mtu"]

    def get_vif_mac(self, interface: str, vlan_id: str, mac: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mac", mac]

    def get_vif_mac_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mac"]

    def get_vif_vrf(self, interface: str, vlan_id: str, vrf: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["vrf", vrf]

    def get_vif_vrf_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["vrf"]

    def get_vif_disable(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["disable"]

    def get_vif_disable_link_detect(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["disable-link-detect"]

    def get_vif_redirect(self, interface: str, vlan_id: str, target: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["redirect", interface_name("redirect", target)]

    def get_vif_redirect_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["redirect"]

    def get_vif_mirror_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror"]

    def get_vif_mirror_ingress(self, interface: str, vlan_id: str, target: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror", "ingress", interface_name("mirror ingress", target)]

    def get_vif_mirror_ingress_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror", "ingress"]

    def get_vif_mirror_egress(self, interface: str, vlan_id: str, target: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror", "egress", interface_name("mirror egress", target)]

    def get_vif_mirror_egress_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror", "egress"]

    def get_vif_dhcp_options_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options"]

    def get_vif_dhcp_options_client_id(self, interface: str, vlan_id: str, client_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "client-id", client_id]

    def get_vif_dhcp_options_client_id_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "client-id"]

    def get_vif_dhcp_options_default_route_distance(self, interface: str, vlan_id: str, distance: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "default-route-distance", distance]

    def get_vif_dhcp_options_default_route_distance_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "default-route-distance"]

    def get_vif_dhcp_options_host_name(self, interface: str, vlan_id: str, host_name: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "host-name", host_name]

    def get_vif_dhcp_options_host_name_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "host-name"]

    def get_vif_dhcp_options_mtu(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "mtu"]

    def get_vif_dhcp_options_no_default_route(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "no-default-route"]

    def get_vif_dhcp_options_reject(self, interface: str, vlan_id: str, address: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "reject", address]

    def get_vif_dhcp_options_user_class(self, interface: str, vlan_id: str, user_class: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "user-class", user_class]

    def get_vif_dhcp_options_user_class_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "user-class"]

    def get_vif_dhcp_options_vendor_class_id(self, interface: str, vlan_id: str, vendor_class_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "vendor-class-id", vendor_class_id]

    def get_vif_dhcp_options_vendor_class_id_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "vendor-class-id"]

    def get_vif_dhcpv6_options_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options"]

    def get_vif_dhcpv6_options_duid(self, interface: str, vlan_id: str, duid: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "duid", duid]

    def get_vif_dhcpv6_options_duid_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "duid"]

    def get_vif_dhcpv6_options_no_release(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "no-release"]

    def get_vif_dhcpv6_options_parameters_only(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "parameters-only"]

    def get_vif_dhcpv6_options_rapid_commit(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "rapid-commit"]

    def get_vif_dhcpv6_options_temporary(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "temporary"]

    def get_vif_dhcpv6_options_pd(self, interface: str, vlan_id: str, pd_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "pd", pd_id]

    def get_vif_dhcpv6_options_pd_length(self, interface: str, vlan_id: str, pd_id: str, length: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "pd", pd_id, "length", length]

    def get_vif_dhcpv6_options_pd_length_path(self, interface: str, vlan_id: str, pd_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "pd", pd_id, "length"]

    def get_vif_dhcpv6_options_pd_interface(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + [
            "dhcpv6-options", "pd", pd_id, "interface", interface_name("dhcpv6-options pd interface", pd_interface),
        ]

    def get_vif_dhcpv6_options_pd_interface_address(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, address: str) -> List[str]:
        return self.get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface) + ["address", address]

    def get_vif_dhcpv6_options_pd_interface_address_path(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface) + ["address"]

    def get_vif_dhcpv6_options_pd_interface_sla_id(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> List[str]:
        return self.get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface) + ["sla-id", sla_id]

    def get_vif_dhcpv6_options_pd_interface_sla_id_path(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface) + ["sla-id"]

    def get_vif_ip_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip"]

    def get_vif_ip_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "adjust-mss", mss]

    def get_vif_ip_adjust_mss_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "adjust-mss"]

    def get_vif_ip_arp_cache_timeout(self, interface: str, vlan_id: str, timeout: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "arp-cache-timeout", timeout]

    def get_vif_ip_arp_cache_timeout_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "arp-cache-timeout"]

    def get_vif_ip_disable_arp_filter(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "disable-arp-filter"]

    def get_vif_ip_disable_forwarding(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "disable-forwarding"]

    def get_vif_ip_enable_arp_accept(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-arp-accept"]

    def get_vif_ip_enable_arp_announce(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-arp-announce"]

    def get_vif_ip_enable_arp_ignore(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-arp-ignore"]

    def get_vif_ip_enable_directed_broadcast(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-directed-broadcast"]

    def get_vif_ip_enable_proxy_arp(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-proxy-arp"]

    def get_vif_ip_proxy_arp_pvlan(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "proxy-arp-pvlan"]

    def get_vif_ip_source_validation(self, interface: str, vlan_id: str, mode: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "source-validation", mode]

    def get_vif_ip_source_validation_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "source-validation"]

    def get_vif_ipv6_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6"]

    def get_vif_ipv6_address_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address"]

    def get_vif_ipv6_accept_dad(self, interface: str, vlan_id: str, count: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "accept-dad", count]

    def get_vif_ipv6_accept_dad_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "accept-dad"]

    def get_vif_ipv6_address_autoconf(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "autoconf"]

    def get_vif_ipv6_address_eui64(self, interface: str, vlan_id: str, prefix: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "eui64", prefix]

    def get_vif_ipv6_address_no_default_link_local(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "no-default-link-local"]

    def get_vif_ipv6_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "adjust-mss", mss]

    def get_vif_ipv6_adjust_mss_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "adjust-mss"]

    def get_vif_ipv6_base_reachable_time(self, interface: str, vlan_id: str, seconds: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "base-reachable-time", seconds]

    def get_vif_ipv6_base_reachable_time_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "base-reachable-time"]

    def get_vif_ipv6_disable_forwarding(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "disable-forwarding"]

    def get_vif_ipv6_dup_addr_detect_transmits(self, interface: str, vlan_id: str, count: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "dup-addr-detect-transmits", count]

    def get_vif_ipv6_dup_addr_detect_transmits_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "dup-addr-detect-transmits"]

    def get_vif_ipv6_source_validation(self, interface: str, vlan_id: str, mode: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "source-validation", mode]

    def get_vif_ipv6_source_validation_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "source-validation"]

    def get_vif_egress_qos(self, interface: str, vlan_id: str, mapping: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["egress-qos", mapping]

    def get_vif_egress_qos_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["egress-qos"]

    def get_vif_ingress_qos(self, interface: str, vlan_id: str, mapping: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ingress-qos", mapping]

    def get_vif_ingress_qos_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ingress-qos"]

    # ========================================================================
    # VIF-S (QinQ service VLAN) paths
    # ========================================================================

    def get_vif_s_address(self, interface: str, s_vlan_id: str, address: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["address", address]

    def get_vif_s_description(self, interface: str, s_vlan_id: str, description: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["description", description]

    def get_vif_s_description_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["description"]

    def get_vif_s_mtu(self, interface: str, s_vlan_id: str, mtu: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["mtu", mtu]

    def get_vif_s_mtu_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["mtu"]

    def get_vif_s_mac(self, interface: str, s_vlan_id: str, mac: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["mac", mac]

    def get_vif_s_mac_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["mac"]

    def get_vif_s_vrf(self, interface: str, s_vlan_id: str, vrf: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["vrf", vrf]

    def get_vif_s_vrf_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["vrf"]

    def get_vif_s_disable(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["disable"]

    def get_vif_s_disable_link_detect(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["disable-link-detect"]

    def get_vif_s_redirect(self, interface: str, s_vlan_id: str, target: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["redirect", interface_name("redirect", target)]

    def get_vif_s_redirect_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["redirect"]

    def get_vif_s_mirror_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["mirror"]

    def get_vif_s_mirror_ingress(self, interface: str, s_vlan_id: str, target: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["mirror", "ingress", interface_name("mirror ingress", target)]

    def get_vif_s_mirror_ingress_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["mirror", "ingress"]

    def get_vif_s_mirror_egress(self, interface: str, s_vlan_id: str, target: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["mirror", "egress", interface_name("mirror egress", target)]

    def get_vif_s_mirror_egress_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["mirror", "egress"]

    def get_vif_s_dhcp_options_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options"]

    def get_vif_s_dhcp_options_client_id(self, interface: str, s_vlan_id: str, client_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "client-id", client_id]

    def get_vif_s_dhcp_options_client_id_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "client-id"]

    def get_vif_s_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, distance: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "default-route-distance", distance]

    def get_vif_s_dhcp_options_default_route_distance_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "default-route-distance"]

    def get_vif_s_dhcp_options_host_name(self, interface: str, s_vlan_id: str, host_name: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "host-name", host_name]

    def get_vif_s_dhcp_options_host_name_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "host-name"]

    def get_vif_s_dhcp_options_mtu(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "mtu"]

    def get_vif_s_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "no-default-route"]

    def get_vif_s_dhcp_options_reject(self, interface: str, s_vlan_id: str, address: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "reject", address]

    def get_vif_s_dhcp_options_user_class(self, interface: str, s_vlan_id: str, user_class: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "user-class", user_class]

    def get_vif_s_dhcp_options_user_class_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "user-class"]

    def get_vif_s_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, vendor_class_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "vendor-class-id", vendor_class_id]

    def get_vif_s_dhcp_options_vendor_class_id_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcp-options", "vendor-class-id"]

    def get_vif_s_dhcpv6_options_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options"]

    def get_vif_s_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, duid: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "duid", duid]

    def get_vif_s_dhcpv6_options_duid_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "duid"]

    def get_vif_s_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "no-release"]

    def get_vif_s_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "parameters-only"]

    def get_vif_s_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "rapid-commit"]

    def get_vif_s_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "temporary"]

    def get_vif_s_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, pd_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "pd", pd_id]

    def get_vif_s_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, pd_id: str, length: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "pd", pd_id, "length", length]

    def get_vif_s_dhcpv6_options_pd_length_path(self, interface: str, s_vlan_id: str, pd_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "pd", pd_id, "length"]

    def get_vif_s_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + [
            "dhcpv6-options", "pd", pd_id, "interface", interface_name("dhcpv6-options pd interface", pd_interface),
        ]

    def get_vif_s_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str, address: str) -> List[str]:
        return self.get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface) + ["address", address]

    def get_vif_s_dhcpv6_options_pd_interface_address_path(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface) + ["address"]

    def get_vif_s_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> List[str]:
        return self.get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface) + ["sla-id", sla_id]

    def get_vif_s_dhcpv6_options_pd_interface_sla_id_path(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface) + ["sla-id"]

    def get_vif_s_ip_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip"]

    def get_vif_s_ip_adjust_mss(self, interface: str, s_vlan_id: str, mss: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "adjust-mss", mss]

    def get_vif_s_ip_adjust_mss_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "adjust-mss"]

    def get_vif_s_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, timeout: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "arp-cache-timeout", timeout]

    def get_vif_s_ip_arp_cache_timeout_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "arp-cache-timeout"]

    def get_vif_s_ip_disable_arp_filter(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "disable-arp-filter"]

    def get_vif_s_ip_disable_forwarding(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "disable-forwarding"]

    def get_vif_s_ip_enable_arp_accept(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "enable-arp-accept"]

    def get_vif_s_ip_enable_arp_announce(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "enable-arp-announce"]

    def get_vif_s_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "enable-arp-ignore"]

    def get_vif_s_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "enable-directed-broadcast"]

    def get_vif_s_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "enable-proxy-arp"]

    def get_vif_s_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "proxy-arp-pvlan"]

    def get_vif_s_ip_source_validation(self, interface: str, s_vlan_id: str, mode: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "source-validation", mode]

    def get_vif_s_ip_source_validation_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ip", "source-validation"]

    def get_vif_s_ipv6_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6"]

    def get_vif_s_ipv6_address_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "address"]

    def get_vif_s_ipv6_accept_dad(self, interface: str, s_vlan_id: str, count: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "accept-dad", count]

    def get_vif_s_ipv6_accept_dad_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "accept-dad"]

    def get_vif_s_ipv6_address_autoconf(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "address", "autoconf"]

    def get_vif_s_ipv6_address_eui64(self, interface: str, s_vlan_id: str, prefix: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "address", "eui64", prefix]

    def get_vif_s_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "address", "no-default-link-local"]

    def get_vif_s_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, mss: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "adjust-mss", mss]

    def get_vif_s_ipv6_adjust_mss_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "adjust-mss"]

    def get_vif_s_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, seconds: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "base-reachable-time", seconds]

    def get_vif_s_ipv6_base_reachable_time_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "base-reachable-time"]

    def get_vif_s_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "disable-forwarding"]

    def get_vif_s_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, count: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "dup-addr-detect-transmits", count]

    def get_vif_s_ipv6_dup_addr_detect_transmits_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "dup-addr-detect-transmits"]

    def get_vif_s_ipv6_source_validation(self, interface: str, s_vlan_id: str, mode: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "source-validation", mode]

    def get_vif_s_ipv6_source_validation_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "source-validation"]

    def get_vif_s_protocol(self, interface: str, s_vlan_id: str, protocol: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["protocol", protocol]

    def get_vif_s_protocol_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["protocol"]

    # ========================================================================
    # VIF-C (QinQ customer VLAN) paths
    # ========================================================================

    def get_vif_c_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["address", address]

    def get_vif_c_description(self, interface: str, s_vlan_id: str, c_vlan_id: str, description: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["description", description]

    def get_vif_c_description_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["description"]

    def get_vif_c_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str, mtu: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["mtu", mtu]

    def get_vif_c_mtu_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["mtu"]

    def get_vif_c_mac(self, interface: str, s_vlan_id: str, c_vlan_id: str, mac: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["mac", mac]

    def get_vif_c_mac_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["mac"]

    def get_vif_c_vrf(self, interface: str, s_vlan_id: str, c_vlan_id: str, vrf: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["vrf", vrf]

    def get_vif_c_vrf_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["vrf"]

    def get_vif_c_disable(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["disable"]

    def get_vif_c_disable_link_detect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["disable-link-detect"]

    def get_vif_c_redirect(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["redirect", interface_name("redirect", target)]

    def get_vif_c_redirect_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["redirect"]

    def get_vif_c_mirror_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["mirror"]

    def get_vif_c_mirror_ingress(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["mirror", "ingress", interface_name("mirror ingress", target)]

    def get_vif_c_mirror_ingress_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["mirror", "ingress"]

    def get_vif_c_mirror_egress(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["mirror", "egress", interface_name("mirror egress", target)]

    def get_vif_c_mirror_egress_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["mirror", "egress"]

    def get_vif_c_dhcp_options_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options"]

    def get_vif_c_dhcp_options_client_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, client_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "client-id", client_id]

    def get_vif_c_dhcp_options_client_id_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "client-id"]

    def get_vif_c_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, c_vlan_id: str, distance: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "default-route-distance", distance]

    def get_vif_c_dhcp_options_default_route_distance_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "default-route-distance"]

    def get_vif_c_dhcp_options_host_name(self, interface: str, s_vlan_id: str, c_vlan_id: str, host_name: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "host-name", host_name]

    def get_vif_c_dhcp_options_host_name_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "host-name"]

    def get_vif_c_dhcp_options_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "mtu"]

    def get_vif_c_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "no-default-route"]

    def get_vif_c_dhcp_options_reject(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "reject", address]

    def get_vif_c_dhcp_options_user_class(self, interface: str, s_vlan_id: str, c_vlan_id: str, user_class: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "user-class", user_class]

    def get_vif_c_dhcp_options_user_class_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "user-class"]

    def get_vif_c_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, vendor_class_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "vendor-class-id", vendor_class_id]

    def get_vif_c_dhcp_options_vendor_class_id_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcp-options", "vendor-class-id"]

    def get_vif_c_dhcpv6_options_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options"]

    def get_vif_c_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, c_vlan_id: str, duid: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "duid", duid]

    def get_vif_c_dhcpv6_options_duid_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "duid"]

    def get_vif_c_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "no-release"]

    def get_vif_c_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "parameters-only"]

    def get_vif_c_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "rapid-commit"]

    def get_vif_c_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "temporary"]

    def get_vif_c_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "pd", pd_id]

    def get_vif_c_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, length: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "pd", pd_id, "length", length]

    def get_vif_c_dhcpv6_options_pd_length_path(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "pd", pd_id, "length"]

    def get_vif_c_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + [
            "dhcpv6-options", "pd", pd_id, "interface", interface_name("dhcpv6-options pd interface", pd_interface),
        ]

    def get_vif_c_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str, address: str) -> List[str]:
        return self.get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface) + ["address", address]

    def get_vif_c_dhcpv6_options_pd_interface_address_path(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface) + ["address"]

    def get_vif_c_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> List[str]:
        return self.get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface) + ["sla-id", sla_id]

    def get_vif_c_dhcpv6_options_pd_interface_sla_id_path(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface) + ["sla-id"]

    def get_vif_c_ip_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip"]

    def get_vif_c_ip_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str, mss: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "adjust-mss", mss]

    def get_vif_c_ip_adjust_mss_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "adjust-mss"]

    def get_vif_c_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, c_vlan_id: str, timeout: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "arp-cache-timeout", timeout]

    def get_vif_c_ip_arp_cache_timeout_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "arp-cache-timeout"]

    def get_vif_c_ip_disable_arp_filter(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "disable-arp-filter"]

    def get_vif_c_ip_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "disable-forwarding"]

    def get_vif_c_ip_enable_arp_accept(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "enable-arp-accept"]

    def get_vif_c_ip_enable_arp_announce(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "enable-arp-announce"]

    def get_vif_c_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "enable-arp-ignore"]

    def get_vif_c_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "enable-directed-broadcast"]

    def get_vif_c_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "enable-proxy-arp"]

    def get_vif_c_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "proxy-arp-pvlan"]

    def get_vif_c_ip_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str, mode: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "source-validation", mode]

    def get_vif_c_ip_source_validation_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ip", "source-validation"]

    def get_vif_c_ipv6_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6"]

    def get_vif_c_ipv6_address_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "address"]

    def get_vif_c_ipv6_accept_dad(self, interface: str, s_vlan_id: str, c_vlan_id: str, count: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "accept-dad", count]

    def get_vif_c_ipv6_accept_dad_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "accept-dad"]

    def get_vif_c_ipv6_address_autoconf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "address", "autoconf"]

    def get_vif_c_ipv6_address_eui64(self, interface: str, s_vlan_id: str, c_vlan_id: str, prefix: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "address", "eui64", prefix]

    def get_vif_c_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "address", "no-default-link-local"]

    def get_vif_c_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str, mss: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "adjust-mss", mss]

    def get_vif_c_ipv6_adjust_mss_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "adjust-mss"]

    def get_vif_c_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, c_vlan_id: str, seconds: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "base-reachable-time", seconds]

    def get_vif_c_ipv6_base_reachable_time_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "base-reachable-time"]

    def get_vif_c_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "disable-forwarding"]

    def get_vif_c_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, c_vlan_id: str, count: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "dup-addr-detect-transmits", count]

    def get_vif_c_ipv6_dup_addr_detect_transmits_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "dup-addr-detect-transmits"]

    def get_vif_c_ipv6_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str, mode: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "source-validation", mode]

    def get_vif_c_ipv6_source_validation_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "source-validation"]

    # ========================================================================
    # Config parsing (READ)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .wireless_config_parse import parse_config as parse_wireless_config

        return parse_wireless_config(self, full_config)
