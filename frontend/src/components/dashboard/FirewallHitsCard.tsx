"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useTranslations } from "next-intl";
import { X, Flame } from "lucide-react";
import { CardSizeMenu } from "@/components/dashboard/CardSizeMenu";
import { CardLiveButton } from "@/components/dashboard/CardLiveButton";
import { CardStreamError } from "@/components/dashboard/CardStreamError";
import { CardWaiting } from "@/components/dashboard/CardWaiting";
import { useDashboardData } from "@/contexts/DashboardDataContext";
import { useChannelError } from "@/hooks/useChannelError";
import { useStreamSnapshot } from "@/hooks/useStreamSnapshot";
import type { FirewallHit } from "@/hooks/useDashboardSSE";
import { formatBytes, formatNumber, cn } from "@/lib/utils";

interface FirewallHitsCardProps {
  onRemove?: () => void;
  span?: number;
  onSpanChange?: (newSpan: number) => void;
  height?: number;
  onHeightChange?: (newHeight: number) => void;
  config?: Record<string, unknown>;
  onConfigChange?: (config: Record<string, unknown>) => void;
}

function chainLabel(hit: FirewallHit): string {
  if (hit.custom) return hit.chain;
  return hit.chain.replace("_raw", " raw");
}

function actionClass(action: string): string {
  if (action === "accept") return "bg-green-500/10 text-green-500 border-green-500/20";
  if (action === "drop") return "bg-red-500/10 text-red-500 border-red-500/20";
  if (action === "reject") return "bg-orange-500/10 text-orange-500 border-orange-500/20";
  if (action === "jump") return "bg-blue-500/10 text-blue-500 border-blue-500/20";
  return "";
}

function HitRow({ hit, rank }: { hit: FirewallHit; rank: number }) {
  const t = useTranslations("dashboard");
  const tc = useTranslations("common");
  const tz = useTranslations("firewallZones");
  return (
    <div className="flex items-center gap-2 px-3 py-2 text-sm border-b last:border-0">
      <span className="w-4 text-[11px] tabular-nums text-muted-foreground shrink-0">{rank}</span>
      <Badge variant="outline" className="text-[10px] h-4 px-1 font-mono uppercase shrink-0">
        {hit.family}
      </Badge>
      <span className="font-mono truncate" title={chainLabel(hit)}>
        {chainLabel(hit)}
      </span>
      <span className="font-mono text-xs text-muted-foreground shrink-0">
        {hit.rule === "default" ? tc("shown.default") : `#${hit.rule}`}
      </span>
      <Badge variant="outline" className={cn("text-[10px] h-4 px-1 uppercase shrink-0", actionClass(hit.action))}>
        {hit.action}
      </Badge>
      <div className="flex-1" />
      <span className="text-[11px] tabular-nums text-muted-foreground shrink-0" title={tz("table.bytes", { count: hit.bytes })}>
        {formatBytes(hit.bytes)}
      </span>
      <span className="text-xs tabular-nums font-medium shrink-0 w-[5.5rem] text-right" title={t("firewallHits.packetsTitle")}>
        {formatNumber(hit.packets)}
      </span>
    </div>
  );
}

export function FirewallHitsCard({
  onRemove,
  span = 1,
  onSpanChange,
  height,
  onHeightChange,
}: FirewallHitsCardProps) {
  const t = useTranslations("dashboard");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const { data: sseData } = useDashboardData();
  const streamError = useChannelError("firewall-statistics");
  const snapshot = useStreamSnapshot(sseData.firewallHits, autoRefresh);

  const status = snapshot;
  const hits = status?.hits ?? [];
  const loading = status === null;

  return (
    <Card className="flex flex-col h-full">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Flame className="h-5 w-5 text-primary shrink-0" />
          <CardTitle className="text-lg font-medium truncate">{t("addCardModal.cards.firewallHits.name")}</CardTitle>
          {status && status.total > 0 && (
            <Badge variant="outline" className="text-[10px] h-5 px-1.5 font-medium shrink-0">
              {status.total > hits.length
                ? t("firewallHits.ofTotal", { shown: hits.length, total: status.total })
                : hits.length}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <CardLiveButton live={autoRefresh} onLiveChange={setAutoRefresh} />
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
      <CardContent className="flex flex-col flex-1 min-h-0 p-0">
        {loading ? (
          <CardWaiting live={autoRefresh} error={streamError} />
        ) : hits.length === 0 ? (
          <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground">
            {t("firewallHits.none")}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="flex items-center gap-2 px-3 py-1 text-[10px] uppercase tracking-wide text-muted-foreground border-b bg-muted/30 sticky top-0">
              <span className="w-4">#</span>
              <span className="flex-1">{t("firewallHits.rule")}</span>
              <span className="w-[5.5rem] text-right">{t("firewallHits.packets")}</span>
            </div>
            {hits.map((hit, index) => (
              <HitRow key={`${hit.family}-${hit.custom}-${hit.chain}-${hit.rule}`} hit={hit} rank={index + 1} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
