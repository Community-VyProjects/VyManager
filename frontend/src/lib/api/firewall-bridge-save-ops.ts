import type {
  BridgeBatchOperation,
  BridgeCapabilities,
  BridgeChain,
  BridgeRule,
} from "./firewall-bridge";
import type { FirewallGroup, GroupsConfigResponse } from "./types/firewall-groups";
import { withPendingValue } from "../multi-value-pending";
import { saveIssue, type SaveIssue } from "../save-issue";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { isIPAddress } from "../validators/ip-address";
import { isIPv4Range } from "../validators/ipv4-address";
import { isIPv4Prefix } from "../validators/ipv4-prefix";
import { isIPv6Address, isIPv6Range } from "../validators/ipv6-address";
import { isMacAddress } from "../validators/mac-address";
import { inRange, type NumberRange } from "../validators/number-range";
import { isPortMulti } from "../validators/port-multi";
import { PORT_PROTOCOLS, isPortProtocol } from "../validators/port-protocol";

// ============================================================================
// Rule fields
// ============================================================================

/** Leaves the dialog edits as one text value each. */
export const VALUE_FIELDS = [
  "action",
  "description",
  "source_mac",
  "source_address",
  "source_address_mask",
  "source_mac_mask",
  "source_port",
  "source_group_ipv4_address",
  "source_group_ipv4_network",
  "source_group_ipv6_address",
  "source_group_ipv6_network",
  "source_group_mac",
  "source_group_port",
  "destination_mac",
  "destination_address",
  "destination_address_mask",
  "destination_mac_mask",
  "destination_port",
  "destination_group_ipv4_address",
  "destination_group_ipv4_network",
  "destination_group_ipv6_address",
  "destination_group_ipv6_network",
  "destination_group_mac",
  "destination_group_port",
  "vlan_id",
  "vlan_priority",
  "vlan_ethernet_type",
  "inbound_interface",
  "inbound_interface_group",
  "outbound_interface",
  "outbound_interface_group",
  "protocol",
  "ethernet_type",
  "icmp_type",
  "icmp_code",
  "icmp_type_name",
  "icmpv6_type",
  "icmpv6_code",
  "icmpv6_type_name",
  "tcp_mss",
  "limit_rate",
  "limit_burst",
  "time_startdate",
  "time_stopdate",
  "time_starttime",
  "time_stoptime",
  "time_weekdays",
  "mark",
  "connection_status_nat",
  "ttl_eq",
  "ttl_gt",
  "ttl_lt",
  "hop_limit_eq",
  "hop_limit_gt",
  "hop_limit_lt",
  "packet_type",
  "log_options_level",
  "log_options_group",
  "log_options_queue_threshold",
  "log_options_snapshot_length",
  "jump_target",
  "queue",
  "set_dscp",
  "set_mark",
  "set_connection_mark",
  "set_ttl",
  "set_hop_limit",
  "set_tcp_mss",
] as const;

/** `multi:` leaves: one set or delete per value. */
export const LIST_FIELDS = [
  "connection_mark",
  "dscp",
  "dscp_exclude",
  "packet_length",
  "packet_length_exclude",
  "state",
  "queue_options",
  "tcp_flags",
  "tcp_flags_not",
] as const;

/** Presence nodes. */
export const FLAG_FIELDS = [
  "disabled",
  "log",
  "last_used",
  "fragment_match_frag",
  "fragment_match_non_frag",
  "ipsec_match_ipsec_in",
  "ipsec_match_ipsec_out",
  "ipsec_match_none_in",
  "ipsec_match_none_out",
] as const;

export type BridgeValueField = (typeof VALUE_FIELDS)[number];
export type BridgeListField = (typeof LIST_FIELDS)[number];
export type BridgeFlagField = (typeof FLAG_FIELDS)[number];
export type BridgeRuleField = BridgeValueField | BridgeListField | BridgeFlagField;

/** A rule as the dialog edits it: every BridgeRule leaf, blank or empty when unset. */
export type BridgeRuleDraft = Record<BridgeValueField, string> &
  Record<BridgeListField, string[]> &
  Record<BridgeFlagField, boolean>;

export type BridgeSide = "source" | "destination";

/** Group types (CLI names) and the rule field suffix each one loads into. */
export const GROUP_TYPE_FIELDS = {
  "ipv4-address-group": "group_ipv4_address",
  "ipv4-network-group": "group_ipv4_network",
  "ipv6-address-group": "group_ipv6_address",
  "ipv6-network-group": "group_ipv6_network",
  "mac-group": "group_mac",
  "port-group": "group_port",
} as const;
export type BridgeGroupType = keyof typeof GROUP_TYPE_FIELDS;

/** Rule field of one side's group match (`source`, `mac-group` -> `source_group_mac`). */
export function groupField(side: BridgeSide, groupType: BridgeGroupType): BridgeValueField {
  return `${side}_${GROUP_TYPE_FIELDS[groupType]}` as BridgeValueField;
}

