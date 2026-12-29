import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  buildNatReorderItems,
  type NATReorderItem,
  type ReorderableNATRule,
  type ListNATType,
  type ReorderNATType,
} from "./nat-reorder";
import {
  NAT_FIRST_RULE,
  destinationRuleOps,
  sourceRuleOps,
  staticRuleOps,
  type NATRuleFields,
  type NATRuleOptions,
  type StaticRuleFields,
} from "./nat-save-ops";
import {
  CGNAT_FIRST_RULE,
  externalPoolOps,
  internalPoolOps,
  logAllocationOps,
  poolDeleteOps,
  removeCGNATOps,
  ruleOps,
  type CGNATExternalPoolFields,
  type CGNATInternalPoolFields,
  type CGNATPoolKind,
  type CGNATRuleFields,
} from "./cgnat-save-ops";

// ==================== Type Definitions ====================

export interface NATRuleSource {
  address?: string | null;
  port?: string | null;
  fqdn?: string | null;
  group?: Record<string, string> | null; // {type: name}
}

export interface NATRuleDestination {
  address?: string | null;
  port?: string | null;
  fqdn?: string | null;
  group?: Record<string, string> | null; // {type: name}
}

export interface NATRuleTranslationOptions {
  address_mapping?: string | null;
  port_mapping?: string | null;
}

export interface NATRuleTranslationRedirect {
  port?: string | null;
}

export interface NATRuleTranslation {
  address?: string | null;
  port?: string | null;
  options?: NATRuleTranslationOptions | null;
  redirect?: NATRuleTranslationRedirect | null;
}

export interface NATRuleLoadBalanceBackend {
  name: string;
  weight?: string | null;
}

export interface NATRuleLoadBalance {
  /** `load-balance hash` is `multi:`; [] when unset. */
  hash?: string[] | null;
  backends: NATRuleLoadBalanceBackend[];
}

export interface SourceNATRule {
  rule_number: number;
  description?: string | null;
  source?: NATRuleSource | null;
  destination?: NATRuleDestination | null;
  outbound_interface?: Record<string, string> | null; // {type: value}, type is "name" or "group"
  protocol?: string | null;
  packet_type?: string | null;
  translation?: NATRuleTranslation | null;
  load_balance?: NATRuleLoadBalance | null;
  disable: boolean;
  exclude: boolean;
  log: boolean;
}

export interface DestinationNATRule {
  rule_number: number;
  description?: string | null;
  source?: NATRuleSource | null;
  destination?: NATRuleDestination | null;
  inbound_interface?: Record<string, string> | null; // {type: value}, type is "name" or "group"
  protocol?: string | null;
  packet_type?: string | null;
  translation?: NATRuleTranslation | null;
  load_balance?: NATRuleLoadBalance | null;
  disable: boolean;
  exclude: boolean;
  log: boolean;
}

/** The one leaf under a static rule's `destination` and `translation`. */
export interface StaticNATAddress {
  address?: string | null;
}

export interface StaticNATRule {
  rule_number: number;
  description?: string | null;
  destination?: StaticNATAddress | null;
  inbound_interface?: string | null;
  translation?: StaticNATAddress | null;
  log: boolean;
}

// ==================== CGNAT Type Definitions ====================

export interface CGNATExternalPoolRange {
  range: string;
  seq?: string | null;
}

export interface CGNATExternalPool {
  name: string;
  external_port_range?: string | null;
  per_user_limit_port?: string | null;
  ranges: CGNATExternalPoolRange[];
}

export interface CGNATInternalPool {
  name: string;
  ranges: string[];
}

export interface CGNATRule {
  rule_number: number;
  source_pool?: string | null;
  translation_pool?: string | null;
}

export interface CGNATConfig {
  log_allocation: boolean;
  external_pools: CGNATExternalPool[];
  internal_pools: CGNATInternalPool[];
  rules: CGNATRule[];
}

// ==================== Response & Request Types ====================

export interface NATConfigResponse {
  source_rules: SourceNATRule[];
  destination_rules: DestinationNATRule[];
  static_rules: StaticNATRule[];
  cgnat?: CGNATConfig | null;
  total: number;
  by_type: Record<string, number>;
}

/** The numeric leaves whose bounds the capabilities serve. */
export type NATRangeKey = "rule_number" | "backend_weight";

export type NATRanges = Record<NATRangeKey, NumberRange>;

