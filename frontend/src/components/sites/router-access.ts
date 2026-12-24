/**
 * The decisions of the router's setup (`/session/instances/{id}/router-access`): which SSH user an
 * instance has, what its list entry and the delete questions offer, which changes of a plan are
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
  type RouterAccessWanLimit,
  type RouterAccessWanPreview,
  type SessionService,
} from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import { withPendingValue } from "@/lib/multi-value-pending";
import { canonicalAddress, isIPAddress } from "@/lib/validators/ip-address";
import { isIPv4Multicast, isIPv6Multicast } from "@/lib/validators/multicast-address";

/**
 * The login user the setup creates on the router (`MANAGED_USER` in the backend's
 * `router_access`). A plan names it itself; this is for where none is loaded.
 */
export const MANAGED_SSH_USER = "vymanager";

/** The two SSH fields of a stored instance the decisions read. */
export type SshRow = Pick<Instance, "ssh_username" | "ssh_key_configured">;

/**
 * Whose SSH user an instance has: `managed` is the one the setup created, `custom` a user of the
 * administrator's own, and `unset` no username yet. An `unset` row logs in as the router's default
 * user until the setup has run; its key, if it has one, was installed by hand.
 */
export type SshUserKind = "managed" | "unset" | "custom";

export function sshUserKind(row: SshRow): SshUserKind {
  const username = row.ssh_username ?? "";
  if (username === "") return "unset";
  return username === MANAGED_SSH_USER ? "managed" : "custom";
}

/** Whether the list marks the instance "SSH unavailable": no SSH login with its key has worked. */
export function sshUnavailable(row: SshRow): boolean {
  return !row.ssh_key_configured;
}

/**
 * Whether deleting the instance offers to take its key off the router: not for a user of the
 * administrator's own, which the setup did not create. An inactive instance is offered it as well:
 * its key would otherwise stay on the router with no instance holding it.
 */
export function keyRemovalOffered(row: SshRow): boolean {
  return sshUserKind(row) !== "custom";
}

/**
 * Whether the removal option of a delete starts ticked: only when one of the rows it deletes is on
 * the managed user, which the setup writes as soon as it stores a keypair. A row that never ran the
 * setup has nothing on its router, and its delete should not wait for a router that may be gone.
 */
export function keyRemovalTicked(rows: SshRow[]): boolean {
  return rows.some((row) => sshUserKind(row) === "managed");
}

/** An instance whose key a site delete takes off its router first. */
export interface KeyRemoval {
  id: string;
  name: string;
}

/** The instances of a site its delete offers the removal for. */
export function siteKeyRemovals(instances: Instance[]): KeyRemoval[] {
  return instances.filter(keyRemovalOffered).map(({ id, name }) => ({ id, name }));
}

/** The row as a plan read it. */
export function rowOfPlan(plan: RouterAccessPlan): SshRow {
  return { ssh_username: plan.ssh_username, ssh_key_configured: plan.key_configured };
}

/** The row while its key is off the router but not out of its saved configuration: kept, and not working. */
export const ROW_REMOVAL_UNSAVED: SshRow = { ssh_username: MANAGED_SSH_USER, ssh_key_configured: false };

/** The row after its key was taken off the router: the backend clears the managed user's key and name. */
export const ROW_AFTER_REMOVAL: SshRow = { ssh_username: null, ssh_key_configured: false };

/**
 * The row as a run left it, which its answer says itself: the managed user as soon as the run
 * stored a keypair, also when the SSH login then failed.
 */
export function rowAfterRun(result: RouterAccessResult): SshRow {
  return { ssh_username: result.ssh_username, ssh_key_configured: result.key_configured };
}

/**
 * The SSH line the panel shows for a saved instance; none for a user of the administrator's own.
 * A setup that just ran says more than the row: its failed login is "unavailable" whatever the row
 * holds, and its login that worked is "works". A key marked configured on a row with no username
 * was marked by hand, so no login is claimed for it. Nor for a managed row whose plan lists the SSH
 * change as needed again (`keyNeeded`): its stored key is gone from the router or does not open.
 */
