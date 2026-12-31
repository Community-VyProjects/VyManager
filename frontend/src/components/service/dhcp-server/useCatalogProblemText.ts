"use client";

import { useTranslations } from "next-intl";
import type { CatalogProblem } from "./dhcp-catalog";

/** The translated text of what `catalogProblem` or `leafValueProblem` found. */
export function useCatalogProblemText(): (problem: CatalogProblem) => string {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  return (issue) => {
    if (!("token" in issue)) return t(issue.problem, issue.params);
    const params = { field: t(`catalog.labels.${issue.token}`), ...issue.params };
    return issue.problem === "rangeError" ? tc(issue.problem, params) : t(issue.problem, params);
  };
}
