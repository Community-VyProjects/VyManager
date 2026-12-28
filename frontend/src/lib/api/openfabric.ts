import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import {
  openfabricDeleteDomainOps,
  openfabricDeleteInterfaceOps,
  openfabricDomainOps,
  openfabricInterfaceOps,
  openfabricNetOps,
  openfabricRemoveOps,
  type OpenfabricDomainDraft,
  type OpenfabricInterfaceDraft,
} from "./openfabric-save-ops";
import type { NumberRange } from "../validators/number-range";

// ============================================================================
// Response / Config Types
// ============================================================================

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface BatchOperation {
  op: string;
  value?: string;
}

export type OpenfabricPasswordType = "md5" | "plaintext";

export interface OpenfabricInterfaceConfig {
  name: string;
  address_family_ipv4: boolean;
  address_family_ipv6: boolean;
  csnp_interval: number | null;
  hello_interval: number | null;
  hello_multiplier: number | null;
  psnp_interval: number | null;
  metric: number | null;
  passive: boolean;
  password_type: OpenfabricPasswordType | null;
  /** `***` when a password is stored, else null. */
  password_value: string | null;
}

export interface OpenfabricDomainConfig {
  name: string;
  fabric_tier: number | null;
  log_adjacency_changes: boolean;
  purge_originator: boolean;
  set_overload_bit: boolean;
  lsp_gen_interval: number | null;
  lsp_refresh_interval: number | null;
  max_lsp_lifetime: number | null;
  spf_interval: number | null;
  domain_password_type: OpenfabricPasswordType | null;
  /** `***` when a password is stored, else null. */
  domain_password_value: string | null;
  interfaces: OpenfabricInterfaceConfig[];
}

export interface OpenfabricConfig {
  /** `protocols openfabric` exists (key membership, a bare node counts). */
  enabled: boolean;
  net: string | null;
  domains: OpenfabricDomainConfig[];
}

export type OpenfabricRangeKey =
  | "fabric_tier"
  | "lsp_gen_interval"
  | "lsp_refresh_interval"
  | "max_lsp_lifetime"
  | "spf_interval"
  | "csnp_interval"
  | "hello_interval"
  | "hello_multiplier"
  | "psnp_interval"
  | "metric";

interface Feature {
  supported: boolean;
  description: string;
}

export interface OpenfabricCapabilities {
  version: string;
  features: {
    openfabric: Feature;
  };
  /** Lab `numeric --range` bounds. Empty where the device has no OpenFabric (`supported` false): no dialog renders there. */
  ranges: Record<OpenfabricRangeKey, NumberRange>;
  /** Lab `validate-value --regex` patterns (whole-value match). */
  patterns: { net: string };
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// Service
// ============================================================================

class OpenfabricService {
  async getCapabilities(): Promise<OpenfabricCapabilities> {
    return apiClient.get<OpenfabricCapabilities>("/vyos/openfabric/capabilities");
  }

  async getConfig(refresh = false): Promise<OpenfabricConfig> {
    return apiClient.get<OpenfabricConfig>("/vyos/openfabric/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/openfabric/batch", { operations });
    return throwIfFailed(result);
  }

  /** `net` is a single-value leaf: a set replaces it. */
  async updateNet(original: OpenfabricConfig, net: string): Promise<VyOSResponse> {
    return this.batchConfigure(openfabricNetOps(original, net));
  }

  /** Create (`original` null: with its first interface and, on a new protocol, the NET) or edit a domain. */
  async saveDomain(
    config: OpenfabricConfig,
    original: OpenfabricDomainConfig | null,
    draft: OpenfabricDomainDraft,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(openfabricDomainOps(config, original, draft));
  }

  async deleteDomain(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(openfabricDeleteDomainOps(name));
  }

  async saveInterface(
    domain: string,
    original: OpenfabricInterfaceConfig | null,
    draft: OpenfabricInterfaceDraft,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(openfabricInterfaceOps(domain, original, draft));
  }

  async deleteInterface(domain: string, name: string): Promise<VyOSResponse> {
    return this.batchConfigure(openfabricDeleteInterfaceOps(domain, name));
  }

  /** `delete protocols openfabric`. */
  async removeOpenfabric(): Promise<VyOSResponse> {
    return this.batchConfigure(openfabricRemoveOps());
  }
}

export const openfabricService = new OpenfabricService();
