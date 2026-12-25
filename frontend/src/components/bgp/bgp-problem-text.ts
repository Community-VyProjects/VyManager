import type { useTranslations } from "next-intl";
import type { BgpSaveProblem } from "@/lib/api/bgp-save-ops";

type BgpT = ReturnType<typeof useTranslations<"bgp">>;
type BgpKey = Parameters<BgpT>[0];

/** A save check result of any BGP form. */
export type BgpProblem = BgpSaveProblem<BgpKey, BgpKey>;

/**
 * The text of a save check result: its message with the field label filled in
 * and each list joined with the catalog separator.
 */
export function bgpProblemText(t: BgpT, problem: BgpProblem): string {
  const values: Record<string, string | number> = { ...problem.values };
  if (problem.fieldKey) values.field = t(problem.fieldKey);
  for (const [name, list] of Object.entries(problem.lists ?? {})) values[name] = list.join(t("listSeparator"));
  return t(problem.key, values);
}
