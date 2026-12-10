import type { NumberRange } from "../validators/number-range";

// Lab val_help bounds of the service monitoring leaves whose range capabilities do not carry
// (both labs agree). Zabbix timeout and limits, and the network-event queue size, come from
// capabilities instead. The dialogs check them with the shared `firstRangeProblem`.

/** Every monitoring port leaf (exporters, Telegraf outputs, Zabbix agent and active servers): u32:1-65535. */
export const MONITORING_PORT_RANGE: NumberRange = { min: 1, max: 65535 };
/** zabbix-agent log size: u32:0-1024 (megabytes). */
export const ZABBIX_LOG_SIZE_RANGE: NumberRange = { min: 0, max: 1024 };
/** prometheus blackbox-exporter modules icmp|dns name <n> timeout: u32:1-60. */
export const BLACKBOX_TIMEOUT_RANGE: NumberRange = { min: 1, max: 60 };
/** prometheus frr-exporter collector ospf-instance: u32:1-65535. */
export const OSPF_INSTANCE_RANGE: NumberRange = { min: 1, max: 65535 };

/** An OSPF instance id as the device stores it (no leading zeros); any other text is kept as typed. */
export function normalizeOspfInstance(value: string): string {
  const trimmed = value.trim();
  return /^\d{1,10}$/.test(trimmed) ? String(Number(trimmed)) : trimmed;
}
