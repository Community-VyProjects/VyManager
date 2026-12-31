import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { VyOSResponse } from "@/lib/types/api";
import type { NumberRange } from "@/lib/validators/number-range";
import { ruleDeleteOps, ruleSaveOps, type LocalRouteRuleForm } from "./local-route-save-ops";

// ============================================================================
// Config read (GET /vyos/local-route/config)
// ============================================================================

export type LocalRouteType = "ipv4" | "ipv6";

export interface LocalRouteRule {
  rule_number: string;
  source_addresses: string[];
  destination_addresses: string[];
  inbound_interface: string | null;
  fwmark: string | null;
  protocol: string | null;
  source_port: string | null;
  destination_port: string | null;
  table: string | null;
  /** 1.5 only; null on 1.4. */
  vrf: string | null;
}

interface LocalRouteConfigResponse {
  ipv4_rules: LocalRouteRule[];
  ipv6_rules: LocalRouteRule[];
  total_ipv4: number;
  total_ipv6: number;
}

// ============================================================================
// Capabilities (GET /vyos/local-route/capabilities)
// ============================================================================

/** The val_help bounds the capabilities carry. */
type LocalRouteRangeKey = "rule" | "fwmark" | "protocol" | "port" | "table";

export interface LocalRouteCapabilitiesResponse {
  version: string;
  features: {
    ipv4_local_route: { supported: boolean };
    ipv6_local_route: { supported: boolean };
    vrf_support: { supported: boolean };
  };
  values: {
    protocols: string[];
    /** What the VRF leaf takes beside a VRF name. */
    vrf_keywords: string[];
    /** Table names `set table` takes beside a number. */
    tables: string[];
  };
  ranges: Record<LocalRouteRangeKey, NumberRange>;
}

// ============================================================================
// Batch (POST /vyos/local-route/batch)
// ============================================================================

export interface LocalRouteBatchOperation {
  op: string;
  value?: string;
}

/** One commit on one rule. */
export interface LocalRouteBatchRequest {
  rule_type: LocalRouteType;
  rule_number: string;
  operations: LocalRouteBatchOperation[];
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class LocalRouteService {
  async getCapabilities(): Promise<LocalRouteCapabilitiesResponse> {
    return apiClient.get<LocalRouteCapabilitiesResponse>("/vyos/local-route/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<LocalRouteConfigResponse> {
    return apiClient.get<LocalRouteConfigResponse>("/vyos/local-route/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a rejected commit throws its error as an ApiError. An
   * empty op list has nothing to send, so no POST is made.
   */
  async batchConfigure(request: LocalRouteBatchRequest): Promise<VyOSResponse> {
    if (request.operations.length === 0) return NO_CHANGES;
    return throwIfFailed(await apiClient.post<VyOSResponse>("/vyos/local-route/batch", request));
  }

  /** Create a rule (original null) or edit one: only changed leaves are sent. */
  async saveRule(
    ruleType: LocalRouteType,
    ruleNumber: string,
    original: LocalRouteRule | null,
    form: LocalRouteRuleForm,
  ): Promise<VyOSResponse> {
    return this.batchConfigure({
      rule_type: ruleType,
      rule_number: ruleNumber,
      operations: ruleSaveOps(ruleType, original, form),
    });
  }

  async deleteRule(ruleType: LocalRouteType, ruleNumber: string): Promise<VyOSResponse> {
    return this.batchConfigure({
      rule_type: ruleType,
      rule_number: ruleNumber,
      operations: ruleDeleteOps(ruleType),
    });
  }

  /** New order of every rule of the family; a rejected commit throws. */
  async reorderRules(ruleType: LocalRouteType, ruleNumbers: string[]): Promise<VyOSResponse> {
    return throwIfFailed(
      await apiClient.post<VyOSResponse>("/vyos/local-route/reorder", {
        rule_type: ruleType,
        rule_numbers: ruleNumbers,
      }),
    );
  }
}

export const localRouteService = new LocalRouteService();
