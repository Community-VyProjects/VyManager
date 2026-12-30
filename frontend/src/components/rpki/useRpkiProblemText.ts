"use client";

import { useTranslations } from "next-intl";
import type { RpkiProblem, RpkiRangeKey, RpkiTimerKey } from "@/lib/api/rpki-save-ops";

/** Label key of each timer input, shared with its range message. */
export const RPKI_TIMER_LABELS = {
  expire_interval: "settings.expireIntervalSeconds",
  polling_period: "settings.pollingPeriodSeconds",
  retry_interval: "settings.retryIntervalSeconds",
} as const satisfies Record<RpkiTimerKey, string>;

/** Translated text for an RPKI save-check problem (cache dialog and timers card). */
export function useRpkiProblemText(): (problem: RpkiProblem) => string {
  const t = useTranslations("rpki");
  const tc = useTranslations("common");
  const labels: Record<RpkiRangeKey, string> = {
    expire_interval: t(RPKI_TIMER_LABELS.expire_interval),
    polling_period: t(RPKI_TIMER_LABELS.polling_period),
    retry_interval: t(RPKI_TIMER_LABELS.retry_interval),
    port: tc("port"),
    preference: t("servers.preference"),
  };
  return (issue) => {
    switch (issue.problem) {
      case "range":
        return tc("rangeError", { field: labels[issue.field], min: String(issue.params.min), max: String(issue.params.max) });
      case "numberInvalid":
        return tc("wholeNumber", { field: labels[issue.field] });
      case "addressExists":
      case "preferenceTaken":
        return t(`validation.${issue.problem}`, { name: issue.params.name });
      default:
        return t(`validation.${issue.problem}`);
    }
  };
}
