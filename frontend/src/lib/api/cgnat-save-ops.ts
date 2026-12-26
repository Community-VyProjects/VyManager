import type {
  CGNATConfig,
  CGNATExternalPool,
  CGNATInternalPool,
  CGNATRule,
  NATBatchOperation,
} from "./nat";
import { ipv4ToNumber, isIPv4Address } from "../validators/ipv4-address";
import { firstFreeNumber, inRange, type NumberRange } from "../validators/number-range";
import { PORT_RANGE, isPortOrRange } from "../validators/port-multi";
import { withPendingValue } from "../multi-value-pending";

/** Lab `val_help` bounds of the CGNAT numeric leaves (ports use the shared `PORT_RANGE`). */
export const CGNAT_SEQ_RANGE: NumberRange = { min: 1, max: 999999 };
export const CGNAT_RULE_RANGE: NumberRange = { min: 1, max: 999999 };
/** First number a new rule gets, as the other NAT rule lists start. */
export const CGNAT_FIRST_RULE = 100;

/** Tag regex of `nat cgnat pool external|internal <name>` (full match). */
const POOL_NAME = /^[-_a-zA-Z0-9][\w\-.+]*$/;

export type CGNATPoolKind = "external" | "internal";

export interface CGNATExternalRangeRow {
  range: string;
  seq: string;
}

export interface CGNATExternalPoolFields {
  name: string;
  /** `N-M`; blank leaves the lab default. */
  portRange: string;
  /** Blank leaves the lab default. */
  perUserLimitPort: string;
  ranges: CGNATExternalRangeRow[];
}

export interface CGNATInternalPoolFields {
  name: string;
  ranges: string[];
}

export interface CGNATRuleFields {
  sourcePool: string;
  translationPool: string;
}

export type CGNATProblemKey =
  | "nameRequired"
  | "nameInvalid"
  | "nameExists"
  | "portRangeInvalid"
  | "perUserLimitInvalid"
  | "rangesRequired"
  | "rangeInvalid"
  | "rangeDuplicate"
  | "seqInvalid"
  | "seqWithoutRange"
  | "sourcePoolRequired"
  | "translationPoolRequired"
  | "ruleNumbersExhausted"
  | "poolInUse"
  | "lastRule";

/** A save the lab commit would reject, as a message key under `cgnat.problems` and its values. */
export interface CGNATProblem {
  key: CGNATProblemKey;
  values?: Record<string, string | number>;
}

/** Text leaf as both the save check and the emit read it. */
function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function problem(key: CGNATProblemKey, values?: Record<string, string | number>): CGNATProblem {
  return values ? { key, values } : { key };
}

/** Optional value leaf: a set replaces it, a cleared field deletes it. */
function leaf(
  ops: NATBatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string | null | undefined,
  after: string,
): void {
  const value = text(after);
  if (value === text(before)) return;
  ops.push(value ? { op: setOp, value } : { op: deleteOp });
}

/**
 * A pool `range` the lab accepts: an IPv4 prefix `a.b.c.d/len` (length 0-32, no leading zero) or an
 * address range `a.b.c.d-e.f.g.h` with start not above end. A bare address and any space inside
 * the trimmed value are rejected.
 */
export function isCGNATRange(value: string): boolean {
  const v = text(value);
  if (/\s/.test(v)) return false;
  const slash = v.split("/");
  if (slash.length === 2) {
    return isIPv4Address(slash[0]) && /^(0|[1-9]\d?)$/.test(slash[1]) && Number(slash[1]) <= 32;
  }
  if (slash.length !== 1) return false;
  const dash = v.split("-");
  if (dash.length !== 2 || !isIPv4Address(dash[0]) || !isIPv4Address(dash[1])) return false;
  return ipv4ToNumber(dash[0]) <= ipv4ToNumber(dash[1]);
}

/** An external pool `port` is always an `N-M` range, never a single port. */
function isPortRange(value: string): boolean {
  return value.includes("-") && isPortOrRange(value);
}

function nameProblem(name: string, existingNames: readonly string[] | null): CGNATProblem | null {
  const value = text(name);
  if (!value) return problem("nameRequired");
  if (!POOL_NAME.test(value)) return problem("nameInvalid");
  if (existingNames?.includes(value)) return problem("nameExists", { name: value });
  return null;
}

