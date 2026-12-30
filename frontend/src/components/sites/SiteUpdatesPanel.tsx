"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LoadFailedLine } from "@/components/ui/load-failed-line";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Loader2,
  RefreshCw,
  PackageSearch,
  Search,
} from "lucide-react";
import { UpdateStatusBadge } from "@/components/system/UpdateStatusBadge";
import { SiteUpdatesSummary } from "@/lib/api/system-updates";
import { cn } from "@/lib/utils";

/** Between the parts of one line; the same mark in every language. */
const PART_SEPARATOR = " · ";

interface SiteUpdatesPanelProps {
  summary: SiteUpdatesSummary | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function SiteUpdatesPanel({
  summary,
  loading,
  error,
  onRefresh,
}: SiteUpdatesPanelProps) {
  const t = useTranslations("sites");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    if (!summary) return [];
    const q = query.trim().toLowerCase();
    if (!q) return summary.instances;
    return summary.instances.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.host.toLowerCase().includes(q) ||
        (i.current_version ?? "").toLowerCase().includes(q) ||
        (i.available_version ?? "").toLowerCase().includes(q)
    );
  }, [summary, query]);

  if (error && !summary) {
    return (
      <LoadFailedLine message={error} onRetry={onRefresh} busy={loading} />
    );
  }

  // Nothing to show until we have a first result (avoid layout jump on empty sites).
  if (!summary && loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("updates.checking")}
      </div>
    );
  }

  if (!summary || summary.total === 0) {
    return null;
  }

  return (
    <>
      {/* Compact summary bar — opens the modal for the full, searchable list. */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5">
        <button
          type="button"
          className="flex items-center gap-3 text-left min-w-0"
          onClick={() => setOpen(true)}
        >
          <PackageSearch className="h-4 w-4 text-muted-foreground shrink-0" />
          <span className="text-sm font-medium truncate">
            {summary.up_to_date === summary.total
              ? t("updates.allUpToDate")
              : t("updates.summary", { withUpdates: summary.with_updates, total: summary.total })}
          </span>
          <span className="flex items-center gap-1.5 shrink-0">
            {summary.with_updates > 0 && (
              <Badge variant="secondary" className="bg-amber-500/15 text-amber-600 dark:text-amber-400">
                {t("updates.updatesBadge", { count: summary.with_updates })}
              </Badge>
            )}
            {summary.unreachable > 0 && (
              <Badge variant="secondary" className="bg-destructive/15 text-destructive">
                {t("updates.unreachableBadge", { count: summary.unreachable })}
              </Badge>
            )}
            {summary.check_failed > 0 && (
              <Badge variant="secondary" className="bg-destructive/15 text-destructive">
                {t("updates.checkFailedCount", { count: summary.check_failed })}
              </Badge>
            )}
          </span>
        </button>
        <div className="flex items-center gap-1 shrink-0">
          <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
            {t("updates.viewAll")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onRefresh}
            disabled={loading}
            title={t("updates.recheckTitle")}
            aria-label={t("updates.recheckTitle")}
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
        </div>
      </div>
      {!open && <LoadFailedLine message={error} onRetry={onRefresh} busy={loading} />}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PackageSearch className="h-5 w-5" />
              {t("updates.dialogTitle")}
            </DialogTitle>
            <DialogDescription>
              {[
                t("updates.dialogDescription", { withUpdates: summary.with_updates, total: summary.total }),
                ...(summary.unreachable > 0 ? [t("updates.unreachableBadge", { count: summary.unreachable })] : []),
                ...(summary.not_configured > 0
                  ? [t("updates.notConfiguredCount", { count: summary.not_configured })]
                  : []),
                ...(summary.check_failed > 0 ? [t("updates.checkFailedCount", { count: summary.check_failed })] : []),
              ].join(PART_SEPARATOR)}
            </DialogDescription>
          </DialogHeader>

          <LoadFailedLine message={error} onRetry={onRefresh} busy={loading} />

          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              aria-label={t("page.searchInstances")}
              placeholder={t("page.searchInstances")}
              className="pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {/* Scrollable list */}
          <div className="max-h-[55vh] overflow-y-auto -mx-1 px-1 rounded-md border border-border divide-y divide-border">
            {filtered.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                {t("updates.noMatch", { query })}
              </div>
            ) : (
              filtered.map((inst) => (
                <div
                  key={inst.instance_id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{inst.name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {[inst.host, ...(inst.current_version ? [`v${inst.current_version}`] : [])].join(PART_SEPARATOR)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <UpdateStatusBadge update={inst} />
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              {t("updates.shownCount", { shown: filtered.length, total: summary.total })}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={loading}
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              {t("updates.recheckAll")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
