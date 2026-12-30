"use client";

import { useTranslations } from "next-intl";
import type { DNSForwardingLabel, DNSForwardingProblem } from "@/lib/api/dns-forwarding-save-ops";

/** The translated text of a save-check problem. */
export function useProblemText(): (problem: DNSForwardingProblem) => string {
  const t = useTranslations("dnsForwarding");
  const tc = useTranslations("common");
  const labelText = (label: DNSForwardingLabel) =>
    label === "port" || label === "server" ? tc(label) : t(`labels.${label}`);
  return (problem) => {
    const label = problem.label ? labelText(problem.label) : "";
    if (problem.key === "range" || problem.key === "rowRange") {
      const { name, ...bounds } = problem.values;
      const error = tc("rangeError", { field: label, ...bounds });
      return name === undefined ? error : tc("rowError", { name, error });
    }
    return t(`problems.${problem.key}`, {
      name: "",
      value: "",
      min: 0,
      max: 0,
      ...problem.values,
      label,
    });
  };
}