/** Range rows as the check and the emit read them: trimmed, a blank row the user added dropped. */
export function externalRangeRows(rows: readonly CGNATExternalRangeRow[]): CGNATExternalRangeRow[] {
  return rows
    .map((row) => ({ range: text(row.range), seq: text(row.seq) }))
    .filter((row) => row.range || row.seq);
}

function rangeListProblem(ranges: readonly string[]): CGNATProblem | null {
  if (ranges.length === 0) return problem("rangesRequired");
  const seen = new Set<string>();
  for (const range of ranges) {
    if (!isCGNATRange(range)) return problem("rangeInvalid", { range });
    if (seen.has(range)) return problem("rangeDuplicate", { range });
    seen.add(range);
  }
  return null;
}

/**
 * An external pool the lab would reject. `existingNames` are the configured external pools on
 * create, null on edit (the name is fixed).
 */
export function externalPoolProblem(
  fields: CGNATExternalPoolFields,
  existingNames: readonly string[] | null,
): CGNATProblem | null {
  const name = nameProblem(fields.name, existingNames);
  if (name) return name;
  const portRange = text(fields.portRange);
  if (portRange && !isPortRange(portRange)) return problem("portRangeInvalid", { ...PORT_RANGE });
  if (!inRange(fields.perUserLimitPort, PORT_RANGE)) return problem("perUserLimitInvalid", { ...PORT_RANGE });
  const rows = externalRangeRows(fields.ranges);
  const orphan = rows.find((row) => !row.range);
  if (orphan) return problem("seqWithoutRange", { seq: orphan.seq });
  const ranges = rangeListProblem(rows.map((row) => row.range));
  if (ranges) return ranges;
  const badSeq = rows.find((row) => !inRange(row.seq, CGNAT_SEQ_RANGE));
  if (badSeq) return problem("seqInvalid", { range: badSeq.range, ...CGNAT_SEQ_RANGE });
  return null;
}

/** The internal pool as Save sends it: a range typed but not added is one of its ranges. */
export function internalPoolWithPending(fields: CGNATInternalPoolFields, typed: string): CGNATInternalPoolFields {
  return { ...fields, ranges: withPendingValue(fields.ranges, typed) };
}

/** Internal pool values as the check and the emit read them. */
export function internalRanges(ranges: readonly string[]): string[] {
  return ranges.map(text).filter(Boolean);
}

export function internalPoolProblem(
  fields: CGNATInternalPoolFields,
  existingNames: readonly string[] | null,
): CGNATProblem | null {
  return nameProblem(fields.name, existingNames) ?? rangeListProblem(internalRanges(fields.ranges));
}

/** Ops that turn `original` (null for a new pool) into `fields`. */
export function externalPoolOps(
  original: CGNATExternalPool | null,
  fields: CGNATExternalPoolFields,
): NATBatchOperation[] {
  const ops: NATBatchOperation[] = original ? [] : [{ op: "set_cgnat_pool_external" }];
  leaf(
    ops,
    "set_cgnat_pool_external_port_range",
    "delete_cgnat_pool_external_port_range",
    original?.external_port_range,
    fields.portRange,
  );
  // Deleting only `per-user-limit port` leaves an empty `per-user-limit {}`; clear the parent.
  leaf(
    ops,
    "set_cgnat_pool_external_per_user_limit_port",
    "delete_cgnat_pool_external_per_user_limit",
    original?.per_user_limit_port,
    fields.perUserLimitPort,
  );
  const before = new Map((original?.ranges ?? []).map((row) => [text(row.range), text(row.seq)]));
  const after = new Map(externalRangeRows(fields.ranges).map((row) => [row.range, row.seq]));
  for (const range of before.keys()) {
    if (!after.has(range)) ops.push({ op: "delete_cgnat_pool_external_range", value: range });
  }
  for (const [range, seq] of after) {
    const was = before.get(range);
    if (was === undefined) {
      ops.push({ op: "set_cgnat_pool_external_range", value: range });
      if (seq) ops.push({ op: "set_cgnat_pool_external_range_seq", value: `${range}|${seq}` });
    } else if (seq !== was) {
      ops.push(
        seq
          ? { op: "set_cgnat_pool_external_range_seq", value: `${range}|${seq}` }
          : { op: "delete_cgnat_pool_external_range_seq", value: range },
      );
    }
  }
  return ops;
}

