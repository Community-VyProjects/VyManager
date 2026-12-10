"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Activity, Pause, Play, RefreshCw, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { CardSizeMenu } from "@/components/dashboard/CardSizeMenu";
import { pppoeServerService, type PPPoESessionsResponse } from "@/lib/api/pppoe-server";
import type { ApiError } from "@/lib/types/api";
import { PPPoEStatsChart, type PPPoEStatsPoint } from "@/components/service/pppoe-server/PPPoEStatsChart";
import { useDashboardData } from "@/contexts/DashboardDataContext";
import { cardPixelHeight, DEFAULT_HEIGHT } from "@/lib/dashboard-layout";

interface PppoeStatsCardProps {
  onRemove?: () => void;
  span?: number;
  onSpanChange?: (newSpan: number) => void;
  height?: number;
  onHeightChange?: (newHeight: number) => void;
}

/** A failed refresh and the stream payload that was current when it failed. */
interface RefreshFailure {
  message: string;
  payload: PPPoESessionsResponse | null;
}

function pointFromSessions(response: PPPoESessionsResponse, now: number): PPPoEStatsPoint {
  const totals = response.sessions.reduce(
    (sum, session) => ({
      rxBytes: sum.rxBytes + session.rx_bytes,
      txBytes: sum.txBytes + session.tx_bytes,
      rxPackets: sum.rxPackets + (session.rx_pps ?? 0),
      txPackets: sum.txPackets + (session.tx_pps ?? 0),
    }),
    { rxBytes: 0, txBytes: 0, rxPackets: 0, txPackets: 0 },
  );
  return {
    timestamp: now,
    rxRate: 0,
    txRate: 0,
    rxPps: totals.rxPackets,
    txPps: totals.txPackets,
    rxBytes: totals.rxBytes,
    txBytes: totals.txBytes,
    activeSessions: response.total,
  };
}

export function PppoeStatsCard({ onRemove, span = 1, onSpanChange, height, onHeightChange }: PppoeStatsCardProps) {
  const t = useTranslations("dashboard");
  const tc = useTranslations("common");
  const tp = useTranslations("pppoeServer");
  const { data, channelErrors } = useDashboardData();
  const [points, setPoints] = useState<PPPoEStatsPoint[]>([]);
  const [sessionCount, setSessionCount] = useState(0);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshFailure, setRefreshFailure] = useState<RefreshFailure | null>(null);

  const chartHeight = Math.max(180, Math.min(420, cardPixelHeight(height ?? DEFAULT_HEIGHT) - 118));
  // A newer stream payload resolves a failed refresh; the stream clears its own error.
  const refreshError = refreshFailure && refreshFailure.payload === data.pppoeSessions
    ? refreshFailure.message
    : null;
  const shownError = refreshError ?? channelErrors["pppoe-sessions"] ?? null;

  useEffect(() => {
    if (paused) return;
    const response = data.pppoeSessions;
    if (!response) return;
    const now = Date.now();
    setSessionCount(response.total);
    const point = pointFromSessions(response, now);
    setPoints((current) => [...current, point].filter((item) => item.timestamp >= now - 120_000).slice(-120));
  }, [data.pppoeSessions, paused]);

  const fetchStats = async () => {
    const payload = data.pppoeSessions;
    try {
      setLoading(true);
      const response = await pppoeServerService.getSessions();
      const now = Date.now();
      setRefreshFailure(null);
      setSessionCount(response.total);
      const point = pointFromSessions(response, now);
      setPoints((current) => [...current, point].filter((item) => item.timestamp >= now - 120_000).slice(-120));
    } catch (err) {
      setRefreshFailure({ message: (err as ApiError).message || tp("errors.loadSessions"), payload });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-primary" />
          <div>
            <CardTitle className="text-lg font-medium">{t("pppoe.title")}</CardTitle>
            <p className="text-xs text-muted-foreground">{t("pppoe.activeSessions", { count: sessionCount })}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setPaused((value) => !value)} title={paused ? t("pppoe.resume") : t("pppoe.pause")}>
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => void fetchStats()} disabled={loading} title={tc("refresh")}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
          {onSpanChange && (
            <CardSizeMenu span={span} onSpanChange={onSpanChange} height={height} onHeightChange={onHeightChange} />
          )}
          {onRemove && (
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onRemove} title={t("pppoe.removeCard")}>
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 pt-0">
        <FormErrorLine message={shownError} />
        <PPPoEStatsChart points={points} height={chartHeight} sessionsOnly />
      </CardContent>
    </Card>
  );
}
