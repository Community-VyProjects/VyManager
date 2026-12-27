import { inRange, type NumberRange } from "@/lib/validators/number-range";

/** The `ip adjust-mss` / `ipv6 adjust-mss` keyword beside a number (every interface type). */
export const CLAMP_MSS_TO_PMTU = "clamp-mss-to-pmtu";

/**
 * The numbers `adjust-mss` commits. `val_help` says 536-65535, but 65535 fails at apply on both
 * labs (the nft rule matches `maxseg size 65536-65535`), so 65534 is the top a commit reaches.
 */
export const ADJUST_MSS_RANGE: NumberRange = { min: 536, max: 65534 };

/**
 * True for an empty value, a keyword, or a whole number in the range. A type whose capabilities
 * serve the two passes them.
 */
export function adjustMssValid(
  value: string,
  range: NumberRange = ADJUST_MSS_RANGE,
  keywords: readonly string[] = [CLAMP_MSS_TO_PMTU],
): boolean {
  const v = value.trim();
  return keywords.includes(v) || inRange(v, range);
}

/**
 * A save-check problem for an adjust-mss value `adjustMssValid` refuses, or null. Its values are
 * the range and the keyword, so the `ipAdjustMssRange` / `ipv6AdjustMssRange` message names
 * everything the field takes.
 */
export function adjustMssProblem<K extends string>(
  value: string,
  key: K,
): { key: K; values: { min: number; max: number; keyword: string } } | null {
  if (adjustMssValid(value)) return null;
  return { key, values: { min: ADJUST_MSS_RANGE.min, max: ADJUST_MSS_RANGE.max, keyword: CLAMP_MSS_TO_PMTU } };
}

/** The same for a type whose capabilities serve the range and the keywords; its message lists `{keywords}`. */
export function servedAdjustMssProblem<K extends string>(
  value: string,
  key: K,
  range: NumberRange,
  keywords: readonly string[],
) {
  if (adjustMssValid(value, range, keywords)) return null;
  return { key, values: { min: range.min, max: range.max }, lists: { keywords } };
}
