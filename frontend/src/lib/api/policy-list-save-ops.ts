import type {
  PolicyList,
  PolicyListBatchOperation,
  PolicyListCapabilities,
  PolicyListKind,
  PolicyListRule,
} from "./policy-list";
import { saveIssue, rangeIssue, type SaveIssue } from "../save-issue";
import { quoteIn } from "../validators/config-value";
import { utf8Length } from "../validators/utf8-length";

type Caps = PolicyListCapabilities;
type Op = PolicyListBatchOperation;

// ============================================================================
// Forms
// ============================================================================

export interface PolicyListForm {
  name: string;
  description: string;
}

export interface PolicyListRuleForm {
  rule_number: string;
  action: string;
  description: string;
  regex: string;
}

export function emptyRuleForm(ruleNumber: string = "", action: string = ""): PolicyListRuleForm {
  return { rule_number: ruleNumber, action, description: "", regex: "" };
}

const str = (value: string | number | null | undefined): string => (value == null ? "" : String(value));

/** The editable form of a loaded rule. */
export function ruleFormFrom(rule: PolicyListRule): PolicyListRuleForm {
  return {
    rule_number: String(rule.rule_number),
    action: str(rule.action),
    description: str(rule.description),
    regex: str(rule.regex),
  };
}

export function listFormFrom(list: PolicyList): PolicyListForm {
  return { name: list.name, description: str(list.description) };
}

// ============================================================================
// Normalizers (read by both the save check and the emit)
// ============================================================================

export function normalizeRuleForm(form: PolicyListRuleForm): PolicyListRuleForm {
  return {
    rule_number: form.rule_number.trim(),
    action: form.action.trim(),
    description: form.description.trim(),
    regex: form.regex.trim(),
  };
}

export function normalizeListForm(form: PolicyListForm): PolicyListForm {
  return { name: form.name.trim(), description: form.description.trim() };
}

// ============================================================================
// Emits
// ============================================================================

/** The kind with `_`: its list ops are `set_<ident>`, `delete_<ident>`, and its config field is `<ident>s`. */
export const policyListIdent = (kind: PolicyListKind): string => kind.replaceAll("-", "_");

/** Single-value leaf: change = one set (replaces), clear = delete with no value. */
function leaf(setOp: string, deleteOp: string, before: string, after: string): Op[] {
  if (after && after !== before) return [{ op: setOp, value: after }];
  if (!after && before) return [{ op: deleteOp }];
  return [];
}

/** A leaf the lab requires on every rule (action, regex): it is only ever replaced. */
function required(setOp: string, before: string, after: string): Op[] {
  return after && after !== before ? [{ op: setOp, value: after }] : [];
}

function listDescriptionOps(kind: PolicyListKind, before: string, after: string): Op[] {
  const ident = policyListIdent(kind);
  return leaf(`set_${ident}_description`, `delete_${ident}_description`, before, after);
}

/** A new list with its first rule; the request carries the rule number for the rule ops. */
export function listCreateOps(kind: PolicyListKind, list: PolicyListForm, rule: PolicyListRuleForm): Op[] {
  return [
    { op: `set_${policyListIdent(kind)}` },
    ...listDescriptionOps(kind, "", normalizeListForm(list).description),
    ...ruleSaveOps(null, rule),
  ];
}

export function listUpdateOps(kind: PolicyListKind, original: PolicyList, updated: PolicyListForm): Op[] {
  const before = normalizeListForm(listFormFrom(original));
  return listDescriptionOps(kind, before.description, normalizeListForm(updated).description);
}

export function listDeleteOps(kind: PolicyListKind): Op[] {
  return [{ op: `delete_${policyListIdent(kind)}` }];
}

export function ruleDeleteOps(): Op[] {
  return [{ op: "delete_rule" }];
}

/** Ops for one rule: create (original null) or the diff of an edit. */
export function ruleSaveOps(original: PolicyListRule | null, updated: PolicyListRuleForm): Op[] {
  const before = normalizeRuleForm(original ? ruleFormFrom(original) : emptyRuleForm());
  const after = normalizeRuleForm(updated);
  return [
    ...(original ? [] : [{ op: "set_rule" }]),
    ...required("set_rule_action", before.action, after.action),
    ...required("set_rule_regex", before.regex, after.regex),
    ...leaf("set_rule_description", "delete_rule_description", before.description, after.description),
  ];
}

// ============================================================================
// Save checks
// ============================================================================

export type PolicyListProblemKey =
  | "nameRequired"
  | "nameQuote"
  | "nameInvalid"
  | "nameTaken"
  | "descriptionQuote"
  | "descriptionTooLong"
  | "descriptionMultiline";

export type PolicyListRuleProblemKey =
  | "ruleNumberRequired"
  | "ruleNumberRange"
  | "ruleNumberTaken"
  | "actionRequired"
  | "actionInvalid"
  | "descriptionQuote"
  | "descriptionTooLong"
  | "descriptionMultiline"
  | "regexRequired"
  | "regexQuote"
  | "regexCharacter"
  | "regexExactParts"
  | "regexMinParts";

