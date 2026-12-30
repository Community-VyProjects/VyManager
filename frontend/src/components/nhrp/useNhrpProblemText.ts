"use client";

import { useTranslations } from "next-intl";
import type { NhrpProblem } from "@/lib/api/nhrp-save-ops";
import { isFieldRange } from "@/lib/save-issue";
import { isSecretMaskProblem, type SecretMaskProblem } from "@/lib/save-ops";
import { nhrpProblemArgs } from "./nhrp-form";

/** The text of a failed NHRP save check. */
export function useNhrpProblemText(): (problem: NhrpProblem<NhrpProblem["key"] | SecretMaskProblem>) => string {
  const t = useTranslations("nhrp");
  const tc = useTranslations("common");
  const rangeLabels = {
    holdingTimeRange: t("shared.holdingTime"),
    mtuRange: t("shared.mtu"),
    networkIdRange: t("shared.networkId"),
  };
  return (problem) => {
    if (isSecretMaskProblem(problem.key)) return tc(problem.key, { field: t("shared.passPhrase") });
    if (problem.key === "holdingTimeInvalid") return tc("wholeNumber", { field: rangeLabels.holdingTimeRange });
    const params = nhrpProblemArgs(problem, t("listSeparator"));
    return isFieldRange(rangeLabels, problem.key)
      ? tc("rangeError", { field: rangeLabels[problem.key], ...params })
      : t(`validation.${problem.key}`, params);
  };
}
