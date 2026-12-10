import { useTranslations } from "next-intl";

/** The `timestamp interface` value that covers every interface. */
export const ALL_INTERFACES = "all";

/** A list with the add-box text typed but not added appended (trimmed; nothing when blank). */
export function withPending(values: string[], pending: string): string[] {
  const text = pending.trim();
  return text ? [...values, text] : values;
}

/** Display labels of the leap-second values; a value without one shows itself. */
export function useLeapSecondLabels(): Record<string, string> {
  const t = useTranslations("ntp");
  const tc = useTranslations("common");
  return {
    ignore: t("leapSecond.ignore"),
    smear: t("leapSecond.smear"),
    system: t("leapSecond.system"),
    timezone: tc("timezone"),
  };
}
