"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, CircleAlert, Loader2, RefreshCw } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ethernetService } from "@/lib/api/ethernet";
import type { TransceiverStatus } from "@/lib/api/types/ethernet";
import { opticSeverity } from "@/lib/optic-status";
import { answeredMessage } from "@/lib/api-error";
import { Loads } from "@/lib/overlapping-reads";

const measurementKeys = ["temperature", "voltage", "laser_bias", "tx_power", "rx_power"] as const;
type MeasurementKey = (typeof measurementKeys)[number];
const isMeasurementKey = (key: string): key is MeasurementKey =>
  (measurementKeys as readonly string[]).includes(key);

export function TransceiverDiagnosticsDialog({
  interfaceName,
  open,
  onOpenChange,
}: {
  interfaceName: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("ethernet");
  const tc = useTranslations("common");
  const [status, setStatus] = useState<TransceiverStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [loads] = useState(() => new Loads());

  /** Reads one interface; `loading` is set by the caller. "" is a failure the backend gave no text for. */
  const read = useCallback(async (name: string) => {
    const overtaken = loads.begin();
    try {
      const result = await ethernetService.getTransceiver(name);
      if (!overtaken()) setStatus(result);
    } catch (err) {
      if (!overtaken()) setError(answeredMessage(err, ""));
    } finally {
      if (!overtaken()) setLoading(false);
    }
  }, [loads]);

  const refresh = () => {
    if (!interfaceName) return;
    setLoading(true);
    setError(null);
    void read(interfaceName);
  };

  useEffect(() => {
    setStatus(null);
    setError(null);
    setLoading(open && interfaceName !== null);
    if (!open || !interfaceName) return;
    void read(interfaceName);
    return () => {
      loads.begin(); // an answer still on its way is for an interface no longer shown
    };
  }, [open, interfaceName, read, loads]);

  const currentSeverity = opticSeverity(status);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-4 pr-8">
            <div>
              <DialogTitle className="font-mono">{t("transceiver.title", { name: interfaceName ?? "" })}</DialogTitle>
              <DialogDescription>{t("transceiver.description")}</DialogDescription>
            </div>
            <Button variant="outline" size="sm" onClick={refresh} disabled={loading}>
              <RefreshCw className={loading ? "animate-spin" : ""} /> {tc("refresh")}
            </Button>
          </div>
        </DialogHeader>

        {loading && !status ? <div className="flex items-center gap-2 py-8 text-muted-foreground"><Loader2 className="animate-spin" /> {t("transceiver.reading")}</div> : null}
        <FormErrorLine message={error === null ? null : error || t("transceiver.loadFailed")} />
        {status ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {currentSeverity === "ok" ? <Badge className="bg-green-600"><CheckCircle2 /> {t("transceiver.healthy")}</Badge> : null}
              {currentSeverity === "warning" || currentSeverity === "absent" ? <Badge className="bg-yellow-600"><AlertTriangle /> {t("transceiver.warning")}</Badge> : null}
              {currentSeverity === "alarm" ? <Badge variant="destructive"><CircleAlert /> {t("transceiver.alarm")}</Badge> : null}
              {currentSeverity === "none" ? <span className="text-sm text-muted-foreground">{t("transceiver.noOptical")}</span> : null}
              {currentSeverity === "absent" ? <span className="text-sm text-muted-foreground">{t("transceiver.notDetected")}</span> : null}
              {currentSeverity === "error" ? <Badge variant="outline">{tc("error")}</Badge> : null}
            </div>
            {currentSeverity === "error" ? <pre className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-sm">{status.raw?.trim() || t("transceiver.unableToRead")}</pre> : null}
            {currentSeverity === "ok" || currentSeverity === "warning" || currentSeverity === "alarm" ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[[t("transceiver.type"), status.transceiver], [t("transceiver.vendor"), status.vendor], [t("transceiver.partNumber"), status.part_number], [t("transceiver.serialNumber"), status.serial_number]].map(([label, value]) => (
                  <Card key={label}><CardContent className="p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-medium break-words">{value || "-"}</p></CardContent></Card>
                ))}
              </div>
            ) : null}
            {Object.keys(status.measurements).length > 0 ? <div><h3 className="mb-2 text-sm font-semibold">{t("transceiver.liveMeasurements")}</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{Object.entries(status.measurements).map(([key, measurement]) => <Card key={key}><CardContent className="p-3"><p className="text-xs text-muted-foreground">{isMeasurementKey(key) ? t(`transceiver.measurements.${key}`) : key}</p><p className="mt-1 font-mono font-medium">{measurement.value || "-"}</p></CardContent></Card>)}</div></div> : null}
            {status.alarms.length || status.warnings.length ? <div className="space-y-1 text-sm">{status.alarms.map((item) => <p key={`a-${item}`} className="text-destructive">{t("transceiver.alarmItem", { item })}</p>)}{status.warnings.map((item) => <p key={`w-${item}`} className="text-yellow-700 dark:text-yellow-400">{t("transceiver.warningItem", { item })}</p>)}</div> : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}