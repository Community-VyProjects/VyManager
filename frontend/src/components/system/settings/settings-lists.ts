// List helpers shared by the system settings cards and dialogs, kept free of React
// so they can be unit-tested (settings-lists.test.ts).

import { wholeText } from "@/lib/validators/number-range";

/**
 * The name or the value an entry list checks, compares and sends. A numeric one loses its leading
 * zeros (`07` is `7`), so a typed `07` is the stored `7`: not a second entry, and not a changed value.
 */
export function entryText(text: string, numeric: boolean): string {
  return numeric ? wholeText(text) : text.trim();
}

/**
 * Fold a typed-but-not-added value into the list. A blank draft, or one
 * already in the list, leaves the list as is.
 */
export function listWithDraft(items: string[], draft: string): string[] {
  const text = draft.trim();
  return text && !items.includes(text) ? [...items, text] : items;
}
