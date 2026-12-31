import type {
  BatchOperation,
  LBCapabilities,
  WANConfig,
  WANHealthTest,
  WANInterfaceHealth,
  WANRule,
  WANRuleEndpoint,
} from "./load-balancing";
import { FIRST_LB_RULE, newRuleNumberIssue, SEPARATOR } from "./load-balancing-save-ops";
import { inverted, plain, withInvert } from "./nat-save-ops";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import { nextRuleNumber } from "../rule-list";
import { changedValue, flag, invertibleText, leaf, multi, op, rawText, requiredLeaf, text, whileShown, wholeLeaf } from "../save-ops";
import { changedNumberIssue, firstIssue, firstRangeIssue, saveIssue, type FieldRangeIssue, type SaveIssue } from "../save-issue";
import { quoteIn } from "../validators/config-value";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { isAddressMatch, splitNegation } from "../validators/firewall-values";
import { isIPv4Address } from "../validators/ipv4-address";
import { idPastHighest, wholeText, type NumberRange } from "../validators/number-range";
import { isPortMulti } from "../validators/port-multi";

type Op = BatchOperation;

// ============================================================================
// Issues
// ============================================================================

/** The numeric fields a range issue names; the screen maps each to its label. */
export type WanField =
  | "failure_count"
  | "success_count"
  | "resp_time"
  | "ttl_limit"
  | "rule_id"
  | "protocol"
  | "weight"
  | "burst"
  | "rate";

/** Each is a key of `wanLoadBalancing.issues`. */
export type WanProblemKey =
  | "healthRequired"
  | "nexthopRequired"
  | "nexthopInvalid"
  | "targetInvalid"
  | "scriptRequired"
  | "scriptInvalid"
  | "ruleNumberRequired"
  | "inboundRequired"
  | "outboundRequired"
  | "protocolNotInvertible"
  | "groupRequired"
  | "addressInvalid"
  | "portInvalid";

/** Each is a key of `common`. */
export type WanCommonProblemKey = DescriptionProblemKey | "alreadyConfigured" | "duplicateName" | "interfaceNameRequired";

/** What part of the form an issue is in: a health test, an outbound interface (position from 1), or a side of the match. */
export type WanIssueRow =
  | { kind: "test"; id: string }
  | { kind: "outbound"; n: number; name: string }
  | { kind: WanSide };

export type WanIssue = (SaveIssue<WanProblemKey> | SaveIssue<WanCommonProblemKey> | FieldRangeIssue<WanField>) & {
  row?: WanIssueRow;
};

function inRow(row: WanIssueRow, issue: WanIssue | null): WanIssue | null {
  return issue && { ...issue, row };
}

/** A script path with its arguments: VyOS takes any text without a quote or a control character. */
function changedScriptIssue(before: string, after: string): WanIssue | null {
  const script = changedValue(before, after);
  return script && (quoteIn(script) || /\p{Cc}/u.test(script)) ? saveIssue("scriptInvalid") : null;
}

// ============================================================================
// Interface health
// ============================================================================

/** The `nexthop` that is not an address: the router takes the gateway from the DHCP lease. */
export const NEXTHOP_DHCP = "dhcp";

export interface WanTestDraft {
  test_id: string;
  /** Blank is the router's default type. */
  type: string;
  target: string;
  resp_time: string;
  ttl_limit: string;
  test_script: string;
}

export interface WanHealthDraft {
  interface: string;
  nexthop: string;
  failure_count: string;
  success_count: string;
  tests: WanTestDraft[];
}

const TEST_LEAVES = ["target", "resp_time", "ttl_limit", "test_script"] as const;
type WanTestLeaf = (typeof TEST_LEAVES)[number];

/** The test types that read each leaf; the others ignore it. */
const LEAF_TYPES: Record<WanTestLeaf, readonly string[]> = {
  target: ["ping", "ttl"],
  resp_time: ["ping", "ttl"],
  ttl_limit: ["ttl"],
  test_script: ["user-defined"],
};

