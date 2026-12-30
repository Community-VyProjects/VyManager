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
  return (problem) => {
    if (problem.key === "interfaceNameRequired") return tc("interfaceNameRequired");
    if (isSecretMaskProblem(problem.key)) {
      const name = problem.values?.name;
      return name === undefined
        ? tc(problem.key, { field: t("shared.privateKey") })
        : tc("rowError", { name, error: tc(problem.key, { field: t("peerModal.presharedKey") }) });
    }
    if (isDescriptionProblem(problem.key)) {
      const line = tc(problem.key, problem.values);
      const name = problem.values?.name;
      return name === undefined ? line : tc("rowError", { name, error: line });
    }
    if (isMirrorProblem(problem.key)) return tc(problem.key, problem.values);
    if (problem.key === "capabilitiesMissing") return tc("capabilitiesMissing");
    if (problem.key === "ipAdjustMssInvalid" || problem.key === "ipv6AdjustMssInvalid") {
      return te(`errors.${problem.key}`, { ...problem.values, ...list(problem.lists) });
    }
    if (isFieldRange(rangeLabels, problem.key)) return tc("rangeError", { field: rangeLabels[problem.key], ...problem.values });
    return t(`validation.${problem.key}`, problem.values);
  };
}
