import type { BatchOperation, LBRanges, WANInterfaceHealth, WANRule } from "./load-balancing";
import { wholeLeaf } from "../save-ops";
import { rangeIssue, saveIssue, type FieldRangeIssue, type SaveIssue } from "../save-issue";
import { firstFreeNumber, wholeOrNull, wholeText, type NumberRange } from "../validators/number-range";

/** The WAN fields a range check names; the capabilities serve each as `wan_<field>`. */
type WanRangeField = "failure_count" | "success_count" | "rule_id" | "weight" | "burst" | "rate";

interface WanRangeIssue<F extends WanRangeField> extends FieldRangeIssue<F> {
  /** The outbound interface a weight belongs to. */
  interface?: string;
}

/** The first value outside its served range, read as the emit sends it. A blank value is unset and passes. */
function firstWanProblem<F extends WanRangeField>(
  ranges: LBRanges | null | undefined,
  checks: [field: F, value: string | null | undefined, iface?: string][],
): WanRangeIssue<F> | SaveIssue<"capabilitiesMissing"> | null {
  if (!ranges) return saveIssue("capabilitiesMissing");
  for (const [field, value, iface] of checks) {
    const issue = rangeIssue("rangeError", wholeText(value), ranges[`wan_${field}`]);
    if (issue) return { ...issue, field, interface: iface };
  }
  return null;
}

/** `original` is null for a new rule: only then is the typed number checked, an edit keeps the stored one. */
export function wanRuleRangeProblem(
  original: WANRule | null, rule: WANRule, ranges: LBRanges | null | undefined,
): WanRangeIssue<"rule_id" | "weight" | "burst" | "rate"> | SaveIssue<"capabilitiesMissing"> | null {
  return firstWanProblem(ranges, [
    ["rule_id", original ? null : rule.rule_id],
    ...rule.interfaces.map((item): ["weight", string | null, string] => ["weight", item.weight, item.interface]),
    ["burst", rule.limit?.burst],
    ["rate", rule.limit?.rate],
  ]);
}

/** The first weight typed on an outbound row with no interface; the save skips only a blank row. */
export function weightWithoutInterface(rows: readonly { interface: string; weight: string }[]): string | null {
  return rows.find((row) => !row.interface.trim() && row.weight.trim())?.weight.trim() ?? null;
}

/** Whether a new rule's number is a configured one, in any padding: its save would merge into that rule. */
export function wanRuleIdTaken(ruleId: string, existingIds: readonly string[]): boolean {
  return existingIds.some((id) => wholeText(id) === wholeText(ruleId));
}

export function wanInterfaceRangeProblem(
  iface: WANInterfaceHealth, ranges: LBRanges | null | undefined,
): WanRangeIssue<"failure_count" | "success_count"> | SaveIssue<"capabilitiesMissing"> | null {
  return firstWanProblem(ranges, [
    ["failure_count", iface.failure_count],
    ["success_count", iface.success_count],
  ]);
}

/** The number of a new health test: one past the highest, else the first free one. */
export function nextWanTestId(testIds: string[], range: NumberRange): number | null {
  const used = testIds.map((id) => Number(wholeText(id)));
  const next = Math.max(0, ...used) + 1;
  return firstFreeNumber(used, next, range) ?? firstFreeNumber(used, 1, range);
}

/** The two health counters of a WAN interface; `original` is null for a new one. */
export function appendWanCountOps(ops: BatchOperation[], original: WANInterfaceHealth | null, updated: WANInterfaceHealth): void {
  for (const field of ["failure_count", "success_count"] as const) {
    wholeLeaf(
      ops, `set_wan_interface_health_${field}`, `delete_wan_interface_health_${field}`, original?.[field], updated[field],
    );
  }
}

export interface WANGlobalsSettings {
  disable_source_nat: boolean;
  enable_local_traffic: boolean;
  flush_connections: boolean;
  sticky_inbound: boolean;
  hook: string | null;
}

type WANGroup = NonNullable<NonNullable<WANRule["source"]>["group"]>;

/** The limit with its two numbers as they are compared and sent. */
function wholeLimit(limit: WANRule["limit"]): WANRule["limit"] {
  if (!limit) return null;
  const whole = { ...limit, burst: wholeOrNull(limit.burst), rate: wholeOrNull(limit.rate) };
  return Object.values(whole).some(Boolean) ? whole : null;
}

function appendInterfaceOps(ops: BatchOperation[], interfaces: WANRule["interfaces"]): void {
  for (const iface of interfaces) {
    const weight = wholeOrNull(iface.weight);
    ops.push({ op: "set_wan_rule_interface", value: iface.interface });
    if (weight) ops.push({ op: "set_wan_rule_interface_weight", value: `${iface.interface}|${weight}` });
  }
}

function appendLimitOps(ops: BatchOperation[], limit: WANRule["limit"]): void {
  if (!limit) return;
  if (limit.burst) ops.push({ op: "set_wan_rule_limit_burst", value: limit.burst });
  if (limit.period) ops.push({ op: "set_wan_rule_limit_period", value: limit.period });
  if (limit.rate) ops.push({ op: "set_wan_rule_limit_rate", value: limit.rate });
  if (limit.threshold) ops.push({ op: "set_wan_rule_limit_threshold", value: limit.threshold });
}

