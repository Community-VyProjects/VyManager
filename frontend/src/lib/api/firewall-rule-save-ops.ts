/** Rule and chain drafts of `firewall ipv4|ipv6`: the ops a save sends and the checks before it. */

import type {
  FirewallBatchOperation,
  FirewallCapabilitiesResponse,
  FirewallChain,
  FirewallRule,
  RuleNodes,
} from "./firewall-family";
import type { FirewallGroup, GroupType } from "./types/firewall-groups";
import { saveIssue, type SaveIssue } from "../save-issue";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { isFqdn } from "../validators/ip-address";
import { isIPv4Address, isIPv4Range } from "../validators/ipv4-address";
import { isIPv4Prefix } from "../validators/ipv4-prefix";
import { isIPv6Address, isIPv6Range } from "../validators/ipv6-address";
import { isIPv6WithLength } from "../validators/ipv6-prefix";
import { isMacAddress } from "../validators/mac-address";
import { firstFreeNumber, inRange, type NumberRange } from "../validators/number-range";
import { isPortMulti } from "../validators/port-multi";

type Caps = FirewallCapabilitiesResponse;
type Op = FirewallBatchOperation;

export type RuleSide = "source" | "destination";
export const RULE_SIDES: readonly RuleSide[] = ["source", "destination"];

/** Description leaves (rule and chain) hold at most this many UTF-8 bytes. */
const DESCRIPTION_MAX_BYTES = 255;

// ============================================================================
// Node names
// ============================================================================

/** First value of a leaf, "" when it is unset or takes no value. */
export function nodeValue(nodes: RuleNodes, node: string): string {
  return nodes[node]?.[0] ?? "";
}

export function hasNode(nodes: RuleNodes, node: string): boolean {
  return Object.prototype.hasOwnProperty.call(nodes, node);
}

/** `text` split at a leading `!` (match everything else). */
export function splitNegation(text: string): { negated: boolean; value: string } {
  return text.startsWith("!") ? { negated: true, value: text.slice(1) } : { negated: false, value: text };
}

const FAMILY_LEAVES: readonly [RegExp, string][] = [
  [/^icmpv6\b/, "icmp"],
  [/\bhop-limit\b/, "ttl"],
];

/** Op names that do not spell the node out; the rest are the node with `_` for spaces and hyphens. */
const SHORT_NAMES: readonly [RegExp, string][] = [
  [/ geoip country-code$/, " geoip country"],
  [/ geoip inverse-match$/, " geoip inverse"],
  [/ group (.+)-group$/, " group $1"],
  [/^add-address-to-group source-address/, "add-address-to-group src"],
  [/^add-address-to-group destination-address/, "add-address-to-group dst"],
  [/^(add-address-to-group (?:src|dst)) address-group$/, "$1 group"],
];

/** The batch op stem of a rule node: `set_rule_<stem>` and `delete_rule_<stem>`. */
export function opStem(node: string): string {
  let name = node;
  for (const [pattern, short] of [...FAMILY_LEAVES, ...SHORT_NAMES]) name = name.replace(pattern, short);
  return name.replace(/[ -]/g, "_");
}

/** `multi:` leaves: one set or delete per value. */
export const MULTI_LEAVES: ReadonlySet<string> = new Set([
  "queue-options",
  "source geoip country-code",
  "destination geoip country-code",
  "source geoip asn",
  "destination geoip asn",
  "connection-mark",
  "conntrack-helper",
  "dscp",
  "dscp-exclude",
  "packet-length",
  "packet-length-exclude",
  "fib lookup",
]);

/** Parent nodes with a delete op: a rule left with an empty one does not commit on 1.5. */
const PARENTS: ReadonlySet<string> = new Set([
  "synproxy",
  "log-options",
  "source",
  "source geoip",
  "source group",
  "destination",
  "destination geoip",
  "destination group",
  "inbound-interface",
  "outbound-interface",
  "tcp",
  "icmp",
  "icmpv6",
  "ttl",
  "hop-limit",
  "gre",
  "gre flags",
  "connection-status",
  "fragment",
  "ipsec",
  "fib",
  "limit",
  "recent",
  "time",
  "set",
  "add-address-to-group",
  "add-address-to-group source-address",
  "add-address-to-group destination-address",
]);

