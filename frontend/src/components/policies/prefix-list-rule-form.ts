/**
 * Form-only helpers of the prefix-list modals. Every emit and save check
 * lives in `@/lib/api/prefix-list-save-ops`.
 */

import type { PrefixListCapabilitiesResponse, PrefixListRule, PrefixListType } from "@/lib/api/prefix-list";
import { emptyRuleForm, type PrefixListRuleForm } from "@/lib/api/prefix-list-save-ops";
import { nextRuleNumber } from "@/lib/rule-list";

/** The family label the page, the badges and the dialogs show. */
export function familyLabel(listType: PrefixListType): "IPv4" | "IPv6" {
  return listType === "ipv6" ? "IPv6" : "IPv4";
}

/** The list type a `?section=` query names, or null. */
export function sectionListType(section: string | null): PrefixListType | null {
  return section === "ipv4" || section === "ipv6" ? section : null;
}

/** The message key of a served rule action, or null for one the catalog has no text for. */
export function actionMessageKey(action: string | null): "form.permit" | "form.deny" | null {
  return action === "permit" ? "form.permit" : action === "deny" ? "form.deny" : null;
}

/** The form of a new rule: a free number of the served range and the first served action. */
export function startingRuleForm(rules: PrefixListRule[], caps: PrefixListCapabilitiesResponse): PrefixListRuleForm {
  return {
    ...emptyRuleForm(
      nextRuleNumber(
        rules.map((r) => r.rule_number),
        caps.ranges.rule,
      ),
    ),
    action: caps.values.rule_actions[0] ?? "",
  };
}
