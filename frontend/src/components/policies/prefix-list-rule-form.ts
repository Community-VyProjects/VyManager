/**
 * Form-only helpers of the prefix-list modals. Every emit and save check
 * lives in `@/lib/api/prefix-list-save-ops`.
 */

import type { PrefixListCapabilitiesResponse, PrefixListRule } from "@/lib/api/prefix-list";
import { emptyRuleForm, type PrefixListRuleForm } from "@/lib/api/prefix-list-save-ops";
import { nextRuleNumber } from "@/lib/rule-list";

/** The form of a new rule: a free number of the served range and the first served action. */
export function startingRuleForm(rules: PrefixListRule[], caps: PrefixListCapabilitiesResponse): PrefixListRuleForm {
  return emptyRuleForm(
    nextRuleNumber(
      rules.map((r) => r.rule_number),
      caps.ranges.rule,
    ),
    caps.values.rule_actions[0] ?? "",
  );
}
