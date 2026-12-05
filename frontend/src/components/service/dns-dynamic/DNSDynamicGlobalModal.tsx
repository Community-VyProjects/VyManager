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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertCircle, Loader2 } from "lucide-react";
import { dnsDynamicService, DNSDynamicCapabilities, DNSDynamicConfig } from "@/lib/api/dns-dynamic";
import {
  dnsDynamicGlobalDraft,
  dnsDynamicGlobalProblem,
  dnsDynamicGlobalSaveOps,
  normalizeGlobalDraft,
  type DNSDynamicGlobalDraft,
} from "@/lib/api/dns-dynamic-save-ops";
import { thrownMessage } from "@/lib/api-error";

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

  const problem = dnsDynamicGlobalProblem(draft, capabilities);
  const hasChanges = dnsDynamicGlobalSaveOps(config, normalizeGlobalDraft(draft)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await dnsDynamicService.saveGlobal(config, normalizeGlobalDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("global.errors.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("global.title")}</DialogTitle>
          <DialogDescription>{t("global.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ddns-interval">{t("global.interval")}</Label>
            <Input
              id="ddns-interval"
              type="number"
              inputMode="numeric"
              value={draft.interval}
              onChange={(e) => update({ interval: e.target.value })}
              placeholder={t("defaultValue", { value: String(interval.default) })}
              min={interval.min}
              max={interval.max}
              className="font-mono"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ddns-vrf">{t("global.vrfOptional")}</Label>
            <VrfSelect
              id="ddns-vrf"
              value={draft.vrf}
              onValueChange={(vrf) => update({ vrf })}
              className="font-mono"
              noneLabel={tc("notSet")}
              extraOptions={[{ label: tc("default"), value: "default" }]}
            />
          </div>
        </div>

        {(problem || error) && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive whitespace-pre-wrap">
              {problem ? t(`global.errors.${problem.key}`, problem.values) : error}
            </p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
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
