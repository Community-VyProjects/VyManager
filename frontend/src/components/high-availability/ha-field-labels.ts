import type { useTranslations } from "next-intl";
import type { HAField } from "@/lib/api/high-availability-save-ops";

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

export function haFieldLabel(
  t: ReturnType<typeof useTranslations<"highAvailability">>,
  tc: ReturnType<typeof useTranslations<"common">>,
  field: HAField,
): string {
  return field === "port" ? tc("port") : t(HA_FIELD_LABELS[field]);
}
