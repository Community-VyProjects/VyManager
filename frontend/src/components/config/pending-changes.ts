import type { CommitConfirmStatus } from "@/lib/api/config";
import type { PendingAuthor, PendingChange, PendingOperation, PendingScope } from "@/lib/api/pending";

/**
 * The operation as the CLI command it stands for. A part made of anything but
 * plain characters is put in single quotes as it is (a backslash stays one
 * backslash); a single quote inside is written the shell's way (`'\''`).
 */
export function operationText(operation: PendingOperation): string {
  const parts = operation.path.map((part) =>
    /^[A-Za-z0-9_.\/:@%+,=*-]+$/.test(part) ? part : `'${part.replace(/'/g, "'\\''")}'`,
  );
  return [operation.op, ...parts].join(" ");
}

/** Whether two fetched lists hold the same changes (by id, in order). */
export function sameChanges(one: PendingChange[], other: PendingChange[]): boolean {
  return one.length === other.length && one.every((change, index) => change.id === other[index].id);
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

/**
 * Whether a commit will start a rollback timer on this instance. (The status
 * names the minutes only while a timer runs, so the note cannot.)
 */
export function commitArmsTimer(commitConfirm: CommitConfirmStatus | null): boolean {
  return Boolean(commitConfirm && !commitConfirm.active && commitConfirm.enabled);
}

/** Taking out staged work cannot be undone: asked first for everything but one change of one's own. */
export function removalNeedsConfirm(change: PendingChange): boolean {
  return !change.author.mine;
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
