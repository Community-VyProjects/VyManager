import { useTranslations } from "next-intl";
import type { PkiIssue, PkiTextField } from "@/lib/api/pki-save-ops";

/** The text of a failed PKI save check. */
export function usePkiProblemText(): (issue: PkiIssue) => string {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  return ({ problem, params }) => {
    switch (problem) {
      case "nameExists":
        return tc("alreadyConfigured", params);
      case "daysRange":
        return tc("rangeError", { ...params, field: t("shared.validityDays") });
      case "textQuote":
        return t("problem.textQuote", { ...params, field: t(`shared.${params.field as PkiTextField}`) });
      default:
        return t(`problem.${problem}`, params);
    }
  };
}
