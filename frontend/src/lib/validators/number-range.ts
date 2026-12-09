/** Inclusive bounds of a numeric leaf (the lab `val_help` range). */
export interface NumberRange {
  min: number;
  max: number;
}

/**
 * True for an empty value or a plain decimal integer inside the range. At most 10 digits (the lab
 * u32 leaves), so a sign, point, exponent or overlong value never passes; surrounding spaces are ignored.
 */
export function inRange(value: string, range: NumberRange): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (!/^\d{1,10}$/.test(trimmed)) return false;
  const n = Number(trimmed);
  return n >= range.min && n <= range.max;
}
