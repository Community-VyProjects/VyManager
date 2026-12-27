/**
 * VRF API Service
 * Handles all VRF (Virtual Routing and Forwarding) related API operations for VyOS.
 * Supports full protocol subtree management: static routes, RPKI, failover,
 * OSPF, OSPFv3, IS-IS, BGP, DHCP server, DHCPv6 server.
 */

import { apiClient } from "./client";
import { BgpService, type BgpCapabilities, type BgpConfig, type BgpWriteService } from "./bgp";
import type { FailoverConfig } from "./failover";
import { IsisService, type IsisCapabilities, type IsisConfig, type IsisWriteService } from "./isis";
import { OspfService, type OspfCapabilities, type OspfConfig, type OspfWriteService } from "./ospf";
import {
  Ospfv3Service,
  type Ospfv3Capabilities,
  type Ospfv3Config,
  type Ospfv3WriteService,
} from "./ospfv3";
import type { RpkiConfig } from "./rpki";
import type { StaticRoute } from "./static-routes";
import {
  deleteStaticRouteOps,
  staticRouteSaveOps,
  type RouteFamily,
  type StaticRouteFeatures,
  type StaticRouteFields,
} from "./static-routes-save-ops";
import {
  buildVrfRpkiSaveOps,
  deleteVrfRpkiOps,
  enableVrfRpkiOps,
  type VrfRpkiFields,
} from "./vrf-rpki-save-ops";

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
// RPKI Types
// ============================================================================

/** `vrf name <vrf> protocols rpki` is the global RPKI tree. */
export interface VrfRpkiConfig extends RpkiConfig {
  raw_config?: Record<string, unknown> | null;
}

// ============================================================================
// Failover Types
// ============================================================================

/** `vrf name <vrf> protocols failover` is the global failover tree. */
export interface VrfFailoverConfig extends FailoverConfig {
  raw_config?: Record<string, unknown> | null;
}

// ============================================================================
// Protocol Summary Types: the OSPF, OSPFv3, IS-IS and BGP read models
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
  rpki: VrfRpkiConfig | null;
  failover: VrfFailoverConfig | null;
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
  /** VRF OSPF runs the global OSPF builder: its capabilities as they hold below a VRF. */
  ospf: OspfCapabilities;
  /** VRF OSPFv3 runs the global OSPFv3 builder: these are its capabilities. */
  ospfv3: Ospfv3Capabilities;
  /** VRF IS-IS runs the global IS-IS builder: these are its capabilities. */
  isis: IsisCapabilities;
  /** VRF BGP runs the global BGP builder: its capabilities as they hold below a VRF. */
  bgp: BgpCapabilities;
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
 * A global protocol op as the VRF batch op: `set_net` of IS-IS is
 * `set_vrf_isis_net` with the VRF in front of the value, and the protocol
 * node delete (`delete_isis`) is `delete_vrf_isis`.
 */
function vrfProtocolOperation(
  protocol: "ospf" | "ospfv3" | "isis" | "bgp",
  vrfName: string,
  operation: ProtocolOperation,
): VrfBatchOperation {
  const verb = ["set", "delete"].find((v) => operation.op.startsWith(`${v}_`));
  if (!verb) throw new Error(`Not a set or delete op: ${operation.op}`);
  const suffix = operation.op.slice(verb.length + 1);
  return {
    op: suffix === protocol ? `${verb}_vrf_${protocol}` : `${verb}_vrf_${protocol}_${suffix}`,
    value: operation.value == null ? vrfName : `${vrfName},${operation.value}`,
  };
}

export const vrfOspfOperation = (vrfName: string, operation: ProtocolOperation): VrfBatchOperation =>
  vrfProtocolOperation("ospf", vrfName, operation);

export const vrfOspfv3Operation = (vrfName: string, operation: ProtocolOperation): VrfBatchOperation =>
  vrfProtocolOperation("ospfv3", vrfName, operation);

export const vrfIsisOperation = (vrfName: string, operation: ProtocolOperation): VrfBatchOperation =>
  vrfProtocolOperation("isis", vrfName, operation);

export const vrfBgpOperation = (vrfName: string, operation: ProtocolOperation): VrfBatchOperation =>
  vrfProtocolOperation("bgp", vrfName, operation);

// ============================================================================
// API Service
// ============================================================================

class VrfService {
  async getCapabilities(): Promise<VrfCapabilities> {
    return apiClient.get<VrfCapabilities>("/vyos/vrf/capabilities");
  }

  async getConfig(refresh = false): Promise<VrfConfig> {
    return apiClient.get<VrfConfig>("/vyos/vrf/config", {
      refresh: refresh.toString(),
    });
  }

  async refreshConfig(): Promise<VyOSResponse> {
    return apiClient.post<VyOSResponse>("/vyos/config/refresh");
  }

