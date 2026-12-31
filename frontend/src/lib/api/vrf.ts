/**
 * VRF API Service
 * Handles all VRF (Virtual Routing and Forwarding) related API operations for VyOS.
 * Supports full protocol subtree management: static routes, RPKI, failover,
 * OSPF, OSPFv3, IS-IS, BGP, DHCP server, DHCPv6 server.
 */

import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { apiClient } from "./client";
import { BgpService, type BgpCapabilities, type BgpConfig, type BgpWriteService } from "./bgp";
import {
  FailoverService,
  type FailoverCapabilities,
  type FailoverConfig,
  type FailoverWriteService,
} from "./failover";
import { IsisService, type IsisCapabilities, type IsisConfig, type IsisWriteService } from "./isis";
import { OspfService, type OspfCapabilities, type OspfConfig, type OspfWriteService } from "./ospf";
import {
  Ospfv3Service,
  type Ospfv3Capabilities,
  type Ospfv3Config,
  type Ospfv3WriteService,
} from "./ospfv3";
import { RpkiService, type RpkiCapabilities, type RpkiConfig, type RpkiWriteService } from "./rpki";
import { ddnsSaveOps, type DdnsCapabilities, type DdnsWriteService, type DHCPDdnsConfig, type DHCPServerRanges } from "./dhcp-server";
import type { DHCPv6RangeKey } from "./dhcpv6-server";
import type { StaticRoute, StaticRouteLeafRanges, StaticRoutesCapabilities } from "./static-routes";
import {
  deleteStaticRouteOps,
  staticRouteSaveOps,
  type RouteFamily,
  type StaticRouteFeatures,
  type StaticRouteFields,
} from "./static-routes-save-ops";
import { vrfInstanceOps, type VrfInstanceForm } from "./vrf-save-ops";

// ============================================================================
// Core VRF Types
// ============================================================================

export interface VrfIpProtocolRouteMap {
  protocol: string;
  route_map: string;
}

export interface VrfIpSettings {
  disable_forwarding: boolean;
  nht_no_resolve_via_default: boolean;
  protocol_route_maps: VrfIpProtocolRouteMap[];
}

// ============================================================================
// Static Routes Types
// ============================================================================

/** `vrf name <vrf> protocols static` is the global route tree. */
export interface VrfStaticConfig {
  routes: StaticRoute[];
  routes6: StaticRoute[];
}

/** Static route leaves this device has, read from the VRF capabilities. */
export function vrfStaticRouteFeatures(caps: VrfCapabilities): StaticRouteFeatures {
  return {
    ipv4Segments: caps.features.static_route_ipv4_segments.supported,
    bfdSourceProfile: caps.features.static_route_bfd_source_profile.supported,
    dhcpInterfaceMulti: caps.features.static_route_dhcp_interface_multi.supported,
  };
}

// ============================================================================
// Protocol Summary Types: the OSPF, OSPFv3, IS-IS, BGP, RPKI and failover read models
// ============================================================================

/** Always present: an unconfigured VRF has `configured` false and the empty read model. */
export interface VrfOspfSummary {
  configured: boolean;
  raw_config: Record<string, unknown> | null;
  /** The global OSPF read model of `vrf name <vrf> protocols ospf`. */
  config: OspfConfig;
}

/** Always present: an unconfigured VRF has `configured` false and the empty read model. */
export interface VrfOspfv3Summary {
  configured: boolean;
  raw_config: Record<string, unknown> | null;
  /** The global OSPFv3 read model of `vrf name <vrf> protocols ospfv3`. */
  config: Ospfv3Config;
}

/** Always present: an unconfigured VRF has `configured` false and the empty read model. */
export interface VrfIsisSummary {
  configured: boolean;
  raw_config: Record<string, unknown> | null;
  /** The global IS-IS read model of `vrf name <vrf> protocols isis`. */
  config: IsisConfig;
}

/** Always present: an unconfigured VRF has `configured` false and the empty read model. */
export interface VrfBgpSummary {
  configured: boolean;
  raw_config: Record<string, unknown> | null;
  /** The global BGP read model of `vrf name <vrf> protocols bgp`. */
  config: BgpConfig;
}

/** Always present: an unconfigured VRF has `configured` false and the empty read model. */
export interface VrfRpkiSummary {
  configured: boolean;
  raw_config: Record<string, unknown> | null;
  /** The global RPKI read model of `vrf name <vrf> protocols rpki`. */
  config: RpkiConfig;
}

