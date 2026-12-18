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
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { slaService, SLACapabilities, SLAConfig } from "@/lib/api/sla";
import { normalizeSlaDraft, portProblem, slaDraft, type SLADraft } from "@/lib/api/sla-save-ops";
import { caughtMessage } from "@/lib/api-error";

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
      await slaService.updateSettings(config, normalizeSlaDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setApiError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>
            {t("settings.description")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-6 py-1 min-w-0">
          {/* OWAMP Server */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Checkbox
                id="owamp-enabled"
                checked={draft.owampEnabled}
                onCheckedChange={(checked) =>
                  update(checked ? { owampEnabled: true } : { owampEnabled: false, owampPort: "" })
                }
              />
              <Label htmlFor="owamp-enabled" className="cursor-pointer font-medium">
                {t("settings.enableOwamp")}
              </Label>
            </div>

            <div className="space-y-1.5 pl-7">
              <NumberField
                id="owamp-port"
                className="space-y-1.5"
                labelClassName={!draft.owampEnabled ? "text-muted-foreground" : undefined}
                label={tc("port")}
                range={owamp.range}
                placeholder={t("settings.portPlaceholder", { port: String(owamp.default) })}
                value={draft.owampPort}
                onChange={(value) => update({ owampPort: value })}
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
            <div className="flex items-center gap-3">
              <Checkbox
                id="twamp-enabled"
                checked={draft.twampEnabled}
                onCheckedChange={(checked) =>
                  update(checked ? { twampEnabled: true } : { twampEnabled: false, twampPort: "" })
                }
              />
              <Label htmlFor="twamp-enabled" className="cursor-pointer font-medium">
                {t("settings.enableTwamp")}
              </Label>
            </div>

            <div className="space-y-1.5 pl-7">
              <NumberField
                id="twamp-port"
                className="space-y-1.5"
                labelClassName={!draft.twampEnabled ? "text-muted-foreground" : undefined}
                label={tc("port")}
                range={twamp.range}
                placeholder={t("settings.portPlaceholder", { port: String(twamp.default) })}
                value={draft.twampPort}
                onChange={(value) => update({ twampPort: value })}
                disabled={!draft.twampEnabled}
              />
              {twampProblem && (
                <p className="text-xs text-destructive">
                  {t(`settings.${twampProblem.key}`, twampProblem.values)}
                </p>
              )}
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={apiError} />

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
