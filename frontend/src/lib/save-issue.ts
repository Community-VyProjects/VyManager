import { changedValue } from "./save-ops";
import { inRange, type NumberRange } from "./validators/number-range";

/** A failed save check: a message key and the values its text names. */
export interface SaveIssue<K extends string> {
  problem: K;
  params: Record<string, string | number>;
}

export function saveIssue<K extends string>(
  problem: K,
  params: Record<string, string | number> = {},
): SaveIssue<K> {
  return { problem, params };
}

/**
 * A value that is not empty and not a whole number inside the range, as a keyed issue naming the
 * bounds (`{min}`/`{max}`) and any `extra` values, such as the row it belongs to. Empty passes, and
 * so does every value of a leaf this device serves no bounds for.
 */
export function rangeIssue<K extends string>(
  problem: K,
  value: string | null | undefined,
  range: NumberRange | null | undefined,
  extra: Record<string, string | number> = {},
): SaveIssue<K> | null {
  if (!range || inRange(value ?? "", range)) return null;
  return saveIssue(problem, { min: range.min, max: range.max, ...extra });
}

/** A check's issue; `lists` is set when its message names keywords (`{keywords}`). */
export interface KeywordIssue<K extends string> extends SaveIssue<K> {
  lists?: { keywords: readonly string[] };
}

/** An issue whose message names the keywords the field takes beside a typed value (`{keywords}`), or null. */
export function withKeywords<K extends string>(issue: SaveIssue<K> | null, keywords: readonly string[]) {
  return issue && { ...issue, lists: { keywords } };
}

/** A `common.rangeError` issue and the form field it is in; the screen adds that field's label. */
export interface FieldRangeIssue<F extends string> extends SaveIssue<"rangeError"> {
  field: F;
}

/** `rangeIssue` over a table of fields: the first one, in the order of `ranges`, outside its range. */
export function firstRangeIssue<F extends string>(
  values: Record<F, string>,
  ranges: Partial<Record<F, NumberRange>>,
): FieldRangeIssue<F> | null {
  for (const field of Object.keys(ranges) as F[]) {
    const issue = rangeIssue("rangeError", values[field], ranges[field]);
    if (issue) return { ...issue, field };
  }
  return null;
}

/**
 * Whether `labels`, a form's range problem keys with the label of the field each is about, has this
 * problem: its text is `common.rangeError` with that label. Every other problem has its own message.
 * A label for a key the form's check does not return is a type error.
 */
export function isFieldRange<Labels extends object, Problem extends PropertyKey>(
  labels: Labels & { [Key in Exclude<keyof Labels, Problem>]: never },
  problem: Problem,
): problem is Problem & keyof Labels {
  return Object.hasOwn(labels, problem);
}

/** The first number the edit changed to a value outside its served range. */
export function changedNumberIssue<F extends string>(
  before: Record<NoInfer<F>, string>, after: Record<NoInfer<F>, string>, ranges: Partial<Record<F, NumberRange>>,
): FieldRangeIssue<F> | null {
  const typed: Record<F, string> = { ...after };
  for (const field of Object.keys(ranges) as F[]) typed[field] = changedValue(before[field], after[field]) ?? "";
  return firstRangeIssue<F>(typed, ranges);
}

/** The first issue among the results of checks that have all run; `firstIssue` stops at the first. */
export function first<Found extends (object | null)[]>(...results: Found): NonNullable<Found[number]> | null {
  return (results.find((result) => result !== null) ?? null) as NonNullable<Found[number]> | null;
}

/** The first issue the checks find, in their order; the ones after it do not run. */
export function firstIssue<Issue>(...checks: (() => Issue | null)[]): Issue | null {
  for (const check of checks) {
    const issue = check();
    if (issue) return issue;
  }
  return null;
}
