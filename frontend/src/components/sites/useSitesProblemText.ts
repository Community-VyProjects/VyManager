"use client";

import { useTranslations } from "next-intl";
import { isFieldRange } from "@/lib/save-issue";
import type { SitesFormIssue } from "./sites-form";

/** The text of a site or instance form check. */
export function useSitesProblemText(): (issue: SitesFormIssue) => string {
  const t = useTranslations("sites");
  const tc = useTranslations("common");
  const rangeLabels = {
    portRange: t("instanceModal.apiPort"),
    sshPortRange: t("instanceModal.sshPort"),
    timeoutRange: t("instanceModal.timeout"),
    commitConfirmMinutesRange: t("instanceModal.confirmWindow"),
  };
  return ({ problem, params }) =>
    isFieldRange(rangeLabels, problem)
      ? tc("rangeError", { field: rangeLabels[problem], ...params })
      : t(`validation.${problem}`, params);
}
