import { pimProblemArgs } from "@/lib/api/pim-save-ops";
import type { NhrpProblem } from "@/lib/api/nhrp-save-ops";

/** Values for a `validation.*` message; the served keyword list is joined with the catalog separator. */
export function nhrpProblemArgs(
  problem: Omit<NhrpProblem, "key">,
  separator: string,
): { min: string; max: string; value: string; keywords: string } {
  return {
    ...pimProblemArgs(problem),
    value: problem.value ?? "",
    keywords: (problem.keywords ?? []).join(separator),
  };
}
