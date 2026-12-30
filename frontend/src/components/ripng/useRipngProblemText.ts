"use client";

import { useTranslations } from "next-intl";
import { ripngProblemArgs, type RipNgProblem } from "@/lib/api/ripng-save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** The text of a failed RIPng save check. */
export function useRipngProblemText(): (problem: RipNgProblem) => string {
  const t = useTranslations("ripng");
  const tc = useTranslations("common");
  const rangeLabels = {
    metricRange: t("redistribute.metric"),
  };
  return (problem) => {
    const params = ripngProblemArgs(problem);
    return isFieldRange(rangeLabels, problem.key)
      ? tc("rangeError", { field: rangeLabels[problem.key], ...params })
      : t(`validation.${problem.key}`, params);
  };
}
