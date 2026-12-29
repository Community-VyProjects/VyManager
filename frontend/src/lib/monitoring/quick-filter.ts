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
