import { firstFreeNumber, inRange, wholeText, type NumberRange } from "../validators/number-range";
import { isIPv6Prefix } from "../validators/ipv6-prefix";
import { isPortOrRange } from "../validators/port-multi";
import { utf8Length } from "../validators/utf8-length";
import type {
  NAT64BatchOperation,
  NAT64SourceRule,
  NAT64TranslationPool,
  NAT64TranslationPoolProtocol,
} from "./nat64";

/** Lab `val_help` of `nat64 source rule <n> match mark` (1.4 and 1.5). */
export const MATCH_MARK_RANGE: NumberRange = { min: 1, max: 2147483647 };

/** `nat64 source rule <n>` and `translation pool <n>` tags: u32 1-999999 on both labs. */
export const NAT64_NUMBER_RANGE: NumberRange = { min: 1, max: 999999 };
/** First number a new rule gets (rules compact to 100, 101, ... on delete). */
export const NAT64_FIRST_RULE = 100;
/** First number a new pool gets. */
export const NAT64_FIRST_POOL = 1;
/** `description` is `.{0,255}`, counted in UTF-8 bytes. */
export const NAT64_DESCRIPTION_MAX = 255;

export interface NAT64RuleFields {
  description: string;
  sourcePrefix: string;
  matchMark: string;
  disable: boolean;
}

export interface NAT64PoolFields {
  address: string;
  description: string;
  port: string;
  protocol: NAT64TranslationPoolProtocol;
  disable: boolean;
}

export type NAT64RuleProblem = "sourcePrefixRequired" | "sourcePrefixInvalid" | "matchMarkRange" | "descriptionTooLong";
export type NAT64PoolProblem = "addressRequired" | "portRequired" | "portInvalid" | "descriptionTooLong";

const NO_PROTOCOL: NAT64TranslationPoolProtocol = { tcp: false, udp: false, icmp: false };

