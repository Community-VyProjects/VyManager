/** Inclusive bounds of a numeric leaf (the lab `val_help` range). A type alias, so it passes as ICU message values. */
export type NumberRange = {
  min: number;
  max: number;
};

/** A typed whole number: blank is null, anything that is not digits is NaN. */
export function parseWhole(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
}

/**
 * A typed whole number as the text compared and sent: trimmed, and digits lose their leading zeros
 * (`007` is `7`, `000` is `0`). Any other text stays as typed, so the range check can refuse it.
 */
export function wholeText(value: string | number | null | undefined): string {
  const trimmed = String(value ?? "").trim();
  return /^\d+$/.test(trimmed) ? trimmed.replace(/^0+(?=\d)/, "") : trimmed;
}

/** `wholeText` with a blank as null: an unset leaf. */
export function wholeOrNull(value: string | number | null | undefined): string | null {
  return wholeText(value) || null;
}

/** Digits `inRange` reads for a leaf of at most u32. */
const U32_DIGITS = 10;

/**
 * True for an empty value or a plain decimal integer inside the range, so a sign, point or exponent
 * never passes; surrounding spaces are ignored. It reads at most 10 digits (the lab u32 leaves), or
 * as many as a wider `range.max` has, so an overlong value never passes either. A leaf with only a
 * lower bound takes `max: Number.POSITIVE_INFINITY` and any number of digits. The compare is exact
 * up to `Number.MAX_SAFE_INTEGER`: a wider leaf (a u64) needs its own bigint compare.
 */
export function inRange(value: string, range: NumberRange): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  const digits = Number.isFinite(range.max) ? Math.max(U32_DIGITS, String(Math.trunc(range.max)).length) : Infinity;
  if (!/^\d+$/.test(trimmed) || trimmed.length > digits) return false;
  const n = Number(trimmed);
  return n >= range.min && n <= range.max;
}

/** Every whole number of at most 10 digits: the range of a leaf whose bounds are not served. */
export const ANY_WHOLE: NumberRange = { min: 0, max: 9999999999 };

/**
 * True for an empty value or a plain decimal inside the range, for a `--float` leaf. Digits with an
 * optional fractional part only, so a sign, exponent or bare point never passes; surrounding spaces are ignored.
 */
export function decimalInRange(value: string, range: NumberRange): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return false;
  const n = Number(trimmed);
  return n >= range.min && n <= range.max;
}

/**
 * The first number from `first` up to `range.max` that `used` does not hold, for a new rule or pool
 * tag; null when every one is taken.
 */
export function firstFreeNumber(used: Iterable<number>, first: number, range: NumberRange): number | null {
  const taken = new Set(used);
  for (let n = Math.max(first, range.min); n <= range.max; n += 1) {
    if (!taken.has(n)) return n;
  }
  return null;
}

export type RangeProblem<F extends string> = { field: F; range: NumberRange } | null;

/**
 * First field whose text is outside its range. Empty text is unset and passes; a field with no
 * range (a leaf this device does not serve bounds for) is not checked.
 */
export function firstRangeProblem<F extends string>(
  values: Record<F, string>,
  ranges: Partial<Record<F, NumberRange>>,
): RangeProblem<F> {
  for (const field of Object.keys(ranges) as F[]) {
    const range = ranges[field];
    if (range && !inRange(values[field], range)) return { field, range };
  }
  return null;
}
