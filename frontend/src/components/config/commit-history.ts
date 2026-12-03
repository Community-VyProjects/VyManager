// What the commit-history list says about an entry, as message keys of `configChanges.history`.
// The entries come from `pendingService.history`; see `commit_history` in
// backend/routers/config/pending.py for what each scope and status means.

import type { HistoryConfirmation, HistoryEntry } from "@/lib/api/pending";

export type StatusKey =
  | "statusApplied" | "statusReverted" | "statusPartial" | "statusFailed" | "statusUnknown" | "statusRejected" | "statusOther";

/** How an entry's outcome is drawn: the router has it, has nothing of it, or may have part of it. */
export type StatusTone = "ok" | "nothing" | "part";

const STATUS: Record<string, { key: StatusKey; tone: StatusTone }> = {
  applied: { key: "statusApplied", tone: "ok" },
  reverted: { key: "statusReverted", tone: "nothing" },
  failed: { key: "statusFailed", tone: "nothing" },
  partial: { key: "statusPartial", tone: "part" },
  unknown: { key: "statusUnknown", tone: "part" },
  rejected: { key: "statusRejected", tone: "part" },
};

/** A status this screen does not know (a newer backend) is shown by its name, as one that may have left something. */
export function statusOf(status: string): { key: StatusKey; tone: StatusTone } {
  return Object.hasOwn(STATUS, status) ? STATUS[status] : { key: "statusOther", tone: "part" };
}

export type ScopeKey = "scopeAll" | "scopeMine" | "scopeDirect" | "scopeRestore" | "scopeDiscard" | "scopeOther";

const SCOPE: Record<string, ScopeKey> = {
  all: "scopeAll", mine: "scopeMine", direct: "scopeDirect", restore: "scopeRestore", discard: "scopeDiscard",
};

export function scopeOf(scope: string): ScopeKey {
  return Object.hasOwn(SCOPE, scope) ? SCOPE[scope] : "scopeOther";
}

export type ConfirmationKey = "confirmPending" | "confirmConfirmed" | "confirmUnconfirmed";

/** The line about the rollback timer a commit armed; null for a commit that armed none. */
export function confirmationOf(
  confirmation: HistoryConfirmation | null | undefined,
): { key: ConfirmationKey; tone: StatusTone; when: string } | null {
  if (!confirmation) {
    return null;
  }
  if (confirmation.state === "confirmed") {
    return { key: "confirmConfirmed", tone: "ok", when: confirmation.at ?? confirmation.until };
  }
  return confirmation.state === "pending"
    ? { key: "confirmPending", tone: "part", when: confirmation.until }
    : { key: "confirmUnconfirmed", tone: "nothing", when: confirmation.until };
}

/** How many operations an entry lists; a change that could not be read counts none. */
export function operationCount(entry: HistoryEntry): number {
  return entry.changes.reduce((count, change) => count + (change.operations?.length ?? 0), 0);
}

/**
 * What the row says in place of a count when there are no operations to open: a restored
 * archive lists none (what it changed is the file), a discard may list none, and a change
 * that could not be read has none to show.
 */
export type DetailKey = "detailOperations" | "detailNoList" | "detailUnreadable";

export function detailOf(entry: HistoryEntry): DetailKey {
  if (operationCount(entry) > 0) {
    return "detailOperations";
  }
  return entry.changes.some((change) => change.operations === null) ? "detailUnreadable" : "detailNoList";
}

/** How many entries the screen asks for: the most the backend gives (`MOST_SHOWN` in backend/config_commits.py). */
export const MOST_SHOWN = 100;
