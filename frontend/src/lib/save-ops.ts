import { wholeText } from "./validators/number-range";

/**
 * The helpers every save-ops file builds its batch from: one normalizer for typed text, and one
 * function per kind of leaf that pushes the op an edit needs (none when nothing changed).
 */

/** A form value before it is normalized. */
export type Scalar = string | number | null | undefined;

/** A batch operation; every feature's operation list takes it. */
export interface SaveOp {
  op: string;
  value?: string | null;
}

/**
 * The arguments that come before a leaf's own value: the tag it sits under, or several of them.
 * Undefined, null and an empty list mean none.
 */
export type Target = string | readonly string[] | null | undefined;

/** A value as the save check and the emit read it: trimmed, and "" when unset. */
export function text(value: Scalar): string {
  return value == null ? "" : String(value).trim();
}

/** A stored value as a form loads it: untrimmed, and "" when unset. */
export function rawText(value: string | null | undefined): string {
  return value ?? "";
}

/** A stored list as a form loads it: a copy, and empty when unset. */
export function rawList(values: readonly string[] | null | undefined): string[] {
  return [...(values ?? [])];
}

/** The text of a leaf that takes a leading `!` (inversion): a bare `!` is nothing. */
export function invertibleText(value: Scalar): string {
  const trimmed = text(value);
  return trimmed === "!" ? "" : trimmed;
}

/** `text` with a blank as null: an unset leaf. */
export function textOrNull(value: Scalar): string | null {
  return text(value) || null;
}

/** The trimmed, non-blank values of a list, repeats kept: what a duplicate check reads. */
export function texts(values: Iterable<Scalar> | null | undefined): string[] {
  return Array.from(values ?? [], text).filter(Boolean);
}

const sameText = (value: string): string => value;

/**
 * The values of a `multi:` leaf: trimmed, blanks dropped, and one per `key`, the compare key of a
 * list whose values have more than one spelling (an IPv6 address). The first spelling is kept.
 * A form's list is read without a key: the device can hold two spellings, and `multi` has to see both.
 */
export function textList(values: Iterable<Scalar> | null | undefined, key: (value: string) => string = sameText): string[] {
  const out = new Map<string, string>();
  for (const value of texts(values)) if (!out.has(key(value))) out.set(key(value), value);
  return [...out.values()];
}

/** The values an edit adds to a list, which a save check reads: another spelling of a stored value is not new. */
export function addedValues(
  before: Iterable<Scalar> | null | undefined, after: Iterable<Scalar> | null | undefined, key: (value: string) => string = sameText,
): string[] {
  const stored = new Set(texts(before).map(key));
  return textList(after, key).filter((value) => !stored.has(key(value)));
}

/** The value an edit gives a leaf, which a save check reads; null when the leaf is unchanged or cleared. */
export function changedValue(before: Scalar, after: Scalar): string | null {
  const value = text(after);
  return value && value !== text(before) ? value : null;
}

/**
 * A value only some choices take (a mode, a type): the draft's while its field is shown, `empty` once
 * the edit left the choice that takes it, and the stored one when the stored choice never took it.
 */
export function whileShown<T>(shown: boolean, wasShown: boolean, draft: T, stored: T, empty: T): T {
  if (shown) return draft;
  return wasShown ? empty : stored;
}

/** The first value a list repeats (blanks do not count), compared by `key`; null when each is listed once. */
export function firstDuplicate(values: Iterable<Scalar>, key: (value: string) => string = sameText): string | null {
  const seen = new Set<string>();
  for (const value of texts(values)) {
    if (seen.has(key(value))) return value;
    seen.add(key(value));
  }
  return null;
}

/** Rows by the trimmed text of their key. */
export function byKey<T>(items: Iterable<T>, key: (item: T) => Scalar): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) map.set(text(key(item)), item);
  return map;
}

/**
 * One batch operation. Its arguments are packed into the value with the separator the feature's
 * batch route splits on.
 */
export function op(name: string, args?: Target, separator = ","): { op: string; value?: string } {
  if (args == null) return { op: name };
  if (typeof args === "string") return { op: name, value: args };
  return args.length === 0 ? { op: name } : { op: name, value: args.join(separator) };
}

function under(target: Target, value: string): string[] {
  if (target == null) return [value];
  return typeof target === "string" ? [target, value] : [...target, value];
}

/** A single-value leaf: set when it changed (a set replaces the value), deleted when it was cleared. */
export function leaf(
  ops: SaveOp[], setOp: string, deleteOp: string, before: Scalar, after: Scalar, target?: Target, separator?: string,
): void {
  rawLeaf(ops, setOp, deleteOp, text(before), text(after), target, separator);
}

/** `leaf` for a value whose outer spaces count, such as a banner: compared and sent as typed. Only spaces is cleared. */
export function rawLeaf(
  ops: SaveOp[], setOp: string, deleteOp: string, before: string | null | undefined, after: string | null | undefined,
  target?: Target, separator?: string,
): void {
  const was = text(before) ? before : null;
  const now = text(after) ? after : null;
  if (was === now) return;
  ops.push(now ? op(setOp, under(target, now), separator) : op(deleteOp, target, separator));
}

/**
 * `leaf` for a whole-number leaf: both sides are read through `wholeText`, so a padded number equal to
 * the stored one is no change and a new one is sent without its padding. Never for a text leaf
 * (a name or key `007` stays `007`).
 */
export function wholeLeaf(
  ops: SaveOp[], setOp: string, deleteOp: string, before: Scalar, after: Scalar, target?: Target, separator?: string,
): void {
  leaf(ops, setOp, deleteOp, wholeText(before), wholeText(after), target, separator);
}

