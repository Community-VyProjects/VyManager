"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronRight, GitCommitHorizontal, ListChecks, Loader2, Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiClient } from "@/lib/api/client";
import type { CommitConfirmStatus } from "@/lib/api/config";
import {
  pendingService,
  type CommitPendingResponse,
  type PendingChange,
  type PendingDiff,
  type PendingScope,
} from "@/lib/api/pending";
import { onPendingChanged } from "@/lib/pending-signal";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/useToast";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { caughtMessage } from "@/lib/api-error";
import {
  authorLabel,
  commitArmsTimer,
  commitChoices,
  commitWaitsForConfirm,
  conflictLines,
  conflictReasonKey,
  failureAfter,
  pathText,
  pendingCounts,
  pointedAt,
  removalNeedsConfirm,
  sameChanges,
  showsCommands,
} from "./pending-changes";
import { OperationList } from "./OperationList";
import { PendingDiffView } from "./PendingDiff";

interface PendingChangesBannerProps {
  commitConfirm: CommitConfirmStatus | null;
}

/** The review's two views: the router's config with the changes on it, and the changes one by one. */
type ReviewTab = "result" | "changes";

/** A commit that did not go through: what the review shows until the next attempt. */
interface FailedCommit {
  scope: PendingScope;
  result: CommitPendingResponse;
}

/**
 * The changes saved on pages and not on the router yet (staged): how many,
 * a review of each with who made it, and the commit that sends them.
 */
