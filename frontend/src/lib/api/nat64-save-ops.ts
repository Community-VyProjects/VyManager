import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { firstFreeId, inRange, wholeText, type NumberRange } from "../validators/number-range";
import { isIPv6Prefix } from "../validators/ipv6-prefix";
import { isPortOrRange } from "../validators/port-multi";
import type {
  NAT64BatchOperation,
  NAT64Ranges,
  NAT64SourceRule,
  NAT64TranslationPool,
  NAT64TranslationPoolProtocol,
} from "./nat64";
import { changedValue, flag, leaf, requiredLeaf, text } from "../save-ops";
import type { SaveIssue } from "../save-issue";

/** First number a new rule gets (rules compact to 100, 101, ... on delete). */
export const NAT64_FIRST_RULE = 100;
/** First number a new pool gets. */
export const NAT64_FIRST_POOL = 1;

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

/** A description problem carries the values its text names; every other problem is its bare key. */
export type NAT64RuleProblem = "sourcePrefixRequired" | "sourcePrefixInvalid" | "matchMarkRange" | SaveIssue<DescriptionProblemKey>;
export type NAT64PoolProblem = "addressRequired" | "portRequired" | "portInvalid" | SaveIssue<DescriptionProblemKey>;

const NO_PROTOCOL: NAT64TranslationPoolProtocol = { tcp: false, udp: false, icmp: false };

/**
 * The match mark is a whole number, so the save check and the emit compare it without its leading
 * zeros: padding alone (`010` against a stored `10`, or the reverse) is no change.
 */
function sameMark(before: string | null | undefined, after: string): boolean {
  return wholeText(after) === wholeText(before);
}

/**
 * A rule the lab commit would reject: both labs refuse a rule with no `source prefix`, which is an
 * IPv6 prefix, `match mark` takes the served range and `description` is checked by `descriptionIssue`. Only values the save
 * adds or changes are checked, so a stored value never blocks an unrelated edit.
 */
export function nat64RuleProblem(
  fields: NAT64RuleFields,
  ranges: NAT64Ranges,
  current: NAT64SourceRule | null = null,
): NAT64RuleProblem | null {
  if (!text(fields.sourcePrefix)) return "sourcePrefixRequired";
  const prefix = changedValue(current?.source_prefix, fields.sourcePrefix);
  if (prefix !== null && !isIPv6Prefix(prefix)) return "sourcePrefixInvalid";
  const mark = sameMark(current?.match_mark, fields.matchMark) ? null : changedValue(current?.match_mark, fields.matchMark);
  // A changed mark is sent as typed (not normalized), so the leading-zero refusal stays beside the range check.
  if (mark !== null && (!inRange(mark, ranges.match_mark) || mark.startsWith("0"))) return "matchMarkRange";
  const description = changedValue(current?.description, fields.description);
  return description === null ? null : descriptionIssue(description);
}

/**
 * A pool the lab commit would reject: both labs require `address` and `port`; the port is a number
 * or an `a-b` range, and `description` is checked by `descriptionIssue`.
 */
export function nat64PoolProblem(
  fields: NAT64PoolFields,
  current: NAT64TranslationPool | null = null,
): NAT64PoolProblem | null {
  if (!text(fields.address)) return "addressRequired";
  if (!text(fields.port)) return "portRequired";
  const port = changedValue(current?.port, fields.port);
  if (port !== null && !isPortOrRange(port)) return "portInvalid";
  const description = changedValue(current?.description, fields.description);
  return description === null ? null : descriptionIssue(description);
}

/** First free rule number from 100 upward; null when every number up to the served maximum is used. */
export function nextNAT64RuleNumber(rules: readonly NAT64SourceRule[], range: NumberRange): string | null {
  return firstFreeId(rules.map((rule) => rule.rule_number), NAT64_FIRST_RULE, range) || null;
}

/** First free pool number of a rule from 1 upward; null when every number is used. */
export function nextNAT64PoolNumber(rule: NAT64SourceRule, range: NumberRange): string | null {
  return firstFreeId(rule.translation_pools.map((pool) => pool.pool_number), NAT64_FIRST_POOL, range) || null;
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
