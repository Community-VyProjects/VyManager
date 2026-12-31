"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2, Minus, X, type LucideIcon } from "lucide-react";
import { SshHostKeyReset } from "@/components/monitoring/SshHostKeyReset";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Label } from "@/components/ui/label";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { LineLoading, PartLoading } from "@/components/ui/part-loading";
import { sessionService, type RouterAccessPlan, type RouterAccessResult } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import {
  INITIAL_CHOICES,
  MANAGED_SSH_USER,
  ROW_AFTER_REMOVAL,
  ROW_REMOVAL_UNSAVED,
  SAVED_CHOICES,
  failureText,
  nextAction,
  planView,
  removalStopText,
  removeRouterKey,
  resultAfterSave,
  resultView,
  routerAccessRequest,
  rowAfterRun,
  rowOfPlan,
  saveOffered,
  saveRouter,
  setupFinished,
  setupNote,
  sshChangeNeeded,
  sshStatus,
  sshUserKind,
  unsavedText,
  type NextAction,
  type RouterAccessReasonKey,
  type SshRow,
  type StepView,
  type WanDraft,
} from "./router-access";
import { WanLimitFields, useWanPreview } from "./WanLimitFields";

interface RouterAccessPanelProps {
  instanceId: string;
  /** Named in the questions the panel asks. */
  instanceName: string;
  /**
   * The row of an instance being edited, as it is now: the panel starts with its SSH state and a
   * button that reads the plan. Without it the instance was just added, and its plan is read at once.
   */
  saved?: SshRow;
  /**
   * Told the row's SSH fields each time the router's setup read or changed them. A function that
   * stays the same between renders (a state setter): each new one reads the plan again.
   */
  onRowChange?: (row: SshRow) => void;
  /** Why the setup cannot run now (a translated line), or null. */
  blocked?: string | null;
  /** The saved instance is inactive: the setup's routes refuse it, so only the removal is offered. */
  inactive?: boolean;
  /** The manual key setup is on screen beside the panel, with the host key reset in it. */
  keySetupShown?: boolean;
  /**
   * Told while a plan read started on one of the panel's buttons is running: its answer replaces
   * the row's SSH fields. A function that stays the same.
   */
  onReadingChange?: (reading: boolean) => void;
  /** Told after a run or a removal: the instance's row may have changed. */
  onChanged?: () => void;
  /** Told while the setup runs, so the dialog around the panel stays open. */
  onBusyChange?: (busy: boolean) => void;
  /** Leaves the setup: the panel then shows the button for it, "Skip" until nothing is left to do. */
  onClose?: () => void;
}

