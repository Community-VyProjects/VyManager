import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { changedMoves, deleteAndRenumberMoves, type RuleMove } from "@/lib/rule-list";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  buildRuleCreateOps,
  buildRuleUpdateOps,
  type NAT66RuleFields,
  type NAT66RuleType,
} from "./nat66-save-ops";

// ==================== Type Definitions ====================

export interface NAT66RuleGroup {
  address_group?: string | null;
  domain_group?: string | null;
  mac_group?: string | null;
  network_group?: string | null;
  port_group?: string | null;
}

/** Source or destination match: source rules use `prefix`, destination rules `address`. */
export interface NAT66RuleMatch {
  address?: string | null;
  prefix?: string | null;
  port?: string | null;
  group?: NAT66RuleGroup | null;
}

export interface NAT66RuleTranslation {
  address?: string | null;
  port?: string | null;
}

export interface NAT66SourceRule {
  rule_number: string;
  description?: string | null;
  disable: boolean;
  exclude: boolean;
  log: boolean;
  protocol?: string | null;
  outbound_interface?: string | null;
  source?: NAT66RuleMatch | null;
  destination?: NAT66RuleMatch | null;
  translation?: NAT66RuleTranslation | null;
}

export interface NAT66DestinationRule {
  rule_number: string;
  description?: string | null;
  disable: boolean;
  exclude: boolean;
  log: boolean;
  protocol?: string | null;
  inbound_interface?: string | null;
  source?: NAT66RuleMatch | null;
  destination?: NAT66RuleMatch | null;
  translation?: NAT66RuleTranslation | null;
}

export interface NAT66ConfigResponse {
  source_rules: NAT66SourceRule[];
  destination_rules: NAT66DestinationRule[];
  total: number;
}

/** The numeric leaves whose bounds the capabilities serve. */
export type NAT66RangeKey = "rule_number";

export type NAT66Ranges = Record<NAT66RangeKey, NumberRange>;

export interface NAT66Capabilities {
  version: string;
  supported: boolean;
  features: {
    source_nat66: { supported: boolean; description: string };
    destination_nat66: { supported: boolean; description: string };
    masquerade: { supported: boolean; description: string };
    groups: { supported: boolean; description: string; group_types: string[] };
  };
  /** `protocol` values both labs accept. */
  protocols: string[];
  /** What a source rule's `translation address` takes beside an address. */
  source_translation_keywords: string[];
  ranges: NAT66Ranges;
  operations: Record<string, string[]>;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface NAT66BatchOperation {
  op: string;
  value?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true, data: null };

// ==================== Service ====================

class NAT66Service {
  async getCapabilities(): Promise<NAT66Capabilities> {
    return apiClient.get<NAT66Capabilities>("/vyos/nat66/capabilities");
  }

  async getConfig(refresh = false): Promise<NAT66ConfigResponse> {
    return apiClient.get<NAT66ConfigResponse>("/vyos/nat66/config", {
      refresh: refresh.toString(),
    });
  }

  /** POST one batch; an empty batch is not sent. */
  async batchConfigure(
    ruleNumber: string,
    ruleType: NAT66RuleType,
    operations: NAT66BatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/nat66/batch", {
      rule_number: ruleNumber,
      rule_type: ruleType,
      operations,
    });
    return throwIfFailed(result);
  }

  /** Renumbers and deletes rules in one commit; the backend rebuilds each moved rule from the device. */
  async reorderRules(ruleType: NAT66RuleType, moves: RuleMove[]): Promise<VyOSResponse> {
    const rules = changedMoves(moves);
    if (rules.length === 0) return NO_CHANGES;
    return throwIfFailed(
      await apiClient.post<VyOSResponse>("/vyos/nat66/reorder", { rule_type: ruleType, rules })
    );
  }

  // ==================== Rule Helpers ====================

  async createRule(
    ruleType: NAT66RuleType,
    ruleNumber: string,
    fields: NAT66RuleFields,
    groupTypes: readonly string[]
  ): Promise<VyOSResponse> {
    return this.batchConfigure(ruleNumber, ruleType, buildRuleCreateOps(ruleType, fields, groupTypes));
  }

  async updateRule(
    ruleType: NAT66RuleType,
    current: NAT66SourceRule | NAT66DestinationRule,
    fields: NAT66RuleFields,
    groupTypes: readonly string[]
  ): Promise<VyOSResponse> {
    return this.batchConfigure(
      current.rule_number,
      ruleType,
      buildRuleUpdateOps(ruleType, current, fields, groupTypes)
    );
  }

  // ==================== Delete + Compact ====================

  /**
   * Delete one rule and renumber the rest from 100 in ONE commit via the
   * reorder route (commit-confirm allows one un-confirmed change at a time).
   */
  async deleteAndCompactRules(ruleType: NAT66RuleType, ruleNumber: string): Promise<VyOSResponse> {
    const config = await this.getConfig(true);
    const rules = ruleType === "source" ? config.source_rules : config.destination_rules;
    return this.reorderRules(ruleType, deleteAndRenumberMoves(rules ?? [], ruleNumber));
  }
}

export const nat66Service = new NAT66Service();
