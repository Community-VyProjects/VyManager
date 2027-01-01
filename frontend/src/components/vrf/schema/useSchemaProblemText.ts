"use client";

import { useTranslations } from "next-intl";
import { isClientClassProblem } from "@/lib/api/dhcp-client-class";
import type { SchemaCheckIssue } from "@/lib/api/vrf-schema-save-ops";
import type { SectionSpec } from "./types";
import { useSchemaText } from "./useSchemaText";

/** The translated text of what `schemaLeavesProblem` found in the fields of these sections. */
export function useSchemaProblemText(
  scope: string | undefined,
  sections: SectionSpec<string>[],
): (issue: SchemaCheckIssue) => string {
  const t4 = useTranslations("dhcpServer");
  const t6 = useTranslations("dhcpv6Server");
  const st = useSchemaText();
  return ({ problem, params, path }) => {
    if (problem === "certificatePair") return t4("failover.certificatePair");
    const field = path && sections.flatMap((s) => s.fields).find((f) => f.path.join(" ") === path.join(" "));
    const label = field ? st.field(scope, field) : "";
    if (isClientClassProblem(problem)) return t4(problem, { name: "", users: "", value: "", ...params, field: label });
    return t6(`problems.${problem}`, { name: "", value: "", min: 0, max: 0, ...params, label });
  };
}
