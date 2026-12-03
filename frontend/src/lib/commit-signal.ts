// "A commit was written to this router's history": raised by the banner event stream with the
// entry's id. The event says nothing else; a listener asks the history for the entry and is
// shown what this user may see of it. One kind of entry is no commit: pending changes of other
// users that someone took out (scope "remove"), which is told to their authors.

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

/** The history entry a banner-stream event names, if the event tells of one (a commit, or a removal of pending changes). */
export function committedId(eventType: string, data: unknown): string | null {
  if (eventType !== "config_committed" || typeof data !== "object" || data === null) {
    return null;
  }
  const id = (data as { id?: unknown }).id;
  return typeof id === "string" && id ? id : null;
}

const eventListeners = new Set<(eventType: string, data: unknown) => void>();

/** Hears of every event of the banner stream, with what it carried (the history list loads again after some). */
export function onStreamEvent(listener: (eventType: string, data: unknown) => void): () => void {
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

/** For the banner stream: every event goes through here, and one that tells of a commit is passed on. */
export function hearEvent(eventType: string, data: unknown): void {
  const id = committedId(eventType, data);
  if (id) {
    notifyCommitted(id);
  }
  for (const listener of [...eventListeners]) {
    listener(eventType, data);
  }
}

/** What the open page was built from: ApiClient.pageShows. */
export type PageShows = (feature?: string) => boolean;

export interface CommitNotice {
  /**
   * What to tell a user about someone else's commit, or null: their own, or one that left nothing
   * on the router. "removed" is no commit: someone else took pending changes of this user's out.
   */
  toast: "committed" | "restored" | "discarded" | "unclean" | "removed" | null;
  /**
   * What the commit did to the open page, or null when it did not reach it.
   * "changed": the router no longer holds what the page shows.
   * "committed": of this page's config, the commit put only this user's own pending changes
   * on the router. The page's saves are still compared with the config from before the commit,
   * so the user's next change to the same setting would be reported as a collision with their
   * own. (The page shows those changes if they were pending when it loaded; one the user saved
   * in another tab since is theirs all the same, and the advice is the same.)
   * "removed": someone else took a pending change of this user's out, and the page shows it
   * (if it was pending when the page loaded) though it will not reach the router.
   * In each case the page has to be loaded again, which only the user can decide to do.
   */
  page: "changed" | "committed" | "removed" | null;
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
 * marks a page. An entry of scope "remove" changed nothing on the router: it is told only to
 * the authors of the pending changes it took out, and marks the page that shows one of theirs.
 */
export function noticeFor(entry: HistoryEntry, pageShows: PageShows): CommitNotice {
  if (entry.scope === "remove") {
    // No commit: pending changes of other users taken out. Only their authors are told.
    const lost = entry.actor.mine ? [] : entry.changes.filter((change) => change.author.mine);
    const onPage = lost.some((change) => change.feature !== null && pageShows(change.feature));
    return { toast: lost.length > 0 ? "removed" : null, page: onPage ? "removed" : null };
  }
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

/** A page a commit reached: the bar says so for as long as that load of the page is on screen. */
export interface PageMark {
  /** The page and its load, from `page()` when the commit was heard of. */
  page: string;
  kind: "changed" | "committed" | "removed";
  entry: HistoryEntry;
}

export interface CommitWatch {
  history(limit: number): Promise<HistoryEntry[]>;
  pageShows: PageShows;
  /** Names the router the session is on: another value once it turned to another (ApiClient.router). */
  router(): number;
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
  // The last mark made: "changed" and "removed" are not taken back by a later "committed" for the
  // same load of the same page, which still lacks what the earlier entry did to it.
  private said: Pick<PageMark, "page" | "kind"> | null = null;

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

  private saidMore(page: string, kind: PageMark["kind"]): boolean {
    return kind === "committed" && this.said !== null && this.said.page === page && this.said.kind !== "committed";
  }

  private async tell(ids: Set<string>): Promise<void> {
    const page = this.watch.page();
    const router = this.watch.router();
    let entries: HistoryEntry[];
    try {
      entries = await this.watch.history(Math.min(MOST_ASKED, LOOK_BACK + ids.size));
    } catch {
      return;
    }
    if (this.watch.router() !== router) {
      return; // the session turned to another router meanwhile: these are not its commits
    }
    // Oldest first, as they happened.
    for (const entry of entries.filter((commit) => ids.has(commit.id)).reverse()) {
      const notice = noticeFor(entry, this.watch.pageShows);
      const now = this.watch.now();
      // A commit that did not go through cleanly, and the loss of one's own pending change, are
      // always told; clean commits not in a row.
      const always = notice.toast === "unclean" || notice.toast === "removed";
      if (notice.toast && (always || mayToast(now, this.lastToast))) {
        if (!always) {
          this.lastToast = now;
        }
        this.watch.toast(notice.toast, entry);
      }
      // Not when the user went elsewhere, or the page loaded anew, while the history was asked for.
      if (notice.page && this.watch.page() === page && !this.saidMore(page, notice.page)) {
        this.said = { page, kind: notice.page };
        this.watch.mark({ page, kind: notice.page, entry });
      }
    }
  }
}

/** The page on screen and its load of config (CommitWatch.page): the path, which visit to it this is, and the client's load. */
export function pageName(pathname: string, visit: number, load: number): string {
  return `${pathname}#${visit}#${load}`;
}

export interface Visit {
  pathname: string;
  count: number;
}

/** Leaving a page and coming back is another visit: what was said about the page is over. */
export function visitOf(last: Visit, pathname: string): Visit {
  return last.pathname === pathname ? last : { pathname, count: last.count + 1 };
}

/** The bar for a mark, as message keys of `configChanges.commitNotice`; null when the mark is not about the page on screen. */
export interface CommitBar {
  title: "pageChanged" | "pageCommitted" | "pageRemoved";
  /** The line that names who did it; null for the user's own. */
  by: "committedBy" | "restoredBy" | "discardedBy" | "removedBy" | null;
  hint: "reloadToSee" | "reloadToChange";
}

export function barFor(mark: PageMark | null, page: string): CommitBar | null {
  if (!mark || mark.page !== page) {
    return null;
  }
  const { scope, actor } = mark.entry;
  if (mark.kind === "removed") {
    return { title: "pageRemoved", by: "removedBy", hint: "reloadToChange" };
  }
  const by = scope === "restore" ? "restoredBy" : scope === "discard" ? "discardedBy" : "committedBy";
  return mark.kind === "changed"
    ? { title: "pageChanged", by: actor.mine ? null : by, hint: "reloadToSee" }
    : { title: "pageCommitted", by: actor.mine ? null : by, hint: "reloadToChange" };
}

/** A toast for someone else's commit, or their removal of this user's pending changes, as message keys of `configChanges.commitNotice`. */
export function toastFor(kind: NonNullable<CommitNotice["toast"]>): {
  variant: "info" | "error";
  title: "committedTitle" | "restoredTitle" | "discardedTitle" | "uncleanTitle" | "removedTitle";
  message: "changedMessage" | "uncleanMessage" | "removedMessage";
} {
  if (kind === "removed") {
    return { variant: "info", title: "removedTitle", message: "removedMessage" };
  }
  return kind === "unclean"
    ? { variant: "error", title: "uncleanTitle", message: "uncleanMessage" }
    : { variant: "info", title: `${kind}Title`, message: "changedMessage" };
}
