"use client";

import { useTranslations } from "next-intl";
import type { SchemaCheckIssue } from "@/lib/api/vrf-schema-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import type { SectionSpec } from "./types";
import { useSchemaText } from "./useSchemaText";

/** The translated text of what `schemaLeavesProblem` found in the fields of these sections. */
export function useSchemaProblemText(
  scope: string | undefined,
  sections: SectionSpec<string>[],
): (issue: SchemaCheckIssue) => string {
  const tc = useTranslations("common");
  const t4 = useTranslations("dhcpServer");
  const t6 = useTranslations("dhcpv6Server");
  const st = useSchemaText();
  return ({ problem, params, path }) => {
    if (problem === "certificatePair") return t4("failover.certificatePair");
    if (isDescriptionProblem(problem)) return tc(problem, params);
    const field = path && sections.flatMap((s) => s.fields).find((f) => f.path.join(" ") === path.join(" "));
    return t6(`problems.${problem}`, {
      name: "",
      value: "",
      min: 0,
      max: 0,
      ...params,
      label: field ? st.field(scope, field) : "",
    });
  };
}
