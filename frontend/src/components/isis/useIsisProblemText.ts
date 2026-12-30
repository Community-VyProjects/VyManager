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
  return (problem) => {
    if (problem.key === "capabilitiesMissing") return tc("capabilitiesMissing");
    const label = problem.label ? t(LABEL_KEYS[problem.label]) : "";
    if (isSecretMaskProblem(problem.key)) return tc(problem.key, { field: label });
    if (problem.key === "range" || problem.key === "rowRange") {
      const error = tc("rangeError", { field: label, min: problem.min ?? 0, max: problem.max ?? 0 });
      return problem.name ? tc("rowError", { name: problem.name, error }) : error;
    }
    return t(`errors.${problem.key}`, {
      label,
      name: problem.name ?? "",
      level: problem.level ?? "",
      min: problem.min ?? 0,
      max: problem.max ?? 0,
    });
  };
}
