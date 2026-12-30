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
  return ({ problem, params, section }) => {
    if (isDescriptionProblem(problem)) return tc(problem, params);
    if (isFieldRange(rangeLabels, problem)) return tc("rangeError", { field: rangeLabels[problem], ...params });
    if (isFieldRange(healthLabels, problem)) {
      return tc("rowError", { name: t("modal.healthCheck"), error: tc("rangeError", { field: healthLabels[problem], ...params }) });
    }
    return t(`problems.${problem}`, { ...params, section: section ? t(SECTION_LABEL_KEYS[section]) : "" });
  };
}

/** The text of a failed container network save check. */
export function useNetworkProblemText(): (problem: NetworkProblem) => string {
  const t = useTranslations("containerResources");
  const tc = useTranslations("common");
  return ({ problem, params }) => {
    if (isDescriptionProblem(problem)) return tc(problem, params);
    return problem === "mtuRange" ? tc("rangeError", { field: "MTU", ...params }) : t(`networkProblems.${problem}`, params);
  };
}
