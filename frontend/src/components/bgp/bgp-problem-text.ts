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
export function bgpProblemText(t: BgpT, tc: CommonT, issue: BgpProblem): string {
  const values: Record<string, string | number> = { ...issue.params };
  if (issue.fieldKey) values.field = bgpLabel(t, tc, issue.fieldKey);
  for (const [name, list] of Object.entries(issue.lists ?? {})) values[name] = list.join(t("listSeparator"));
  if (issue.problem !== "rangeError") return t(issue.problem, values);
  // A field of one address family or card is named with it.
  const error = tc("rangeError", values);
  const name = issue.sectionKey ? bgpLabel(t, tc, issue.sectionKey) : values.afi;
  return name === undefined ? error : tc("rowError", { name, error });
}
