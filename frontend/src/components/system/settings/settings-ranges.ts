// Numeric range checks of every system settings form. Bounds come from the capabilities `ranges`
// (the lab syntax ranges the router checks too); a blank field means "unset".

export interface NumberBounds {
  min: number;
  max: number;
}

/** Digits only (no sign, point or exponent), inside the bounds, so the value sent is the value checked. */
export function inRange(text: string, bounds: NumberBounds): boolean {
  const value = text.trim();
  if (!/^[0-9]+$/.test(value)) return false;
  const n = Number(value);
  return n >= bounds.min && n <= bounds.max;
}

/** Blank (unset) or a whole number inside the bounds. */
export function optionalInRange(text: string, bounds: NumberBounds): boolean {
  return !text.trim() || inRange(text, bounds);
}

/** A numeric field out of its range, with the bounds for a `{min}`/`{max}` message. */
export interface RangeProblem<F extends string = string> {
  field: F;
  min: number;
  max: number;
}

/**
 * The first filled field out of its range, or null. Blank fields are unset and pass; a field without
 * bounds (a version-only leaf the device lacks, so no `ranges` key) is not checked.
 */
export function rangeProblem<F extends string>(fields: [F, string, NumberBounds | undefined][]): RangeProblem<F> | null {
  for (const [field, text, bounds] of fields) {
    if (bounds && !optionalInRange(text, bounds)) return { field, min: bounds.min, max: bounds.max };
  }
  return null;
}
