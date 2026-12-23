/**
 * The decisions of the router's setup (`/session/instances/{id}/router-access`): which SSH user an
 * instance has, what its list entry and its delete question offer, which changes of a plan are
 * offered and sent, and what a plan and a result show. The panel and the pages only render them.
 */

import {
  sessionService,
  type Instance,
  type RouterAccessChange,
  type RouterAccessChangeId,
  type RouterAccessFailure,
  type RouterAccessPlan,
  type RouterAccessReason,
  type RouterAccessRequest,
  type RouterAccessResult,
  type RouterAccessStepId,
  type SessionService,
} from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";

/**
 * The login user the setup creates on the router (`MANAGED_USER` in the backend's
 * `router_access`). A plan names it itself; this is for where none is loaded.
 */
export const MANAGED_SSH_USER = "vymanager";

/** The two SSH fields of a stored instance the decisions read. */
export type SshRow = Pick<Instance, "ssh_username" | "ssh_key_configured">;

/**
 * Whose SSH user an instance has: `managed` is the one the setup creates (no username stored yet,
 * or the managed user), `custom` a user of the administrator's own, and `legacy` a row with no
 * username whose key is marked configured: a key installed by hand before the setup existed.
 */
export type SshUserKind = "managed" | "legacy" | "custom";

export function sshUserKind(row: SshRow): SshUserKind {
  const username = row.ssh_username ?? "";
  if (username !== "" && username !== MANAGED_SSH_USER) return "custom";
  return username === "" && row.ssh_key_configured ? "legacy" : "managed";
}

/** Whether the list marks the instance "SSH unavailable": no SSH login with its key has worked. */
export function sshUnavailable(row: SshRow): boolean {
  return !row.ssh_key_configured;
}

/** Whether deleting the instance offers to take its key off the router: only the setup's own user has one. */
export function keyRemovalOffered(row: SshRow): boolean {
  return row.ssh_username === MANAGED_SSH_USER;
}

/** The SSH line the panel shows for a saved instance; none for a user of the administrator's own. */
export function sshStatus(kind: SshUserKind, keyConfigured: boolean): "sshWorks" | "sshUnavailable" | null {
  if (kind === "custom") return null;
  return keyConfigured ? "sshWorks" : "sshUnavailable";
}

/**
 * What the panel's button of a saved instance offers: `retry` once the setup has stored its user
 * and the login has not worked yet, `setUp` before that, and `check` where SSH is not in question.
 */
export function setupAction(row: SshRow): "setUp" | "retry" | "check" {
  if (sshStatus(sshUserKind(row), row.ssh_key_configured) !== "sshUnavailable") return "check";
  return row.ssh_username === MANAGED_SSH_USER ? "retry" : "setUp";
}

// ============================================================================
// Reasons
// ============================================================================

/** The message key (`routerAccess.reasons.*`) of each reason code. */
const REASON_KEYS = {
  unreachable: "unreachable",
  refused: "refused",
  certificate: "certificate",
  rejected: "rejected",
  conflict: "conflict",
  commit_confirm_pending: "commitConfirmPending",
  not_staged: "notStaged",
  confirm_failed: "confirmFailed",
  ssh_unreachable: "sshUnreachable",
  ssh_login: "sshLogin",
  ssh_host_key: "sshHostKey",
  busy: "busy",
} as const satisfies Record<RouterAccessReason, string>;

export type RouterAccessReasonKey = (typeof REASON_KEYS)[RouterAccessReason] | "unknown";

/** The message key of a reason. A code this version does not know, or none, is the plain failure: never the raw code. */
export function reasonKey(reason: string | null | undefined): RouterAccessReasonKey {
  return reason != null && Object.hasOwn(REASON_KEYS, reason) ? REASON_KEYS[reason as RouterAccessReason] : "unknown";
}

/** A failure as text: the translated reason, and the router's own lines under it when it sent any. */
export function failureText(failure: RouterAccessFailure, reasonText: (key: RouterAccessReasonKey) => string): string {
  const reason = reasonText(reasonKey(failure.reason));
  return failure.detail ? `${reason}\n${failure.detail}` : reason;
}

// ============================================================================
// The plan
// ============================================================================

const CHANGE_IDS: readonly RouterAccessChangeId[] = ["graphql", "ssh"];

/** The changes the user ticked. One the router already holds has no tick to read. */
export type RouterAccessChoices = Record<RouterAccessChangeId, boolean>;

/** Every change is ticked until the user opts out of it. */
export const ALL_ACCEPTED: RouterAccessChoices = { graphql: true, ssh: true };

/** The changes of a plan this version can show and send; one from a newer backend is left out. */
function knownChanges(plan: RouterAccessPlan): RouterAccessChange[] {
  return plan.changes.filter((change) => CHANGE_IDS.includes(change.id));
}

/**
 * The body of the apply call. A change the plan lists is accepted unless it is needed and the user
 * opted out: one the router already holds stays accepted, so the SSH login is still tried for it.
 * A change the plan does not list is not accepted.
 */
export function routerAccessRequest(plan: RouterAccessPlan, choices: RouterAccessChoices): RouterAccessRequest {
  const accepted = (id: RouterAccessChangeId) =>
    knownChanges(plan).some((change) => change.id === id && (!change.needed || choices[id]));
  return { graphql: accepted("graphql"), ssh: accepted("ssh") };
}

