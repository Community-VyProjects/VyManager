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
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { AlertCircle, Loader2 } from "lucide-react";
import {
  MASKED_SECRET,
  TelegrafPrometheusClient,
  ServiceMonitoringCapabilities,
  serviceMonitoringService,
} from "@/lib/api/service-monitoring";
import type { ApiError } from "@/lib/types/api";
import { firstRangeProblem } from "@/lib/validators/number-range";
import { withPendingValue } from "@/lib/multi-value-pending";
import { MONITORING_PORT_RANGE } from "@/lib/api/service-monitoring-ranges";

interface TelegrafPrometheusClientModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  original: TelegrafPrometheusClient | null;
  caps: ServiceMonitoringCapabilities;
  onSuccess: () => void;
}

export function TelegrafPrometheusClientModal({
  open,
  onOpenChange,
  original,
  caps,
  onSuccess,
}: TelegrafPrometheusClientModalProps) {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const [port, setPort] = useState(original?.port ? String(original.port) : "");
  const [listenAddress, setListenAddress] = useState(original?.listen_address ?? "");
  const [metricVersion, setMetricVersion] = useState(
    original?.metric_version ? String(original.metric_version) : ""
  );
  const [allowFrom, setAllowFrom] = useState<string[]>(original?.allow_from ?? []);
  // Text still in the allow-from add box; saved with the list so a typed network is not lost.
  const [pendingAllowFrom, setPendingAllowFrom] = useState("");
  const [username, setUsername] = useState(original?.authentication?.username ?? "");
  // Loads as the mask when set: unchanged keeps it, cleared deletes it.
  const [password, setPassword] = useState(original?.authentication?.password ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const metricVersionValues = caps.features.telegraf.outputs.prometheus_client.metric_version_values;
  const metricVersionNames = metricVersionValues.map(String);
  const metricVersionLabels = Object.fromEntries(
    metricVersionNames.map((v) => [v, t("telegraf.promClient.version", { version: v })])
  );

  const handleOpenChange = (next: boolean) => {
    if (!submitting) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const bad = firstRangeProblem({ port }, { port: MONITORING_PORT_RANGE });
    if (bad) {
      setError(t("common.fieldRange", { field: t("common.port"), min: bad.range.min, max: bad.range.max }));
      return;
    }
    // The mask is never sent, so typing it with no stored password would set nothing.
    if (password === MASKED_SECRET && !original?.authentication?.password) {
      setError(t("common.secretIsMask", { field: t("telegraf.password") }));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await serviceMonitoringService.saveTelegrafPrometheusClient(original, {
        port: port ? parseInt(port, 10) : null,
        listen_address: listenAddress || null,
        metric_version: metricVersion ? parseInt(metricVersion, 10) : null,
        allow_from: withPendingValue(allowFrom, pendingAllowFrom),
        authentication: {
          username: username || null,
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
          <DialogTitle>{t("telegraf.configureOutput", { name: "Prometheus Client" })}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-2">
            <Label htmlFor="prom-port">{t("common.port")}</Label>
            <Input
              id="prom-port"
              type="number"
              min={MONITORING_PORT_RANGE.min}
              max={MONITORING_PORT_RANGE.max}
              placeholder={String(caps.features.telegraf.outputs.prometheus_client.default_port)}
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="prom-listen">{t("telegraf.promClient.listenAddress")}</Label>
            <Input
              id="prom-listen"
              placeholder={t("exporter.listenPlaceholder")}
              value={listenAddress}
              onChange={(e) => setListenAddress(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="prom-metric-version">{t("telegraf.promClient.metricVersion")}</Label>
            <NamedListSelect
              id="prom-metric-version"
              value={metricVersion}
              names={metricVersionNames}
              labels={metricVersionLabels}
              onValueChange={setMetricVersion}
              noneLabel={tc("default")}
            />
          </div>
          <MultiValueInput
            id="prom-allow-from"
            label={t("telegraf.promClient.allowFrom")}
            values={allowFrom}
            placeholder={t("telegraf.promClient.allowFromPlaceholder")}
            onChange={setAllowFrom}
            draft={pendingAllowFrom}
            onDraftChange={setPendingAllowFrom}
          />
          <div className="space-y-2">
            <Label htmlFor="prom-username">{t("telegraf.username")}</Label>
            <Input
              id="prom-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="prom-password">{t("telegraf.password")}</Label>
            <Input
              id="prom-password"
              type="password"
              autoComplete="new-password"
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
