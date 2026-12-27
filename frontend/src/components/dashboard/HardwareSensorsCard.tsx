"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  X,
  Thermometer,
  RefreshCw,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  CircleAlert,
  Cpu,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { CardSizeMenu } from "@/components/dashboard/CardSizeMenu";
import { CardStreamError } from "@/components/dashboard/CardStreamError";
import type { HardwareSensor, HardwareSensorsResponse } from "@/lib/api/show";
import { useDashboardData } from "@/contexts/DashboardDataContext";
import { useChannelError } from "@/hooks/useChannelError";
import { countByStatus, sensorTiles, worstStatus } from "@/lib/hardware-sensors";
import { hardwareSensorsLayout } from "@/lib/hardware-sensors-layout";

// ============================================================================
// Props
// ============================================================================

interface HardwareSensorsCardProps {
  onRemove?: () => void;
  span?: number;
  onSpanChange?: (newSpan: number) => void;
  height?: number;
  onHeightChange?: (newHeight: number) => void;
  config?: Record<string, unknown>;
}

function SensorStatusBadge({ status }: { status: HardwareSensor["status"] }) {
  const t = useTranslations("dashboard");
  if (status === "critical") {
    return (
      <Badge variant="destructive" className="shrink-0">
        <CircleAlert className="h-3 w-3 mr-1" />
        {t("severity.critical")}
      </Badge>
    );
  }
  if (status === "warning") {
    return (
      <Badge className="bg-yellow-600 shrink-0">
        <AlertTriangle className="h-3 w-3 mr-1" />
        {t("severity.warning")}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="shrink-0 border-green-500/30 text-green-700 dark:text-green-400"
    >
      <CheckCircle2 className="h-3 w-3 mr-1" />
      {t("severity.ok")}
    </Badge>
  );
}

function SensorTile({
  name,
  value,
  status,
  high,
  critical,
  tileClass,
  nameClass,
}: {
  name: string;
  value: string;
  status: HardwareSensor["status"];
  high?: string | null;
  critical?: string | null;
  tileClass: string;
  nameClass: string;
}) {
  const t = useTranslations("dashboard");
  return (
    <div className={tileClass}>
      <div className="flex min-w-0 items-start gap-3">
        <Thermometer className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className={nameClass}>{name}</p>
          <p className="font-mono text-lg">{value}</p>
          {high || critical ? (
            <p className="text-xs text-muted-foreground">
              {high ? t("hardwareSensors.high", { value: high }) : ""}
              {high && critical ? " | " : ""}
              {critical ? t("hardwareSensors.criticalThreshold", { value: critical }) : ""}
            </p>
          ) : null}
        </div>
      </div>
      <SensorStatusBadge status={status} />
    </div>
  );
}

// ============================================================================
// Component
// ============================================================================

export function HardwareSensorsCard({
  onRemove,
  span = 1,
  onSpanChange,
  height,
  onHeightChange,
}: HardwareSensorsCardProps) {
  const t = useTranslations("dashboard");
  const layout = hardwareSensorsLayout(span);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const { status: sseStatus, data: sseData } = useDashboardData();
  const streamError = useChannelError("hardware-sensors");
  // Snapshot the stream so "Paused" freezes the displayed readings.
  const [snapshot, setSnapshot] = useState<HardwareSensorsResponse | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- freeze the last SSE snapshot for the paused view
    if (autoRefresh && sseData.hardwareSensors) setSnapshot(sseData.hardwareSensors);
  }, [autoRefresh, sseData.hardwareSensors]);

  const showData = snapshot;
  const isLoading = showData === null && autoRefresh;

  const sensors = showData?.sensors ?? [];
  const { cpu, single } = sensorTiles(sensors);
  const overall = worstStatus(sensors);
  const { critical, warning } = countByStatus(sensors);
  const summary = [
    critical > 0 ? t("hardwareSensors.inCritical", { count: critical }) : null,
    warning > 0 ? t("hardwareSensors.inWarning", { count: warning }) : null,
  ].filter(Boolean).join(" · ") || t("hardwareSensors.noIssues");

  return (
    <Card className="flex flex-col h-full">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4 shrink-0">
        <div className="flex min-w-0 items-center gap-2">
          <Thermometer className="h-5 w-5 shrink-0 text-primary" />
          <CardTitle className="text-lg font-medium">{t("hardwareSensors.title")}</CardTitle>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant={autoRefresh ? "default" : "outline"}
            size="sm"
            onClick={() => setAutoRefresh((v) => !v)}
            title={autoRefresh ? t("stream.liveVia", { status: sseStatus }) : t("stream.paused")}
          >
            <RefreshCw className={`h-4 w-4 ${layout.showLiveLabel ? "mr-1" : ""} ${autoRefresh && sseStatus === "connected" ? "animate-spin" : ""}`} />
            {layout.showLiveLabel ? (autoRefresh ? t("stream.live") : t("stream.paused")) : null}
          </Button>
          {onSpanChange && (
            <CardSizeMenu
              span={span}
              onSpanChange={onSpanChange}
              height={height}
              onHeightChange={onHeightChange}
            />
          )}
          {onRemove && (
            <Button variant="ghost" size="sm" onClick={onRemove} title={t("removeCard")}>
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardHeader>

      <CardStreamError message={streamError} />

      <CardContent className="space-y-4 overflow-y-auto flex-1 min-h-0">
        {isLoading ? streamError === null && (
          <div className="flex items-center gap-2 py-8 text-muted-foreground">
            <Loader2 className="animate-spin" />
            {t("hardwareSensors.reading")}
          </div>
        ) : showData?.error ? (
          <p className="py-8 text-sm text-destructive">{showData.error}</p>
        ) : showData && !showData.sensors.length ? (
          <p className="py-8 text-sm text-muted-foreground">
            {t("hardwareSensors.noSensors")}
          </p>
        ) : showData?.sensors.length ? (
          <div className="space-y-3">
            <div className={layout.statusClass}>
              <div className="flex items-center gap-2">
                {overall === "ok" ? (
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                ) : overall === "critical" ? (
                  <CircleAlert className="h-4 w-4 text-red-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-yellow-600" />
                )}
                <span className="text-sm font-medium">{summary}</span>
              </div>

              {cpu !== null ? (
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="outline" size="sm" className="h-8">
                      <Cpu className="h-4 w-4 mr-1" />
                      {t("hardwareSensors.perCoreTemps")}
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-[min(680px,calc(100vw-2rem))] max-h-[80vh] overflow-hidden">
                    <DialogHeader>
                      <DialogTitle>{t("hardwareSensors.coreTemps")}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                      {cpu.sensors.map((sensor, index) => (
                        <div key={`${sensor.name}-${index}`} className="flex items-center justify-between gap-3 rounded-md border p-2">
                          <span className="min-w-0 flex-1 text-sm font-medium break-words">{sensor.name}</span>
                          <span className="font-mono text-sm shrink-0">{sensor.value}</span>
                          <SensorStatusBadge status={sensor.status} />
                        </div>
                      ))}
                    </div>
                  </DialogContent>
                </Dialog>
              ) : null}
            </div>

            <div className={`${layout.tileGridClass} min-h-0 flex-1 overflow-y-auto pr-1`}>
              {cpu !== null ? (
                <SensorTile
                  name={t("hardwareSensors.avgCpuTemp")}
                  value={`${cpu.average >= 0 ? "+" : ""}${cpu.average.toFixed(1)}°C`}
                  status={cpu.status}
                  tileClass={layout.tileClass}
                  nameClass={layout.nameClass}
                />
              ) : null}
              {single.map((sensor, index) => (
                <SensorTile
                  key={`${sensor.name}-${index}`}
                  name={sensor.name}
                  value={sensor.value}
                  status={sensor.status}
                  high={sensor.high}
                  critical={sensor.critical}
                  tileClass={layout.tileClass}
                  nameClass={layout.nameClass}
                />
              ))}
            </div>
          </div>
        ) : (
          <p className="py-8 text-sm text-muted-foreground">
            {t("hardwareSensors.clickLive")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
