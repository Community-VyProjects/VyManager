"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2, Minus, X, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Label } from "@/components/ui/label";
import { sessionService, type RouterAccessPlan, type RouterAccessResult } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import {
  ALL_ACCEPTED,
  MANAGED_SSH_USER,
  failureText,
  nextAction,
  planView,
  resultView,
  routerAccessRequest,
  setupFinished,
  sshStatus,
  sshUserKind,
  type NextAction,
  type RouterAccessReasonKey,
  type SshRow,
  type StepView,
} from "./router-access";

interface RouterAccessPanelProps {
  instanceId: string;
  /**
   * The saved row of an instance being edited: the panel starts with its SSH state and a button
   * that reads the plan. Without it the instance was just added, and its plan is read at once.
   */
  saved?: SshRow;
  /** Why the setup cannot run now (a translated line), or null. */
  blocked?: string | null;
  /** Told after the setup ran: the instance's SSH fields may have changed. */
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

const STEP_ICON: Record<StepView["status"], LucideIcon> = { ok: Check, failed: X, skipped: Minus };
const STEP_TONE: Record<StepView["status"], string> = {
  ok: "text-green-600 dark:text-green-400",
  failed: "text-destructive",
  skipped: "text-muted-foreground",
};

/**
 * What VyManager sets up on an instance's router: the plan read from the router, the changes with
 * their opt-outs, and each step's result after they are applied. Nothing is sent before the apply
 * button is pressed.
 */
export function RouterAccessPanel({
  instanceId,
  saved,
  blocked = null,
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
  const [choices, setChoices] = useState(ALL_ACCEPTED);
  const [result, setResult] = useState<RouterAccessResult | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  useEffect(() => {
    if (request === 0) return;
    let stale = false;
    sessionService
      .getRouterAccess(instanceId)
      .then((plan) => {
        if (!stale) setAnswer({ request, plan, error: null });
      })
      .catch((err: unknown) => {
        if (!stale) setAnswer({ request, plan: null, error: answeredMessage(err, t("routerAccess.loadFailed")) });
      });
    return () => {
      stale = true;
    };
  }, [instanceId, request, t]);

  const loading = request > 0 && answer?.request !== request;
  const plan = loading ? null : (answer?.plan ?? null);
  const loadError = loading ? null : (answer?.error ?? null);
  const shown = plan && planView(plan, choices);
  const outcome = result && resultView(result);
  const user = plan?.managed_user ?? MANAGED_SSH_USER;
  const reasonText = (key: RouterAccessReasonKey) => t(`routerAccess.reasons.${key}`);

  const readPlan = () => setRequest((count) => count + 1);

  // Also the retry after a failed step: the same call with the same choices.
  const apply = async () => {
    if (!plan || applying) return;
    onBusyChange?.(true);
    try {
      setApplying(true);
      setApplyError(null);
      setResult(await sessionService.applyRouterAccess(instanceId, routerAccessRequest(plan, choices)));
      onChanged?.();
    } catch (err: unknown) {
      setApplyError(answeredMessage(err, t("routerAccess.applyFailed")));
    } finally {
      setApplying(false);
      onBusyChange?.(false);
    }
  };

  const status = saved
    ? sshStatus(sshUserKind(saved), result?.key_configured ?? plan?.key_configured ?? saved.ssh_key_configured)
    : null;
  const next = nextAction({ saved, asked: request > 0, loadFailed: loadError !== null, plan: shown, result: outcome });
  const nextLabel = (label: NextAction["label"]) =>
    label === "retry" ? tc("retry") : label === "apply" ? tc("apply") : t(`routerAccess.${label}`);

  return (
    <div className="space-y-3">
      {status && (
        <div className="flex items-center gap-2 text-sm font-medium">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${status === "sshWorks" ? "bg-green-500" : "bg-yellow-500"}`}
          />
          {t(`routerAccess.${status}`)}
        </div>
      )}

      {loading && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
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
                    <span className="text-sm font-medium">{t(`routerAccess.changes.${change.id}`, { user })}</span>
                    <Badge variant="outline">{t("routerAccess.alreadyInPlace")}</Badge>
                  </div>
                )}
                <pre className="rounded bg-muted p-2 text-xs font-mono whitespace-pre-wrap break-all">
                  {change.commands.join("\n")}
                </pre>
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
                {step.failure && <FormErrorLine message={failureText(step.failure, reasonText)} />}
              </li>
            );
          })}
        </ul>
      )}
      {outcome?.sshFailed && <p className="text-sm">{t("routerAccess.sshRetry")}</p>}

      <FormErrorLine message={applyError} />
      {blocked && next && <p className="text-sm text-muted-foreground">{blocked}</p>}

      {(next || onClose) && (
        <div className="flex justify-end gap-2">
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
          {next && (
            <Button
              type="button"
              onClick={next.does === "read" ? readPlan : apply}
              disabled={next.disabled || applying || loading || blocked !== null}
            >
              {applying && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {nextLabel(next.label)}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
