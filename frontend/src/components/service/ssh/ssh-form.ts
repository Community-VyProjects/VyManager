"use client";

import { useTranslations } from "next-intl";
import type { SSHProblem } from "@/lib/api/ssh-save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** The translated text of an SSH save check. */
export function useSSHProblemMessage(): (problem: SSHProblem) => string {
  const t = useTranslations("ssh");
  const tc = useTranslations("common");
  const rangeLabels = {
    keepaliveRange: t("connection.keepaliveInterval"),
    blockTimeRange: t("protection.blockTimeSeconds"),
    detectTimeRange: t("protection.detectTimeSeconds"),
    thresholdRange: t("content.threshold"),
  };
  /** Fields of the rekey limits, whose own labels do not name them. */
  const rekeyLabels = {
    rekeyDataRange: t("connection.dataMb"),
    rekeyTimeRange: t("connection.timeMinutes"),
  };
  return (problem) => {
    if (!("values" in problem)) return t(`problem.${problem.key}`);
    const { key, values } = problem;
    if (isFieldRange(rangeLabels, key)) return tc("rangeError", { field: rangeLabels[key], ...values });
    if (isFieldRange(rekeyLabels, key)) {
      return tc("rowError", { name: t("connection.rekeyLimits"), error: tc("rangeError", { field: rekeyLabels[key], ...values }) });
    }
    return t(`problem.${key}`, values);
  };
}
