"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatBitRate } from "@/lib/bit-rate";
import { DOWNLOAD_COLOR, UPLOAD_COLOR } from "@/lib/traffic-colors";
import { formatBytes } from "@/lib/utils";

export interface PPPoEStatsPoint {
  timestamp: number;
  rxRate: number;
  txRate: number;
  rxPps: number;
  txPps: number;
  rxBytes: number;
  txBytes: number;
  activeSessions?: number;
}

interface PPPoEStatsChartProps {
  points: PPPoEStatsPoint[];
  height?: number;
  emptyLabel?: string;
  sessionsOnly?: boolean;
}

type ChartMetric = "rate" | "pps" | "traffic" | "sessions";

function formatValue(value: number, metric: ChartMetric): string {
  if (metric === "sessions") return `${Math.round(value)}`;
  if (metric === "pps") return `${Math.round(value)} pps`;
  if (metric === "traffic") return formatBytes(value);
  return formatBitRate(value);
}

function metricKeys(metric: ChartMetric): { rx: string; tx: string } {
  if (metric === "sessions") return { rx: "activeSessions", tx: "activeSessions" };
  if (metric === "pps") return { rx: "rxPps", tx: "txPps" };
  if (metric === "traffic") return { rx: "rxBytes", tx: "txBytes" };
  return { rx: "rxRate", tx: "txRate" };
}

export function PPPoEStatsChart({ points, height = 260, emptyLabel, sessionsOnly = false }: PPPoEStatsChartProps) {
  const t = useTranslations("pppoeServer.statsChart");
  const [metric, setMetric] = useState<ChartMetric>(sessionsOnly ? "sessions" : "rate");
  const keys = metricKeys(metric);
  const chartData = points.map((point) => ({
    ...point,
    label: new Date(point.timestamp).toLocaleTimeString([], { minute: "2-digit", second: "2-digit" }),
  }));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {sessionsOnly ? (
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: DOWNLOAD_COLOR }} /> {t("activeSessions")}</span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: DOWNLOAD_COLOR }} /> RX</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: UPLOAD_COLOR }} /> TX</span>
            </>
          )}
        </div>
        {!sessionsOnly && (
          <select
            value={metric}
            onChange={(event) => setMetric(event.target.value as ChartMetric)}
            className="h-8 rounded-md border bg-background px-2 text-xs"
            aria-label={t("metricLabel")}
          >
            <option value="rate">{t("currentRate")}</option>
            <option value="pps">{t("packetsPerSecond")}</option>
            <option value="traffic">{t("totalTraffic")}</option>
          </select>
        )}
      </div>
      {chartData.length === 0 ? (
        <div className="flex items-center justify-center text-sm text-muted-foreground" style={{ height }}>
          {emptyLabel ?? t("waiting")}
        </div>
      ) : (
        <div style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="pppoe-rx-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={DOWNLOAD_COLOR} stopOpacity={0.28} />
                  <stop offset="95%" stopColor={DOWNLOAD_COLOR} stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="pppoe-tx-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={UPLOAD_COLOR} stopOpacity={0.24} />
                  <stop offset="95%" stopColor={UPLOAD_COLOR} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={24} />
              <YAxis
                tick={{ fontSize: 10 }}
                tickFormatter={(value) => formatValue(Number(value), metric)}
                width={64}
                domain={[0, 'dataMax']}
              />
              <Tooltip formatter={(value) => formatValue(Number(value), metric)} />
              <Area type="monotone" dataKey={keys.rx} name={sessionsOnly ? t("activeSessions") : "RX"} stroke={DOWNLOAD_COLOR} fill="url(#pppoe-rx-fill)" strokeWidth={2} isAnimationActive={false} />
              {!sessionsOnly && <Area type="monotone" dataKey={keys.tx} name="TX" stroke={UPLOAD_COLOR} fill="url(#pppoe-tx-fill)" strokeWidth={2} isAnimationActive={false} />}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
