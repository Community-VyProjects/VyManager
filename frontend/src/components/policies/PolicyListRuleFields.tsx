"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import type { PolicyListCapabilities, PolicyListKind } from "@/lib/api/policy-list";
import {
  RULE_PROBLEM_FIELD,
  type PolicyListRuleForm,
  type PolicyListRuleProblemKey,
} from "@/lib/api/policy-list-save-ops";
import type { SaveIssue } from "@/lib/save-issue";
import { isDescriptionProblem } from "@/lib/validators/description";
import { actionMessageKey } from "@/lib/rule-list";
import { REGEX_EXAMPLE } from "./policy-list-kinds";

interface PolicyListRuleFieldsProps {
  idPrefix: string;
  kind: PolicyListKind;
  form: PolicyListRuleForm;
  onChange: (form: PolicyListRuleForm) => void;
  /** Locked on edit: the rule number is the rule's identity. */
  ruleNumberLocked: boolean;
  /** The save runs: the surrounding fieldset locks the inputs, the Select needs it said. */
  saving: boolean;
  capabilities: PolicyListCapabilities;
  /** The failed save check, shown under its field. */
  issue: SaveIssue<PolicyListRuleProblemKey> | null;
}

/** Every leaf of a policy list rule: number, action, regex, description. */
export function PolicyListRuleFields({
  idPrefix,
  kind,
  form,
  onChange,
  ruleNumberLocked,
  saving,
  capabilities,
  issue,
}: PolicyListRuleFieldsProps) {
  const t = useTranslations("policyList");
  const tc = useTranslations("common");
  const set = (key: keyof PolicyListRuleForm, value: string) => onChange({ ...form, [key]: value });
  const fieldError = (field: keyof PolicyListRuleForm) => {
    if (!issue || RULE_PROBLEM_FIELD[issue.problem] !== field) return null;
    const { problem: key, params } = issue;
    return isDescriptionProblem(key) ? tc(key, params) : t(`errors.${key}`, params);
  };
  const actionLabel = (action: string) => {
    const key = actionMessageKey(action);
    return key ? t(key) : action;
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <NumberField
            id={`${idPrefix}-rule-number`}
            label={t("ruleNumber")}
            value={form.rule_number}
            onChange={(value) => set("rule_number", value)}
            range={capabilities.ranges.rule}
            disabled={ruleNumberLocked}
            inputClassName={ruleNumberLocked ? "bg-muted" : undefined}
            required
          />
          <FormErrorLine message={fieldError("rule_number")} />
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-action`}>{t("action")} <span className="text-destructive">*</span></Label>
          <Select value={form.action} onValueChange={(value) => set("action", value)} disabled={saving}>
            <SelectTrigger id={`${idPrefix}-action`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {capabilities.values.rule_actions.map((action) => (
                <SelectItem key={action} value={action}>
                  {actionLabel(action)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormErrorLine message={fieldError("action")} />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-regex`}>{t("regex")} <span className="text-destructive">*</span></Label>
        <Input
          id={`${idPrefix}-regex`}
          value={form.regex}
          onChange={(e) => set("regex", e.target.value)}
          placeholder={t("example", { value: REGEX_EXAMPLE[kind] })}
          className="font-mono"
        />
        <FormErrorLine message={fieldError("regex")} />
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-rule-description`}>{t("ruleDescription")}</Label>
        <Input
          id={`${idPrefix}-rule-description`}
          value={form.description}
          maxLength={capabilities.description_max_length}
          onChange={(e) => set("description", e.target.value)}
        />
        <FormErrorLine message={fieldError("description")} />
      </div>
    </div>
  );
}