/** Whether a test of this type reads the leaf; an unset type is the router's default. */
export function wanTestTakes(field: WanTestLeaf, type: string, caps: LBCapabilities): boolean {
  return LEAF_TYPES[field].includes(text(type) || caps.defaults.wan_test_type);
}

function testDraft(test: WANHealthTest): WanTestDraft {
  return {
    test_id: test.test_id,
    type: rawText(test.type),
    target: rawText(test.target),
    resp_time: rawText(test.resp_time),
    ttl_limit: rawText(test.ttl_limit),
    test_script: rawText(test.test_script),
  };
}

/**
 * A new health test, numbered past the ones in the form and the stored ones: a stored number the
 * edit removed is not used again, or the new test would keep its leaves.
 */
export function newWanTest(original: WANInterfaceHealth | null, tests: readonly WanTestDraft[], range: NumberRange): WanTestDraft {
  const used = [...tests, ...(original?.tests ?? [])].map((test) => test.test_id);
  return { test_id: idPastHighest(used, 1, range), type: "", target: "", resp_time: "", ttl_limit: "", test_script: "" };
}

/** The dialog's draft of an interface's health check; null is a new one, with one test. */
export function wanHealthDraft(health: WANInterfaceHealth | null, caps: LBCapabilities): WanHealthDraft {
  return {
    interface: rawText(health?.interface),
    nexthop: health ? rawText(health.nexthop) : CUSTOM_UNTYPED,
    failure_count: rawText(health?.failure_count),
    success_count: rawText(health?.success_count),
    tests: health ? health.tests.map(testDraft) : [newWanTest(null, [], caps.ranges.wan_test_id)],
  };
}

function readTest(test: WanTestDraft): WanTestDraft {
  return {
    test_id: test.test_id,
    type: text(test.type),
    target: text(test.target),
    resp_time: wholeText(test.resp_time),
    ttl_limit: wholeText(test.ttl_limit),
    test_script: text(test.test_script),
  };
}

function readHealth(draft: WanHealthDraft) {
  return {
    nexthop: text(draft.nexthop),
    failure_count: wholeText(draft.failure_count),
    success_count: wholeText(draft.success_count),
    tests: new Map(draft.tests.map((test) => [test.test_id, readTest(test)])),
  };
}

const NO_TEST: WanTestDraft = { test_id: "", type: "", target: "", resp_time: "", ttl_limit: "", test_script: "" };

/** The stored and the wanted values. A leaf the test's type does not read is not the draft's to change. */
function healthChange(original: WANInterfaceHealth | null, draft: WanHealthDraft, caps: LBCapabilities) {
  const before = readHealth(wanHealthDraft(original, caps));
  if (!original) before.tests.clear();
  const after = readHealth(draft);
  for (const [id, test] of after.tests) {
    const was = before.tests.get(id) ?? NO_TEST;
    for (const field of TEST_LEAVES) {
      const shown = wanTestTakes(field, test.type, caps);
      test[field] = whileShown(shown, wanTestTakes(field, was.type, caps), test[field], was[field], "");
    }
    // The type has no delete, so going back to the default sets it.
    if (!test.type && was.type) test.type = caps.defaults.wan_test_type;
  }
  return { before, after };
}

function testIssue(before: WanTestDraft | undefined, after: WanTestDraft, caps: LBCapabilities): WanIssue | null {
  const was = before ?? NO_TEST;
  const target = changedValue(was.target, after.target);
  if (target && !isIPv4Address(target)) return saveIssue("targetInvalid", { value: target });
  if (wanTestTakes("test_script", after.type, caps) && !after.test_script) {
    const stored = before !== undefined && wanTestTakes("test_script", was.type, caps) && !was.test_script;
    if (!stored) return saveIssue("scriptRequired");
  }
  return changedScriptIssue(was.test_script, after.test_script)
    ?? changedNumberIssue<"resp_time" | "ttl_limit">(was, after, { resp_time: caps.ranges.wan_resp_time, ttl_limit: caps.ranges.wan_ttl_limit });
}

