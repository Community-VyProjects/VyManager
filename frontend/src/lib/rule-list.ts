import { firstFreeNumber, type NumberRange } from "./validators/number-range";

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
  return String(firstFreeNumber(numbers, min, range) ?? "");
}

/** The catalog word of a served rule action, or null for one the catalogs have no text for. */
export function actionMessageKey(action: string | null): "permit" | "deny" | null {
  return action === "permit" || action === "deny" ? action : null;
}

/** The family label the pages, the badges and the dialogs show for a list type or a policy type. */
export function familyLabel(type: "ipv4" | "ipv6" | "route" | "route6"): "IPv4" | "IPv6" {
  return type === "ipv6" || type === "route6" ? "IPv6" : "IPv4";
}

/** The family a `?section=` query names, when it is one of the page's own, or null. */
export function sectionType<T extends string>(section: string | null, types: readonly T[]): T | null {
  return types.find((type) => type === section) ?? null;
}