export function sshStatus(
  row: SshRow,
  result: Pick<ResultView, "sshFailed" | "sshWorked"> | null,
  keyNeeded: boolean,
): "sshWorks" | "sshKeyMarked" | "sshUnavailable" | null {
  const kind = sshUserKind(row);
  if (kind === "custom") return null;
  if (result?.sshFailed) return "sshUnavailable";
  if (result?.sshWorked) return "sshWorks";
  if (!row.ssh_key_configured) return "sshUnavailable";
  if (kind === "unset") return "sshKeyMarked";
  return keyNeeded ? "sshUnavailable" : "sshWorks";
}

/** Whether a plan on screen lists the SSH change as needed. */
export function sshChangeNeeded(plan: PlanView | null): boolean {
  return plan?.kind === "changes" && plan.changes.some((change) => change.id === "ssh" && change.needed);
}

/**
 * What the panel's button of a saved instance offers: `retry` once the setup has stored its user
 * and the login has not worked yet, `setUp` before that, and `check` where SSH is not in question.
 */
export function setupAction(row: SshRow): "setUp" | "retry" | "check" {
  if (sshStatus(row, null, false) !== "sshUnavailable") return "check";
  return sshUserKind(row) === "managed" ? "retry" : "setUp";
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
  outcome_unknown: "outcomeUnknown",
  conflict: "conflict",
  commit_confirm_pending: "commitConfirmPending",
  not_staged: "notStaged",
  already_pending: "alreadyPending",
  confirm_failed: "confirmFailed",
  ssh_unreachable: "sshUnreachable",
  ssh_login: "sshLogin",
  ssh_host_key: "sshHostKey",
  key_storage: "keyStorage",
  instance_changed: "instanceChanged",
  busy: "busy",
  wan_interface: "wanInterface",
  wan_no_room: "wanNoRoom",
  wan_cut_off: "wanCutOff",
  wan_source_unknown: "wanSourceUnknown",
  certificate_not_presented: "certificateNotPresented",
  not_saved: "notSaved",
  save_failed: "saveFailed",
  unsaved_changes: "unsavedChanges",
  saved_unknown: "savedUnknown",
  certificate_unfinished: "certificateUnfinished",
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

/** Whether saving the router's whole configuration is offered: not while a new certificate waits to be seen through. */
export function saveOffered(failure: RouterAccessFailure): boolean {
  return failure.reason !== "certificate_unfinished";
}

/** The translated lines a change that is not saved is told in. */
export interface UnsavedTexts {
  reason: (key: RouterAccessReasonKey) => string;
  /** Says that a restart undoes the change, and that saving saves everything the router is running. */
  unsaved: string;
}

/** Why a change that is on the router is not saved. Wherever saving is offered, this says what that saves. */
export function unsavedText(failure: RouterAccessFailure, text: UnsavedTexts): string {
  const reason = failureText(failure, text.reason);
  return saveOffered(failure) ? `${reason}\n${text.unsaved}` : reason;
}

// ============================================================================
// The plan
// ============================================================================

const CHANGE_IDS: readonly RouterAccessChangeId[] = ["graphql", "own_certificate", "ssh", "wan"];

/** The changes a router is set up without. */
const OPTIONAL: readonly RouterAccessChangeId[] = ["own_certificate", "wan"];

/** The changes the user ticked. One the router already holds has no tick to read. */
export type RouterAccessChoices = Record<RouterAccessChangeId, boolean>;

/** A change is ticked until the user opts out of it; the WAN limit is one the user opts in to. */
export const INITIAL_CHOICES: RouterAccessChoices = { graphql: true, own_certificate: true, ssh: true, wan: false };

/**
 * What the panel of a saved instance starts with. The certificate is offered beside the pinned one
 * there, and it saves the router's configuration, so a visit for the SSH login does not bring it along.
 */
export const SAVED_CHOICES: RouterAccessChoices = { ...INITIAL_CHOICES, own_certificate: false };

/** The changes of a plan this version can show and send; one from a newer backend is left out. */
function knownChanges(plan: RouterAccessPlan): RouterAccessChange[] {
  return plan.changes.filter((change) => CHANGE_IDS.includes(change.id));
}

/**
 * The body of the apply call. A change is sent only when the plan lists it as needed and the user
 * left it ticked: one shown as already on the router is never sent as accepted. The SSH login is
 * asked for when the row is not a custom user and the SSH change is either sent or already there.
 * `wan` is the limit whose commands are on screen (`WanPreview`), null while there is none.
 */
export function routerAccessRequest(
  plan: RouterAccessPlan,
  choices: RouterAccessChoices,
  wan: RouterAccessWanLimit | null,
): RouterAccessRequest {
  const changes = knownChanges(plan);
  const sent = (id: RouterAccessChangeId) => changes.some((change) => change.id === id && change.needed && choices[id]);
  const sshInPlace = changes.some((change) => change.id === "ssh" && !change.needed);
  return {
    graphql: sent("graphql"),
    own_certificate: sent("own_certificate"),
    ssh: sent("ssh"),
    test_ssh: !plan.custom_user && (sent("ssh") || sshInPlace),
    wan: sent("wan") ? wan : null,
  };
}

/** A change as the list shows it; `ticked` is read only for one that is needed. */
export interface OfferedChange extends RouterAccessChange {
  ticked: boolean;
}

export type PlanView =
  | { kind: "apiFailed"; failure: RouterAccessFailure }
  /** The router holds every change and the login as the managed user works. */
  | { kind: "nothingToDo" }
  | {
      kind: "changes";
      changes: OfferedChange[];
      /**
       * What the button does with the ticks as they are: commit a change, only try the SSH login
       * (the key is on the router and the login as the managed user has not worked yet), or
       * nothing, and then it is disabled. So it is while the WAN limit is ticked and its commands
       * are not on screen: nothing is sent that was not shown.
       */
      action: "apply" | "testSsh" | null;
      /** Only changes no feature depends on are left (`OPTIONAL`), and the user did not pick them: the setup is as good as done. */
      onlyOptional: boolean;
    };

export function planView(
  plan: RouterAccessPlan,
  choices: RouterAccessChoices,
  wan: RouterAccessWanLimit | null,
): PlanView {
  if (!plan.api.ok) return { kind: "apiFailed", failure: { reason: plan.api.reason, detail: plan.api.detail } };
  const changes = knownChanges(plan).map((change) => ({ ...change, ticked: choices[change.id] }));
  // A key marked configured on a row that is not the managed user's was marked for another login.
  const loginWorked = plan.key_configured && plan.ssh_username === plan.managed_user;
  const loginUntried = !loginWorked && changes.some((change) => change.id === "ssh" && !change.needed);
  if (!loginUntried && !changes.some((change) => change.needed)) return { kind: "nothingToDo" };
  const accepted = changes.filter((change) => change.needed && change.ticked);
  const waits = wan === null && accepted.some((change) => change.id === "wan");
  return {
    kind: "changes",
    changes,
    action: waits ? null : accepted.length > 0 ? "apply" : loginUntried ? "testSsh" : null,
    onlyOptional: !loginUntried && changes.every((change) => !change.needed || (OPTIONAL.includes(change.id) && !change.ticked)),
  };
}

// ============================================================================
// The WAN limit
// ============================================================================

/** The WAN limit as it is being filled in; `typed` is the address still in the add box. */
export interface WanDraft {
  interface: string;
  addresses: string[];
  typed: string;
}

/** The limit a draft asks for, with the address still in the add box. */
export function wanLimitOf(draft: WanDraft): RouterAccessWanLimit {
  return { interface: draft.interface, addresses: withPendingValue(draft.addresses, draft.typed, canonicalAddress) };
}

/** Whether a value is one address a host can have, as the backend takes it. */
export function isHostAddress(value: string): boolean {
  if (!isIPAddress(value) || isIPv4Multicast(value) || isIPv6Multicast(value)) return false;
  return value !== "0.0.0.0" && canonicalAddress(value) !== canonicalAddress("::");
}

/**
 * The first value of a draft to report as no address, or null. What is in the add box is reported
 * once the user has left it: until then it may be half typed.
 */
export function wanAddressProblem(draft: WanDraft, leftBox: boolean): string | null {
  const values = leftBox ? wanLimitOf(draft).addresses : draft.addresses;
  return values.find((address) => !isHostAddress(address)) ?? null;
}

/** Whether a limit is filled in, so that its commands can be asked for. */
export function wanComplete(limit: RouterAccessWanLimit): boolean {
  return limit.interface !== "" && limit.addresses.length > 0 && limit.addresses.every(isHostAddress);
}

/** The router's answer to one choice of the limit, with the plan it was made on. */
export interface WanAnswer {
  plan: RouterAccessPlan;
  /** The limit it answers, as JSON. */
  asked: string;
  preview: RouterAccessWanPreview | null;
  error: string | null;
}

/** What is known of the choice on screen. */
export interface WanPreview {
  /** What it would send; null while that is not known. */
  preview: RouterAccessWanPreview | null;
  error: string | null;
  /** The router is being asked. */
  loading: boolean;
  /** The limit that can be applied: its commands are on screen. */
  limit: RouterAccessWanLimit | null;
}

/** The JSON a limit is asked for with, null for one that is not filled in or not picked. */
export function wanAsked(draft: WanDraft | null): string | null {
  const limit = draft && wanLimitOf(draft);
  return limit && wanComplete(limit) ? JSON.stringify(limit) : null;
}

/** What `answer` says of the choice on screen: nothing when it is of another choice or an older read of the router. */
export function wanPreviewOf(plan: RouterAccessPlan | null, asked: string | null, answer: WanAnswer | null): WanPreview {
  const current = asked !== null && answer?.plan === plan && answer.asked === asked ? answer : null;
  const preview = current?.preview ?? null;
  return {
    preview,
    error: current?.error ?? null,
    loading: plan !== null && asked !== null && current === null,
    limit: asked !== null && preview?.reason === null ? (JSON.parse(asked) as RouterAccessWanLimit) : null,
  };
}

// ============================================================================
// The result
// ============================================================================

export const STEP_IDS: readonly RouterAccessStepId[] = ["api", "commit", "confirm", "own_certificate", "save", "ssh"];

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
  /** What the setup changed is not saved: saving the router's whole configuration is offered. */
  saveFailed: boolean;
  /** The SSH login is the step that failed: what was committed stays, and only the login is left. */
  sshFailed: boolean;
  /** The SSH login was tried and worked. */
  sshWorked: boolean;
  /** The login failed on the pinned host key: the reset of that pin is offered. */
  hostKeyRefused: boolean;
}

