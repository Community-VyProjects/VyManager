import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import {
  lldpDeleteInterfaceOps,
  lldpInterfaceOps,
  lldpServiceOps,
  lldpSettingsOps,
  type LLDPInterfaceDraft,
  type LLDPSettingsDraft,
} from "./lldp-save-ops";

export interface LLDPLocationCoordinate {
  altitude: string | null;
  datum: string | null;
  latitude: string | null;
  longitude: string | null;
}

export interface LLDPLocation {
  coordinate_based: LLDPLocationCoordinate | null;
  elin: string | null;
}

export interface LLDPInterface {
  name: string;
  /** 1.5 `mode`; null when unset (lldpd uses rx-tx). */
  mode: string | null;
  /** 1.4 `disable` flag. */
  disable: boolean;
  /** null when the node is absent; a bare `location` gives empty fields. */
  location: LLDPLocation | null;
}

export interface LLDPLegacyProtocols {
  cdp: boolean;
  edp: boolean;
  fdp: boolean;
  sonmp: boolean;
}

export interface LLDPConfig {
  /** `service lldp` exists (a bare node runs lldpd with its defaults). */
  configured: boolean;
  management_addresses: string[];
  snmp_enabled: boolean;
  legacy_protocols: LLDPLegacyProtocols;
  interfaces: LLDPInterface[];
}

export interface LLDPCapabilities {
  version: string;
  features: {
    /** 1.5 interface `mode`. */
    interface_mode: boolean;
    /** 1.4 interface `disable`. */
    interface_disable: boolean;
  };
  values: {
    modes: string[];
    datums: string[];
    legacy_protocols: string[];
  };
  /** Values lldpd applies to an unset leaf. */
  defaults: Record<string, string>;
}

export interface BatchOperation {
  op: string;
  value?: string | null;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class LLDPService {
  async getCapabilities(): Promise<LLDPCapabilities> {
    return apiClient.get<LLDPCapabilities>("/vyos/lldp/capabilities");
  }

  async getConfig(refresh = false): Promise<LLDPConfig> {
    return apiClient.get<LLDPConfig>("/vyos/lldp/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/lldp/batch", {
      operations,
    });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async updateSettings(original: LLDPConfig, draft: LLDPSettingsDraft): Promise<VyOSResponse> {
    return this.batchConfigure(lldpSettingsOps(original, draft));
  }

  async saveInterface(
    original: LLDPInterface | null,
    draft: LLDPInterfaceDraft,
    capabilities: LLDPCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(lldpInterfaceOps(original, draft, capabilities.features));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(lldpDeleteInterfaceOps(name));
  }

  /** `set service lldp` (enable) or `delete service lldp` (every leaf and the node). */
  async setService(enable: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(lldpServiceOps(enable));
  }
}

export const lldpService = new LLDPService();