/** The first reason an interface's health check cannot be saved. Only what the draft adds or changes is checked. */
export function wanHealthIssue(
  original: WANInterfaceHealth | null, draft: WanHealthDraft, configured: readonly WANInterfaceHealth[], caps: LBCapabilities,
): WanIssue | null {
  const { before, after } = healthChange(original, draft, caps);
  return firstIssue<WanIssue>(
    () => {
      if (original) return null;
      const name = text(draft.interface);
      if (!name) return saveIssue("interfaceNameRequired");
      return configured.some((item) => item.interface === name) ? saveIssue("alreadyConfigured", { name }) : null;
    },
    () => {
      if (after.nexthop === CUSTOM_UNTYPED || (!after.nexthop && (!original || before.nexthop))) return saveIssue("nexthopRequired");
      const nexthop = changedValue(before.nexthop, after.nexthop);
      return nexthop && nexthop !== NEXTHOP_DHCP && !isIPv4Address(nexthop) ? saveIssue("nexthopInvalid", { value: nexthop }) : null;
    },
    () => changedNumberIssue<"failure_count" | "success_count">(before, after, {
      failure_count: caps.ranges.wan_failure_count, success_count: caps.ranges.wan_success_count,
    }),
    ...[...after.tests].map(([id, test]) => () => inRow({ kind: "test", id }, testIssue(before.tests.get(id), test, caps))),
  );
}

/** The ops of a health check save, under its interface as the batch item. */
export function wanHealthSaveOps(original: WANInterfaceHealth | null, draft: WanHealthDraft, caps: LBCapabilities): Op[] {
  const { before, after } = healthChange(original, draft, caps);
  const ops: Op[] = [];
  if (!original) ops.push(op("create_wan_interface_health"));
  // The commit fails on a health check with no next hop, so it is replaced, never deleted.
  requiredLeaf(ops, "set_wan_interface_health_nexthop", original ? before.nexthop : "", after.nexthop);
  wholeLeaf(
    ops, "set_wan_interface_health_failure_count", "delete_wan_interface_health_failure_count", before.failure_count, after.failure_count,
  );
  wholeLeaf(
    ops, "set_wan_interface_health_success_count", "delete_wan_interface_health_success_count", before.success_count, after.success_count,
  );

  for (const id of before.tests.keys()) if (!after.tests.has(id)) ops.push(op("delete_wan_interface_health_test", id));
  for (const [id, test] of after.tests) {
    const was = before.tests.get(id);
    if (!was) ops.push(op("create_wan_interface_health_test", id));
    requiredLeaf(ops, "set_wan_interface_health_test_type", was?.type, test.type, id, SEPARATOR);
    leaf(
      ops, "set_wan_interface_health_test_target", "delete_wan_interface_health_test_target", was?.target, test.target, id, SEPARATOR,
    );
    wholeLeaf(
      ops, "set_wan_interface_health_test_resp_time", "delete_wan_interface_health_test_resp_time",
      was?.resp_time, test.resp_time, id, SEPARATOR,
    );
    wholeLeaf(
      ops, "set_wan_interface_health_test_ttl_limit", "delete_wan_interface_health_test_ttl_limit",
      was?.ttl_limit, test.ttl_limit, id, SEPARATOR,
    );
    leaf(
      ops, "set_wan_interface_health_test_script", "delete_wan_interface_health_test_script",
      was?.test_script, test.test_script, id, SEPARATOR,
    );
  }
  return ops;
}

// ============================================================================
// Rules
// ============================================================================

export type WanSide = "source" | "destination";
export const WAN_SIDES: readonly WanSide[] = ["source", "destination"];