export function resultView(result: RouterAccessResult): ResultView {
  const steps = STEP_IDS.flatMap((id) => {
    const step = result.steps.find((candidate) => candidate.id === id);
    if (!step) return [];
    const failure = step.status === "failed" ? { reason: step.reason, detail: step.detail } : null;
    return [{ id, status: step.status, failure }];
  });
  const ssh = steps.find((step) => step.id === "ssh");
  return {
    steps,
    failed: steps.some((step) => step.status === "failed"),
    saveFailed: steps.some((step) => step.id === "save" && step.failure !== null && saveOffered(step.failure)),
    sshFailed: ssh?.status === "failed",
    sshWorked: ssh?.status === "ok",
    hostKeyRefused: ssh?.failure?.reason === "ssh_host_key",
  };
}

/** Save everything a router is running; null when that worked. */
export async function saveRouter(
  instanceId: string,
  service: Pick<SessionService, "saveRouterConfig"> = sessionService,
): Promise<RouterAccessFailure | null> {
  try {
    const saved = await service.saveRouterConfig(instanceId);
    return saved.success ? null : { reason: saved.reason, detail: saved.detail };
  } catch (error) {
    // The backend's own text, else none beside the reason.
    return { reason: "save_failed", detail: answeredMessage(error, "") || null };
  }
}

