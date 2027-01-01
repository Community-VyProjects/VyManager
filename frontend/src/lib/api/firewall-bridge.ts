/**
 * Bridge Firewall API Service
 * Handles all bridge (layer 2) firewall operations
 */

import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { changedMoves, type RuleMove } from "@/lib/rule-list";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  buildChainCreateOps,
  buildChainDeleteOps,
  buildChainUpdateOps,
  buildRuleCreateOps,
  buildRuleDeleteOps,
  buildRuleUpdateOps,
  type BridgeChainDraft,
  type BridgeRuleDraft,
} from "./firewall-bridge-save-ops";

// ============================================================================
// TypeScript Interfaces (backend routers/firewall/bridge.py)
// ============================================================================

export interface BridgeRule {
  rule_number: string;
  action?: string | null;
  description?: string | null;
  disabled: boolean;
  log: boolean;
  // Source
  source_mac?: string | null;
  source_address?: string | null;
  source_address_mask?: string | null;
  source_mac_mask?: string | null;
  source_port?: string | null;
  source_group_ipv4_address?: string | null;
  source_group_ipv4_network?: string | null;
  source_group_ipv6_address?: string | null;
  source_group_ipv6_network?: string | null;
  source_group_mac?: string | null;
  source_group_port?: string | null;
  // Destination
  destination_mac?: string | null;
  destination_address?: string | null;
  destination_address_mask?: string | null;
  destination_mac_mask?: string | null;
  destination_port?: string | null;
  destination_group_ipv4_address?: string | null;
  destination_group_ipv4_network?: string | null;
  destination_group_ipv6_address?: string | null;
  destination_group_ipv6_network?: string | null;
  destination_group_mac?: string | null;
  destination_group_port?: string | null;
  // VLAN
  vlan_id?: string | null;
  vlan_priority?: string | null;
  vlan_ethernet_type?: string | null;
  // Interfaces
  inbound_interface?: string | null;
  inbound_interface_group?: string | null;
  outbound_interface?: string | null;
  outbound_interface_group?: string | null;
  // Protocol
  protocol?: string | null;
  ethernet_type?: string | null;
  // ICMP
  icmp_type?: string | null;
  icmp_code?: string | null;
  icmp_type_name?: string | null;
  icmpv6_type?: string | null;
  icmpv6_code?: string | null;
  icmpv6_type_name?: string | null;
  // TCP
  tcp_flags: string[];
  tcp_flags_not: string[];
  tcp_mss?: string | null;
  // Rate limit
  limit_rate?: string | null;
  limit_burst?: string | null;
  // Time
  time_startdate?: string | null;
  time_stopdate?: string | null;
  time_starttime?: string | null;
  time_stoptime?: string | null;
  time_weekdays?: string | null;
  // Marks, connection status, state, DSCP
  mark?: string | null;
  connection_mark: string[];
  connection_status_nat?: string | null;
  state: string[];
  last_used: boolean;
  dscp: string[];
  dscp_exclude: string[];
  // TTL / hop-limit
  ttl_eq?: string | null;
  ttl_gt?: string | null;
  ttl_lt?: string | null;
  hop_limit_eq?: string | null;
  hop_limit_gt?: string | null;
  hop_limit_lt?: string | null;
  // Packet
  packet_type?: string | null;
  packet_length: string[];
  packet_length_exclude: string[];
  // Fragment / IPsec
  fragment_match_frag: boolean;
  fragment_match_non_frag: boolean;
  ipsec_match_ipsec_in: boolean;
  ipsec_match_ipsec_out: boolean;
  ipsec_match_none_in: boolean;
  ipsec_match_none_out: boolean;
  // Log options
  log_options_level?: string | null;
  log_options_group?: string | null;
  log_options_queue_threshold?: string | null;
  log_options_snapshot_length?: string | null;
  // Jump / queue
  jump_target?: string | null;
  queue?: string | null;
  queue_options: string[];
  // set (packet modifications)
  set_dscp?: string | null;
  set_mark?: string | null;
  set_connection_mark?: string | null;
  set_ttl?: string | null;
  set_hop_limit?: string | null;
  set_tcp_mss?: string | null;
}

export interface BridgeChain {
  name: string;
  default_action?: string | null;
  default_jump_target?: string | null;
  default_log: boolean;
  description?: string | null;
  rules: BridgeRule[];
  rule_count: number;
}

export interface BridgeConfigResponse {
  chains: BridgeChain[];
  custom_chains: BridgeChain[];
  total_rules: number;
  /** Configured VRF names: an interface `name` leaf also takes a VRF. */
  vrf_names: string[];
}

export interface BridgeFeatureFlag {
  supported: boolean;
  description: string;
}

/** The numeric leaves whose bounds the capabilities serve. */
export type BridgeRangeKey =
  | "rule_number"
  | "vlan_id"
  | "vlan_priority"
  | "queue"
  | "log_options_group"
  | "log_options_queue_threshold"
  | "log_options_snapshot_length";

/**
 * The ones of leaves 1.4 lacks; a device without the leaf serves no bounds for it.
 * `limit_rate_count` is the `<n>` of `limit rate <n>/<unit>`.
 */
export type BridgeV15RangeKey =
  | "mark"
  | "connection_mark"
  | "dscp"
  | "dscp_exclude"
  | "packet_length"
  | "packet_length_exclude"
  | "icmp_type"
  | "icmp_code"
  | "icmpv6_type"
  | "icmpv6_code"
  | "tcp_mss"
  | "limit_burst"
  | "ttl_eq"
  | "ttl_gt"
  | "ttl_lt"
  | "hop_limit_eq"
  | "hop_limit_gt"
  | "hop_limit_lt"
  | "set_dscp"
  | "set_mark"
  | "set_connection_mark"
  | "set_ttl"
  | "set_hop_limit"
  | "set_tcp_mss"
  | "limit_rate_count";