function parentsOf(node: string): string[] {
  const words = node.split(" ");
  return words.slice(1).map((_, i) => words.slice(0, i + 1).join(" ")).filter((parent) => PARENTS.has(parent));
}

// ============================================================================
// Drafts
// ============================================================================

/** What the chain takes: the capability lists are keyed by base chain, custom chains share `name`. */
export function chainKey(chain: string, isCustom: boolean): string {
  return isCustom ? "name" : chain;
}

function under(node: string, parent: string): boolean {
  return node === parent || node.startsWith(`${parent} `);
}

/** Leaves that belong to one action or to `log`; the device refuses them without it. */
const OWNED_BY_ACTION: Record<string, readonly string[]> = {
  jump: ["jump-target"],
  offload: ["offload-target"],
  queue: ["queue", "queue-options"],
  synproxy: ["synproxy"],
};

/**
 * The leaves a draft saves: trimmed, without blanks, without the leaves another action owns and
 * without what the chain lacks. The check and the emit both read this.
 */
export function normalizeRule(draft: RuleNodes, offered: readonly string[]): RuleNodes {
  const allowed = new Set(offered);
  const rule: RuleNodes = {};
  for (const [node, raw] of Object.entries(draft)) {
    if (!allowed.has(node)) continue;
    const values = [...new Set(raw.map((value) => value.trim()).filter(Boolean))];
    if (raw.length > 0 && values.length === 0) continue;
    rule[node] = values;
  }
  const action = nodeValue(rule, "action");
  const drop = (parent: string) => {
    for (const node of Object.keys(rule)) if (under(node, parent)) delete rule[node];
  };
  for (const [owner, leaves] of Object.entries(OWNED_BY_ACTION)) if (action !== owner) leaves.forEach(drop);
  if (!hasNode(rule, "log")) drop("log-options");
  for (const side of RULE_SIDES) {
    const matches = [`${side} geoip country-code`, `${side} geoip asn`].some((node) => hasNode(rule, node));
    if (!matches) delete rule[`${side} geoip inverse-match`];
  }
  return rule;
}

/** Leaves of one side the device refuses together: choosing one clears the others. */
const SIDE_EXCLUSIVE: readonly (readonly string[])[] = [
  ["address", "fqdn", "geoip country-code", "geoip asn"],
  ["address", "group address-group"],
  ["group address-group", "group network-group", "group remote-group", "group domain-group"],
  ["port", "group port-group"],
];

const EXCLUSIVE: readonly (readonly string[])[] = [
  ...RULE_SIDES.flatMap((side) => SIDE_EXCLUSIVE.map((nodes) => nodes.map((node) => `${side} ${node}`))),
  ["inbound-interface name", "inbound-interface group"],
  ["outbound-interface name", "outbound-interface group"],
  ["fragment match-frag", "fragment match-non-frag"],
  ["ipsec match-ipsec", "ipsec match-none"],
  ["ipsec match-ipsec-in", "ipsec match-none-in"],
  ["ipsec match-ipsec-out", "ipsec match-none-out"],
  ...["checksum", "key", "sequence"].map((flag) => [`gre flags ${flag}`, `gre flags ${flag} unset`]),
];

/** The draft with a leaf set (`[]` for a leaf without a value) or, with null, unset. */
export function withNode(draft: RuleNodes, node: string, values: string[] | null): RuleNodes {
  const next = { ...draft };
  if (values === null) {
    delete next[node];
    return next;
  }
  for (const nodes of EXCLUSIVE) {
    if (nodes.includes(node)) nodes.forEach((other) => delete next[other]);
  }
  next[node] = values;
  return next;
}

