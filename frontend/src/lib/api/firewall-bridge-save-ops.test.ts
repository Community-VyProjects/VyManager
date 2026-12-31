import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  FLAG_FIELDS,
  LIST_FIELDS,
  VALUE_FIELDS,
  bridgeChainProblem,
  bridgeRuleProblem,
  buildChainCreateOps,
  buildChainUpdateOps,
  buildRuleCreateOps,
  buildRuleUpdateOps,
  chainDraftFrom,
  chainNameProblem,
  excludedRuleNodes,
  fieldExcluded,
  groupNamesByType,
  isNamedChain,
  normalizeRuleDraft,
  rangedValueValid,
  ruleDraftFrom,
  withDrafts,
  type BridgeRuleCaps,
  type BridgeRuleDraft,
  type BridgeValueField,
} from "./firewall-bridge-save-ops";
import {
  bridgeFirewallService,
  type BridgeBatchOperation,
  type BridgeCapabilities,
  type BridgeChain,
  type BridgeRanges,
  type BridgeRule,
} from "./firewall-bridge";
import type { GroupsConfigResponse } from "./types/firewall-groups";

/** As the backend serves them on 1.4. */
const RANGES_1_4: BridgeRanges = {
  rule_number: { min: 1, max: 999999 },
  vlan_id: { min: 0, max: 4095 },
  vlan_priority: { min: 0, max: 7 },
  queue: { min: 0, max: 65535 },
  log_options_group: { min: 0, max: 65535 },
  log_options_queue_threshold: { min: 0, max: 65535 },
  log_options_snapshot_length: { min: 0, max: 9000 },
};
/** 1.5 adds the bounds of its own leaves. */
const RANGES = {
  ...RANGES_1_4,
  mark: { min: 0, max: 2147483647 },
  connection_mark: { min: 0, max: 2147483647 },
  dscp: { min: 0, max: 63 },
  dscp_exclude: { min: 0, max: 63 },
  packet_length: { min: 1, max: 65535 },
  packet_length_exclude: { min: 1, max: 65535 },
  icmp_type: { min: 0, max: 255 },
  icmp_code: { min: 0, max: 255 },
  icmpv6_type: { min: 0, max: 255 },
  icmpv6_code: { min: 0, max: 255 },
  tcp_mss: { min: 1, max: 16384 },
  limit_burst: { min: 0, max: 4294967295 },
  ttl_eq: { min: 0, max: 255 },
  ttl_gt: { min: 0, max: 255 },
  ttl_lt: { min: 0, max: 255 },
  hop_limit_eq: { min: 0, max: 255 },
  hop_limit_gt: { min: 0, max: 255 },
  hop_limit_lt: { min: 0, max: 255 },
  set_dscp: { min: 0, max: 63 },
  set_mark: { min: 1, max: 2147483647 },
  set_connection_mark: { min: 0, max: 2147483647 },
  set_ttl: { min: 0, max: 255 },
  set_hop_limit: { min: 0, max: 255 },
  set_tcp_mss: { min: 500, max: 1460 },
  limit_rate_count: { min: 1, max: 4294967295 },
} satisfies BridgeRanges;

const CAPS: BridgeRuleCaps = { ranges: RANGES, limit_rate_units: ["second", "minute", "hour", "day"] };
const CAPS_1_4: BridgeRuleCaps = { ranges: RANGES_1_4, limit_rate_units: [] };

function rule(fields: Partial<BridgeRule> = {}): BridgeRule {
  return {
    rule_number: "10",
    disabled: false,
    log: false,
    tcp_flags: [],
    tcp_flags_not: [],
    connection_mark: [],
    state: [],
    last_used: false,
    dscp: [],
    dscp_exclude: [],
    packet_length: [],
    packet_length_exclude: [],
    fragment_match_frag: false,
    fragment_match_non_frag: false,
    ipsec_match_ipsec_in: false,
    ipsec_match_ipsec_out: false,
    ipsec_match_none_in: false,
    ipsec_match_none_out: false,
    queue_options: [],
    ...fields,
  };
}

function draft(fields: Partial<BridgeRuleDraft> = {}): BridgeRuleDraft {
  return { ...ruleDraftFrom(null), ...fields };
}

function edit(original: BridgeRule, fields: Partial<BridgeRuleDraft>): BridgeBatchOperation[] {
  return buildRuleUpdateOps(original, { ...ruleDraftFrom(original), ...fields });
}

/** A valid 1.5 rule with every leaf the screen edits (one IP family, no VLAN). */
const FULL: Partial<BridgeRuleDraft> = {
  action: "queue",
  queue: "1-3",
  queue_options: ["bypass", "fanout"],
  description: "all leaves",
  disabled: true,
  log: true,
  log_options_level: "info",
  log_options_group: "5",
  log_options_queue_threshold: "10",
  log_options_snapshot_length: "100",
  last_used: true,
  source_mac: "00:11:22:33:44:55",
  source_mac_mask: "ff:ff:ff:00:00:00",
  source_address: "10.0.0.0/8",
  source_address_mask: "0.255.0.255",
  source_port: "80",
  source_group_ipv4_address: "SRC-A",
  source_group_ipv4_network: "SRC-N",
  source_group_mac: "SRC-M",
  destination_mac: "66:77:88:99:aa:bb",
  destination_mac_mask: "ff:ff:ff:ff:00:00",
  destination_address: "192.0.2.1",
  destination_address_mask: "255.255.255.0",
  destination_group_port: "WEB",
  destination_group_ipv4_network: "DST-N",
  inbound_interface: "br0",
  outbound_interface_group: "LAN",
  ethernet_type: "ipv4",
  packet_type: "host",
  state: ["established", "related"],
  connection_status_nat: "destination",
  mark: "!5-9",
  connection_mark: ["1", "2"],
  dscp: ["10", "20-30"],
  dscp_exclude: ["40"],
  packet_length: ["64-1500"],
  packet_length_exclude: ["9000"],
  ttl_eq: "64",
  ttl_gt: "1",
  ttl_lt: "200",
  fragment_match_non_frag: true,
  protocol: "tcp",
  tcp_mss: "1-1460",
  tcp_flags: ["syn", "ack"],
  tcp_flags_not: ["rst"],
  icmp_type_name: "echo-request",
  limit_rate: "10/second",
  limit_burst: "20",
  time_startdate: "2026-01-01",
  time_stopdate: "2026-12-31",
  time_starttime: "08:00",
  time_stoptime: "17:30:00",
  time_weekdays: "Monday,Tuesday",
  set_dscp: "46",
  set_mark: "7",
  set_connection_mark: "8",
  set_ttl: "32",
  set_tcp_mss: "1400",
};

