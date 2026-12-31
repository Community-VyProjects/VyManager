import { useTranslations } from "next-intl";
import type { OspfAuthProblem } from "@/lib/api/ospf-save-ops";
import type { SaveIssue } from "@/lib/save-issue";
import { isSecretMaskProblem } from "@/lib/save-ops";

/** The text of a failed authentication check; a refused md5 key is named by its id. */
export function useOspfAuthProblemText(): (issue: SaveIssue<OspfAuthProblem>) => string {
  const t = useTranslations("ospf");
  const tc = useTranslations("common");
  return ({ problem, params }) => {
    if (problem === "md5KeyIdRange") {
      const keyId = t("interfaceModal.keyId");
      const error = tc("rangeError", { field: keyId, min: String(params.min), max: String(params.max) });
      return tc("rowError", { name: `${keyId} ${params.id}`, error });
    }
    if (!isSecretMaskProblem(problem)) return t(`auth.${problem}`, params);
    if (params.id === undefined) return tc(problem, { field: t("fields.plaintextPassword") });
    return tc("rowError", {
      name: `${t("interfaceModal.keyId")} ${params.id}`,
      error: tc(problem, { field: t("interfaceModal.md5Key") }),
    });
  };
}
