import type { useTranslations } from "next-intl";
import type { BgpSaveProblem } from "@/lib/api/bgp-save-ops";

type BgpT = ReturnType<typeof useTranslations<"bgp">>;
type BgpKey = Parameters<BgpT>[0];

/**
 * The text of a save check result: its message with the field label filled in
 * and each list joined with the catalog separator.
 */
export function bgpProblemText(t: BgpT, problem: BgpSaveProblem<BgpKey, BgpKey>): string {
  const values: Record<string, string | number> = { ...problem.values };
  if (problem.fieldKey) values.field = t(problem.fieldKey);
  for (const [name, list] of Object.entries(problem.lists ?? {})) values[name] = list.join(t("listSeparator"));
  return t(problem.key, values);
}