/** Configured firewall groups of one type, from the firewall groups config. */
export function groupsOfType(
  config: GroupsConfigResponse | null,
  type: BridgeGroupType | "interface-group",
): FirewallGroup[] {
  switch (type) {
    case "ipv4-address-group":
      return config?.address_groups ?? [];
    case "ipv4-network-group":
      return config?.network_groups ?? [];
    case "ipv6-address-group":
      return config?.ipv6_address_groups ?? [];
    case "ipv6-network-group":
      return config?.ipv6_network_groups ?? [];
    case "mac-group":
      return config?.mac_groups ?? [];
    case "port-group":
      return config?.port_groups ?? [];
    case "interface-group":
      return config?.interface_groups ?? [];
  }
}

/** Configured firewall group names per group type. */
export function groupNamesByType(config: GroupsConfigResponse | null): Record<BridgeGroupType, string[]> {
  const names = {} as Record<BridgeGroupType, string[]>;
  for (const type of Object.keys(GROUP_TYPE_FIELDS) as BridgeGroupType[]) {
    names[type] = groupsOfType(config, type).map((group) => group.name);
  }
  return names;
}

/** Group types the device offers, in capability order. */
export function offeredGroupTypes(capabilities: BridgeCapabilities): BridgeGroupType[] {
  return capabilities.group_types.filter(
    (type): type is BridgeGroupType => type in GROUP_TYPE_FIELDS,
  );
}

// ============================================================================
// Op table: each field's ops and the container it sits in
// ============================================================================

type FieldSpec =
  | { field: BridgeValueField; kind: "value"; container: string; set: string; del: string }
  | { field: BridgeValueField; kind: "group"; container: string; groupType: BridgeGroupType; set: string; del: string }
  | { field: BridgeListField; kind: "list"; container: string; set: string; del: string }
  | { field: BridgeFlagField; kind: "flag"; container: string; set: string; del: string }
  /** Loaded and kept: counts for container emptiness, never emitted. */
  | { field: BridgeFlagField; kind: "keep"; container: string };

function value(field: BridgeValueField, container = "", op: string = field): FieldSpec {
  return { field, kind: "value", container, set: `set_rule_${op}`, del: `delete_rule_${op}` };
}

function list(field: BridgeListField, op: string): FieldSpec {
  const container = field === "tcp_flags" ? "tcp/flags" : field === "tcp_flags_not" ? "tcp/flags/not" : "";
  return { field, kind: "list", container, set: `set_rule_${op}`, del: `delete_rule_${op}` };
}

function flag(field: BridgeFlagField, op: string, container = ""): FieldSpec {
  return { field, kind: "flag", container, set: `set_rule_${op}`, del: `delete_rule_${op}` };
}

function sideSpecs(side: BridgeSide): FieldSpec[] {
  const groups: FieldSpec[] = (Object.keys(GROUP_TYPE_FIELDS) as BridgeGroupType[]).map((groupType) => ({
    field: groupField(side, groupType),
    kind: "group",
    container: `${side}/group`,
    groupType,
    set: `set_rule_${side}_group`,
    del: `delete_rule_${side}_group`,
  }));
  return [
    value(`${side}_mac`, side),
    value(`${side}_mac_mask`, side),
    value(`${side}_address`, side),
    value(`${side}_address_mask`, side),
    value(`${side}_port`, side),
    ...groups,
  ];
}

