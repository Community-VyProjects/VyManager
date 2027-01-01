/**
 * Types for the ethernet interface API (`/vyos/ethernet`). The config shapes
 * mirror the router's response models: every section is always present, flags
 * are plain booleans, and `multi:` leaves are string arrays.
 */
import type { NumberRange } from "../../validators/number-range";

// ============================================================================
// Config (GET /vyos/ethernet/config)
// ============================================================================

export interface MirrorConfig {
  /** True when the `mirror` node exists, even with no leaf under it. */
  configured: boolean;
  ingress: string | null;
  egress: string | null;
}

export interface DHCPOptionsConfig {
  client_id: string | null;
  default_route_distance: string | null;
  host_name: string | null;
  mtu: boolean;
  no_default_route: boolean;
  reject: string[];
  user_class: string | null;
  vendor_class_id: string | null;
}

export interface PrefixDelegationInterface {
  name: string;
  address: string | null;
  sla_id: string | null;
}

export interface PrefixDelegation {
  id: string;
  length: string | null;
  interfaces: PrefixDelegationInterface[];
}

export interface DHCPv6OptionsConfig {
  duid: string | null;
  no_release: boolean;
  no_request_dns: boolean;
  no_request_domain_name: boolean;
  parameters_only: boolean;
  rapid_commit: boolean;
  temporary: boolean;
  pd: PrefixDelegation[];
}

export interface IPConfig {
  adjust_mss: string | null;
  arp_cache_timeout: string | null;
  disable_arp_filter: boolean;
  disable_forwarding: boolean;
  enable_arp_accept: boolean;
  enable_arp_announce: boolean;
  enable_arp_ignore: boolean;
  enable_directed_broadcast: boolean;
  enable_proxy_arp: boolean;
  proxy_arp_pvlan: boolean;
  source_validation: string | null;
}

export interface IPv6Config {
  accept_dad: string | null;
  address_autoconf: boolean;
  address_eui64: string[];
  address_interface_identifier: string | null;
  address_no_default_link_local: boolean;
  adjust_mss: string | null;
  base_reachable_time: string | null;
  disable_forwarding: boolean;
  dup_addr_detect_transmits: string | null;
  source_validation: string | null;
}

/** Leaves the interface and every vif, vif-s and vif-c share. */
export interface SubInterfaceConfig {
  addresses: string[];
  description: string | null;
  mtu: string | null;
  mac: string | null;
  vrf: string | null;
  disable: boolean;
  disable_link_detect: boolean;
  redirect: string | null;
  mirror: MirrorConfig;
  dhcp_options: DHCPOptionsConfig;
  dhcpv6_options: DHCPv6OptionsConfig;
  ip: IPConfig;
  ipv6: IPv6Config;
}

export interface VIFCConfig extends SubInterfaceConfig {
  vlan_id: string;
}

export interface VIFConfig extends SubInterfaceConfig {
  vlan_id: string;
  egress_qos: string | null;
  ingress_qos: string | null;
}

export interface VIFSConfig extends SubInterfaceConfig {
  vlan_id: string;
  protocol: string | null;
  vif_c: VIFCConfig[];
}

export interface OffloadConfig {
  gro: boolean;
  gso: boolean;
  hw_tc_offload: boolean;
  lro: boolean;
  rfs: boolean;
  rps: boolean;
  rx: boolean;
  sg: boolean;
  tso: boolean;
}

export interface RingBufferConfig {
  rx: string | null;
  tx: string | null;
}

export interface InterruptCoalescingConfig {
  adaptive_rx: boolean;
  adaptive_tx: boolean;
  cqe_mode_rx: boolean;
  cqe_mode_tx: boolean;
  pkt_rate_high: string | null;
  pkt_rate_low: string | null;
  rx_frame_high: string | null;
  rx_frame_low: string | null;
  rx_frames: string | null;
  rx_frames_irq: string | null;
  rx_usecs: string | null;
  rx_usecs_high: string | null;
  rx_usecs_irq: string | null;
  rx_usecs_low: string | null;
  sample_interval: string | null;
  stats_block_usecs: string | null;
  tx_aggr_max_bytes: string | null;
  tx_aggr_max_frames: string | null;
  tx_aggr_time_usecs: string | null;
  tx_frame_high: string | null;
  tx_frame_low: string | null;
  tx_frames: string | null;
  tx_frames_irq: string | null;
  tx_usecs: string | null;
  tx_usecs_high: string | null;
  tx_usecs_irq: string | null;
  tx_usecs_low: string | null;
}

export interface EAPoLConfig {
  /** True when the `eapol` node exists. */
  configured: boolean;
  ca_certificate: string[];
  certificate: string | null;
  /** `"***"` when the device holds a passphrase; the value is never returned. */
  passphrase: string | null;
}

export interface EVPNConfig {
  uplink: boolean;
}

