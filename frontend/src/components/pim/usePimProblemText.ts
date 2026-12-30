"use client";

import { useTranslations } from "next-intl";
import { pimProblemArgs, type PimProblem } from "@/lib/api/pim-save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** The text of a failed PIM save check. */
export function usePimProblemText(): (problem: PimProblem) => string {
  const t = useTranslations("pim");
  const tc = useTranslations("common");
  const rangeLabels = {
    packetsRange: t("content.packets"),
    drPriorityRange: t("interfaceModal.drPriority"),
    helloRange: t("interfaceModal.helloInterval"),
    joinPruneRange: t("content.joinPruneInterval"),
    keepAliveRange: t("content.keepAliveTimer"),
    registerSuppressRange: t("content.registerSuppressTime"),
    rpKeepAliveRange: t("content.rpKeepAliveTimer"),
    watermarkRange: t("content.watermarkWarning"),
    queryIntervalRange: t("interfaceModal.queryInterval"),
    queryMaxResponseRange: t("interfaceModal.queryMaxResponseTime"),
  };
  return (problem) => {
    const params = pimProblemArgs(problem);
    return isFieldRange(rangeLabels, problem.key)
      ? tc("rangeError", { field: rangeLabels[problem.key], ...params })
      : t(`validation.${problem.key}`, params);
  };
}