export function internalPoolOps(
  original: CGNATInternalPool | null,
  fields: CGNATInternalPoolFields,
): NATBatchOperation[] {
  const ops: NATBatchOperation[] = original ? [] : [{ op: "set_cgnat_pool_internal" }];
  const before = new Set((original?.ranges ?? []).map(text));
  const after = new Set(internalRanges(fields.ranges));
  for (const range of before) {
    if (!after.has(range)) ops.push({ op: "delete_cgnat_pool_internal_range", value: range });
  }
  for (const range of after) {
    if (!before.has(range)) ops.push({ op: "set_cgnat_pool_internal_range", value: range });
  }
  return ops;
}

export function poolDeleteOps(kind: CGNATPoolKind): NATBatchOperation[] {
  return [{ op: `delete_cgnat_pool_${kind}` }];
}

/**
 * Both pools are required on a rule, so an edit only re-points them (a set replaces). `ruleNumber`
 * is the edited rule's number, or `nextCGNATRuleNumber` on create (null when none is free).
 */
export function ruleProblem(fields: CGNATRuleFields, ruleNumber: number | null): CGNATProblem | null {
  if (ruleNumber === null) {
    return problem("ruleNumbersExhausted", { min: CGNAT_FIRST_RULE, max: CGNAT_RULE_RANGE.max });
  }
  if (!text(fields.sourcePool)) return problem("sourcePoolRequired");
  if (!text(fields.translationPool)) return problem("translationPoolRequired");
  return null;
}

export function ruleOps(original: CGNATRule | null, fields: CGNATRuleFields): NATBatchOperation[] {
  const ops: NATBatchOperation[] = original ? [] : [{ op: "set_cgnat_rule" }];
  const source = text(fields.sourcePool);
  const translation = text(fields.translationPool);
  if (source !== text(original?.source_pool)) ops.push({ op: "set_cgnat_rule_source_pool", value: source });
  if (translation !== text(original?.translation_pool)) {
    ops.push({ op: "set_cgnat_rule_translation_pool", value: translation });
  }
  return ops;
}

/** First free rule number from 100 upward, or null when every number up to the lab maximum is used. */
export function nextCGNATRuleNumber(rules: readonly CGNATRule[]): number | null {
  return firstFreeNumber(rules.map((rule) => rule.rule_number), CGNAT_FIRST_RULE, CGNAT_RULE_RANGE);
}

/** Pools another rule already uses: the lab lets one rule use a pool. */
export function poolsUsedByOtherRules(
  rules: readonly CGNATRule[],
  ruleNumber: number | null,
): { internal: Set<string>; external: Set<string> } {
  const others = rules.filter((rule) => rule.rule_number !== ruleNumber);
  return {
    internal: new Set(others.map((rule) => text(rule.source_pool)).filter(Boolean)),
    external: new Set(others.map((rule) => text(rule.translation_pool)).filter(Boolean)),
  };
}

/** A pool a rule uses cannot be deleted (the commit fails); names that rule. */
export function poolDeleteProblem(config: CGNATConfig, kind: CGNATPoolKind, name: string): CGNATProblem | null {
  const rule = config.rules.find((r) =>
    text(kind === "internal" ? r.source_pool : r.translation_pool) === text(name),
  );
  return rule ? problem("poolInUse", { name: text(name), rule: rule.rule_number }) : null;
}

/** The last rule cannot go while pools exist (`Rule must be defined!`); Remove CGNAT deletes everything. */
export function ruleDeleteProblem(config: CGNATConfig, ruleNumber: number): CGNATProblem | null {
  const remaining = config.rules.filter((rule) => rule.rule_number !== ruleNumber);
  const pools = config.external_pools.length + config.internal_pools.length;
  return remaining.length === 0 && pools > 0 ? problem("lastRule") : null;
}

export function logAllocationOps(before: boolean, after: boolean): NATBatchOperation[] {
  if (after === before) return [];
  return [{ op: after ? "set_cgnat_log_allocation" : "delete_cgnat_log_allocation" }];
}

/** `delete nat cgnat`: every pool, rule and the log flag in one commit. */
export function removeCGNATOps(): NATBatchOperation[] {
  return [{ op: "delete_cgnat" }];
}
