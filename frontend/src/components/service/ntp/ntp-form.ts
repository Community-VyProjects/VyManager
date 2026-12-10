import { useTranslations } from "next-intl";

/** The `timestamp interface` value that covers every interface. */
export const ALL_INTERFACES = "all";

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
