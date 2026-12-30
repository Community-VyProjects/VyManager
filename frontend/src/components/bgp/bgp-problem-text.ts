import type { useTranslations } from "next-intl";
import type { BgpSaveProblem } from "@/lib/api/bgp-save-ops";

type BgpT = ReturnType<typeof useTranslations<"bgp">>;
type BgpKey = Parameters<BgpT>[0];
type CommonT = ReturnType<typeof useTranslations<"common">>;

/** The label of a BGP field: a `bgp` message, or the shared `common` one for the port. */
export type BgpLabelKey = BgpKey | "port";

/** A save check result of any BGP form. */
export type BgpProblem = BgpSaveProblem<BgpKey | "rangeError", BgpLabelKey>;

export function bgpLabel(t: BgpT, tc: CommonT, key: BgpLabelKey): string {
  return key === "port" ? tc("port") : t(key);
}

/**
 * The text of a save check result: its message with the field label filled in
 * and each list joined with the catalog separator.
 */
export function bgpProblemText(t: BgpT, tc: CommonT, problem: BgpProblem): string {
  const values: Record<string, string | number> = { ...problem.values };
  if (problem.fieldKey) values.field = bgpLabel(t, tc, problem.fieldKey);
  for (const [name, list] of Object.entries(problem.lists ?? {})) values[name] = list.join(t("listSeparator"));
  if (problem.key !== "rangeError") return t(problem.key, values);
  // A field of one address family is or card is named with it.
  const error = tc("rangeError", values);
  const name = problem.sectionKey ? bgpLabel(t, tc, problem.sectionKey) : values.afi;
  return name === undefined ? error : tc("rowError", { name, error });
}
