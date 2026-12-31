"use client";

import { useTranslations } from "next-intl";
import type { DNSForwardingLabel, DNSForwardingProblem } from "@/lib/api/dns-forwarding-save-ops";

/** The translated text of a save-check problem. */
export function useProblemText(): (problem: DNSForwardingProblem) => string {
  const t = useTranslations("dnsForwarding");
  const tc = useTranslations("common");
  const labelText = (label: DNSForwardingLabel) =>
    label === "port" || label === "server" ? tc(label) : t(`labels.${label}`);
  return (issue) => {
    const label = issue.label ? labelText(issue.label) : "";
    if (issue.problem === "range" || issue.problem === "rowRange") {
      const { name, ...bounds } = issue.params;
      const error = tc("rangeError", { field: label, ...bounds });
      return name === undefined ? error : tc("rowError", { name, error });
    }
    return t(`problems.${issue.problem}`, {
      name: "",
      value: "",
      ...issue.params,
      label,
    });
  };
}
