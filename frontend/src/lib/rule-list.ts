import { firstFreeId, idPastHighest, wholeText, type NumberRange } from "./validators/number-range";

/**
 * The order of a rule list. A rule number is the text the router stores: `010` is another rule than
 * `10`, so two numbers are the same rule only as the same text.
 */
export function compareRuleNumbers(a: string, b: string): number {
  return Number(a) - Number(b) || (a < b ? -1 : a > b ? 1 : 0);
}

export function sortedRuleNumbers(numbers: readonly string[]): string[] {
  return [...numbers].sort(compareRuleNumbers);
}

/** How many rules a pending reorder renumbers: those not already at their sorted slot. */
export function reorderMoveCount(order: readonly string[]): number {
  const slots = sortedRuleNumbers(order);
  return order.filter((number, i) => number !== slots[i]).length;
}

/** Whether a new rule may not have this number: another rule has it, be it in another padding. */
export function isRuleNumberTaken(number: string, taken: readonly string[]): boolean {
  return taken.some((other) => wholeText(other) === wholeText(number));
}

/** The number an empty rule list starts at. */
export const FIRST_RULE = 100;

/** The number a new last rule gets inside the served range, as form text; blank when all are taken. */
export function nextRuleNumber(numbers: readonly string[], range: NumberRange, first = FIRST_RULE): string {
  return idPastHighest(numbers, first, range);
}

/** The first free number from 100 up for a new rule of a list that is kept without gaps; null when all are taken. */
export function firstFreeRuleNumber(rules: readonly { rule_number: string }[], range: NumberRange): string | null {
  return firstFreeId(rules.map((rule) => rule.rule_number), FIRST_RULE, range) || null;
}

/** The catalog word of a served rule action, or null for one the catalogs have no text for. */
export function actionMessageKey(action: string | null): "permit" | "deny" | null {
  return action === "permit" || action === "deny" ? action : null;
}

/** The family label the pages, the badges and the dialogs show for a list type or a policy type. */
export function familyLabel(type: "ipv4" | "ipv6" | "route" | "route6"): "IPv4" | "IPv6" {
  return type === "ipv6" || type === "route6" ? "IPv6" : "IPv4";
}
