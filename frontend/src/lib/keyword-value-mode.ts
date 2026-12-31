/**
 * The items of a keyword-or-value Select: `UNSET_ITEM`, one per keyword of the leaf, and
 * `CUSTOM_ITEM` for a typed value. A keyword's item is prefixed, as a keyword may be `none`.
 */
export const UNSET_ITEM = "none";
export const CUSTOM_ITEM = "custom";

export function keywordItem(keyword: string): string {
  return `keyword:${keyword}`;
}

/**
 * The form value while the custom item is picked and nothing is typed. It is not empty, so it never
 * reads as unset (which a save deletes), and no leaf takes it, so every save check refuses it with
 * the leaf's own message. NUL cannot be typed, and `trim()` keeps it.
 */
export const CUSTOM_UNTYPED = "\0";

/** The form value for the text of the custom input: a blank one is `CUSTOM_UNTYPED`. */
export function customValue(text: string): string {
  return text.trim() ? text : CUSTOM_UNTYPED;
}

/** The item a form value shows, for a leaf that takes one of `keywords` or a typed value. */
export function itemOfValue(value: string, keywords: readonly string[]): string {
  const v = value.trim();
  if (!v) return UNSET_ITEM;
  return keywords.includes(v) ? keywordItem(v) : CUSTOM_ITEM;
}

/** The form value a picked item sets. */
export function valueOfItem(item: string, keywords: readonly string[]): string {
  if (item === CUSTOM_ITEM) return CUSTOM_UNTYPED;
  return keywords.find((keyword) => keywordItem(keyword) === item) ?? "";
}
