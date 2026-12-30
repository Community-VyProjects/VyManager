import type { CommitConfirmStatus } from "@/lib/api/config";
import type {
  CommitPendingResponse, PendingAuthor, PendingChange, PendingConflict, PendingDiff, PendingDiffLine,
  PendingOperation, PendingScope,
} from "@/lib/api/pending";

/** What the backend puts in place of everything after a node that holds a secret. */
export const MASK = "********";

/** A word of a command with more characters than this is shown shortened until the user asks for all of it. */
export const LONG_PART = 120;
/** How much of a shortened word stays in view: its start and its end, in characters. */
const KEPT_START = 32;
const KEPT_END = 12;
/** A change with more commands than this is listed closed. */
export const FEW_COMMANDS = 8;

const CHARACTERS = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** One word of a command as it is printed. */
export interface CommandPart {
  text: string;
  /**
   * A long word in the three pieces that make up `text`; the middle is the piece left out of
   * view at first. Null for a word shown whole. `length` is how many characters the value holds.
   */
  cut: { start: string; middle: string; end: string; length: number } | null;
}

/** Whether a word is written bare. The mask of a hidden value is no value and stays bare. */
function isPlain(word: string): boolean {
  return word === MASK || /^[A-Za-z0-9_.\/:@%+,=-]+$/.test(word);
}

