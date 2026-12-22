import { saveIssue, type SaveIssue } from "../save-issue";
import { quoteIn } from "./config-value";
import { utf8Length } from "./utf8-length";

export type DescriptionProblemKey = "descriptionQuote" | "descriptionTooLong" | "descriptionMultiline";

/**
 * A `description` the lab refuses, or null: no config value takes a quote (`{character}`), the
 * value is one line, and its `.{0,N}` limit counts UTF-8 bytes (`{max}`).
 */
export function descriptionIssue(description: string, max: number): SaveIssue<DescriptionProblemKey> | null {
  const quote = quoteIn(description);
  if (quote) return saveIssue("descriptionQuote", { character: quote });
  if (/[\r\n]/.test(description)) return saveIssue("descriptionMultiline");
  return utf8Length(description) > max ? saveIssue("descriptionTooLong", { max }) : null;
}