/** Every rule leaf in emit order. */
const FIELD_SPECS: readonly FieldSpec[] = [
  value("action"),
  value("jump_target"),
  value("queue"),
  list("queue_options", "queue_options"),
  value("description"),
  flag("disabled", "disable"),
  flag("log", "log"),
  value("log_options_level", "log-options"),
  value("log_options_group", "log-options"),
  value("log_options_queue_threshold", "log-options"),
  value("log_options_snapshot_length", "log-options"),
  flag("last_used", "last_used"),
  ...sideSpecs("source"),
  ...sideSpecs("destination"),
  value("vlan_id", "vlan"),
  value("vlan_priority", "vlan"),
  value("vlan_ethernet_type", "vlan"),
  value("inbound_interface", "inbound-interface", "inbound_interface_name"),
  value("inbound_interface_group", "inbound-interface"),
  value("outbound_interface", "outbound-interface", "outbound_interface_name"),
  value("outbound_interface_group", "outbound-interface"),
  value("ethernet_type"),
  value("packet_type"),
  list("state", "state"),
  value("connection_status_nat", "connection-status"),
  value("mark"),
  list("connection_mark", "connection_mark"),
  list("dscp", "dscp"),
  list("dscp_exclude", "dscp_exclude"),
  list("packet_length", "packet_length"),
  list("packet_length_exclude", "packet_length_exclude"),
  value("ttl_eq", "ttl"),
  value("ttl_gt", "ttl"),
  value("ttl_lt", "ttl"),
  value("hop_limit_eq", "hop-limit"),
  value("hop_limit_gt", "hop-limit"),
  value("hop_limit_lt", "hop-limit"),
  flag("fragment_match_frag", "fragment_match_frag", "fragment"),
  flag("fragment_match_non_frag", "fragment_match_non_frag", "fragment"),
  { field: "ipsec_match_ipsec_in", kind: "keep", container: "ipsec" },
  { field: "ipsec_match_ipsec_out", kind: "keep", container: "ipsec" },
  { field: "ipsec_match_none_in", kind: "keep", container: "ipsec" },
  { field: "ipsec_match_none_out", kind: "keep", container: "ipsec" },
  value("protocol"),
  value("tcp_mss", "tcp"),
  list("tcp_flags", "tcp_flag"),
  list("tcp_flags_not", "tcp_flag_not"),
  value("icmp_type", "icmp"),
  value("icmp_code", "icmp"),
  value("icmp_type_name", "icmp"),
  value("icmpv6_type", "icmpv6"),
  value("icmpv6_code", "icmpv6"),
  value("icmpv6_type_name", "icmpv6"),
  value("limit_rate", "limit"),
  value("limit_burst", "limit"),
  value("time_startdate", "time"),
  value("time_stopdate", "time"),
  value("time_starttime", "time"),
  value("time_stoptime", "time"),
  value("time_weekdays", "time"),
  value("set_dscp", "set"),
  value("set_mark", "set"),
  value("set_connection_mark", "set"),
  value("set_ttl", "set"),
  value("set_hop_limit", "set"),
  value("set_tcp_mss", "set"),
];

/**
 * Containers under `rule <n>` and their node delete. 1.5 rejects an empty
 * container, so the emit deletes the highest one an edit leaves empty.
 */
const CONTAINER_DELETES: Record<string, string> = {
  source: "delete_rule_source",
  "source/group": "delete_rule_source_groups",
  destination: "delete_rule_destination",
  "destination/group": "delete_rule_destination_groups",
  vlan: "delete_rule_vlan",
  "inbound-interface": "delete_rule_inbound_interface",
  "outbound-interface": "delete_rule_outbound_interface",
  "log-options": "delete_rule_log_options",
  time: "delete_rule_time",
  limit: "delete_rule_limit",
  tcp: "delete_rule_tcp",
  "tcp/flags": "delete_rule_tcp_flags",
  "tcp/flags/not": "delete_rule_tcp_flags_not",
  icmp: "delete_rule_icmp",
  icmpv6: "delete_rule_icmpv6",
  set: "delete_rule_set",
  ttl: "delete_rule_ttl",
  "hop-limit": "delete_rule_hop_limit",
  fragment: "delete_rule_fragment",
  "connection-status": "delete_rule_connection_status",
};

/** Containers holding `container`, outermost first (`tcp/flags/not` -> tcp, tcp/flags, tcp/flags/not). */
function containerChain(container: string): string[] {
  if (!container) return [];
  const parts = container.split("/");
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

/** CLI leaves whose name is not the field's own tail. */
const PATH_OVERRIDES: Partial<Record<BridgeRuleField, string>> = {
  disabled: "disable",
  source_mac: "source mac-address",
  source_mac_mask: "source mac-address-mask",
  destination_mac: "destination mac-address",
  destination_mac_mask: "destination mac-address-mask",
  inbound_interface: "inbound-interface name",
  outbound_interface: "outbound-interface name",
  tcp_flags: "tcp flags",
  tcp_flags_not: "tcp flags not",
};

/** Path of a field under `rule <n>`, as `chain_excluded_rule_nodes` writes it (`set connection-mark`). */
function cliPath(spec: FieldSpec): string[] {
  const override = PATH_OVERRIDES[spec.field];
  if (override) return override.split(" ");
  const container = spec.container ? spec.container.split("/") : [];
  if (spec.kind === "group") return [...container, spec.groupType];
  const prefix = spec.container ? `${spec.container.replace(/[/-]/g, "_")}_` : "";
  const leaf = prefix && spec.field.startsWith(prefix) ? spec.field.slice(prefix.length) : spec.field;
  return [...container, leaf.replace(/_/g, "-")];
}

const FIELD_PATHS = Object.fromEntries(FIELD_SPECS.map((spec) => [spec.field, cliPath(spec)])) as Record<
  BridgeRuleField,
  string[]
>;

/** Whether an excluded rule path (or a node above it) covers `field` on this chain. */
export function fieldExcluded(excluded: readonly string[], field: BridgeRuleField): boolean {
  const path = FIELD_PATHS[field];
  return excluded.some((entry) => entry.split(" ").every((part, i) => path[i] === part));
}

// ============================================================================
// Draft <-> loaded rule
// ============================================================================

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function cleanList(values: readonly string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of values ?? []) {
    const item = leafValue(raw);
    if (item && !out.includes(item)) out.push(item);
  }
  return out;
}

