"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/useToast";
import { apiClient } from "@/lib/api/client";
import { pendingService, type PendingAuthor } from "@/lib/api/pending";
import { mayToast, noticeFor, onCommitted } from "@/lib/commit-signal";
import { authorLabel } from "./pending-changes";

// How far back the history is asked for the entry an event names: commits can come in a row.
const LOOK_BACK = 10;

/**
 * Tells of commits other users made to this router, and says when the open page no longer
 * shows what the router holds. Heard on the banner event stream, so only by users who may
 * read the configuration.
 */
export function CommitNotices() {
  const t = useTranslations("configChanges.commitNotice");
  const tp = useTranslations("configChanges.pending");
  const pathname = usePathname();
  const { toast } = useToast();
  // The page that changed under the user, and who committed (null: the user).
  const [changed, setChanged] = useState<{ page: string; by: string | null } | null>(null);
  const lastToast = useRef<number | null>(null);
  // The page on screen, for an answer that comes back after the user went elsewhere.
  const page = useRef(pathname);
  useEffect(() => {
    page.current = pathname;
  }, [pathname]);

  useEffect(() => {
    const name = (author: PendingAuthor) => {
      const who = authorLabel(author);
      return who.key === "authorNamed" ? who.name : tp(who.key);
    };

    return onCommitted(async (id) => {
      const askedOn = page.current;
      let entry;
      try {
        entry = (await pendingService.history(LOOK_BACK)).find((commit) => commit.id === id);
      } catch {
        return; // not allowed to read the history, or it cannot be reached: nothing to tell
      }
      if (!entry || page.current !== askedOn) {
        return;
      }
      const notice = noticeFor(entry, (feature) => apiClient.pageShows(feature));
      if (notice.toast && mayToast(Date.now(), lastToast.current)) {
        lastToast.current = Date.now();
        const who = name(entry.actor);
        if (notice.toast === "unclean") {
          toast.error(t("uncleanTitle", { name: who }), t("uncleanMessage"));
        } else {
          toast.info(t(`${notice.toast}Title`, { name: who }), t("changedMessage"));
        }
      }
      if (notice.page === "forget") {
        apiClient.forgetPageConfig();
      } else if (notice.page === "changed") {
        setChanged({ page: askedOn, by: entry.actor.mine ? null : name(entry.actor) });
      }
    });
  }, [t, tp, toast]);

  if (!changed || changed.page !== pathname) {
    return null;
  }
  return (
    <div className="shrink-0 z-10 bg-sky-600 shadow-lg border-b border-sky-700/20">
      <div className="container mx-auto px-4 py-2">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <p className="text-sm font-semibold text-white">{t("pageChanged")}</p>
            <p className="text-xs text-sky-100">
              {changed.by ? t("pageChangedBy", { name: changed.by }) : t("pageChangedOwn")}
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
              onClick={() => setChanged(null)}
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
