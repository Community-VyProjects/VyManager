import type {
  CGNATRule,
  DestinationNATRule,
  SourceNATRule,
  StaticNATRule,
} from "./nat";

export type ReorderableNATRule = SourceNATRule | DestinationNATRule | StaticNATRule;
/** The rule lists the NAT page edits and drags (CGNAT has its own view). */
export type ListNATType = "source" | "destination" | "static";
export type ReorderNATType = ListNATType | "cgnat";

/** A rule without its number, per rule type. */
type WithoutNumber<R> = R extends { rule_number: string } ? Omit<R, "rule_number"> : never;

/** A rule as `GET /config` returned it, without its number: the reorder route re-sets exactly these leaves. */
export type NATRuleData = WithoutNumber<ReorderableNATRule | CGNATRule>;

export interface NATReorderItem {
  old_number: string;
  /** null deletes the rule without re-creating it. */
  new_number: string | null;
  /** null only for a delete-only item. */
  rule_data: NATRuleData | null;
}

/** The rule's data without its number. */
export function natRuleData<R extends ReorderableNATRule | CGNATRule>(rule: R): WithoutNumber<R> {
  const { rule_number: _number, ...data } = rule;
  void _number;
  return data as unknown as WithoutNumber<R>;
}

/** Drag-save payload. Callers must not build a second field list. */
export function buildNatReorderItems(
  orderedRules: readonly (ReorderableNATRule | CGNATRule)[],
  newNumbers: readonly string[],
): NATReorderItem[] {
  return orderedRules.map((rule, i) => ({
    old_number: rule.rule_number,
    new_number: newNumbers[i],
    rule_data: natRuleData(rule),
  }));
}