/** A trimmed leaf value; a bare `!` (negation of nothing) is empty. */
function leafValue(value: string | null | undefined): string {
  const out = text(value);
  return out === "!" ? "" : out;
}

/** Draft of a loaded rule (every leaf, including ones the screen hides), or a blank one. */
export function ruleDraftFrom(rule: BridgeRule | null | undefined): BridgeRuleDraft {
  const draft = {} as BridgeRuleDraft;
  for (const field of VALUE_FIELDS) draft[field] = rule?.[field] ?? "";
  for (const field of LIST_FIELDS) draft[field] = [...(rule?.[field] ?? [])];
  for (const field of FLAG_FIELDS) draft[field] = rule?.[field] ?? false;
  return draft;
}

/** The draft the save check and the emit both read: trimmed values, lists without blanks or repeats. */
export function normalizeRuleDraft(draft: BridgeRuleDraft): BridgeRuleDraft {
  const out = {} as BridgeRuleDraft;
  for (const field of VALUE_FIELDS) {
    // A description is free text, so a bare `!` is a real value there.
    out[field] = field === "description" ? text(draft[field]) : leafValue(draft[field]);
  }
  for (const field of LIST_FIELDS) out[field] = cleanList(draft[field]);
  for (const field of FLAG_FIELDS) out[field] = draft[field] === true;
  return out;
}

/** Adds text typed in a list's add box but never added (trimmed, no repeat). */
export function withPendingValues(
  draft: BridgeRuleDraft,
  pending: Partial<Record<BridgeListField, string>>,
): BridgeRuleDraft {
  const out = { ...draft };
  for (const field of LIST_FIELDS) out[field] = withPendingValue(out[field], pending[field] ?? "");
  return out;
}

function hasValue(rule: BridgeRuleDraft, spec: FieldSpec): boolean {
  if (spec.kind === "list") return rule[spec.field].length > 0;
  if (spec.kind === "flag" || spec.kind === "keep") return rule[spec.field];
  return rule[spec.field] !== "";
}

function containerPresent(rule: BridgeRuleDraft, container: string): boolean {
  return FIELD_SPECS.some(
    (spec) => (spec.container === container || spec.container.startsWith(`${container}/`)) && hasValue(rule, spec),
  );
}

// ============================================================================
// Rule emit
// ============================================================================

/**
 * Ops that turn `original` (null for a new rule) into `draft`. A changed
 * value is a set, a cleared one its delete; a list sets each added value and
 * deletes each removed one. When an edit leaves a container empty the emit
 * sends the delete of the highest such container instead of its leaves,
 * deciding emptiness from every field of the loaded rule. ipsec matches are
 * never sent: a loaded one stays as it is. A field `excluded` (the chain's
 * missing rule paths) covers is never sent either.
 */
export function buildRuleUpdateOps(
  original: BridgeRule | null,
  draft: BridgeRuleDraft,
  excluded: readonly string[] = [],
): BridgeBatchOperation[] {
  const before = normalizeRuleDraft(ruleDraftFrom(original));
  const after = normalizeRuleDraft(draft);
  for (const spec of FIELD_SPECS) {
    if (spec.kind === "keep" || fieldExcluded(excluded, spec.field)) {
      (after as Record<string, unknown>)[spec.field] = before[spec.field];
    }
  }
  const ops: BridgeBatchOperation[] = [];
  const deleted = new Set<string>();
  for (const spec of FIELD_SPECS) {
    if (spec.kind === "keep" || fieldExcluded(excluded, spec.field)) continue;
    const emptied = containerChain(spec.container).find(
      (container) => containerPresent(before, container) && !containerPresent(after, container),
    );
    if (emptied) {
      if (!deleted.has(emptied)) {
        deleted.add(emptied);
        ops.push({ op: CONTAINER_DELETES[emptied] });
      }
      continue;
    }
    if (spec.kind === "list") {
      const was = before[spec.field];
      const now = after[spec.field];
      for (const item of was) if (!now.includes(item)) ops.push({ op: spec.del, value: item });
      for (const item of now) if (!was.includes(item)) ops.push({ op: spec.set, value: item });
    } else if (spec.kind === "flag") {
      if (after[spec.field] && !before[spec.field]) ops.push({ op: spec.set });
      else if (!after[spec.field] && before[spec.field]) ops.push({ op: spec.del });
    } else {
      const was = before[spec.field];
      const now = after[spec.field];
      if (now === was) continue;
      // Every rule needs an action: a set replaces it, it is never deleted.
      if (!now && spec.field === "action") continue;
      if (spec.kind === "group") {
        ops.push(now ? { op: spec.set, value: `${spec.groupType}|${now}` } : { op: spec.del, value: spec.groupType });
      } else {
        ops.push(now ? { op: spec.set, value: now } : { op: spec.del });
      }
    }
  }
  return ops;
}