/** Always present: an unconfigured VRF has `configured` false and the empty read model. */
export interface VrfFailoverSummary {
  configured: boolean;
  raw_config: Record<string, unknown> | null;
  /** The global failover read model of `vrf name <vrf> protocols failover`. */
  config: FailoverConfig;
}

// ============================================================================
// DHCP / DHCPv6 Types
// ============================================================================

export interface VrfDhcpSubnetSummary {
  prefix: string;
  default_router: string | null;
  ranges: number;
  static_mappings: number;
}

export interface VrfDhcpNetworkSummary {
  name: string;
  description: string | null;
  disabled: boolean;
  subnets: VrfDhcpSubnetSummary[];
}

export interface VrfDhcpConfig {
  configured: boolean;
  disabled: boolean;
  shared_networks: VrfDhcpNetworkSummary[];
  /** The global read model of `dynamic-dns-update`. */
  ddns: DHCPDdnsConfig;
  raw_config: Record<string, unknown> | null;
}

export interface VrfDhcpv6SubnetSummary {
  prefix: string;
  ranges: number;
  static_mappings: number;
}

export interface VrfDhcpv6NetworkSummary {
  name: string;
  description: string | null;
  disabled: boolean;
  subnets: VrfDhcpv6SubnetSummary[];
}

export interface VrfDhcpv6Config {
  configured: boolean;
  disabled: boolean;
  shared_networks: VrfDhcpv6NetworkSummary[];
  raw_config: Record<string, unknown> | null;
}

// ============================================================================
// VRF Instance
// ============================================================================

export interface VrfInstance {
  name: string;
  description: string | null;
  disabled: boolean;
  table: number | null;
  vni: number | null;
  /** Interfaces bound to this VRF; its routing protocols take only these. */
  interfaces: string[];
  ip: VrfIpSettings;
  ipv6: VrfIpSettings;
  protocols: string[];
  services: string[];
  static: VrfStaticConfig | null;
  rpki: VrfRpkiSummary;
  failover: VrfFailoverSummary;
  ospf: VrfOspfSummary;
  ospfv3: VrfOspfv3Summary;
  isis: VrfIsisSummary;
  bgp: VrfBgpSummary;
  dhcp: VrfDhcpConfig | null;
  dhcpv6: VrfDhcpv6Config | null;
}

export interface VrfConfig {
  bind_to_all: boolean;
  instances: VrfInstance[];
}

// ============================================================================
// Capabilities
// ============================================================================

export interface VrfFeatureFlag {
  supported: boolean;
  description: string;
}

/** The global DHCP bounds, and those of the option leaves the global screen reads from its catalog. */
export type VrfDhcpRangeKey = keyof DHCPServerRanges | "bootfile_size" | "interface_mtu" | "ipv6_only_preferred";

/** The global DHCPv6 bounds without the 1.4 one: a VRF has the service on 1.5 only. */
export type VrfDhcpv6RangeKey = Exclude<DHCPv6RangeKey, "pd_start_prefix_length">;

export type VrfDhcpRanges = Record<VrfDhcpRangeKey, NumberRange>;
/** The CLI values of the DHCP leaves that take a fixed set. */
export type VrfDhcpValues = Record<"ha_mode" | "ha_status" | "time_zone", string[]>;
export type VrfDhcpv6Ranges = Record<VrfDhcpv6RangeKey, NumberRange>;

