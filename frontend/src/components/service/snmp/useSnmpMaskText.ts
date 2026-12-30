import { useTranslations } from "next-intl";
import type { SNMPMaskProblem } from "@/lib/api/snmp-save-ops";

/** The shared text of a refused mask, with the SNMP label of its field and the user it was typed for. */
export function useSnmpMaskText(): (problem: SNMPMaskProblem) => string {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  return ({ problem, params: { name }, field }) => {
    const error = tc(problem, { field: t(field) });
    return name === undefined ? error : tc("rowError", { name, error });
  };
}
