import type { CommitConfirmStatus } from "@/lib/api/config";

/** What VyOS does when the timer runs out if the router sets no action. */
export const DEFAULT_COMMIT_CONFIRM_ACTION = "reboot";

export type CommitConfirmActionKey = "actionReboot" | "actionReload";

/** The banner message key for the router's commit-confirm action, or null for an unknown one. */
export function commitConfirmActionKey(action?: string | null): CommitConfirmActionKey | null {
  switch (action ?? DEFAULT_COMMIT_CONFIRM_ACTION) {
    case "reboot":
      return "actionReboot";
    case "reload":
      return "actionReload";
    default:
      return null;
  }
}

/** A reboot revert boots the saved config, so unsaved changes are lost with the pending one. */
export function commitConfirmRebootWarns(action?: string | null): boolean {
  return (action ?? DEFAULT_COMMIT_CONFIRM_ACTION) === "reboot";
}

/**
 * Warn in the unsaved-changes banner before the next save arms a timer:
 * this instance arms one on every save and the router reboots on expiry.
 */
export function commitConfirmWarnsBeforeArming(cc: CommitConfirmStatus | null): boolean {
  return !!cc && !cc.active && !!cc.enabled && commitConfirmRebootWarns(cc.action);
}

/**
 * What the banner offers a user for the pending commit-confirm: the Confirm button, a line
 * saying it is not theirs to confirm, or nothing (they cannot change the configuration at
 * all). `mayConfirm` is the status route's `can_confirm`; while it is not known yet the
 * button shows, and the backend refuses a confirm that is not theirs.
 */
export type CommitConfirmOffer = "confirm" | "notYours" | "none";

export function commitConfirmOffer(canChange: boolean, mayConfirm: boolean | null | undefined): CommitConfirmOffer {
  if (!canChange) {
    return "none";
  }
  return mayConfirm === false ? "notYours" : "confirm";
}

/**
 * Whether this user may confirm the pending one, as far as is known: what the status itself
 * says (a reply of the status route), else what was learned about this same timer before
 * (`known`: asked of the status route); null when not known. A confirm of this timer that was
 * refused as not theirs (`refused`: that timer's name) outweighs both: it is the newest word,
 * and the status on screen may be from before their rights changed.
 */
export function commitConfirmMay(
  cc: CommitConfirmStatus | null,
  known: { of: string; may: boolean | null } | null,
  refused: string | null = null,
): boolean | null {
  const pending = commitConfirmIdentity(cc);
  if (pending === null) {
    return null;
  }
  if (refused === pending) {
    return false;
  }
  if (typeof cc?.can_confirm === "boolean") {
    return cc.can_confirm;
  }
  return known?.of === pending ? known.may : null;
}

/** Whether the status route has to be asked: a timer is pending and nothing says yet, for it, whether this user may confirm. */
export function commitConfirmAsks(
  cc: CommitConfirmStatus | null,
  known: { of: string; may: boolean | null } | null,
): boolean {
  const pending = commitConfirmIdentity(cc);
  return pending !== null && typeof cc?.can_confirm !== "boolean" && known?.of !== pending;
}

/** A confirm the backend refused (403): for not being theirs to confirm, or for having no right to change the configuration. */
export function confirmRefused(err: unknown): boolean {
  return !!err && typeof err === "object" && (err as { status?: unknown }).status === 403;
}

/**
 * The timer a refused confirm was refused for as "not yours": told by the status asked right
 * after the refusal, which says so itself. Null when it does not (the 403 was about something
 * else, such as no right to change the configuration: the backend's own words are shown then).
 */
export function refusedAsNotYours(statusAfter: CommitConfirmStatus | null): string | null {
  return statusAfter?.can_confirm === false ? commitConfirmIdentity(statusAfter) : null;
}

/**
 * Names the pending commit-confirm, so "may I confirm it" is asked once per timer and again
 * for the next one; null when none is pending.
 */
export function commitConfirmIdentity(cc: CommitConfirmStatus | null): string | null {
  return cc?.active ? `${cc.started_at ?? ""}|${cc.expires_at ?? ""}` : null;
}

export type CommitConfirmStarter =
  | { key: "startedBy"; name: string }
  | { key: "startedByOther" }
  | null;

/**
 * Who started the pending commit-confirm. The backend leaves the name out
 * when an instance row of another organization points at the same router.
 */
export function commitConfirmStarter(cc: CommitConfirmStatus): CommitConfirmStarter {
  if (cc.started_by_name) return { key: "startedBy", name: cc.started_by_name };
  if (cc.started_by_known) return { key: "startedByOther" };
  return null;
}
