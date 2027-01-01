import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { BgpRanges } from "./bgp-ranges";
import {
  bgpAfDistanceOps,
  bgpAfVpnOps,
  bgpAggregateAddOps,
  bgpAggregateDeleteOps,
  bgpAggregateFlagOps,
  bgpAggregateRouteMapOps,
  bgpBmpMirrorBufferOps,
  bgpBmpMonitorOps,
  bgpBmpSourceInterfaceOps,
  bgpBmpTargetDeleteOps,
  bgpBmpTargetOps,
  bgpBmpToggleOps,
  bgpEvpnOps,
  bgpInterfacesOps,
  bgpListenOps,
  bgpLocalInstallOps,
  bgpMaximumPathsOps,
  bgpNeighborOps,
  bgpNetworkAddOps,
  bgpNetworkBackdoorOps,
  bgpNetworkDeleteOps,
  bgpNetworkPathLimitOps,
  bgpNetworkRouteMapOps,
  bgpOverviewOps,
  bgpParametersOps,
  bgpPeerGroupOps,
  bgpRedistributeAddOps,
  bgpRedistributeDeleteOps,
  bgpRedistributeLeafOps,
  bgpSrv6Ops,
  type BgpAfDistanceForm,
  type BgpAfVpnForm,
  type BgpBmpTargetForm,
  type BgpEvpnForm,
  type BgpInterfaceRow,
  type BgpListenForm,
  type BgpMaximumPathsForm,
  type BgpNeighborDraft,
  type BgpNetworkForm,
  type BgpOverviewForm,
  type BgpParametersForm,
  type BgpPeerGroupDraft,
  type BgpRedistributeLeaf,
  type BgpSrv6Form,
} from "./bgp-save-ops";

// ============================================================================
// TypeScript Interfaces (matching backend Pydantic models)
// ============================================================================

export interface BgpTimers {
  keepalive: number | null;
  holdtime: number | null;
}

export interface BgpBestpath {
  as_path_confed: boolean;
  as_path_ignore: boolean;
  as_path_multipath_relax: boolean;
  bandwidth: string | null;
  compare_routerid: boolean;
  med: string[] | null;
  peer_type_multipath_relax: boolean;
}

export interface BgpDampening {
  half_life: number | null;
  re_use: number | null;
  start_suppress_time: number | null;
  max_suppress_time: number | null;
}

export interface BgpConfederation {
  identifier: number | null;
  peers: string[] | null;
}

export interface BgpDistanceGlobal {
  external: number | null;
  internal: number | null;
  local: number | null;
}

export interface BgpTcpKeepalive {
  idle: number | null;
  interval: number | null;
  probes: number | null;
}

/** Administrative distance of one prefix (`distance prefix <p> distance <n>`). */
export interface BgpDistancePrefix {
  prefix: string;
  distance: number | null;
}

export interface BgpParameters {
  router_id: string | null;
  cluster_id: string | null;
  default_local_pref: number | null;
  minimum_holdtime: number | null;
  labeled_unicast: string | null;
  log_neighbor_changes: boolean;
  always_compare_med: boolean;
  deterministic_med: boolean;
  ebgp_requires_policy: boolean;
  graceful_shutdown: boolean;
  no_client_to_client_reflection: boolean;
  no_fast_external_failover: boolean;
  allow_martian_nexthop: boolean;
  disable_ebgp_connected_route_check: boolean;
  fast_convergence: boolean;
  network_import_check: boolean;
  reject_as_sets: boolean;
  route_reflector_allow_outbound_policy: boolean;
  suppress_fib_pending: boolean;
  shutdown: boolean;
  no_hard_administrative_reset: boolean;
  no_suppress_duplicates: boolean;
  no_ipv6_auto_ra: boolean;
  bestpath: BgpBestpath;
  dampening: BgpDampening;
  confederation: BgpConfederation;
  distance_global: BgpDistanceGlobal;
  distance_prefixes: BgpDistancePrefix[];
  graceful_restart_stalepath_time: number | null;
  conditional_advertisement_timer: number | null;
  tcp_keepalive: BgpTcpKeepalive;
  as_notation: string | null;
  input_queue_limit: number | null;
  output_queue_limit: number | null;
  update_delay_establish_wait: number | null;
  update_delay_max_delay: number | null;
}