/** The answer of one plan read, with the request it answers. */
interface PlanAnswer {
  request: number;
  plan: RouterAccessPlan | null;
  error: string | null;
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

const STEP_ICON: Record<StepView["status"], LucideIcon> = { ok: Check, failed: X, skipped: Minus };
const STEP_TONE: Record<StepView["status"], string> = {
  ok: "text-green-600 dark:text-green-400",
  failed: "text-destructive",
  skipped: "text-muted-foreground",
};

/**
 * What VyManager sets up on an instance's router: the plan read from the router, the changes with
 * their opt-outs, and each step's result after they are applied. Nothing is sent before the apply
 * button is pressed. For an instance on the managed user it also takes the setup off again.
 */
export function RouterAccessPanel({
  instanceId,
  instanceName,
  saved,
  onRowChange,
  blocked = null,
  inactive = false,
  keySetupShown = false,
  onReadingChange,
  onChanged,
  onBusyChange,
  onClose,
}: RouterAccessPanelProps) {
  const t = useTranslations("sites");
  const tc = useTranslations("common");
  const id = useId();
  // The plan is read again whenever `request` is bumped; 0 is a saved instance whose button was not pressed yet.
  const [request, setRequest] = useState(saved ? 0 : 1);
  const [answer, setAnswer] = useState<PlanAnswer | null>(null);
  const startChoices = saved ? SAVED_CHOICES : INITIAL_CHOICES;
  const [choices, setChoices] = useState(startChoices);
  // The WAN limit as the user filled it in; null until then, and it starts from the plan's addresses.
  const [wanEdited, setWanEdited] = useState<WanDraft | null>(null);
  const [result, setResult] = useState<RouterAccessResult | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  // The apply call that runs is the save of the router's whole configuration.
  const [saving, setSaving] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  // The removal is not saved: its question then offers to save the router's whole configuration.
  const [removalUnsaved, setRemovalUnsaved] = useState(false);

  useEffect(() => {
    if (request === 0) return;
    let stale = false;
    sessionService
      .getRouterAccess(instanceId)
      .then((plan) => {
        if (stale) return;
        setAnswer({ request, plan, error: null });
        onRowChange?.(rowOfPlan(plan));
        onReadingChange?.(false);
      })
      .catch((err: unknown) => {
        if (stale) return;
        setAnswer({ request, plan: null, error: answeredMessage(err, t("routerAccess.loadFailed")) });
        onReadingChange?.(false);
      });
    return () => {
      stale = true;
    };
  }, [instanceId, request, t, onRowChange, onReadingChange]);

  // A panel that goes away during a read no longer answers it.
  useEffect(() => () => onReadingChange?.(false), [onReadingChange]);

  const loading = request > 0 && answer?.request !== request;
  const plan = loading ? null : (answer?.plan ?? null);
  const loadError = loading ? null : (answer?.error ?? null);
  const wanOffer = plan?.wan ?? null;
  const wanDraft = wanOffer && (wanEdited ?? { interface: "", addresses: wanOffer.addresses, addressDraft: "" });
  const wanPreview = useWanPreview(instanceId, plan, choices.wan ? wanDraft : null);
  const shown = plan && planView(plan, choices, wanPreview.limit);
  const outcome = result && resultView(result);
  const user = plan?.managed_user ?? MANAGED_SSH_USER;
  const reasonText = (key: RouterAccessReasonKey) => t(`routerAccess.reasons.${key}`);
  const unsavedTexts = { reason: reasonText, unsaved: t("routerAccess.unsaved") };

  const readPlan = () => {
    onReadingChange?.(true);
    setRequest((count) => count + 1);
  };

  // Sends the plan on screen. A run's results replace the list, so nothing is sent from under them.
  const apply = async () => {
    if (!plan || result || applying) return;
    onBusyChange?.(true);
    try {
      setApplying(true);
      setApplyError(null);
      const ran = await sessionService.applyRouterAccess(instanceId, routerAccessRequest(plan, choices, wanPreview.limit));
      setResult(ran);
      // Not left to the plan read below, which can fail.
      onRowChange?.(rowAfterRun(ran));
    } catch (err: unknown) {
      setApplyError(answeredMessage(err, t("routerAccess.applyFailed")));
    } finally {
      setApplying(false);
      onBusyChange?.(false);
      // Also after a call that failed: the backend may have stored a key before it did. The plan read
      // again says what the router and the row hold now, and is what a retry lists.
      readPlan();
      onChanged?.();
    }
  };

  // Saves the router's whole configuration, for a run that did not because it would save other changes too.
  const saveNow = async () => {
    if (!result || applying) return;
    onBusyChange?.(true);
    setApplying(true);
    setSaving(true);
    const failure = await saveRouter(instanceId);
    setResult(resultAfterSave(result, failure));
    setSaving(false);
    setApplying(false);
    onBusyChange?.(false);
  };

  const openRemoval = () => {
    setRemovalUnsaved(false);
    setRemoveOpen(true);
  };

  // After a removal the row's SSH fields are others: the panel starts over from them.
  const startOver = (row: SshRow) => {
    setResult(null);
    setAnswer(null);
    setChoices(startChoices);
    setWanEdited(null);
    setRequest(0);
    onRowChange?.(row);
    onChanged?.();
  };

  const remove = async () => {
    const { stop } = await removeRouterKey(instanceId, removalUnsaved);
    if (!stop) return;
    setRemovalUnsaved("unsaved" in stop && saveOffered(stop.unsaved));
    if ("unsaved" in stop) startOver(ROW_REMOVAL_UNSAVED);
    throw new Error(removalStopText(stop, { ...unsavedTexts, removeFailed: t("routerAccess.removeFailed") }));
  };

  // The button that goes on. Leaving a run's results shows the plan read after it, or reads it again.
  const goOn = (does: NextAction["does"]) => {
    if (does === "apply") return apply();
    setResult(null);
    if (does === "read") readPlan();
  };

  const managed = saved !== undefined && sshUserKind(saved) === "managed";
  const status = saved ? sshStatus(saved, outcome, sshChangeNeeded(shown)) : null;
  const next = nextAction({
    saved,
    inactive,
    asked: request > 0,
    loadFailed: loadError !== null,
    plan: shown,
    result: outcome,
  });
  const note = setupNote({ inactive, blocked: blocked !== null, managed, hasNext: next !== null });
  const nextLabel = (label: NextAction["label"]) =>
    label === "retry" ? tc("retry") : label === "apply" ? tc("apply") : t(`routerAccess.${label}`);

  return (
    <div className="space-y-3">
      {status && (
        <div className="flex items-center gap-2 text-sm font-medium">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${status === "sshUnavailable" ? "bg-yellow-500" : "bg-green-500"}`}
          />
          {t(`routerAccess.${status}`)}
        </div>
      )}

      {loading && (outcome ? <LineLoading /> : <PartLoading />)}
      <FormErrorLine message={loadError} />

      {!outcome && shown?.kind === "apiFailed" && <FormErrorLine message={failureText(shown.failure, reasonText)} />}
      {!outcome && shown && shown.kind !== "apiFailed" && <p className="text-sm">{t("routerAccess.apiOk")}</p>}
      {!outcome && shown?.kind === "nothingToDo" && <p className="text-sm">{t("routerAccess.nothingToDo")}</p>}

      {!outcome && shown?.kind === "changes" && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("routerAccess.changesTitle")}</p>
          <ul className="space-y-2">
            {shown.changes.map((change) => (
              <li key={change.id} className="space-y-2 rounded-lg border p-3">
                {change.needed ? (
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`${id}-${change.id}`}
                      checked={change.ticked}
                      onCheckedChange={(checked) => setChoices((kept) => ({ ...kept, [change.id]: checked === true }))}
                      disabled={applying}
                    />
                    <Label htmlFor={`${id}-${change.id}`} className="cursor-pointer">
                      {t(`routerAccess.changes.${change.id}`, { user })}
                    </Label>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{t(`routerAccess.inPlace.${change.id}`, { user, interfaces: plan?.wan_limited_on.join(", ") ?? "" })}</span>
                    <Badge variant="outline">{t("routerAccess.alreadyInPlace")}</Badge>
                  </div>
                )}
                {change.commands.length > 0 && (
                  <pre className="rounded bg-muted p-2 text-xs font-mono whitespace-pre-wrap break-all">
                    {change.commands.join("\n")}
                  </pre>
                )}
                {change.id === "wan" && change.needed && change.ticked && wanOffer && wanDraft && (
                  <WanLimitFields
                    offer={wanOffer}
                    draft={wanDraft}
                    onEdit={(fields) => setWanEdited((kept) => ({ ...(kept ?? wanDraft), ...fields }))}
                    shown={wanPreview}
                    onRetry={wanPreview.retry}
                    reasonText={reasonText}
                    disabled={applying}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {outcome && (
        <ul className="space-y-2">
          {outcome.steps.map((step) => {
            const Icon = STEP_ICON[step.status];
            return (
              <li key={step.id} className="space-y-2">
                <div className="flex items-center gap-2 text-sm">
                  <Icon className={`h-4 w-4 shrink-0 ${STEP_TONE[step.status]}`} />
                  <span className="font-medium">{t(`routerAccess.steps.${step.id}`)}</span>
                  <span className="text-xs text-muted-foreground">{t(`routerAccess.stepStatus.${step.status}`)}</span>
                </div>
                {step.failure && (
                  <FormErrorLine
                    message={step.id === "save" ? unsavedText(step.failure, unsavedTexts) : failureText(step.failure, reasonText)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      <FormErrorLine message={applyError} />
      {note && (
        <p className="text-sm text-muted-foreground">{note === "blocked" ? blocked : t("routerAccess.activateFirst")}</p>
      )}

      {/* One reset per dialog: the manual key setup has its own, and is never shown for the managed user. */}
      {!keySetupShown && (managed || outcome?.hostKeyRefused) && (
        <SshHostKeyReset instanceId={instanceId} instanceName={instanceName} disabled={applying} />
      )}

      {(next || managed || onClose) && (
        <div className="flex flex-wrap justify-end gap-2">
          {managed && (
            <Button
              type="button"
              variant="outline"
              onClick={openRemoval}
              disabled={applying || loading || blocked !== null}
            >
              {t("routerAccess.remove")}
            </Button>
          )}
          {onClose && (
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={applying}
            >
              {setupFinished(shown, outcome) ? t("routerAccess.done") : t("routerAccess.skip")}
            </Button>
          )}
          {outcome?.saveFailed && (
            <Button type="button" onClick={saveNow} disabled={applying || blocked !== null}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("routerAccess.saveNow")}
            </Button>
          )}
          {next && (
            <Button
              type="button"
              onClick={() => goOn(next.does)}
              disabled={next.disabled || applying || loading || blocked !== null}
            >
              {applying && !saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {nextLabel(next.label)}
            </Button>
          )}
        </div>
      )}

      <PageConfirmDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        action={{
          title: t("routerAccess.remove"),
          description: t.rich(removalUnsaved ? "routerAccess.removalUnsaved" : "routerAccess.removeConfirm", {
            name: instanceName,
            user,
            strong,
          }),
          confirmLabel: removalUnsaved ? t("routerAccess.saveNow") : t("routerAccess.remove"),
          failedMessage: t("routerAccess.removeFailed"),
          destructive: !removalUnsaved,
          run: remove,
          onSuccess: () => startOver(ROW_AFTER_REMOVAL),
        }}
      />
    </div>
  );
}