/** The `nat cgnat` bounds, served where the device has the node (1.5). */
export type CGNATRangeKey = "cgnat_rule_number" | "cgnat_range_seq" | "cgnat_per_user_limit_port";

export type CGNATRanges = Record<CGNATRangeKey, NumberRange>;

export interface NATCapabilities {
  nat_types: {
    source: {
      supported: boolean;
      description: string;
    };
    destination: {
      supported: boolean;
      description: string;
    };
    static: {
      supported: boolean;
      description: string;
    };
    cgnat: {
      supported: boolean;
      description: string;
    };
  };
  features: {
    /** Rule `source|destination fqdn`, 1.5 only. */
    fqdn: { supported: boolean; description: string };
  };
  /** The lab `allowed:` lists of the rule leaves with a fixed set of values. */
  values: {
    /** `all`, `tcp_udp`, then the IP protocol names. */
    protocols: string[];
    packet_types: string[];
    load_balance_hashes: string[];
    address_mappings: string[];
    port_mappings: string[];
    /** Types a rule's `source|destination group` takes (port-group included). */
    group_types: string[];
  };
  ranges: NATRanges & Partial<CGNATRanges>;
  operations: {
    source_nat: string[];
    destination_nat: string[];
    static_nat: string[];
    /** Empty on a version without `nat cgnat`. */
    cgnat: string[];
  };
}

export interface NATBatchOperation {
  op: string;
  value?: string | null;
}

export interface NATBatchRequest {
  rule_number?: number;
  item_name?: string;
  nat_type: ReorderNATType;
  operations: NATBatchOperation[];
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true, data: null };

// ==================== NAT Service ====================

class NATService {
  /**
   * Get NAT capabilities based on VyOS version
   */
  async getCapabilities(): Promise<NATCapabilities> {
    return apiClient.get<NATCapabilities>("/vyos/nat/capabilities");
  }

  /**
   * Get complete NAT configuration
   */
  async getConfig(refresh: boolean = false): Promise<NATConfigResponse> {
    const endpoint = refresh ? "/vyos/nat/config?refresh=true" : "/vyos/nat/config";
    return apiClient.get<NATConfigResponse>(endpoint);
  }

  /** Execute batch NAT operations; a rejected commit throws `rejectedCommit`. */
  async batchConfigure(request: NATBatchRequest): Promise<VyOSResponse> {
    return throwIfFailed(await apiClient.post<VyOSResponse>("/vyos/nat/batch", request));
  }

  /** POST one rule batch; an empty one is not sent. */
  private async ruleBatch(
    natType: ListNATType,
    ruleNumber: number,
    operations: NATBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    return this.batchConfigure({ rule_number: ruleNumber, nat_type: natType, operations });
  }

  /** Create (`original` null, number from `nextNATRuleNumber`) or edit a source rule in one batch. */
  async saveSourceRule(
    original: SourceNATRule | null,
    ruleNumber: number,
    fields: NATRuleFields,
    options: NATRuleOptions
  ): Promise<VyOSResponse> {
    const number = original ? original.rule_number : ruleNumber;
    return this.ruleBatch("source", number, sourceRuleOps(original, fields, options));
  }

  /** Create (`original` null) or edit a destination rule in one batch. */
  async saveDestinationRule(
    original: DestinationNATRule | null,
    ruleNumber: number,
    fields: NATRuleFields,
    options: NATRuleOptions
  ): Promise<VyOSResponse> {
    const number = original ? original.rule_number : ruleNumber;
    return this.ruleBatch("destination", number, destinationRuleOps(original, fields, options));
  }

  /** Create (`original` null) or edit a static rule in one batch. */
  async saveStaticRule(
    original: StaticNATRule | null,
    ruleNumber: number,
    fields: StaticRuleFields
  ): Promise<VyOSResponse> {
    const number = original ? original.rule_number : ruleNumber;
    return this.ruleBatch("static", number, staticRuleOps(original, fields));
  }

