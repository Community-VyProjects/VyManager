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
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { mdnsService, type MdnsCapabilities, type MdnsConfig } from "@/lib/api/mdns";
import { draftFromConfig, mdnsOps, mdnsProblem, type MdnsDraft } from "@/lib/api/mdns-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import { caughtMessage } from "@/lib/api-error";

interface MdnsSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: MdnsConfig;
  capabilities: MdnsCapabilities;
  cacheEntriesRange: NumberRange;
  onSuccess: () => void;
}

export function MdnsSettingsModal({
  open,
  onOpenChange,
  config,
  capabilities,
  cacheEntriesRange,
  onSuccess,
}: MdnsSettingsModalProps) {
  const t = useTranslations("mdns");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<MdnsDraft>(() => draftFromConfig(config));
  // A value typed into an add box but not added is saved too.
  const [pendingService, setPendingService] = useState("");
  const [pendingDomain, setPendingDomain] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const update = (patch: Partial<MdnsDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const submitted: MdnsDraft = {
    ...draft,
    allowServices: withPendingValue(draft.allowServices, pendingService),
    browseDomains: withPendingValue(draft.browseDomains, pendingDomain),
  };
  const unchanged = mdnsOps(config, submitted).length === 0;

  const handleSubmit = async () => {
    const problem = mdnsProblem(submitted, cacheEntriesRange);
    if (problem) {
      setError(
        problem.key === "cacheEntriesRange"
          ? tc("rangeError", { ...problem.values, field: t("content.cacheEntries") })
          : t(`problem.${problem.key}`, problem.values),
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await mdnsService.updateSettings(config, submitted);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("settings.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>{t("settings.description")}</DialogDescription>
        </DialogHeader>

        <FormErrorLine message={error} />

        <fieldset disabled={submitting} className="space-y-6 py-1 min-w-0">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Checkbox
                id="mdns-disable"
                checked={draft.disable}
                onCheckedChange={(checked) => update({ disable: checked === true })}
              />
              <Label htmlFor="mdns-disable" className="cursor-pointer">
                {t("settings.disable")}
              </Label>
            </div>
            <div className="flex items-center gap-3">
              <Checkbox
                id="mdns-vrrp-disable"
                checked={draft.vrrpDisable}
                onCheckedChange={(checked) => update({ vrrpDisable: checked === true })}
              />
              <Label htmlFor="mdns-vrrp-disable" className="cursor-pointer">
                {t("settings.vrrpDisable")}
              </Label>
            </div>
          </div>

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="mdns-interfaces" className="text-sm font-medium">
              {t("content.interfaces")}
            </Label>
            <InterfaceMultiSelect
              id="mdns-interfaces"
              values={draft.interfaces}
              onChange={(interfaces) => update({ interfaces })}
              disabled={submitting}
            />
          </div>

          <Separator />

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="mdns-ip-version" className="text-sm font-medium">
                {t("content.ipVersion")}
              </Label>
              <NamedListSelect
                id="mdns-ip-version"
                value={draft.ipVersion}
                names={capabilities.values.ip_versions || []}
                onValueChange={(ipVersion) => update({ ipVersion })}
                noneLabel={tc("defaultPlaceholder", { value: capabilities.defaults.ip_version })}
                disabled={submitting}
              />
            </div>
            <NumberField
              id="mdns-cache-entries"
              className="space-y-1.5"
              labelClassName="text-sm font-medium"
              label={t("content.cacheEntries")}
              range={cacheEntriesRange}
              placeholder={tc("defaultPlaceholder", { value: capabilities.defaults.cache_entries })}
              value={draft.cacheEntries}
              onChange={(cacheEntries) => update({ cacheEntries })}
            />
          </div>

          <Separator />

          <MultiValueInput
            id="mdns-allow-service"
            label={t("content.allowServices")}
            placeholder={t("settings.examplePlaceholder", { example: "_airplay._tcp" })}
            values={draft.allowServices}
            onChange={(allowServices) => update({ allowServices })}
            draft={pendingService}
            onDraftChange={editList(setPendingService)}
            addLabel={tc("addValue", { label: t("content.allowServices") })}
            removeLabel={(value) => tc("removeValue", { value })}
            disabled={submitting}
          />

          <Separator />

          <MultiValueInput
            id="mdns-browse-domain"
            label={t("content.browseDomains")}
            placeholder={t("settings.examplePlaceholder", { example: "example.com" })}
            values={draft.browseDomains}
            onChange={(browseDomains) => update({ browseDomains })}
            draft={pendingDomain}
            onDraftChange={editList(setPendingDomain)}
            addLabel={tc("addValue", { label: t("content.browseDomains") })}
            removeLabel={(value) => tc("removeValue", { value })}
            disabled={submitting}
          />
        </fieldset>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting || unchanged}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