const GROUPS = ["address_group", "network_group", "domain_group", "port_group"] as const;
/** The ways to match the address of a side; VyOS takes one of them. */
export const WAN_ADDRESS_MATCHES = ["address", "address_group", "network_group", "domain_group"] as const;
/** The ways to match the port of a side; VyOS takes one of them. */
export const WAN_PORT_MATCHES = ["port", "port_group"] as const;
const LIMIT_LEAVES = ["burst", "period", "rate", "threshold"] as const;

export type WanAddressMatch = (typeof WAN_ADDRESS_MATCHES)[number];
export type WanPortMatch = (typeof WAN_PORT_MATCHES)[number];

/** One side of the match. Every value may start with `!`, which inverts it. */
export interface WanSideDraft extends Record<WanAddressMatch | WanPortMatch, string> {
  address_match: WanAddressMatch;
  port_match: WanPortMatch;
}

export interface WanOutboundDraft {
  interface: string;
  weight: string;
}

export interface WanRuleDraft extends Record<WanSide, WanSideDraft> {
  rule_id: string;
  description: string;
  inbound_interface: string;
  protocol: string;
  exclude: boolean;
  failover: boolean;
  per_packet_balancing: boolean;
  interfaces: WanOutboundDraft[];
  burst: string;
  period: string;
  rate: string;
  threshold: string;
}

export const emptyOutboundDraft = (): WanOutboundDraft => ({ interface: "", weight: "" });

function sideDraft(side: WANRuleEndpoint | null | undefined): WanSideDraft {
  const values = {
    address: rawText(side?.address),
    port: rawText(side?.port),
    address_group: rawText(side?.group?.address_group),
    network_group: rawText(side?.group?.network_group),
    domain_group: rawText(side?.group?.domain_group),
    port_group: rawText(side?.group?.port_group),
  };
  return {
    ...values,
    address_match: WAN_ADDRESS_MATCHES.find((match) => values[match]) ?? "address",
    port_match: WAN_PORT_MATCHES.find((match) => values[match]) ?? "port",
  };
}

/** The dialog's draft of a rule; null is a new one, numbered past `rules`, with one blank outbound row. */
export function wanRuleDraft(rule: WANRule | null, rules: readonly WANRule[], caps: LBCapabilities): WanRuleDraft {
  return {
    rule_id: rule?.rule_id ?? nextRuleNumber(rules.map((item) => item.rule_id), caps.ranges.wan_rule_id, FIRST_LB_RULE),
    description: rawText(rule?.description),
    inbound_interface: rawText(rule?.inbound_interface),
    protocol: rawText(rule?.protocol),
    exclude: rule?.exclude ?? false,
    failover: rule?.failover ?? false,
    per_packet_balancing: rule?.per_packet_balancing ?? false,
    interfaces: rule ? rule.interfaces.map((item) => ({ interface: item.interface, weight: rawText(item.weight) })) : [emptyOutboundDraft()],
    burst: rawText(rule?.limit?.burst),
    period: rawText(rule?.limit?.period),
    rate: rawText(rule?.limit?.rate),
    threshold: rawText(rule?.limit?.threshold),
    source: sideDraft(rule?.source),
    destination: sideDraft(rule?.destination),
  };
}

function readSide(side: WanSideDraft): WanSideDraft {
  const values = { ...side };
  for (const field of [...WAN_ADDRESS_MATCHES, ...WAN_PORT_MATCHES]) values[field] = invertibleText(side[field]);
  return values;
}

function readRule(draft: WanRuleDraft) {
  return {
    rule_id: wholeText(draft.rule_id),
    description: text(draft.description),
    inbound_interface: text(draft.inbound_interface),
    protocol: wholeText(invertibleText(draft.protocol)),
    exclude: draft.exclude,
    failover: draft.failover,
    per_packet_balancing: draft.per_packet_balancing,
    /** Outbound interface to its weight. */
    interfaces: new Map(draft.interfaces.filter((row) => text(row.interface)).map((row) => [text(row.interface), wholeText(row.weight)])),
    burst: wholeText(draft.burst),
    period: text(draft.period),
    rate: wholeText(draft.rate),
    threshold: text(draft.threshold),
    source: readSide(draft.source),
    destination: readSide(draft.destination),
  };
}

