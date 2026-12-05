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
import { AlertCircle, Loader2 } from "lucide-react";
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
  type TFTPServerPortRange,
} from "@/lib/api/tftp-server-save-ops";
import type { ApiError } from "@/lib/types/api";

interface TFTPServerGeneralModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: TFTPServerConfig;
  capabilities: TFTPServerCapabilities;
  portRange: TFTPServerPortRange;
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
    const problem = generalProblem(draft, portRange);
    if (problem) {
      setError(t(`general.${problem.key}`, problem.values));
      return;
    }
    if (isSetup) {
      const listenIssue = listenProblem(listen);
      if (listenIssue) {
        setError(t(`listen.${listenIssue.key}`, listenIssue.values));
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
      setError((err as ApiError).message || tc("operationFailed"));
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

        <div className="space-y-5 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="tftp-directory">{t("general.directory")}</Label>
            <Input
              id="tftp-directory"
              placeholder={t("general.directoryPlaceholder")}
              value={draft.directory}
              onChange={(e) => update({ directory: e.target.value })}
              disabled={submitting}
              className="font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="tftp-port">{t("general.port")}</Label>
            <Input
              id="tftp-port"
              type="number"
              min={portRange.min}
              max={portRange.max}
              placeholder={t("content.defaultPort", { value: defaultPort })}
              value={draft.port}
              onChange={(e) => update({ port: e.target.value })}
              disabled={submitting}
            />
          </div>

          {isSetup && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="tftp-setup-address">{t("listen.ipAddress")}</Label>
                <Input
                  id="tftp-setup-address"
                  placeholder={t("listen.ipAddressPlaceholder")}
                  value={listen.address}
                  onChange={(e) => updateListen({ address: e.target.value })}
                  disabled={submitting}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tftp-setup-vrf">VRF</Label>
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
              disabled={submitting}
            />
            <Label htmlFor="tftp-allow-upload" className="cursor-pointer font-medium">
              {t("general.allowUploads")}
            </Label>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">{error}</span>
          </div>
        )}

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
