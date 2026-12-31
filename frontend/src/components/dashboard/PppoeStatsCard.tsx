"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Activity, Pause, Play, RefreshCw, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { CardSizeMenu } from "@/components/dashboard/CardSizeMenu";
import { pppoeServerService, type PPPoESessionsResponse } from "@/lib/api/pppoe-server";
import { answeredMessage } from "@/lib/api-error";
import { PPPoEStatsChart, type PPPoEStatsPoint } from "@/components/service/pppoe-server/PPPoEStatsChart";
import { useDashboardData } from "@/contexts/DashboardDataContext";
import { useStreamSnapshot } from "@/hooks/useStreamSnapshot";
import { cardPixelHeight, DEFAULT_HEIGHT } from "@/lib/dashboard-layout";

interface PppoeStatsCardProps {
  onRemove?: () => void;
  span?: number;
  onSpanChange?: (newSpan: number) => void;
  height?: number;
  onHeightChange?: (newHeight: number) => void;
}

/**
 * The last manual refresh, and the stream state current when it started. Its
 * result stands until the stream sends a newer payload or error event.
 */
interface RefreshOutcome {
  /** Detail of a failed refresh ("" when the API gave none); null after a successful one. */
  error: string | null;
  payload: PPPoESessionsResponse | null;
  streamErrorSeq: number;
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

interface Readings {
  points: PPPoEStatsPoint[];
  count: number | null;
  /** The time of the newest one. */
  at: number;
}

/**
 * The readings with one more, unless a newer one is there: a refresh is as old
 * as its start, so a payload held since before it does not replace it, and it
 * does not replace a payload that came while it ran.
 */
function addReading(readings: Readings, response: PPPoESessionsResponse, at: number): Readings {
  if (at < readings.at) return readings;
  const points = [...readings.points, pointFromSessions(response, at)]
    .filter((item) => item.timestamp >= at - 120_000)
    .slice(-120);
  return { points, count: response.total, at };
}

export function PppoeStatsCard({ onRemove, span = 1, onSpanChange, height, onHeightChange }: PppoeStatsCardProps) {
  const t = useTranslations("dashboard");
  const tc = useTranslations("common");
  const tp = useTranslations("pppoeServer");
  const { data, channelErrors, channelErrorSeq } = useDashboardData();
  const [readings, setReadings] = useState<Readings>({ points: [], count: null, at: 0 });
  const [paused, setPaused] = useState(false);
  const response = useStreamSnapshot(data.pppoeSessions, !paused);
  const [loading, setLoading] = useState(false);
  const [refreshOutcome, setRefreshOutcome] = useState<RefreshOutcome | null>(null);

  const chartHeight = Math.max(180, Math.min(420, cardPixelHeight(height ?? DEFAULT_HEIGHT) - 118));
  const streamErrorSeq = channelErrorSeq["pppoe-sessions"] ?? 0;
  const refreshCurrent = refreshOutcome !== null
    && refreshOutcome.payload === data.pppoeSessions
    && refreshOutcome.streamErrorSeq === streamErrorSeq;
  // The stream's own error is cleared by its next payload.
  const errorDetail = refreshCurrent ? refreshOutcome.error : channelErrors["pppoe-sessions"] ?? null;
  const shownError = errorDetail === null
    ? null
    : [tp("errors.loadSessions"), errorDetail].filter(Boolean).join("\n");

  useEffect(() => {
    if (!response) return;
    setReadings((current) => addReading(current, response, response.receivedAt));
  }, [response]);

  const fetchStats = async () => {
    const started = { payload: data.pppoeSessions, streamErrorSeq };
    const startedAt = Date.now();
    try {
      setLoading(true);
      const answer = await pppoeServerService.getSessions();
      setRefreshOutcome({ ...started, error: null });
      setReadings((current) => addReading(current, answer, startedAt));
    } catch (err) {
      setRefreshOutcome({ ...started, error: answeredMessage(err, "") });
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
            <CardTitle className="text-lg font-medium">{t("addCardModal.cards.pppoeStatistics.name")}</CardTitle>
            {shownError === null && readings.count !== null && (
              <p className="text-xs text-muted-foreground">{t("pppoe.activeSessions", { count: readings.count })}</p>
            )}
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
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onRemove} title={t("removeCard")}>
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pt-0">
        <FormErrorLine message={shownError} />
        <PPPoEStatsChart points={readings.points} height={chartHeight} sessionsOnly />
      </CardContent>
    </Card>
  );
}
