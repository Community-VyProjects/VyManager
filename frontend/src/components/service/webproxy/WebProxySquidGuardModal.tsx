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
import type { SquidGuard, WebProxyCapabilities } from "@/lib/api/webproxy";
import {
  WEBPROXY_RANGES,
  squidGuardDraft,
  squidGuardFromDraft,
  squidGuardProblem,
  type SquidGuardDraft,
} from "@/lib/api/webproxy-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { caughtMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  squidguard: SquidGuard;
  caps: WebProxyCapabilities;
  onSubmit: (sg: SquidGuard) => Promise<void>;
}

/** The chip lists of the globals, each with its add-box text. */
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

export function WebProxySquidGuardModal({ open, onOpenChange, squidguard, caps, onSubmit }: Props) {
  const t = useTranslations("webproxy");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<SquidGuardDraft>(() => squidGuardDraft(squidguard));
  const [pending, setPending] = useState<Record<ListField, string>>(NO_PENDING);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SquidGuardDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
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
    const submitted: SquidGuardDraft = {
      ...draft,
      allow_categories: withPendingValue(draft.allow_categories, pending.allow_categories),
      block_categories: withPendingValue(draft.block_categories, pending.block_categories),
      log: withPendingValue(draft.log, pending.log),
      local_block: withPendingValue(draft.local_block, pending.local_block),
      local_block_keyword: withPendingValue(draft.local_block_keyword, pending.local_block_keyword),
      local_block_url: withPendingValue(draft.local_block_url, pending.local_block_url),
      local_ok: withPendingValue(draft.local_ok, pending.local_ok),
      local_ok_url: withPendingValue(draft.local_ok_url, pending.local_ok_url),
    };
    const problem = squidGuardProblem(submitted);
    if (problem) {
      const fieldLabels = {
        autoUpdateHour: t("squidguard.autoUpdateHour"),
        local_block: t("filter.localBlockSites"),
        local_ok: t("filter.localAllowSites"),
      };
      setError(
        problem.key === "range"
          ? tc("rangeError", { ...problem.values, field: t("squidguard.autoUpdateHour") })
          : t(`errors.${problem.key}`, { ...problem.values, field: fieldLabels[problem.field] }),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(squidGuardFromDraft(submitted));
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
      values={draft[field]}
      onChange={(values) => update({ [field]: values } as Pick<SquidGuardDraft, ListField>)}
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
          <DialogTitle>{t("squidguard.title")}</DialogTitle>
          <DialogDescription>{t("squidguard.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-5 pb-2 min-w-0">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="sg-default-action">{t("content.defaultAction")}</Label>
              <NamedListSelect
                id="sg-default-action"
                value={draft.default_action ?? ""}
                names={caps.options.default_action}
                onValueChange={(action) => update({ default_action: action || null })}
                noneLabel={t("content.withDefault", { value: tc("shown.allow") })}
                disabled={loading}
              />
            </div>
            <NumberField
              id="sg-update-hour"
              label={t("squidguard.autoUpdateHour")}
              range={WEBPROXY_RANGES.autoUpdateHour}
              value={draft.autoUpdateHour}
              onChange={(autoUpdateHour) => update({ autoUpdateHour })}
              mono
            />
            <div className="space-y-2 col-span-2">
              <Label htmlFor="sg-redirect">{t("content.redirectUrl")}</Label>
              <Input
                id="sg-redirect"
                value={draft.redirect_url ?? ""}
                onChange={(e) => update({ redirect_url: e.target.value })}
                placeholder="block.vyos.net"
                className="font-mono"
              />
            </div>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2">
              <Checkbox id="sg-ipaddr" checked={draft.allow_ipaddr_url} onCheckedChange={(c) => update({ allow_ipaddr_url: c === true })} />
              <Label htmlFor="sg-ipaddr" className="cursor-pointer">{t("content.allowIpaddrUrl")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="sg-safe" checked={draft.enable_safe_search} onCheckedChange={(c) => update({ enable_safe_search: c === true })} />
              <Label htmlFor="sg-safe" className="cursor-pointer">{t("filter.enableSafeSearch")}</Label>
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
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : t("squidguard.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