describe("rule create", () => {
  it("sets every filled leaf on 1.5 with groups as type|name and flags without a value", () => {
    assert.deepEqual(buildRuleCreateOps(draft(FULL)), [
      { op: "set_rule" },
      { op: "set_rule_action", value: "queue" },
      { op: "set_rule_queue", value: "1-3" },
      { op: "set_rule_queue_options", value: "bypass" },
      { op: "set_rule_queue_options", value: "fanout" },
      { op: "set_rule_description", value: "all leaves" },
      { op: "set_rule_disable" },
      { op: "set_rule_log" },
      { op: "set_rule_log_options_level", value: "info" },
      { op: "set_rule_log_options_group", value: "5" },
      { op: "set_rule_log_options_queue_threshold", value: "10" },
      { op: "set_rule_log_options_snapshot_length", value: "100" },
      { op: "set_rule_last_used" },
      { op: "set_rule_source_mac", value: "00:11:22:33:44:55" },
      { op: "set_rule_source_mac_mask", value: "ff:ff:ff:00:00:00" },
      { op: "set_rule_source_address", value: "10.0.0.0/8" },
      { op: "set_rule_source_address_mask", value: "0.255.0.255" },
      { op: "set_rule_source_port", value: "80" },
      { op: "set_rule_source_group", value: "ipv4-address-group|SRC-A" },
      { op: "set_rule_source_group", value: "ipv4-network-group|SRC-N" },
      { op: "set_rule_source_group", value: "mac-group|SRC-M" },
      { op: "set_rule_destination_mac", value: "66:77:88:99:aa:bb" },
      { op: "set_rule_destination_mac_mask", value: "ff:ff:ff:ff:00:00" },
      { op: "set_rule_destination_address", value: "192.0.2.1" },
      { op: "set_rule_destination_address_mask", value: "255.255.255.0" },
      { op: "set_rule_destination_group", value: "ipv4-network-group|DST-N" },
      { op: "set_rule_destination_group", value: "port-group|WEB" },
      { op: "set_rule_inbound_interface_name", value: "br0" },
      { op: "set_rule_outbound_interface_group", value: "LAN" },
      { op: "set_rule_ethernet_type", value: "ipv4" },
      { op: "set_rule_packet_type", value: "host" },
      { op: "set_rule_state", value: "established" },
      { op: "set_rule_state", value: "related" },
      { op: "set_rule_connection_status_nat", value: "destination" },
      { op: "set_rule_mark", value: "!5-9" },
      { op: "set_rule_connection_mark", value: "1" },
      { op: "set_rule_connection_mark", value: "2" },
      { op: "set_rule_dscp", value: "10" },
      { op: "set_rule_dscp", value: "20-30" },
      { op: "set_rule_dscp_exclude", value: "40" },
      { op: "set_rule_packet_length", value: "64-1500" },
      { op: "set_rule_packet_length_exclude", value: "9000" },
      { op: "set_rule_ttl_eq", value: "64" },
      { op: "set_rule_ttl_gt", value: "1" },
      { op: "set_rule_ttl_lt", value: "200" },
      { op: "set_rule_fragment_match_non_frag" },
      { op: "set_rule_protocol", value: "tcp" },
      { op: "set_rule_tcp_mss", value: "1-1460" },
      { op: "set_rule_tcp_flag", value: "syn" },
      { op: "set_rule_tcp_flag", value: "ack" },
      { op: "set_rule_tcp_flag_not", value: "rst" },
      { op: "set_rule_icmp_type_name", value: "echo-request" },
      { op: "set_rule_limit_rate", value: "10/second" },
      { op: "set_rule_limit_burst", value: "20" },
      { op: "set_rule_time_startdate", value: "2026-01-01" },
      { op: "set_rule_time_stopdate", value: "2026-12-31" },
      { op: "set_rule_time_starttime", value: "08:00" },
      { op: "set_rule_time_stoptime", value: "17:30:00" },
      { op: "set_rule_time_weekdays", value: "Monday,Tuesday" },
      { op: "set_rule_set_dscp", value: "46" },
      { op: "set_rule_set_mark", value: "7" },
      { op: "set_rule_set_connection_mark", value: "8" },
      { op: "set_rule_set_ttl", value: "32" },
      { op: "set_rule_set_tcp_mss", value: "1400" },
    ]);
    assert.equal(bridgeRuleProblem(draft(FULL), CAPS, { ruleNumber: "100" }), null);
  });

  it("creates a 1.4 rule with only the leaves both labs have", () => {
    const fields = draft({
      action: "jump",
      jump_target: "LAN-IN",
      source_mac: " 00:11:22:33:44:55 ",
      vlan_id: "10",
      vlan_priority: "3",
      outbound_interface: "eth1",
      description: "  ",
    });
    assert.deepEqual(buildRuleCreateOps(fields), [
      { op: "set_rule" },
      { op: "set_rule_action", value: "jump" },
      { op: "set_rule_jump_target", value: "LAN-IN" },
      { op: "set_rule_source_mac", value: "00:11:22:33:44:55" },
      { op: "set_rule_vlan_id", value: "10" },
      { op: "set_rule_vlan_priority", value: "3" },
      { op: "set_rule_outbound_interface_name", value: "eth1" },
    ]);
  });
});

/** Field -> [set op, delete op of the leaf, delete op the emit sends when it was the container's only leaf]. */
const LEAF_OPS: Partial<Record<BridgeValueField, [string, string, string]>> = {
  description: ["set_rule_description", "delete_rule_description", "delete_rule_description"],
  jump_target: ["set_rule_jump_target", "delete_rule_jump_target", "delete_rule_jump_target"],
  queue: ["set_rule_queue", "delete_rule_queue", "delete_rule_queue"],
  protocol: ["set_rule_protocol", "delete_rule_protocol", "delete_rule_protocol"],
  ethernet_type: ["set_rule_ethernet_type", "delete_rule_ethernet_type", "delete_rule_ethernet_type"],
  packet_type: ["set_rule_packet_type", "delete_rule_packet_type", "delete_rule_packet_type"],
  mark: ["set_rule_mark", "delete_rule_mark", "delete_rule_mark"],
  source_mac: ["set_rule_source_mac", "delete_rule_source_mac", "delete_rule_source"],
  source_mac_mask: ["set_rule_source_mac_mask", "delete_rule_source_mac_mask", "delete_rule_source"],
  source_address: ["set_rule_source_address", "delete_rule_source_address", "delete_rule_source"],
  source_address_mask: ["set_rule_source_address_mask", "delete_rule_source_address_mask", "delete_rule_source"],
  source_port: ["set_rule_source_port", "delete_rule_source_port", "delete_rule_source"],
  destination_mac: ["set_rule_destination_mac", "delete_rule_destination_mac", "delete_rule_destination"],
  destination_mac_mask: ["set_rule_destination_mac_mask", "delete_rule_destination_mac_mask", "delete_rule_destination"],
  destination_address: ["set_rule_destination_address", "delete_rule_destination_address", "delete_rule_destination"],
  destination_address_mask: [
    "set_rule_destination_address_mask",
    "delete_rule_destination_address_mask",
    "delete_rule_destination",
  ],
  destination_port: ["set_rule_destination_port", "delete_rule_destination_port", "delete_rule_destination"],
  vlan_id: ["set_rule_vlan_id", "delete_rule_vlan_id", "delete_rule_vlan"],
  vlan_priority: ["set_rule_vlan_priority", "delete_rule_vlan_priority", "delete_rule_vlan"],
  vlan_ethernet_type: ["set_rule_vlan_ethernet_type", "delete_rule_vlan_ethernet_type", "delete_rule_vlan"],
  inbound_interface: ["set_rule_inbound_interface_name", "delete_rule_inbound_interface_name", "delete_rule_inbound_interface"],
  inbound_interface_group: [
    "set_rule_inbound_interface_group",
    "delete_rule_inbound_interface_group",
    "delete_rule_inbound_interface",
  ],
  outbound_interface: [
    "set_rule_outbound_interface_name",
    "delete_rule_outbound_interface_name",
    "delete_rule_outbound_interface",
  ],
  outbound_interface_group: [
    "set_rule_outbound_interface_group",
    "delete_rule_outbound_interface_group",
    "delete_rule_outbound_interface",
  ],
  log_options_level: ["set_rule_log_options_level", "delete_rule_log_options_level", "delete_rule_log_options"],
  log_options_group: ["set_rule_log_options_group", "delete_rule_log_options_group", "delete_rule_log_options"],
  log_options_queue_threshold: [
    "set_rule_log_options_queue_threshold",
    "delete_rule_log_options_queue_threshold",
    "delete_rule_log_options",
  ],
  log_options_snapshot_length: [
    "set_rule_log_options_snapshot_length",
    "delete_rule_log_options_snapshot_length",
    "delete_rule_log_options",
  ],
  icmp_type: ["set_rule_icmp_type", "delete_rule_icmp_type", "delete_rule_icmp"],
  icmp_code: ["set_rule_icmp_code", "delete_rule_icmp_code", "delete_rule_icmp"],
  icmp_type_name: ["set_rule_icmp_type_name", "delete_rule_icmp_type_name", "delete_rule_icmp"],
  icmpv6_type: ["set_rule_icmpv6_type", "delete_rule_icmpv6_type", "delete_rule_icmpv6"],
  icmpv6_code: ["set_rule_icmpv6_code", "delete_rule_icmpv6_code", "delete_rule_icmpv6"],
  icmpv6_type_name: ["set_rule_icmpv6_type_name", "delete_rule_icmpv6_type_name", "delete_rule_icmpv6"],
  tcp_mss: ["set_rule_tcp_mss", "delete_rule_tcp_mss", "delete_rule_tcp"],
  limit_rate: ["set_rule_limit_rate", "delete_rule_limit_rate", "delete_rule_limit"],
  limit_burst: ["set_rule_limit_burst", "delete_rule_limit_burst", "delete_rule_limit"],
  time_startdate: ["set_rule_time_startdate", "delete_rule_time_startdate", "delete_rule_time"],
  time_stopdate: ["set_rule_time_stopdate", "delete_rule_time_stopdate", "delete_rule_time"],
  time_starttime: ["set_rule_time_starttime", "delete_rule_time_starttime", "delete_rule_time"],
  time_stoptime: ["set_rule_time_stoptime", "delete_rule_time_stoptime", "delete_rule_time"],
  time_weekdays: ["set_rule_time_weekdays", "delete_rule_time_weekdays", "delete_rule_time"],
  connection_status_nat: [
    "set_rule_connection_status_nat",
    "delete_rule_connection_status_nat",
    "delete_rule_connection_status",
  ],
  ttl_eq: ["set_rule_ttl_eq", "delete_rule_ttl_eq", "delete_rule_ttl"],
  ttl_gt: ["set_rule_ttl_gt", "delete_rule_ttl_gt", "delete_rule_ttl"],
  ttl_lt: ["set_rule_ttl_lt", "delete_rule_ttl_lt", "delete_rule_ttl"],
  hop_limit_eq: ["set_rule_hop_limit_eq", "delete_rule_hop_limit_eq", "delete_rule_hop_limit"],
  hop_limit_gt: ["set_rule_hop_limit_gt", "delete_rule_hop_limit_gt", "delete_rule_hop_limit"],
  hop_limit_lt: ["set_rule_hop_limit_lt", "delete_rule_hop_limit_lt", "delete_rule_hop_limit"],
  set_dscp: ["set_rule_set_dscp", "delete_rule_set_dscp", "delete_rule_set"],
  set_mark: ["set_rule_set_mark", "delete_rule_set_mark", "delete_rule_set"],
  set_connection_mark: ["set_rule_set_connection_mark", "delete_rule_set_connection_mark", "delete_rule_set"],
  set_ttl: ["set_rule_set_ttl", "delete_rule_set_ttl", "delete_rule_set"],
  set_hop_limit: ["set_rule_set_hop_limit", "delete_rule_set_hop_limit", "delete_rule_set"],
  set_tcp_mss: ["set_rule_set_tcp_mss", "delete_rule_set_tcp_mss", "delete_rule_set"],
};