/** A run's result once its save was tried again: worked, or failed for `failure`. */
export function resultAfterSave(result: RouterAccessResult, failure: RouterAccessFailure | null): RouterAccessResult {
  const save = failure
    ? { status: "failed" as const, reason: failure.reason, detail: failure.detail }
    : { status: "ok" as const, reason: null, detail: null };
  return { ...result, steps: result.steps.map((step) => (step.id === "save" ? { ...step, ...save } : step)) };
}

/** Why a run failed: its first failed step, or null when none did. */
export function runFailure(result: RouterAccessResult): RouterAccessFailure | null {
  return resultView(result).steps.find((step) => step.failure)?.failure ?? null;
}

/**
 * Send the certificate alone. True when it was installed, pinned and saved; false when it was no
 * longer to be sent, which the plan read next explains. Throws the reason as text when it failed.
 */
export async function installOwnCertificate(
  instanceId: string,
  text: { reason: (key: RouterAccessReasonKey) => string; failed: string },
  service: Pick<SessionService, "applyRouterAccess"> = sessionService,
): Promise<boolean> {
  let result;
  try {
    result = await service.applyRouterAccess(instanceId, OWN_CERTIFICATE_REQUEST);
  } catch (error) {
    throw new Error(answeredMessage(error, text.failed));
  }
  const failure = runFailure(result);
  if (failure) throw new Error(failureText(failure, text.reason));
  return result.steps.some((step) => step.id === "own_certificate" && step.status === "ok");
}

