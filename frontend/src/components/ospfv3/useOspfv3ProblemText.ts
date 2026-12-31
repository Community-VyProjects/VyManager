"use client";

import { useTranslations } from "next-intl";
import type { Ospfv3Problem } from "@/lib/api/ospfv3-save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** The text of a failed OSPFv3 save check. */
export function useOspfv3ProblemText(): (problem: Ospfv3Problem) => string {
  const t = useTranslations("ospfv3");
  const tc = useTranslations("common");
  const rangeLabels = {
    referenceBandwidthRange: t("overview.referenceBandwidth"),
    metricRange: t("fields.metric"),
    gracePeriodRange: t("advanced.gracePeriod"),
    supportedGraceTimeRange: t("advanced.supportedGraceTime"),
    costRange: t("fields.cost"),
    priorityRange: t("fields.priority"),
    helloIntervalRange: t("interfaceModal.helloInterval"),
    deadIntervalRange: t("interfaceModal.deadInterval"),
    retransmitIntervalRange: t("interfaceModal.retransmitInterval"),
    transmitDelayRange: t("interfaceModal.transmitDelay"),
    ifmtuRange: t("interfaceModal.interfaceMtu"),
    instanceIdRange: t("fields.instanceId"),
  };
  return ({ problem, params }) => {
    return isFieldRange(rangeLabels, problem)
      ? tc("rangeError", { field: rangeLabels[problem], ...params })
      : t(`validation.${problem}`, params);
  };
}