export function PendingChangesBanner({ commitConfirm }: PendingChangesBannerProps) {
  const t = useTranslations("configChanges.pending");
  const tc = useTranslations("common");
  const [changes, setChanges] = useState<PendingChange[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // a change id, "discard", or a commit scope
  const [failed, setFailed] = useState<FailedCommit | null>(null);
  const [error, setError] = useState<string | null>(null);
  // What is asked about before it is taken out: one's own changes ("discard"), or another user's change.
  const [asking, setAsking] = useState<"discard" | PendingChange | null>(null);
  // What the question was about and how many changes it named, kept while its dialog closes
  // (it still shows its text then, and the list has moved on).
  const [asked, setAsked] = useState<{ what: "discard" | PendingChange; count: number }>({ what: "discard", count: 0 });
  // The changes the user opened or closed in the review, by id (see showsCommands).
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());
  // The changes this user took out in this dialog since a commit failed (see failureAfter).
  const removedHere = useRef(new Set<string>());
  const shown = useRef<PendingChange[]>([]);
  // Fetches can answer out of order (signals, focus, this dialog's own): an answer older than
  // the one on screen is dropped.
  const fetches = useRef(0);
  const applied = useRef(0);
  // A change was taken out while the review was open: the page under it still shows it.
  const pageIsStale = useRef(false);
  // The comparison with the router, fetched while the review is open (again whenever the list
  // changes); only the last fetch begun sets it, its error and whether it is loading.
  const [tab, setTab] = useState<ReviewTab>("result");
  const [diff, setDiff] = useState<PendingDiff | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const diffFetches = useRef(0);
  const reviewOpen = useRef(false);
  const { toast } = useToast();
  const { canWrite, isLoading: permissionsLoading } = usePermissions();

  const loadDiff = useCallback(async () => {
    const fetch = ++diffFetches.current;
    setDiffLoading(true);
    try {
      const fetched = await apiClient.background(() => pendingService.diff());
      if (fetch === diffFetches.current) {
        setDiff(fetched);
        setDiffError(null);
      }
    } catch {
      // The backend's reason is a fixed English text that says no more than this one.
      if (fetch === diffFetches.current) {
        setDiff(null);
        setDiffError(t("diffFailed"));
      }
    } finally {
      if (fetch === diffFetches.current) {
        setDiffLoading(false);
      }
    }
  }, [t]);

  // ``withDiff``: also fetch the comparison again when the list changed while the review is open
  // (false for a caller that fetches it itself next).
  const fetchList = useCallback(async (withDiff: boolean) => {
    const fetch = ++fetches.current;
    try {
      const fetched = await apiClient.background(() => pendingService.list());
      if (fetch < applied.current) {
        return; // a later fetch already answered
      }
      applied.current = fetch;
      if (!sameChanges(shown.current, fetched)) {
        // What a failed commit reported was about the list as it was (see failureAfter).
        const before = shown.current;
        setFailed((was) => {
          const result = was && failureAfter(was.result, before, fetched, removedHere.current);
          return was && result ? { ...was, result } : null;
        });
        setError(null);
        if (reviewOpen.current && withDiff) {
          void loadDiff(); // what the list adds up to changed with it
        }
      }
      shown.current = fetched;
      setChanges(fetched);
    } catch {
      // No instance yet, or the list could not be fetched: the next signal tries again.
    }
  }, [loadDiff]);

  const load = useCallback(() => fetchList(true), [fetchList]);

  useEffect(() => {
    load();
    // The event stream needs read on the configuration; without it, coming back to the window is a signal too.
    window.addEventListener("focus", load);
    const off = onPendingChanged(load);
    return () => {
      window.removeEventListener("focus", load);
      off();
    };
  }, [load]);

  const openReview = (on: ReviewTab) => {
    reviewOpen.current = true;
    setReviewing(true);
    setTab(on);
    void loadDiff();
  };

  const closeReview = () => {
    if (busy) return;
    reviewOpen.current = false;
    diffFetches.current += 1; // an answer still on its way is for a review that is gone
    setDiff(null);
    setDiffError(null);
    setDiffLoading(false);
    setReviewing(false);
    setFailed(null);
    setError(null);
    setChosen(new Map());
    if (pageIsStale.current) {
      window.location.reload();
    }
  };

  const ask = (what: "discard" | PendingChange) => {
    setAsked({ what, count: pendingCounts(shown.current).mine });
    setAsking(what);
  };

  // The question names how many changes go as the list stands (it can grow while the question is
  // open); what it said is kept from the moment it is answered, for the text while it closes.
  const answered = () => setAsked((was) => ({ ...was, count: pendingCounts(shown.current).mine }));

  const takeOut = async (what: "discard" | PendingChange) => {
    setBusy(what === "discard" ? "discard" : what.id);
    answered();
    let failure: string | null = null;
    const taken = what === "discard"
      ? shown.current.filter((change) => change.author.mine).map((change) => change.id)
      : [what.id];
    try {
      if (what === "discard") {
        await pendingService.discard("mine");
      } else {
        await pendingService.remove(what.id);
      }
      taken.forEach((id) => removedHere.current.add(id));
      pageIsStale.current = true;
    } catch (err) {
      failure = caughtMessage(err, t("removeFailed"));
    } finally {
      await load();
      setError(failure);
      setBusy(null);
      setAsking(null);
    }
  };

  const commit = async (scope: PendingScope, acknowledged?: string) => {
    setBusy(scope);
    setError(null);
    const sent = shown.current;
    removedHere.current = new Set();
    try {
      const result = await pendingService.commit(scope, acknowledged);
      if (result.success) {
        toast.success(t("committedTitle"), t("committedMessage", { count: result.committed }));
        // Every page now shows the router's own config again.
        window.location.reload();
        return;
      }
      // The list first: the report stays for as long as it is about the list on screen. A list
      // that already differs from the one the commit was sent for gets no report, only the note.
      // The comparison is fetched once, by openReview: the router can hold part of the commit now.
      await fetchList(false);
      const about = failureAfter(result, sent, shown.current, removedHere.current);
      setFailed(about ? { scope, result: about } : null);
      if (about) {
        // The changes the report points at are opened, and stay open when the report goes.
        setChosen((was) => {
          const now = new Map(was);
          pointedAt(about).forEach((id) => now.set(id, true));
          return now;
        });
      }
      if (!about) {
        setError(t("listChanged"));
      }
      // The report points at changes: shown one by one, where they are marked.
      openReview(about && pointedAt(about).length > 0 ? "changes" : "result");
    } catch (err) {
      await fetchList(false);
      setFailed(null);
      // Without an answer nobody knows how the commit ended; the list was read again above.
      setError(caughtMessage(err, t("commitUnanswered")));
      openReview("result");
    } finally {
      setBusy(null);
    }
  };

  if (changes.length === 0 && !reviewing) {
    return null;
  }

  const counts = pendingCounts(changes);
  // Not offered until the permissions are known: "commit mine" would show to a user who may commit all.
  const choices = permissionsLoading ? [] : commitChoices(counts, canWrite(FeatureGroup.CONFIGURATION));
  const waits = commitWaitsForConfirm(commitConfirm);
  const armsTimer = commitArmsTimer(commitConfirm);
  const conflicts = failed?.result.conflicts ?? [];
  const askedCount = asking !== null && busy === null ? counts.mine : asked.count;
  const marked = new Set(failed ? pointedAt(failed.result) : []);

  const commitButton = (scope: PendingScope, onBanner: boolean) => (
    <Button
      key={scope}
      size="sm"
      variant={onBanner || scope === choices[0] ? "default" : "outline"}
      onClick={() => commit(scope)}
      disabled={busy !== null || waits}
      className={cn(onBanner && "bg-white text-violet-700 hover:bg-violet-50 font-semibold")}
    >
      {busy === scope ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <GitCommitHorizontal className="h-4 w-4 mr-2" />}
      {scope === "all" ? t("commitAll", { count: counts.total }) : t("commitMine", { count: counts.mine })}
    </Button>
  );

  return (
    <>
      {changes.length > 0 && (
        <div className="shrink-0 z-10 bg-gradient-to-r from-violet-600 to-indigo-500 shadow-lg border-b border-violet-700/20">
          <div className="container mx-auto px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-1 basis-48 wrap-anywhere items-center gap-3">
                <ListChecks className="h-5 w-5 text-white flex-shrink-0" />
                <div className="flex min-w-0 flex-col">
                  <p className="text-sm font-semibold text-white">{t("title")}</p>
                  <p className="text-xs text-violet-100">
                    {t("summary", { count: counts.total })}
                    {counts.others > 0 && counts.mine > 0 && <> · {t("summaryMine", { count: counts.mine })}</>}
                    {counts.mine === 0 && <> · {t("summaryNoneMine")}</>}
                  </p>
                  {waits && <p className="text-xs font-medium text-white">{t("waitsForConfirm")}</p>}
                  {armsTimer && <p className="text-xs font-medium text-white">{t("armsTimer")}</p>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openReview("result")}
                  className="bg-white/20 text-white border-white/40 hover:bg-white/30 hover:text-white font-medium shadow-sm"
                >
                  <ListChecks className="h-4 w-4 mr-2" />
                  {t("review")}
                </Button>
                {choices.slice(0, 1).map((scope) => commitButton(scope, true))}
              </div>
            </div>
          </div>
        </div>
      )}

      <Dialog open={reviewing} onOpenChange={(open) => { if (!open) closeReview(); }}>
        <DialogContent className="sm:max-w-3xl max-h-[85vh] flex flex-col overflow-y-auto">
          <DialogHeader className="shrink-0">
            <DialogTitle>{t("reviewTitle")}</DialogTitle>
            <DialogDescription>{t("reviewDescription")}</DialogDescription>
          </DialogHeader>

          {(error || failed) && (
            <div className="shrink-0 max-h-[35vh] overflow-y-auto space-y-4">
              {error && (
                <FormErrorLine message={error} />
              )}
              {failed && conflicts.length === 0 && (
                <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 p-3 space-y-2">
                  <p className="text-sm font-medium text-destructive">{t("commitFailed")}</p>
                  <p className="text-sm whitespace-pre-wrap">{failed.result.error}</p>
                  {failed.result.left_on_router.length > 0 && (
                    <div>
                      <p className="text-sm font-medium">{t("leftOnRouter")}</p>
                      <OperationList operations={failed.result.left_on_router} />
                    </div>
                  )}
                </div>
              )}
              {failed && conflicts.length > 0 && (
                <div role="alert" className="rounded border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                  <p className="text-sm font-medium">{t("conflictsTitle")}</p>
                  <ul className="text-sm space-y-1">
                    {conflictLines(conflicts).map((conflict, index) => (
                      <li key={index}>
                        <span className="font-mono text-xs">{pathText(conflict.path)}</span>
                        {" — "}
                        {t(conflictReasonKey(conflict.reason))}
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm">{t("conflictsHelp")}</p>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => commit(failed.scope, failed.result.conflicts_token ?? "")}
                    disabled={busy !== null || waits}
                  >
                    {busy === failed.scope && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    {t("commitAnyway")}
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Never smaller than a few lines: a window too short for all of it scrolls the dialog instead. */}
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value === "changes" ? "changes" : "result")}
            className="flex-1 min-h-32 flex flex-col"
          >
            <TabsList className="shrink-0">
              <TabsTrigger value="result">{t("tabResult")}</TabsTrigger>
              <TabsTrigger value="changes">{t("tabByChange", { count: changes.length })}</TabsTrigger>
            </TabsList>
            <TabsContent value="result" className="flex-1 min-h-0 overflow-y-auto pr-3">
              <PendingDiffView diff={diff} loading={diffLoading} error={diffError} />
            </TabsContent>
            <TabsContent value="changes" className="flex-1 min-h-0 overflow-y-auto md:scroll-pt-24 pr-3">
              {changes.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("none")}</p>
              ) : (
                <ul className="space-y-3">
                  {changes.map((change) => {
                    const who = authorLabel(change.author);
                    const open = showsCommands(change, chosen);
                    return (
                      <Collapsible
                        asChild
                        key={change.id}
                        open={open}
                        onOpenChange={(now) => setChosen((was) => new Map(was).set(change.id, now))}
                        disabled={change.operations === null}
                      >
                        <li className={cn("rounded border p-3", marked.has(change.id) && "border-destructive/60 bg-destructive/5")}>
                          {/*
                            Stays in view while its commands scroll: which change this is, and the way to close it.
                            Only on a window wide enough that the line takes two rows at most; the list's scroll
                            padding (md:scroll-pt-24) is taller than that, so a focused control is not left under it.
                          */}
                          <div className="md:sticky md:top-0 md:z-10 -mx-3 -my-3 flex items-start justify-between gap-3 rounded bg-background p-3">
                            <CollapsibleTrigger className="flex min-w-0 flex-1 flex-wrap items-center gap-2 rounded text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                              {/* One row whatever the name's length: the arrow stays beside the name it opens. */}
                              <span className="flex min-w-0 max-w-full items-center gap-2">
                                {change.operations !== null && (
                                  open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />
                                )}
                                <span
                                  className="min-w-0 truncate font-medium"
                                  title={who.key === "authorNamed" ? who.name : undefined}
                                >
                                  {who.key === "authorNamed" ? who.name : t(who.key)}
                                </span>
                              </span>
                              <Badge variant="secondary" className="font-mono">{change.feature}</Badge>
                              <span className="text-xs text-muted-foreground">
                                {new Date(change.created_at).toLocaleString()}
                              </span>
                              {change.operations !== null && (
                                <span className="text-xs text-muted-foreground">
                                  {t("commandCount", { count: change.operations.length })}
                                </span>
                              )}
                              {!change.for_this_version && <Badge variant="destructive">{t("otherVersion")}</Badge>}
                            </CollapsibleTrigger>
                            {change.can_remove && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => (removalNeedsConfirm(change) ? ask(change) : takeOut(change))}
                                disabled={busy !== null}
                                aria-label={t("remove")}
                                title={t("remove")}
                              >
                                {busy === change.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                              </Button>
                            )}
                          </div>
                          <CollapsibleContent className="mt-3">
                            {change.operations === null ? (
                              <p className="text-sm text-destructive">{t("unreadable")}</p>
                            ) : (
                              <OperationList operations={change.operations} />
                            )}
                          </CollapsibleContent>
                        </li>
                      </Collapsible>
                    );
                  })}
                </ul>
              )}
            </TabsContent>
          </Tabs>

          {waits && <p className="shrink-0 text-sm text-muted-foreground">{t("waitsForConfirm")}</p>}
          {armsTimer && <p className="shrink-0 text-sm text-muted-foreground">{t("armsTimer")}</p>}

          <DialogFooter className="shrink-0 gap-2 sm:justify-between">
            <div>
              {counts.mine > 0 && (
                <Button variant="outline" size="sm" onClick={() => ask("discard")} disabled={busy !== null}>
                  {busy === "discard" ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Trash2 className="h-4 w-4 mr-2" />}
                  {t("discardMine", { count: counts.mine })}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={closeReview} disabled={busy !== null}>
                {tc("close")}
              </Button>
              {choices.map((scope) => commitButton(scope, false))}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={asking !== null}
        onOpenChange={(open) => { if (!open && !busy) { answered(); setAsking(null); } }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {asked.what === "discard" ? t("discardMineTitle") : t("removeOthersTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {asked.what === "discard"
                ? t("discardMineDescription", { count: askedCount })
                : t("removeOthersDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy !== null}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async (e) => { e.preventDefault(); if (asking) await takeOut(asking); }}
              disabled={busy !== null || (asking === "discard" && counts.mine === 0)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busy !== null ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{t("removing")}</>
              ) : asked.what === "discard" ? t("discardMine", { count: askedCount }) : t("remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
