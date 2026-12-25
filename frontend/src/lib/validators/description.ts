import { saveIssue, type SaveIssue } from "../save-issue";
import { quoteIn } from "./config-value";
import { utf8Length } from "./utf8-length";

export type DescriptionProblemKey = "descriptionQuote" | "descriptionTooLong" | "descriptionMultiline";

const PROBLEM_KEYS: readonly string[] = [
  "descriptionQuote",
  "descriptionTooLong",
  "descriptionMultiline",
] satisfies DescriptionProblemKey[];

/** Whether a save check's problem came from `descriptionIssue`. */
export function isDescriptionProblem(problem: string): problem is DescriptionProblemKey {
  return PROBLEM_KEYS.includes(problem);
}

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
