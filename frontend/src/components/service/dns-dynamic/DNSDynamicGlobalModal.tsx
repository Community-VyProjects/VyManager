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
import { VrfSelect } from "@/components/ui/vrf-select";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { dnsDynamicService, DNSDynamicCapabilities, DNSDynamicConfig } from "@/lib/api/dns-dynamic";
import {
  dnsDynamicGlobalDraft,
  dnsDynamicGlobalProblem,
  dnsDynamicGlobalSaveOps,
  normalizeGlobalDraft,
  type DNSDynamicGlobalDraft,
} from "@/lib/api/dns-dynamic-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { keywordOptions } from "@/lib/keyword-options";
import { OptionalText } from "@/components/ui/optional-text";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: DNSDynamicConfig;
  capabilities: DNSDynamicCapabilities;
  onSuccess: () => void;
}

export function DNSDynamicGlobalModal({ open, onOpenChange, config, capabilities, onSuccess }: Props) {
  const t = useTranslations("dnsDynamic");
  const tc = useTranslations("common");
  const interval = capabilities.ranges.interval;
  const [draft, setDraft] = useState<DNSDynamicGlobalDraft>(() => dnsDynamicGlobalDraft(config));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<DNSDynamicGlobalDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const issue = dnsDynamicGlobalProblem(draft, capabilities);
  const hasChanges = dnsDynamicGlobalSaveOps(config, normalizeGlobalDraft(draft)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (issue || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await dnsDynamicService.saveGlobal(config, normalizeGlobalDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("global.errors.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("global.title")}</DialogTitle>
          <DialogDescription>{t("global.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="space-y-4 min-w-0">
          <NumberField
            id="ddns-interval"
            label={t("global.interval")}
            range={interval}
            value={draft.interval}
            onChange={(value) => update({ interval: value })}
            placeholder={tc("defaultPlaceholder", { value: String(capabilities.defaults.interval) })}
            mono
          />
          <div className="space-y-2">
            <Label htmlFor="ddns-vrf"><OptionalText label={tc("vrf")} /></Label>
            <VrfSelect
              id="ddns-vrf"
              value={draft.vrf}
              onValueChange={(vrf) => update({ vrf })}
              className="font-mono"
              noneLabel={tc("notSet")}
              extraOptions={keywordOptions(capabilities.values.vrf_keywords, { default: tc("default") })}
              disabled={saving}
            />
          </div>
        </fieldset>

        <FormErrorLine message={issue ? tc("rangeError", { field: t("global.interval"), ...issue.params }) : error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!issue || !hasChanges}>
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {tc("saving")}
              </>
            ) : (
              tc("save")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
