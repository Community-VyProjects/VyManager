"use client";

import { useTranslations } from "next-intl";
import type { WireGuardProblem } from "@/lib/api/wireguard-save-ops";
import { isSecretMaskProblem } from "@/lib/save-ops";

/** Translates a WireGuard save problem with its `{min}`/`{max}`/`{name}` values. */
export function useWireGuardProblemText(): (problem: WireGuardProblem) => string {
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  return (problem) => {
    if (problem.key === "interfaceNameRequired") return tc("interfaceNameRequired");
    if (isSecretMaskProblem(problem.key)) {
      const name = problem.values?.name;
      return name === undefined
        ? tc(problem.key, { field: t("shared.privateKey") })
        : tc("rowError", { name, error: tc(problem.key, { field: t("peerModal.presharedKey") }) });
    }
    return t(`validation.${problem.key}`, problem.values);
  };
}
