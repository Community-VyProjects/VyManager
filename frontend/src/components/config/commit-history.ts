// What the commit-history list says about an entry, as message keys of `configChanges.history`.
// The entries come from `pendingService.history`; see `commit_history` in
// backend/routers/config/pending.py for what each scope, status and confirmation state means.

import type { HistoryConfirmation, HistoryEntry } from "@/lib/api/pending";
import { FeatureGroup } from "@/lib/api/user-management";

/** How something is drawn: the router has it, has nothing of it, or has or may have part of it / may yet lose it. */
export type Tone = "ok" | "nothing" | "part";

export type OutcomeKey =
  | "statusApplied" | "statusAwaitingConfirm" | "statusNotConfirmed"
  | "statusReverted" | "statusPartial" | "statusFailed" | "statusUnknown" | "statusRejected" | "statusRemoved"
  | "statusOther";

const STATUS: Record<string, { key: OutcomeKey; tone: Tone }> = {
  applied: { key: "statusApplied", tone: "ok" },
  reverted: { key: "statusReverted", tone: "nothing" },
  failed: { key: "statusFailed", tone: "nothing" },
  partial: { key: "statusPartial", tone: "part" },
  unknown: { key: "statusUnknown", tone: "part" },
  rejected: { key: "statusRejected", tone: "part" },
  // Not a commit: pending changes of other users taken out before any commit (scope "remove").
  removed: { key: "statusRemoved", tone: "nothing" },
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
  | "scopeAll" | "scopeMine" | "scopeDirect" | "scopeRestore" | "scopeDiscard" | "scopeRemove"
  | "scopeAllOwn" | "scopeMineOwn" | "scopeDirectOwn" | "scopeRestoreOwn" | "scopeDiscardOwn" | "scopeRemoveOwn"
  | "scopeOther";

const SCOPE: Record<string, { other: ScopeKey; own: ScopeKey }> = {
  all: { other: "scopeAll", own: "scopeAllOwn" },
  mine: { other: "scopeMine", own: "scopeMineOwn" },
  direct: { other: "scopeDirect", own: "scopeDirectOwn" },
  restore: { other: "scopeRestore", own: "scopeRestoreOwn" },
  discard: { other: "scopeDiscard", own: "scopeDiscardOwn" },
  remove: { other: "scopeRemove", own: "scopeRemoveOwn" },
};

/**
 * The sentence that says who did what. Someone else's takes `{name}`; the user's own has
 * words of its own in every language ("You committed only your own...": "their own" after
 * "You" would read as someone else's, and a pronoun does not join a sentence as a name does).
 */
export function scopeOf(entry: Pick<HistoryEntry, "scope" | "actor">): ScopeKey {
  if (!Object.hasOwn(SCOPE, entry.scope)) {
    return "scopeOther";
  }
  return entry.actor.mine ? SCOPE[entry.scope].own : SCOPE[entry.scope].other;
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
export type DetailKey = "detailOperations" | "detailNoList" | UnreadableKey;

export function detailOf(entry: Pick<HistoryEntry, "changes" | "scope">): DetailKey {
  if (operationCount(entry) > 0) {
    return "detailOperations";
  }
  return entry.changes.some((change) => change.operations === null) ? unreadableOf(entry) : "detailNoList";
}

/** What stands for a change that could not be read: when it was committed, or (scope "remove") when it was taken out. */
export type UnreadableKey = "detailUnreadable" | "detailUnreadableRemoved";

export function unreadableOf(entry: Pick<HistoryEntry, "scope">): UnreadableKey {
  return entry.scope === "remove" ? "detailUnreadableRemoved" : "detailUnreadable";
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

/**
 * Says of each banner-stream event whether a row can read differently after it: a commit, a
 * (re)connect, and a rollback timer that started or ended. While a timer runs the stream
 * repeats its `commit_confirm` status every few seconds (the seconds left change); those say
 * nothing new. A `commit_confirm` without a status is the signal that one was just started or
 * confirmed here. One of these per list: it remembers whether a timer was running.
 */
export function historyEvents(): (eventType: string, data: unknown) => boolean {
  let running: boolean | null = null;
  const timerChanged = (data: unknown): boolean => {
    const status = (data as { commit_confirm?: { active?: unknown } | null } | null | undefined)?.commit_confirm;
    if (!status) {
      return true;
    }
    const was = running;
    running = status.active === true;
    return was !== running;
  };
  return (eventType, data) => {
    if (eventType === "banner_state") {
      timerChanged(data);
      return true;
    }
    return eventType === "config_committed" || (eventType === "commit_confirm" && timerChanged(data));
  };
}

/** How long after a rollback timer's end the list is loaded again, and how long it waits before it asks once more. */
export const AFTER_THE_END = 1_000;
export const ASK_AGAIN = 30_000;
/** No rollback timer runs this long: an end further away than this is the clocks differing, not a wait. */
export const LONGEST_WAIT = 2 * 60 * 60 * 1_000;

/**
 * When to load the list again by itself: a moment after the first rollback timer still shown
 * as running has run out (its row then reads differently, and no event tells of it). In
 * milliseconds from `now`; null when no timer is running. The end is judged by the backend's
 * clock, not this one: a timer that by this clock is over already and is still shown as
 * running is asked about again only every half minute, not at once over and over; so is one
 * whose end lies further away than any timer runs (a wait that long would also overflow the
 * browser's timer, which then fires at once).
 */
export function reloadIn(entries: HistoryEntry[], now: number): number | null {
  const ends = entries
    .filter((entry) => entry.confirmation?.state === "pending")
    .map((entry) => Date.parse(entry.confirmation!.until))
    .filter((end) => !Number.isNaN(end));
  if (ends.length === 0) {
    return null;
  }
  const first = Math.min(...ends);
  const wait = first - now;
  return wait > 0 && wait <= LONGEST_WAIT ? wait + AFTER_THE_END : ASK_AGAIN;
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
