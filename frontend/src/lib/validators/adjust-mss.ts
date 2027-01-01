import { saveIssue, withKeywords } from "@/lib/save-issue";
import { inRange, type NumberRange } from "@/lib/validators/number-range";

/** The `ip adjust-mss` / `ipv6 adjust-mss` keyword beside a number (every interface type). */
export const CLAMP_MSS_TO_PMTU = "clamp-mss-to-pmtu";

/** True for an empty value, one of the served keywords, or a whole number in the served range. */
export function adjustMssValid(value: string, range: NumberRange, keywords: readonly string[]): boolean {
  const v = value.trim();
  return keywords.includes(v) || inRange(v, range);
}

/**
 * A save-check problem for an adjust-mss value `adjustMssValid` refuses, or null. It carries the
 * served range and keywords, so the message (`{min}`, `{max}`, `{keywords}`) names everything the field takes.
 */
export function adjustMssProblem<K extends string>(
  value: string,
  key: K,
  range: NumberRange,
  keywords: readonly string[],
) {
  if (adjustMssValid(value, range, keywords)) return null;
  return withKeywords(saveIssue(key, { min: range.min, max: range.max }), keywords);
}
