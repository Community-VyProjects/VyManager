import { apiClient } from "./client";

// The pending (staged) changes of the active instance's router: see
// backend/routers/config/pending.py.

export interface PendingAuthor {
  /** Null for a user in another organization, and for a change staged with no user. */
  name: string | null;
  mine: boolean;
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

class PendingService {
  async list(): Promise<PendingChange[]> {
    const response = await apiClient.get<{ changes: PendingChange[] }>("/vyos/config/pending");
    return response.changes;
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