export interface BgpNeighborBfd {
  enabled: boolean;
  check_control_plane_failure: boolean;
  profile: string | null;
  strict: boolean;
  strict_hold_time: number | null;
}

export interface BgpNeighborCapability {
  dynamic: boolean;
  extended_nexthop: boolean;
  software_version: boolean;
}

export interface BgpNeighborTimers {
  connect: number | null;
  keepalive: number | null;
  holdtime: number | null;
}

export interface BgpNeighborLocalAs {
  asn: string | null;
  /** `local-as <asn> no-prepend` (true also when replace-as is set). */
  no_prepend: boolean;
  no_prepend_replace_as: boolean;
}

/** `path-attribute` of a neighbor or peer-group. */
export interface BgpPathAttribute {
  /** The node exists, also bare. */
  configured: boolean;
  discard: number[];
  treat_as_withdraw: number | null;
}

export interface BgpNeighborAddressFamilyConfig {
  route_map_export: string | null;
  route_map_import: string | null;
  prefix_list_export: string | null;
  prefix_list_import: string | null;
  filter_list_export: string | null;
  filter_list_import: string | null;
  distribute_list_export: string | null;
  distribute_list_import: string | null;
  soft_reconfiguration_inbound: boolean;
  route_reflector_client: boolean;
  route_server_client: boolean;
  nexthop_self: boolean;
  nexthop_self_force: boolean;
  addpath_tx_all: boolean;
  addpath_tx_per_as: boolean;
  allowas_in_number: number | null;
  as_override: boolean;
  attribute_unchanged_as_path: boolean;
  attribute_unchanged_med: boolean;
  attribute_unchanged_next_hop: boolean;
  default_originate: boolean;
  default_originate_route_map: string | null;
  maximum_prefix: number | null;
  maximum_prefix_out: number | null;
  remove_private_as: boolean;
  remove_private_as_all: boolean;
  disable_send_community_extended: boolean;
  disable_send_community_standard: boolean;
  weight: number | null;
  unsuppress_map: string | null;
  capability_orf_prefix_list_receive: boolean;
  capability_orf_prefix_list_send: boolean;
  conditionally_advertise_advertise_map: string | null;
  conditionally_advertise_exist_map: string | null;
  conditionally_advertise_non_exist_map: string | null;
  nexthop_local_unchanged: boolean;
}

/**
 * `neighbor <id> interface`: the session of a neighbor named by an interface,
 * or the source interface of a neighbor named by an address.
 */
export interface BgpNeighborInterface {
  remote_as: string | null;
  peer_group: string | null;
  v6only: boolean;
  v6only_remote_as: string | null;
  v6only_peer_group: string | null;
  source_interface: string | null;
}

export interface BgpNeighbor {
  address: string;
  remote_as: string | null;
  description: string | null;
  peer_group: string | null;
  update_source: string | null;
  password: string | null;
  port: number | null;
  shutdown: boolean;
  passive: boolean;
  solo: boolean;
  enforce_first_as: boolean;
  override_capability: boolean;
  strict_capability_match: boolean;
  disable_capability_negotiation: boolean;
  disable_connected_check: boolean;
  ebgp_multihop: number | null;
  advertisement_interval: number | null;
  graceful_restart: string | null;
  local_as: BgpNeighborLocalAs;
  local_role: string | null;
  local_role_strict: boolean;
  bfd: BgpNeighborBfd;
  link_state: boolean;
  capability: BgpNeighborCapability;
  timers: BgpNeighborTimers;
  ttl_security_hops: number | null;
  path_attribute: BgpPathAttribute;
  /** Null when the neighbor has no interface node. */
  interface: BgpNeighborInterface | null;
  address_families: Record<string, BgpNeighborAddressFamilyConfig>;
}

export interface BgpPeerGroup {
  name: string;
  remote_as: string | null;
  description: string | null;
  update_source: string | null;
  password: string | null;
  port: number | null;
  shutdown: boolean;
  passive: boolean;
  solo: boolean;
  override_capability: boolean;
  disable_capability_negotiation: boolean;
  disable_connected_check: boolean;
  ebgp_multihop: number | null;
  graceful_restart: string | null;
  local_as: BgpNeighborLocalAs;
  local_role: string | null;
  local_role_strict: boolean;
  bfd: BgpNeighborBfd;
  link_state: boolean;
  capability: BgpNeighborCapability;
  ttl_security_hops: number | null;
  path_attribute: BgpPathAttribute;
  address_families: Record<string, BgpNeighborAddressFamilyConfig>;
}