type RuleValues = ReturnType<typeof readRule>;

/** Whether the protocol can be inverted: neither an unset one nor `all`, which leaves nothing to match, can. */
export function protocolTakesInvert(protocol: string): boolean {
  const name = plain(protocol);
  return name !== "" && name !== "all";
}

/** `withInvert` for a match value: an empty one takes no inversion, or a lone `!` is left. */
export function invertMatch(value: string, on: boolean): string {
  return plain(value) && withInvert(value, on);
}

/** Text typed for a match value: a `!` typed first or ticked before stays while the text is retyped, also while it is empty. */
export function typedMatch(value: string, typed: string): string {
  return withInvert(typed, inverted(value) || inverted(typed));
}

/** Whether a rule with this protocol commits with a port or a port group. */
export function wanTakesPorts(protocol: string, caps: LBCapabilities): boolean {
  return caps.values.wan_port_protocols.includes(invertibleText(protocol));
}

/** The stored and the wanted values of a rule. A leaf the dialog does not show is not the draft's to change. */
function ruleChange(original: WANRule | null, draft: WanRuleDraft, caps: LBCapabilities) {
  const before = readRule(wanRuleDraft(original, [], caps));
  const after = readRule(draft);
  // The commit fails on an excluded rule with failover or a limit.
  const balanced = !after.exclude;
  const wasBalanced = !before.exclude;
  after.failover = whileShown(balanced, wasBalanced, after.failover, before.failover, false);
  for (const field of LIMIT_LEAVES) after[field] = whileShown(balanced, wasBalanced, after[field], before[field], "");

  const ports = wanTakesPorts(after.protocol, caps);
  const hadPorts = wanTakesPorts(before.protocol, caps);
  for (const name of WAN_SIDES) {
    const side = after[name];
    const was = before[name];
    // Another match clears the one it replaces.
    for (const field of WAN_ADDRESS_MATCHES) {
      if (field !== side.address_match) side[field] = side.address_match === was.address_match ? was[field] : "";
    }
    for (const field of WAN_PORT_MATCHES) {
      if (field !== side.port_match) side[field] = side.port_match === was.port_match ? was[field] : "";
      side[field] = whileShown(ports, hadPorts, side[field], was[field], "");
    }
  }
  return { before, after, ports };
}

function outboundIssue(draft: WanRuleDraft, before: RuleValues, caps: LBCapabilities): WanIssue | null {
  const seen = new Set<string>();
  for (const [index, row] of draft.interfaces.entries()) {
    const name = text(row.interface);
    const weight = wholeText(row.weight);
    if (!name && !weight) continue;
    const at: WanIssueRow = { kind: "outbound", n: index + 1, name };
    if (!name) return inRow(at, saveIssue("interfaceNameRequired"));
    if (seen.has(name)) return saveIssue("duplicateName", { name });
    seen.add(name);
    const issue = changedNumberIssue<"weight">({ weight: before.interfaces.get(name) ?? "" }, { weight }, { weight: caps.ranges.wan_weight });
    if (issue) return inRow(at, issue);
  }
  return null;
}

function sideIssue(before: WanSideDraft, after: WanSideDraft, ports: boolean): WanIssue | null {
  if (after.address_match !== "address" && !after[after.address_match]) return saveIssue("groupRequired");
  const address = changedValue(before.address, after.address);
  if (address && !isAddressMatch(address, "ipv4")) return saveIssue("addressInvalid", { value: address });
  if (!ports) return null;
  if (after.port_match === "port_group" && !after.port_group) return saveIssue("groupRequired");
  const port = changedValue(before.port, after.port);
  return port && !isPortMulti(port) ? saveIssue("portInvalid", { value: port }) : null;
}

