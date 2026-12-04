/**
 * Adds the value still in a list's text field (typed but not yet added with
 * "+" or Enter) to the list. Returns the same array when there is nothing to
 * add, so callers can tell whether the field was used.
 */
export function withPendingEntry(list: string[], input: string): string[] {
  const value = input.trim();
  return value && !list.includes(value) ? [...list, value] : list;
}