export interface BgpNetwork {
  prefix: string;
  route_map: string | null;
  backdoor: boolean;
  path_limit: number | null;
  label: string | null;
  rd: string | null;
}

export interface BgpAggregateAddress {
  prefix: string;
  as_set: boolean;
  summary_only: boolean;
  route_map: string | null;
}

export interface BgpRedistribute {
  protocol: string;
  metric: string | null;
  route_map: string | null;
  table: string | null;
}

/** VPN export/import leaves of a unicast address family. */
export interface BgpAddressFamilyVpn {
  export_vpn: boolean;
  import_vpn: boolean;
  import_vrfs: string[];
  label_vpn_export: string | null;
  label_vpn_per_nexthop: boolean;
  nexthop_vpn_export: string | null;
  rd_vpn_export: string | null;
  route_target_vpn_both: string | null;
  route_target_vpn_import: string | null;
  route_target_vpn_export: string | null;
  route_map_vpn_import: string | null;
  route_map_vpn_export: string | null;
  route_map_vrf_import: string | null;
  sid_vpn_export: string | null;
}

/** One `vni <vni>` of the l2vpn-evpn address family. */
export interface BgpEvpnVni {
  vni: string;
  advertise_default_gw: boolean;
  advertise_svi_ip: boolean;
  rd: string | null;
  /** The route-target node exists, also bare. */
  route_target: boolean;
  route_target_both: string[];
  route_target_import: string[];
  route_target_export: string[];
}

/**
 * l2vpn-evpn leaves other than the control flags. A boolean named after a
 * container (`advertise`, `flooding`, ...) says the node exists, also bare.
 */
export interface BgpAddressFamilyEvpn {
  advertise_pip: string | null;
  advertise: boolean;
  advertise_ipv4: boolean;
  advertise_ipv6: boolean;
  advertise_ipv4_unicast: boolean;
  advertise_ipv6_unicast: boolean;
  advertise_ipv4_unicast_route_map: string | null;
  advertise_ipv6_unicast_route_map: string | null;
  default_originate: boolean;
  default_originate_ipv4: boolean;
  default_originate_ipv6: boolean;
  rd: string | null;
  route_target: boolean;
  route_target_both: string[];
  route_target_import: string[];
  route_target_export: string[];
  flooding: boolean;
  flooding_disable: boolean;
  flooding_head_end_replication: boolean;
  mac_vrf: boolean;
  mac_vrf_soo: string | null;
  ead_es_frag: boolean;
  ead_es_frag_evi_limit: number | null;
  ead_es_route_target: boolean;
  ead_es_route_target_export: string[];
  vnis: BgpEvpnVni[];
}

export interface BgpAddressFamily {
  afi: string;
  networks: BgpNetwork[];
  aggregate_addresses: BgpAggregateAddress[];
  redistribute: BgpRedistribute[];
  maximum_paths_ebgp: number | null;
  maximum_paths_ibgp: number | null;
  evpn_flags: string[];
  distance_external: number | null;
  distance_internal: number | null;
  distance_local: number | null;
  distance_prefixes: BgpDistancePrefix[];
  vpn: BgpAddressFamilyVpn;
  /** The flowspec `local-install` node exists, also bare. */
  local_install: boolean;
  local_install_interfaces: string[];
  evpn: BgpAddressFamilyEvpn;
}

/** `interface <if>` with its `mpls forwarding` flag. */
export interface BgpInterface {
  name: string;
  mpls_forwarding: boolean;
}

export interface BgpListenRange {
  prefix: string;
  peer_group: string | null;
}

export interface BgpListen {
  limit: number | null;
  ranges: BgpListenRange[];
}

export interface BgpConfig {
  /** `protocols bgp` (or the VRF's) exists; every other field is the full shape either way. */
  configured: boolean;
  system_as: string | null;
  timers: BgpTimers;
  parameters: BgpParameters;
  neighbors: BgpNeighbor[];
  peer_groups: BgpPeerGroup[];
  address_families: BgpAddressFamily[];
  listen: BgpListen;
  interfaces: BgpInterface[];
  bmp: BgpBmp;
  srv6_locator: string | null;
  /** Configured `protocols segment-routing srv6 locator` names: the pick list of `srv6_locator` (a stored name may be outside it). */
  srv6_locator_names: string[];
  /** The router's own interface addresses: the pick list of an `update-source` address (a stored one may be outside it). */
  local_addresses: string[];
  sid_vpn_per_vrf_export: string | null;
  /** VRFs with their own BGP instance; the global instance cannot be deleted while any exists. Empty in a VRF. */
  dependent_vrfs: string[];
}

