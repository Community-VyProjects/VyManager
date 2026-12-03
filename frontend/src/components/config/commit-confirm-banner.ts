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