/** Text leaf as both the save check and the emit read it. */
function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** Optional value leaf: a set replaces it, a cleared field deletes it. */
function leaf(
  ops: NAT64BatchOperation[],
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
 * Leaf the lab commit requires on its parent: it is only ever replaced. The
 * save check rejects a blank value; the leaf goes with the parent delete.
 */
function requiredLeaf(
  ops: NAT64BatchOperation[],
  setOp: string,
  before: string | null | undefined,
  after: string,
): void {
  const value = text(after);
  if (value && value !== text(before)) ops.push({ op: setOp, value });
}

function flag(
  ops: NAT64BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: boolean,
  after: boolean,
): void {
  if (after && !before) ops.push({ op: setOp });
  else if (!after && before) ops.push({ op: deleteOp });
}

/** The value the save sends when it differs from the stored one; null when unchanged or cleared. */
function changed(before: string | null | undefined, after: string): string | null {
  const value = text(after);
  return value && value !== text(before) ? value : null;
}

/**
 * The match mark is a whole number, so the save check and the emit compare it without its leading
 * zeros: padding alone (`010` against a stored `10`, or the reverse) is no change.
 */
function sameMark(before: string | null | undefined, after: string): boolean {
  return wholeText(after) === wholeText(before);
}

function descriptionTooLong(before: string | null | undefined, after: string): boolean {
  const value = changed(before, after);
  return value !== null && utf8Length(value) > NAT64_DESCRIPTION_MAX;
}

/**
 * A rule the lab commit would reject: both labs refuse a rule with no `source prefix`, which is an
 * IPv6 prefix, `match mark` takes 1-2147483647 and `description` 255 bytes. Only values the save
 * adds or changes are checked, so a stored value never blocks an unrelated edit.
 */
export function nat64RuleProblem(
  fields: NAT64RuleFields,
  current: NAT64SourceRule | null = null,
): NAT64RuleProblem | null {
  if (!text(fields.sourcePrefix)) return "sourcePrefixRequired";
  const prefix = changed(current?.source_prefix, fields.sourcePrefix);
  if (prefix !== null && !isIPv6Prefix(prefix)) return "sourcePrefixInvalid";
  const mark = sameMark(current?.match_mark, fields.matchMark) ? null : changed(current?.match_mark, fields.matchMark);
  // A changed mark is sent as typed (not normalized), so the leading-zero refusal stays beside the range check.
  if (mark !== null && (!inRange(mark, MATCH_MARK_RANGE) || mark.startsWith("0"))) return "matchMarkRange";
  if (descriptionTooLong(current?.description, fields.description)) return "descriptionTooLong";
  return null;
}

/**
 * A pool the lab commit would reject: both labs require `address` and `port`; the port is a number
 * or an `a-b` range, and `description` takes 255 bytes.
 */
export function nat64PoolProblem(
  fields: NAT64PoolFields,
  current: NAT64TranslationPool | null = null,
): NAT64PoolProblem | null {
  if (!text(fields.address)) return "addressRequired";
  if (!text(fields.port)) return "portRequired";
  const port = changed(current?.port, fields.port);
  if (port !== null && !isPortOrRange(port)) return "portInvalid";
  if (descriptionTooLong(current?.description, fields.description)) return "descriptionTooLong";
  return null;
}

/** First free rule number from 100 upward; null when every number up to the lab maximum is used. */
export function nextNAT64RuleNumber(rules: readonly NAT64SourceRule[]): number | null {
  return firstFreeNumber(rules.map((rule) => rule.rule_number), NAT64_FIRST_RULE, NAT64_NUMBER_RANGE);
}

/** First free pool number of a rule from 1 upward; null when every number is used. */
export function nextNAT64PoolNumber(rule: NAT64SourceRule): number | null {
  return firstFreeNumber(rule.translation_pools.map((pool) => pool.pool_number), NAT64_FIRST_POOL, NAT64_NUMBER_RANGE);
}

export function buildRuleCreateOps(fields: NAT64RuleFields): NAT64BatchOperation[] {
  return [{ op: "set_source_rule" }, ...buildRuleUpdateOps(null, fields)];
}

/** Ops that turn `current` (null for a new rule) into `fields`. */
export function buildRuleUpdateOps(
  current: NAT64SourceRule | null,
  fields: NAT64RuleFields,
): NAT64BatchOperation[] {
  const ops: NAT64BatchOperation[] = [];
  leaf(ops, "set_source_rule_description", "delete_source_rule_description", current?.description, fields.description);
  requiredLeaf(ops, "set_source_rule_source_prefix", current?.source_prefix, fields.sourcePrefix);
  if (!sameMark(current?.match_mark, fields.matchMark)) {
    leaf(ops, "set_source_rule_match_mark", "delete_source_rule_match_mark", current?.match_mark, fields.matchMark);
  }
  flag(ops, "set_source_rule_disable", "delete_source_rule_disable", current?.disable ?? false, fields.disable);
  return ops;
}

export function buildPoolCreateOps(fields: NAT64PoolFields): NAT64BatchOperation[] {
  return [{ op: "set_source_rule_translation_pool" }, ...buildPoolUpdateOps(null, fields)];
}

/** Ops that turn `current` (null for a new pool) into `fields`. */
export function buildPoolUpdateOps(
  current: NAT64TranslationPool | null,
  fields: NAT64PoolFields,
): NAT64BatchOperation[] {
  const ops: NAT64BatchOperation[] = [];
  requiredLeaf(ops, "set_source_rule_translation_pool_address", current?.address, fields.address);
  leaf(
    ops,
    "set_source_rule_translation_pool_description",
    "delete_source_rule_translation_pool_description",
    current?.description,
    fields.description,
  );
  requiredLeaf(ops, "set_source_rule_translation_pool_port", current?.port, fields.port);
  const protocol = current?.protocol ?? NO_PROTOCOL;
  flag(
    ops,
    "set_source_rule_translation_pool_protocol_tcp",
    "delete_source_rule_translation_pool_protocol_tcp",
    protocol.tcp,
    fields.protocol.tcp,
  );
  flag(
    ops,
    "set_source_rule_translation_pool_protocol_udp",
    "delete_source_rule_translation_pool_protocol_udp",
    protocol.udp,
    fields.protocol.udp,
  );
  flag(
    ops,
    "set_source_rule_translation_pool_protocol_icmp",
    "delete_source_rule_translation_pool_protocol_icmp",
    protocol.icmp,
    fields.protocol.icmp,
  );
  flag(
    ops,
    "set_source_rule_translation_pool_disable",
    "delete_source_rule_translation_pool_disable",
    current?.disable ?? false,
    fields.disable,
  );
  return ops;
}
