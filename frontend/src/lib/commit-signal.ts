// "A commit was written to this router's history": raised by the banner event stream with the
// entry's id. The event says nothing else; a listener asks the history for the entry and is
// shown what this user may see of it.

import type { CommittedChange, HistoryEntry } from "./api/pending";

type Listener = (id: string) => void;

const listeners = new Set<Listener>();

export function onCommitted(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyCommitted(id: string): void {
  for (const listener of [...listeners]) {
    listener(id);
  }
}

/** The history entry a banner-stream event names, if the event tells of a commit. */
export function committedId(eventType: string, data: unknown): string | null {
  if (eventType !== "config_committed" || typeof data !== "object" || data === null) {
    return null;
  }
  const id = (data as { id?: unknown }).id;
  return typeof id === "string" && id ? id : null;
}

/** What the open page was built from: ApiClient.pageShows. */
export type PageShows = (feature?: string) => boolean;

export interface CommitNotice {
  /** What to tell a user about someone else's commit, or null: their own, or one that left nothing on the router. */
  toast: "committed" | "restored" | "discarded" | "unclean" | null;
  /**
   * "changed": the router no longer holds what the open page shows; offer a reload.
   * "forget": the commit put on the router, of what the page shows, only this user's own
   * changes: the page already showed them; the page's saves are judged against the router from now on.
   */
  page: "changed" | "forget" | null;
}

// A commit with one of these outcomes changed the router, or may have ("unknown"). A reverted
// or failed one left nothing on it.
const ON_ROUTER = new Set(["applied", "partial", "unknown", "rejected"]);

/**
 * What a commit in the router's history means for this user and the page they have open.
 *
 * A page shows the pending changes that were there when it loaded, so a clean commit of the
 * user's own changes alters nothing on it, whoever sent the commit. Anything else that reaches the page's config does:
 * another user's change, a commit that did not go through cleanly, a restored archive or a
 * discard (those replace the whole config, whoever made them). A commit made at once (an API token) does not say
 * which page it belongs to, so it is told but never marks a page.
 */
export function noticeFor(entry: HistoryEntry, pageShows: PageShows): CommitNotice {
  if (!ON_ROUTER.has(entry.status)) {
    return { toast: null, page: null };
  }
  const clean = entry.status === "applied";
  const whole = entry.scope === "restore" || entry.scope === "discard";
  const onPage = (change: CommittedChange) => change.feature !== null && pageShows(change.feature);
  const reachesPage = whole ? pageShows() : entry.changes.some(onPage);
  const onlyOwn = !whole && clean && !entry.changes.some((change) => onPage(change) && !change.author.mine);

  let toast: CommitNotice["toast"] = null;
  if (!entry.actor.mine) {
    toast = !clean ? "unclean" : entry.scope === "restore" ? "restored" : entry.scope === "discard" ? "discarded" : "committed";
  }
  return { toast, page: !reachesPage ? null : onlyOwn ? "forget" : "changed" };
}

/** At most one commit toast in this long: a script that commits in a row must not bury the screen. */
export const TOAST_EVERY_MS = 10_000;

export function mayToast(now: number, last: number | null): boolean {
  return last === null || now - last >= TOAST_EVERY_MS;
}
