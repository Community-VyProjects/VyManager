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
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AlertTriangle, Loader2 } from "lucide-react";
import { slaService, SLACapabilities, SLAConfig } from "@/lib/api/sla";
import { normalizeSlaDraft, portProblem, slaDraft, type SLADraft } from "@/lib/api/sla-save-ops";
import type { ApiError } from "@/lib/types/api";

interface SLASettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SLAConfig;
  capabilities: SLACapabilities;
  onSuccess: () => void;
}

export function SLASettingsModal({
  open,
  onOpenChange,
  config,
  capabilities,
  onSuccess,
}: SLASettingsModalProps) {
  const t = useTranslations("sla");
  const tc = useTranslations("common");
  const owamp = capabilities.features.owamp_server;
  const twamp = capabilities.features.twamp_server;
  const [draft, setDraft] = useState<SLADraft>(() => slaDraft(config));

  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const update = (patch: Partial<SLADraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setApiError(null);
  };

  const owampProblem = portProblem(draft.owampEnabled, draft.owampPort, owamp.range);
  const twampProblem = portProblem(draft.twampEnabled, draft.twampPort, twamp.range);
  const hasPortError = !!(owampProblem || twampProblem);

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (hasPortError) return;
    setSubmitting(true);
    setApiError(null);
    try {
      await slaService.updateSettings(config, normalizeSlaDraft(draft, config.configured));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setApiError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>
            {t("settings.description")}
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[60vh] pr-4">
          <div className="space-y-6 py-1">
            {/* OWAMP Server */}
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="owamp-enabled"
                  checked={draft.owampEnabled}
                  onCheckedChange={(checked) =>
                    update(checked ? { owampEnabled: true } : { owampEnabled: false, owampPort: "" })
                  }
                />
                <Label htmlFor="owamp-enabled" className="cursor-pointer leading-tight">
                  <span className="font-medium">{t("settings.enableOwamp")}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5">
                    {t("settings.owampHint")}
                  </span>
                </Label>
              </div>

              <div className="space-y-1.5 pl-7">
                <Label
                  htmlFor="owamp-port"
                  className={!draft.owampEnabled ? "text-muted-foreground" : ""}
                >
                  {t("settings.port")}
                </Label>
                <Input
                  id="owamp-port"
                  type="number"
                  min={owamp.range.min}
                  max={owamp.range.max}
                  placeholder={t("settings.portPlaceholder", { port: String(owamp.default) })}
                  value={draft.owampPort}
                  onChange={(e) => update({ owampPort: e.target.value })}
                  disabled={!draft.owampEnabled}
                />
                {owampProblem && (
                  <p className="text-xs text-destructive">
                    {t(`settings.${owampProblem.key}`, owampProblem.values)}
                  </p>
                )}
              </div>
            </div>

            <Separator />

            {/* TWAMP Server */}
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="twamp-enabled"
                  checked={draft.twampEnabled}
                  onCheckedChange={(checked) =>
                    update(checked ? { twampEnabled: true } : { twampEnabled: false, twampPort: "" })
                  }
                />
                <Label htmlFor="twamp-enabled" className="cursor-pointer leading-tight">
                  <span className="font-medium">{t("settings.enableTwamp")}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5">
                    {t("settings.twampHint")}
                  </span>
                </Label>
              </div>

              <div className="space-y-1.5 pl-7">
                <Label
                  htmlFor="twamp-port"
                  className={!draft.twampEnabled ? "text-muted-foreground" : ""}
                >
                  {t("settings.port")}
                </Label>
                <Input
                  id="twamp-port"
                  type="number"
                  min={twamp.range.min}
                  max={twamp.range.max}
                  placeholder={t("settings.portPlaceholder", { port: String(twamp.default) })}
                  value={draft.twampPort}
                  onChange={(e) => update({ twampPort: e.target.value })}
                  disabled={!draft.twampEnabled}
                />
                {twampProblem && (
                  <p className="text-xs text-destructive">
                    {t(`settings.${twampProblem.key}`, twampProblem.values)}
                  </p>
                )}
              </div>
            </div>
          </div>
        </ScrollArea>

        {apiError && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">{apiError}</span>
          </div>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
          >
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting || hasPortError}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
