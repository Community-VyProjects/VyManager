"use client";

import { useTranslations } from "next-intl";
import type { CGNATProblem } from "@/lib/api/cgnat-save-ops";

/** The text of a failed CGNAT save check. */
export function useCgnatProblemText(): (problem: CGNATProblem) => string {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  return ({ key, values }) =>
    key === "perUserLimitInvalid"
      ? tc("rangeError", { field: t("cgnat.perUserPortLimit"), ...values })
      : t(`cgnat.problems.${key}`, values);
}