/** Two leaves per container (by its delete op): the one that is not the cleared field keeps it alive. */
const SIBLINGS: Record<string, [Partial<BridgeRule>, Partial<BridgeRule>]> = {
  delete_rule_source: [{ source_port: "22" }, { source_mac: "aa" }],
  delete_rule_destination: [{ destination_port: "22" }, { destination_mac: "aa" }],
  delete_rule_vlan: [{ vlan_priority: "1" }, { vlan_id: "1" }],
  delete_rule_inbound_interface: [{ inbound_interface_group: "G" }, { inbound_interface: "eth0" }],
  delete_rule_outbound_interface: [{ outbound_interface_group: "G" }, { outbound_interface: "eth0" }],
  delete_rule_log_options: [{ log_options_level: "debug" }, { log_options_group: "1" }],
  delete_rule_icmp: [{ icmp_code: "9" }, { icmp_type: "9" }],
  delete_rule_icmpv6: [{ icmpv6_code: "9" }, { icmpv6_type: "9" }],
  delete_rule_tcp: [{ tcp_flags: ["syn"] }, { tcp_flags: ["syn"] }],
  delete_rule_limit: [{ limit_burst: "9" }, { limit_rate: "1/second" }],
  delete_rule_time: [{ time_weekdays: "Sunday" }, { time_startdate: "2026-01-01" }],
  delete_rule_ttl: [{ ttl_gt: "9" }, { ttl_eq: "9" }],
  delete_rule_hop_limit: [{ hop_limit_gt: "9" }, { hop_limit_eq: "9" }],
  delete_rule_set: [{ set_ttl: "9" }, { set_mark: "9" }],
};

function siblingOf(field: string, emptyOp: string): Partial<BridgeRule> {
  const pair = SIBLINGS[emptyOp];
  if (!pair) return {};
  return field in pair[0] ? pair[1] : pair[0];
}

describe("rule update: single leaves", () => {
  it("sends nothing for an untouched, padded or blank-only edit", () => {
    const loaded = rule({ action: "accept", description: "d", source_mac: "aa", state: ["new"] });
    assert.deepEqual(buildRuleUpdateOps(loaded, ruleDraftFrom(loaded)), []);
    assert.deepEqual(
      edit(loaded, { action: " accept ", description: "d  ", source_mac: " aa", state: [" new ", "", "new"] }),
      [],
    );
  });

  for (const [field, [setOp, deleteOp, emptyOp]] of Object.entries(LEAF_OPS)) {
    it(`${field}: a change is one set, a clear its delete or the emptied container's`, () => {
      const loaded = rule({ action: "accept", [field]: "1" });
      assert.deepEqual(edit(loaded, { [field]: " 2 " }), [{ op: setOp, value: "2" }]);
      assert.deepEqual(edit(loaded, { [field]: "" }), [{ op: emptyOp }]);
      const sibling = siblingOf(field, emptyOp);
      if (emptyOp !== deleteOp && emptyOp !== "delete_rule_connection_status") {
        assert.notDeepEqual(sibling, {});
        const withSibling = rule({ action: "accept", [field]: "1", ...sibling });
        assert.deepEqual(edit(withSibling, { [field]: "" }), [{ op: deleteOp }]);
      }
    });
  }

  it("changes the action with one set and never deletes it", () => {
    assert.deepEqual(edit(rule({ action: "accept" }), { action: "drop" }), [
      { op: "set_rule_action", value: "drop" },
    ]);
    assert.deepEqual(edit(rule({ action: "accept" }), { action: " " }), []);
  });

  it("sets and deletes presence flags without a value", () => {
    const loaded = rule({ action: "accept", disabled: true, log: false, last_used: true });
    assert.deepEqual(edit(loaded, { disabled: false, log: true, last_used: false }), [
      { op: "delete_rule_disable" },
      { op: "set_rule_log" },
      { op: "delete_rule_last_used" },
    ]);
  });
});