function sameValues(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value) => b.includes(value));
}

// ============================================================================
// Rule ops
// ============================================================================

/** GRE flags hold `<flag>` (set) or `<flag> unset`; one replaces the other through the flag's own node. */
function deletedNode(node: string): string {
  return node.replace(/^(gre flags \S+) unset$/, "$1");
}

function setOps(node: string, values: readonly string[]): Op[] {
  if (node === "state") return values.map((state) => ({ op: `set_rule_state_${state}` }));
  if (values.length === 0) return [{ op: `set_rule_${opStem(node)}` }];
  return values.map((value) => ({ op: `set_rule_${opStem(node)}`, value }));
}

/**
 * Ops that turn `original` (null for a new rule) into `draft`. Only changed leaves are sent, so a
 * leaf the screen does not know stays on the device. Deletes go first.
 */
export function buildRuleOps(original: RuleNodes | null, draft: RuleNodes, offered: readonly string[]): Op[] {
  const before = original ?? {};
  const after = normalizeRule(draft, offered);
  const deletes = new Map<string, Op>();
  const sets: Op[] = [];
  const remove = (node: string, value?: string) => {
    const op = `delete_rule_${node === "state" ? `state_${value}` : opStem(node)}`;
    deletes.set(`${op} ${value ?? ""}`, value === undefined || node === "state" ? { op } : { op, value });
  };
  const left = Object.keys(after);

  for (const [node, values] of Object.entries(before)) {
    // A leaf the chain is not offered cannot be on this screen: leave it alone.
    if (!offered.includes(node)) continue;
    const next = after[node];
    if (next && sameValues(values, next)) continue;
    const emptied = parentsOf(node).find((parent) => !left.some((kept) => under(kept, parent)));
    if (!next && emptied) remove(emptied);
    else if (node === "state" || MULTI_LEAVES.has(node)) {
      values.filter((value) => !next?.includes(value)).forEach((value) => remove(node, value));
    } else if (!next) remove(deletedNode(node));
    // A flag moves between `syn` and `not syn` and has no delete of its own: all are sent again.
    else if (node === "tcp flags") remove(node);
  }

  for (const [node, values] of Object.entries(after)) {
    const stored = before[node];
    if (stored && sameValues(stored, values)) continue;
    const perValue = node === "state" || MULTI_LEAVES.has(node);
    sets.push(...setOps(node, perValue && stored ? values.filter((value) => !stored.includes(value)) : values));
  }
  return [...deletes.values(), ...sets];
}

/** Ops that create a rule, bare when the draft holds nothing. */
export function buildRuleCreateOps(draft: RuleNodes, offered: readonly string[], isCustom: boolean): Op[] {
  return [{ op: isCustom ? "set_custom_chain_rule" : "set_base_chain_rule" }, ...buildRuleOps(null, draft, offered)];
}

// ============================================================================
// Rule check
// ============================================================================

export type RuleProblemKey =
  | "range"
  | "rangeOrSpan"
  | "dateFormat"
  | "timeFormat"
  | "limitRateFormat"
  | "timeoutFormat"
  | "macFormat"
  | "addressFormat"
  | "addressMaskFormat"
  | "fqdnFormat"
  | "portFormat"
  | DescriptionProblemKey
  | "actionRequired"
  | "jumpTargetRequired"
  | "offloadTargetRequired"
  | "queueFanoutRange"
  | "synproxyProtocol"
  | "synproxyMss"
  | "synproxyState"
  | "logGroupRequired"
  | "macMaskNeedsMac"
  | "portNeedsProtocol"
  | "tcpFlagsNeedTcp"
  | "icmpNeedsProtocol"
  | "recentIncomplete"
  | "fibIncomplete"
  | "greNeedsProtocol"
  | "greKeyChecksum"
  | "greKeyPptp"
  | "greKeyUnset"
  | "timeoutNeedsGroup";