export function buildRuleCreateOps(draft: BridgeRuleDraft, excluded: readonly string[] = []): BridgeBatchOperation[] {
  return [{ op: "set_rule" }, ...buildRuleUpdateOps(null, draft, excluded)];
}

export function buildRuleDeleteOps(): BridgeBatchOperation[] {
  return [{ op: "delete_rule" }];
}

// ============================================================================
// Value ranges (lab val_help)
// ============================================================================

/** Numeric leaves and their lab bounds. */
export const RANGES = {
  rule_number: { min: 1, max: 999999 },
  vlan_id: { min: 0, max: 4095 },
  vlan_priority: { min: 0, max: 7 },
  queue: { min: 0, max: 65535 },
  log_options_group: { min: 0, max: 65535 },
  log_options_queue_threshold: { min: 0, max: 65535 },
  log_options_snapshot_length: { min: 0, max: 9000 },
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
} as const satisfies Record<string, NumberRange>;

export type RangedField = keyof typeof RANGES;

/** Leaves that also take a range `a-b`. */
export const SPAN_FIELDS: readonly RangedField[] = [
  "vlan_id",
  "vlan_priority",
  "queue",
  "mark",
  "dscp",
  "dscp_exclude",
  "packet_length",
  "packet_length_exclude",
  "tcp_mss",
];

/** Leaves that take a leading `!` (match everything else). */
const NEGATABLE_FIELDS: readonly RangedField[] = ["mark"];

/** Description leaves (rule and chain) hold at most this many UTF-8 bytes. */
const DESCRIPTION_MAX_BYTES = 255;

/** Units of `limit rate` (`<n>/<unit>`). */
export const LIMIT_RATE_UNITS = ["second", "minute", "hour", "day"] as const;
const LIMIT_RATE = new RegExp(`^\\d+/(${LIMIT_RATE_UNITS.join("|")})$`);
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** Digits only, in range: `inRange` alone passes a blank or padded end of a span. */
function numberValid(value: string, range: NumberRange): boolean {
  return /^\d+$/.test(value) && inRange(value, range);
}

/** A value the lab validator for `field` takes: a number in range, a span when allowed, `!` when allowed. */
export function rangedValueValid(field: RangedField, raw: string): boolean {
  let value = raw;
  if (NEGATABLE_FIELDS.includes(field) && value.startsWith("!")) value = value.slice(1);
  const range: NumberRange = RANGES[field];
  const span = value.split("-");
  if (span.length === 2 && SPAN_FIELDS.includes(field)) {
    // Set takes `9-5`; the commit refuses a span that runs backwards on both labs.
    return span.every((end) => numberValid(end, range)) && Number(span[0]) <= Number(span[1]);
  }
  return numberValid(value, range);
}

/** `value` without a leading `!` (match everything else). */
function withoutNegation(value: string): string {
  return value.startsWith("!") ? value.slice(1) : value;
}

/** An IPv6 address with a prefix length. The leaf takes one with host bits set (`2001:db8::1/64`). */
function isIPv6WithLength(value: string): boolean {
  const [address, length, ...rest] = value.split("/");
  // No padded length: the lab refuses `/064`.
  return rest.length === 0 && /^(0|[1-9]\d{0,2})$/.test(length ?? "") && Number(length) <= 128 && isIPv6Address(address);
}

/** Lab `source|destination address`: an address, prefix or range of either family, with an optional `!`. */
function isAddressMatch(value: string): boolean {
  const plain = withoutNegation(value);
  return (
    isIPAddress(plain) || isIPv4Prefix(plain) || isIPv6WithLength(plain) || isIPv4Range(plain) || isIPv6Range(plain)
  );
}

/** A description problem, unless it is the one the device already holds: that never blocks another change. */
function changedDescriptionIssue(stored: string | null | undefined, next: string): SaveIssue<DescriptionProblemKey> | null {
  return next === text(stored) ? null : descriptionIssue(next, DESCRIPTION_MAX_BYTES);
}

/** A queue that names a range of queues (`N-M`), as `queue-options fanout` needs. */
function isQueueSpan(queue: string): boolean {
  return /^\d+-\d+$/.test(queue);
}

// ============================================================================
// Save check
// ============================================================================

export type BridgeRuleProblemKey =
  | "ruleNumberRange"
  | "range"
  | "rangeOrSpan"
  | "dateFormat"
  | "timeFormat"
  | "limitRateFormat"
  | "macFormat"
  | "addressFormat"
  | "addressMaskFormat"
  | "portFormat"
  | DescriptionProblemKey
  | "actionRequired"
  | "jumpTargetRequired"
  | "jumpTargetWithoutJump"
  | "queueNeedsAction"
  | "fanoutNeedsRange"
  | "logOptionsNeedLog"
  | "macMaskNeedsMac"
  | "portNeedsProtocol"
  | "portAndPortGroup"
  | "tcpFlagsNeedTcp"
  | "fragmentExclusive"
  | "familyIpv4Ipv6"
  | "familyArp"
  | "familyIcmp"
  | "vlanConflict"
  | "interfaceNameAndGroup";

