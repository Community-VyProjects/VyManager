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
 * bounds (`{min}`/`{max}`) and any `extra` values, such as the row it belongs to. Empty passes.
 */
export function rangeIssue<K extends string>(
  problem: K,
  value: string | null | undefined,
  range: NumberRange,
  extra: Record<string, string | number> = {},
): SaveIssue<K> | null {
  return inRange(value ?? "", range) ? null : saveIssue(problem, { min: range.min, max: range.max, ...extra });
}
