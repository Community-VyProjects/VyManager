"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { formatBps, type SiteSummary, type Worst } from "@/lib/site-dashboard";

function Tile({ label, value, detail, bad }: { label: string; value: string; detail?: string; bad?: boolean }) {
  return (
    <div className={cn("rounded-lg border bg-card p-3", bad ? "border-red-500/50" : "border-border")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-lg font-semibold tabular-nums", bad && "text-red-500")}>{value}</p>
      {detail && <p className="truncate text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

export function SiteSummaryTiles({ summary }: { summary: SiteSummary }) {
  const t = useTranslations("siteDashboard");
  const worst = (w: Worst | null, threshold: number) => ({
    value: w ? `${w.pct.toFixed(1)}%` : "—",
    detail: w?.router,
    bad: !!w && w.pct >= threshold,
  });

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Tile
        label={t("summary.online")}
        value={`${summary.online} / ${summary.total}`}
        detail={summary.unreachable ? t("summary.unreachable", { count: summary.unreachable }) : undefined}
        bad={summary.unreachable > 0}
      />
      <Tile
        label={t("summary.throughput")}
        value={`↓ ${formatBps(summary.rxBps)}`}
        detail={`↑ ${formatBps(summary.txBps)}`}
      />
      <Tile label={t("summary.highestLoad")} {...worst(summary.load, 90)} />
      <Tile label={t("summary.highestMemory")} {...worst(summary.memory, 90)} />
      <Tile label={t("summary.highestDisk")} {...worst(summary.disk, 90)} />
      <Tile
        label={t("summary.health")}
        value={
          summary.routersWithRisingErrors || summary.vrrpIssues
            ? t("summary.issues", { count: summary.routersWithRisingErrors + summary.vrrpIssues })
            : t("summary.healthy")
        }
        detail={t("summary.healthDetail", {
          errors: summary.routersWithRisingErrors,
          vrrp: summary.vrrpIssues,
        })}
        bad={summary.routersWithRisingErrors + summary.vrrpIssues > 0}
      />
    </div>
  );
}