/** The first reason a rule cannot be saved. Only what the draft adds or changes is checked. */
export function wanRuleIssue(
  original: WANRule | null, draft: WanRuleDraft, wan: Pick<WANConfig, "rules" | "interface_health">, caps: LBCapabilities,
): WanIssue | null {
  const { before, after, ports } = ruleChange(original, draft, caps);
  return firstIssue<WanIssue>(
    () => (original ? null : newRuleNumberIssue(after.rule_id, wan.rules, caps.ranges.wan_rule_id)),
    () => (!original && wan.interface_health.length === 0 ? saveIssue("healthRequired") : null),
    () => descriptionIssue(changedValue(before.description, after.description) ?? ""),
    () => (!after.inbound_interface && (!original || before.inbound_interface) ? saveIssue("inboundRequired") : null),
    () => {
      const protocol = changedValue(before.protocol, after.protocol);
      // The CLI takes a number beside the served names.
      if (protocol && inverted(protocol) && !protocolTakesInvert(protocol)) return saveIssue("protocolNotInvertible", { value: plain(protocol) });
      if (!protocol || caps.values.wan_protocols.includes(splitNegation(protocol).value)) return null;
      return firstRangeIssue({ protocol }, { protocol: caps.ranges.wan_protocol });
    },
    () => outboundIssue(draft, before, caps),
    () => {
      const idle = (rule: RuleValues) => !rule.exclude && rule.interfaces.size === 0;
      return idle(after) && !(original && idle(before)) ? saveIssue("outboundRequired") : null;
    },
    () => changedNumberIssue<"burst" | "rate">(before, after, { burst: caps.ranges.wan_burst, rate: caps.ranges.wan_rate }),
    ...WAN_SIDES.map((side) => () => inRow({ kind: side }, sideIssue(before[side], after[side], ports))),
  );
}

function limitOps(ops: Op[], original: WANRule | null, before: RuleValues, after: RuleValues): void {
  const limited = (rule: RuleValues) => LIMIT_LEAVES.some((field) => rule[field]);
  // An empty `limit` node counts for the commit of an excluded rule, so the last leaf takes the node along.
  const excluded = after.exclude && !before.exclude;
  if (original?.limit && !limited(after) && (limited(before) || excluded)) {
    ops.push(op("delete_wan_rule_limit"));
    return;
  }
  for (const field of LIMIT_LEAVES) leaf(ops, `set_wan_rule_limit_${field}`, `delete_wan_rule_limit_${field}`, before[field], after[field]);
}

function sideOps(ops: Op[], side: WanSide, before: WanSideDraft, after: WanSideDraft): void {
  const grouped = (values: WanSideDraft) => GROUPS.some((field) => values[field]);
  const matches = (values: WanSideDraft) => grouped(values) || values.address !== "" || values.port !== "";
  if (matches(before) && !matches(after)) {
    ops.push(op(`delete_wan_rule_${side}`));
    return;
  }
  leaf(ops, `set_wan_rule_${side}_address`, `delete_wan_rule_${side}_address`, before.address, after.address);
  leaf(ops, `set_wan_rule_${side}_port`, `delete_wan_rule_${side}_port`, before.port, after.port);
  if (grouped(before) && !grouped(after)) {
    ops.push(op(`delete_wan_rule_${side}_group`));
    return;
  }
  for (const kind of ["address", "network", "domain", "port"] as const) {
    leaf(
      ops, `set_wan_rule_${side}_group_${kind}`, `delete_wan_rule_${side}_group_${kind}`, before[`${kind}_group`], after[`${kind}_group`],
    );
  }
}

