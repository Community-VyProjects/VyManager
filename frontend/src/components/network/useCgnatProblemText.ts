"use client";

import { useTranslations } from "next-intl";
import type { CGNATProblem } from "@/lib/api/cgnat-save-ops";

/** The text of a failed CGNAT save check. */
export function useCgnatProblemText(): (problem: CGNATProblem) => string {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  return ({ problem, params }) =>
    problem === "perUserLimitInvalid"
      ? tc("rangeError", { field: t("cgnat.perUserPortLimit"), ...params })
      : t(`cgnat.problems.${problem}`, params);
}