/** A change as the list shows it; `ticked` is read only for one that is needed. */
export interface OfferedChange extends RouterAccessChange {
  ticked: boolean;
}

export type PlanView =
  | { kind: "apiFailed"; failure: RouterAccessFailure }
  /** The router holds every change and the key works. */
  | { kind: "nothingToDo" }
  | {
      kind: "changes";
      changes: OfferedChange[];
      /**
       * What the button does with the ticks as they are: commit a change, only try the SSH login
       * (the key is on the router and has not worked yet), or nothing, and then it is disabled.
       */
      action: "apply" | "testSsh" | null;
    };

export function planView(plan: RouterAccessPlan, choices: RouterAccessChoices): PlanView {
  if (!plan.api.ok) return { kind: "apiFailed", failure: { reason: plan.api.reason, detail: plan.api.detail } };
  const changes = knownChanges(plan).map((change) => ({ ...change, ticked: choices[change.id] }));
  const loginUntried = !plan.key_configured && changes.some((change) => change.id === "ssh" && !change.needed);
  if (!loginUntried && !changes.some((change) => change.needed)) return { kind: "nothingToDo" };
  const commits = changes.some((change) => change.needed && change.ticked);
  return { kind: "changes", changes, action: commits ? "apply" : loginUntried ? "testSsh" : null };
}

// ============================================================================
// The result
// ============================================================================

export const STEP_IDS: readonly RouterAccessStepId[] = ["api", "commit", "confirm", "ssh"];

export interface StepView {
  id: RouterAccessStepId;
  status: "ok" | "failed" | "skipped";
  /** Why it failed; null for a step that did not. */
  failure: RouterAccessFailure | null;
}

export interface ResultView {
  /** The steps the answer holds, in the order they run. */
  steps: StepView[];
  /** A step failed: the same call can be made again. */
  failed: boolean;
  /** The SSH login is the step that failed: what was committed stays, and only the login is left. */
  sshFailed: boolean;
}

export function resultView(result: RouterAccessResult): ResultView {
  const steps = STEP_IDS.flatMap((id) => {
    const step = result.steps.find((candidate) => candidate.id === id);
    if (!step) return [];
    const failure = step.status === "failed" ? { reason: step.reason, detail: step.detail } : null;
    return [{ id, status: step.status, failure }];
  });
  return {
    steps,
    failed: steps.some((step) => step.status === "failed"),
    sshFailed: steps.some((step) => step.id === "ssh" && step.status === "failed"),
  };
}

/** Whether nothing is left to do: the button that closes the setup then says "Done", not "Skip". */
export function setupFinished(plan: PlanView | null, result: ResultView | null): boolean {
  if (result) return !result.failed;
  return plan?.kind === "nothingToDo";
}

/** The panel's button that goes on: what it does, the key of its label, and whether it waits for a tick. */
export interface NextAction {
  does: "read" | "apply";
  label: "setUp" | "check" | "retry" | "apply" | "testSsh";
  disabled: boolean;
}

/**
 * The one way on from what the panel shows, or null when there is none. A saved instance's plan is
 * read on its button (`asked` once it was pressed); a plan that could not be read, or whose API
 * test failed, is read again; a result with a failed step repeats the apply call.
 */
export function nextAction(shown: {
  saved: SshRow | undefined;
  asked: boolean;
  loadFailed: boolean;
  plan: PlanView | null;
  result: ResultView | null;
}): NextAction | null {
  if (shown.result) return shown.result.failed ? { does: "apply", label: "retry", disabled: false } : null;
  if (shown.plan?.kind === "changes") {
    return { does: "apply", label: shown.plan.action ?? "apply", disabled: shown.plan.action === null };
  }
  if (shown.loadFailed || shown.plan?.kind === "apiFailed") return { does: "read", label: "retry", disabled: false };
  if (shown.saved && !shown.asked) return { does: "read", label: setupAction(shown.saved), disabled: false };
  return null;
}

// ============================================================================
// Deleting an instance
// ============================================================================

/** Where deleting an instance stopped: a request that failed (`error`), or the router's refusal to give up the key. */
export type InstanceDeleteStop =
  | { at: "removal"; refusal: RouterAccessFailure }
  | { at: "removal" | "delete"; error: unknown };

/**
 * Delete an instance. With `removeKey` its key is taken off the router first, and a removal that
 * fails or is refused deletes nothing. Null when the instance is gone.
 */
export async function deleteInstance(
  instanceId: string,
  removeKey: boolean,
  service: Pick<SessionService, "removeRouterAccess" | "deleteInstance"> = sessionService,
): Promise<InstanceDeleteStop | null> {
  if (removeKey) {
    let removal;
    try {
      removal = await service.removeRouterAccess(instanceId);
    } catch (error) {
      return { at: "removal", error };
    }
    if (!removal.success) return { at: "removal", refusal: { reason: removal.reason, detail: removal.detail } };
  }
  try {
    await service.deleteInstance(instanceId);
  } catch (error) {
    return { at: "delete", error };
  }
  return null;
}

/** What the delete question shows for a stop: the router's refusal, else the backend's own text or the step's fallback. */
export function deleteStopText(
  stop: InstanceDeleteStop,
  text: { reason: (key: RouterAccessReasonKey) => string; removeFailed: string; deleteFailed: string },
): string {
  if ("refusal" in stop) return failureText(stop.refusal, text.reason);
  return answeredMessage(stop.error, stop.at === "removal" ? text.removeFailed : text.deleteFailed);
}