export interface BridgeRuleProblem {
  key: BridgeRuleProblemKey;
  /** Field the dialog focuses (its tab); `rule_number` for the number itself. */
  field: BridgeRuleField | "rule_number";
  values?: Record<string, string | number | string[]>;
}

export interface BridgeRuleContext {
  /** Number the rule is created under; omitted for an edit. */
  ruleNumber?: number;
  /** Rule paths the chain lacks (`excludedRuleNodes`). */
  excluded?: readonly string[];
  /** The loaded rule of an edit: a text leaf it still holds is on the device and not checked again. */
  original?: BridgeRule;
}

/** The free-text leaves of a side, with what each one takes. `!` passes for the MAC, address and port. */
const TEXT_FORMATS = [
  { leaf: "mac", key: "macFormat", valid: (value: string) => isMacAddress(withoutNegation(value)) },
  { leaf: "mac_mask", key: "macFormat", valid: isMacAddress },
  { leaf: "address", key: "addressFormat", valid: isAddressMatch },
  // Set takes a mask with a prefix length; the commit refuses it.
  { leaf: "address_mask", key: "addressMaskFormat", valid: isIPAddress },
  { leaf: "port", key: "portFormat", valid: isPortMulti },
] as const;

const DATE_FIELDS = ["time_startdate", "time_stopdate"] as const;
const TIME_FIELDS = ["time_starttime", "time_stoptime"] as const;
const RANGED_VALUE_FIELDS: readonly RangedField[] = (Object.keys(RANGES) as RangedField[]).filter(
  (field) => field !== "rule_number",
);

function rangeProblem(field: RangedField, value: string): BridgeRuleProblem {
  const range: NumberRange = RANGES[field];
  return {
    key: SPAN_FIELDS.includes(field) ? "rangeOrSpan" : "range",
    field: field as BridgeRuleField,
    values: { value, min: range.min, max: range.max },
  };
}

function isIpv6(value: string): boolean {
  return value.includes(":");
}

/** IPv4 and IPv6 matches of a rule, by field, for the family and VLAN checks. */
function familyFields(rule: BridgeRuleDraft): { v4: BridgeRuleField[]; v6: BridgeRuleField[]; ip: BridgeRuleField[] } {
  const v4: BridgeRuleField[] = [];
  const v6: BridgeRuleField[] = [];
  const ip: BridgeRuleField[] = [];
  for (const side of ["source", "destination"] as const) {
    for (const field of [`${side}_address`, `${side}_address_mask`] as const) {
      const value = rule[field];
      if (!value) continue;
      (isIpv6(value) ? v6 : v4).push(field);
      ip.push(field);
    }
    for (const type of ["ipv4-address-group", "ipv4-network-group"] as const) {
      const field = groupField(side, type);
      if (rule[field]) {
        v4.push(field);
        ip.push(field);
      }
    }
    for (const type of ["ipv6-address-group", "ipv6-network-group"] as const) {
      const field = groupField(side, type);
      if (rule[field]) {
        v6.push(field);
        ip.push(field);
      }
    }
  }
  for (const field of ["ttl_eq", "ttl_gt", "ttl_lt"] as const) {
    if (rule[field]) {
      v4.push(field);
      ip.push(field);
    }
  }
  for (const field of ["hop_limit_eq", "hop_limit_gt", "hop_limit_lt"] as const) {
    if (rule[field]) {
      v6.push(field);
      ip.push(field);
    }
  }
  for (const field of ["dscp", "dscp_exclude", "packet_length", "packet_length_exclude"] as const) {
    if (rule[field].length) {
      v4.push(field);
      ip.push(field);
    }
  }
  if (rule.set_ttl) v4.push("set_ttl");
  if (rule.set_dscp) v4.push("set_dscp");
  if (rule.set_hop_limit) v6.push("set_hop_limit");
  if (rule.ethernet_type === "ipv4") v4.push("ethernet_type");
  if (rule.ethernet_type === "ipv6") v6.push("ethernet_type");
  return { v4, v6, ip };
}

const ICMP_FIELDS = ["icmp_type", "icmp_code", "icmp_type_name"] as const;
const ICMPV6_FIELDS = ["icmpv6_type", "icmpv6_code", "icmpv6_type_name"] as const;
const VLAN_FIELDS = ["vlan_id", "vlan_priority", "vlan_ethernet_type"] as const;
/** ethernet-type values a VLAN match takes. */
const VLAN_ETHERNET_TYPES = ["802.1q", "802.1ad"];

/**
 * A rule the lab commit would reject, checked on create and edit on both
 * versions. Reads the same normalized draft the emit sends.
 */
