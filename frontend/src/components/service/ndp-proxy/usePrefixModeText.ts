import { useTranslations } from "next-intl";

/** Modes the catalog has a label for. */
const MODE_LABELS: Record<string, "shown.static" | "shown.auto" | "shown.interface"> = {
  static: "shown.static",
  auto: "shown.auto",
  interface: "shown.interface",
};

/** Text of a `prefix <p> mode` value; one without a label shows as the router stores it. */
export function usePrefixModeText(): (mode: string) => string {
  const tc = useTranslations("common");
  return (mode) => (Object.hasOwn(MODE_LABELS, mode) ? tc(MODE_LABELS[mode]) : mode);
}
