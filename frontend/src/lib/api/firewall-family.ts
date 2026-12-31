/** Client of `firewall ipv4` and `firewall ipv6`: chains and their rules. */

import { throwIfFailed } from "../api-error";
import { isRuleNumberTaken, sortedRuleNumbers } from "../rule-list";
import type { VyOSResponse } from "../types/api";
import type { NumberRange } from "../validators/number-range";
import { apiClient } from "./client";
import {
  buildChainOps,
  buildRuleCreateOps,
  buildRuleOps,
  chainKey,
  nodeValue,
  type ChainDraft,
} from "./firewall-rule-save-ops";

// ============================================================================
// Types
// ============================================================================

export type FirewallFamily = "ipv4" | "ipv6";

/**
 * The leaves of a rule, keyed by the CLI words below `rule <n>` (`source geoip country-code`).
 * A leaf without a value (`log`) has an empty list.
 */
export type RuleNodes = Record<string, string[]>;

export interface FirewallRule {
  rule_number: string;
  nodes: RuleNodes;
}

export interface FirewallChain {
  name: string;
  description: string | null;
  default_action: string | null;
  default_jump_target: string | null;
  default_log: boolean;
  disable_conntrack: boolean;
  rules: FirewallRule[];
}

export interface FirewallConfigResponse {
  /** Every base chain of the device, configured or not. */
  base_chains: FirewallChain[];
  custom_chains: FirewallChain[];
}

/** Tables keyed by chain hold every base chain, and `name` for all custom chains. */
export interface FirewallCapabilitiesResponse {
  version: string;
  family: FirewallFamily;
  base_chains: string[];
  chain_nodes: Record<string, string[]>;
  rule_nodes: Record<string, string[]>;
  actions: Record<string, string[]>;
  default_actions: Record<string, string[]>;
  protocols: string[];
  /** Protocols a rule must match before it can match a port, or TCP flags. */
  port_protocols: string[];
  tcp_protocols: string[];
  icmp_protocols: string[];
  gre_protocols: string[];
  states: string[];
  tcp_flags: string[];
  weekdays: string[];
  limit_rate_units: string[];
  /** Bounds of `<n>` in an add-to-group timeout, by unit (`30m`). */
  timeout_ranges: Record<string, NumberRange>;
  /** Value list of each leaf with a fixed set, and bounds of each numeric one, by node. */
  values: Record<string, string[]>;
  ranges: {
    rule_number: NumberRange;
    /** `<n>` in `limit rate <n>/<unit>`. */
    limit_rate_count: NumberRange;
    [node: string]: NumberRange;
  };
  /** Numeric leaves that also take `a-b`. */
  span_nodes: string[];
  chain_name_pattern: string;
  instance_name?: string;
  instance_id?: string;
}

export interface FirewallBatchOperation {
  op: string;
  value?: string;
}

/** `new_number: null` deletes the rule. */
export interface ReorderRuleItem {
  old_number: string;
  new_number: string | null;
}

/** A chain as the batch and reorder requests name it. */
export interface ChainRef {
  name: string;
  isCustom: boolean;
}

// ============================================================================
// Reads
// ============================================================================

export function findChain(config: FirewallConfigResponse | null, chain: ChainRef): FirewallChain | null {
  const chains = chain.isCustom ? config?.custom_chains : config?.base_chains;
  return chains?.find((entry) => entry.name === chain.name) ?? null;
}

export function offeredRuleNodes(capabilities: FirewallCapabilitiesResponse, chain: ChainRef): string[] {
  return capabilities.rule_nodes[chainKey(chain.name, chain.isCustom)] ?? [];
}

export function offeredChainNodes(capabilities: FirewallCapabilitiesResponse, chain: ChainRef): string[] {
  return capabilities.chain_nodes[chainKey(chain.name, chain.isCustom)] ?? [];
}

/**
 * Delete one rule and close the gap: each rule below it moves up by one number. There is no gap when
 * the number has another rule in another padding; a moved rule keeps its padding, so `011` and `11`
 * stay two rules.
 */
export function deleteRuleMoves(rules: readonly FirewallRule[], ruleNumber: string): ReorderRuleItem[] {
  const kept = rules.filter((rule) => rule.rule_number !== ruleNumber).map((rule) => rule.rule_number);
  const gap = !isRuleNumberTaken(ruleNumber, kept);
  const moved = (number: string) => {
    if (!gap || Number(number) < Number(ruleNumber)) return number;
    const above = Number(number) - 1;
    return String(above).padStart(number.startsWith("0") ? number.length : 0, "0");
  };
  return rules.map(({ rule_number: number }) => ({
    old_number: number,
    new_number: number === ruleNumber ? null : moved(number),
  }));
}

