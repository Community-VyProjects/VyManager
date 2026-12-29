/**
 * The values a table's count buttons are drawn for: every value that has rows, in the
 * given order, and the value being filtered on even when it has none, so the filter
 * can always be switched off.
 */
export function quickFilterValues<T extends string>(
  order: readonly T[],
  counts: Partial<Record<T, number>>,
  active: T | null,
): T[] {
  const known = active === null || order.includes(active) ? order : [...order, active];
  return known.filter((value) => (counts[value] ?? 0) > 0 || value === active);
}

/** The filter after a count button is pressed: that value, or none when it was the one filtered on. */
export function toggledFilter<T extends string>(active: T | null, pressed: T): T | null {
  return active === pressed ? null : pressed;
}
