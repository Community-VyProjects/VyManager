/** Where separators sit between the rules of a chain. A bar shows above the first rule numbered at or past its position. */

import type { FirewallSeparator, SeparatorFamily } from "./api/firewall-separators";

export type OrderedEntry<R> = { kind: "separator"; separator: FirewallSeparator } | { kind: "rule"; rule: R };

export function chainSeparators(
  separators: readonly FirewallSeparator[],
  family: SeparatorFamily,
  chain: string,
): FirewallSeparator[] {
  return separators
    .filter((separator) => separator.family === family && separator.chain === chain)
    .sort((a, b) => a.position - b.position);
}

/** The chain's separators between its rules; those past the last rule trail the list. */
export function withSeparators<R>(
  rules: readonly R[],
  separators: readonly FirewallSeparator[],
  numberOf: (rule: R) => number,
): OrderedEntry<R>[] {
  const waiting = [...separators];
  const entries: OrderedEntry<R>[] = [];
  for (const rule of rules) {
    while (waiting.length > 0 && waiting[0].position <= numberOf(rule)) {
      entries.push({ kind: "separator", separator: waiting.shift()! });
    }
    entries.push({ kind: "rule", rule });
  }
  return [...entries, ...waiting.map((separator) => ({ kind: "separator" as const, separator }))];
}

/** Position of a separator below the last of these rule numbers. */
export function positionPastRules(numbers: readonly number[]): number {
  return Math.max(0, ...numbers) + 1;
}

/** Position of a separator dropped at `index`: the rule now below it, or past the last rule. */
export function droppedPosition<R>(
  entries: readonly OrderedEntry<R>[],
  index: number,
  numberOf: (rule: R) => number,
): number {
  const rules = (list: readonly OrderedEntry<R>[]) => list.flatMap((entry) => (entry.kind === "rule" ? [numberOf(entry.rule)] : []));
  return rules(entries.slice(index + 1))[0] ?? positionPastRules(rules(entries));
}
