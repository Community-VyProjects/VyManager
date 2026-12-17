/**
 * Bridge interface API service: capabilities, config and the batch write. The
 * interface level has ethernet's shared leaves plus the bridge's own (STP
 * timers, VLAN awareness, IGMP, member ports), and each vif has the ethernet
 * vif shape; the builder takes the ethernet op names for every shared leaf, so
 * the shared VLAN dialogs drive this service directly. Every save goes through
 * `batchConfigure`, which posts nothing for an empty diff and throws a
 * rejected commit's error.
 */

import { apiClient } from "./client";
import { rejectedCommit } from "./ethernet";
import { wireOperations } from "./ethernet-save-ops";
import { bridgeDeleteOps, bridgeSaveOps, type BridgeForm } from "./bridge-save-ops";
import type {
  EthernetOp,
  SubInterfaceConfig,
  SubInterfaceRangeKey,
  SubLeafValueLists,
  VIFConfig,
  VlanBatchService,
  VlanParent,
  VyOSResponse,
} from "./types/ethernet";
import type { NumberRange } from "../validators/number-range";

// ============================================================================
// Config (GET /vyos/bridge/config)
// ============================================================================

export interface BridgeIgmp {
  snooping: boolean;
  querier: boolean;
}

/** One `member interface <name>` port with its own leaves. */
export interface BridgeMember {
  name: string;
  cost: string | null;
  priority: string | null;
  native_vlan: string | null;
  allowed_vlan: string[];
  isolated: boolean;
  bpdu_guard: boolean;
  root_guard: boolean;
  disable_learning: boolean;
}

export interface BridgeInterface extends SubInterfaceConfig {
  name: string;
  type: string;
  aging: string | null;
  forwarding_delay: string | null;
  hello_time: string | null;
  max_age: string | null;
  priority: string | null;
  protocol: string | null;
  stp: boolean;
  enable_vlan: boolean;
  igmp: BridgeIgmp;
  members: BridgeMember[];
  vif: VIFConfig[];
}

export interface BridgeConfigResponse {
  interfaces: BridgeInterface[];
  total: number;
}

// ============================================================================
// Capabilities (GET /vyos/bridge/capabilities)
// ============================================================================

/** Leaves only some VyOS versions have; every other leaf exists on both. */
export type BridgeFeature =
  | "address_ipv6_network"
  | "dhcpv6_no_request_dns"
  | "dhcpv6_no_request_domain_name"
  | "ipv6_interface_identifier"
  | "member_bpdu_guard"
  | "member_root_guard"
  | "member_disable_learning";

/** Bounds of the bridge's own leaves. */
export type BridgeRangeKey =
  | "aging"
  | "aging_disabled"
  | "forwarding_delay"
  | "hello_time"
  | "max_age"
  | "priority"
  | "member_cost"
  | "member_priority"
  | "member_vlan";

export interface BridgeCapabilities {
  version: string;
  features: Record<BridgeFeature, { supported: boolean; description: string }>;
  values: SubLeafValueLists & { protocol: string[] };
  ranges: Record<SubInterfaceRangeKey | BridgeRangeKey, NumberRange>;
  /** The value the device uses while the leaf is unset. */
  defaults: {
    mtu: string;
    aging: string;
    forwarding_delay: string;
    hello_time: string;
    max_age: string;
    priority: string;
    protocol: string;
    member_cost: string;
    member_priority: string;
  };
}

// ============================================================================
// API Service
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true };

class BridgeService implements VlanBatchService {
  async getCapabilities(): Promise<BridgeCapabilities> {
    return apiClient.get<BridgeCapabilities>("/vyos/bridge/capabilities");
  }

  /** Every bridge interface; `refresh` re-reads the device instead of the cached config. */
  async getConfig(refresh = false): Promise<BridgeConfigResponse> {
    return apiClient.get<BridgeConfigResponse>("/vyos/bridge/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch on `interfaceName` (the bridge itself or the parent of a
   * vif); each op's arguments are joined with `:` as the router splits them.
   * An empty list posts nothing. A rejected commit (HTTP 200 with
   * `success: false`) throws its error as an ApiError.
   */
  async batchConfigure(interfaceName: string, operations: EthernetOp[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/bridge/batch", {
      interface: interfaceName,
      operations: wireOperations(operations, ":"),
    });
    if (!result.success) throw rejectedCommit(result);
    return result;
  }

  /** Create (`original` null) or edit an interface: only the changed leaves are sent. */
  async saveInterface(
    original: BridgeInterface | null,
    form: BridgeForm,
    caps: BridgeCapabilities | null,
  ): Promise<VyOSResponse> {
    const name = original ? original.name : form.name.trim();
    return this.batchConfigure(name, bridgeSaveOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, bridgeDeleteOps());
  }
}

export const bridgeService = new BridgeService();

/** A bridge as the parent of its vifs in the shared VLAN dialogs (a bridge has no vif-s). */
export function bridgeAsVlanParent(bridge: BridgeInterface): VlanParent {
  return {
    name: bridge.name,
    description: bridge.description,
    mtu: bridge.mtu,
    vif: bridge.vif,
    vif_s: [],
  };
}
