"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/useToast";
import { apiClient } from "@/lib/api/client";
import { pendingService, type HistoryEntry, type PendingAuthor } from "@/lib/api/pending";
import { CommitWatcher, onCommitted, type CommitWatch, type PageMark } from "@/lib/commit-signal";
import { authorLabel } from "./pending-changes";

/**
 * The page on screen and its load of config (see CommitWatch.page): the path, which visit to a
 * page this is (leaving and coming back is another one), and the client's load of the config.
 */
const pageNow = (pathname: string, visit: number) => `${pathname}#${visit}#${apiClient.pageLoad()}`;

/**
 * Tells of commits other users made to this router, and says when the open page no longer
 * shows what the router holds. Heard on the banner event stream, so only by users who may
 * read the configuration. What is told and when is decided in lib/commit-signal.ts.
 */
export function CommitNotices() {
  const t = useTranslations("configChanges.commitNotice");
  const tp = useTranslations("configChanges.pending");
  const pathname = usePathname();
  const { toast } = useToast();
  const [mark, setMark] = useState<PageMark | null>(null);
  // Counted as the path changes: what was said about a page is over once the user leaves it.
  const [visit, setVisit] = useState({ pathname, count: 0 });
  if (visit.pathname !== pathname) {
    setVisit({ pathname, count: visit.count + 1 });
  }
  const visits = visit.pathname === pathname ? visit.count : visit.count + 1;

  const name = (author: PendingAuthor) => {
    const who = authorLabel(author);
    return who.key === "authorNamed" ? who.name : tp(who.key);
  };

  // What the watcher calls, as of the latest render: it is made once and outlives renders.
  const now: Pick<CommitWatch, "page" | "toast" | "mark"> = {
    page: () => pageNow(pathname, visits), // asked when called: the client's load changes without a render
    toast: (kind, entry: HistoryEntry) => {
      const who = name(entry.actor);
      if (kind === "unclean") {
        toast.error(t("uncleanTitle", { name: who }), t("uncleanMessage"));
      } else {
        toast.info(t(`${kind}Title`, { name: who }), t("changedMessage"));
      }
    },
    mark: setMark,
  };
  const latest = useRef(now);
  useEffect(() => {
    latest.current = now;
  });

  useEffect(() => {
    const watcher = new CommitWatcher({
      history: (limit) => pendingService.history(limit),
      pageShows: (feature) => apiClient.pageShows(feature),
      now: () => Date.now(),
      page: () => latest.current.page(),
      toast: (kind, entry) => latest.current.toast(kind, entry),
      mark: (made) => latest.current.mark(made),
    });
    return onCommitted((id) => {
      void watcher.heard(id);
    });
  }, []);

  if (!mark || mark.page !== pageNow(pathname, visits)) {
    return null;
  }
  const { entry, kind } = mark;
  const by = entry.scope === "restore" ? "restoredBy" : entry.scope === "discard" ? "discardedBy" : "committedBy";
  return (
    <div className="shrink-0 z-10 bg-sky-600 shadow-lg border-b border-sky-700/20">
      <div className="container mx-auto px-4 py-2">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <p className="text-sm font-semibold text-white">{t(kind === "changed" ? "pageChanged" : "pageCommitted")}</p>
            <p className="text-xs text-sky-100">
              {!entry.actor.mine && <>{t(by, { name: name(entry.actor) })} </>}
              {t(kind === "changed" ? "reloadToSee" : "reloadToChange")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.location.reload()}
              className="bg-white text-sky-700 hover:bg-sky-50 font-semibold"
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              {t("reload")}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("dismiss")}
              onClick={() => setMark(null)}
              className="text-white hover:bg-white/20 hover:text-white"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
