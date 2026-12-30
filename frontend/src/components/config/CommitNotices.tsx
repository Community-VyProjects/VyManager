"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/useToast";
import { apiClient } from "@/lib/api/client";
import { pendingService, type PendingAuthor } from "@/lib/api/pending";
import {
  CommitWatcher, barFor, onCommitted, pageName, toastFor, visitOf, type CommitWatch, type PageMark,
} from "@/lib/commit-signal";
import { authorLabel } from "./pending-changes";

/**
 * Tells of commits other users made to this router, and of pending changes of this user's
 * that someone else removed, and says when the open page no longer shows what the router
 * holds. The banner event stream tells of commits only to users who may read the configuration.
 * What is told, when, and what the bar says is decided in lib/commit-signal.ts; this
 * component draws it.
 */
export function CommitNotices() {
  const t = useTranslations("configChanges.commitNotice");
  const tp = useTranslations("configChanges.pending");
  const pathname = usePathname();
  const { toast } = useToast();
  const [mark, setMark] = useState<PageMark | null>(null);
  const [visit, setVisit] = useState({ pathname, count: 0 });
  const visitNow = visitOf(visit, pathname);
  if (visitNow !== visit) {
    setVisit(visitNow);
  }
  // Drawn again when the client's load changes (its own discard or restore, another router).
  const load = useSyncExternalStore(apiClient.onPageLoad, apiClient.pageLoad, () => 0);

  const name = (author: PendingAuthor) => {
    const who = authorLabel(author);
    return who.key === "authorNamed" ? who.name : tp(who.key);
  };

  // What the watcher calls, as of the latest render: it is made once and outlives renders.
  const now: Pick<CommitWatch, "page" | "toast" | "mark"> = {
    // The load is asked when called: it can change before this component is drawn again.
    page: () => pageName(pathname, visitNow.count, apiClient.pageLoad()),
    toast: (kind, entry) => {
      const told = toastFor(kind);
      toast[told.variant](t(told.title, { name: name(entry.actor) }), t(told.message));
    },
    mark: setMark,
  };
  const latest = useRef(now);
  useEffect(() => {
    latest.current = now;
  });

  useEffect(() => {
    const watcher = new CommitWatcher({
      history: (limit) => apiClient.background(() => pendingService.history(limit)),
      pageShows: (feature) => apiClient.pageShows(feature),
      now: () => Date.now(),
      router: apiClient.router,
      page: () => latest.current.page(),
      toast: (kind, entry) => latest.current.toast(kind, entry),
      mark: (made) => latest.current.mark(made),
    });
    return onCommitted((id) => {
      void watcher.heard(id);
    });
  }, []);

  const bar = barFor(mark, pageName(pathname, visitNow.count, load));
  if (!bar || !mark) {
    return null;
  }
  return (
    <div className="shrink-0 z-10 bg-sky-600 shadow-lg border-b border-sky-700/20">
      <div className="container mx-auto px-4 py-2">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-1 basis-48 flex-col wrap-anywhere">
            <p className="text-sm font-semibold text-white">{t(bar.title)}</p>
            <p className="text-xs text-sky-100">
              {bar.by && <>{t(bar.by, { name: name(mark.entry.actor) })} </>}
              {t(bar.hint)}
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
