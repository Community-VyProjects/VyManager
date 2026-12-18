"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import type { SquidGuardRule, WebProxyCapabilities } from "@/lib/api/webproxy";
import { WEBPROXY_RANGES, ruleProblem } from "@/lib/api/webproxy-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { caughtMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  rule: SquidGuardRule | null;
  caps: WebProxyCapabilities;
  sourceGroups: string[];
  timePeriods: string[];
  existingNumbers: string[];
  onSubmit: (rule: SquidGuardRule) => Promise<void>;
}

/** The chip lists of a rule, each with its add-box text. */
type ListField =
  | "allow_categories"
  | "block_categories"
  | "log"
  | "local_block"
  | "local_block_keyword"
  | "local_block_url"
  | "local_ok"
  | "local_ok_url";

const NO_PENDING: Record<ListField, string> = {
  allow_categories: "",
  block_categories: "",
  log: "",
  local_block: "",
  local_block_keyword: "",
  local_block_url: "",
  local_ok: "",
  local_ok_url: "",
};

const URL_EXAMPLE = "example.com/path";

const emptyRule = (): SquidGuardRule => ({
  number: "",
  allow_categories: [],
  block_categories: [],
  log: [],
  local_block: [],
  local_block_keyword: [],
  local_block_url: [],
  local_ok: [],
  local_ok_url: [],
  allow_ipaddr_url: false,
  enable_safe_search: false,
});

export function WebProxyRuleModal({
  open,
  onOpenChange,
  rule,
  caps,
  sourceGroups,
  timePeriods,
  existingNumbers,
  onSubmit,
}: Props) {
  const t = useTranslations("webproxy");
  const tc = useTranslations("common");
  const isEdit = !!rule;
  const [form, setForm] = useState<SquidGuardRule>(() => (rule ? { ...rule } : emptyRule()));
  const [pending, setPending] = useState<Record<ListField, string>>(NO_PENDING);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SquidGuardRule>) => {
    setForm((f) => ({ ...f, ...patch }));
    setError(null);
  };

  const updatePending = (field: ListField, text: string) => {
    setPending((prev) => ({ ...prev, [field]: text }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    // Text typed into an add box but not added is saved too.
    const submitted: SquidGuardRule = {
      ...form,
      number: form.number.trim(),
      allow_categories: withPendingValue(form.allow_categories, pending.allow_categories),
      block_categories: withPendingValue(form.block_categories, pending.block_categories),
      log: withPendingValue(form.log, pending.log),
      local_block: withPendingValue(form.local_block, pending.local_block),
      local_block_keyword: withPendingValue(form.local_block_keyword, pending.local_block_keyword),
      local_block_url: withPendingValue(form.local_block_url, pending.local_block_url),
      local_ok: withPendingValue(form.local_ok, pending.local_ok),
      local_ok_url: withPendingValue(form.local_ok_url, pending.local_ok_url),
    };
    const problem = ruleProblem(submitted, existingNumbers, isEdit);
    if (problem) {
      const fieldLabels = {
        number: t("rule.number"),
        local_block: t("filter.localBlockSites"),
        local_ok: t("filter.localAllowSites"),
      };
      setError(
        problem.key === "range"
          ? tc("rangeError", { ...problem.values, field: t("rule.number") })
          : t(`errors.${problem.key}`, { ...problem.values, field: fieldLabels[problem.field] }),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(submitted);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  const list = (field: ListField, label: string, placeholder: string) => (
    <MultiValueInput
      label={label}
      values={form[field]}
      onChange={(values) => update({ [field]: values } as Pick<SquidGuardRule, ListField>)}
      draft={pending[field]}
      onDraftChange={(text) => updatePending(field, text)}
      placeholder={placeholder}
      disabled={loading}
    />
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("rule.editTitle", { number: rule?.number ?? "" }) : t("rule.addTitle")}</DialogTitle>
          <DialogDescription>{t("rule.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-5 pb-2 min-w-0">
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="rule-number"
              label={t("rule.number")}
              range={WEBPROXY_RANGES.ruleNumber}
              value={form.number}
              onChange={(number) => update({ number })}
              disabled={isEdit}
              inputClassName={isEdit ? "bg-muted" : undefined}
              mono
            />
            <div className="space-y-2">
              <Label htmlFor="rule-default-action">{t("content.defaultAction")}</Label>
              <NamedListSelect
                id="rule-default-action"
                value={form.default_action ?? ""}
                names={caps.options.default_action}
                onValueChange={(action) => update({ default_action: action || null })}
                noneLabel={t("content.withDefault", { value: tc("shown.allow") })}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rule-source-group">{t("content.sourceGroup")}</Label>
              <NamedListSelect
                id="rule-source-group"
                value={form.source_group ?? ""}
                names={sourceGroups}
                onValueChange={(group) => update({ source_group: group || null })}
                noneLabel={t("rule.anySourceGroup")}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rule-time-period">{t("content.timePeriod")}</Label>
              <NamedListSelect
                id="rule-time-period"
                value={form.time_period ?? ""}
                names={timePeriods}
                onValueChange={(period) => update({ time_period: period || null })}
                noneLabel={t("rule.alwaysTimePeriod")}
                disabled={loading}
              />
            </div>
            <div className="space-y-2 col-span-2">
              <Label htmlFor="rule-redirect">{t("content.redirectUrl")}</Label>
              <Input
                id="rule-redirect"
                value={form.redirect_url ?? ""}
                onChange={(e) => update({ redirect_url: e.target.value })}
                placeholder="block.vyos.net"
                className="font-mono"
              />
            </div>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2">
              <Checkbox id="rule-ipaddr" checked={form.allow_ipaddr_url} onCheckedChange={(c) => update({ allow_ipaddr_url: c === true })} />
              <Label htmlFor="rule-ipaddr" className="cursor-pointer">{t("content.allowIpaddrUrl")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="rule-safe" checked={form.enable_safe_search} onCheckedChange={(c) => update({ enable_safe_search: c === true })} />
              <Label htmlFor="rule-safe" className="cursor-pointer">{t("filter.enableSafeSearch")}</Label>
            </div>
          </div>

          {list("allow_categories", t("content.allowCategories"), t("filter.allowCategoriesPlaceholder"))}
          {list("block_categories", t("content.blockCategories"), t("filter.blockCategoriesPlaceholder"))}
          {list("log", t("filter.logCategories"), t("filter.logCategoriesPlaceholder"))}
          {list("local_block", t("filter.localBlockSites"), t("filter.ipOrFqdn"))}
          {list("local_block_keyword", t("filter.localBlockKeywords"), t("filter.keywordPlaceholder"))}
          {list("local_block_url", t("filter.localBlockUrls"), URL_EXAMPLE)}
          {list("local_ok", t("filter.localAllowSites"), t("filter.ipOrFqdn"))}
          {list("local_ok_url", t("filter.localAllowUrls"), URL_EXAMPLE)}
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : isEdit ? tc("saveChanges") : t("content.addRule")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
