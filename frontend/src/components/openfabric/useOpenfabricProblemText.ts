"use client";

import { useTranslations } from "next-intl";
import type { OpenfabricFormProblemKey, OpenfabricProblem } from "@/lib/api/openfabric-save-ops";
import { isFieldRange } from "@/lib/save-issue";
import { isSecretMaskProblem } from "@/lib/save-ops";

/** The text of a failed OpenFabric save check. */
export function useOpenfabricProblemText(): (problem: OpenfabricProblem<OpenfabricFormProblemKey>) => string {
  const t = useTranslations("openfabric");
  const tc = useTranslations("common");
  const rangeLabels = {
    fabricTierRange: t("shared.fabricTier"),
    lspGenIntervalRange: t("domainModal.lspGenInterval"),
    lspRefreshIntervalRange: t("domainModal.lspRefreshInterval"),
    maxLspLifetimeRange: t("domainModal.maxLspLifetime"),
    spfIntervalRange: t("domainModal.spfInterval"),
    csnpIntervalRange: t("interfaceModal.csnpInterval"),
    helloIntervalRange: t("interfaceModal.helloInterval"),
    helloMultiplierRange: t("interfaceModal.helloMultiplier"),
    psnpIntervalRange: t("interfaceModal.psnpInterval"),
    metricRange: t("shared.metric"),
  };
  return ({ problem, params }) => {
    if (isSecretMaskProblem(problem)) return tc(problem, { field: tc("password") });
    return isFieldRange(rangeLabels, problem)
      ? tc("rangeError", { field: rangeLabels[problem], ...params })
      : t(`validation.${problem}`, params);
  };
}
