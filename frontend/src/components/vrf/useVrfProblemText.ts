import { useTranslations } from "next-intl";
import type { VrfInstanceProblem } from "@/lib/api/vrf-save-ops";
import type { SaveIssue } from "@/lib/save-issue";

/** Text of a failed instance save check, shared by the create dialog and the settings tab. */
export function useVrfProblemText() {
  const t = useTranslations("vrf");
  const tc = useTranslations("common");
  return ({ problem, params }: SaveIssue<VrfInstanceProblem>): string => {
    if (problem === "tableRange") return tc("rangeError", { field: t("tableId"), ...params });
    if (problem === "vniRange") return tc("rangeError", { field: "VNI", ...params });
    return t(`validation.${problem}`, params);
  };
}