export interface VrfCapabilities {
  version: string;
  features: {
    vrf_instances: VrfFeatureFlag;
    bind_to_all: VrfFeatureFlag;
    vni: VrfFeatureFlag;
    ip_settings: VrfFeatureFlag;
    ipv6_settings: VrfFeatureFlag;
    protocol_route_maps: VrfFeatureFlag & {
      ip_protocols: string[];
      ipv6_protocols: string[];
    };
    static_routes: VrfFeatureFlag;
    rpki: VrfFeatureFlag;
    failover: VrfFeatureFlag;
    ospf: VrfFeatureFlag;
    ospfv3: VrfFeatureFlag;
    isis: VrfFeatureFlag;
    bgp: VrfFeatureFlag;
    dhcp_server: VrfFeatureFlag;
    dhcpv6_server: VrfFeatureFlag;
    static_route_ipv4_segments: VrfFeatureFlag;
    static_route_bfd_source_profile: VrfFeatureFlag;
    static_route_dhcp_interface_multi: VrfFeatureFlag;
  };
  /** Lab rules of the instance leaves, served by the mapper. */
  instance: {
    name_max_length: number;
    /** Regex the whole name has to match. */
    name_pattern: string;
    /** Names the commit refuses. */
    reserved_names: string[];
    /** Interface types a name cannot start with. */
    reserved_prefixes: string[];
    reserved_tables: number[];
    description_max_length: number;
  };
  ranges: { table: NumberRange; vni: NumberRange };
  /** VRF static routes run the global route ops: these are the global values and bounds. */
  static: { values: StaticRoutesCapabilities["values"]; ranges: StaticRouteLeafRanges };
  /** Null where a VRF has no DHCP server. */
  dhcp: { ranges: VrfDhcpRanges; values: VrfDhcpValues; fields: DdnsCapabilities["fields"] } | null;
  /** Null where a VRF has no DHCPv6 server. */
  dhcpv6: { ranges: VrfDhcpv6Ranges } | null;
  /** VRF OSPF runs the global OSPF builder: its capabilities as they hold below a VRF. */
  ospf: OspfCapabilities;
  /** VRF OSPFv3 runs the global OSPFv3 builder: these are its capabilities. */
  ospfv3: Ospfv3Capabilities;
  /** VRF IS-IS runs the global IS-IS builder: these are its capabilities. */
  isis: IsisCapabilities;
  /** VRF BGP runs the global BGP builder: its capabilities as they hold below a VRF. */
  bgp: BgpCapabilities;
  /** VRF RPKI runs the global RPKI builder: these are its capabilities. */
  rpki: RpkiCapabilities;
  /** VRF failover runs the global failover builder: these are its capabilities. */
  failover: FailoverCapabilities;
  instance_name?: string;
  instance_id?: string;
}

export interface VrfOptionalTabs {
  rpki: boolean;
  failover: boolean;
  dhcp: boolean;
  dhcpv6: boolean;
}

/** Device-dependent VRF tabs, read from the capability flags only. */
export function vrfOptionalTabs(features: VrfCapabilities["features"]): VrfOptionalTabs {
  return {
    rpki: features.rpki.supported,
    failover: features.failover.supported,
    dhcp: features.dhcp_server.supported,
    dhcpv6: features.dhcpv6_server.supported,
  };
}

// ============================================================================
// Batch Operations
// ============================================================================

export interface VrfBatchOperation {
  op: string;
  value?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

/** A global batch op of a protocol whose VRF tree is the global one. */
interface ProtocolOperation {
  op: string;
  value?: string | null;
}

/**
 * A global op as the VRF batch op: `<verb>_vrf_<node>_<suffix>`, or `<verb>_vrf_<node>` for the
 * op of the node itself (`root` is that op's suffix), with `leading` in front of the value.
 */
function operationBelowVrf(node: string, root: string, leading: string[], operation: ProtocolOperation): VrfBatchOperation {
  const verb = ["set", "delete"].find((v) => operation.op.startsWith(`${v}_`));
  if (!verb) throw new Error(`Not a set or delete op: ${operation.op}`);
  const suffix = operation.op.slice(verb.length + 1);
  return {
    op: suffix === root ? `${verb}_vrf_${node}` : `${verb}_vrf_${node}_${suffix}`,
    value: (operation.value == null ? leading : [...leading, operation.value]).join(","),
  };
}

/**
 * A global protocol op as the VRF batch op: `set_net` of IS-IS is
 * `set_vrf_isis_net` with the VRF in front of the value, and the protocol
 * node delete (`delete_isis`) is `delete_vrf_isis`.
 */
function vrfProtocolOperation(
  protocol: "ospf" | "ospfv3" | "isis" | "bgp" | "rpki",
  vrfName: string,
  operation: ProtocolOperation,
): VrfBatchOperation {
  return operationBelowVrf(protocol, protocol, [vrfName], operation);
}

export const vrfOspfOperation = (vrfName: string, operation: ProtocolOperation): VrfBatchOperation =>
  vrfProtocolOperation("ospf", vrfName, operation);

export const vrfOspfv3Operation = (vrfName: string, operation: ProtocolOperation): VrfBatchOperation =>
  vrfProtocolOperation("ospfv3", vrfName, operation);

export const vrfIsisOperation = (vrfName: string, operation: ProtocolOperation): VrfBatchOperation =>
  vrfProtocolOperation("isis", vrfName, operation);

export const vrfBgpOperation = (vrfName: string, operation: ProtocolOperation): VrfBatchOperation =>
  vrfProtocolOperation("bgp", vrfName, operation);

export const vrfRpkiOperation = (vrfName: string, operation: ProtocolOperation): VrfBatchOperation =>
  vrfProtocolOperation("rpki", vrfName, operation);

/**
 * A global failover op as the VRF batch op. The global route binds the
 * destination from the request; here it follows the VRF in the value, and the
 * op names the route node: `set_next_hop_metric` is
 * `set_vrf_failover_route_next_hop_metric`, `delete_route` is
 * `delete_vrf_failover_route`.
 */
export const vrfFailoverOperation = (
  vrfName: string,
  destination: string,
  operation: ProtocolOperation,
): VrfBatchOperation => operationBelowVrf("failover_route", "route", [vrfName, destination], operation);

// ============================================================================
// API Service
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true, data: null };