/** Give the rules, in their new order, the numbers the chain already uses. */
export function reorderMoves(ordered: readonly FirewallRule[]): ReorderRuleItem[] {
  const numbers = sortedRuleNumbers(ordered.map((rule) => rule.rule_number));
  return ordered.map((rule, i) => ({ old_number: rule.rule_number, new_number: numbers[i] }));
}

/** Whether a rule holds the search text: its number, action, protocol, description or an address. */
export function ruleMatches(rule: FirewallRule, query: string): boolean {
  const text = query.trim().toLowerCase();
  if (!text) return true;
  const searched = ["action", "protocol", "description", "source address", "destination address"];
  return [rule.rule_number, ...searched.map((node) => nodeValue(rule.nodes, node))].some((value) =>
    value.toLowerCase().includes(text),
  );
}

// ============================================================================
// Service
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true };

/** Saves throw when the device or the backend refuses the change. */
export class FirewallFamilyService {
  constructor(readonly family: FirewallFamily) {}

  async getCapabilities(): Promise<FirewallCapabilitiesResponse> {
    return apiClient.get<FirewallCapabilitiesResponse>(`/vyos/firewall/${this.family}/capabilities`);
  }

  async getConfig(refresh: boolean = false): Promise<FirewallConfigResponse> {
    return apiClient.get<FirewallConfigResponse>(`/vyos/firewall/${this.family}/config`, {
      refresh: refresh.toString(),
    });
  }

  /** POST one batch; an empty one is not sent. */
  async batchConfigure(
    chain: ChainRef,
    ruleNumber: string | null,
    operations: FirewallBatchOperation[],
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    return throwIfFailed(
      await apiClient.post<VyOSResponse>(`/vyos/firewall/${this.family}/batch`, {
        chain: chain.name,
        is_custom_chain: chain.isCustom,
        ...(ruleNumber === null ? {} : { rule_number: ruleNumber }),
        operations,
      }),
    );
  }

  /** Renumbers and deletes rules in one commit; the backend rebuilds each moved rule from the device. */
  async reorderRules(chain: ChainRef, moves: ReorderRuleItem[]): Promise<VyOSResponse> {
    const rules = moves.filter((move) => move.old_number !== move.new_number);
    if (rules.length === 0) return NO_CHANGES;
    return throwIfFailed(
      await apiClient.post<VyOSResponse>(`/vyos/firewall/${this.family}/reorder`, {
        chain: chain.name,
        is_custom_chain: chain.isCustom,
        rules,
      }),
    );
  }

  async createRule(
    chain: ChainRef,
    ruleNumber: string,
    draft: RuleNodes,
    capabilities: FirewallCapabilitiesResponse,
  ): Promise<VyOSResponse> {
    const offered = offeredRuleNodes(capabilities, chain);
    return this.batchConfigure(chain, ruleNumber, buildRuleCreateOps(draft, offered, chain.isCustom));
  }

  async updateRule(
    chain: ChainRef,
    current: FirewallRule,
    draft: RuleNodes,
    capabilities: FirewallCapabilitiesResponse,
  ): Promise<VyOSResponse> {
    const offered = offeredRuleNodes(capabilities, chain);
    return this.batchConfigure(chain, current.rule_number, buildRuleOps(current.nodes, draft, offered));
  }

  /** `current` is null for a new custom chain. */
  async saveChain(
    chain: ChainRef,
    current: FirewallChain | null,
    draft: ChainDraft,
    capabilities: FirewallCapabilitiesResponse,
  ): Promise<VyOSResponse> {
    const offered = offeredChainNodes(capabilities, chain);
    return this.batchConfigure(chain, null, buildChainOps(current, draft, offered, chain.isCustom));
  }

  async deleteCustomChain(name: string): Promise<VyOSResponse> {
    return this.batchConfigure({ name, isCustom: true }, null, [{ op: "delete_custom_chain" }]);
  }
}

export const firewallIPv4Service = new FirewallFamilyService("ipv4");
export const firewallIPv6Service = new FirewallFamilyService("ipv6");

export function firewallService(family: FirewallFamily): FirewallFamilyService {
  return family === "ipv4" ? firewallIPv4Service : firewallIPv6Service;
}
