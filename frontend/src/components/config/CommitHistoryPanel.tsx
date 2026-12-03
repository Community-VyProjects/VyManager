"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronRight, History, Loader2, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { pendingService, type HistoryEntry, type PendingAuthor } from "@/lib/api/pending";
import { onCommitted } from "@/lib/commit-signal";
import { cn } from "@/lib/utils";
import {
  MOST_SHOWN, confirmationOf, detailOf, operationCount, scopeOf, statusOf, type StatusTone,
} from "./commit-history";
import { authorLabel, operationText } from "./pending-changes";

const TEXT: Record<StatusTone, string> = {
  ok: "text-green-700 dark:text-green-400",
  nothing: "text-muted-foreground",
  part: "text-amber-700 dark:text-amber-400",
};
const BORDER: Record<StatusTone, string> = {
  ok: "border-green-500/50",
  nothing: "border-border",
  part: "border-amber-500/60",
};

/**
 * The commits VyManager sent to this router, newest first: who, what kind, how it ended, and
 * the changes that went with it. Read-only. What each row says is decided in commit-history.ts.
 */
export function CommitHistoryPanel() {
  const t = useTranslations("configChanges.history");
  const tp = useTranslations("configChanges.pending");
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEntries(await pendingService.history(MOST_SHOWN));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    // A commit reached the history while the list is on screen: show it.
    return onCommitted(() => {
      void load();
    });
  }, [load]);

  const name = (author: PendingAuthor) => {
    const who = authorLabel(author);
    return who.key === "authorNamed" ? who.name : tp(who.key);
  };
  const time = (moment: string) => new Date(moment).toLocaleString();
  const toggle = (id: string) =>
    setOpen((was) => {
      const now = new Set(was);
      if (!now.delete(id)) {
        now.add(id);
      }
      return now;
    });

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2">
            <History className="h-5 w-5" />
            {t("title")}
          </CardTitle>
          <CardDescription>{t("description", { shown: MOST_SHOWN })}</CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
          {t("refresh")}
        </Button>
      </CardHeader>
      <CardContent>
        {failed && <p className="text-sm text-destructive mb-3">{t("loadFailed")}</p>}
        {entries !== null && entries.length === 0 && <p className="text-sm text-muted-foreground">{t("none")}</p>}
        <ul className="space-y-2">
          {(entries ?? []).map((entry) => {
            const status = statusOf(entry.status);
            const confirmation = confirmationOf(entry.confirmation);
            const detail = detailOf(entry);
            const shown = open.has(entry.id);
            return (
              <li key={entry.id} className="rounded border p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-xs text-muted-foreground">{time(entry.created_at)}</span>
                  <span className="font-medium">{name(entry.actor)}</span>
                  <span>{t(scopeOf(entry.scope), { scope: entry.scope })}</span>
                  <Badge variant="outline" className={cn(BORDER[status.tone], TEXT[status.tone])}>
                    {t(status.key, { status: entry.status })}
                  </Badge>
                </div>
                {confirmation && (
                  <p className={cn("text-xs mt-1", TEXT[confirmation.tone])}>
                    {t(confirmation.key, {
                      time: time(confirmation.when),
                      name: entry.confirmation?.by ? name(entry.confirmation.by) : tp("authorUnknown"),
                    })}
                  </p>
                )}
                {detail === "detailOperations" ? (
                  <Button variant="ghost" size="sm" className="mt-1 h-7 px-1" onClick={() => toggle(entry.id)} aria-expanded={shown}>
                    {shown ? <ChevronDown className="h-4 w-4 mr-1" /> : <ChevronRight className="h-4 w-4 mr-1" />}
                    {t("detailOperations", { count: operationCount(entry) })}
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground mt-1">{t(detail)}</p>
                )}
                {shown && (
                  <ul className="mt-2 space-y-2">
                    {entry.changes.map((change) => (
                      <li key={change.id} className="rounded bg-muted/50 p-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-medium">{name(change.author)}</span>
                          {change.feature && <Badge variant="secondary" className="font-mono">{change.feature}</Badge>}
                        </div>
                        {change.operations === null ? (
                          <p className="text-xs text-muted-foreground mt-1">{t("detailUnreadable")}</p>
                        ) : (
                          <pre className="mt-1 text-xs font-mono whitespace-pre-wrap break-all">
                            {change.operations.map(operationText).join("\n")}
                          </pre>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
