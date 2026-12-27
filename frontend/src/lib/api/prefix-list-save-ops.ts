import type {
  PrefixList,
  PrefixListBatchOperation,
  PrefixListCapabilitiesResponse,
  PrefixListRule,
  PrefixListType,
} from "./prefix-list";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { canonicalPrefix, isFamilyPrefix } from "../validators/ip-address";
import { inRange, wholeText, type NumberRange } from "../validators/number-range";

/** Lab tag regex of a prefix-list / prefix-list6 name; it takes no quote character. */
const LIST_NAME_PATTERN = /^[-_a-zA-Z0-9]+$/;

type Caps = PrefixListCapabilitiesResponse;
type Op = PrefixListBatchOperation;

// ============================================================================
// Forms
// ============================================================================

export interface PrefixListForm {
  name: string;
  description: string;
}

export interface PrefixListRuleForm {
  rule_number: string;
  action: string;
  description: string;
  prefix: string;
  ge: string;
  le: string;
}

export function emptyRuleForm(ruleNumber: string = "", action: string = ""): PrefixListRuleForm {
  return { rule_number: ruleNumber, action, description: "", prefix: "", ge: "", le: "" };
}

const str = (value: string | number | null | undefined): string => (value == null ? "" : String(value));

/** The editable form of a loaded rule. */
export function ruleFormFrom(rule: PrefixListRule): PrefixListRuleForm {
  return {
    rule_number: String(rule.rule_number),
    action: str(rule.action),
    description: str(rule.description),
    prefix: str(rule.prefix),
    ge: str(rule.ge),
    le: str(rule.le),
  };
}

