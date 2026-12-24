import type {
  LocalRouteBatchOperation,
  LocalRouteCapabilitiesResponse,
  LocalRouteRule,
  LocalRouteType,
} from "./local-route";
import { withPendingValue } from "../multi-value-pending";
import { familyLabel } from "../rule-list";
import { rangeIssue, saveIssue, type SaveIssue } from "../save-issue";
import { canonicalPrefix, isFamilyAddress, isFamilyPrefix, keyed } from "../validators/ip-address";
import { wholeText } from "../validators/number-range";

type Caps = LocalRouteCapabilitiesResponse;
type Op = LocalRouteBatchOperation;

// ============================================================================
// Form
// ============================================================================

/** Where matched traffic is routed: a named table (main), a table number, or a VRF; "" is not chosen yet. */
type RouteTarget = "" | "tableName" | "tableNumber" | "vrf";

export interface LocalRouteRuleForm {
  rule_number: string;
  source_addresses: string[];
  source_port: string;
  destination_addresses: string[];
  destination_port: string;
  inbound_interface: string;
  protocol: string;
  fwmark: string;
  target: RouteTarget;
  /** The table name or number, by `target`. */
  table: string;
  vrf: string;
}

export function emptyRuleForm(ruleNumber: string = ""): LocalRouteRuleForm {
  return {
    rule_number: ruleNumber,
    source_addresses: [],
    source_port: "",
    destination_addresses: [],
    destination_port: "",
    inbound_interface: "",
    protocol: "",
    fwmark: "",
    target: "",
    table: "",
    vrf: "",
  };
}

function targetOf(rule: LocalRouteRule): RouteTarget {
  if (rule.vrf) return "vrf";
  if (!rule.table) return "";
  return /^\d+$/.test(rule.table) ? "tableNumber" : "tableName";
}

/** The editable form of a loaded rule. */
export function ruleFormFrom(rule: LocalRouteRule): LocalRouteRuleForm {
  return {
    rule_number: String(rule.rule_number),
    source_addresses: rule.source_addresses,
    source_port: rule.source_port ?? "",
    destination_addresses: rule.destination_addresses,
    destination_port: rule.destination_port ?? "",
    inbound_interface: rule.inbound_interface ?? "",
    protocol: rule.protocol ?? "",
    fwmark: rule.fwmark ?? "",
    target: targetOf(rule),
    table: rule.table ?? "",
    vrf: rule.vrf ?? "",
  };
}

const CHIP_KEYS = ["source_addresses", "destination_addresses"] as const;

/** Text typed in a chip editor's add box but not added yet, by list. */
export type LocalRouteRuleDrafts = Record<(typeof CHIP_KEYS)[number], string>;

export const NO_DRAFTS: LocalRouteRuleDrafts = { source_addresses: "", destination_addresses: "" };