describe("rule update: multi leaves", () => {
  it("sets each added value and deletes each removed one; the last removed value is its own delete", () => {
    const loaded = rule({
      action: "queue",
      queue: "1",
      dscp: ["10", "20"],
      connection_mark: ["1"],
      state: ["new"],
      queue_options: ["bypass"],
      packet_length: ["100"],
      packet_length_exclude: ["200"],
      dscp_exclude: ["5"],
    });
    assert.deepEqual(
      edit(loaded, {
        dscp: ["20", "30"],
        connection_mark: [],
        state: ["new", "established"],
        queue_options: [],
        packet_length: ["100", "300"],
        packet_length_exclude: [],
        dscp_exclude: ["5"],
      }),
      [
        { op: "delete_rule_queue_options", value: "bypass" },
        { op: "set_rule_state", value: "established" },
        { op: "delete_rule_connection_mark", value: "1" },
        { op: "delete_rule_dscp", value: "10" },
        { op: "set_rule_dscp", value: "30" },
        { op: "set_rule_packet_length", value: "300" },
        { op: "delete_rule_packet_length_exclude", value: "200" },
      ],
    );
  });

  it("diffs tcp flags by name", () => {
    const loaded = rule({ action: "accept", protocol: "tcp", tcp_flags: ["syn", "ack"], tcp_flags_not: ["fin"] });
    assert.deepEqual(edit(loaded, { tcp_flags: ["syn", "psh"], tcp_flags_not: [" fin "] }), [
      { op: "delete_rule_tcp_flag", value: "ack" },
      { op: "set_rule_tcp_flag", value: "psh" },
    ]);
  });
});

describe("rule update: emptied containers", () => {
  it("deletes source when its only MAC is cleared, the MAC leaf when an address stays", () => {
    assert.deepEqual(edit(rule({ action: "accept", source_mac: "aa" }), { source_mac: "" }), [
      { op: "delete_rule_source" },
    ]);
    assert.deepEqual(
      edit(rule({ action: "accept", source_mac: "aa", source_address: "10.0.0.1" }), { source_mac: "" }),
      [{ op: "delete_rule_source_mac" }],
    );
  });

  it("keeps a container a hidden (other version or chain) leaf still holds", () => {
    // A 1.5 rule saved from a screen that shows only the MAC: the loaded mask keeps `source` alive.
    const loaded = rule({ action: "accept", source_mac: "aa", source_mac_mask: "ff", destination_address: "10.0.0.1" });
    assert.deepEqual(edit(loaded, { source_mac: "" }), [{ op: "delete_rule_source_mac" }]);
    const groups = rule({ action: "accept", source_group_mac: "M", source_group_port: "P" });
    assert.deepEqual(edit(groups, { source_group_mac: "" }), [
      { op: "delete_rule_source_group", value: "mac-group" },
    ]);
  });

  it("deletes the group node when the last group type is cleared while the address stays", () => {
    const loaded = rule({ action: "accept", source_address: "10.0.0.1", source_group_ipv4_network: "N" });
    assert.deepEqual(edit(loaded, { source_group_ipv4_network: "" }), [{ op: "delete_rule_source_groups" }]);
    const only = rule({ action: "accept", destination_group_ipv6_address: "A6" });
    assert.deepEqual(edit(only, { destination_group_ipv6_address: "" }), [{ op: "delete_rule_destination" }]);
  });

  it("deletes tcp flags, tcp flags not, or tcp by what is left", () => {
    const flagsOnly = rule({ action: "accept", protocol: "tcp", tcp_flags: ["syn"] });
    assert.deepEqual(edit(flagsOnly, { tcp_flags: [] }), [{ op: "delete_rule_tcp" }]);
    const withMss = rule({ action: "accept", protocol: "tcp", tcp_flags: ["syn"], tcp_mss: "1-500" });
    assert.deepEqual(edit(withMss, { tcp_flags: [] }), [{ op: "delete_rule_tcp_flags" }]);
    const withNot = rule({ action: "accept", protocol: "tcp", tcp_flags: ["syn"], tcp_flags_not: ["ack"] });
    assert.deepEqual(edit(withNot, { tcp_flags_not: [] }), [{ op: "delete_rule_tcp_flags_not" }]);
    assert.deepEqual(edit(withNot, { tcp_flags: [] }), [{ op: "delete_rule_tcp_flag", value: "syn" }]);
    assert.deepEqual(edit(withNot, { tcp_flags: [], tcp_flags_not: [] }), [{ op: "delete_rule_tcp" }]);
    const notOnlyWithMss = rule({ action: "accept", protocol: "tcp", tcp_flags_not: ["ack"], tcp_mss: "9" });
    assert.deepEqual(edit(notOnlyWithMss, { tcp_flags_not: [] }), [{ op: "delete_rule_tcp_flags" }]);
  });

  it("deletes each emptied container once, even when every leaf in it is cleared", () => {
    const loaded = rule({
      action: "accept",
      log: true,
      log_options_level: "info",
      log_options_group: "1",
      vlan_id: "10",
      vlan_priority: "1",
      inbound_interface: "eth0",
      time_starttime: "08:00",
      time_weekdays: "Monday",
      limit_rate: "1/second",
      limit_burst: "5",
      set_mark: "1",
      set_dscp: "2",
      ttl_eq: "1",
      hop_limit_lt: "2",
      fragment_match_frag: true,
      connection_status_nat: "source",
      icmp_type: "8",
      icmp_code: "0",
    });
    assert.deepEqual(
      edit(loaded, {
        log_options_level: "",
        log_options_group: "",
        vlan_id: "",
        vlan_priority: "",
        inbound_interface: "",
        time_starttime: "",
        time_weekdays: "",
        limit_rate: "",
        limit_burst: "",
        set_mark: "",
        set_dscp: "",
        ttl_eq: "",
        hop_limit_lt: "",
        fragment_match_frag: false,
        connection_status_nat: "",
        icmp_type: "",
        icmp_code: "",
      }),
      [
        { op: "delete_rule_log_options" },
        { op: "delete_rule_vlan" },
        { op: "delete_rule_inbound_interface" },
        { op: "delete_rule_connection_status" },
        { op: "delete_rule_ttl" },
        { op: "delete_rule_hop_limit" },
        { op: "delete_rule_fragment" },
        { op: "delete_rule_icmp" },
        { op: "delete_rule_limit" },
        { op: "delete_rule_time" },
        { op: "delete_rule_set" },
      ],
    );
  });

  it("switches the fragment match inside the node", () => {
    const loaded = rule({ action: "accept", fragment_match_frag: true });
    assert.deepEqual(edit(loaded, { fragment_match_frag: false, fragment_match_non_frag: true }), [
      { op: "delete_rule_fragment_match_frag" },
      { op: "set_rule_fragment_match_non_frag" },
    ]);
  });

  it("never sends ipsec matches: a loaded one stays and keeps its node", () => {
    const loaded = rule({ action: "accept", ipsec_match_ipsec_in: true, log: true });
    assert.deepEqual(edit(loaded, { ipsec_match_ipsec_in: false, log: false }), [{ op: "delete_rule_log" }]);
    const created = buildRuleCreateOps(draft({ action: "accept", ipsec_match_none_out: true }));
    assert.deepEqual(created, [{ op: "set_rule" }, { op: "set_rule_action", value: "accept" }]);
  });
});

describe("rule update: groups", () => {
  it("sets, changes and clears one group type per side", () => {
    const loaded = rule({ action: "accept", source_group_mac: "M1", destination_group_port: "P", protocol: "tcp" });
    assert.deepEqual(
      edit(loaded, {
        source_group_mac: "M2",
        source_group_ipv6_network: " N6 ",
        destination_group_port: "",
        destination_port: "443",
      }),
      [
        { op: "set_rule_source_group", value: "ipv6-network-group|N6" },
        { op: "set_rule_source_group", value: "mac-group|M2" },
        { op: "set_rule_destination_port", value: "443" },
        { op: "delete_rule_destination_groups" },
      ],
    );
  });

  it("maps the firewall groups config onto group types", () => {
    const config = {
      address_groups: [{ name: "A4" }],
      network_groups: [{ name: "N4" }],
      ipv6_address_groups: [{ name: "A6" }],
      ipv6_network_groups: [{ name: "N6" }],
      mac_groups: [{ name: "M" }],
      port_groups: [{ name: "P" }],
    } as unknown as GroupsConfigResponse;
    assert.deepEqual(groupNamesByType(config), {
      "ipv4-address-group": ["A4"],
      "ipv4-network-group": ["N4"],
      "ipv6-address-group": ["A6"],
      "ipv6-network-group": ["N6"],
      "mac-group": ["M"],
      "port-group": ["P"],
    });
  });
});

