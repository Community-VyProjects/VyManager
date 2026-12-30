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
  };
  /** Fields of the IGMP card and tab, whose own labels do not name it. */
  const igmpLabels = {
    watermarkRange: t("content.watermarkWarning"),
    queryIntervalRange: t("interfaceModal.queryInterval"),
    queryMaxResponseRange: t("interfaceModal.queryMaxResponseTime"),
  };
  return (problem) => {
    const params = pimProblemArgs(problem);
    if (isFieldRange(igmpLabels, problem.key)) {
      const error = tc("rangeError", { field: igmpLabels[problem.key], ...params });
      return tc("rowError", { name: "IGMP", error });
    }
    return isFieldRange(rangeLabels, problem.key)
      ? tc("rangeError", { field: rangeLabels[problem.key], ...params })
      : t(`validation.${problem.key}`, params);
  };
}
