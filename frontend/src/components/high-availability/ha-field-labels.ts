import type { useTranslations } from "next-intl";
import type { HAField, HAProblem } from "@/lib/api/high-availability-save-ops";

/** The highAvailability message key that labels each range-checked field; the port label is in `common`. */
const HA_FIELD_LABELS = {
  vrid: "vrid",
  priority: "priority",
  advertise_interval: "vrrpModal.advertiseInterval",
  preempt_delay: "vrrpModal.preemptDelay",
  startup_delay: "globals.startupDelayLabel",
  garp_interval: "intervalSeconds",
  garp_master_delay: "garpMasterDelay",
  garp_master_refresh: "garpMasterRefresh",
  garp_master_refresh_repeat: "garpMasterRefreshRepeat",
  garp_master_repeat: "garpMasterRepeat",
  health_check_failure_count: "failureCount",
  health_check_interval: "intervalSeconds",
  health_check_timeout: "scriptTimeout",
  delay_loop: "vsModal.delayLoop",
  fwmark: "vsModal.fwMark",
  connection_timeout: "vsModal.connectionTimeout",
  persistence_timeout: "vsModal.persistenceTimeout",
} as const satisfies Record<Exclude<HAField, "port">, string>;

/** The section of each field whose label another section of the dialog has too. */
const HA_FIELD_SECTIONS: Partial<Record<HAField, "garp" | "healthCheck">> = {
  garp_interval: "garp",
  health_check_interval: "healthCheck",
};

/** The text of an out-of-range problem, named by its real server or section. */
export function haRangeText(
  t: ReturnType<typeof useTranslations<"highAvailability">>,
  tc: ReturnType<typeof useTranslations<"common">>,
  issue: HAProblem<string>,
): string {
  const field = issue.field!;
  // `garp-interval` is the one decimal leaf.
  const error = tc(field === "garp_interval" ? "decimalRangeError" : "rangeError", {
    field: field === "port" ? tc("port") : t(HA_FIELD_LABELS[field]),
    min: issue.params.min!,
    max: issue.params.max!,
  });
  const section = HA_FIELD_SECTIONS[field];
  const name = issue.params.address || (section && t(section));
  return name ? tc("rowError", { name, error }) : error;
}