export interface BgpBmpMonitor {
  afi: string;
  policy: string;
}

export interface BgpBmpTarget {
  name: string;
  address: string | null;
  port: number | null;
  min_retry: number | null;
  max_retry: number | null;
  mirror: boolean;
  source_interface: string | null;
  monitors: BgpBmpMonitor[];
}

export interface BgpBmp {
  mirror_buffer_limit: number | null;
  targets: BgpBmpTarget[];
}

export interface BgpCapabilities {
  version: string;
  features: {
    neighbors: { supported: boolean; description: string };
    peer_groups: { supported: boolean; description: string };
    address_families: { supported: boolean; description: string };
    listen_ranges: { supported: boolean; description: string };
    bmp: {
      supported: boolean;
      description: string;
      monitor_policies: string[];
      monitor_afis: string[];
      source_interface: boolean;
    };
    srv6: { supported: boolean; description: string };
    local_role: { supported: boolean; description: string; values: string[] };
    /** `path-attribute treat-as-withdraw`. */
    path_attribute: { supported: boolean; description: string };
    /** Off on both versions: bgpd aborts when a stored discard value is removed or changed (#1952). */
    path_attribute_discard: { supported: boolean };
    redistribute: {
      supported: boolean;
      description: string;
      protocols: { "ipv4-unicast": string[]; "ipv6-unicast": string[] };
    };
    l2vpn_evpn_control_flags: { supported: boolean; flags: string[]; description: string };
    l2vpn_evpn_vni_flags: { supported: boolean; flags: string[] };
    l2vpn_evpn_advertise_pip: { supported: boolean };
    flowspec_local_install: { supported: boolean };
    /** Keywords a remote-as takes besides a number. */
    remote_as: { supported: boolean; values: string[] };
    /** Keywords `label vpn export` takes besides a number. */
    label_vpn_export: { supported: boolean; values: string[] };
    /** Keywords `sid vpn export` and `sid vpn per-vrf export` take besides a number. */
    sid_export: { supported: boolean; values: string[] };
    neighbor_link_state: { supported: boolean };
    peer_group_link_state: { supported: boolean };
    neighbor_bfd_strict: { supported: boolean };
    peer_group_bfd_strict: { supported: boolean };
    peer_group_solo: { supported: boolean };
    as_notation: { supported: boolean; values: string[] };
    bestpath_bandwidth: { supported: boolean; values: string[] };
    bestpath_med: { supported: boolean; values: string[] };
    graceful_restart: { supported: boolean; values: string[] };
    labeled_unicast: { supported: boolean; values: string[] };
    input_queue_limit: { supported: boolean };
    output_queue_limit: { supported: boolean };
    update_delay: { supported: boolean };
    remote_as_auto: { supported: boolean };
    l2vpn_evpn_advertise_all_vni: { supported: boolean };
  };
  /** What `import vrf` takes beside a VRF name. */
  values: { import_vrf_keywords: string[] };
  /** Bounds of every numeric leaf; the backend refuses a value outside them. */
  ranges: BgpRanges;
  redistribute_table_afis: string[];
  maximum_paths_afis: string[];
  address_family_types: {
    neighbor: string[];
    peer_group: string[];
    global: string[];
  };
  /**
   * Leaves the screen gates per AFI, by scope. `global` holds the address-family
   * leaves other than redistribute and maximum-paths (their own lists above) and
   * l2vpn-evpn (its own flags); a network child is named `network <child>`.
   */
  address_family_leaves: {
    neighbor: Record<string, string[]>;
    peer_group: Record<string, string[]>;
    global: Record<string, string[]>;
  };
  instance_name?: string;
  instance_id?: string;
}

export interface BgpBatchOperation {
  op: string;
  value?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

// ============================================================================
// API Service. Op building lives in bgp-save-ops.ts; this only posts.
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true, data: { message: "No changes" } };

/** Posts one batch and returns the commit result. */
export type BgpBatchSender = (operations: BgpBatchOperation[]) => Promise<VyOSResponse>;

