import { inRange, type NumberRange } from "@/lib/validators/number-range";

/** The `ip adjust-mss` / `ipv6 adjust-mss` keyword beside a number (every interface type). */
export const CLAMP_MSS_TO_PMTU = "clamp-mss-to-pmtu";

/**
 * The numbers `adjust-mss` commits. `val_help` says 536-65535, but 65535 fails at apply on both
 * labs (the nft rule matches `maxseg size 65536-65535`), so 65534 is the top a commit reaches.
 */
export const ADJUST_MSS_RANGE: NumberRange = { min: 536, max: 65534 };

/** What the adjust-mss Select shows: unset, the clamp keyword, or a typed number. */
export type AdjustMssMode = "none" | "keyword" | "custom";

export function adjustMssMode(value: string): AdjustMssMode {
  const v = value.trim();
  if (!v) return "none";
  return v === CLAMP_MSS_TO_PMTU ? "keyword" : "custom";
}

/** True for an empty value, the clamp keyword, or a whole number in ADJUST_MSS_RANGE. */
export function adjustMssValid(value: string): boolean {
  const v = value.trim();
  return v === CLAMP_MSS_TO_PMTU || inRange(v, ADJUST_MSS_RANGE);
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
