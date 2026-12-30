"use client";

import { useTranslations } from "next-intl";
import type { CatalogProblem } from "./dhcp-catalog";

/** The translated text of what `catalogProblem` or `leafValueProblem` found. */
export function useCatalogProblemText(): (problem: CatalogProblem) => string {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  return (problem) => {
    if (problem.key === "catalog.routeIncomplete") return t(problem.key);
    if (problem.key === "catalog.routeTwice") return t(problem.key, { value: problem.value });
    const field = t(`catalog.labels.${problem.token}`);
    if (problem.key === "rangeError") return tc(problem.key, { field, min: problem.min, max: problem.max });
    return t(problem.key, { field, value: problem.value });
  };
}