const sendGlobalBatch: BgpBatchSender = async (operations) => {
  const result = await apiClient.post<VyOSResponse>("/vyos/bgp/batch", { operations });
  // The commit result stands when the cache refresh fails: the page re-reads
  // the device after every save.
  await apiClient.post<VyOSResponse>("/vyos/config/refresh").catch(() => undefined);
  return result;
};

/**
 * The saves alone. A service with its own sender (a VRF) is handed out as
 * this type: its reads are the global routes.
 */
export type BgpWriteService = Omit<BgpService, "getConfig" | "getCapabilities">;

export class BgpService {
  /** ``send`` is the global batch route unless a VRF passes its own (vrfService.bgp). */
  constructor(private readonly send: BgpBatchSender = sendGlobalBatch) {}

  async getCapabilities(): Promise<BgpCapabilities> {
    return apiClient.get<BgpCapabilities>("/vyos/bgp/capabilities");
  }

  async getConfig(refresh = false): Promise<BgpConfig> {
    return apiClient.get<BgpConfig>("/vyos/bgp/config", {
      refresh: refresh.toString(),
    });
  }

  /** Sends one batch. An unchanged form sends nothing; a rejected commit throws the device error. */
  async batchConfigure(operations: BgpBatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    return throwIfFailed(await this.send(operations));
  }

