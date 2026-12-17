/** What a keyword-or-value Select shows: unset, the leaf's keyword, or a typed value. */
export type KeywordValueMode = "none" | "keyword" | "custom";

/** The mode a stored value reads as, for a leaf that takes `keyword` or a typed value. */
export function keywordValueMode(value: string, keyword: string): KeywordValueMode {
  const v = value.trim();
  if (!v) return "none";
  return v === keyword ? "keyword" : "custom";
}
