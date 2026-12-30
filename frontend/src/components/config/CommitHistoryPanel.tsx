"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronRight, History, Loader2, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { answeredMessage } from "@/lib/api-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { pendingService, type HistoryEntry, type PendingAuthor } from "@/lib/api/pending";
import { onStreamEvent } from "@/lib/commit-signal";
import { cn } from "@/lib/utils";
import { Loads } from "@/lib/overlapping-reads";
import {
  MOST_SHOWN, confirmationOf, detailOf, historyEvents, operationCount, outcomeOf, reloadIn, scopeOf, unreadableOf,
  type Tone,
} from "./commit-history";
import { authorLabel } from "./pending-changes";
import { OperationList } from "./OperationList";

const TEXT: Record<Tone, string> = {
  ok: "text-green-700 dark:text-green-400",
  nothing: "text-muted-foreground",
  part: "text-amber-700 dark:text-amber-400",
};
const BORDER: Record<Tone, string> = {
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
  const tc = useTranslations("common");
  const tp = useTranslations("configChanges.pending");
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const [loads] = useState(() => new Loads());

  const load = useCallback(async () => {
    const overtaken = loads.begin();
    setLoading(true);
    try {
      const fetched = await pendingService.history(MOST_SHOWN);
      if (!overtaken()) {
        setEntries(fetched);
        setError(null);
      }
    } catch (err) {
      if (!overtaken()) {
        setError(answeredMessage(err, t("loadFailed")));
      }
    } finally {
      if (!overtaken()) {
        setLoading(false);
      }
    }
  }, [t, loads]);

  useEffect(() => {
    void load();
    // A commit or a confirmation while the list is on screen: show it.
    const changesHistory = historyEvents();
    return onStreamEvent((eventType, data) => {
      if (changesHistory(eventType, data)) {
        void load();
      }
    });
  }, [load]);

  // A rollback timer shown as running runs out: its row reads differently then, and no event says so.
  useEffect(() => {
    const wait = entries ? reloadIn(entries, Date.now()) : null;
    if (wait === null) {
      return;
    }
    const timer = setTimeout(() => void load(), wait);
    return () => clearTimeout(timer);
  }, [entries, load]);

  const name = (author: PendingAuthor) => {
    const who = authorLabel(author);
    return who.key === "authorNamed" ? who.name : tp(who.key);
  };
  const time = (moment: string) => new Date(moment).toLocaleString();
  const show = (id: string, shown: boolean) =>
    setOpen((was) => {
      const now = new Set(was);
      if (shown) {
        now.add(id);
      } else {
        now.delete(id);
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
          {tc("refresh")}
        </Button>
      </CardHeader>
      <CardContent>
        {error && (
          <div className="mb-3">
            <FormErrorLine message={error} />
          </div>
        )}
        {entries !== null && entries.length === 0 && <p className="text-sm text-muted-foreground">{t("none")}</p>}
        <ul className="space-y-2">
          {(entries ?? []).map((entry) => {
            const outcome = outcomeOf(entry);
            const confirmation = confirmationOf(entry.confirmation);
            const detail = detailOf(entry);
            const shown = open.has(entry.id);
            return (
              <Collapsible asChild key={entry.id} open={shown} onOpenChange={(now) => show(entry.id, now)}>
                <li className="rounded border p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-xs text-muted-foreground">{time(entry.created_at)}</span>
                    <span>{t(scopeOf(entry), { name: name(entry.actor), scope: entry.scope })}</span>
                    <Badge variant="outline" className={cn(BORDER[outcome.tone], TEXT[outcome.tone])}>
                      {t(outcome.key, { status: entry.status })}
                    </Badge>
                  </div>
                  {confirmation && (
                    <p className={cn("text-xs mt-1", TEXT[confirmation.tone])}>
                      {t(confirmation.key, {
                        time: time(confirmation.when),
                        name: entry.confirmation?.by ? name(entry.confirmation.by) : tp("authorUnknown"),
                        state: entry.confirmation?.state ?? "",
                      })}
                    </p>
                  )}
                  {detail === "detailOperations" ? (
                    <CollapsibleTrigger asChild>
                      <Button variant="ghost" size="sm" className="mt-1 h-7 px-1">
                        {shown ? <ChevronDown className="h-4 w-4 mr-1" /> : <ChevronRight className="h-4 w-4 mr-1" />}
                        {t("detailOperations", { count: operationCount(entry) })}
                      </Button>
                    </CollapsibleTrigger>
                  ) : (
                    <p className="text-xs text-muted-foreground mt-1">{t(detail)}</p>
                  )}
                  <CollapsibleContent asChild>
                    <ul className="mt-2 space-y-2">
                      {entry.changes.map((change) => (
                        <li key={change.id} className="rounded bg-muted/50 p-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-medium">{name(change.author)}</span>
                            {change.feature && <Badge variant="secondary" className="font-mono">{change.feature}</Badge>}
                          </div>
                          {change.operations === null ? (
                            <p className="text-xs text-muted-foreground mt-1">{t(unreadableOf(entry))}</p>
                          ) : (
                            <OperationList operations={change.operations} className="mt-1" />
                          )}
                        </li>
                      ))}
                    </ul>
                  </CollapsibleContent>
                </li>
              </Collapsible>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