export function bridgeRuleProblem(
  draft: BridgeRuleDraft,
  ctx: BridgeRuleContext = {},
): BridgeRuleProblem | null {
  const rule = normalizeRuleDraft(draft);
  const blank = ruleDraftFrom(null);
  // A field the chain lacks is never sent, so it is not checked either.
  for (const field of [...VALUE_FIELDS, ...LIST_FIELDS, ...FLAG_FIELDS]) {
    if (fieldExcluded(ctx.excluded ?? [], field)) (rule as Record<string, unknown>)[field] = blank[field];
  }

  if (ctx.ruleNumber !== undefined && !numberValid(String(ctx.ruleNumber), RANGES.rule_number)) {
    return { key: "ruleNumberRange", field: "rule_number", values: { max: RANGES.rule_number.max } };
  }
  const description = changedDescriptionIssue(ctx.original?.description, rule.description);
  if (description) return { key: description.problem, field: "description", values: description.params };
  for (const field of RANGED_VALUE_FIELDS) {
    const values = (LIST_FIELDS as readonly string[]).includes(field)
      ? rule[field as BridgeListField]
      : [rule[field as BridgeValueField]].filter(Boolean);
    for (const item of values) {
      if (!rangedValueValid(field, item)) return rangeProblem(field, item);
    }
  }
  if (rule.limit_rate && !LIMIT_RATE.test(rule.limit_rate)) {
    return { key: "limitRateFormat", field: "limit_rate", values: { value: rule.limit_rate } };
  }
  for (const field of DATE_FIELDS) {
    if (rule[field] && !DATE.test(rule[field])) return { key: "dateFormat", field, values: { value: rule[field] } };
  }
  for (const field of TIME_FIELDS) {
    if (rule[field] && !TIME.test(rule[field])) return { key: "timeFormat", field, values: { value: rule[field] } };
  }
  for (const side of ["source", "destination"] as const) {
    for (const { leaf, key, valid } of TEXT_FORMATS) {
      const field = `${side}_${leaf}` as const;
      const value = rule[field];
      if (value && value !== leafValue(ctx.original?.[field]) && !valid(value)) return { key, field, values: { value } };
    }
  }

  if (!rule.action) return { key: "actionRequired", field: "action" };
  if (rule.action === "jump" && !rule.jump_target) return { key: "jumpTargetRequired", field: "jump_target" };
  if (rule.action !== "jump" && rule.jump_target) return { key: "jumpTargetWithoutJump", field: "jump_target" };
  if (rule.action !== "queue" && (rule.queue || rule.queue_options.length)) {
    return { key: "queueNeedsAction", field: rule.queue ? "queue" : "queue_options" };
  }
  if (rule.queue_options.includes("fanout") && !isQueueSpan(rule.queue)) {
    return { key: "fanoutNeedsRange", field: "queue" };
  }
  if (
    !rule.log &&
    (rule.log_options_level || rule.log_options_group || rule.log_options_queue_threshold || rule.log_options_snapshot_length)
  ) {
    return { key: "logOptionsNeedLog", field: "log" };
  }

  for (const side of ["source", "destination"] as const) {
    if (rule[`${side}_mac_mask`] && !rule[`${side}_mac`]) {
      return { key: "macMaskNeedsMac", field: `${side}_mac_mask` };
    }
    const port = rule[`${side}_port`];
    const portGroup = rule[groupField(side, "port-group")];
    if (port && portGroup) return { key: "portAndPortGroup", field: `${side}_port` };
    if ((port || portGroup) && !isPortProtocol(rule.protocol)) {
      return {
        key: "portNeedsProtocol",
        field: port ? `${side}_port` : groupField(side, "port-group"),
        values: { protocols: [...PORT_PROTOCOLS] },
      };
    }
  }
  for (const side of ["inbound", "outbound"] as const) {
    if (rule[`${side}_interface`] && rule[`${side}_interface_group`]) {
      return { key: "interfaceNameAndGroup", field: `${side}_interface` };
    }
  }
  if ((rule.tcp_flags.length || rule.tcp_flags_not.length) && rule.protocol !== "tcp") {
    return { key: "tcpFlagsNeedTcp", field: rule.tcp_flags.length ? "tcp_flags" : "tcp_flags_not" };
  }
  if (rule.fragment_match_frag && rule.fragment_match_non_frag) {
    return { key: "fragmentExclusive", field: "fragment_match_frag" };
  }

  const family = familyFields(rule);
  if (family.v4.length && family.v6.length) return { key: "familyIpv4Ipv6", field: family.v6[0] };
  if (rule.ethernet_type === "arp" && (family.v4.length || family.v6.length)) {
    return { key: "familyArp", field: "ethernet_type" };
  }
  const icmp = ICMP_FIELDS.some((field) => rule[field]);
  const icmpv6 = ICMPV6_FIELDS.some((field) => rule[field]);
  if (icmp && icmpv6) return { key: "familyIcmp", field: "icmpv6_type" };

  const vlan = VLAN_FIELDS.find((field) => rule[field]);
  if (vlan) {
    const ethernetConflict = rule.ethernet_type && !VLAN_ETHERNET_TYPES.includes(rule.ethernet_type);
    if (family.ip.length || icmp || icmpv6 || ethernetConflict) {
      return { key: "vlanConflict", field: vlan };
    }
  }
  return null;
}