function appendGroupOps(
  ops: BatchOperation[],
  side: "source" | "destination",
  group: WANGroup | null | undefined,
): void {
  if (!group) return;
  if (group.address_group)
    ops.push({ op: `set_wan_rule_${side}_group_address`, value: group.address_group });
  if (group.network_group)
    ops.push({ op: `set_wan_rule_${side}_group_network`, value: group.network_group });
  if (group.domain_group)
    ops.push({ op: `set_wan_rule_${side}_group_domain`, value: group.domain_group });
  if (group.port_group)
    ops.push({ op: `set_wan_rule_${side}_group_port`, value: group.port_group });
}

function groupJson(group: WANGroup | null | undefined): string {
  return JSON.stringify(group ?? null);
}

export function buildWanRuleCreateOps(rule: WANRule): BatchOperation[] {
  const ops: BatchOperation[] = [{ op: "create_wan_rule" }];

  if (rule.description)
    ops.push({ op: "set_wan_rule_description", value: rule.description });
  if (rule.inbound_interface)
    ops.push({ op: "set_wan_rule_inbound_interface", value: rule.inbound_interface });
  if (rule.protocol)
    ops.push({ op: "set_wan_rule_protocol", value: rule.protocol });
  if (rule.failover)
    ops.push({ op: "set_wan_rule_failover" });
  if (rule.per_packet_balancing)
    ops.push({ op: "set_wan_rule_per_packet_balancing" });
  if (rule.exclude)
    ops.push({ op: "set_wan_rule_exclude" });

  appendInterfaceOps(ops, rule.interfaces);

  if (rule.source?.address)
    ops.push({ op: "set_wan_rule_source_address", value: rule.source.address });
  if (rule.source?.port)
    ops.push({ op: "set_wan_rule_source_port", value: rule.source.port });
  if (rule.destination?.address)
    ops.push({ op: "set_wan_rule_destination_address", value: rule.destination.address });
  if (rule.destination?.port)
    ops.push({ op: "set_wan_rule_destination_port", value: rule.destination.port });

  appendLimitOps(ops, wholeLimit(rule.limit));
  appendGroupOps(ops, "source", rule.source?.group);
  appendGroupOps(ops, "destination", rule.destination?.group);

  return ops;
}

export function buildWanRuleUpdateOps(original: WANRule, updated: WANRule): BatchOperation[] {
  const ops: BatchOperation[] = [];

  if (updated.description !== original.description) {
    if (updated.description)
      ops.push({ op: "set_wan_rule_description", value: updated.description });
    else
      ops.push({ op: "delete_wan_rule_description" });
  }

  if (updated.inbound_interface !== original.inbound_interface && updated.inbound_interface)
    ops.push({ op: "set_wan_rule_inbound_interface", value: updated.inbound_interface });

  if (updated.protocol !== original.protocol) {
    if (updated.protocol)
      ops.push({ op: "set_wan_rule_protocol", value: updated.protocol });
    else
      ops.push({ op: "delete_wan_rule_protocol" });
  }

  if (updated.failover !== original.failover) {
    if (updated.failover)
      ops.push({ op: "set_wan_rule_failover" });
    else
      ops.push({ op: "delete_wan_rule_failover" });
  }

  if (updated.per_packet_balancing !== original.per_packet_balancing) {
    if (updated.per_packet_balancing)
      ops.push({ op: "set_wan_rule_per_packet_balancing" });
    else
      ops.push({ op: "delete_wan_rule_per_packet_balancing" });
  }

  for (const iface of original.interfaces)
    ops.push({ op: "delete_wan_rule_interface", value: iface.interface });
  appendInterfaceOps(ops, updated.interfaces);

  if (updated.source?.address !== original.source?.address) {
    if (updated.source?.address)
      ops.push({ op: "set_wan_rule_source_address", value: updated.source.address });
  }
  if (updated.destination?.address !== original.destination?.address) {
    if (updated.destination?.address)
      ops.push({ op: "set_wan_rule_destination_address", value: updated.destination.address });
  }

  const limit = wholeLimit(updated.limit);
  if (JSON.stringify(limit) !== JSON.stringify(wholeLimit(original.limit))) {
    ops.push({ op: "delete_wan_rule_limit" });
    appendLimitOps(ops, limit);
  }

  if (groupJson(updated.source?.group) !== groupJson(original.source?.group)) {
    ops.push({ op: "delete_wan_rule_source_group" });
    appendGroupOps(ops, "source", updated.source?.group);
  }
  if (groupJson(updated.destination?.group) !== groupJson(original.destination?.group)) {
    ops.push({ op: "delete_wan_rule_destination_group" });
    appendGroupOps(ops, "destination", updated.destination?.group);
  }

  return ops;
}

export function buildWanGlobalsOps(settings: WANGlobalsSettings): BatchOperation[] {
  const ops: BatchOperation[] = [];

  if (settings.disable_source_nat)
    ops.push({ op: "set_wan_disable_source_nat" });
  else
    ops.push({ op: "delete_wan_disable_source_nat" });

  if (settings.enable_local_traffic)
    ops.push({ op: "set_wan_enable_local_traffic" });
  else
    ops.push({ op: "delete_wan_enable_local_traffic" });

  if (settings.flush_connections)
    ops.push({ op: "set_wan_flush_connections" });
  else
    ops.push({ op: "delete_wan_flush_connections" });

  if (settings.sticky_inbound)
    ops.push({ op: "set_wan_sticky_connections_inbound" });
  else
    ops.push({ op: "delete_wan_sticky_connections_inbound" });

  if (settings.hook)
    ops.push({ op: "set_wan_hook", value: settings.hook });
  else
    ops.push({ op: "delete_wan_hook" });

  return ops;
}
