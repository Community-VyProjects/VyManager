"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { TelegrafSplunk, serviceMonitoringService } from "@/lib/api/service-monitoring";
import { caughtMessage } from "@/lib/api-error";
import { secretMaskProblem, secretText } from "@/lib/save-ops";

interface TelegrafSplunkModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  original: TelegrafSplunk | null;
  onSuccess: () => void;
}

export function TelegrafSplunkModal({ open, onOpenChange, original, onSuccess }: TelegrafSplunkModalProps) {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const [url, setUrl] = useState(original?.url ?? "");
  const [token, setToken] = useState("");
  const [insecure, setInsecure] = useState(original?.authentication?.insecure ?? false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tokenStored = !!original?.authentication?.token;

  const handleOpenChange = (next: boolean) => {
    if (!submitting) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const secret = secretText(token);
    // url and token are required by the lab's verify.
    if (!url.trim()) {
      setError(t("common.fieldRequired", { field: t("common.url") }));
      return;
    }
    if (!secret && !tokenStored) {
      setError(t("common.fieldRequired", { field: t("telegraf.token") }));
      return;
    }
    const mask = secretMaskProblem(null, secret);
    if (mask) {
      setError(tc(mask, { field: t("telegraf.token") }));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await serviceMonitoringService.saveTelegrafSplunk(original, {
        url: url.trim(),
        authentication: {
          token: secret || null,
          insecure,
        },
      });
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("telegraf.configureOutput", { name: "Splunk" })}</DialogTitle>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-4 py-1 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="splunk-url">{t("common.url")}</Label>
            <Input
              id="splunk-url"
              placeholder={t("telegraf.splunk.urlPlaceholder")}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="splunk-token">{t("telegraf.token")}</Label>
            <SecretInput
              id="splunk-token"
              placeholder={tokenStored ? t("common.secretKeep") : t("telegraf.splunk.tokenPlaceholder")}
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="splunk-insecure"
              checked={insecure}
              onCheckedChange={(checked) => setInsecure(!!checked)}
            />
            <Label htmlFor="splunk-insecure" className="cursor-pointer">
              {t("telegraf.splunk.skipTlsVerify")}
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