describe("rule draft", () => {
  it("loads every leaf and normalizes padded and blank values", () => {
    const loaded = rule({ action: "accept", dscp: ["1"], ipsec_match_ipsec_in: true });
    const fields = ruleDraftFrom(loaded);
    assert.equal(Object.keys(fields).length, VALUE_FIELDS.length + LIST_FIELDS.length + FLAG_FIELDS.length);
    assert.equal(fields.ipsec_match_ipsec_in, true);
    const normalized = normalizeRuleDraft({ ...fields, description: "  x ", dscp: [" 1 ", "", "1", "2"] });
    assert.equal(normalized.description, "x");
    assert.deepEqual(normalized.dscp, ["1", "2"]);
  });

  it("treats a bare ! (negate with no address) as empty in the check and the emit", () => {
    assert.equal(normalizeRuleDraft(draft({ source_address: " ! " })).source_address, "");
    assert.equal(bridgeRuleProblem(draft({ action: "accept", source_address: "!" }), CAPS), null);
    assert.deepEqual(buildRuleCreateOps(draft({ action: "accept", destination_address: "!" })), [
      { op: "set_rule" },
      { op: "set_rule_action", value: "accept" },
    ]);
    const loaded = rule({ action: "accept", source_address: "!10.0.0.1" });
    assert.deepEqual(edit(loaded, { source_address: "!" }), [{ op: "delete_rule_source" }]);
  });

  it("keeps a description of exactly ! (free text, not a negation)", () => {
    assert.equal(normalizeRuleDraft(draft({ description: " ! " })).description, "!");
    assert.deepEqual(buildRuleCreateOps(draft({ action: "accept", description: "!" })), [
      { op: "set_rule" },
      { op: "set_rule_action", value: "accept" },
      { op: "set_rule_description", value: "!" },
    ]);
  });

  it("merges text typed in an add box but never added", () => {
    const fields = withDrafts(draft({ dscp: ["1"] }), { dscp: " 2 ", connection_mark: "  ", state: "1" });
    assert.deepEqual(fields.dscp, ["1", "2"]);
    assert.deepEqual(fields.connection_mark, []);
    assert.deepEqual(withDrafts(draft({ dscp: ["1"] }), { dscp: "1" }).dscp, ["1"]);
  });
});

