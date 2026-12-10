import { useTranslations } from "next-intl";

/** The `timestamp interface` value that covers every interface. */
export const ALL_INTERFACES = "all";

/**
 * Display text of hardware-timestamp values: `interface(name)` shows the `all`
 * keyword translated, `labels` maps the receive-filter keywords `all`/`none`
 * (protocol names such as `ntp`/`ptp` show as themselves).
 */
export function useTimestampLabels(): { interface: (name: string) => string; labels: Record<string, string> } {
  const tc = useTranslations("common");
  const labels = { all: tc("shown.all"), none: tc("shown.none") };
  return {
    interface: (name: string) => (name === ALL_INTERFACES ? labels.all : name),
    labels,
  };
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
