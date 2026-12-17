"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle, ArrowDown, ArrowUp, Loader2, Server } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { diskPercent, formatBps, memoryPercent, type SiteRouter } from "@/lib/site-dashboard";

const STATUS_DOT: Record<SiteRouter["status"], string> = {
  online: "bg-green-500",
  connecting: "bg-yellow-500 animate-pulse",
  unreachable: "bg-red-500",
  inactive: "bg-muted-foreground",
};

function Meter({ label, pct }: { label: string; pct: number | null | undefined }) {
  const value = pct == null ? null : Math.min(100, Math.max(0, pct));
  const color = value == null ? "" : value < 70 ? "bg-green-500" : value < 90 ? "bg-yellow-500" : "bg-red-500";
  return (
    <div>
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">{value == null ? "—" : `${value.toFixed(1)}%`}</span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-muted">
        {value != null && <div className={cn("h-full rounded-full", color)} style={{ width: `${value}%` }} />}
      </div>
    </div>
  );
}

const stateVariant = (state: string | null) =>
  state?.toUpperCase() === "MASTER" ? "default" : state?.toUpperCase() === "FAULT" ? "destructive" : "secondary";

export function RouterHealthCard({
  router,
  onOpen,
  opening,
}: {
  router: SiteRouter;
  onOpen: () => void;
  opening: boolean;
}) {
  const t = useTranslations("siteDashboard");
  const sys = router.system;
  const totals = router.totals;
  const can = (event: string) => router.events.includes(event);
  const model = [sys?.version?.hardware_vendor, sys?.version?.hardware_model].filter(Boolean).join(" ");
  const errors = totals ? totals.rx_errors + totals.tx_errors : null;
  const drops = totals ? totals.rx_dropped + totals.tx_dropped : null;

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-lg border bg-card p-4",
        router.status === "unreachable" ? "border-red-500/50" : "border-border",
      )}
    >
      <div className="flex items-start gap-3">
        <div className="shrink-0 rounded-lg bg-muted p-2">
          <Server className="h-5 w-5 text-muted-foreground" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold break-all">{router.name}</h3>
            <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[router.status])} />
          </div>
          <p className="text-xs text-muted-foreground break-all">
            {router.host}:{router.port}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(`status.${router.status}`)}
            {sys?.version?.version && ` · VyOS ${sys.version.version}`}
            {model && ` · ${model}`}
          </p>
        </div>
      </div>

      {router.status === "online" || sys || totals ? (
        <>
          {can("system-info") && (
            <div className="space-y-2">
              {sys?.load?.uptime && (
                <p className="text-xs text-muted-foreground">{t("uptime", { value: sys.load.uptime })}</p>
              )}
              <Meter label={t("load")} pct={sys?.load?.load_1min} />
              <Meter label={t("memory")} pct={memoryPercent(sys?.memory)} />
              <Meter label={t("disk")} pct={diskPercent(sys?.disk)} />
            </div>
          )}

          {can("interface-counters") && (
            <div className="grid grid-cols-2 gap-2 rounded-md bg-muted/40 p-2 text-xs">
              <span className="flex items-center gap-1 tabular-nums">
                <ArrowDown className="h-3 w-3 text-blue-500" />
                {formatBps(router.rxBps)}
              </span>
              <span className="flex items-center gap-1 tabular-nums">
                <ArrowUp className="h-3 w-3 text-orange-500" />
                {formatBps(router.txBps)}
              </span>
              <span className="text-muted-foreground">
                {t("interfaces", { count: totals?.interfaces ?? 0 })}
              </span>
              <span
                className={cn("flex items-center gap-1", router.errorsRising ? "text-red-500" : "text-muted-foreground")}
                title={router.errorsRising ? t("errorsRising") : undefined}
              >
                {router.errorsRising && <AlertTriangle className="h-3 w-3" />}
                {t("errorsDrops", { errors: errors ?? 0, drops: drops ?? 0 })}
              </span>
            </div>
          )}

          {can("vrrp-status") && (router.vrrp?.groups.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1">
              {router.vrrp!.groups.map((g) => (
                <Badge key={`${g.name}/${g.vrid}`} variant={stateVariant(g.state)} className="text-[11px]">
                  {g.name} {g.state ?? "?"}
                </Badge>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className="py-4 text-center text-xs text-muted-foreground">
          {router.status === "connecting" ? t("waiting") : t(`status.${router.status}`)}
        </p>
      )}

      <Button
        size="sm"
        variant="outline"
        className="mt-auto w-full"
        disabled={!router.is_active || opening}
        onClick={onOpen}
      >
        {opening && <Loader2 className="h-4 w-4 animate-spin" />}
        {t("openRouter")}
      </Button>
    </div>
  );
}