describe("bridgeRuleProblem", () => {
  const ok = (fields: Partial<BridgeRuleDraft>) => draft({ action: "accept", ...fields });
  const key = (fields: Partial<BridgeRuleDraft>) => bridgeRuleProblem(ok(fields), CAPS)?.problem ?? null;

  it("requires an action", () => {
    assert.equal(bridgeRuleProblem(draft({ action: " " }), CAPS)?.problem, "actionRequired");
    assert.equal(key({}), null);
  });

  it("pairs action jump with a jump target", () => {
    assert.equal(key({ action: "jump" }), "jumpTargetRequired");
    assert.equal(key({ jump_target: "LAN" }), "jumpTargetWithoutJump");
    assert.equal(key({ action: "jump", jump_target: "LAN" }), null);
  });

  it("needs action queue for queue and queue-options, and a queue range for fanout", () => {
    assert.equal(key({ queue: "1" }), "queueNeedsAction");
    assert.equal(key({ queue_options: ["bypass"] }), "queueNeedsAction");
    assert.equal(key({ action: "queue", queue_options: ["fanout"], queue: "1" }), "fanoutNeedsRange");
    assert.equal(key({ action: "queue", queue_options: ["fanout"], queue: "1-2" }), null);
  });

  it("needs log for log-options", () => {
    assert.equal(key({ log_options_snapshot_length: "1" }), "logOptionsNeedLog");
    assert.equal(key({ log: true, log_options_snapshot_length: "1" }), null);
  });

  it("needs the MAC address on the side of a MAC mask, not an address for an address mask", () => {
    assert.equal(key({ destination_mac_mask: "ff:ff:ff:00:00:00" }), "macMaskNeedsMac");
    assert.equal(key({ source_address_mask: "0.0.0.255" }), null);
  });

  it("needs a port protocol for a port or port group, and one of them per side", () => {
    assert.equal(key({ source_port: "80" }), "portNeedsProtocol");
    assert.equal(key({ destination_group_port: "P", protocol: "icmp" }), "portNeedsProtocol");
    assert.equal(key({ source_port: "80", protocol: "tcp_udp" }), null);
    assert.equal(key({ source_port: "80", source_group_port: "P", protocol: "tcp" }), "portAndPortGroup");
    assert.deepEqual(bridgeRuleProblem(ok({ source_port: "80" }), CAPS)?.lists, { protocols: ["tcp", "udp", "tcp_udp"] });
  });

  it("needs protocol tcp for tcp flags", () => {
    assert.equal(key({ tcp_flags_not: ["syn"], protocol: "udp" }), "tcpFlagsNeedTcp");
    assert.equal(key({ tcp_flags: ["syn"], protocol: "tcp" }), null);
  });

  it("rejects both fragment matches", () => {
    assert.equal(key({ fragment_match_frag: true, fragment_match_non_frag: true }), "fragmentExclusive");
  });

  it("rejects mixing IP families, arp with IP, and icmp with icmpv6", () => {
    assert.equal(key({ source_address: "10.0.0.1", destination_address: "2001:db8::1" }), "familyIpv4Ipv6");
    assert.equal(key({ ttl_eq: "1", hop_limit_eq: "1" }), "familyIpv4Ipv6");
    assert.equal(key({ dscp: ["1"], ethernet_type: "ipv6" }), "familyIpv4Ipv6");
    assert.equal(key({ set_dscp: "1", source_group_ipv6_network: "N6" }), "familyIpv4Ipv6");
    assert.equal(key({ source_address_mask: "::ff", set_ttl: "1" }), "familyIpv4Ipv6");
    assert.equal(key({ ethernet_type: "arp", packet_length: ["100"] }), "familyArp");
    assert.equal(key({ icmp_type_name: "echo-request", icmpv6_code: "0" }), "familyIcmp");
    assert.equal(key({ set_mark: "1", set_connection_mark: "1", mark: "1", connection_mark: ["1"], ttl_eq: "1" }), null);
  });

  it("rejects VLAN matches beside IP matches", () => {
    assert.equal(key({ vlan_id: "10", source_address: "10.0.0.1" }), "vlanConflict");
    assert.equal(key({ vlan_priority: "1", icmpv6_type: "1" }), "vlanConflict");
    assert.equal(key({ vlan_ethernet_type: "arp", ethernet_type: "ipv4" }), "vlanConflict");
    assert.equal(key({ vlan_id: "10", packet_length_exclude: ["9"] }), "vlanConflict");
    assert.equal(
      key({ vlan_id: "10", ethernet_type: "802.1q", protocol: "tcp", source_mac: "00:11:22:33:44:55", set_dscp: "1", state: ["new"] }),
      null,
    );
  });

  it("rejects an interface name and group on one side", () => {
    assert.equal(key({ outbound_interface: "eth0", outbound_interface_group: "G" }), "interfaceNameAndGroup");
    assert.equal(key({ inbound_interface: "eth0", outbound_interface_group: "G" }), null);
  });

  it("checks value ranges with keyed bounds, never a delete of bad text", () => {
    assert.deepEqual(bridgeRuleProblem(ok({ vlan_id: "4096" }), CAPS), { problem: "rangeOrSpan", params: { value: "4096", min: 0, max: 4095 }, field: "vlan_id" });
    assert.deepEqual(bridgeRuleProblem(ok({ set_tcp_mss: "64e" }), CAPS), { problem: "range", params: { value: "64e", min: 500, max: 1460 }, field: "set_tcp_mss" });
    assert.equal(bridgeRuleProblem(ok({ dscp: ["1", "64"] }), CAPS)?.params?.value, "64");
    assert.equal(key({ log: true, log_options_snapshot_length: "9001" }), "range");
    assert.equal(key({ limit_burst: "4294967295" }), null);
    assert.equal(key({ set_mark: "0" }), "range");
    assert.equal(key({ mark: "!1-2" }), null);
    assert.equal(key({ connection_mark: ["!1"] }), "range");
    assert.equal(key({ ttl_eq: "1-2" }), "range");
    assert.equal(key({ limit_rate: "10/week" }), "limitRateFormat");
    assert.deepEqual(bridgeRuleProblem(ok({ limit_rate: "0/second" }), CAPS)?.params, { value: "0/second", min: 1, max: 4294967295 });
    assert.equal(key({ time_startdate: "2026-13-01" }), "dateFormat");
    assert.equal(key({ time_stoptime: "24:00" }), "timeFormat");
    assert.equal(key({ description: "é".repeat(128) }), "descriptionTooLong");
    assert.equal(key({ description: "e".repeat(255) }), null);
    assert.equal(bridgeRuleProblem(ok({}), CAPS, { ruleNumber: "1000000" })?.field, "rule_number");
    assert.equal(rangedValueValid("queue", "65535", RANGES.queue), true);
    assert.equal(rangedValueValid("queue", "１", RANGES.queue), false);
  });

  it("follows the served bounds", () => {
    const served: BridgeRuleCaps = {
      ...CAPS,
      ranges: { ...RANGES, vlan_id: { min: 5, max: 6 }, rule_number: { min: 1, max: 9 }, limit_rate_count: { min: 1, max: 2 } },
    };
    assert.deepEqual(bridgeRuleProblem(ok({ vlan_id: "7" }), served)?.params, { value: "7", min: 5, max: 6 });
    assert.deepEqual(bridgeRuleProblem(ok({}), served, { ruleNumber: "10" })?.params, { max: 9 });
    assert.equal(bridgeRuleProblem(ok({ limit_rate: "3/day" }), served)?.problem, "limitRateFormat");
  });

  it("takes the served limit rate units only", () => {
    const weekly: BridgeRuleCaps = { ...CAPS, limit_rate_units: ["week"] };
    assert.equal(bridgeRuleProblem(ok({ limit_rate: "3/week" }), weekly), null);
    assert.equal(bridgeRuleProblem(ok({ limit_rate: "3/day" }), weekly)?.problem, "limitRateFormat");
  });

  it("checks every served leaf", () => {
    for (const field of Object.keys(RANGES)) {
      if (field === "rule_number" || field === "limit_rate_count") continue;
      const list = (LIST_FIELDS as readonly string[]).includes(field);
      assert.match(key({ [field]: list ? ["x"] : "x" }) ?? "", /^range/, field);
    }
  });

  it("has a control for a leaf 1.4 lacks only behind its feature flag, and still checks the shared leaves there", () => {
    const modal = readFileSync("src/components/firewall/BridgeRuleModal.tsx", "utf8");
    const newer = Object.keys(RANGES).filter((field) => !(field in RANGES_1_4) && field !== "limit_rate_count");
    for (const field of newer.filter((name) => !name.startsWith("set_"))) {
      const at = modal.search(new RegExp(`(?:ranged|multi)Field\\("${field}"`));
      const guard = [...modal.slice(0, at).matchAll(/show\.(\w+) && /g)].at(-1)?.[1] ?? "";
      assert.match(modal, new RegExp(`\\n    ${guard}: has\\("`), field);
      assert.ok(at > 0 && !["groups", "description"].includes(guard), field);
    }
    assert.match(modal, /\{show\.limit && \([\s\S]*id="bridge-limit_rate"/);
    assert.match(modal, /\.filter\(\(field\) => has\("packet_modifications"\) && on\(field\)\);/);
    assert.equal(bridgeRuleProblem(ok({ vlan_id: "4095" }), CAPS_1_4), null);
    assert.equal(bridgeRuleProblem(ok({ vlan_id: "4096" }), CAPS_1_4)?.problem, "rangeOrSpan");
  });

  it("refuses a span that runs backwards, which only the commit refuses", () => {
    assert.equal(rangedValueValid("vlan_id", "9-5", RANGES.vlan_id), false);
    assert.equal(rangedValueValid("vlan_id", "5-9", RANGES.vlan_id), true);
    assert.equal(rangedValueValid("vlan_id", "5-5", RANGES.vlan_id), true);
    for (const bad of ["5-", "-5", "", " 5", "1-2-3"]) assert.equal(rangedValueValid("vlan_id", bad, RANGES.vlan_id), false, bad);
    assert.equal(key({ action: "queue", queue: "9-5" }), "rangeOrSpan");
  });

  it("checks the free-text leaves of both sides against the lab validators", () => {
    const cases: [string, string, string[], string[]][] = [
      ["mac", "macFormat", ["00:11:22:33:44:55", "!00:11:22:33:44:55"], ["00-11-22-33-44-55", "00:11"]],
      [
        "address",
        "addressFormat",
        ["10.0.0.1", "!10.0.0.1", "10.0.0.0/24", "10.0.0.1-10.0.0.9", "2001:db8::1", "2001:db8::1/64", "!2001:db8::/64", "2001:db8::1-2001:db8::9"],
        ["host.example", "10.0.0.9-10.0.0.1", "10.0.0.0/33", "2001:db8::/129", "2001:db8::/064", "2001:db8::/", "2001:db8::9-2001:db8::1"],
      ],
      ["address_mask", "addressMaskFormat", ["0.0.0.255", "::ff"], ["2001:db8::/64", "10.0.0.0/8", "!0.0.0.255"]],
      ["port", "portFormat", ["80", "!80,http", "80-90"], ["90-80", "80, 443", "70000", "0"]],
    ];
    for (const side of ["source", "destination"] as const) {
      for (const [leaf, problem, good, bad] of cases) {
        const field = `${side}_${leaf}`;
        const check = (value: string) => bridgeRuleProblem(ok({ protocol: "tcp", [field]: value }), CAPS);
        for (const value of good) assert.equal(check(value), null, `${field} ${value}`);
        for (const value of bad) assert.deepEqual(check(value), { problem: problem, params: { value }, field }, `${field} ${value}`);
      }
    }
    assert.equal(key({ source_mac: "00:11:22:33:44:55", source_mac_mask: "ff" }), "macFormat");
    // The mask leaf has no `!`.
    assert.equal(key({ source_mac: "00:11:22:33:44:55", source_mac_mask: "ff:ff:ff:00:00:00" }), null);
    assert.equal(key({ source_mac: "00:11:22:33:44:55", source_mac_mask: "!ff:ff:ff:00:00:00" }), "macFormat");
  });

  it("does not check a stored text leaf again, so it never blocks another edit", () => {
    const loaded = rule({ action: "accept", source_address: "host.example" });
    const kept = ruleDraftFrom(loaded);
    assert.equal(bridgeRuleProblem(kept, CAPS, { original: loaded }), null);
    assert.equal(bridgeRuleProblem({ ...kept, source_address: "other.example" }, CAPS, { original: loaded })?.problem, "addressFormat");
  });

  it("does not check a stored number, date or rate again", () => {
    const stored = { mark: "010", dscp: ["07"], limit_rate: "05/second", time_startdate: "2026-02-30" };
    const original = rule({ action: "accept", ...stored });
    assert.equal(bridgeRuleProblem({ ...ruleDraftFrom(original), description: "changed" }, CAPS, { original }), null);
    for (const [field, value] of Object.entries(stored)) {
      assert.equal(bridgeRuleProblem(draft({ action: "accept", [field]: value }), CAPS)?.field, field);
    }
  });

  it("does not check a stored description again when something else changes", () => {
    const long = "x".repeat(256);
    const loadedRule = rule({ action: "accept", description: long });
    assert.equal(bridgeRuleProblem({ ...ruleDraftFrom(loadedRule), action: "drop" }, CAPS, { original: loadedRule }), null);
    assert.equal(
      bridgeRuleProblem({ ...ruleDraftFrom(loadedRule), description: `${long}y` }, CAPS, { original: loadedRule })?.problem,
      "descriptionTooLong",
    );
    const chain = { name: "LAN-IN", description: long } as BridgeChain;
    assert.equal(bridgeChainProblem("LAN-IN", chain, { ...chainDraftFrom(chain), default_log: true }), null);
    assert.equal(
      bridgeChainProblem("LAN-IN", chain, { ...chainDraftFrom(chain), description: `${long}y` })?.problem,
      "descriptionTooLong",
    );
  });

  it("refuses a quote or a second line in a description", () => {
    assert.deepEqual(bridgeRuleProblem(ok({ description: 'a"b' }), CAPS), { problem: "descriptionQuote", params: { character: '"' }, field: "description" });
    assert.equal(key({ description: "a\nb" }), "descriptionMultiline");
    assert.equal(bridgeChainProblem("LAN-IN", null, { ...chainDraftFrom(null), description: "it's" })?.problem, "descriptionQuote");
  });

  it("does not delete a configured leaf whose box holds unparsable text", () => {
    const loaded = rule({ action: "accept", set_tcp_mss: "1400" });
    const typed = { ...ruleDraftFrom(loaded), set_tcp_mss: "64e" };
    assert.equal(bridgeRuleProblem(typed, CAPS)?.problem, "range");
  });
});

describe("chains", () => {
  const named: BridgeChain = {
    name: "LAN-IN",
    default_action: "jump",
    default_jump_target: "OTHER",
    default_log: false,
    description: null,
    rules: [],
    rule_count: 0,
  };

  it("pairs default-action jump with a target on named chains", () => {
    assert.equal(
      bridgeChainProblem("LAN-IN", named, { ...chainDraftFrom(named), default_jump_target: " " })?.problem,
      "defaultJumpTargetRequired",
    );
    assert.equal(bridgeChainProblem("LAN-IN", named, chainDraftFrom(named)), null);
    assert.equal(
      bridgeChainProblem("forward", null, { ...chainDraftFrom(null), description: "é".repeat(200) })?.problem,
      "descriptionTooLong",
    );
  });

  it("deletes the target in the same batch when switching away from jump", () => {
    assert.deepEqual(buildChainUpdateOps("LAN-IN", named, { ...chainDraftFrom(named), default_action: "drop" }), [
      { op: "set_chain_default_action", value: "drop" },
      { op: "delete_chain_default_jump_target" },
    ]);
    assert.deepEqual(buildChainUpdateOps("LAN-IN", named, { ...chainDraftFrom(named), default_action: "" }), [
      { op: "delete_chain_default_action" },
      { op: "delete_chain_default_jump_target" },
    ]);
    assert.deepEqual(
      buildChainUpdateOps("LAN-IN", named, { ...chainDraftFrom(named), default_jump_target: "THIRD" }),
      [{ op: "set_chain_default_jump_target", value: "THIRD" }],
    );
  });

  it("updates default log and description and sends nothing unchanged", () => {
    const forward: BridgeChain = { ...named, name: "forward", default_action: "drop", default_jump_target: null };
    assert.deepEqual(buildChainUpdateOps("forward", forward, chainDraftFrom(forward)), []);
    assert.deepEqual(
      buildChainUpdateOps("forward", forward, { ...chainDraftFrom(forward), default_log: true, description: " d " }),
      [{ op: "set_chain_default_log" }, { op: "set_chain_description", value: "d" }],
    );
    assert.deepEqual(
      buildChainUpdateOps("forward", { ...forward, default_log: true, description: "d" }, chainDraftFrom(forward)),
      [{ op: "delete_chain_default_log" }, { op: "delete_chain_description" }],
    );
    // A base chain never carries a jump target.
    assert.deepEqual(
      buildChainUpdateOps("forward", forward, { ...chainDraftFrom(forward), default_jump_target: "X" }),
      [],
    );
  });

  it("creates a named chain with set_chain first", () => {
    assert.deepEqual(
      buildChainCreateOps("WAN", { default_action: "jump", default_jump_target: "LAN-IN", default_log: false, description: "w" }),
      [
        { op: "set_chain" },
        { op: "set_chain_default_action", value: "jump" },
        { op: "set_chain_default_jump_target", value: "LAN-IN" },
        { op: "set_chain_description", value: "w" },
      ],
    );
  });

  it("checks a new chain name against the lab name validator", () => {
    assert.equal(chainNameProblem(" ", [])?.problem, "nameRequired");
    assert.equal(chainNameProblem("-abc", [])?.problem, "nameInvalid");
    assert.equal(chainNameProblem("a b", [])?.problem, "nameInvalid");
    assert.equal(chainNameProblem("1abc", []), null);
    assert.equal(chainNameProblem("lan.in_2-x", []), null);
    assert.equal(chainNameProblem("a".repeat(64), []), null);
    assert.equal(chainNameProblem("forward", [])?.problem, "nameReserved");
    assert.equal(chainNameProblem("Forward", []), null);
    assert.deepEqual(chainNameProblem(" LAN-IN ", ["LAN-IN"]), {
      problem: "alreadyConfigured",
      params: { name: "LAN-IN" },
    });
    assert.equal(chainNameProblem("lan-in", ["LAN-IN"]), null);
  });

  it("reads the excluded rule paths of base and named chains", () => {
    const caps = {
      chain_excluded_rule_nodes: { forward: [], input: ["outbound-interface", "set"], name: ["set"] },
    } as unknown as BridgeCapabilities;
    assert.deepEqual(excludedRuleNodes(caps, "input"), ["outbound-interface", "set"]);
    assert.deepEqual(excludedRuleNodes(caps, "LAN-IN"), ["set"]);
    assert.deepEqual(excludedRuleNodes(caps, "constructor"), ["set"]);
    assert.equal(isNamedChain("prerouting"), false);
  });

  it("matches an excluded path against each field's own CLI path", () => {
    assert.equal(fieldExcluded(PREROUTING, "set_connection_mark"), true);
    assert.equal(fieldExcluded(PREROUTING, "set_dscp"), false);
    assert.equal(fieldExcluded(PREROUTING, "connection_mark"), true);
    assert.equal(fieldExcluded(PREROUTING, "connection_status_nat"), true);
    assert.equal(fieldExcluded(PREROUTING, "outbound_interface"), true);
    assert.equal(fieldExcluded(PREROUTING, "outbound_interface_group"), true);
    assert.equal(fieldExcluded(PREROUTING, "inbound_interface"), false);
    assert.equal(fieldExcluded(PREROUTING, "mark"), false);
    assert.equal(fieldExcluded(["set"], "set_tcp_mss"), true);
    assert.equal(fieldExcluded(["source mac-address"], "source_mac"), true);
    assert.equal(fieldExcluded(["source mac-address"], "source_mac_mask"), false);
    assert.equal(fieldExcluded(["tcp flags"], "tcp_flags_not"), true);
    assert.equal(fieldExcluded(["tcp flags"], "tcp_mss"), false);
  });
});

/** Prerouting's missing rule paths on 1.5 (capabilities.chain_excluded_rule_nodes). */
const PREROUTING = ["connection-mark", "connection-status", "outbound-interface", "set connection-mark", "state"];

describe("chain exclusions", () => {
  it("prerouting never emits set connection-mark but still emits set dscp", () => {
    const fields = draft({ action: "accept", set_connection_mark: "5", set_dscp: "10", state: ["new"] });
    assert.deepEqual(buildRuleCreateOps(fields, PREROUTING), [
      { op: "set_rule" },
      { op: "set_rule_action", value: "accept" },
      { op: "set_rule_set_dscp", value: "10" },
    ]);
    const loaded = rule({ action: "accept", set_dscp: "10" });
    assert.deepEqual(edit(loaded, { set_connection_mark: "5" }), [
      { op: "set_rule_set_connection_mark", value: "5" },
    ]);
    assert.deepEqual(buildRuleUpdateOps(loaded, { ...ruleDraftFrom(loaded), set_connection_mark: "5" }, PREROUTING), []);
    assert.deepEqual(
      buildRuleUpdateOps(loaded, { ...ruleDraftFrom(loaded), set_dscp: "20", set_connection_mark: "5" }, PREROUTING),
      [{ op: "set_rule_set_dscp", value: "20" }],
    );
  });

  it("does not check a field the chain lacks", () => {
    const fields = draft({ action: "accept", set_connection_mark: "x", state: ["new"] });
    assert.equal(bridgeRuleProblem(fields, CAPS)?.problem, "range");
    assert.equal(bridgeRuleProblem(fields, CAPS, { excluded: PREROUTING }), null);
    // set dscp is still checked on prerouting
    assert.equal(bridgeRuleProblem(draft({ action: "accept", set_dscp: "64" }), CAPS, { excluded: PREROUTING })?.problem, "range");
  });

  it("the service passes the chain's exclusions to the emit", async () => {
    const posted = await capture(() =>
      bridgeFirewallService.createRule("prerouting", "100", draft({ action: "accept", set_connection_mark: "5" }), PREROUTING),
    );
    assert.deepEqual(posted, [
      {
        path: "/vyos/firewall/bridge/batch",
        body: {
          chain: "prerouting",
          rule_number: "100",
          operations: [{ op: "set_rule" }, { op: "set_rule_action", value: "accept" }],
        },
      },
    ]);
  });
});

type Posted = Array<{ path: string; body: unknown }>;

async function capture(run: () => Promise<unknown>, reply: unknown = { success: true }): Promise<Posted> {
  const { apiClient } = await import("./client");
  const original = apiClient.post;
  const posted: Posted = [];
  apiClient.post = (async (path: string, body: unknown) => {
    posted.push({ path, body });
    return reply;
  }) as typeof apiClient.post;
  try {
    await run();
  } finally {
    apiClient.post = original;
  }
  return posted;
}

describe("service", () => {
  it("sends rule ops with the rule number and chain ops without one", async () => {
    const loaded = rule({ rule_number: "7", action: "accept", source_mac: "aa" });
    const posted = await capture(async () => {
      await bridgeFirewallService.createRule("forward", "100", draft({ action: "drop", source_group_mac: " M " }));
      await bridgeFirewallService.updateRule("LAN-IN", loaded, { ...ruleDraftFrom(loaded), source_mac: " " });
      await bridgeFirewallService.updateRule("LAN-IN", loaded, ruleDraftFrom(loaded));
      await bridgeFirewallService.deleteRule("forward", "7");
      await bridgeFirewallService.createChain("WAN", { ...chainDraftFrom(null), description: "w" });
      await bridgeFirewallService.updateChain("WAN", null, { ...chainDraftFrom(null), default_log: true });
      await bridgeFirewallService.deleteChain("WAN");
    });
    assert.deepEqual(posted, [
      {
        path: "/vyos/firewall/bridge/batch",
        body: {
          chain: "forward",
          rule_number: "100",
          operations: [
            { op: "set_rule" },
            { op: "set_rule_action", value: "drop" },
            { op: "set_rule_source_group", value: "mac-group|M" },
          ],
        },
      },
      {
        path: "/vyos/firewall/bridge/batch",
        body: { chain: "LAN-IN", rule_number: "7", operations: [{ op: "delete_rule_source" }] },
      },
      { path: "/vyos/firewall/bridge/batch", body: { chain: "forward", rule_number: "7", operations: [{ op: "delete_rule" }] } },
      {
        path: "/vyos/firewall/bridge/batch",
        body: { chain: "WAN", operations: [{ op: "set_chain" }, { op: "set_chain_description", value: "w" }] },
      },
      { path: "/vyos/firewall/bridge/batch", body: { chain: "WAN", operations: [{ op: "set_chain_default_log" }] } },
      { path: "/vyos/firewall/bridge/batch", body: { chain: "WAN", operations: [{ op: "delete_chain" }] } },
    ]);
  });

  it("routes create and update through batchConfigure on a stubbed service", async () => {
    const sent: Array<[string, string | null, BridgeBatchOperation[]]> = [];
    const service = Object.create(bridgeFirewallService) as typeof bridgeFirewallService;
    service.batchConfigure = async (chain, ruleNumber, operations) => {
      sent.push([chain, ruleNumber, operations]);
      return { success: true };
    };
    const loaded = rule({ rule_number: "3", action: "accept", log: true });
    await service.updateRule("forward", loaded, { ...ruleDraftFrom(loaded), log: false });
    await service.updateChain("forward", null, { ...chainDraftFrom(null), default_action: "accept" });
    assert.deepEqual(sent, [
      ["forward", "3", [{ op: "delete_rule_log" }]],
      ["forward", null, [{ op: "set_chain_default_action", value: "accept" }]],
    ]);
  });

  it("sends a reorder as the numbers that change, and nothing when none does", async () => {
    const moves = [{ old_number: "101", new_number: "100" }, { old_number: "102", new_number: "102" }];
    const posted = await capture(() => bridgeFirewallService.reorderRules("forward", moves));
    assert.deepEqual(posted, [
      { path: "/vyos/firewall/bridge/reorder", body: { chain: "forward", rules: moves.slice(0, 1) } },
    ]);
    assert.deepEqual(await capture(() => bridgeFirewallService.reorderRules("forward", moves.slice(1))), []);
  });

  it("throws the device error of a rejected batch or reorder as an ApiError", async () => {
    const { apiClient } = await import("./client");
    const original = apiClient.post;
    apiClient.post = (async () => ({ success: false, error: "Commit failed" })) as typeof apiClient.post;
    try {
      await assert.rejects(
        bridgeFirewallService.deleteRule("forward", "1"),
        (err: unknown) => !(err instanceof Error) && (err as { message: string }).message === "Commit failed",
      );
      apiClient.post = (async () => ({ success: false })) as typeof apiClient.post;
      await assert.rejects(
        bridgeFirewallService.reorderRules("forward", [{ old_number: "1", new_number: "2" }]),
        (err: unknown) => (err as { message: string }).message === "",
      );
    } finally {
      apiClient.post = original;
    }
  });

  it("does not post an empty batch", async () => {
    const loaded = rule({ action: "accept" });
    const posted = await capture(() => bridgeFirewallService.updateRule("forward", loaded, ruleDraftFrom(loaded)));
    assert.deepEqual(posted, []);
  });
});
