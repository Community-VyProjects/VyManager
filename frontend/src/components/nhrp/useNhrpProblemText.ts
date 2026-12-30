"use client";

import { useTranslations } from "next-intl";
import type { NhrpProblem } from "@/lib/api/nhrp-save-ops";
import { isFieldRange } from "@/lib/save-issue";
import { isSecretMaskProblem, type SecretMaskProblem } from "@/lib/save-ops";

/** The text of a failed NHRP save check. */
export function useNhrpProblemText(): (problem: NhrpProblem<NhrpProblem["problem"] | SecretMaskProblem>) => string {
  const t = useTranslations("nhrp");
  const tc = useTranslations("common");
  const rangeLabels = {
    holdingTimeRange: t("shared.holdingTime"),
    mtuRange: t("shared.mtu"),
    networkIdRange: t("shared.networkId"),
  };
  return ({ problem, params, lists }) => {
    if (isSecretMaskProblem(problem)) return tc(problem, { field: t("shared.passPhrase") });
    if (problem === "holdingTimeInvalid") return tc("wholeNumber", { field: rangeLabels.holdingTimeRange });
    return isFieldRange(rangeLabels, problem)
      ? tc("rangeError", { field: rangeLabels[problem], ...params })
      : t(`validation.${problem}`, { ...params, keywords: (lists?.keywords ?? []).join(t("listSeparator")) });
  };
}