export interface RuleProblem extends SaveIssue<RuleProblemKey> {
  /** Leaf the problem is about: the form opens its tab and names it. */
  node: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** A `YYYY-MM-DD` day that exists; the device checks only the digits and then fails the commit. */
function isDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

/** Digits without a leading zero, in range. */
function numberValid(value: string, range: NumberRange): boolean {
  return /^(0|[1-9]\d*)$/.test(value) && inRange(value, range);
}

function rangedValid(node: string, text: string, range: NumberRange, spans: readonly string[]): boolean {
  const value = node === "mark" ? splitNegation(text).value : text;
  const ends = value.split("-");
  if (ends.length === 2 && spans.includes(node)) {
    return ends.every((end) => numberValid(end, range)) && Number(ends[0]) <= Number(ends[1]);
  }
  return numberValid(value, range);
}

function isAddressMatch(value: string, family: Caps["family"]): boolean {
  const plain = splitNegation(value).value;
  return family === "ipv4"
    ? isIPv4Address(plain) || isIPv4Prefix(plain) || isIPv4Range(plain)
    : isIPv6Address(plain) || isIPv6WithLength(plain) || isIPv6Range(plain);
}

/** What each free-text leaf takes, by the end of its node name. */
function textProblem(node: string, value: string, caps: Caps): RuleProblemKey | null {
  const check = (ok: boolean, problem: RuleProblemKey) => (ok ? null : problem);
  switch (node.replace(/^(source|destination) /, "")) {
    case "address":
      return check(isAddressMatch(value, caps.family), "addressFormat");
    case "address-mask":
      return check(caps.family === "ipv4" ? isIPv4Address(value) : isIPv6Address(value), "addressMaskFormat");
    case "mac-address":
      return check(isMacAddress(splitNegation(value).value), "macFormat");
    case "mac-address-mask":
      return check(isMacAddress(value), "macFormat");
    case "fqdn":
      return check(isFqdn(value), "fqdnFormat");
    case "port":
      return check(isPortMulti(value), "portFormat");
    case "time startdate":
    case "time stopdate":
      return check(isDate(value), "dateFormat");
    case "time starttime":
    case "time stoptime":
      return check(TIME.test(value), "timeFormat");
    case "limit rate": {
      const [amount, unit, ...rest] = value.split("/");
      const ok = numberValid(amount, { min: 1, max: 4294967295 }) && caps.limit_rate_units.includes(unit);
      return check(ok && rest.length === 0, "limitRateFormat");
    }
    case "add-address-to-group source-address timeout":
    case "add-address-to-group destination-address timeout":
      return check(new RegExp(`^[1-9]\\d{0,8}[${caps.timeout_units.join("")}]$`).test(value), "timeoutFormat");
    default:
      return null;
  }
}

/** Protocols that carry an ICMP match in this family. */
const ICMP_PROTOCOLS: Record<Caps["family"], readonly string[]> = {
  ipv4: ["icmp", "1"],
  ipv6: ["icmpv6", "ipv6-icmp", "58"],
};

/** A rule the device would refuse, or null. `original` is the loaded rule: values it still holds are not checked again. */
export function ruleProblem(
  draft: RuleNodes,
  original: RuleNodes | null,
  offered: readonly string[],
  caps: Caps,
): RuleProblem | null {
  const rule = normalizeRule(draft, offered);
  const has = (node: string) => hasNode(rule, node);
  const value = (node: string) => nodeValue(rule, node);
  const problem = (key: RuleProblemKey, node: string, params: RuleProblem["params"] = {}): RuleProblem => ({
    ...saveIssue(key, params),
    node,
  });

  if (!has("action")) return problem("actionRequired", "action");

  for (const [node, values] of Object.entries(rule)) {
    for (const item of values) {
      if (original?.[node]?.includes(item)) continue;
      if (node === "description") {
        const issue = descriptionIssue(item, DESCRIPTION_MAX_BYTES);
        if (issue) return problem(issue.problem, node, issue.params);
      }
      const range = caps.ranges[node];
      if (range && !rangedValid(node, item, range, caps.span_nodes)) {
        const key = caps.span_nodes.includes(node) ? "rangeOrSpan" : "range";
        return problem(key, node, { value: item, min: range.min, max: range.max });
      }
      const text = textProblem(node, item, caps);
      if (text) return problem(text, node, { value: item });
    }
  }

  const protocol = value("protocol");
  const tcp = caps.tcp_protocols.includes(protocol);
  const action = value("action");
  if (action === "jump" && !has("jump-target")) return problem("jumpTargetRequired", "jump-target");
  if (action === "offload" && !has("offload-target")) return problem("offloadTargetRequired", "offload-target");
  if (rule["queue-options"]?.includes("fanout") && !value("queue").includes("-")) {
    return problem("queueFanoutRange", "queue");
  }
  if (action === "synproxy") {
    if (!tcp) return problem("synproxyProtocol", "protocol");
    if (!has("synproxy tcp mss") && !has("synproxy tcp window-scale")) return problem("synproxyMss", "synproxy tcp mss");
    if (has("state")) return problem("synproxyState", "state");
  }
  for (const node of ["log-options queue-threshold", "log-options snapshot-length"]) {
    if (has(node) && !has("log-options group")) return problem("logGroupRequired", node);
  }
  for (const side of RULE_SIDES) {
    if (has(`${side} mac-address-mask`) && !has(`${side} mac-address`)) {
      return problem("macMaskNeedsMac", `${side} mac-address-mask`);
    }
    const port = [`${side} port`, `${side} group port-group`].find(has);
    if (port && !caps.port_protocols.includes(protocol)) return problem("portNeedsProtocol", port);
    const entry = `add-address-to-group ${side}-address`;
    if (has(`${entry} timeout`) && !has(`${entry} address-group`)) {
      return problem("timeoutNeedsGroup", `${entry} timeout`);
    }
  }
  if (has("tcp flags") && !tcp) return problem("tcpFlagsNeedTcp", "tcp flags");

  const icmp = Object.keys(rule).find((node) => under(node, caps.family === "ipv4" ? "icmp" : "icmpv6"));
  if (icmp && !["", "all", ...ICMP_PROTOCOLS[caps.family]].includes(protocol) && !protocol.startsWith("!")) {
    return problem("icmpNeedsProtocol", icmp);
  }

  if (has("recent count") !== has("recent time")) {
    return problem("recentIncomplete", has("recent count") ? "recent time" : "recent count");
  }
  if (has("fib lookup") !== has("fib match route-type")) {
    return problem("fibIncomplete", has("fib lookup") ? "fib match route-type" : "fib lookup");
  }

  const gre = Object.keys(rule).find((node) => under(node, "gre"));
  if (gre && !["gre", "47"].includes(protocol)) return problem("greNeedsProtocol", gre);
  if (has("gre key")) {
    if (value("gre version") === "pptp") return problem("greKeyPptp", "gre key");
    if (has("gre flags key unset")) return problem("greKeyUnset", "gre key");
    if (!has("gre flags checksum") && !has("gre flags checksum unset")) return problem("greKeyChecksum", "gre key");
  }
  return null;
}

/** Number of a chain's first rule: it leaves room above it. */
const FIRST_RULE = 10;

/** The number a new rule gets: past the last one, else the first free one; null when the chain is full. */
export function nextRuleNumber(rules: readonly FirewallRule[], range: NumberRange): number | null {
  const used = rules.map((rule) => rule.rule_number);
  return firstFreeNumber(used, Math.max(FIRST_RULE - 1, ...used) + 1, range) ?? firstFreeNumber(used, range.min, range);
}

// ============================================================================
// Groups
// ============================================================================

/** Group list of each `group <type>` leaf in this family, by the group's type in the groups config. */
export function groupTypeOf(leaf: string, family: Caps["family"]): GroupType {
  const v6 = family === "ipv6";
  switch (leaf) {
    case "address-group":
      return v6 ? "ipv6-address-group" : "address-group";
    case "network-group":
      return v6 ? "ipv6-network-group" : "network-group";
    case "dynamic-address-group":
      return v6 ? "dynamic-ipv6-address-group" : "dynamic-address-group";
    default:
      return leaf as GroupType;
  }
}

export function groupNames(groups: readonly FirewallGroup[], leaf: string, family: Caps["family"]): string[] {
  const type = groupTypeOf(leaf, family);
  return groups.filter((group) => group.type === type).map((group) => group.name);
}

// ============================================================================
// Chains
// ============================================================================

export interface ChainDraft {
  description: string;
  default_action: string;
  default_jump_target: string;
  default_log: boolean;
  disable_conntrack: boolean;
}

export function chainDraftFrom(chain: FirewallChain | null): ChainDraft {
  return {
    description: chain?.description ?? "",
    default_action: chain?.default_action ?? "",
    default_jump_target: chain?.default_jump_target ?? "",
    default_log: chain?.default_log ?? false,
    disable_conntrack: chain?.disable_conntrack ?? false,
  };
}

const CHAIN_LEAVES: readonly [keyof ChainDraft, string][] = [
  ["description", "description"],
  ["default_action", "default-action"],
  ["default_jump_target", "default-jump-target"],
  ["default_log", "default-log"],
  ["disable_conntrack", "disable-conntrack"],
];

/** A jump target goes with default action jump: leaving jump deletes it. */
function normalizeChain(draft: ChainDraft): ChainDraft {
  const action = draft.default_action.trim();
  return {
    ...draft,
    description: draft.description.trim(),
    default_action: action,
    default_jump_target: action === "jump" ? draft.default_jump_target.trim() : "",
  };
}

/** Ops that turn `original` (null for a new custom chain) into `draft`; `offered` is the chain's `chain_nodes`. */
export function buildChainOps(
  original: FirewallChain | null,
  draft: ChainDraft,
  offered: readonly string[],
  isCustom: boolean,
): Op[] {
  const before = chainDraftFrom(original);
  const after = normalizeChain(draft);
  const prefix = isCustom ? "custom_chain" : "base_chain";
  const ops: Op[] = original ? [] : [{ op: "set_custom_chain" }];
  for (const [field, node] of CHAIN_LEAVES) {
    const next = after[field];
    if (!offered.includes(node) || next === before[field]) continue;
    if (!next) ops.push({ op: `delete_${prefix}_${field}` });
    else ops.push({ op: `set_${prefix}_${field}`, ...(typeof next === "string" ? { value: next } : {}) });
  }
  return ops;
}

export type ChainProblemKey =
  | "nameRequired"
  | "nameInvalid"
  | "nameReserved"
  | "nameExists"
  | "defaultJumpTargetRequired"
  | DescriptionProblemKey;

export function chainProblem(original: FirewallChain | null, draft: ChainDraft): SaveIssue<ChainProblemKey> | null {
  const next = normalizeChain(draft);
  if (next.description !== (original?.description ?? "")) {
    const issue = descriptionIssue(next.description, DESCRIPTION_MAX_BYTES);
    if (issue) return issue;
  }
  return next.default_action === "jump" && !next.default_jump_target ? saveIssue("defaultJumpTargetRequired") : null;
}

/** Name check of a new custom chain (trimmed; tag names are case-sensitive). */
export function chainNameProblem(
  name: string,
  existing: readonly string[],
  caps: Caps,
): SaveIssue<ChainProblemKey> | null {
  const value = name.trim();
  if (!value) return saveIssue("nameRequired");
  if (!new RegExp(`^(?:${caps.chain_name_pattern})$`).test(value)) return saveIssue("nameInvalid");
  // Counters, separators and links name a chain without saying whether it is a base chain.
  if (caps.base_chains.includes(value)) return saveIssue("nameReserved");
  return existing.includes(value) ? saveIssue("nameExists", { name: value }) : null;
}