/** The DHCP servers of a VRF, as its capabilities and batch ops name them. */
export type VrfDhcpService = "dhcp" | "dhcpv6";

/** Runs one commit; a screen passes its busy tracker (`useScreenBusy`), so nothing else starts meanwhile. */
type CommitRunner = <T>(commit: () => Promise<T>) => Promise<T>;

const runNow: CommitRunner = (commit) => commit();

class VrfService {
  async getCapabilities(): Promise<VrfCapabilities> {
    return apiClient.get<VrfCapabilities>("/vyos/vrf/capabilities");
  }

  async getConfig(refresh = false): Promise<VrfConfig> {
    return apiClient.get<VrfConfig>("/vyos/vrf/config", {
      refresh: refresh.toString(),
    });
  }

  /** Commit one batch; a rejected commit throws the device error. An empty batch is not sent. */
  async batchConfigure(operations: VrfBatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = throwIfFailed(await apiClient.post<VyOSResponse>("/vyos/vrf/batch", { operations }));
    // The commit result stands when the cache refresh fails: the page
    // re-reads the device after every save.
    await apiClient.post<VyOSResponse>("/vyos/config/refresh").catch(() => undefined);
    return result;
  }

  // ==========================================================================
  // VRF Instance CRUD
  // ==========================================================================

  async createVrf(form: VrfInstanceForm): Promise<VyOSResponse> {
    return this.batchConfigure(vrfInstanceOps(null, form));
  }

  /** Edit an instance: only the leaves the form changed are sent. */
  async updateVrf(original: VrfInstance, form: VrfInstanceForm): Promise<VyOSResponse> {
    return this.batchConfigure(vrfInstanceOps(original, form));
  }

