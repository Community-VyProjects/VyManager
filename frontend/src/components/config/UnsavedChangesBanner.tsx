"use client";

import { useState, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Save, FileText, CheckCircle, Clock, RotateCcw, Loader2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api/client";
import { configService, type ConfigDiff, type CommitConfirmStatus } from "@/lib/api/config";
import { ConfigDiffModal } from "./ConfigDiffModal";
import {
  commitConfirmActionKey,
  commitConfirmAsks,
  commitConfirmIdentity,
  commitConfirmMay,
  commitConfirmOffer,
  confirmRefused,
  refusedAsNotYours,
  commitConfirmRebootWarns,
  commitConfirmStarter,
  commitConfirmWarnsBeforeArming,
} from "./commit-confirm-banner";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/useToast";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { thrownMessage } from "@/lib/api-error";

interface UnsavedChangesBannerProps {
  configDiff: ConfigDiff | null;
  commitConfirm: CommitConfirmStatus | null;
}

export function UnsavedChangesBanner({ configDiff, commitConfirm }: UnsavedChangesBannerProps) {
  const t = useTranslations("configChanges");
  const tc = useTranslations("common");
  const [diff, setDiff] = useState<ConfigDiff | null>(null);
  const [cc, setCc] = useState<CommitConfirmStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [showDiffModal, setShowDiffModal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Tick every second to update countdown display when commit-confirm is active
  const [, setTick] = useState(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { toast } = useToast();
  // Confirm, save and discard need CONFIGURATION write (the routes check it);
  // the countdown and the diff still show for every row on the router.
  const { canWrite } = usePermissions();
  const canChange = canWrite(FeatureGroup.CONFIGURATION);

  // Sync SSE-driven props into local state
  useEffect(() => {
    if (configDiff !== null) setDiff(configDiff);
  }, [configDiff]);

  useEffect(() => {
    if (commitConfirm !== null) setCc(commitConfirm);
  }, [commitConfirm]);

  // Whether this user may confirm the pending one. A reply of the status route says; the stream's
  // pushes do not, so what was learned about a timer is kept for it, and asked once when nothing says.
  const pendingConfirm = commitConfirmIdentity(cc);
  const [knownConfirm, setKnownConfirm] = useState<{ of: string; may: boolean | null } | null>(null);
  if (pendingConfirm !== null && typeof cc?.can_confirm === "boolean"
      && (knownConfirm?.of !== pendingConfirm || knownConfirm.may !== cc.can_confirm)) {
    setKnownConfirm({ of: pendingConfirm, may: cc.can_confirm });
  }
  const [refusedConfirm, setRefusedConfirm] = useState<string | null>(null);
  const asksConfirm = commitConfirmAsks(cc, knownConfirm);
  useEffect(() => {
    if (!asksConfirm) {
      return;
    }
    let current = true;
    apiClient
      .background(() => configService.getCommitConfirmStatus())
      .then((status) => {
        // Kept under the timer the reply itself is about, which may not be the one that asked.
        const about = commitConfirmIdentity(status);
        if (current && about !== null) {
          setKnownConfirm({ of: about, may: status.can_confirm ?? null });
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [asksConfirm, pendingConfirm]);
  const offer = commitConfirmOffer(canChange, commitConfirmMay(cc, knownConfirm, refusedConfirm));

  // Manage the per-second tick for the countdown
  useEffect(() => {
    if (cc?.active) {
      tickRef.current = setInterval(() => setTick((t) => t + 1), 1000);
    } else {
      if (tickRef.current) {
        clearInterval(tickRef.current);
        tickRef.current = null;
      }
    }
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, [cc?.active]);

  const handleConfirm = async () => {
    setConfirming(true);
    setError(null);
    try {
      const result = await configService.confirmCommit();
      if (!result.success) {
        const msg = result.error || t("banner.confirmFailed");
        setError(msg);
        toast.error(t("banner.confirmFailedTitle"), msg);
        return;
      }
      toast.success(t("banner.confirmedTitle"), t("banner.confirmedMessage"));
      // Keep this row's settings: the unsaved-changes banner warns before the next arm.
      setCc((prev) => ({ active: false, enabled: prev?.enabled, action: prev?.action }));
      // SSE will push the updated diff shortly; the eager fetch is best
      // effort, so its failure never reads as a failed confirm or save.
      apiClient.background(() => configService.getDiff()).then(setDiff).catch(() => undefined);
    } catch (err) {
      if (confirmRefused(err)) {
        // Refused: the status says whether that was for not being theirs to confirm. Then say so in
        // their language and stop offering it for that timer; any other refusal keeps the backend's words.
        const notYours = refusedAsNotYours(
          await apiClient.background(() => configService.getCommitConfirmStatus()).catch(() => null));
        if (notYours !== null) {
          setRefusedConfirm(notYours);
          toast.error(t("banner.confirmFailedTitle"), t("banner.confirmNotYours"));
          return;
        }
      }
      const msg = thrownMessage(err, t("banner.confirmFailed"));
      setError(msg);
      toast.error(t("banner.confirmFailedTitle"), msg);
    } finally {
      setConfirming(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await configService.saveConfig();
      if (!result.success) {
        const msg = result.error || t("banner.saveFailed");
        setError(msg);
        toast.error(t("banner.saveFailedTitle"), msg);
        return;
      }
      toast.success(t("banner.savedTitle"), t("banner.savedMessage"));
      // SSE will push the updated diff shortly; the eager fetch is best
      // effort, so its failure never reads as a failed confirm or save.
      apiClient.background(() => configService.getDiff()).then(setDiff).catch(() => undefined);
    } catch (err) {
      const msg = thrownMessage(err, t("banner.saveFailed"));
      setError(msg);
      toast.error(t("banner.saveFailedTitle"), msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = async () => {
    setDiscarding(true);
    setError(null);
    try {
      const result = await configService.discardConfig();
      if (!result.success) {
        const msg = result.error || t("banner.discardFailed");
        setError(msg);
        toast.error(t("banner.discardFailedTitle"), msg);
        return;
      }
      toast.success(t("banner.discardedTitle"), t("banner.discardedMessage"));
      window.location.reload();
    } catch (err) {
      const msg = thrownMessage(err, t("banner.discardFailed"));
      setError(msg);
      toast.error(t("banner.discardFailedTitle"), msg);
    } finally {
      setDiscarding(false);
      setShowDiscardDialog(false);
    }
  };

  // Calculate live seconds remaining from expires_at (more accurate than polled value)
  const secondsRemaining = (() => {
    if (!cc?.active || !cc.expires_at) return 0;
    const diff = new Date(cc.expires_at).getTime() - Date.now();
    return Math.max(0, Math.floor(diff / 1000));
  })();

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  // ── Commit-confirm active: show countdown banner (highest priority) ──
  if (cc?.active) {
    const isUrgent = secondsRemaining <= 60;
    const actionKey = commitConfirmActionKey(cc.action);
    // An unknown action is a non-null string the router sent; show it as is.
    const actionLabel = actionKey ? t(`banner.${actionKey}`) : String(cc.action);
    const starter = commitConfirmStarter(cc);
    return (
      <>
      <div
        className={cn(
          "shrink-0 z-10",
          "shadow-lg border-b",
          isUrgent
            ? "bg-gradient-to-r from-red-600 to-orange-500 border-red-700/20"
            : "bg-gradient-to-r from-amber-500 to-yellow-400 border-amber-600/20"
        )}
      >
        <div className="container mx-auto px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-1 basis-48 wrap-anywhere items-center gap-3">
              <Clock className="h-5 w-5 text-white flex-shrink-0" />
              <div className="flex min-w-0 flex-col">
                <p className="text-sm font-semibold text-white">
                  {t("banner.commitConfirmTitle")}
                </p>
                <p className="text-xs text-white/80">
                  {t.rich("banner.countdown", {
                    action: actionLabel,
                    time: formatCountdown(secondsRemaining),
                    minutes: String(cc.confirm_time_minutes ?? ""),
                    countdown: (chunks) => (
                      <span className={cn("font-mono font-bold", isUrgent && "text-white")}>
                        {chunks}
                      </span>
                    ),
                  })}
                  {starter?.key === "startedBy" && (
                    <> · {t("banner.startedBy", { name: starter.name })}</>
                  )}
                  {starter?.key === "startedByOther" && <> · {t("banner.startedByOther")}</>}
                </p>
                {commitConfirmRebootWarns(cc.action) && cc.unsaved_before && (
                  <p className="text-xs font-medium text-white">{t("banner.rebootWarning")}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {error && (
                <span className="text-xs text-white bg-red-600/30 px-3 py-1 rounded">
                  {error}
                </span>
              )}
              {offer === "notYours" && (
                <span className="text-xs text-white/90">{t("banner.confirmNotYours")}</span>
              )}
              {offer === "confirm" && (
                <Button
                  size="sm"
                  onClick={handleConfirm}
                  disabled={confirming}
                  className="bg-white text-amber-600 hover:bg-amber-50 font-semibold"
                >
                  <CheckCircle className="h-4 w-4 mr-2" />
                  {confirming ? t("banner.confirming") : t("banner.confirm")}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
  }


  // ── No commit-confirm: show unsaved-changes banner if there are diffs ──
  if (!diff?.has_changes) {
    return null;
  }

  const { added, removed, modified } = diff.summary;
  const totalChanges = added + removed + modified;
  const changeDetails = [
    added > 0 ? t("banner.addedPart", { count: added }) : null,
    removed > 0 ? t("banner.removedPart", { count: removed }) : null,
    modified > 0 ? t("banner.modifiedPart", { count: modified }) : null,
  ]
    .filter(Boolean)
    .join(t("banner.separator"));
  const changeSummary = t("banner.detected", { count: totalChanges });

  return (
    <>
      <div
        className={cn(
          "shrink-0 z-10 bg-gradient-to-r from-blue-600 to-cyan-500",
          "shadow-lg border-b border-blue-700/20"
        )}
      >
        <div className="container mx-auto px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-1 basis-48 wrap-anywhere items-center gap-3">
              <div className="flex-shrink-0">
                <AlertTriangle className="h-5 w-5 text-white" />
              </div>
              <div className="flex min-w-0 flex-col">
                <p className="text-sm font-semibold text-white">
                  {t("banner.unsavedTitle")}
                </p>
                <p className="text-xs text-blue-100">
                  {changeDetails
                    ? t("banner.withDetails", { summary: changeSummary, details: changeDetails })
                    : changeSummary}
                </p>
                {commitConfirmWarnsBeforeArming(cc) && (
                  <p className="text-xs font-medium text-white">{t("banner.rebootRiskBeforeArming")}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {error && (
                <span className="text-xs text-white bg-red-600/30 px-3 py-1 rounded">
                  {error}
                </span>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowDiffModal(true)}
                className="bg-white/20 text-white border-white/40 hover:bg-white/30 hover:text-white font-medium shadow-sm"
              >
                <FileText className="h-4 w-4 mr-2" />
                {t("banner.showDiffs")}
              </Button>

              {canChange && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowDiscardDialog(true)}
                    disabled={discarding}
                    className="bg-red-500/20 text-white border-red-400/40 hover:bg-red-500/30 hover:text-white font-medium shadow-sm"
                  >
                    <RotateCcw className="h-4 w-4 mr-2" />
                    {t("banner.discard")}
                  </Button>

                  <Button
                    size="sm"
                    onClick={handleSave}
                    disabled={saving}
                    className="bg-white text-blue-600 hover:bg-blue-50 font-semibold"
                  >
                    <Save className="h-4 w-4 mr-2" />
                    {saving ? tc("saving") : t("banner.save")}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfigDiffModal
        open={showDiffModal}
        onOpenChange={setShowDiffModal}
        diff={diff}
      />

      <AlertDialog
        open={showDiscardDialog}
        onOpenChange={(open) => { if (!open && !discarding) setShowDiscardDialog(false); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("banner.discardTitle")}</AlertDialogTitle>
            {/* One description: a second one would share its id and not be read out. */}
            <AlertDialogDescription className="space-y-2">
              <span className="block">{t("banner.discardDescription")}</span>
              {diff.discard_keeps && <span className="block">{t("banner.discardKeepsHttps")}</span>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={discarding}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async (e) => { e.preventDefault(); await handleDiscard(); }}
              disabled={discarding}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {discarding ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{t("banner.discarding")}</>
              ) : t("banner.discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
