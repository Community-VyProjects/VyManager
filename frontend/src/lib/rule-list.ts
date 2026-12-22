import type { NumberRange } from "./validators/number-range";

/** How many rules a pending reorder renumbers: those not already at their sorted slot. */
export function reorderMoveCount(order: number[]): number {
  const slots = [...order].sort((a, b) => a - b);
  return order.filter((number, i) => number !== slots[i]).length;
}

/**
 * A free rule number inside the served range, as form text: 100 for an empty list (held inside
 * the range), else the next after the highest, else the lowest unused one; blank when all are taken.
 */
export function nextRuleNumber(numbers: number[], range: NumberRange): string {
  const { min, max } = range;
  if (numbers.length === 0) return String(Math.min(Math.max(100, min), max));
  const next = Math.max(...numbers) + 1;
  if (next <= max) return String(next);
  const taken = new Set(numbers);
  for (let n = min; n <= max; n += 1) {
    if (!taken.has(n)) return String(n);
  }
  return "";
}