  async deleteVrf(name: string): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_vrf", value: name }]);
  }

  // ==========================================================================
  // Bind to All
  // ==========================================================================

  async setBindToAll(enabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure([
      { op: enabled ? "set_bind_to_all" : "delete_bind_to_all" },
    ]);
  }

  // ==========================================================================
  // IP Protocol Route Maps
  // ==========================================================================

  async setIpProtocolRouteMap(
    vrfName: string,
    family: "ip" | "ipv6",
    protocol: string,
    routeMap: string
  ): Promise<VyOSResponse> {
    const op = family === "ip" ? "set_vrf_ip_protocol_route_map" : "set_vrf_ipv6_protocol_route_map";
    return this.batchConfigure([
      { op, value: `${vrfName},${protocol},${routeMap}` },
    ]);
  }

  async deleteIpProtocolRouteMap(
    vrfName: string,
    family: "ip" | "ipv6",
    protocol: string
  ): Promise<VyOSResponse> {
    const op = family === "ip" ? "delete_vrf_ip_protocol_route_map" : "delete_vrf_ipv6_protocol_route_map";
    return this.batchConfigure([
      { op, value: `${vrfName},${protocol}` },
    ]);
  }

  // ==========================================================================
  // Static Route Operations
  // ==========================================================================

  /** Create (original null) or diff-save a route below the VRF. */
  async saveStaticRoute(
    vrfName: string,
    family: RouteFamily,
    original: StaticRouteFields | null,
    updated: StaticRouteFields,
    features: StaticRouteFeatures,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(staticRouteSaveOps({ kind: "vrf", vrf: vrfName }, family, original, updated, features));
  }

  async deleteStaticRoute(vrfName: string, family: RouteFamily, destination: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteStaticRouteOps({ kind: "vrf", vrf: vrfName }, family, destination));
  }

  /** Removes `vrf name <vrf> protocols static`, routes included. */
  async deleteStatic(vrfName: string): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_vrf_static", value: vrfName }]);
  }

  /** Removes `vrf name <vrf> service dhcp-server` or `dhcpv6-server`, shared networks included. */
  async deleteDhcpService(vrfName: string, service: VrfDhcpService): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: `delete_vrf_${service}`, value: vrfName }]);
  }

  /**
   * The dynamic DNS save of one VRF. `vrf name <vrf> service dhcp-server dynamic-dns-update`
   * is the global tree, so the global save ops are sent through the VRF batch route.
   */
  dhcpDdns(vrfName: string, run: CommitRunner = runNow): DdnsWriteService {
    return {
      saveDdns: async (original, updated, hasUpdateLeaf, kea, ranges, problemText) => {
        const operations = ddnsSaveOps(original, updated, hasUpdateLeaf, kea, ranges, problemText, ",");
        return run(() => this.batchConfigure(operations.map((operation) => operationBelowVrf("dhcp", "", [vrfName], operation))));
      },
    };
  }

  // ==========================================================================
  // RPKI
  // ==========================================================================

  /**
   * The RPKI service of one VRF. `vrf name <vrf> protocols rpki` is the
   * global tree, so the global save ops are sent through the VRF batch route.
   * The config and capabilities come with the VRF's own (getConfig, getCapabilities).
   */
  rpki(vrfName: string, run: CommitRunner = runNow): RpkiWriteService {
    return new RpkiService((operations) =>
      run(() => this.batchConfigure(operations.map((operation) => vrfRpkiOperation(vrfName, operation)))),
    );
  }

  // ==========================================================================
  // Failover
  // ==========================================================================

  /**
   * The failover service of one VRF. `vrf name <vrf> protocols failover` is the
   * global tree, so the global save ops are sent through the VRF batch route.
   * The config and capabilities come with the VRF's own (getConfig, getCapabilities).
   */
  failover(vrfName: string, run: CommitRunner = runNow): FailoverWriteService {
    return new FailoverService((destination, operations) =>
      run(() => this.batchConfigure(operations.map((operation) => vrfFailoverOperation(vrfName, destination, operation)))),
    );
  }

  // ==========================================================================
  // OSPF
  // ==========================================================================

  /**
   * The OSPF service of one VRF. `vrf name <vrf> protocols ospf` is the
   * global tree, so the global save ops are sent through the VRF batch route.
   * The config and capabilities come with the VRF's own (getConfig, getCapabilities).
   */
  ospf(vrfName: string, run: CommitRunner = runNow): OspfWriteService {
    return new OspfService((operations) =>
      run(() => this.batchConfigure(operations.map((operation) => vrfOspfOperation(vrfName, operation)))),
    );
  }

  // ==========================================================================
  // OSPFv3
  // ==========================================================================

  /**
   * The OSPFv3 service of one VRF. `vrf name <vrf> protocols ospfv3` is the
   * global tree, so the global save ops are sent through the VRF batch route.
   * The config and capabilities come with the VRF's own (getConfig, getCapabilities).
   */
  ospfv3(vrfName: string, run: CommitRunner = runNow): Ospfv3WriteService {
    return new Ospfv3Service((operations) =>
      run(() => this.batchConfigure(operations.map((operation) => vrfOspfv3Operation(vrfName, operation)))),
    );
  }

  // ==========================================================================
  // IS-IS
  // ==========================================================================

  /**
   * The IS-IS service of one VRF. `vrf name <vrf> protocols isis` is the
   * global tree, so the global save ops are sent through the VRF batch route.
   * The config and capabilities come with the VRF's own (getConfig, getCapabilities).
   */
  isis(vrfName: string, run: CommitRunner = runNow): IsisWriteService {
    return new IsisService((operations) =>
      run(() => this.batchConfigure(operations.map((operation) => vrfIsisOperation(vrfName, operation)))),
    );
  }

  // ==========================================================================
  // BGP
  // ==========================================================================

  /**
   * The BGP service of one VRF. `vrf name <vrf> protocols bgp` is the global
   * tree, so the global save ops are sent through the VRF batch route.
   * The config and capabilities come with the VRF's own (getConfig, getCapabilities).
   */
  bgp(vrfName: string, run: CommitRunner = runNow): BgpWriteService {
    return new BgpService((operations) =>
      run(() => this.batchConfigure(operations.map((operation) => vrfBgpOperation(vrfName, operation)))),
    );
  }
}

export const vrfService = new VrfService();
