import type { CommitConfirmStatus } from "@/lib/api/config";
import type { PendingAuthor, PendingChange, PendingOperation, PendingScope } from "@/lib/api/pending";

/** The operation as the CLI command it stands for; a part with a space or a quote is quoted. */
export function operationText(operation: PendingOperation): string {
  const parts = operation.path.map((part) =>
    part === "" || /\s|'/.test(part) ? `'${part.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'` : part,
  );
  return [operation.op, ...parts].join(" ");
}

export interface PendingCounts {
  total: number;
  mine: number;
  others: number;
}

export function pendingCounts(changes: PendingChange[]): PendingCounts {
  const mine = changes.filter((change) => change.author.mine).length;
  return { total: changes.length, mine, others: changes.length - mine };
}

export type AuthorLabel =
  | { key: "authorYou" }
  | { key: "authorNamed"; name: string }
  | { key: "authorOtherOrganization" }
  | { key: "authorUnknown" };

/** Who staged a change, as a message key: the backend withholds the name of a user in another organization. */
export function authorLabel(author: PendingAuthor): AuthorLabel {
  if (author.mine) {
    return { key: "authorYou" };
  }
  if (author.other_organization) {
    return { key: "authorOtherOrganization" };
  }
  return author.name ? { key: "authorNamed", name: author.name } : { key: "authorUnknown" };
}

/**
 * Which commits to offer. Everyone's needs write on the configuration; one's
 * own is offered beside it only when it is something else (other users have
 * changes pending too), and alone to a user who may not commit everyone's.
 */
export function commitChoices(counts: PendingCounts, canCommitAll: boolean): PendingScope[] {
  const choices: PendingScope[] = [];
  if (canCommitAll && counts.total > 0) {
    choices.push("all");
  }
  if (counts.mine > 0 && (!canCommitAll || counts.others > 0)) {
    choices.push("mine");
  }
  return choices;
}

/** Nothing can be committed while a commit-confirm waits to be confirmed on the router. */
export function commitWaitsForConfirm(commitConfirm: CommitConfirmStatus | null): boolean {
  return Boolean(commitConfirm?.active);
}

/** The minutes of the rollback timer a commit will start on this instance, or null when it starts none. */
export function commitArmsTimer(commitConfirm: CommitConfirmStatus | null): number | null {
  if (!commitConfirm || commitConfirm.active || !commitConfirm.enabled) {
    return null;
  }
  return commitConfirm.confirm_time_minutes ?? null;
}

export type ConflictReasonKey = "conflictChanged" | "conflictRemoved" | "conflictCreated" | "conflictOther";

export function conflictReasonKey(reason: string): ConflictReasonKey {
  switch (reason) {
    case "changed":
      return "conflictChanged";
    case "removed":
      return "conflictRemoved";
    case "created":
      return "conflictCreated";
    default:
      return "conflictOther";
  }
}
