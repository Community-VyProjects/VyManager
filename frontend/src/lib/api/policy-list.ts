import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { VyOSResponse } from "@/lib/types/api";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  listCreateOps,
  listDeleteOps,
  listUpdateOps,
  normalizeListForm,
  normalizeRuleForm,
  policyListIdent,
  ruleDeleteOps,
  ruleSaveOps,
  type PolicyListForm,
  type PolicyListRuleForm,
} from "./policy-list-save-ops";

// ============================================================================
// Config (GET /vyos/<kind>/config)
// ============================================================================

/** The `policy` node of a list family; also its route segment under `/vyos`. */
export type PolicyListKind = "as-path-list" | "community-list" | "extcommunity-list" | "large-community-list";

export interface PolicyListRule {
  rule_number: number;
  description: string | null;
  /** Null only for a rule the device holds without one (the lab refuses to commit such a rule). */
  action: string | null;
  regex: string | null;
}

export interface PolicyList {
  name: string;
  description: string | null;
  rules: PolicyListRule[];
}

/** The kind with `_`: the prefix of its list ops and of its config field. */
export type PolicyListIdent<K extends string = PolicyListKind> = K extends `${infer Head}-${infer Tail}`
  ? `${Head}_${PolicyListIdent<Tail>}`
  : K;

/** `{ as_path_lists, total }`, `{ community_lists, total }`, ... */
export type PolicyListConfig<K extends PolicyListKind = PolicyListKind> = Record<`${PolicyListIdent<K>}s`, PolicyList[]> & {
  total: number;
};

// ============================================================================
// Capabilities (GET /vyos/<kind>/capabilities)
// ============================================================================

/** What the lab validator of a rule `regex` takes. */
export interface PolicyListRegexFormat {
  /** Every character a pattern may hold. */
  characters: string;
  /** Bounds on the count of `:`-separated parts; a null maximum is unbounded. */
  min_parts: number;
  max_parts: number | null;
  /** The device also compiles the pattern; only the backend checks that. */
  compiles: boolean;
}

export interface PolicyListCapabilities {
  version: string;
  values: { rule_actions: string[] };
  ranges: { rule: NumberRange };
  /** In UTF-8 bytes, for the list and the rule description. */
  description_max_length: number;
  /** Lab tag regex of a list name; null where the lab has no validator. */
  name_pattern: string | null;
  /** Null where the lab takes any text as a rule regex. */
  regex_format: PolicyListRegexFormat | null;
  instance_name?: string;
  instance_id?: string;
}

// ============================================================================
// Batch (POST /vyos/<kind>/batch)
// ============================================================================

export interface PolicyListBatchOperation {
  op: string;
  value?: string;
}

/** One commit on one list. Rule ops need rule_number; list ops ignore it. */
export interface PolicyListBatchRequest {
  name: string;
  rule_number?: number;
  operations: PolicyListBatchOperation[];
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

export class PolicyListService<K extends PolicyListKind = PolicyListKind> {
  constructor(readonly kind: K) {}

  async getCapabilities(): Promise<PolicyListCapabilities> {
    return apiClient.get<PolicyListCapabilities>(`/vyos/${this.kind}/capabilities`);
  }

  async getConfig(refresh: boolean = false): Promise<PolicyListConfig<K>> {
    return apiClient.get<PolicyListConfig<K>>(`/vyos/${this.kind}/config`, {
      refresh: refresh.toString(),
    });
  }

  /** The lists of this family, read from its own config field. */
  async getLists(refresh: boolean = false): Promise<PolicyList[]> {
    const config: Record<string, unknown> = await this.getConfig(refresh);
    const lists = config[`${policyListIdent(this.kind)}s`];
    return Array.isArray(lists) ? (lists as PolicyList[]) : [];
  }

  /**
   * Commit one batch; a rejected commit throws its error as an ApiError. An
   * empty op list has nothing to send, so no POST is made.
   */
  async batchConfigure(request: PolicyListBatchRequest): Promise<VyOSResponse> {
    if (request.operations.length === 0) return NO_CHANGES;
    return throwIfFailed(await apiClient.post<VyOSResponse>(`/vyos/${this.kind}/batch`, request));
  }

  // ========================================================================
  // List
  // ========================================================================

  /** The list and its first rule in one request, so one commit. */
  async createList(list: PolicyListForm, rule: PolicyListRuleForm): Promise<VyOSResponse> {
    return this.batchConfigure({
      name: normalizeListForm(list).name,
      rule_number: Number(normalizeRuleForm(rule).rule_number),
      operations: listCreateOps(this.kind, list, rule),
    });
  }

  /** Only the description, and only when the form changed it. */
  async updateList(original: PolicyList, form: PolicyListForm): Promise<VyOSResponse> {
    return this.batchConfigure({
      name: original.name,
      operations: listUpdateOps(this.kind, original, form),
    });
  }

  async deleteList(name: string): Promise<VyOSResponse> {
    return this.batchConfigure({ name, operations: listDeleteOps(this.kind) });
  }

  // ========================================================================
  // Rule
  // ========================================================================

  /** Create a rule (original null) or edit one: only changed leaves are sent. */
  async saveRule(
    listName: string,
    ruleNumber: number,
    original: PolicyListRule | null,
    form: PolicyListRuleForm,
  ): Promise<VyOSResponse> {
    return this.batchConfigure({
      name: listName,
      rule_number: ruleNumber,
      operations: ruleSaveOps(original, form),
    });
  }

  async deleteRule(listName: string, ruleNumber: number): Promise<VyOSResponse> {
    return this.batchConfigure({
      name: listName,
      rule_number: ruleNumber,
      operations: ruleDeleteOps(),
    });
  }

  /** New order of every rule of the list; a rejected commit throws. */
  async reorderRules(listName: string, ruleNumbers: number[]): Promise<VyOSResponse> {
    return throwIfFailed(
      await apiClient.post<VyOSResponse>(`/vyos/${this.kind}/reorder`, {
        name: listName,
        rule_numbers: ruleNumbers,
      }),
    );
  }
}

export const asPathListService = new PolicyListService("as-path-list");
export const communityListService = new PolicyListService("community-list");
export const extcommunityListService = new PolicyListService("extcommunity-list");
export const largeCommunityListService = new PolicyListService("large-community-list");

/** The client of each family, for the one screen they share. */
export const POLICY_LIST_SERVICES: { [K in PolicyListKind]: PolicyListService<K> } = {
  "as-path-list": asPathListService,
  "community-list": communityListService,
  "extcommunity-list": extcommunityListService,
  "large-community-list": largeCommunityListService,
};