/** The inside of a quoted word: a single quote is written the shell's way (`'\''`), a backslash stays one backslash. */
function insideQuotes(value: string): string {
  return value.replace(/'/g, "'\\''");
}

/** A word as a command writes it: in single quotes when it is made of anything but plain characters. */
function writtenWord(word: string): string {
  return isPlain(word) ? word : `'${insideQuotes(word)}'`;
}

/**
 * The operation as the words of the CLI command it stands for (see writtenWord), the op first.
 * A long part (a certificate, a key) also comes in pieces, cut between whole
 * characters of the value, never inside one or inside a written quote.
 */
export function operationParts(operation: PendingOperation): CommandPart[] {
  return [operation.op, ...operation.path].map((part, index) => {
    const text = index === 0 ? part : writtenWord(part);
    // The op is a word of ours; a value of up to LONG_PART code units has no more characters than that.
    if (index === 0 || part.length <= LONG_PART) {
      return { text, cut: null };
    }
    const characters = Array.from(CHARACTERS.segment(part), (piece) => piece.segment);
    if (characters.length <= LONG_PART) {
      return { text, cut: null };
    }
    const quote = isPlain(part) ? "" : "'";
    const written = quote ? insideQuotes : (value: string) => value;
    return {
      text,
      cut: {
        start: quote + written(characters.slice(0, KEPT_START).join("")),
        middle: written(characters.slice(KEPT_START, -KEPT_END).join("")),
        end: written(characters.slice(-KEPT_END).join("")) + quote,
        length: characters.length,
      },
    };
  });
}

/** The words of a config line, each quoted where a command would quote it (see operationParts). */
export function wordParts(words: string[]): CommandPart[] {
  return operationParts({ op: "set", path: words }).slice(1);
}

/** Words as a command writes them, a long one shortened to its start and end (the whole of it is not wanted here). */
export function shortText(words: string[]): string {
  return wordParts(words).map((part) => (part.cut ? `${part.cut.start}…${part.cut.end}` : part.text)).join(" ");
}

/** A config path as it is written in a command: each name quoted where a command would quote it. */
export function pathText(path: string[]): string {
  return path.map(writtenWord).join(" ");
}

/** The operation as the CLI command it stands for, nothing left out. */
export function operationText(operation: PendingOperation): string {
  return [operation.op, ...operation.path.map(writtenWord)].join(" ");
}

/**
 * Whether a change is listed with its commands showing: what the user chose
 * for it, and a change with few commands until then. A change that cannot be
 * read has a note in their place, which always shows.
 */
export function showsCommands(change: PendingChange, chosen: ReadonlyMap<string, boolean>): boolean {
  return change.operations === null || (chosen.get(change.id) ?? change.operations.length <= FEW_COMMANDS);
}

/** The pending changes a failed commit's report points at: the one its error is about, and those that collide. */
export function pointedAt(result: CommitPendingResponse): string[] {
  const ids = result.conflicts.map((conflict) => conflict.change_id);
  return [...new Set(result.change_id ? [result.change_id, ...ids] : ids)];
}

/**
 * What is left to show of a commit that did not go through, once the list
 * was fetched again. Nothing when a change is listed that was not there
 * when it failed: its collisions were never reported, and "commit anyway"
 * would send it too. Nothing when a listed change holds other operations than
 * it did (a later save of its author cut it down): what collided may be gone
 * from it. Nothing either when a change left the list that this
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
  const known = new Map(before.map((change) => [change.id, change]));
  const listed = new Set(now.map((change) => change.id));
  if (now.length === 0 || now.some((change) => !known.has(change.id))) {
    return null;
  }
  // A change cut down since by a later save: what collided may be gone from it.
  if (now.some((change) => {
    const was = known.get(change.id);
    return was !== undefined && !sameOperations(was, change);
  })) {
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

/**
 * Whether two changes with the same id hold the same operations. A later save of its author can
 * cut a change down in place: it keeps its id and loses operations.
 */
function sameOperations(one: PendingChange, other: PendingChange): boolean {
  return JSON.stringify(one.operations) === JSON.stringify(other.operations);
}

/** Whether two fetched lists hold the same changes (by id, in order) with the same operations. */
export function sameChanges(one: PendingChange[], other: PendingChange[]): boolean {
  return one.length === other.length
    && one.every((change, index) => change.id === other[index].id && sameOperations(change, other[index]));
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

/**
 * The collisions of a failed commit as the lines to show: each path with its
 * reason once, in the order reported. Every command of a change that collides
 * at one place reports that place again.
 */
export function conflictLines(conflicts: PendingConflict[]): Pick<PendingConflict, "path" | "reason">[] {
  const seen = new Set<string>();
  return conflicts.filter((conflict) => {
    const line = JSON.stringify([conflict.path, conflict.reason]);
    return !seen.has(line) && Boolean(seen.add(line));
  });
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

/** What a line of the review is, as a message key (read out beside the line's colour). */
export type DiffStatusKey = "diffAdded" | "diffRemoved" | "diffChanged";

export function diffStatusKey(status: PendingDiffLine["status"]): DiffStatusKey | null {
  switch (status) {
    case "added":
      return "diffAdded";
    case "removed":
      return "diffRemoved";
    case "changed":
      return "diffChanged";
    default:
      return null;
  }
}

/**
 * What a changed leaf held before, when it can be told from what it holds now: its old value.
 * Null for any other line, and when both values come masked (a secret changed: the line says
 * that, not what it was).
 */
export function diffOldValue(line: PendingDiffLine): string[] | null {
  const old = line.old_words;
  if (line.status !== "changed" || !old || old.length === 0) {
    return null;
  }
  const before = old.slice(-1);
  return before[0] === MASK && line.words[line.words.length - 1] === MASK ? null : before;
}

/** Whether the review compared any change: not when there is none, or every one was left out. */
export function diffCompared(diff: PendingDiff): boolean {
  const left = new Set(diff.left_out);
  return diff.changes.some((change) => !left.has(change.id));
}

/**
 * A React key for each line of the review, from what the line is rather than where it is (so a
 * line that moves after a refetch keeps its state, such as a long value shown whole): its depth,
 * status and words, and a count when the same line comes again.
 */
export function diffLineKeys(lines: PendingDiffLine[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const key = JSON.stringify([line.depth, line.status, line.words, line.more]);
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return count === 0 ? key : `${key}#${count}`;
  });
}

/**
 * Who made the pending changes behind a line: each author once, in the order of the changes.
 * A change the review does not list (it can only be one the caller may not see) names nobody.
 */
export function diffAuthors(line: PendingDiffLine, diff: PendingDiff): AuthorLabel[] {
  const byId = new Map(diff.changes.map((change) => [change.id, change.author]));
  const seen = new Set<string>();
  const labels: AuthorLabel[] = [];
  for (const id of line.changes) {
    const author = byId.get(id);
    if (!author) {
      continue;
    }
    const label = authorLabel(author);
    const key = JSON.stringify(label);
    if (!seen.has(key)) {
      seen.add(key);
      labels.push(label);
    }
  }
  return labels;
}
