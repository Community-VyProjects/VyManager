"use client";

import { useTranslations } from "next-intl";
import { babelProblemArgs, type BabelProblem } from "@/lib/api/babel-save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** Translate a Babel save-check problem; an interface already under Babel uses the shared message. */
export function useBabelProblemText(): (problem: BabelProblem) => string {
  const t = useTranslations("babel");
  const tc = useTranslations("common");
  const rangeLabels = {
    channelRange: t("interfaceModal.channelNumber"),
    helloIntervalRange: t("interfaceModal.helloInterval"),
    updateIntervalRange: t("interfaceModal.updateInterval"),
    rxcostRange: t("interfaces.rxCost"),
    maxRttPenaltyRange: t("interfaceModal.maxRttPenalty"),
    rttDecayRange: t("interfaceModal.rttDecay"),
    rttMinRange: t("interfaceModal.rttMin"),
    rttMaxRange: t("interfaceModal.rttMax"),
    diversityFactorRange: t("parameters.diversityFactor"),
    resendDelayRange: t("parameters.resendDelay"),
    smoothingHalfLifeRange: t("parameters.smoothingHalfLife"),
  };
  return (problem) => {
    if (problem.key === "interfaceExists") return tc("alreadyConfigured", { name: problem.value ?? "" });
    const params = babelProblemArgs(problem);
    return isFieldRange(rangeLabels, problem.key)
      ? tc("rangeError", { field: rangeLabels[problem.key], ...params })
      : t(`validation.${problem.key}`, params);
  };
}
