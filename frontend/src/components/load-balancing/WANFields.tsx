"use client";

/** What the WAN dialogs share: the issue texts and the inversion of a match value. */

import { useTranslations } from "next-intl";
import { CheckField } from "@/components/network/EthernetSubInterfaceFields";
import { invertMatch, type WanCommonProblemKey, type WanField, type WanIssue, type WanIssueRow } from "@/lib/api/load-balancing-wan-ops";
import { inverted } from "@/lib/api/nat-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";

function isCommonProblem(problem: string): problem is WanCommonProblemKey {
  return ["alreadyConfigured", "duplicateName", "interfaceNameRequired"].includes(problem) || isDescriptionProblem(problem);
}

/** Translates a save-check issue; an issue in a test, an outbound row or a side of the match starts with it. */
export function useWanIssueText(): (issue: WanIssue) => string {
  const t = useTranslations("wanLoadBalancing");
  const tc = useTranslations("common");

  const labels: Record<WanField, string> = {
    failure_count: t("interfaceModal.failureCount"),
    success_count: t("interfaceModal.successCount"),
    resp_time: t("interfaceModal.respTime"),
    ttl_limit: t("interfaceModal.ttlLimit"),
    rule_id: t("ruleModal.ruleId"),
    protocol: t("ruleModal.protocol"),
    weight: t("ruleModal.weight"),
    burst: t("ruleModal.burst"),
    rate: t("ruleModal.rate"),
  };

  const plain = (issue: WanIssue): string => {
    if ("field" in issue) {
      const error = tc("rangeError", { field: labels[issue.field], ...issue.params });
      const limit = issue.field === "burst" || issue.field === "rate";
      return limit ? tc("rowError", { name: t("ruleModal.rateLimit"), error }) : error;
    }
    const { problem, params } = issue;
    return isCommonProblem(problem) ? tc(problem, params) : t(`issues.${problem}`, params);
  };

  const rowName = (row: WanIssueRow): string => {
    if (row.kind === "test") return t("interfaceModal.testN", { id: row.id });
    if (row.kind === "outbound") return row.name || t("ruleModal.outboundN", { n: row.n });
    return t(`ruleModal.${row.kind}`);
  };

  return (issue) => (issue.row ? tc("rowError", { name: rowName(issue.row), error: plain(issue) }) : plain(issue));
}

/** Matches everything but the value: its leading `!`. Without a value there is nothing to invert. */
export function InvertField({ id, field, value, onChange, disabled }: {
  id: string;
  /** The label of the value. */
  field: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations("wanLoadBalancing");
  return (
    <CheckField
      id={id}
      label={t("ruleModal.invert", { field })}
      checked={inverted(value)}
      onChange={(on) => onChange(invertMatch(value, on))}
      disabled={disabled || !value}
    />
  );
}
