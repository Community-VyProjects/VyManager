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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertCircle, Loader2 } from "lucide-react";
import {
  MASKED_SECRET,
  TelegrafLoki,
  ServiceMonitoringCapabilities,
  serviceMonitoringService,
} from "@/lib/api/service-monitoring";
import type { ApiError } from "@/lib/types/api";
import { firstRangeProblem } from "@/lib/validators/number-range";
import { MONITORING_PORT_RANGE } from "@/lib/api/service-monitoring-ranges";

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
    const name = username.trim();
    if (!url.trim()) {
      setError(t("common.fieldRequired", { field: t("common.url") }));
      return;
    }
    // Clearing the username clears the password with it, so a typed password needs a username.
    if (name ? !password && !passwordStored : !!password) {
      setError(t("telegraf.loki.authPair"));
      return;
    }
    // The mask is never sent, so a typed mask would set nothing.
    if (password === MASKED_SECRET) {
      setError(t("common.secretIsMask", { field: t("telegraf.password") }));
      return;
    }
    const bad = firstRangeProblem({ port }, { port: MONITORING_PORT_RANGE });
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
          password: password || null,
        },
      });
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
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

        <div className="space-y-4 py-1">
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
              min={MONITORING_PORT_RANGE.min}
              max={MONITORING_PORT_RANGE.max}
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
            <Input
              id="loki-password"
              type="password"
              autoComplete="new-password"
              placeholder={passwordStored ? t("common.secretKeep") : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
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
