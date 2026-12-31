import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { FIRST_RULE } from "@/lib/rule-list";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  buildPoolCreateOps,
  buildPoolUpdateOps,
  buildRuleCreateOps,
  buildRuleUpdateOps,
  type NAT64PoolFields,
  type NAT64RuleFields,
} from "./nat64-save-ops";

// ==================== Type Definitions ====================

export interface NAT64TranslationPoolProtocol {
  tcp: boolean;
  udp: boolean;
  icmp: boolean;
}

export interface NAT64TranslationPool {
  pool_number: string;
  address?: string | null;
  description?: string | null;
  disable: boolean;
  port?: string | null;
  protocol?: NAT64TranslationPoolProtocol | null;
}

export interface NAT64SourceRule {
  rule_number: string;
  description?: string | null;
  disable: boolean;
  match_mark?: string | null;
  source_prefix?: string | null;
  translation_pools: NAT64TranslationPool[];
}

export interface NAT64ConfigResponse {
  source_rules: NAT64SourceRule[];
  total: number;
}

/** The numeric leaves whose bounds the capabilities serve. */
export type NAT64RangeKey = "rule_number" | "pool_number" | "match_mark";

export type NAT64Ranges = Record<NAT64RangeKey, NumberRange>;

export interface NAT64Capabilities {
  version: string;
  supported: boolean;
  features: Record<string, { supported: boolean; description: string }>;
  ranges: NAT64Ranges;
  operations: Record<string, string[]>;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface NAT64BatchOperation {
  op: string;
  value?: string | null;
}

/** A rule's leaves and pools without its number, as the reorder route re-sets them. */
export type NAT64RuleData = Omit<NAT64SourceRule, "rule_number">;

export interface NAT64ReorderItem {
  old_number: string;
  new_number: string | null; // null = delete-only (removed, not recreated)
  rule_data: NAT64RuleData | null;
}

/** The rule exactly as `GET /config` returned it, without its number. */
function ruleData(rule: NAT64SourceRule): NAT64RuleData {
  const { rule_number: _number, ...data } = rule;
  void _number;
  return data;
}

const NO_CHANGES: VyOSResponse = { success: true, data: null };

// ==================== Service ====================

class NAT64Service {
  async getCapabilities(): Promise<NAT64Capabilities> {
    return apiClient.get<NAT64Capabilities>("/vyos/nat64/capabilities");
  }

  async getConfig(refresh = false): Promise<NAT64ConfigResponse> {
    return apiClient.get<NAT64ConfigResponse>("/vyos/nat64/config", {
      refresh: refresh.toString(),
    });
  }

  /** POST one batch; an empty batch is not sent. */
  async batchConfigure(
    ruleNumber: string,
    operations: NAT64BatchOperation[],
    poolNumber?: string
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/nat64/batch", {
      rule_number: ruleNumber,
      pool_number: poolNumber ?? null,
      operations,
    });
    return throwIfFailed(result);
  }

  async reorderRules(rules: NAT64ReorderItem[]): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/nat64/reorder", {
      rules,
    });
    return throwIfFailed(result);
  }

  // ==================== Rule Helpers ====================

  async createRule(ruleNumber: string, fields: NAT64RuleFields): Promise<VyOSResponse> {
    return this.batchConfigure(ruleNumber, buildRuleCreateOps(fields));
  }

  async updateRule(current: NAT64SourceRule, fields: NAT64RuleFields): Promise<VyOSResponse> {
    return this.batchConfigure(current.rule_number, buildRuleUpdateOps(current, fields));
  }

  async toggleRuleDisable(ruleNumber: string, currentlyDisabled: boolean): Promise<VyOSResponse> {
    const op = currentlyDisabled ? "delete_source_rule_disable" : "set_source_rule_disable";
    return this.batchConfigure(ruleNumber, [{ op }]);
  }

  // ==================== Pool Helpers ====================

  async createPool(
    ruleNumber: string,
    poolNumber: string,
    fields: NAT64PoolFields
  ): Promise<VyOSResponse> {
    return this.batchConfigure(ruleNumber, buildPoolCreateOps(fields), poolNumber);
  }

  async updatePool(
    ruleNumber: string,
    current: NAT64TranslationPool,
    fields: NAT64PoolFields
  ): Promise<VyOSResponse> {
    return this.batchConfigure(
      ruleNumber,
      buildPoolUpdateOps(current, fields),
      current.pool_number
    );
  }

  async deletePool(ruleNumber: string, poolNumber: string): Promise<VyOSResponse> {
    return this.batchConfigure(ruleNumber, [{ op: "delete_source_rule_translation_pool" }], poolNumber);
  }

  // ==================== Delete + Compact ====================

  async deleteAndCompactRules(ruleNumber: string): Promise<VyOSResponse> {
    // Fetch config BEFORE deleting so the delete + compaction happen in ONE commit
    // via the reorder endpoint. The deleted rule is sent with new_number=null
    // (removed, not recreated); remaining rules compact to [100, 101, 102, ...].
    // Splitting delete and reorder into two requests breaks under commit-confirm,
    // which only allows one un-confirmed change at a time.
    const config = await this.getConfig(true);
    const remaining = (config.source_rules ?? []).filter(r => r.rule_number !== ruleNumber);
    const reorderItems: NAT64ReorderItem[] = [
      { old_number: ruleNumber, new_number: null, rule_data: null },
      ...remaining.map((rule, i) => ({
        old_number: rule.rule_number,
        new_number: String(FIRST_RULE + i),
        rule_data: ruleData(rule),
      })),
    ];
    return this.reorderRules(reorderItems);
  }
}

export const nat64Service = new NAT64Service();