/** The form with each pending add-box text appended to its list, once whatever its spelling. */
export function withDrafts(form: LocalRouteRuleForm, drafts: LocalRouteRuleDrafts): LocalRouteRuleForm {
  const saved = { ...form };
  for (const key of CHIP_KEYS) saved[key] = withPendingValue(form[key], drafts[key], canonicalPrefix);
  return saved;
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

export function normalizeRuleForm(form: LocalRouteRuleForm): LocalRouteRuleForm {
  const addresses = (values: string[]) => values.map((value) => value.trim()).filter(Boolean);
  return {
    rule_number: wholeText(form.rule_number),
    source_addresses: addresses(form.source_addresses),
    source_port: wholeText(form.source_port),
    destination_addresses: addresses(form.destination_addresses),
    destination_port: wholeText(form.destination_port),
    inbound_interface: form.inbound_interface.trim(),
    protocol: wholeText(form.protocol),
    fwmark: wholeText(form.fwmark),
    target: form.target,
    table: form.target === "tableName" || form.target === "tableNumber" ? wholeText(form.table) : "",
    vrf: form.target === "vrf" ? form.vrf.trim() : "",
  };
}

// ============================================================================
// Emits
// ============================================================================

/** The rule ops of a family: `set_local_route_rule...` for IPv4, `set_local_route6_rule...` for IPv6. */
const ruleIdent = (ruleType: LocalRouteType): string => (ruleType === "ipv6" ? "local_route6_rule" : "local_route_rule");

/** Single-value leaf: change = one set (replaces), clear = delete with no value. */
function leaf(ident: string, name: string, before: string, after: string): Op[] {
  if (after && after !== before) return [{ op: `set_${ident}_${name}`, value: after }];
  if (!after && before) return [{ op: `delete_${ident}_${name}` }];
  return [];
}

/** The addresses an edit adds, once each: another spelling of a stored address that stays is not new. */
function addedAddresses(before: string[], after: string[]): string[] {
  const kept = keyed(before.filter((value) => after.includes(value)));
  return [...keyed(after)].filter(([key]) => !kept.has(key)).map(([, value]) => value);
}

/**
 * The source or destination match. A side left with neither address nor port goes as a whole: an
 * empty node left behind passes the device's check for a match and matches all traffic.
 */
function sideOps(ident: string, side: "source" | "destination", b: LocalRouteRuleForm, a: LocalRouteRuleForm): Op[] {
  const before = b[`${side}_addresses`];
  const after = a[`${side}_addresses`];
  const portBefore = b[`${side}_port`];
  const portAfter = a[`${side}_port`];
  if (after.length === 0 && !portAfter) {
    return before.length > 0 || portBefore ? [{ op: `delete_${ident}_${side}_node` }] : [];
  }
  const removed =
    after.length === 0 && before.length > 0
      ? [{ op: `delete_${ident}_${side}` }]
      : before.filter((value) => !after.includes(value)).map((value) => ({ op: `delete_${ident}_${side}_address`, value }));
  return [
    ...removed,
    ...addedAddresses(before, after).map((value) => ({ op: `set_${ident}_${side}`, value })),
    ...leaf(ident, `${side}_port`, portBefore, portAfter),
  ];
}

/** Ops for one rule: create (original null) or the diff of an edit. */
export function ruleSaveOps(ruleType: LocalRouteType, original: LocalRouteRule | null, updated: LocalRouteRuleForm): Op[] {
  const ident = ruleIdent(ruleType);
  const b = normalizeRuleForm(original ? ruleFormFrom(original) : emptyRuleForm());
  const a = normalizeRuleForm(updated);
  return [
    ...(original ? [] : [{ op: `set_${ident}` }]),
    ...sideOps(ident, "source", b, a),
    ...sideOps(ident, "destination", b, a),
    ...leaf(ident, "inbound_interface", b.inbound_interface, a.inbound_interface),
    ...leaf(ident, "protocol", b.protocol, a.protocol),
    ...leaf(ident, "fwmark", b.fwmark, a.fwmark),
    ...leaf(ident, "set_table", b.table, a.table),
    ...leaf(ident, "set_vrf", b.vrf, a.vrf),
  ];
}

export function ruleDeleteOps(ruleType: LocalRouteType): Op[] {
  return [{ op: `delete_${ruleIdent(ruleType)}` }];
}

// ============================================================================
// Save check
// ============================================================================

export type LocalRouteProblemKey =
  | "ruleNumberRequired"
  | "ruleNumberRange"
  | "ruleNumberTaken"
  | "sourceInvalid"
  | "sourcePortRange"
  | "destinationInvalid"
  | "destinationPortRange"
  | "protocolRange"
  | "fwmarkRange"
  | "matchRequired"
  | "targetRequired"
  | "tableNumberRequired"
  | "tableNumberRange"
  | "vrfRequired";

/** Where the dialog shows each problem: under its form field, or under all the match fields. */
export const PROBLEM_FIELD: Record<LocalRouteProblemKey, keyof LocalRouteRuleForm | "match"> = {
  ruleNumberRequired: "rule_number",
  ruleNumberRange: "rule_number",
  ruleNumberTaken: "rule_number",
  sourceInvalid: "source_addresses",
  sourcePortRange: "source_port",
  destinationInvalid: "destination_addresses",
  destinationPortRange: "destination_port",
  protocolRange: "protocol",
  fwmarkRange: "fwmark",
  matchRequired: "match",
  targetRequired: "target",
  tableNumberRequired: "table",
  tableNumberRange: "table",
  vrfRequired: "vrf",
};

/** An address, or a prefix with no host bits, of the rule's family. */
function isRuleAddress(value: string, ruleType: LocalRouteType): boolean {
  return value.includes("/") ? isFamilyPrefix(value, ruleType) : isFamilyAddress(value, ruleType);
}

/**
 * A rule the device would reject, or commit without routing by it, or null. On edit a value the
 * form left as stored is not rechecked, but the rule still needs a match and a target.
 */
export function localRouteRuleProblem(
  ruleType: LocalRouteType,
  original: LocalRouteRule | null,
  updated: LocalRouteRuleForm,
  caps: Caps,
  /** The family's rule numbers as loaded. */
  existingNumbers: number[],
): SaveIssue<LocalRouteProblemKey> | null {
  const f = normalizeRuleForm(updated);
  const stored = normalizeRuleForm(original ? ruleFormFrom(original) : emptyRuleForm());

  if (!original) {
    if (!f.rule_number) return saveIssue("ruleNumberRequired");
    const range = rangeIssue("ruleNumberRange", f.rule_number, caps.ranges.rule, { value: f.rule_number });
    if (range) return range;
    if (existingNumbers.includes(Number(f.rule_number))) return saveIssue("ruleNumberTaken", { number: f.rule_number });
  }

  const address = (problem: LocalRouteProblemKey, key: "source_addresses" | "destination_addresses") => {
    const refused = addedAddresses(stored[key], f[key]).find((value) => !isRuleAddress(value, ruleType));
    return refused === undefined ? null : saveIssue(problem, { value: refused, type: familyLabel(ruleType) });
  };
  const range = (
    problem: LocalRouteProblemKey,
    key: "source_port" | "destination_port" | "protocol" | "fwmark" | "table",
    bounds: keyof Caps["ranges"],
  ) => (f[key] === stored[key] ? null : rangeIssue(problem, f[key], caps.ranges[bounds], { value: f[key] }));

  const refused =
    address("sourceInvalid", "source_addresses") ??
    range("sourcePortRange", "source_port", "port") ??
    address("destinationInvalid", "destination_addresses") ??
    range("destinationPortRange", "destination_port", "port") ??
    (caps.values.protocols.includes(f.protocol) ? null : range("protocolRange", "protocol", "protocol")) ??
    range("fwmarkRange", "fwmark", "fwmark");
  if (refused) return refused;

  const matches =
    f.source_addresses.length > 0 ||
    f.destination_addresses.length > 0 ||
    [f.source_port, f.destination_port, f.inbound_interface, f.protocol, f.fwmark].some(Boolean);
  if (!matches) return saveIssue("matchRequired");

  if (f.target === "vrf") return f.vrf ? null : saveIssue("vrfRequired");
  if (f.target === "tableNumber") {
    return f.table ? range("tableNumberRange", "table", "table") : saveIssue("tableNumberRequired");
  }
  return f.table ? null : saveIssue("targetRequired");
}
