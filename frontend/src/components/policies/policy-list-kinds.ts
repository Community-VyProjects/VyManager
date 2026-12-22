/**
 * What differs between the four policy list families on their one screen.
 * Every emit and save check lives in `@/lib/api/policy-list-save-ops`.
 */

import type { PolicyListCapabilities, PolicyListKind } from "@/lib/api/policy-list";
import { emptyRuleForm, type PolicyListRuleForm } from "@/lib/api/policy-list-save-ops";
import { FeatureGroup } from "@/lib/api/user-management";
import { nextRuleNumber } from "./route-rule-form";

/** The `policyList.kinds.*` catalog section holding a family's own sentences. */
export const KIND_MESSAGES = {
  "as-path-list": "asPath",
  "community-list": "community",
  "extcommunity-list": "extcommunity",
  "large-community-list": "largeCommunity",
} as const satisfies Record<PolicyListKind, string>;

/** The feature group the backend routes of a family check. */
export const KIND_FEATURE: Record<PolicyListKind, FeatureGroup> = {
  "as-path-list": FeatureGroup.BGP_AS_PATH,
  "community-list": FeatureGroup.BGP_COMMUNITY,
  "extcommunity-list": FeatureGroup.BGP_EXTENDED_COMMUNITY,
  "large-community-list": FeatureGroup.BGP_LARGE_COMMUNITY,
};

/** A rule regex the family's lab validator takes, shown as the input's example. */
export const REGEX_EXAMPLE: Record<PolicyListKind, string> = {
  "as-path-list": "64501 64502",
  "community-list": "65000:100",
  "extcommunity-list": "rt 65000:100",
  "large-community-list": "65000:100:200",
};

/** The catalog key of a served rule action, or null for one the catalog has no text for. */
export function actionMessageKey(action: string | null): "permit" | "deny" | null {
  return action === "permit" || action === "deny" ? action : null;
}

/** The form a new rule opens with: the next free number of the served range and the first served action. */
export function startingRuleForm(existingNumbers: number[], capabilities: PolicyListCapabilities): PolicyListRuleForm {
  return emptyRuleForm(nextRuleNumber(existingNumbers, capabilities.ranges.rule), capabilities.values.rule_actions[0]);
}
