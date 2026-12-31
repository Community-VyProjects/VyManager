"use client";

import { useTranslations } from "next-intl";
import type { RipNgProblem } from "@/lib/api/ripng-save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** The text of a failed RIPng save check. */
export function useRipngProblemText(): (problem: RipNgProblem) => string {
  const t = useTranslations("ripng");
  const tc = useTranslations("common");
  const rangeLabels = {
    metricRange: t("redistribute.metric"),
  };
  return ({ problem, params }) => {
    return isFieldRange(rangeLabels, problem)
      ? tc("rangeError", { field: rangeLabels[problem], ...params })
      : t(`validation.${problem}`, params);
  };
}
