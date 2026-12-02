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

/** For the banner stream: every event goes through here, and one that tells of a commit is passed on. */
export function hearEvent(eventType: string, data: unknown): void {
  const id = committedId(eventType, data);
  if (id) {
    notifyCommitted(id);
  }
}

/** What the open page was built from: ApiClient.pageShows. */
export type PageShows = (feature?: string) => boolean;

export interface CommitNotice {
  /** What to tell a user about someone else's commit, or null: their own, or one that left nothing on the router. */
  toast: "committed" | "restored" | "discarded" | "unclean" | null;
  /**
   * What the commit did to the open page, or null when it did not reach it.
   * "changed": the router no longer holds what the page shows.
   * "committed": of what the page shows, the commit put only this user's own pending changes
   * on the router. The page looks the same, but its saves are still compared with the config
   * from before the commit, so the user's next change to the same setting would be reported
   * as a collision with their own.
   * Either way the page has to be loaded again, which only the user can decide to do.
   */
  page: "changed" | "committed" | null;
}

// A commit with one of these outcomes changed the router, or may have ("unknown"). A reverted
// or failed one left nothing on it.
const ON_ROUTER = new Set(["applied", "partial", "unknown", "rejected"]);

/** A restored archive or a discard: the router's whole config is replaced, not single settings. */
function replacesConfig(entry: HistoryEntry): boolean {
  return entry.scope === "restore" || entry.scope === "discard";
}

/**
 * What a commit in the router's history means for this user and the page they have open.
 *
 * A page shows the pending changes that were there when it loaded, so a clean commit of the
 * user's own changes alters nothing on it, whoever sent the commit. Anything else that reaches
 * the page's config does: another user's change, a commit that did not go through cleanly, a
 * restored archive or a discard (those replace the whole config, whoever made them). A commit
 * made at once (an API token) does not say which page it belongs to, so it is told but never
 * marks a page.
 */
export function noticeFor(entry: HistoryEntry, pageShows: PageShows): CommitNotice {
  if (!ON_ROUTER.has(entry.status)) {
    return { toast: null, page: null };
  }
  const clean = entry.status === "applied";
  const whole = replacesConfig(entry);
  const onPage = (change: CommittedChange) => change.feature !== null && pageShows(change.feature);
  const reachesPage = whole ? pageShows() : entry.changes.some(onPage);
  const onlyOwn = !whole && clean && !entry.changes.some((change) => onPage(change) && !change.author.mine);

  let toast: CommitNotice["toast"] = null;
  if (!entry.actor.mine) {
    toast = !clean ? "unclean" : entry.scope === "restore" ? "restored" : entry.scope === "discard" ? "discarded" : "committed";
  }
  return { toast, page: !reachesPage ? null : onlyOwn ? "committed" : "changed" };
}

/** At most one toast for a clean commit in this long: a script that commits in a row must not bury the screen. */
export const TOAST_EVERY_MS = 10_000;

export function mayToast(now: number, last: number | null): boolean {
  return last === null || now - last >= TOAST_EVERY_MS;
}

// This browser's own discards and restores that the stream has not told of yet. The page that
// made one loads the config again by itself, so the entry that tells of it must not mark that
// page; the same user's other tabs made none and are marked.
const OWN_REWRITE_HEARD_WITHIN_MS = 60_000;
let ownRewrites: number[] = [];

export function noteOwnRewrite(now: number): void {
  ownRewrites.push(now);
}

/** Whether a discard or restore by this user, heard of now, is one this browser made; each counts once. */
export function takeOwnRewrite(now: number): boolean {
  ownRewrites = ownRewrites.filter((at) => now - at <= OWN_REWRITE_HEARD_WITHIN_MS);
  return ownRewrites.shift() !== undefined;
}

/** A page a commit reached: the bar says so for as long as that load of the page is on screen. */
export interface PageMark {
  /** The page and its load, from `page()` when the commit was heard of. */
  page: string;
  kind: "changed" | "committed";
  entry: HistoryEntry;
}

export interface CommitWatch {
  history(limit: number): Promise<HistoryEntry[]>;
  pageShows: PageShows;
  /** Names the page on screen and its load: another value once the user went elsewhere or the config was loaded anew. */
  page(): string;
  now(): number;
  toast(kind: NonNullable<CommitNotice["toast"]>, entry: HistoryEntry): void;
  mark(mark: PageMark): void;
}

// How many entries are asked for: the ones heard of, and room for commits that came between.
const LOOK_BACK = 10;
const MOST_ASKED = 50;

/**
 * Hears of commits by id and acts on each entry once: a toast, a mark on the open page.
 *
 * Ids that come while the history is being asked for wait and are asked for together, so a
 * burst of commits is one more request, not one each. An entry the history does not show
 * (no permission, an unreachable backend, too far back) is nothing to tell.
 */
export class CommitWatcher {
  private readonly waiting = new Set<string>();
  private asking = false;
  private lastToast: number | null = null;

  constructor(private readonly watch: CommitWatch) {}

  async heard(id: string): Promise<void> {
    this.waiting.add(id);
    if (this.asking) {
      return;
    }
    this.asking = true;
    try {
      while (this.waiting.size > 0) {
        const ids = new Set(this.waiting);
        this.waiting.clear();
        await this.tell(ids);
      }
    } finally {
      this.asking = false;
    }
  }

  private async tell(ids: Set<string>): Promise<void> {
    const page = this.watch.page();
    let entries: HistoryEntry[];
    try {
      entries = await this.watch.history(Math.min(MOST_ASKED, LOOK_BACK + ids.size));
    } catch {
      return;
    }
    // Oldest first, as they happened.
    for (const entry of entries.filter((commit) => ids.has(commit.id)).reverse()) {
      const notice = noticeFor(entry, this.watch.pageShows);
      const now = this.watch.now();
      // A commit that did not go through cleanly is always told; clean ones not in a row.
      if (notice.toast === "unclean" || (notice.toast && mayToast(now, this.lastToast))) {
        if (notice.toast !== "unclean") {
          this.lastToast = now;
        }
        this.watch.toast(notice.toast, entry);
      }
      const ownHere = replacesConfig(entry) && entry.actor.mine && takeOwnRewrite(now);
      // Not when the user went elsewhere, or the page loaded anew, while the history was asked for.
      if (notice.page && !ownHere && this.watch.page() === page) {
        this.watch.mark({ page, kind: notice.page, entry });
      }
    }
  }
}
