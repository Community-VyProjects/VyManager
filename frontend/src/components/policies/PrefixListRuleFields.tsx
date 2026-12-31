"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTranslations } from "next-intl";
import type { PrefixListCapabilitiesResponse, PrefixListType } from "@/lib/api/prefix-list";
import { lengthRange, type PrefixListRuleForm } from "@/lib/api/prefix-list-save-ops";
import { actionMessageKey } from "@/lib/rule-list";

const PREFIX_EXAMPLE: Record<PrefixListType, string> = { ipv4: "192.168.1.0/24", ipv6: "2001:db8::/32" };

interface PrefixListRuleFieldsProps {
  idPrefix: string;
  listType: PrefixListType;
  form: PrefixListRuleForm;
  onChange: (form: PrefixListRuleForm) => void;
  /** Locked on edit: the rule number is the rule's identity. */
  ruleNumberLocked: boolean;
  /** The save runs: the surrounding fieldset locks the inputs, the Select needs it said. */
  saving: boolean;
  capabilities: PrefixListCapabilitiesResponse;
}

/** Every leaf of a prefix-list rule: number, action, description, prefix, ge, le. */
export function PrefixListRuleFields({
  idPrefix,
  listType,
  form,
  onChange,
  ruleNumberLocked,
  saving,
  capabilities,
}: PrefixListRuleFieldsProps) {
  const t = useTranslations("prefixList");
  const set = (key: keyof PrefixListRuleForm, value: string) => onChange({ ...form, [key]: value });
  const lengths = lengthRange(capabilities, listType);
  const actionLabel = (action: string) => {
    const key = actionMessageKey(action);
    return key ? t(`form.${key}`) : action;
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <NumberField
          id={`${idPrefix}-rule-number`}
          label={t("form.ruleNumber")}
          value={form.rule_number}
          onChange={(value) => set("rule_number", value)}
          range={capabilities.ranges.rule}
          disabled={ruleNumberLocked}
          inputClassName={ruleNumberLocked ? "bg-muted" : undefined}
          required
        />

        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-action`}>{t("form.action")} <span className="text-destructive">*</span></Label>
          <Select value={form.action} onValueChange={(v) => set("action", v)} disabled={saving}>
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
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-rule-description`}>{t("form.ruleDescription")}</Label>
        <Input
          id={`${idPrefix}-rule-description`}
          value={form.description}
          maxLength={capabilities.description_max_length}
          onChange={(e) => set("description", e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-prefix`}>{t("page.colPrefix")} <span className="text-destructive">*</span></Label>
        <Input
          id={`${idPrefix}-prefix`}
          value={form.prefix}
          onChange={(e) => set("prefix", e.target.value)}
          placeholder={t("form.example", { value: PREFIX_EXAMPLE[listType] })}
          className="font-mono"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <NumberField
          id={`${idPrefix}-ge`}
          label={t("form.geLabel")}
          value={form.ge}
          onChange={(value) => set("ge", value)}
          range={lengths}
        />

        <NumberField
          id={`${idPrefix}-le`}
          label={t("form.leLabel")}
          value={form.le}
          onChange={(value) => set("le", value)}
          range={lengths}
        />
      </div>
    </div>
  );
}
