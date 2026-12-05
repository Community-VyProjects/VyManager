import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import {
  mplsDeleteInterfaceOps,
  mplsDeleteLdpInterfaceOps,
  mplsDeleteLdpNeighborOps,
  mplsDeleteLdpOps,
  mplsDeleteOps,
  mplsInterfaceAddOps,
  mplsLdpFiltersSaveOps,
  mplsLdpGeneralSaveOps,
  mplsLdpInterfaceSaveOps,
  mplsLdpNeighborSaveOps,
  mplsLdpSetupOps,
  mplsLdpTargetedSaveOps,
  mplsParametersSaveOps,
  type MplsLdpFiltersSettings,
  type MplsLdpGeneralSettings,
  type MplsLdpNeighborSettings,
  type MplsLdpSetupSettings,
  type MplsLdpTargetedSettings,
  type MplsParametersSettings,
} from "./mpls-save-ops";

// ============================================================================
// Config types (mirror backend Pydantic models)
// ============================================================================

export interface MplsParameters {
  maximum_ttl: number | null;
  no_propagate_ttl: boolean;
}

export interface MplsLdpDiscovery {
  hello_ipv4_holdtime: number | null;
  hello_ipv4_interval: number | null;
  hello_ipv6_holdtime: number | null;
  hello_ipv6_interval: number | null;
  session_ipv4_holdtime: number | null;
  session_ipv6_holdtime: number | null;
  transport_ipv4_address: string | null;
  transport_ipv6_address: string | null;
}

export interface MplsLdpAllocation {
  ipv4_access_list: string | null;
  ipv6_access_list: string | null;
}

/** An export-filter or import-filter block: the FEC list and the neighbor list. */
export interface MplsLdpFilter {
  filter_access_list: string | null;
  neighbor_access_list: string | null;
}

export interface MplsLdpExport {
  ipv4_explicit_null: boolean;
  ipv4_export_filter: MplsLdpFilter;
  ipv6_explicit_null: boolean;
  ipv6_export_filter: MplsLdpFilter;
}

export interface MplsLdpImportConfig {
  ipv4_import_filter: MplsLdpFilter;
  ipv6_import_filter: MplsLdpFilter;
}

export interface MplsLdpNeighbor {
  address: string;
  /** `"***"` when a password is stored; the secret itself is never returned. */
  password: string | null;
  session_holdtime: number | null;
  ttl_security: string | null;
}

export interface MplsLdpInterface {
  name: string;
  disable_establish_hello: boolean;
}

/** `targeted-neighbor ipv4` or `ipv6`. */
export interface MplsLdpTargetedNeighbor {
  enable: boolean;
  addresses: string[];
  hello_holdtime: number | null;
  hello_interval: number | null;
}

export interface MplsLdpParameters {
  cisco_interop_tlv: boolean;
  ordered_control: boolean;
  transport_prefer_ipv4: boolean;
}

export interface MplsLdpConfig {
  router_id: string | null;
  interfaces: MplsLdpInterface[];
  neighbors: MplsLdpNeighbor[];
  discovery: MplsLdpDiscovery;
  allocation: MplsLdpAllocation;
  export: MplsLdpExport;
  ldp_import: MplsLdpImportConfig;
  targeted_neighbor_ipv4: MplsLdpTargetedNeighbor;
  targeted_neighbor_ipv6: MplsLdpTargetedNeighbor;
  parameters: MplsLdpParameters;
}

export interface MplsConfig {
  /** `protocols mpls` exists (a bare node counts). */
  enabled: boolean;
  interfaces: string[];
  parameters: MplsParameters;
  /** null when `protocols mpls ldp` is absent. */
  ldp: MplsLdpConfig | null;
}

/** A type alias (not an interface) so it passes as ICU message values. */
export type NumericRange = {
  min: number;
  max: number;
};

interface Feature {
  supported: boolean;
  description: string;
}

export interface MplsRanges {
  maximum_ttl: NumericRange;
  /** Discovery hello holdtime/interval (both families) and targeted hello holdtime/interval. */
  hello_timer: NumericRange;
  /** Discovery session-ipv4/ipv6-holdtime and neighbor session-holdtime. */
  session_holdtime: NumericRange;
  ttl_security_hops: NumericRange;
  access_list: NumericRange;
}

export interface MplsCapabilities {
  version: string;
  features: {
    mpls: Feature;
    ldp: Feature;
    ldp_discovery: Feature;
    ldp_allocation: Feature;
    ldp_export: Feature;
    ldp_import: Feature;
    ldp_targeted_neighbor: Feature;
    ldp_neighbors: Feature;
    parameters: Feature;
  };
  ranges: MplsRanges;
  instance_name?: string;
  instance_id?: string;
}

/** A zero-argument op carries no value (the router rejects one). */
export interface BatchOperation {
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
// Service
// ============================================================================

class MplsService {
  async getCapabilities(): Promise<MplsCapabilities> {
    return apiClient.get<MplsCapabilities>("/vyos/mpls/capabilities");
  }

  async getConfig(refresh = false): Promise<MplsConfig> {
    return apiClient.get<MplsConfig>("/vyos/mpls/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/mpls/batch", { operations });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async addInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(mplsInterfaceAddOps(name));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(mplsDeleteInterfaceOps(name));
  }

  async saveParameters(original: MplsParameters, updated: MplsParametersSettings): Promise<VyOSResponse> {
    return this.batchConfigure(mplsParametersSaveOps(original, updated));
  }

  /** Router id, interfaces and transport addresses in one batch (LDP verify needs all three). */
  async setupLdp(settings: MplsLdpSetupSettings): Promise<VyOSResponse> {
    return this.batchConfigure(mplsLdpSetupOps(settings));
  }

  async saveLdpGeneral(original: MplsLdpConfig, updated: MplsLdpGeneralSettings): Promise<VyOSResponse> {
    return this.batchConfigure(mplsLdpGeneralSaveOps(original, updated));
  }

  /** `original` is null for a new LDP interface. */
  async saveLdpInterface(original: MplsLdpInterface | null, updated: MplsLdpInterface): Promise<VyOSResponse> {
    return this.batchConfigure(mplsLdpInterfaceSaveOps(original, updated));
  }

  async deleteLdpInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(mplsDeleteLdpInterfaceOps(name));
  }

  /** `original` is null for a new neighbor. */
  async saveLdpNeighbor(original: MplsLdpNeighbor | null, updated: MplsLdpNeighborSettings): Promise<VyOSResponse> {
    return this.batchConfigure(mplsLdpNeighborSaveOps(original, updated));
  }

  async deleteLdpNeighbor(address: string): Promise<VyOSResponse> {
    return this.batchConfigure(mplsDeleteLdpNeighborOps(address));
  }

  async saveLdpFilters(original: MplsLdpConfig, updated: MplsLdpFiltersSettings): Promise<VyOSResponse> {
    return this.batchConfigure(mplsLdpFiltersSaveOps(original, updated));
  }

  async saveLdpTargeted(original: MplsLdpConfig, updated: MplsLdpTargetedSettings): Promise<VyOSResponse> {
    return this.batchConfigure(mplsLdpTargetedSaveOps(original, updated));
  }

  /** `delete protocols mpls ldp`. */
  async deleteLdp(): Promise<VyOSResponse> {
    return this.batchConfigure(mplsDeleteLdpOps());
  }

  /** `delete protocols mpls`, bare node included. */
  async deleteMpls(): Promise<VyOSResponse> {
    return this.batchConfigure(mplsDeleteOps());
  }
}

export const mplsService = new MplsService();
