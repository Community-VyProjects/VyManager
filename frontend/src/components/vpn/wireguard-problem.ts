"use client";

import { useTranslations } from "next-intl";
import { useProblemLists } from "@/components/network/EthernetSubInterfaceFields";
import type { WireGuardProblem } from "@/lib/api/wireguard-save-ops";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { isMirrorProblem } from "@/lib/mirror-redirect";
import { isFieldRange } from "@/lib/save-issue";

/** Translates a WireGuard save problem with its `{min}`/`{max}`/`{name}` values. */
export function useWireGuardProblemText(): (problem: WireGuardProblem) => string {
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  const te = useTranslations("ethernet");
  const rangeLabels = {
    portRange: t("shared.listenPort"),
    serverPortRange: t("generateClient.serverPort"),
    mtuRange: "MTU",
    fwmarkRange: t("importConfig.fwmark"),
    maxDnsRetryRange: t("interfaceModal.maxDnsRetry"),
    arpCacheTimeoutRange: t("interfaceModal.arpCacheTimeout"),
    baseReachableTimeRange: t("interfaceModal.baseReachableTime"),
    dadTransmitsRange: t("interfaceModal.dadTransmits"),
  };
  const list = useProblemLists();
  return (issue) => {
    if (issue.problem === "interfaceNameRequired") return tc("interfaceNameRequired");
    if (isSecretMaskProblem(issue.problem)) {
      const name = issue.params.name;
      return name === undefined
        ? tc(issue.problem, { field: t("shared.privateKey") })
        : tc("rowError", { name, error: tc(issue.problem, { field: t("peerModal.presharedKey") }) });
    }
    if (isDescriptionProblem(issue.problem)) {
      const line = tc(issue.problem, issue.params);
      const name = issue.params.name;
      return name === undefined ? line : tc("rowError", { name, error: line });
    }
    if (isMirrorProblem(issue.problem)) return tc(issue.problem, issue.params);
    if (issue.problem === "capabilitiesMissing") return tc("capabilitiesMissing");
    if (issue.problem === "ipAdjustMssInvalid" || issue.problem === "ipv6AdjustMssInvalid") {
      return te(`errors.${issue.problem}`, { ...issue.params, ...list(issue.lists) });
    }
    if (isFieldRange(rangeLabels, issue.problem)) return tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params });
    return t(`validation.${issue.problem}`, issue.params);
  };
}
