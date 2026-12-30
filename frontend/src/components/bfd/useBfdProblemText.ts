"use client";

import { useTranslations } from "next-intl";
import type { BfdNumberKey, BfdProblem } from "@/lib/api/bfd-save-ops";

/** Label key of each numeric leaf, shared by the inputs and the range message. */
export const BFD_NUMBER_LABELS = {
  transmit: "form.transmitInterval",
  receive: "form.receiveInterval",
  echoInterval: "form.echoInterval",
  multiplier: "content.multiplier",
  minimumTtl: "form.minimumTtl",
} as const satisfies Record<BfdNumberKey, string>;

/** Translated text for a BFD save-check problem (peer and profile dialogs). */
export function useBfdProblemText(): (problem: BfdProblem) => string {
  const t = useTranslations("bfd");
  const tc = useTranslations("common");
  return (issue) => {
    switch (issue.problem) {
      case "range":
        return tc("rangeError", {
          field: t(BFD_NUMBER_LABELS[issue.field]),
          ...issue.params,
        });
      case "addressExists":
      case "nameExists":
        return tc("alreadyConfigured", issue.params);
      default:
        return t(`validation.${issue.problem}`);
    }
  };
}