// ============================================================================
// The API's own certificate, offered by itself
// ============================================================================

/** The apply call that makes this change and no other. */
export const OWN_CERTIFICATE_REQUEST: RouterAccessRequest = {
  graphql: false,
  own_certificate: true,
  ssh: false,
  test_ssh: false,
  wan: null,
};

export type OwnCertificateView =
  | { kind: "apiFailed"; failure: RouterAccessFailure }
  /** The instance's certificate is checked against a CA, or there is none: no pin to keep. */
  | { kind: "notPinned" }
  | { kind: "inPlace" }
  /** No commands when only the save is left. */
  | { kind: "offered"; commands: string[] };

export function ownCertificateOffer(plan: RouterAccessPlan): OwnCertificateView {
  if (!plan.api.ok) return { kind: "apiFailed", failure: { reason: plan.api.reason, detail: plan.api.detail } };
  const change = plan.changes.find((candidate) => candidate.id === "own_certificate");
  if (!change) return { kind: "notPinned" };
  return change.needed ? { kind: "offered", commands: change.commands } : { kind: "inPlace" };
}

/** Whether nothing is left to do: the button that closes the setup then says "Done", not "Skip". */
export function setupFinished(plan: PlanView | null, result: ResultView | null): boolean {
  if (result) return !result.failed;
  return plan?.kind === "nothingToDo" || (plan?.kind === "changes" && plan.onlyOptional);
}

/**
 * The panel's button that goes on: what it does, the key of its label, and whether it waits for a
 * tick. `read` reads the plan, `apply` sends the plan on screen, and `review` leaves a run's
 * results for the plan read after it.
 */
export interface NextAction {
  does: "read" | "apply" | "review";
  label: "setUp" | "check" | "retry" | "apply" | "testSsh";
  disabled: boolean;
}

/**
 * The one way on from what the panel shows, or null when there is none. A saved instance's plan is
 * read on its button (`asked` once it was pressed), and not at all while the instance is inactive;
 * a plan that could not be read, or whose API test failed, is read again. A run's results are on
 * screen in place of the plan, so nothing is applied from there: after a failed step the way on is
 * back to the plan read after the run, where the changes are listed again before any is sent. Not
 * while saving is offered: leaving the results would take that offer away.
 */
