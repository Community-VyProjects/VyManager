import { useTranslations } from "next-intl";
import type { PkiIssue, PkiTextField, PkiValueField } from "@/lib/api/pki-save-ops";

/** The text of a failed PKI save check. */
export function usePkiProblemText(): (issue: PkiIssue) => string {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  return ({ problem, params }) => {
    switch (problem) {
      case "nameExists":
        return tc("alreadyConfigured", params);
      case "descriptionQuote":
      case "descriptionTooLong":
      case "descriptionMultiline":
        return tc(problem, params);
      case "daysRange":
        return tc("rangeError", { ...params, field: t("shared.validityDays") });
      case "textQuote":
        return t("problem.textQuote", { ...params, field: t(`shared.${params.field as PkiTextField}`) });
      case "secretIsMask":
      case "secretContainsMask":
        return tc(problem, { field: t(params.field as PkiValueField) });
      default:
        return t(`problem.${problem}`, params);
    }
  };
}
