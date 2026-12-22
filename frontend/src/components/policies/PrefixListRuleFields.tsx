"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  const tc = useTranslations("common");
  const set = (key: keyof PrefixListRuleForm, value: string) => onChange({ ...form, [key]: value });
  const lengths = tc("rangePlaceholder", lengthRange(capabilities, listType));
  const actionLabel = (action: string) => {
    const key = actionMessageKey(action);
    return key ? t(`form.${key}`) : action;
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-rule-number`}>{t("form.ruleNumber")} *</Label>
          <Input
            id={`${idPrefix}-rule-number`}
            inputMode="numeric"
            value={form.rule_number}
            onChange={(e) => set("rule_number", e.target.value)}
            placeholder={tc("rangePlaceholder", capabilities.ranges.rule)}
            disabled={ruleNumberLocked}
            className={ruleNumberLocked ? "bg-muted" : undefined}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-action`}>{t("form.action")} *</Label>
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
        <Label htmlFor={`${idPrefix}-prefix`}>{t("page.colPrefix")} *</Label>
        <Input
          id={`${idPrefix}-prefix`}
          value={form.prefix}
          onChange={(e) => set("prefix", e.target.value)}
          placeholder={t("form.example", { value: PREFIX_EXAMPLE[listType] })}
          className="font-mono"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-ge`}>{t("form.geLabel")}</Label>
          <Input
            id={`${idPrefix}-ge`}
            inputMode="numeric"
            value={form.ge}
            onChange={(e) => set("ge", e.target.value)}
            placeholder={lengths}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-le`}>{t("form.leLabel")}</Label>
          <Input
            id={`${idPrefix}-le`}
            inputMode="numeric"
            value={form.le}
            onChange={(e) => set("le", e.target.value)}
            placeholder={lengths}
          />
        </div>
      </div>
    </div>
  );
}
