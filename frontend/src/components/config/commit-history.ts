// What the commit-history list says about an entry, as message keys of `configChanges.history`.
// The entries come from `pendingService.history`; see `commit_history` in
// backend/routers/config/pending.py for what each scope, status and confirmation state means.

import type { HistoryConfirmation, HistoryEntry } from "@/lib/api/pending";
import { FeatureGroup } from "@/lib/api/user-management";

/** How something is drawn: the router has it, has nothing of it, or has or may have part of it / may yet lose it. */
export type Tone = "ok" | "nothing" | "part";

export type OutcomeKey =
  | "statusApplied" | "statusAwaitingConfirm" | "statusNotConfirmed"
  | "statusReverted" | "statusPartial" | "statusFailed" | "statusUnknown" | "statusRejected" | "statusOther";

const STATUS: Record<string, { key: OutcomeKey; tone: Tone }> = {
  applied: { key: "statusApplied", tone: "ok" },
  reverted: { key: "statusReverted", tone: "nothing" },
  failed: { key: "statusFailed", tone: "nothing" },
  partial: { key: "statusPartial", tone: "part" },
  unknown: { key: "statusUnknown", tone: "part" },
  rejected: { key: "statusRejected", tone: "part" },
};

/**
 * How a commit ended, for the row's badge. An applied commit that armed the router's rollback
 * timer is only "applied" once it was confirmed: while the timer runs the router may still go
 * back, and when it ran out unconfirmed the router did (unless it was confirmed on the router
 * itself, which VyManager does not see). A status or timer state this screen does not know (a
 * newer backend) is never shown as a clean one: the status by its name, the timer as still open.
 */
export function outcomeOf(entry: Pick<HistoryEntry, "status" | "confirmation">): { key: OutcomeKey; tone: Tone } {
  if (!Object.hasOwn(STATUS, entry.status)) {
    return { key: "statusOther", tone: "part" };
  }
  if (entry.status !== "applied" || !entry.confirmation || entry.confirmation.state === "confirmed") {
    return STATUS[entry.status];
  }
  return entry.confirmation.state === "unconfirmed"
    ? { key: "statusNotConfirmed", tone: "part" }
    : { key: "statusAwaitingConfirm", tone: "part" };
}

export type ScopeKey =
  | "scopeAll" | "scopeMine" | "scopeMineOwn" | "scopeDirect" | "scopeRestore" | "scopeDiscard" | "scopeOther";

const SCOPE: Record<string, ScopeKey> = {
  all: "scopeAll", mine: "scopeMine", direct: "scopeDirect", restore: "scopeRestore", discard: "scopeDiscard",
};

/**
 * The sentence that says who did what: every message takes `{name}`. A user's commit of their
 * own changes has words of its own ("You committed your own..."), since "their own" after
 * "You" would read as someone else's.
 */
export function scopeOf(entry: Pick<HistoryEntry, "scope" | "actor">): ScopeKey {
  if (!Object.hasOwn(SCOPE, entry.scope)) {
    return "scopeOther";
  }
  return entry.scope === "mine" && entry.actor.mine ? "scopeMineOwn" : SCOPE[entry.scope];
}

export type ConfirmationKey =
  | "confirmPending" | "confirmConfirmed" | "confirmConfirmedOwn" | "confirmUnconfirmed" | "confirmOther";

/**
 * The line about the rollback timer a commit armed; null for a commit that armed none. `when`
 * is the moment the line names. A state this screen does not know, and a confirmation that
 * does not say when it was made, are shown by the state's name: nothing is made up.
 */
export function confirmationOf(
  confirmation: HistoryConfirmation | null | undefined,
): { key: ConfirmationKey; tone: Tone; when: string } | null {
  if (!confirmation) {
    return null;
  }
  if (confirmation.state === "confirmed" && confirmation.at) {
    return { key: confirmation.by?.mine ? "confirmConfirmedOwn" : "confirmConfirmed", tone: "ok", when: confirmation.at };
  }
  if (confirmation.state === "pending") {
    return { key: "confirmPending", tone: "part", when: confirmation.until };
  }
  if (confirmation.state === "unconfirmed") {
    return { key: "confirmUnconfirmed", tone: "part", when: confirmation.until };
  }
  return { key: "confirmOther", tone: "part", when: confirmation.until };
}

/** How many operations an entry lists; a change that could not be read counts none. */
export function operationCount(entry: Pick<HistoryEntry, "changes">): number {
  return entry.changes.reduce((count, change) => count + (change.operations?.length ?? 0), 0);
}

/**
 * What the row says in place of a count when there are no operations to open: a restored
 * archive lists none (what it changed is the file), a discard may list none, and a change
 * that could not be read has none to show.
 */
export type DetailKey = "detailOperations" | "detailNoList" | "detailUnreadable";

export function detailOf(entry: Pick<HistoryEntry, "changes">): DetailKey {
  if (operationCount(entry) > 0) {
    return "detailOperations";
  }
  return entry.changes.some((change) => change.operations === null) ? "detailUnreadable" : "detailNoList";
}

/** How many entries the screen asks for: the most the backend gives (`MOST_SHOWN` in backend/config_commits.py). */
export const MOST_SHOWN = 100;

/** The history lists every committed change, whoever made it: the backend asks for read on the configuration. */
export function historyShown(canRead: (feature: FeatureGroup) => boolean): boolean {
  return canRead(FeatureGroup.CONFIGURATION);
}

/** The settings tab to show for the one asked for (`?tab=`): the general one for none, and for the history when it is not shown to this user. */
export function settingsTab(asked: string | null, showsHistory: boolean): string {
  return !asked || (asked === "history" && !showsHistory) ? "general" : asked;
}

/** The banner-stream events after which a row can read differently: a commit, a confirmation, a (re)connect. */
export function changesHistory(eventType: string): boolean {
  return eventType === "config_committed" || eventType === "commit_confirm" || eventType === "banner_state";
}

/**
 * When to load the list again by itself: a moment after the first rollback timer still shown
 * as running has run out (its row then reads differently, and no event tells of it). In
 * milliseconds from `now`; null when no timer is running.
 */
export function reloadIn(entries: HistoryEntry[], now: number): number | null {
  const ends = entries
    .filter((entry) => entry.confirmation?.state === "pending")
    .map((entry) => Date.parse(entry.confirmation!.until))
    .filter((end) => !Number.isNaN(end));
  return ends.length === 0 ? null : Math.max(0, Math.min(...ends) - now) + 1_000;
}

/**
 * For requests that can overlap: `begin()` gives a function that says whether its request is
 * still the last one begun. An older answer that comes in late is dropped, and only the last
 * one ends the "loading" state.
 */
export function latestOnly(): () => () => boolean {
  let begun = 0;
  return () => {
    const mine = (begun += 1);
    return () => mine === begun;
  };
}