/** The ops of a rule save, under its number as the batch item. */
export function wanRuleSaveOps(original: WANRule | null, draft: WanRuleDraft, caps: LBCapabilities): Op[] {
  const { before, after } = ruleChange(original, draft, caps);
  const ops: Op[] = [];
  if (!original) ops.push(op("create_wan_rule"));
  leaf(ops, "set_wan_rule_description", "delete_wan_rule_description", before.description, after.description);
  // The commit fails on a rule with no inbound interface, so it is replaced, never deleted.
  requiredLeaf(ops, "set_wan_rule_inbound_interface", before.inbound_interface, after.inbound_interface);
  leaf(ops, "set_wan_rule_protocol", "delete_wan_rule_protocol", before.protocol, after.protocol);
  flag(ops, "set_wan_rule_exclude", "delete_wan_rule_exclude", before.exclude, after.exclude);
  flag(ops, "set_wan_rule_failover", "delete_wan_rule_failover", before.failover, after.failover);
  flag(
    ops, "set_wan_rule_per_packet_balancing", "delete_wan_rule_per_packet_balancing",
    before.per_packet_balancing, after.per_packet_balancing,
  );

  multi(ops, "set_wan_rule_interface", "delete_wan_rule_interface", before.interfaces.keys(), after.interfaces.keys());
  for (const [name, weight] of after.interfaces) {
    wholeLeaf(
      ops, "set_wan_rule_interface_weight", "delete_wan_rule_interface_weight", before.interfaces.get(name), weight, name, SEPARATOR,
    );
  }

  limitOps(ops, original, before, after);
  for (const side of WAN_SIDES) sideOps(ops, side, before[side], after[side]);
  return ops;
}

// ============================================================================
// Global settings
// ============================================================================

export interface WanGlobalsDraft {
  disable_source_nat: boolean;
  enable_local_traffic: boolean;
  flush_connections: boolean;
  only_default_route: boolean;
  sticky_inbound: boolean;
  hook: string;
}

export function wanGlobalsDraft(wan: WANConfig): WanGlobalsDraft {
  return {
    disable_source_nat: wan.disable_source_nat,
    enable_local_traffic: wan.enable_local_traffic,
    flush_connections: wan.flush_connections,
    only_default_route: wan.only_default_route,
    sticky_inbound: wan.sticky_connections.inbound,
    hook: rawText(wan.hook),
  };
}

function hasSettings(draft: WanGlobalsDraft): boolean {
  return Object.values({ ...draft, hook: text(draft.hook) }).some(Boolean);
}

/** Whether the section holds rules or settings, which VyOS refuses without an interface health check. */
export function wanNeedsHealth(wan: WANConfig): boolean {
  return wan.rules.length > 0 || hasSettings(wanGlobalsDraft(wan));
}

export function wanGlobalsIssue(wan: WANConfig, draft: WanGlobalsDraft): WanIssue | null {
  if (wan.interface_health.length === 0 && hasSettings(draft)) return saveIssue("healthRequired");
  return changedScriptIssue(rawText(wan.hook), draft.hook);
}

/** The ops of the global settings; none of them takes a batch item. */
export function wanGlobalsSaveOps(wan: WANConfig, draft: WanGlobalsDraft, caps: LBCapabilities): Op[] {
  const before = wanGlobalsDraft(wan);
  const ops: Op[] = [];
  flag(ops, "set_wan_disable_source_nat", "delete_wan_disable_source_nat", before.disable_source_nat, draft.disable_source_nat);
  flag(ops, "set_wan_enable_local_traffic", "delete_wan_enable_local_traffic", before.enable_local_traffic, draft.enable_local_traffic);
  flag(ops, "set_wan_flush_connections", "delete_wan_flush_connections", before.flush_connections, draft.flush_connections);
  if (caps.features.wan_only_default_route.supported) {
    flag(ops, "set_wan_only_default_route", "delete_wan_only_default_route", before.only_default_route, draft.only_default_route);
  }
  // `inbound` is all the node holds, and the node is what is deleted.
  flag(ops, "set_wan_sticky_connections_inbound", "delete_wan_sticky_connections", before.sticky_inbound, draft.sticky_inbound);
  leaf(ops, "set_wan_hook", "delete_wan_hook", before.hook, draft.hook);
  return ops;
}
