import type { NhrpProblem } from "@/lib/api/nhrp-save-ops";

/** Values for a `validation.*` message; the served keyword list is joined with the catalog separator. */
export function nhrpProblemArgs(
  problem: NhrpProblem,
  separator: string,
): { min: string; max: string; value: string; keywords: string } {
  return {
    min: String(problem.min ?? ""),
    max: String(problem.max ?? ""),
    value: problem.value ?? "",
    keywords: (problem.keywords ?? []).join(separator),
  };
}
