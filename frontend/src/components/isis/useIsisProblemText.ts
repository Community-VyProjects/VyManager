"use client";

import { useTranslations } from "next-intl";
import type { IsisLabel, IsisProblem } from "@/lib/api/isis-save-ops";
import { isSecretMaskProblem } from "@/lib/save-ops";

/** Message key of the label each save check names. */
const LABEL_KEYS = {
  metric: "fields.metric",
  helloInterval: "interfaceModal.helloInterval",
  helloMultiplier: "interfaceModal.helloMultiplier",
  priority: "interfaceModal.priorityDr",
  psnpInterval: "interfaceModal.psnpInterval",
  ldpSyncHolddown: "fields.ldpSyncHolddown",
  lspMtu: "advanced.lspMtu",
  lspGenInterval: "advanced.lspGenInterval",
  lspRefreshInterval: "advanced.lspRefreshInterval",
  maxLspLifetime: "advanced.maxLspLifetime",
  spfInterval: "advanced.spfInterval",
  initDelay: "advanced.initDelay",
  shortDelay: "advanced.shortDelay",
  longDelay: "advanced.longDelay",
  holddown: "advanced.holddown",
  timeToLearn: "advanced.timeToLearn",
  globalBlock: "segmentRouting.globalBlock",
  localBlock: "segmentRouting.localBlock",
  globalBlockLow: "advanced.srgbLow",
  globalBlockHigh: "advanced.srgbHigh",
  localBlockLow: "advanced.srlbLow",
  localBlockHigh: "advanced.srlbHigh",
  maximumLabelDepth: "segmentRouting.maximumLabelDepth",
  prefixIndex: "segmentRouting.indexValue",
  prefixAbsolute: "segmentRouting.absoluteValue",
  nodeMsd: "segmentRouting.nodeMsd",
  remoteLfaMaxMetric: "interfaceModal.maxMetric",
  tiebreakerIndex: "advanced.index",
  areaPassword: "password.area",
  domainPassword: "password.domain",
  interfaceMd5Password: "password.md5",
  interfacePlaintextPassword: "password.plaintext",
} as const satisfies Record<IsisLabel, string>;

/** Turns a save-check result into its translated message. */
export function useIsisProblemText(): (problem: IsisProblem) => string {
  const t = useTranslations("isis");
  const tc = useTranslations("common");
  return (issue) => {
    if (issue.problem === "capabilitiesMissing") return tc("capabilitiesMissing");
    const label = issue.label ? t(LABEL_KEYS[issue.label]) : "";
    if (isSecretMaskProblem(issue.problem)) return tc(issue.problem, { field: label });
    if (issue.problem === "range" || issue.problem === "rowRange") {
      const error = tc("rangeError", { field: label, min: issue.params.min ?? 0, max: issue.params.max ?? 0 });
      return issue.params.name ? tc("rowError", { name: issue.params.name, error }) : error;
    }
    return t(`errors.${issue.problem}`, {
      label,
      name: issue.params.name ?? "",
      level: issue.params.level ?? "",
      min: issue.params.min ?? 0,
      max: issue.params.max ?? 0,
    });
  };
}
