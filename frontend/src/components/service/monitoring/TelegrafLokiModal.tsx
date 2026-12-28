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
import { Loader2 } from "lucide-react";
import {
  TelegrafLoki,
  ServiceMonitoringCapabilities,
  serviceMonitoringService,
} from "@/lib/api/service-monitoring";
import { caughtMessage } from "@/lib/api-error";
import { firstRangeProblem } from "@/lib/validators/number-range";
import { PORT_RANGE } from "@/lib/validators/port-multi";
import { secretMaskProblem, secretText } from "@/lib/save-ops";

interface TelegrafLokiModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  original: TelegrafLoki | null;
  caps: ServiceMonitoringCapabilities;
  onSuccess: () => void;
}

export function TelegrafLokiModal({ open, onOpenChange, original, caps, onSuccess }: TelegrafLokiModalProps) {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const [url, setUrl] = useState(original?.url ?? "");
  const [port, setPort] = useState(original?.port ? String(original.port) : "");
  const [metricNameLabel, setMetricNameLabel] = useState(original?.metric_name_label ?? "");
  const [username, setUsername] = useState(original?.authentication?.username ?? "");
  // Verify needs the password whenever a username is set, so it loads blank and blank keeps it.
  const [password, setPassword] = useState("");
  const passwordStored = !!original?.authentication?.password;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!submitting) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const secret = secretText(password);
    const name = username.trim();
    if (!url.trim()) {
      setError(t("common.fieldRequired", { field: t("common.url") }));
      return;
    }
    // Clearing the username clears the password with it, so a typed password needs a username.
    if (name ? !secret && !passwordStored : !!secret) {
      setError(t("telegraf.loki.authPair"));
      return;
    }
    const mask = secretMaskProblem(null, secret);
    if (mask) {
      setError(tc(mask, { field: t("telegraf.password") }));
      return;
    }
    const bad = firstRangeProblem({ port }, { port: PORT_RANGE });
    if (bad) {
      setError(t("common.fieldRange", { field: t("common.port"), min: bad.range.min, max: bad.range.max }));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await serviceMonitoringService.saveTelegrafLoki(original, {
        url: url.trim(),
        port: port ? parseInt(port, 10) : null,
        metric_name_label: metricNameLabel.trim() || null,
        authentication: {
          username: name || null,
          password: secret || null,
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
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("telegraf.configureOutput", { name: "Loki" })}</DialogTitle>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-4 py-1 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="loki-url">{t("common.url")}</Label>
            <Input
              id="loki-url"
              placeholder={t("telegraf.loki.urlPlaceholder")}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="loki-port">{t("common.port")}</Label>
            <Input
              id="loki-port"
              type="number"
              min={PORT_RANGE.min}
              max={PORT_RANGE.max}
              placeholder={String(caps.features.telegraf.outputs.loki.default_port)}
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="loki-label">{t("telegraf.loki.metricNameLabel")}</Label>
            <Input
              id="loki-label"
              placeholder={t("telegraf.loki.metricNameLabelPlaceholder")}
              value={metricNameLabel}
              onChange={(e) => setMetricNameLabel(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="loki-username">{t("telegraf.username")}</Label>
            <Input
              id="loki-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="loki-password">{t("telegraf.password")}</Label>
            <SecretInput
              id="loki-password"
              placeholder={passwordStored ? t("common.secretKeep") : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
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
