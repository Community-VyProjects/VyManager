import type { CommitConfirmStatus } from "@/lib/api/config";
import type {
  CommitPendingResponse, PendingAuthor, PendingChange, PendingOperation, PendingScope,
} from "@/lib/api/pending";

/** What the backend puts in place of everything after a node that holds a secret. */
export const MASK = "********";

/** A word of a command longer than this is shown shortened until the user asks for all of it. */
export const LONG_PART = 120;
/** How much of a shortened word stays: its start and its end. */
const KEPT_START = 32;
const KEPT_END = 12;
/** A change with more commands than this is listed closed. */
export const FEW_COMMANDS = 8;

/** One word of a command as it is printed. */
export interface CommandPart {
  text: string;
  /** The word shortened, or null when it is shown whole. */
  short: string | null;
  /** How many characters the value holds. */
  length: number;
}

/**
 * The operation as the words of the CLI command it stands for, the op first.
 * A part made of anything but plain characters is put in single quotes as it
 * is (a backslash stays one backslash); a single quote inside is written the
 * shell's way (`'\''`). The mask of a hidden value is no value and stays bare.
 * A long part (a certificate, a key) also comes shortened to its start and end.
 */
export function operationParts(operation: PendingOperation): CommandPart[] {
  return [operation.op, ...operation.path].map((part, index) => {
    const text = index === 0 || part === MASK || /^[A-Za-z0-9_.\/:@%+,=-]+$/.test(part)
      ? part
      : `'${part.replace(/'/g, "'\\''")}'`;
    const characters = Array.from(part);
    if (index === 0 || characters.length <= LONG_PART) {
      return { text, short: null, length: characters.length };
    }
    const shown = Array.from(text);
    return {
      text,
      short: `${shown.slice(0, KEPT_START).join("")}…${shown.slice(-KEPT_END).join("")}`,
      length: characters.length,
    };
  });
}

/** The operation as the CLI command it stands for (see operationParts), nothing shortened. */
export function operationText(operation: PendingOperation): string {
  return operationParts(operation).map((part) => part.text).join(" ");
}

/**
 * Whether a change is listed with its commands showing. What the user chose
 * for it counts first; otherwise a change with few commands is open, and so
 * is one a failed commit points at and one that cannot be read (it has a
 * note to show, no commands).
 */
export function showsCommands(
  change: PendingChange, marked: boolean, chosen: ReadonlyMap<string, boolean>,
): boolean {
  return chosen.get(change.id) ?? (marked || change.operations === null || change.operations.length <= FEW_COMMANDS);
}

/**
 * What is left to show of a commit that did not go through, once the list
 * was fetched again. Nothing when a change is listed that was not there
 * when it failed: its collisions were never reported, and "commit anyway"
 * would send it too. Nothing either when a change left the list that this
 * user did not take out here (`removedHere`): someone else removed it or,
 * worse, committed it, and then the router is no longer what the report was
 * made against. When only changes this user took out are gone, the report
 * stays for the rest: without the collisions of the ones that left
 * (nothing, when those were all of them) and without pointing at a change
 * that is gone.
 */
export function failureAfter(
  result: CommitPendingResponse, before: PendingChange[], now: PendingChange[], removedHere: ReadonlySet<string>,
): CommitPendingResponse | null {
  const known = new Set(before.map((change) => change.id));
  const listed = new Set(now.map((change) => change.id));
  if (now.length === 0 || now.some((change) => !known.has(change.id))) {
    return null;
  }
  if (before.some((change) => !listed.has(change.id) && !removedHere.has(change.id))) {
    return null;
  }
  const conflicts = result.conflicts.filter((conflict) => listed.has(conflict.change_id));
  if (result.conflicts.length > 0 && conflicts.length === 0) {
    return null;
  }
  const blamed = result.change_id && listed.has(result.change_id) ? result.change_id : null;
  return { ...result, conflicts, change_id: blamed };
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
