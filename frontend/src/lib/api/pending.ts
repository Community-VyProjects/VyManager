import { apiClient } from "./client";

// The pending (staged) changes of the active instance's router: see
// backend/routers/config/pending.py.

export interface PendingAuthor {
  /** Null unless the user is known to be in the caller's organization, and when no user was recorded. */
  name: string | null;
  mine: boolean;
  /** Only when both organizations are known and differ. */
  other_organization: boolean;
}

export interface PendingOperation {
  op: string;
  /** Everything after a node that holds a secret comes masked. */
  path: string[];
}

export interface PendingChange {
  id: string;
  seq: number;
  /** The page the change was saved on, as its API directory (`firewall/groups`). */
  feature: string;
  created_at: string;
  author: PendingAuthor;
  /** Null when the change cannot be read with this host's key. */
  operations: PendingOperation[] | null;
  /** False when it was staged while the router ran another release. */
  for_this_version: boolean;
  can_remove: boolean;
}

export type PendingScope = "mine" | "all";

/**
 * One line of the router's config as the pending changes would leave it: see
 * `pending_diff` in backend/routers/config/pending.py.
 */
export interface PendingDiffLine {
  depth: number;
  /** "same" is context, or (with `more`) that many unchanged entries left out of view. */
  status: "same" | "added" | "removed" | "changed";
  /** The words of the line: a node, a tag node and its value, or a leaf and one value. Secrets come masked. */
  words: string[];
  /** For a changed leaf: the line as the router has it now. */
  old_words: string[] | null;
  more: number;
  /** The pending changes behind this line (ids in `PendingDiff.changes`). */
  changes: string[];
}

export interface PendingDiffChange {
  id: string;
  author: PendingAuthor;
}

export interface PendingDiff {
  lines: PendingDiffLine[];
  changes: PendingDiffChange[];
  /**
   * Changes not in the comparison: unreadable here, for another VyOS release, no longer fitting the
   * tree, or (for a caller without read on the configuration) staged with a write they lost since.
   */
  left_out: string[];
}

export interface PendingConflict {
  change_id: string;
  author: PendingAuthor;
  feature: string;
  path: string[];
  /** changed, removed or created */
  reason: string;
}

export interface CommitPendingResponse {
  success: boolean;
  committed: number;
  error?: string | null;
  /** The pending change the error is about, when it is about one. */
  change_id?: string | null;
  /** The router rejected the commit after applying part of it, and that part was taken back. */
  reverted: boolean;
  /** What of a rejected commit is still on the router. */
  left_on_router: PendingOperation[];
  conflicts: PendingConflict[];
  /** With conflicts: what "commit anyway" sends back, so it goes over these collisions and no others. */
  conflicts_token?: string | null;
}

/** One change of a commit in the router's history. */
export interface CommittedChange {
  id: string;
  /** The page it was made on, like a pending change's; null for a commit that did not go through staging. */
  feature: string | null;
  author: PendingAuthor;
  operations: PendingOperation[] | null;
}

/** The rollback timer a commit armed (commit-confirm), and what became of it. */
export interface HistoryConfirmation {
  state: "pending" | "confirmed" | "unconfirmed";
  until: string;
  at?: string | null;
  by?: PendingAuthor | null;
}

/** A commit VyManager sent to the router: see `commit_history` in backend/routers/config/pending.py. */
export interface HistoryEntry {
  id: string;
  created_at: string;
  actor: PendingAuthor;
  /**
   * Staged changes: "all" or "mine". Not through staging: "direct", "restore" or "discard".
   * "remove" is no commit: the actor took these pending changes of other users out.
   */
  scope: string;
  /** "applied", "reverted", "partial", "failed", "unknown" or "rejected"; "removed" for scope "remove". */
  status: string;
  confirmation?: HistoryConfirmation | null;
  changes: CommittedChange[];
}

class PendingService {
  async list(): Promise<PendingChange[]> {
    const response = await apiClient.get<{ changes: PendingChange[] }>("/vyos/config/pending");
    return response.changes;
  }

  /** The router's config with the pending changes the caller may see laid over it: only what differs. */
  async diff(): Promise<PendingDiff> {
    return apiClient.get<PendingDiff>("/vyos/config/pending/diff");
  }

  /** The router's latest commits, newest first. Needs read on the configuration. */
  async history(limit: number): Promise<HistoryEntry[]> {
    const response = await apiClient.get<{ commits: HistoryEntry[] }>("/vyos/config/pending/history", {
      limit: String(limit),
    });
    return response.commits;
  }

  async remove(changeId: string): Promise<void> {
    await apiClient.delete(`/vyos/config/pending/${encodeURIComponent(changeId)}`);
  }

  async discard(scope: PendingScope): Promise<number> {
    const response = await apiClient.post<{ removed: number }>("/vyos/config/pending/discard", { scope });
    return response.removed;
  }

  /**
   * Commit the pending changes. `acknowledged` (the `conflicts_token` of the collisions the user
   * was shown) commits over exactly those: if the router or the changes differ by now, the
   * backend commits nothing and reports the collisions afresh.
   */
  async commit(scope: PendingScope, acknowledged?: string): Promise<CommitPendingResponse> {
    return apiClient.post<CommitPendingResponse>(
      "/vyos/config/pending/commit",
      acknowledged === undefined ? { scope, force: false } : { scope, force: true, acknowledged },
    );
  }
}

export const pendingService = new PendingService();
