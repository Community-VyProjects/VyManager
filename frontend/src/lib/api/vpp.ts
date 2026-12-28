import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { vppDeleteOps, vppOps, type VppForm } from "./vpp-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface VppVif {
  vlan_id: string;
  description: string | null;
  disabled: boolean;
  addresses: string[];
  mtu: string | null;
}

export interface VppBridgeMember {
  interface: string;
  bvi: boolean;
}

export interface VppBondingConfig {
  name: string;
  description: string | null;
  disabled: boolean;
  mode: string | null;
  hash_policy: string | null;
  mac: string | null;
  mtu: string | null;
  addresses: string[];
  members: string[];
  vif: VppVif[];
}

export interface VppBridgeConfig {
  name: string;
  description: string | null;
  members: VppBridgeMember[];
}

export interface VppGreConfig {
  name: string;
  description: string | null;
  disabled: boolean;
  addresses: string[];
  mtu: string | null;
  remote: string | null;
  source_address: string | null;
  tunnel_type: string | null;
  key: string | null;
}

export interface VppIpipConfig {
  name: string;
  description: string | null;
  disabled: boolean;
  addresses: string[];
  mtu: string | null;
  remote: string | null;
  source_address: string | null;
}

export interface VppLoopbackConfig {
  name: string;
  description: string | null;
  disabled: boolean;
  addresses: string[];
  mac: string | null;
  mtu: string | null;
  vif: VppVif[];
}

export interface VppVxlanConfig {
  name: string;
  description: string | null;
  disabled: boolean;
  addresses: string[];
  mtu: string | null;
  remote: string | null;
  source_address: string | null;
  vni: string | null;
}

export interface VppXconnectConfig {
  name: string;
  description: string | null;
  disabled: boolean;
  members: string[];
}

export type VppSubType = "bonding" | "bridge" | "gre" | "ipip" | "loopback" | "vxlan" | "xconnect";

export type VppAnyConfig =
  | VppBondingConfig
  | VppBridgeConfig
  | VppGreConfig
  | VppIpipConfig
  | VppLoopbackConfig
  | VppVxlanConfig
  | VppXconnectConfig;

export interface VppFeatureCapability {
  supported: boolean;
}

/** Numeric leaves whose bounds the backend serves. */
export type VppRangeKey =
  /** Loopback and vif MTU. */
  | "mtu"
  /** Bond, GRE, IPIP and VXLAN MTU. */
  | "ipv6_mtu"
  | "vlan_id"
  | "gre_key"
  | "vni";

export type VppRanges = Record<VppRangeKey, NumberRange>;

interface VppCapabilitiesBase {
  version: string;
  features: Record<VppSubType, VppFeatureCapability>;
  /** Lab `allowed:` values; every list is empty where the device has no VPP. */
  values: {
    bonding_modes: string[];
    bonding_hash_policies: string[];
    gre_tunnel_types: string[];
    vif_address_keywords: string[];
  };
}

/** A device without VPP serves no bounds: read them through `vppRanges`. */
export type VppCapabilities = VppCapabilitiesBase &
  ({ supported: true; ranges: VppRanges } | { supported: false; ranges: Partial<VppRanges> });

export interface VppConfigResponse {
  bonding: VppBondingConfig[];
  bridge: VppBridgeConfig[];
  gre: VppGreConfig[];
  ipip: VppIpipConfig[];
  loopback: VppLoopbackConfig[];
  vxlan: VppVxlanConfig[];
  xconnect: VppXconnectConfig[];
  total: number;
  /** Names under `vpp settings interface`, the interfaces VPP drives. */
  settings_interfaces: string[];
  /** Interfaces a VPP feature (NAT, ACL, IPFIX, sFlow) already holds; none may be a member. */
  feature_interfaces: string[];
  /** Names under `service pppoe-server interface` (e.g. `vppbond0.10`). */
  pppoe_server_interfaces: string[];
  /** Static addresses on the VPP ethernets and their vif/vif-s: tunnel source suggestions. */
  tunnel_source_addresses: string[];
}

export interface VppBatchOperation {
  op: string;
  value?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

export class VppService {
  async getCapabilities(): Promise<VppCapabilities> {
    return apiClient.get<VppCapabilities>("/vyos/vpp/capabilities");
  }

  async getConfig(refresh = false): Promise<VppConfigResponse> {
    return apiClient.get<VppConfigResponse>("/vyos/vpp/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a rejected commit throws its error as an ApiError. An
   * empty op list has nothing to send, so no POST is made.
   */
  async batchConfigure(interfaceName: string, operations: VppBatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/vpp/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  /** Create an interface from the form in one batch. */
  async createInterface(subType: VppSubType, form: VppForm): Promise<VyOSResponse> {
    return this.batchConfigure(form.name.trim(), vppOps(subType, null, form));
  }

  /** Edit an interface: only what the form changed is sent, to the stored name. */
  async updateInterface(subType: VppSubType, original: VppAnyConfig, form: VppForm): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, vppOps(subType, original, form));
  }

  async deleteInterface(subType: VppSubType, name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, vppDeleteOps(subType));
  }
}

export const vppService = new VppService();
