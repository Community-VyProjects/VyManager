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
  TelegrafInfluxDB,
  ServiceMonitoringCapabilities,
  serviceMonitoringService,
} from "@/lib/api/service-monitoring";
import type { ApiError } from "@/lib/types/api";
import { firstRangeProblem } from "@/lib/validators/number-range";
import { MONITORING_PORT_RANGE } from "@/lib/api/service-monitoring-ranges";

interface TelegrafInfluxDBModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  original: TelegrafInfluxDB | null;
  caps: ServiceMonitoringCapabilities;
  onSuccess: () => void;
}

export function TelegrafInfluxDBModal({
  open,
  onOpenChange,
  original,
  caps,
  onSuccess,
}: TelegrafInfluxDBModalProps) {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const [url, setUrl] = useState(original?.url ?? "");
  const [port, setPort] = useState(original?.port ? String(original.port) : "");
  const [bucket, setBucket] = useState(original?.bucket ?? "");
  const [token, setToken] = useState("");
  const [organization, setOrganization] = useState(original?.authentication?.organization ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tokenStored = !!original?.authentication?.token;

  const handleOpenChange = (next: boolean) => {
    if (!submitting) onOpenChange(next);
  };

  const handleSubmit = async () => {
    // url, token and organization are required by the lab's verify.
    if (!url.trim()) {
      setError(t("common.fieldRequired", { field: t("common.url") }));
      return;
    }
    if (!token && !tokenStored) {
      setError(t("common.fieldRequired", { field: t("telegraf.token") }));
      return;
    }
    // The mask is never sent, so a typed mask would set nothing.
    if (token === MASKED_SECRET) {
      setError(t("common.secretIsMask", { field: t("telegraf.token") }));
      return;
    }
    if (!organization.trim()) {
      setError(t("common.fieldRequired", { field: t("telegraf.influxdb.organization") }));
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
      await serviceMonitoringService.saveTelegrafInfluxDB(original, {
        url: url.trim(),
        port: port ? parseInt(port, 10) : null,
        bucket: bucket.trim() || null,
        authentication: {
          token: token || null,
          organization: organization.trim(),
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
          <DialogTitle>{t("telegraf.configureOutput", { name: "InfluxDB" })}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-2">
            <Label htmlFor="influxdb-url">{t("common.url")}</Label>
            <Input
              id="influxdb-url"
              placeholder={t("telegraf.influxdb.urlPlaceholder")}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="influxdb-port">{t("common.port")}</Label>
            <Input
              id="influxdb-port"
              type="number"
              min={MONITORING_PORT_RANGE.min}
              max={MONITORING_PORT_RANGE.max}
              placeholder={String(caps.features.telegraf.outputs.influxdb.default_port)}
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="influxdb-bucket">{t("telegraf.influxdb.bucket")}</Label>
            <Input
              id="influxdb-bucket"
              placeholder={t("telegraf.influxdb.bucketPlaceholder")}
              value={bucket}
              onChange={(e) => setBucket(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="influxdb-token">{t("telegraf.token")}</Label>
            <Input
              id="influxdb-token"
              type="password"
              autoComplete="new-password"
              placeholder={tokenStored ? t("common.secretKeep") : t("telegraf.influxdb.tokenPlaceholder")}
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="influxdb-org">{t("telegraf.influxdb.organization")}</Label>
            <Input
              id="influxdb-org"
              placeholder={t("telegraf.influxdb.organizationPlaceholder")}
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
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