  /** Removes the whole BGP node (`protocols bgp`, or the VRF's). */
  async deleteBgp(): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_bgp" }]);
  }

  // Overview tab

  async saveOverview(current: BgpConfig, form: BgpOverviewForm): Promise<VyOSResponse> {
    return this.batchConfigure(bgpOverviewOps(current, form));
  }

  async saveListen(current: BgpListen, form: BgpListenForm): Promise<VyOSResponse> {
    return this.batchConfigure(bgpListenOps(current, form));
  }

  async saveSrv6(current: BgpConfig, form: BgpSrv6Form): Promise<VyOSResponse> {
    return this.batchConfigure(bgpSrv6Ops(current, form));
  }

  async saveInterfaces(current: BgpInterface[], rows: BgpInterfaceRow[]): Promise<VyOSResponse> {
    return this.batchConfigure(bgpInterfacesOps(current, rows));
  }

  // Neighbors and peer-groups

  async createNeighbor(draft: BgpNeighborDraft): Promise<VyOSResponse> {
    return this.batchConfigure(bgpNeighborOps(null, draft));
  }

  async updateNeighbor(original: BgpNeighbor, draft: BgpNeighborDraft): Promise<VyOSResponse> {
    return this.batchConfigure(bgpNeighborOps(original, draft));
  }

  async deleteNeighbor(address: string): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_neighbor", value: address }]);
  }

  async createPeerGroup(draft: BgpPeerGroupDraft): Promise<VyOSResponse> {
    return this.batchConfigure(bgpPeerGroupOps(null, draft));
  }

  async updatePeerGroup(original: BgpPeerGroup, draft: BgpPeerGroupDraft): Promise<VyOSResponse> {
    return this.batchConfigure(bgpPeerGroupOps(original, draft));
  }

  async deletePeerGroup(name: string): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_peer_group", value: name }]);
  }

  // Parameters tab

  async saveParameters(current: BgpParameters, form: BgpParametersForm): Promise<VyOSResponse> {
    return this.batchConfigure(bgpParametersOps(current, form));
  }

  // Address families tab. `families` is the loaded `address_families`: an edit that
  // empties a family deletes the family, and the last family the `address-family` node.

  async addNetwork(afi: string, leaves: readonly string[], form: BgpNetworkForm): Promise<VyOSResponse> {
    return this.batchConfigure(bgpNetworkAddOps(afi, leaves, form));
  }

  /** Backdoor of a configured network. */
  async setNetworkBackdoor(afi: string, prefix: string, backdoor: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(bgpNetworkBackdoorOps(afi, prefix, backdoor));
  }

  /** Path-limit of a configured network; blank deletes the leaf. */
  async saveNetworkPathLimit(afi: string, network: BgpNetwork, value: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpNetworkPathLimitOps(afi, network, value));
  }

  /** Route-map of a configured network; blank deletes the leaf. */
  async saveNetworkRouteMap(afi: string, network: BgpNetwork, value: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpNetworkRouteMapOps(afi, network, value));
  }

  async deleteNetwork(families: BgpAddressFamily[], afi: string, prefix: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpNetworkDeleteOps(families, afi, prefix));
  }

  /** Diff save of the address-family distance trio and prefixes. */
  async saveAfDistance(families: BgpAddressFamily[], afi: string, form: BgpAfDistanceForm): Promise<VyOSResponse> {
    return this.batchConfigure(bgpAfDistanceOps(families, afi, form));
  }

  /** Diff save of the address-family VPN leaves. */
  async saveAfVpn(families: BgpAddressFamily[], afi: string, form: BgpAfVpnForm): Promise<VyOSResponse> {
    return this.batchConfigure(bgpAfVpnOps(families, afi, form));
  }

  /** Diff save of the l2vpn-evpn address family. */
  async saveEvpn(families: BgpAddressFamily[], form: BgpEvpnForm): Promise<VyOSResponse> {
    return this.batchConfigure(bgpEvpnOps(families, form));
  }

  /** Diff save of the flowspec `local-install interface` list. */
  async saveLocalInstall(families: BgpAddressFamily[], afi: string, interfaces: string[]): Promise<VyOSResponse> {
    return this.batchConfigure(bgpLocalInstallOps(families, afi, interfaces));
  }

  async addRedistribute(afi: string, protocol: string, routeMap: string, metric: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpRedistributeAddOps(afi, { protocol }, routeMap, metric));
  }

  /** Route-map or metric of a configured redistribute source (protocol or table); blank deletes the leaf. */
  async saveRedistributeLeaf(afi: string, row: BgpRedistribute, leaf: BgpRedistributeLeaf, value: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpRedistributeLeafOps(afi, row, leaf, value));
  }

  async deleteRedistribute(families: BgpAddressFamily[], afi: string, protocol: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpRedistributeDeleteOps(families, afi, { protocol }));
  }

  async addRedistributeTable(afi: string, table: string, routeMap: string, metric: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpRedistributeAddOps(afi, { table }, routeMap, metric));
  }

  async deleteRedistributeTable(families: BgpAddressFamily[], afi: string, table: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpRedistributeDeleteOps(families, afi, { table }));
  }

  async addAggregateAddress(
    afi: string,
    form: { prefix: string; asSet: boolean; summaryOnly: boolean; routeMap: string },
  ): Promise<VyOSResponse> {
    return this.batchConfigure(bgpAggregateAddOps(afi, form));
  }

  /** Route-map of a configured aggregate; blank deletes the leaf. */
  async saveAggregateRouteMap(afi: string, aggregate: BgpAggregateAddress, value: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpAggregateRouteMapOps(afi, aggregate, value));
  }

  /** `as-set` or `summary-only` of a configured aggregate. */
  async setAggregateFlag(afi: string, aggregate: BgpAggregateAddress, flag: "as_set" | "summary_only", enabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(bgpAggregateFlagOps(afi, aggregate, flag, enabled));
  }

  async deleteAggregateAddress(families: BgpAddressFamily[], afi: string, prefix: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpAggregateDeleteOps(families, afi, prefix));
  }

  async saveMaximumPaths(families: BgpAddressFamily[], afi: string, form: BgpMaximumPathsForm): Promise<VyOSResponse> {
    return this.batchConfigure(bgpMaximumPathsOps(families, afi, form));
  }

  // BMP tab. `bmp` is the loaded node: its last child out takes it along.

  async saveBmpTarget(original: BgpBmpTarget | null, form: BgpBmpTargetForm): Promise<VyOSResponse> {
    return this.batchConfigure(bgpBmpTargetOps(original, form));
  }

  async setBmpMirror(name: string, enabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(bgpBmpToggleOps(name, "mirror", enabled));
  }

  async setBmpSourceInterface(name: string, iface: string | null): Promise<VyOSResponse> {
    return this.batchConfigure(bgpBmpSourceInterfaceOps(name, iface));
  }

  async setBmpMonitor(target: BgpBmpTarget, afi: string, policy: string, enabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(bgpBmpMonitorOps(target, afi, policy, enabled));
  }

  async deleteBmpTarget(bmp: BgpBmp, name: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpBmpTargetDeleteOps(bmp, name));
  }

  async saveBmpMirrorBufferLimit(bmp: BgpBmp, value: string): Promise<VyOSResponse> {
    return this.batchConfigure(bgpBmpMirrorBufferOps(bmp, value));
  }
}

export const bgpService = new BgpService();