export interface EthernetInterface extends SubInterfaceConfig {
  name: string;
  type: string;
  hw_id: string | null;
  duplex: string | null;
  speed: string | null;
  disable_flow_control: boolean;
  offload: OffloadConfig;
  ring_buffer: RingBufferConfig;
  switchdev: boolean;
  interrupt_coalescing: InterruptCoalescingConfig;
  eapol: EAPoLConfig;
  evpn: EVPNConfig;
  vif: VIFConfig[];
  vif_s: VIFSConfig[];
}

export interface EthernetConfigResponse {
  interfaces: EthernetInterface[];
  total: number;
  by_type: Record<string, number>;
  by_vrf: Record<string, number>;
}

// ============================================================================
// Capabilities (GET /vyos/ethernet/capabilities)
// ============================================================================

/** Leaves only some VyOS versions have, and the 1.5 rule for an IPv6 network address; the rest is on both. */
export type EthernetFeature =
  | "address_ipv6_network"
  | "interrupt_coalescing"
  | "switchdev"
  | "offload_rx"
  | "dhcpv6_no_request_dns"
  | "dhcpv6_no_request_domain_name"
  | "ipv6_interface_identifier";

export interface EthernetValueLists {
  duplex: string[];
  speed: string[];
  source_validation: string[];
  accept_dad: string[];
  address_keywords: string[];
  adjust_mss_keywords: string[];
  vif_s_protocol: string[];
}

export type EthernetRangeKey =
  | "mtu"
  | "vlan_id"
  | "description_bytes"
  | "ring_buffer"
  | "adjust_mss"
  | "arp_cache_timeout"
  | "base_reachable_time"
  | "dup_addr_detect_transmits"
  | "dhcp_default_route_distance"
  | "pd_id"
  | "pd_length"
  | "pd_interface_address"
  | "pd_sla_id";

/** The ones of leaves 1.4 lacks; a device without the leaf serves no bounds for it. */
export type EthernetV15RangeKey = "coalesce_usecs" | "coalesce_count";

/** The value lists the shared sub-interface fields read; every parent type serves them. */
export type SubInterfaceValueLists = Omit<EthernetValueLists, "duplex" | "speed">;

/** The bounds the shared sub-interface fields and checks read. */
export type SubInterfaceRangeKey = Exclude<EthernetRangeKey, "ring_buffer">;

/** The value lists of the shared leaves alone, as a type without VLAN levels (WWAN) serves them. */
export type SubLeafValueLists = Omit<SubInterfaceValueLists, "vif_s_protocol">;

/** The bounds of the shared leaves alone, as a type without VLAN levels (WWAN) serves them. */
export type SubLeafRangeKey = Exclude<SubInterfaceRangeKey, "vlan_id">;

export interface EthernetCapabilities {
  version: string;
  features: Record<EthernetFeature, { supported: boolean; description: string }>;
  values: EthernetValueLists;
  ranges: Record<EthernetRangeKey, NumberRange> & Partial<Record<EthernetV15RangeKey, NumberRange>>;
}

// ============================================================================
// Transceiver diagnostics
// ============================================================================

export interface TransceiverMeasurement {
  value?: string | null;
  low_alarm?: string | null;
  low_warning?: string | null;
  high_warning?: string | null;
  high_alarm?: string | null;
}

export interface TransceiverStatus {
  interface: string;
  present: boolean;
  unsupported?: boolean;
  read_error?: boolean;
  transceiver?: string | null;
  vendor?: string | null;
  part_number?: string | null;
  serial_number?: string | null;
  measurements: Record<string, TransceiverMeasurement>;
  alarms: string[];
  warnings: string[];
  raw: string;
}

// ============================================================================
// Batch (POST /vyos/ethernet/batch)
// ============================================================================

/**
 * One builder op with the arguments that follow `interface` in its signature.
 * `wireOperations` packs `args` into the wire `value`.
 */
export interface EthernetOp {
  op: string;
  args: string[];
}

/** An op as the batch routers take it. */
export interface WireBatchOperation {
  op: string;
  value?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

/**
 * What the shared VLAN modals need from the parent's service: `ethernetService`
 * for ethernet VLANs, `bondingService` for bond VLANs, `bridgeService` for
 * bridge vifs, `pseudoEthernetService` for pseudo-ethernet VLANs,
 * `virtualEthernetService` for virtual-ethernet VLANs, `wirelessService` for
 * wireless VLANs.
 * A rejected commit throws; an empty op list posts nothing.
 */
export interface VlanBatchService {
  batchConfigure(parent: string, operations: EthernetOp[]): Promise<VyOSResponse>;
}

/** A parent interface as the VLAN modals read it (ethernet, bond, bridge, pseudo-ethernet, virtual-ethernet or wireless). */
export interface VlanParent {
  name: string;
  description: string | null;
  mtu: string | null;
  vif: { vlan_id: string; mtu: string | null }[];
  vif_s: { vlan_id: string; mtu: string | null; vif_c: { vlan_id: string; mtu: string | null }[] }[];
}
