import { idPastHighest, wholeText, type NumberRange } from "./validators/number-range";

/**
 * The order of a rule list. A rule number is the text the router stores: `010` is another rule than
 * `10`, so it is compared, sent and shown as text and read as a number only to sort.
 */
export function sortedRuleNumbers(numbers: readonly string[]): string[] {
  return [...numbers].sort((a, b) => Number(a) - Number(b) || (a < b ? -1 : 1));
}

/** How many rules a pending reorder renumbers: those not already at their sorted slot. */
export function reorderMoveCount(order: readonly string[]): number {
  const slots = sortedRuleNumbers(order);
  return order.filter((number, i) => number !== slots[i]).length;
}

/** Whether a new rule cannot have this number: a list has one rule per number, in any padding. */
export function isRuleNumberTaken(number: string, taken: readonly string[]): boolean {
  return taken.some((other) => wholeText(other) === wholeText(number));
}

/** The number an empty rule list starts at. */
const FIRST_RULE = 100;

/** The number a new rule gets inside the served range, as form text; blank when all are taken. */
export function nextRuleNumber(numbers: readonly string[], range: NumberRange): string {
  return idPastHighest(numbers, FIRST_RULE, range);
}

/** The catalog word of a served rule action, or null for one the catalogs have no text for. */
export function actionMessageKey(action: string | null): "permit" | "deny" | null {
  return action === "permit" || action === "deny" ? action : null;
}

/** The family label the pages, the badges and the dialogs show for a list type or a policy type. */
export function familyLabel(type: "ipv4" | "ipv6" | "route" | "route6"): "IPv4" | "IPv6" {
  return type === "ipv6" || type === "route6" ? "IPv6" : "IPv4";
}