export type BridgeRanges = Record<BridgeRangeKey, NumberRange> & Partial<Record<BridgeV15RangeKey, NumberRange>>;

export interface BridgeCapabilities {
  version: string;
  /** Rule nodes one lab version lacks; a control whose flag is false is hidden. */
  features: {
    rule_description: BridgeFeatureFlag;
    ethernet_type_matching: BridgeFeatureFlag;
    vlan_ethernet_type: BridgeFeatureFlag;
    packet_modifications: BridgeFeatureFlag;
    protocol_matching: BridgeFeatureFlag;
    ip_matching: BridgeFeatureFlag;
    address_mask: BridgeFeatureFlag;
    mac_address_mask: BridgeFeatureFlag;
    port_matching: BridgeFeatureFlag;
    firewall_groups: BridgeFeatureFlag;
    icmp_matching: BridgeFeatureFlag;
    tcp_flags: BridgeFeatureFlag;
    rate_limiting: BridgeFeatureFlag;
    time_based: BridgeFeatureFlag;
    mark_matching: BridgeFeatureFlag;
    connection_status_nat: BridgeFeatureFlag;
    state_matching: BridgeFeatureFlag;
    last_used: BridgeFeatureFlag;
    dscp_matching: BridgeFeatureFlag;
    fragment_matching: BridgeFeatureFlag;
    ttl_matching: BridgeFeatureFlag;
    packet_type: BridgeFeatureFlag;
    packet_length: BridgeFeatureFlag;
    packet_length_exclude: BridgeFeatureFlag;
  };
  supported_chains: string[];
  supported_actions: string[];
  chain_actions: Record<string, string[]>;
  ranges: BridgeRanges;
  /** Rule paths (`set connection-mark`) each base chain lacks; key `name` is every named chain. */
  chain_excluded_rule_nodes: Record<string, string[]>;
  base_default_actions: string[];
  custom_default_actions: string[];
  tcp_flag_names: string[];
  packet_type_values: string[];
  ethernet_type_values: string[];
  icmp_type_names: string[];
  icmpv6_type_names: string[];
  log_level_values: string[];
  queue_option_values: string[];
  state_values: string[];
  connection_status_nat_values: string[];
  /** CLI group types (`ipv4-address-group` ...); empty on 1.4. */
  group_types: string[];
  protocol_values: string[];
  /** Units of `limit rate <n>/<unit>`; empty on 1.4. */
  limit_rate_units: string[];
  /** Day names `time weekdays` takes, in week order; empty on 1.4. */
  weekdays: string[];
  instance_name?: string;
  instance_id?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface BridgeBatchOperation {
  op: string;
  value?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true, data: null };

// ============================================================================
// API Service
// ============================================================================

class BridgeFirewallService {
  async getCapabilities(): Promise<BridgeCapabilities> {
    return apiClient.get<BridgeCapabilities>("/vyos/firewall/bridge/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<BridgeConfigResponse> {
    return apiClient.get<BridgeConfigResponse>("/vyos/firewall/bridge/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * POST one batch; an empty batch is not sent. Chain ops pass a null rule
   * number (the request then has none); rule ops pass the rule's number.
   */
  async batchConfigure(
    chain: string,
    ruleNumber: string | null,
    operations: BridgeBatchOperation[],
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const body = ruleNumber === null ? { chain, operations } : { chain, rule_number: ruleNumber, operations };
    const result = await apiClient.post<VyOSResponse>("/vyos/firewall/bridge/batch", body);
    return throwIfFailed(result);
  }

  /** Renumbers and deletes rules in one commit; the backend rebuilds each moved rule from the device. */
  async reorderRules(chain: string, moves: RuleMove[]): Promise<VyOSResponse> {
    const rules = changedMoves(moves);
    if (rules.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/firewall/bridge/reorder", { chain, rules });
    return throwIfFailed(result);
  }

  // ==========================================================================
  // Rules
  // ==========================================================================

  /** `excluded`: rule paths the chain lacks (`excludedRuleNodes`); those fields are never sent. */
  async createRule(
    chain: string,
    ruleNumber: string,
    draft: BridgeRuleDraft,
    excluded: readonly string[] = [],
  ): Promise<VyOSResponse> {
    return this.batchConfigure(chain, ruleNumber, buildRuleCreateOps(draft, excluded));
  }

  async updateRule(
    chain: string,
    current: BridgeRule,
    draft: BridgeRuleDraft,
    excluded: readonly string[] = [],
  ): Promise<VyOSResponse> {
    return this.batchConfigure(chain, current.rule_number, buildRuleUpdateOps(current, draft, excluded));
  }

  async deleteRule(chain: string, ruleNumber: string): Promise<VyOSResponse> {
    return this.batchConfigure(chain, ruleNumber, buildRuleDeleteOps());
  }

  // ==========================================================================
  // Chains (base chains and named chains)
  // ==========================================================================

  async updateChain(chain: string, current: BridgeChain | null, draft: BridgeChainDraft): Promise<VyOSResponse> {
    return this.batchConfigure(chain, null, buildChainUpdateOps(chain, current, draft));
  }

  async createChain(chain: string, draft: BridgeChainDraft): Promise<VyOSResponse> {
    return this.batchConfigure(chain, null, buildChainCreateOps(chain, draft));
  }

  async deleteChain(chain: string): Promise<VyOSResponse> {
    return this.batchConfigure(chain, null, buildChainDeleteOps());
  }
}

export const bridgeFirewallService = new BridgeFirewallService();
