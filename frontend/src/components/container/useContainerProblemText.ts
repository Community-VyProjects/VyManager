"use client";

import { useTranslations } from "next-intl";
import type { ContainerProblem, NetworkProblem } from "@/lib/api/container-save-ops";
import { isFieldRange } from "@/lib/save-issue";
import { isDescriptionProblem } from "@/lib/validators/description";
import { SECTION_LABEL_KEYS } from "./container-form";

/** The text of a failed container save check. */
export function useContainerProblemText(): (problem: ContainerProblem) => string {
  const t = useTranslations("containers");
  const tc = useTranslations("common");
  const rangeLabels = {
    memoryRange: t("modal.memory"),
    sharedMemoryRange: t("modal.sharedMemory"),
    uidRange: t("modal.uid"),
    gidRange: t("modal.gid"),
    stopTimeoutRange: t("modal.stopTimeout"),
  };
  /** Fields of the Health Check section, whose own labels do not name it. */
  const healthLabels = {
    healthIntervalRange: t("modal.healthIntervalCustom"),
    healthRetryRange: t("modal.healthRetry"),
    healthTimeoutRange: t("modal.healthTimeout"),
  };
  return ({ key, values, section }) => {
    if (isDescriptionProblem(key)) return tc(key, values);
    if (isFieldRange(rangeLabels, key)) return tc("rangeError", { field: rangeLabels[key], ...values });
    if (isFieldRange(healthLabels, key)) {
      return tc("rowError", { name: t("modal.healthCheck"), error: tc("rangeError", { field: healthLabels[key], ...values }) });
    }
    return t(`problems.${key}`, { ...values, section: section ? t(SECTION_LABEL_KEYS[section]) : "" });
  };
}

/** The text of a failed container network save check. */
export function useNetworkProblemText(): (problem: NetworkProblem) => string {
  const t = useTranslations("containerResources");
  const tc = useTranslations("common");
  return ({ key, values }) => {
    if (isDescriptionProblem(key)) return tc(key, values);
    return key === "mtuRange" ? tc("rangeError", { field: "MTU", ...values }) : t(`networkProblems.${key}`, values);
  };
}