  /**
   * Delete a rule and compact remaining rules to fill gaps.
   * After deletion, renumbers all rules sequentially starting from 100.
   */
  async deleteAndCompactRules(
    natType: ListNATType,
    ruleNumber: number
  ): Promise<VyOSResponse> {
    // Fetch config BEFORE deleting so the delete + compaction happen in ONE commit
    // via the reorder endpoint. The deleted rule is sent with new_number=null
    // (removed, not recreated); remaining rules compact to [100, 101, 102, ...].
    // Splitting delete and reorder into two requests breaks under commit-confirm,
    // which only allows one un-confirmed change at a time.
    const config = await this.getConfig(true);
    const rules: ReorderableNATRule[] =
      natType === "source"
        ? config.source_rules ?? []
        : natType === "destination"
          ? config.destination_rules ?? []
          : config.static_rules ?? [];
    const remaining = rules
      .filter((r) => r.rule_number !== ruleNumber)
      .sort((a, b) => a.rule_number - b.rule_number);
    const reorderItems: NATReorderItem[] = [
      { old_number: ruleNumber, new_number: null, rule_data: null },
      ...buildNatReorderItems(remaining, remaining.map((_, idx) => NAT_FIRST_RULE + idx)),
    ];
    return this.reorderRules(natType, reorderItems);
  }

  /**
   * Delete a CGNAT rule and compact remaining CGNAT rules sequentially from 100.
   * A rejected commit throws an ApiError carrying the device error.
   */
  async deleteAndCompactCGNATRules(ruleNumber: number): Promise<VyOSResponse> {
    // Fetch config BEFORE deleting so the delete + compaction happen in ONE commit
    // (see deleteAndCompactRules). The deleted rule is sent with new_number=null;
    // remaining rules compact to [100, 101, 102, ...].
    const config = await this.getConfig(true);
    const remaining = (config.cgnat?.rules ?? [])
      .filter((r) => r.rule_number !== ruleNumber)
      .sort((a, b) => a.rule_number - b.rule_number);
    return this.reorderRules("cgnat", [
      { old_number: ruleNumber, new_number: null, rule_data: null },
      ...buildNatReorderItems(remaining, remaining.map((_, idx) => CGNAT_FIRST_RULE + idx)),
    ]);
  }

  /**
   * Reorder NAT rules in a single batch operation
   */
  async reorderRules(natType: ReorderNATType, rules: NATReorderItem[]): Promise<VyOSResponse> {
    const response = await apiClient.post<VyOSResponse>("/vyos/nat/reorder", {
      nat_type: natType,
      rules: rules
    });
    return throwIfFailed(response);
  }

  // ==================== CGNAT Methods ====================

  /**
   * POST one CGNAT batch; an empty one is not sent. A rejected commit (HTTP 200 with
   * `success: false`) throws an ApiError carrying the device error, so the dialog stays open.
   */
  private async cgnatBatch(
    target: { item_name?: string; rule_number?: number },
    operations: NATBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    return this.batchConfigure({ ...target, nat_type: "cgnat", operations });
  }

  /** Create (`original` null) or edit a CGNAT external pool. */
  async saveCGNATExternalPool(
    original: CGNATExternalPool | null,
    updated: CGNATExternalPoolFields
  ): Promise<VyOSResponse> {
    const name = original ? original.name : updated.name.trim();
    return this.cgnatBatch({ item_name: name }, externalPoolOps(original, updated));
  }

  /** Create (`original` null) or edit a CGNAT internal pool. */
  async saveCGNATInternalPool(
    original: CGNATInternalPool | null,
    updated: CGNATInternalPoolFields
  ): Promise<VyOSResponse> {
    const name = original ? original.name : updated.name.trim();
    return this.cgnatBatch({ item_name: name }, internalPoolOps(original, updated));
  }

  async deleteCGNATPool(kind: CGNATPoolKind, name: string): Promise<VyOSResponse> {
    return this.cgnatBatch({ item_name: name }, poolDeleteOps(kind));
  }

  /** Create (`original` null, number from `nextCGNATRuleNumber`) or re-point a CGNAT rule. */
  async saveCGNATRule(
    original: CGNATRule | null,
    ruleNumber: number,
    updated: CGNATRuleFields
  ): Promise<VyOSResponse> {
    return this.cgnatBatch({ rule_number: original ? original.rule_number : ruleNumber }, ruleOps(original, updated));
  }

  async setCGNATLogAllocation(original: boolean, updated: boolean): Promise<VyOSResponse> {
    return this.cgnatBatch({}, logAllocationOps(original, updated));
  }

  /** `delete nat cgnat`: the only way to drop the last rule while pools exist. */
  async removeCGNAT(): Promise<VyOSResponse> {
    return this.cgnatBatch({}, removeCGNATOps());
  }
}

export const natService = new NATService();