export function nextAction(shown: {
  saved: SshRow | undefined;
  inactive: boolean;
  asked: boolean;
  loadFailed: boolean;
  plan: PlanView | null;
  result: ResultView | null;
}): NextAction | null {
  if (shown.inactive || (shown.result && (!shown.result.failed || shown.result.saveFailed))) return null;
  if (shown.loadFailed || shown.plan?.kind === "apiFailed") return { does: "read", label: "retry", disabled: false };
  if (shown.result) return shown.plan ? { does: "review", label: "retry", disabled: false } : null;
  if (shown.plan?.kind === "changes") {
    return { does: "apply", label: shown.plan.action ?? "apply", disabled: shown.plan.action === null };
  }
  if (shown.saved && !shown.asked) return { does: "read", label: setupAction(shown.saved), disabled: false };
  return null;
}

/**
 * The line under the panel that says why the setup cannot run: the caller's `blocked` line (unsaved
 * changes), or that the instance has to be activated first. A saved inactive instance always gets
 * one of the two; an active one gets the blocked line only where there is a button it holds back.
 */
export function setupNote(shown: {
  inactive: boolean;
  blocked: boolean;
  managed: boolean;
  hasNext: boolean;
}): "blocked" | "activateFirst" | null {
  if (shown.blocked && (shown.inactive || shown.hasNext || shown.managed)) return "blocked";
  return shown.inactive ? "activateFirst" : null;
}

// ============================================================================
// Taking the key off the router, alone or before a delete
// ============================================================================

/**
 * Why a removal is not done: the router's refusal or a request that failed (`error`), which leave the
 * key on the router, or a key that is off it but still in its saved config (`unsaved`). `removed`
 * says whether this call took it off.
 */
export type RemovalStop =
  | { refusal: RouterAccessFailure }
  | { error: unknown }
  | { unsaved: RouterAccessFailure; removed: boolean };

/**
 * How a removal ended: stopped, or the router no longer holds the key. `removed` says whether this
 * call took it off; false when the router held nothing of the instance.
 */
export type RemovalEnd = { stop: RemovalStop } | { stop: null; removed: boolean };

type RemovalService = Pick<SessionService, "removeRouterAccess" | "saveRouterConfig">;

/**
 * Take an instance's key off its router. `save`: the user was told that the removal is not saved, and
 * asked to save the router's whole configuration. Only a removal that is still not saved does, and is
 * then asked for again: it finds nothing left to save, and the backend forgets the key.
 */
export async function removeRouterKey(
  instanceId: string,
  save: boolean,
  service: RemovalService = sessionService,
): Promise<RemovalEnd> {
  const remove = async (): Promise<RemovalEnd> => {
    let removal;
    try {
      removal = await service.removeRouterAccess(instanceId);
    } catch (error) {
      return { stop: { error } };
    }
    if (!removal.success) return { stop: { refusal: { reason: removal.reason, detail: removal.detail } } };
    if (removal.unsaved) return { stop: { unsaved: removal.unsaved, removed: removal.removed } };
    return { stop: null, removed: removal.removed };
  };
  const first = await remove();
  if (!save || !first.stop || !("unsaved" in first.stop) || !saveOffered(first.stop.unsaved)) return first;
  const { removed } = first.stop;
  const unsaved = await saveRouter(instanceId, service);
  if (unsaved) return { stop: { unsaved, removed } };
  const second = await remove();
  return second.stop ? second : { stop: null, removed: removed || second.removed };
}

/** The translated lines a removal's failure is told in. */
export interface RemovalTexts extends UnsavedTexts {
  removeFailed: string;
}

/** A removal's stop as text: the router's refusal, else the backend's own text or the fallback. */
export function removalStopText(stop: RemovalStop, text: RemovalTexts): string {
  if ("unsaved" in stop) return unsavedText(stop.unsaved, text);
  return "refusal" in stop ? failureText(stop.refusal, text.reason) : answeredMessage(stop.error, text.removeFailed);
}

/** Where deleting an instance stopped. A failed delete says whether a key was taken off the router before it. */
export type InstanceDeleteStop =
  | { at: "removal"; stop: RemovalStop }
  | { at: "delete"; error: unknown; keyRemoved: boolean };

