"use client";

import { useTranslations } from "next-intl";
import { useProblemLists } from "@/components/network/EthernetSubInterfaceFields";
import type { WireGuardProblem } from "@/lib/api/wireguard-save-ops";
import { isSecretMaskProblem } from "@/lib/save-ops";

/** Translates a WireGuard save problem with its `{min}`/`{max}`/`{name}` values. */
export function useWireGuardProblemText(): (problem: WireGuardProblem) => string {
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  const te = useTranslations("ethernet");
  const list = useProblemLists();
  return (problem) => {
    if (problem.key === "interfaceNameRequired") return tc("interfaceNameRequired");
    if (isSecretMaskProblem(problem.key)) {
      const name = problem.values?.name;
      return name === undefined
        ? tc(problem.key, { field: t("shared.privateKey") })
        : tc("rowError", { name, error: tc(problem.key, { field: t("peerModal.presharedKey") }) });
    }
    if (problem.key === "capabilitiesMissing") return tc("capabilitiesMissing");
    if (problem.key === "ipAdjustMssInvalid" || problem.key === "ipv6AdjustMssInvalid") {
      return te(`errors.${problem.key}`, { ...problem.values, ...list(problem.lists) });
    }
    return t(`validation.${problem.key}`, problem.values);
  };
}
