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
import { VrfSelect } from "@/components/ui/vrf-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { Loader2 } from "lucide-react";
import { tftpServerService, TFTPServerConfig, TFTPServerCapabilities } from "@/lib/api/tftp-server";
import {
  generalDraftFromConfig,
  generalProblem,
  listenDraftFrom,
  listenProblem,
  normalizeGeneralDraft,
  normalizeListenDraft,
  type TFTPServerGeneralDraft,
  type TFTPServerListenDraft,
} from "@/lib/api/tftp-server-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";
import { caughtMessage } from "@/lib/api-error";

interface TFTPServerGeneralModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: TFTPServerConfig;
  capabilities: TFTPServerCapabilities;
  portRange: NumberRange;
  onSuccess: () => void;
}

/**
 * Settings editor. With no `service tftp-server` on the device it also takes the
 * first listen address, because verify rejects the service without one.
 */
export function TFTPServerGeneralModal({
  open,
  onOpenChange,
  config,
  capabilities,
  portRange,
  onSuccess,
}: TFTPServerGeneralModalProps) {
  const t = useTranslations("tftpServer");
  const tc = useTranslations("common");
  const isSetup = !config.configured;
  const [draft, setDraft] = useState<TFTPServerGeneralDraft>(() => generalDraftFromConfig(config));
  const [listen, setListen] = useState<TFTPServerListenDraft>(() => listenDraftFrom(null));

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<TFTPServerGeneralDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const updateListen = (patch: Partial<TFTPServerListenDraft>) => {
    setListen((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = generalProblem(draft, portRange);
    if (issue) {
      setError(
        issue.problem === "portRange" ? tc("rangeError", { field: tc("port"), ...issue.params })
          : t(`general.${issue.problem}`, issue.params),
      );
      return;
    }
    if (isSetup) {
      const listenIssue = listenProblem(listen);
      if (listenIssue) {
        setError(t(`listen.${listenIssue.problem}`, listenIssue.params));
        return;
      }
    }
    setSubmitting(true);
    setError(null);
    try {
      const general = normalizeGeneralDraft(draft);
      if (isSetup) await tftpServerService.setup(general, normalizeListenDraft(listen));
      else await tftpServerService.updateGeneral(config, general);
      onSuccess();
      onOpenChange(false);
    } catch (err: unknown) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  const defaultPort = String(capabilities.features.port.default);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isSetup ? t("general.setupTitle") : t("general.title")}</DialogTitle>
          <DialogDescription>
            {t("general.description")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-5 py-1 min-w-0">
          <div className="space-y-1.5">
            <Label htmlFor="tftp-directory">{t("general.directory")}</Label>
            <Input
              id="tftp-directory"
              placeholder={t("general.directoryPlaceholder")}
              value={draft.directory}
              onChange={(e) => update({ directory: e.target.value })}
              className="font-mono"
            />
          </div>

          <NumberField
            id="tftp-port"
            className="space-y-1.5"
            label={tc("port")}
            range={portRange}
            placeholder={tc("defaultPlaceholder", { value: defaultPort })}
            value={draft.port}
            onChange={(value) => update({ port: value })}
          />

          {isSetup && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="tftp-setup-address">{t("listen.ipAddress")}</Label>
                <Input
                  id="tftp-setup-address"
                  placeholder={t("listen.ipAddressPlaceholder")}
                  value={listen.address}
                  onChange={(e) => updateListen({ address: e.target.value })}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tftp-setup-vrf">{tc("vrf")}</Label>
                <VrfSelect
                  id="tftp-setup-vrf"
                  value={listen.vrf}
                  onValueChange={(vrf) => updateListen({ vrf })}
                  disabled={submitting}
                  className="font-mono"
                />
              </div>
            </>
          )}

          <Separator />

          <div className="flex items-center gap-3">
            <Checkbox
              id="tftp-allow-upload"
              checked={draft.allowUpload}
              onCheckedChange={(c) => update({ allowUpload: !!c })}
            />
            <Label htmlFor="tftp-allow-upload" className="cursor-pointer font-medium">
              {t("general.allowUploads")}
            </Label>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