  async batchConfigure(operations: VrfBatchOperation[]): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/vrf/batch", {
      operations,
    });
    // The commit result stands when the cache refresh fails: the page
    // re-reads the device after every save.
    await this.refreshConfig().catch(() => undefined);
    return result;
  }

  // ==========================================================================
  // VRF Instance CRUD
  // ==========================================================================

  async createVrf(
    name: string,
    config: { table: string; description?: string; vni?: string; disabled?: boolean }
  ): Promise<VyOSResponse> {
    const ops: VrfBatchOperation[] = [
      { op: "set_vrf", value: name },
      { op: "set_vrf_table", value: `${name},${config.table}` },
    ];
    if (config.description) {
      ops.push({ op: "set_vrf_description", value: `${name},${config.description}` });
    }
    if (config.vni) {
      ops.push({ op: "set_vrf_vni", value: `${name},${config.vni}` });
    }
    if (config.disabled) {
      ops.push({ op: "set_vrf_disable", value: name });
    }
    return this.batchConfigure(ops);
  }

  async deleteVrf(name: string): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_vrf", value: name }]);
  }

  async updateVrfSettings(
    name: string,
    current: VrfInstance,
    updates: {
      description?: string | null;
      table?: string;
      vni?: string | null;
      disabled?: boolean;
      ip_disable_forwarding?: boolean;
      ip_nht_no_resolve?: boolean;
      ipv6_disable_forwarding?: boolean;
      ipv6_nht_no_resolve?: boolean;
    }
  ): Promise<VyOSResponse> {
    const ops: VrfBatchOperation[] = [];

    // Description
    if (updates.description !== undefined) {
      if (updates.description) {
        ops.push({ op: "set_vrf_description", value: `${name},${updates.description}` });
      } else if (current.description) {
        ops.push({ op: "delete_vrf_description", value: name });
      }
    }

    // Table
    if (updates.table !== undefined && updates.table !== current.table?.toString()) {
      ops.push({ op: "set_vrf_table", value: `${name},${updates.table}` });
    }

    // VNI
    if (updates.vni !== undefined) {
      if (updates.vni) {
        ops.push({ op: "set_vrf_vni", value: `${name},${updates.vni}` });
      } else if (current.vni) {
        ops.push({ op: "delete_vrf_vni", value: name });
      }
    }

    // Disable
    if (updates.disabled !== undefined && updates.disabled !== current.disabled) {
      ops.push({
        op: updates.disabled ? "set_vrf_disable" : "delete_vrf_disable",
        value: name,
      });
    }

    // IP settings
    if (updates.ip_disable_forwarding !== undefined && updates.ip_disable_forwarding !== current.ip.disable_forwarding) {
      ops.push({
        op: updates.ip_disable_forwarding ? "set_vrf_ip_disable_forwarding" : "delete_vrf_ip_disable_forwarding",
        value: name,
      });
    }
    if (updates.ip_nht_no_resolve !== undefined && updates.ip_nht_no_resolve !== current.ip.nht_no_resolve_via_default) {
      ops.push({
        op: updates.ip_nht_no_resolve ? "set_vrf_ip_nht_no_resolve_via_default" : "delete_vrf_ip_nht_no_resolve_via_default",
        value: name,
      });
    }

    // IPv6 settings
    if (updates.ipv6_disable_forwarding !== undefined && updates.ipv6_disable_forwarding !== current.ipv6.disable_forwarding) {
      ops.push({
        op: updates.ipv6_disable_forwarding ? "set_vrf_ipv6_disable_forwarding" : "delete_vrf_ipv6_disable_forwarding",
        value: name,
      });
    }
    if (updates.ipv6_nht_no_resolve !== undefined && updates.ipv6_nht_no_resolve !== current.ipv6.nht_no_resolve_via_default) {
      ops.push({
        op: updates.ipv6_nht_no_resolve ? "set_vrf_ipv6_nht_no_resolve_via_default" : "delete_vrf_ipv6_nht_no_resolve_via_default",
        value: name,
      });
    }

    if (ops.length === 0) return { success: true };
    return this.batchConfigure(ops);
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
  ): Promise<VyOSResponse | null> {
    const ops = staticRouteSaveOps({ kind: "vrf", vrf: vrfName }, family, original, updated, features);
    if (ops.length === 0) return null;
    return this.batchConfigure(ops);
  }

  async deleteStaticRoute(vrfName: string, family: RouteFamily, destination: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteStaticRouteOps({ kind: "vrf", vrf: vrfName }, family, destination));
  }

  /** Removes `vrf name <vrf> protocols static`, routes included. */
  async deleteStatic(vrfName: string): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_vrf_static", value: vrfName }]);
  }

  // ==========================================================================
  // RPKI
  // ==========================================================================

  /** Diff save of the RPKI tree; null when nothing changed (no request sent). */
  async saveRpki(
    vrfName: string,
    original: VrfRpkiFields,
    updated: VrfRpkiFields
  ): Promise<VyOSResponse | null> {
    const ops = buildVrfRpkiSaveOps(vrfName, original, updated);
    if (ops.length === 0) return null;
    return this.batchConfigure(ops);
  }

  async enableRpki(vrfName: string): Promise<VyOSResponse> {
    return this.batchConfigure(enableVrfRpkiOps(vrfName));
  }

  async deleteRpki(vrfName: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteVrfRpkiOps(vrfName));
  }

  // ==========================================================================
  // OSPF
  // ==========================================================================

  /**
   * The OSPF service of one VRF. `vrf name <vrf> protocols ospf` is the
   * global tree, so the global save ops are sent through the VRF batch route.
   * The config and capabilities come with the VRF's own (getConfig, getCapabilities).
   */
  ospf(vrfName: string): OspfWriteService {
    return new OspfService((operations) =>
      this.batchConfigure(operations.map((operation) => vrfOspfOperation(vrfName, operation))),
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
  ospfv3(vrfName: string): Ospfv3WriteService {
    return new Ospfv3Service((operations) =>
      this.batchConfigure(operations.map((operation) => vrfOspfv3Operation(vrfName, operation))),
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
  isis(vrfName: string): IsisWriteService {
    return new IsisService((operations) =>
      this.batchConfigure(operations.map((operation) => vrfIsisOperation(vrfName, operation))),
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
  bgp(vrfName: string): BgpWriteService {
    return new BgpService((operations) =>
      this.batchConfigure(operations.map((operation) => vrfBgpOperation(vrfName, operation))),
    );
  }
}

export const vrfService = new VrfService();