export function listFormFrom(list: PrefixList): PrefixListForm {
  return { name: list.name, description: str(list.description) };
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

/** Trims every field; the rule number, ge and le are whole numbers (`024` is `24`). */
export function normalizeRuleForm(form: PrefixListRuleForm): PrefixListRuleForm {
  return {
    rule_number: wholeText(form.rule_number),
    action: form.action.trim(),
    description: form.description.trim(),
    prefix: form.prefix.trim(),
    ge: wholeText(form.ge),
    le: wholeText(form.le),
  };
}

export function normalizeListForm(form: PrefixListForm): PrefixListForm {
  return { name: form.name.trim(), description: form.description.trim() };
}

// ============================================================================
// Emits
// ============================================================================

/** Single-value leaf: change = one set (replaces), clear = delete with no value. */
function leaf(setOp: string, deleteOp: string, before: string, after: string): Op[] {
  if (after && after !== before) return [{ op: setOp, value: after }];
  if (!after && before) return [{ op: deleteOp }];
  return [];
}

/** A required leaf (action, prefix): the lab verify needs it, so it is only ever replaced. */
function required(setOp: string, before: string, after: string): Op[] {
  return after && after !== before ? [{ op: setOp, value: after }] : [];
}

export function listCreateOps(form: PrefixListForm): Op[] {
  const f = normalizeListForm(form);
  return [
    { op: "create_prefix_list" },
    ...leaf("set_prefix_list_description", "delete_prefix_list_description", "", f.description),
  ];
}

export function listUpdateOps(original: PrefixList, updated: PrefixListForm): Op[] {
  const b = normalizeListForm(listFormFrom(original));
  const a = normalizeListForm(updated);
  return leaf("set_prefix_list_description", "delete_prefix_list_description", b.description, a.description);
}

export function listDeleteOps(): Op[] {
  return [{ op: "delete_prefix_list" }];
}

export function ruleDeleteOps(): Op[] {
  return [{ op: "delete_rule" }];
}

/** Ops for one rule: create (original null) or the diff of an edit. */
export function ruleSaveOps(original: PrefixListRule | null, updated: PrefixListRuleForm): Op[] {
  const before = normalizeRuleForm(original ? ruleFormFrom(original) : emptyRuleForm());
  const after = normalizeRuleForm(updated);
  return [
    ...(original ? [] : [{ op: "create_rule" }]),
    ...required("set_rule_action", before.action, after.action),
    ...leaf("set_rule_description", "delete_rule_description", before.description, after.description),
    ...required("set_rule_prefix", before.prefix, after.prefix),
    ...leaf("set_rule_ge", "delete_rule_ge", before.ge, after.ge),
    ...leaf("set_rule_le", "delete_rule_le", before.le, after.le),
  ];
}

// ============================================================================
// Save checks
// ============================================================================

type PrefixListRuleProblemKey =
  | "ruleNumberRequired"
  | "ruleNumberRange"
  | "ruleNumberTaken"
  | "actionRequired"
  | "actionInvalid"
  | DescriptionProblemKey
  | "prefixRequired"
  | "prefixInvalidIpv4"
  | "prefixInvalidIpv6"
  | "geRange"
  | "leRange"
  | "geBelowLength"
  | "leBelowLength"
  | "geAboveLe"
  | "ruleDuplicate";

interface PrefixListRuleProblem {
  key: PrefixListRuleProblemKey;
  min?: number;
  max?: number;
  length?: number;
  /** The rule this one duplicates (ruleDuplicate), or the taken number (ruleNumberTaken). */
  rule?: number;
  /** The refused text (ruleNumberRange, geRange, leRange, actionInvalid, prefixInvalid*). */
  value?: string;
  /** The quote character a description holds (descriptionQuote). */
  character?: string;
}

type PrefixListProblemKey = "nameRequired" | "nameInvalid" | "nameTaken" | DescriptionProblemKey;

interface PrefixListProblem {
  key: PrefixListProblemKey;
  max?: number;
  name?: string;
  character?: string;
}

/** The ge / le range of this list type. */
export function lengthRange(caps: Caps, listType: PrefixListType): NumberRange {
  return caps.ranges[listType === "ipv6" ? "prefix_length_ipv6" : "prefix_length_ipv4"];
}

/** A description the lab refuses (a quote, a line break, more than the served bytes), or null. */
function descriptionProblem(description: string, caps: Caps): { key: DescriptionProblemKey; max?: number; character?: string } | null {
  const issue = descriptionIssue(description, caps.description_max_length);
  return issue ? { key: issue.problem, ...issue.params } : null;
}

/** The length of a `<address>/<length>` prefix, or null when it has none. */
export function prefixLengthOf(prefix: string): number | null {
  const match = /\/(\d{1,3})$/.exec(prefix.trim());
  return match ? Number(match[1]) : null;
}

/** A rule batch the lab would reject, or null. */
export function prefixListRuleProblem(
  listType: PrefixListType,
  original: PrefixListRule | null,
  updated: PrefixListRuleForm,
  caps: Caps,
  /** The list's rules as loaded; on edit the edited rule is skipped. */
  existingRules: PrefixListRule[],
): PrefixListRuleProblem | null {
  const f = normalizeRuleForm(updated);

  if (!original) {
    if (!f.rule_number) return { key: "ruleNumberRequired" };
    if (!inRange(f.rule_number, caps.ranges.rule)) return { key: "ruleNumberRange", value: f.rule_number, ...caps.ranges.rule };
    const rule = Number(f.rule_number);
    if (existingRules.some((r) => r.rule_number === rule)) return { key: "ruleNumberTaken", rule };
  }
  // Lab verify: a rule needs an action and a prefix.
  if (!f.action) return { key: "actionRequired" };
  if (!caps.values.rule_actions.includes(f.action)) return { key: "actionInvalid", value: f.action };
  const described = descriptionProblem(f.description, caps);
  if (described) return described;
  if (!f.prefix) return { key: "prefixRequired" };
  if (!isFamilyPrefix(f.prefix, listType)) {
    return { key: listType === "ipv6" ? "prefixInvalidIpv6" : "prefixInvalidIpv4", value: f.prefix };
  }

  const range = lengthRange(caps, listType);
  if (!inRange(f.ge, range)) return { key: "geRange", value: f.ge, ...range };
  if (!inRange(f.le, range)) return { key: "leRange", value: f.le, ...range };
  // 1.5 verify (1.4 has none, and anything that passes commits there too):
  // ge >= prefix length, le >= prefix length, ge <= le; equal is allowed.
  const length = prefixLengthOf(f.prefix) ?? 0;
  if (f.ge && Number(f.ge) < length) return { key: "geBelowLength", length };
  if (f.le && Number(f.le) < length) return { key: "leBelowLength", length };
  if (f.ge && f.le && Number(f.ge) > Number(f.le)) return { key: "geAboveLe" };
  // Both 1.4 and 1.5 reject a rule whose whole config equals another rule's
  // in the same list.
  const key = ruleCompareKey(f);
  const twin = existingRules.find(
    (r) => r.rule_number !== original?.rule_number && ruleCompareKey(ruleFormFrom(r)) === key,
  );
  if (twin) return { key: "ruleDuplicate", rule: twin.rule_number };
  return null;
}

/**
 * Compare key of a rule's whole config (action, description, prefix, ge, le):
 * prefix keyed by `canonicalPrefix` (lowercased, IPv6 expanded), ge/le as the normalizer reads them.
 */
function ruleCompareKey(form: PrefixListRuleForm): string {
  const f = normalizeRuleForm(form);
  const prefix = canonicalPrefix(f.prefix);
  return JSON.stringify([f.action, f.description, prefix, f.ge, f.le]);
}

/** A list create or edit the lab would reject, or null. `existingNames` (same family) is null on edit. */
export function prefixListProblem(form: PrefixListForm, existingNames: string[] | null, caps: Caps): PrefixListProblem | null {
  const f = normalizeListForm(form);
  if (existingNames) {
    if (!f.name) return { key: "nameRequired" };
    if (!LIST_NAME_PATTERN.test(f.name)) return { key: "nameInvalid", name: f.name };
    if (existingNames.includes(f.name)) return { key: "nameTaken", name: f.name };
  }
  return descriptionProblem(f.description, caps);
}