// ============================================================================
// Chains
// ============================================================================

const BASE_CHAINS = ["forward", "input", "output", "prerouting"];

/** A chain name that is not a base chain is a named (custom) chain. */
export function isNamedChain(chain: string): boolean {
  return !BASE_CHAINS.includes(chain);
}

/** Rule paths (`set connection-mark`, `state`) `chain` lacks on this device. */
export function excludedRuleNodes(capabilities: BridgeCapabilities, chain: string): string[] {
  const table = capabilities.chain_excluded_rule_nodes;
  const key = isNamedChain(chain) ? "name" : chain;
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : [];
}

export interface BridgeChainDraft {
  default_action: string;
  default_jump_target: string;
  default_log: boolean;
  description: string;
}

export function chainDraftFrom(chain: BridgeChain | null | undefined): BridgeChainDraft {
  return {
    default_action: chain?.default_action ?? "",
    default_jump_target: chain?.default_jump_target ?? "",
    default_log: chain?.default_log ?? false,
    description: chain?.description ?? "",
  };
}

function normalizeChainDraft(chain: string, draft: BridgeChainDraft): BridgeChainDraft {
  const action = text(draft.default_action);
  return {
    default_action: action,
    // The target goes with default-action jump: switching away deletes it.
    default_jump_target: isNamedChain(chain) && action === "jump" ? text(draft.default_jump_target) : "",
    default_log: draft.default_log === true,
    description: text(draft.description),
  };
}

export type BridgeChainProblemKey = "defaultJumpTargetRequired" | DescriptionProblemKey;

export interface BridgeChainProblem {
  key: BridgeChainProblemKey;
  values?: Record<string, string | number>;
}

/** `current` is the loaded chain (null for a new one or a base chain that holds nothing). */
export function bridgeChainProblem(
  chain: string,
  current: BridgeChain | null,
  draft: BridgeChainDraft,
): BridgeChainProblem | null {
  const next = normalizeChainDraft(chain, draft);
  const description = changedDescriptionIssue(current?.description, next.description);
  if (description) return { key: description.problem, values: description.params };
  if (isNamedChain(chain) && next.default_action === "jump" && !next.default_jump_target) {
    return { key: "defaultJumpTargetRequired" };
  }
  return null;
}

/** Chain ops (no rule number) that turn `original` (null for a new chain) into `draft`. */
export function buildChainUpdateOps(
  chain: string,
  original: BridgeChain | null,
  draft: BridgeChainDraft,
): BridgeBatchOperation[] {
  const before = normalizeChainDraft(chain, chainDraftFrom(original));
  const after = normalizeChainDraft(chain, draft);
  const ops: BridgeBatchOperation[] = [];
  const leaf = (key: "default_action" | "default_jump_target" | "description") => {
    if (after[key] === before[key]) return;
    ops.push(after[key] ? { op: `set_chain_${key}`, value: after[key] } : { op: `delete_chain_${key}` });
  };
  leaf("default_action");
  leaf("default_jump_target");
  if (after.default_log && !before.default_log) ops.push({ op: "set_chain_default_log" });
  else if (!after.default_log && before.default_log) ops.push({ op: "delete_chain_default_log" });
  leaf("description");
  return ops;
}

export function buildChainCreateOps(chain: string, draft: BridgeChainDraft): BridgeBatchOperation[] {
  return [{ op: "set_chain" }, ...buildChainUpdateOps(chain, null, draft)];
}

export function buildChainDeleteOps(): BridgeBatchOperation[] {
  return [{ op: "delete_chain" }];
}

export type BridgeChainNameProblem = "nameRequired" | "nameInvalid" | "nameReserved" | "alreadyConfigured";

/** Lab `name` tag validator, the same on both labs (no length cap). */
const CHAIN_NAME = /^[a-zA-Z0-9][\w\-.]*$/;

/** Name check of a new named chain (trimmed; tag names are case-sensitive). */
export function chainNameProblem(name: string, existing: readonly string[]): SaveIssue<BridgeChainNameProblem> | null {
  const value = text(name);
  if (!value) return saveIssue("nameRequired");
  if (!CHAIN_NAME.test(value)) return saveIssue("nameInvalid");
  if (BASE_CHAINS.includes(value)) return saveIssue("nameReserved");
  if (existing.includes(value)) return saveIssue("alreadyConfigured", { name: value });
  return null;
}
