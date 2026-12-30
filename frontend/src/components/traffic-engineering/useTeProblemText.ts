"use client";

import { useTranslations } from "next-intl";
import type { TeProblem, TeRangeKey } from "@/lib/api/traffic-engineering-save-ops";

/** Label key of each numeric leaf, shared by the inputs and the range message. */
export const TE_NUMBER_LABELS = {
  bit_position: "groups.bitPosition",
  max_bandwidth: "interfaces.maxBw",
  max_reservable_bandwidth: "interfaces.maxReservBw",
  metric: "interfaces.metric",
} as const satisfies Record<TeRangeKey, string>;

/** Translated text for a Traffic Engineering save-check problem (group and interface dialogs). */
export function useTeProblemText(): (problem: TeProblem) => string {
  const t = useTranslations("trafficEngineering");
  const tc = useTranslations("common");
  return (issue) => {
    switch (issue.problem) {
      case "range":
        return tc("rangeError", { field: t(TE_NUMBER_LABELS[issue.field]), min: String(issue.params.min), max: String(issue.params.max) });
      case "numberInvalid":
        return tc("wholeNumber", { field: t(TE_NUMBER_LABELS[issue.field]) });
      case "groupExists":
      case "bitTaken":
      case "interfaceExists":
        return t(`validation.${issue.problem}`, { name: issue.params.name });
      default:
        return t(`validation.${issue.problem}`);
    }
  };
}
