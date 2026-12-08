// List helpers shared by the system settings cards and dialogs, kept free of React
// so they can be unit-tested (settings-lists.test.ts).

/**
 * Fold a typed-but-not-added value into the list. A blank draft, or one
 * already in the list, leaves the list as is.
 */
export function listWithDraft(items: string[], draft: string): string[] {
  const text = draft.trim();
  return text && !items.includes(text) ? [...items, text] : items;
}
