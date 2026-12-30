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
 * never passes; surrounding spaces are ignored. The number is read as `wholeText` sends it, without
 * its leading zeros (`00000008080` is 8080). It reads at most 10 digits of that (the lab u32
 * leaves), or as many as a wider `range.max` has, so an overlong value never passes either. `max:
 * Number.POSITIVE_INFINITY` (a filter, never a served range) takes any number of digits. The compare is exact
 * up to `Number.MAX_SAFE_INTEGER`: a wider leaf (a u64) needs its own bigint compare.
 */
export function inRange(value: string, range: NumberRange): boolean {
  const sent = wholeText(value);
  if (!sent) return true;
  const digits = Number.isFinite(range.max) ? Math.max(U32_DIGITS, String(Math.trunc(range.max)).length) : Infinity;
  if (!/^\d+$/.test(sent) || sent.length > digits) return false;
  const n = Number(sent);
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

/**
 * `firstFreeNumber` over ids held as form text, as the text of the new id: an id counts as its
 * number in any padding, a name or a blank is no number and is skipped, and the result is blank when
 * every number is taken.
 */
export function firstFreeId(used: Iterable<string>, first: number, range: NumberRange): string {
  const numbers = [...used].map(parseWhole).filter((n) => n !== null);
  return String(firstFreeNumber(numbers, first, range) ?? "");
}

/**
 * The number a new rule or row gets: one past the highest of `used`, or `first` when `used` holds
 * no number. When that one is past `range.max`, the first free number of the range instead; null
 * when every one is taken.
 */
export function numberPastHighest(used: Iterable<number>, first: number, range: NumberRange): number | null {
  const taken = [...used].filter((n) => Number.isFinite(n));
  const past = taken.length === 0 ? first : Math.max(...taken) + 1;
  return firstFreeNumber(taken, past, range) ?? firstFreeNumber(taken, range.min, range);
}

/**
 * `numberPastHighest` over ids held as form text, as the text of the new id: an id counts as its
 * number in any padding, a name or a blank is no number and is skipped, and the result is blank when
 * every number is taken.
 */
export function idPastHighest(used: Iterable<string>, first: number, range: NumberRange): string {
  const numbers = [...used].map(parseWhole).filter((n) => n !== null);
  return String(numberPastHighest(numbers, first, range) ?? "");
}
