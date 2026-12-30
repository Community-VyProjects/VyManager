"use client";

import { useTranslations } from "next-intl";
import { pimProblemArgs } from "@/lib/api/pim-save-ops";
import type { Pim6Problem } from "@/lib/api/pim6-save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** The text of a failed PIMv6 save check. */
export function usePim6ProblemText(): (problem: Pim6Problem) => string {
  const t = useTranslations("pim6");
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
  /** Fields of the MLD tab, whose own labels do not name it. */
  const mldLabels = {
    mldIntervalRange: t("interfaceModal.queryInterval"),
    lastMemberQueryCountRange: t("interfaceModal.lastMemberQueryCount"),
  };
  return (problem) => {
    const params = pimProblemArgs(problem);
    if (isFieldRange(mldLabels, problem.key)) {
      const error = tc("rangeError", { field: mldLabels[problem.key], ...params });
      return tc("rowError", { name: "MLD", error });
    }
    return isFieldRange(rangeLabels, problem.key)
      ? tc("rangeError", { field: rangeLabels[problem.key], ...params })
      : t(`validation.${problem.key}`, params);
  };
}
