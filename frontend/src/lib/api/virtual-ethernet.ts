/**
 * Virtual-ethernet (veth pair) interface API service: capabilities, config and
 * the batch write. The vif, vif-s and vif-c levels have the ethernet
 * sub-interface shape and the builder takes the ethernet op names for every
 * shared leaf, so the shared VLAN dialogs drive this service directly. The
 * interface itself has a smaller set of leaves (no mac, mirror, redirect, ip
 * or ipv6). Every save goes through `batchConfigure`, which posts nothing for
 * an empty diff and throws a rejected commit's error.
 */

import { apiClient } from "./client";
import { rejectedCommit } from "./ethernet";
import { wireOperations } from "./ethernet-save-ops";
import {
  virtualEthernetDeleteOps,
  virtualEthernetSaveOps,
  type VirtualEthernetForm,
  type VirtualEthernetOther,
} from "./virtual-ethernet-save-ops";
import type {
  DHCPOptionsConfig,
  DHCPv6OptionsConfig,
  EthernetOp,
  SubInterfaceRangeKey,
  SubInterfaceValueLists,
  VIFConfig,
  VIFSConfig,
  VlanBatchService,
  VlanParent,
  VyOSResponse,
} from "./types/ethernet";
import type { NumberRange } from "../validators/number-range";

// ============================================================================
// Config (GET /vyos/virtual-ethernet/config)
// ============================================================================

/** One end of a veth pair. Its VLAN levels are the ethernet ones. */
export interface VirtualEthernetInterface {
  name: string;
  type: string;
  addresses: string[];
  description: string | null;
  mtu: string | null;
  vrf: string | null;
  disable: boolean;
  dhcp_options: DHCPOptionsConfig;
  dhcpv6_options: DHCPv6OptionsConfig;
  /** The other end of the pair. */
  peer_name: string | null;
  netns: string | null;
  vif: VIFConfig[];
  vif_s: VIFSConfig[];
}

export interface VirtualEthernetConfigResponse {
  interfaces: VirtualEthernetInterface[];
  total: number;
  /** The configured network namespaces, the values `netns` may take. */
  netns_names: string[];
}

// ============================================================================
// Capabilities (GET /vyos/virtual-ethernet/capabilities)
// ============================================================================

/** Leaves and values only some VyOS versions have; every other leaf exists on both. */
export type VirtualEthernetFeature =
  | "netns"
  | "address_ipv6_network"
  | "dhcpv6_no_request_dns"
  | "dhcpv6_no_request_domain_name"
  | "ipv6_interface_identifier";

export interface VirtualEthernetCapabilities {
  version: string;
  features: Record<VirtualEthernetFeature, { supported: boolean; description: string }>;
  values: SubInterfaceValueLists;
  ranges: Record<SubInterfaceRangeKey, NumberRange>;
}

// ============================================================================
// API Service
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true };

class VirtualEthernetService implements VlanBatchService {
  async getCapabilities(): Promise<VirtualEthernetCapabilities> {
    return apiClient.get<VirtualEthernetCapabilities>("/vyos/virtual-ethernet/capabilities");
  }

  /** Every virtual-ethernet interface; `refresh` re-reads the device instead of the cached config. */
  async getConfig(refresh = false): Promise<VirtualEthernetConfigResponse> {
    return apiClient.get<VirtualEthernetConfigResponse>("/vyos/virtual-ethernet/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch on `interfaceName`; each op's arguments are joined with
   * `:` as the router splits them. An empty list posts nothing. A rejected
   * commit (HTTP 200 with `success: false`) throws its error as an ApiError.
   */
  async batchConfigure(interfaceName: string, operations: EthernetOp[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/virtual-ethernet/batch", {
      interface: interfaceName,
      operations: wireOperations(operations, ":"),
    });
    if (!result.success) throw rejectedCommit(result);
    return result;
  }

  /**
   * Create (`original` null) or edit an interface: only the changed leaves are
   * sent. A create, and an edit that changes the peer, write the other end of
   * the pair in the same commit.
   */
  async saveInterface(
    original: VirtualEthernetInterface | null,
    form: VirtualEthernetForm,
    caps: VirtualEthernetCapabilities | null,
    others: VirtualEthernetOther[],
  ): Promise<VyOSResponse> {
    const name = original ? original.name : form.name.trim();
    return this.batchConfigure(name, virtualEthernetSaveOps(original, form, caps, others));
  }

  /** Delete the interface, with its configured peer in the same commit. */
  async deleteInterface(iface: VirtualEthernetOther, others: VirtualEthernetOther[]): Promise<VyOSResponse> {
    return this.batchConfigure(iface.name, virtualEthernetDeleteOps(iface, others));
  }
}

export const virtualEthernetService = new VirtualEthernetService();

/** A virtual-ethernet interface as the parent of its VLANs in the shared VLAN dialogs. */
export function virtualEthernetAsVlanParent(iface: VirtualEthernetInterface): VlanParent {
  return {
    name: iface.name,
    description: iface.description,
    mtu: iface.mtu,
    vif: iface.vif,
    vif_s: iface.vif_s,
  };
}