/** The form field each problem belongs to, so the dialog shows it under that field. */
export const LIST_PROBLEM_FIELD: Record<PolicyListProblemKey, keyof PolicyListForm> = {
  nameRequired: "name",
  nameQuote: "name",
  nameInvalid: "name",
  nameTaken: "name",
  descriptionQuote: "description",
  descriptionTooLong: "description",
  descriptionMultiline: "description",
};

export const RULE_PROBLEM_FIELD: Record<PolicyListRuleProblemKey, keyof PolicyListRuleForm> = {
  ruleNumberRequired: "rule_number",
  ruleNumberRange: "rule_number",
  ruleNumberTaken: "rule_number",
  actionRequired: "action",
  actionInvalid: "action",
  descriptionQuote: "description",
  descriptionTooLong: "description",
  descriptionMultiline: "description",
  regexRequired: "regex",
  regexQuote: "regex",
  regexCharacter: "regex",
  regexExactParts: "regex",
  regexMinParts: "regex",
};

type DescriptionProblemKey = "descriptionQuote" | "descriptionTooLong" | "descriptionMultiline";

/** The lab `.{0,N}` of a description counts bytes and takes no line break; no config value takes a quote. */
function descriptionIssue(description: string, caps: Caps): SaveIssue<DescriptionProblemKey> | null {
  const quote = quoteIn(description);
  if (quote) return saveIssue("descriptionQuote", { value: description, character: quote });
  if (/[\r\n]/.test(description)) return saveIssue("descriptionMultiline");
  const max = caps.description_max_length;
  return utf8Length(description) > max ? saveIssue("descriptionTooLong", { max }) : null;
}

/**
 * A rule regex the lab refuses, or null. A quote is refused in every family and
 * is reported first, so a family whose served characters also exclude it shows
 * one message; the served format follows (none served: any other text is taken).
 */
function regexIssue(regex: string, caps: Caps): SaveIssue<PolicyListRuleProblemKey> | null {
  const quote = quoteIn(regex);
  if (quote) return saveIssue("regexQuote", { value: regex, character: quote });
  const format = caps.regex_format;
  if (!format) return null;
  const stray = [...regex].find((character) => !format.characters.includes(character));
  if (stray !== undefined) return saveIssue("regexCharacter", { value: regex, character: stray });
  const parts = regex.split(":").length;
  const { min_parts: min, max_parts: max } = format;
  if (parts >= min && (max === null || parts <= max)) return null;
  // The served formats are an exact count or an open-ended minimum.
  return saveIssue(max === min ? "regexExactParts" : "regexMinParts", { value: regex, parts, min });
}

/**
 * A rule batch the lab would reject, or null. On edit a leaf the form left as
 * stored is not rechecked: only its presence is, since the lab needs an action
 * and a regex on every rule.
 */
export function policyListRuleProblem(
  original: PolicyListRule | null,
  updated: PolicyListRuleForm,
  caps: Caps,
  /** The list's rules as loaded. */
  existingRules: PolicyListRule[],
): SaveIssue<PolicyListRuleProblemKey> | null {
  const f = normalizeRuleForm(updated);
  const stored = original ? normalizeRuleForm(ruleFormFrom(original)) : null;
  const changed = (key: keyof PolicyListRuleForm) => !stored || stored[key] !== f[key];

  if (!original) {
    if (!f.rule_number) return saveIssue("ruleNumberRequired");
    const range = rangeIssue("ruleNumberRange", f.rule_number, caps.ranges.rule, { value: f.rule_number });
    if (range) return range;
    const number = Number(f.rule_number);
    if (existingRules.some((r) => r.rule_number === number)) return saveIssue("ruleNumberTaken", { number });
  }
  if (!f.action) return saveIssue("actionRequired");
  if (changed("action") && !caps.values.rule_actions.includes(f.action)) return saveIssue("actionInvalid", { value: f.action });
  if (!f.regex) return saveIssue("regexRequired");
  if (changed("regex")) {
    const refused = regexIssue(f.regex, caps);
    if (refused) return refused;
  }
  return changed("description") ? descriptionIssue(f.description, caps) : null;
}

/** A list create or edit the lab would reject, or null. `existingNames` is null on edit (the name is locked). */
export function policyListProblem(
  form: PolicyListForm,
  existingNames: string[] | null,
  caps: Caps,
): SaveIssue<PolicyListProblemKey> | null {
  const f = normalizeListForm(form);
  if (existingNames) {
    if (!f.name) return saveIssue("nameRequired");
    const quote = quoteIn(f.name);
    if (quote) return saveIssue("nameQuote", { name: f.name, character: quote });
    if (caps.name_pattern !== null && !new RegExp(`^(?:${caps.name_pattern})$`).test(f.name)) {
      return saveIssue("nameInvalid", { name: f.name });
    }
    if (existingNames.includes(f.name)) return saveIssue("nameTaken", { name: f.name });
  }
  return descriptionIssue(f.description, caps);
}