/** What a config response returns in place of a stored secret. No op ever sends it back. */
export const MASKED_SECRET = "***";

/** A secret as the save checks and the emit read it: as typed (its outer spaces count), and "" when blank. */
export function secretText(value: string | null | undefined): string {
  return value && text(value) ? value : "";
}

/** Whether a secret field holds nothing but the mask, which is never sent. */
export function isSecretMask(typed: string | null | undefined): boolean {
  return text(typed) === MASKED_SECRET;
}

/** The mask where a new secret belongs; both are keys of the `common` messages and take the field's label. */
export type SecretMaskProblem = "secretIsMask" | "secretContainsMask";

export function isSecretMaskProblem(problem: string): problem is SecretMaskProblem {
  return problem === "secretIsMask" || problem === "secretContainsMask";
}

/**
 * Why a save refuses a typed secret rather than stripping the mask from it: the mask alone with no secret stored
 * for it to stand for, or text typed around the loaded mask. `stored` is null for a field that does not load the mask.
 * `loaded` is set for a field that still shows a mask it can no longer keep: a switched type, a renamed row.
 */
export function secretMaskProblem(
  stored: string | null | undefined, typed: string | null | undefined, loaded = !!stored,
): SecretMaskProblem | null {
  if (!stored && isSecretMask(typed)) return "secretIsMask";
  return loaded && typed !== MASKED_SECRET && typed?.includes(MASKED_SECRET) ? "secretContainsMask" : null;
}

/**
 * True while a row of a keyed list still has the key it was loaded under. Only then is its unshown secret the one
 * stored under that key: a row renamed onto another stored entry would keep the secret of that entry. `loadedKey` is
 * null for a new row.
 */
export function hasLoadedKey(key: string, loadedKey: string | null): boolean {
  return loadedKey === key;
}

/** `secretMaskProblem` of a row that loads the mask: `stored` is the secret under the `key` the row has now. */
export function rowMaskProblem(
  stored: string | null | undefined, typed: string | null | undefined, key: string, loadedKey: string | null,
): SecretMaskProblem | null {
  return secretMaskProblem(hasLoadedKey(key, loadedKey) ? stored : null, typed, loadedKey !== null);
}

/**
 * A secret loaded as the mask: the mask sends nothing, a cleared field deletes, new text is set as typed.
 * A form that reads only spaces as cleared passes `secretText`.
 */
export function secretLeaf(
  ops: SaveOp[], setOp: string, deleteOp: string, stored: string | null | undefined, typed: string | null | undefined,
  target?: Target, separator?: string,
): void {
  if (typed === stored) return;
  if (typed) requiredSecretLeaf(ops, setOp, typed, target, separator);
  else if (stored) ops.push(op(deleteOp, target, separator));
}

/** A secret the device requires, set as typed: an empty field and the mask keep the stored one. */
export function requiredSecretLeaf(
  ops: SaveOp[], setOp: string, typed: string | null | undefined, target?: Target, separator?: string,
): void {
  if (typed && !isSecretMask(typed)) ops.push(op(setOp, under(target, typed), separator));
}

/** A leaf the device requires: a change is a set, and a blank sends nothing (its delete fails the commit). */
export function requiredLeaf(ops: SaveOp[], setOp: string, before: Scalar, after: Scalar, target?: Target, separator?: string): void {
  if (text(after)) leaf(ops, setOp, "", before, after, target, separator);
}

/** A valueless leaf: set when it was turned on, deleted when it was turned off. */
export function flag(
  ops: SaveOp[], setOp: string, deleteOp: string, before: boolean | null | undefined, after: boolean | null | undefined,
  target?: Target, separator?: string,
): void {
  if (!!before !== !!after) ops.push(op(after ? setOp : deleteOp, target, separator));
}

export interface MultiOptions {
  /** Deletes the whole leaf; sent alone when the list was emptied. Without it each value is deleted. */
  clearOp?: string | null;
  /** The compare key of a value with more than one spelling. A delete names the value as stored. */
  key?: (value: string) => string;
  target?: Target;
  separator?: string;
}

/**
 * A `multi:` leaf: each removed value is deleted, then each added one is set. A value typed again in
 * another spelling is no change; of two stored spellings of one value, the one taken off is deleted.
 */
export function multi(
  ops: SaveOp[], setOp: string, deleteOp: string, before: Iterable<Scalar> | null | undefined,
  after: Iterable<Scalar> | null | undefined, { clearOp, key = sameText, target, separator }: MultiOptions = {},
): void {
  const stored = textList(before);
  const wanted = textList(after);
  if (clearOp && stored.length > 0 && wanted.length === 0) {
    ops.push(op(clearOp, target, separator));
    return;
  }
  const wantedKeys = new Set(wanted.map(key));
  const staying = new Set(stored.filter((value) => wanted.includes(value)).map(key));
  for (const value of stored) {
    if (wanted.includes(value) || (wantedKeys.has(key(value)) && !staying.has(key(value)))) staying.add(key(value));
    else ops.push(op(deleteOp, under(target, value), separator));
  }
  for (const value of textList(wanted, key)) {
    if (!staying.has(key(value))) ops.push(op(setOp, under(target, value), separator));
  }
}

/** The deletes, then the sets, each in their own order: a set after its parent's delete is not undone. */
export function deletesFirst<T extends { op: string }>(ops: readonly T[]): T[] {
  const isDelete = (operation: T) => operation.op.startsWith("delete_");
  return [...ops.filter(isDelete), ...ops.filter((operation) => !isDelete(operation))];
}
