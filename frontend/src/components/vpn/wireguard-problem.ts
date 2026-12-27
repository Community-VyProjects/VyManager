"use client";

import { useTranslations } from "next-intl";
import type { WireGuardProblem } from "@/lib/api/wireguard-save-ops";

/** Translates a WireGuard save problem with its `{min}`/`{max}`/`{name}` values. */
export function useWireGuardProblemText(): (problem: WireGuardProblem) => string {
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  return (problem) => {
    if (problem.key === "interfaceNameRequired") return tc("interfaceNameRequired");
    return t(`validation.${problem.key}`, problem.values);
  };
}