/**
 * Delete an instance. With `removeKey` its key is taken off the router first, and a removal that
 * fails, is refused or is not saved deletes nothing. `saveFor` names the instance when the user asked
 * to save its router along. Null when the instance is gone.
 */
export async function deleteInstance(
  instanceId: string,
  removeKey: boolean,
  saveFor: string | null,
  service: RemovalService & Pick<SessionService, "deleteInstance"> = sessionService,
): Promise<InstanceDeleteStop | null> {
  let keyRemoved = false;
  if (removeKey) {
    const removal = await removeRouterKey(instanceId, saveFor === instanceId, service);
    if (removal.stop) return { at: "removal", stop: removal.stop };
    keyRemoved = removal.removed;
  }
  try {
    await service.deleteInstance(instanceId);
  } catch (error) {
    return { at: "delete", error, keyRemoved };
  }
  return null;
}

/** The translated lines a delete that stopped is told in. */
export interface DeleteTexts extends RemovalTexts {
  deleteFailed: string;
  /** Says that the delete goes through without the removal once its option is unticked. */
  untick: string;
  /** The same of a removal that is not saved, whose key then comes back with a restart. */
  untickUnsaved: string;
  /** Says that a key is off its router although nothing was deleted. */
  keyRemoved: string;
}

export function deleteStopText(stop: InstanceDeleteStop, text: DeleteTexts): string {
  if (stop.at === "removal") {
    const why = removalStopText(stop.stop, text);
    if (!("unsaved" in stop.stop)) return `${why}\n${text.untick}`;
    const lines = [why, text.untickUnsaved];
    if (stop.stop.removed) lines.push(text.keyRemoved);
    return lines.join("\n");
  }
  const failed = answeredMessage(stop.error, text.deleteFailed);
  return stop.keyRemoved ? `${failed}\n${text.keyRemoved}` : failed;
}

/** Where deleting a site stopped, and how many of its instances' keys were taken off their routers by then. */
export type SiteDeleteStop =
  | { at: "removal"; instanceId: string; instanceName: string; stop: RemovalStop; removed: number }
  | { at: "delete"; error: unknown; removed: number };

/** Whether a delete stopped only because a removal is not saved, and saving that router along is offered. */
export function stoppedUnsaved(stop: InstanceDeleteStop | SiteDeleteStop): boolean {
  return stop.at === "removal" && "unsaved" in stop.stop && saveOffered(stop.stop.unsaved);
}

/**
 * Delete a site. The keys of `removals` are taken off their routers first, one instance at a time,
 * and the first that stays on its router, or in its saved config, deletes nothing. The router of the
 * instance `saveFor` is saved along. Null when the site is gone.
 */
export async function deleteSite(
  siteId: string,
  removals: KeyRemoval[],
  saveFor: string | null,
  service: RemovalService & Pick<SessionService, "deleteSite"> = sessionService,
): Promise<SiteDeleteStop | null> {
  let removed = 0;
  for (const instance of removals) {
    const removal = await removeRouterKey(instance.id, saveFor === instance.id, service);
    if (removal.stop) {
      if ("unsaved" in removal.stop && removal.stop.removed) removed += 1;
      return { at: "removal", instanceId: instance.id, instanceName: instance.name, stop: removal.stop, removed };
    }
    if (removal.removed) removed += 1;
  }
  try {
    await service.deleteSite(siteId);
  } catch (error) {
    return { at: "delete", error, removed };
  }
  return null;
}

export function siteDeleteStopText(
  stop: SiteDeleteStop,
  text: DeleteTexts & { forInstance: (name: string, failure: string) => string },
): string {
  const lines =
    stop.at === "removal"
      ? [
          text.forInstance(stop.instanceName, removalStopText(stop.stop, text)),
          "unsaved" in stop.stop ? text.untickUnsaved : text.untick,
        ]
      : [answeredMessage(stop.error, text.deleteFailed)];
  if (stop.removed > 0) lines.push(text.keyRemoved);
  return lines.join("\n");
}
