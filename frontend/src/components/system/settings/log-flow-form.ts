/**
 * Bounds and save checks of the syslog, conntrack, flow accounting and sFlow
 * forms. Bounds are the lab `val_help` ranges; a blank field means "unset".
 */

import type { SystemBatch } from "@/lib/api/system-settings";
import { inRange, type NumberBounds } from "./settings-ranges";

/** A panel's save: sends the batches, reports a refusal through `fail`, answers whether it went through. */
export type SaveBatches = (batches: SystemBatch[], done: string, fail: (message: string) => void) => Promise<boolean>;

export const SYSLOG_PORT_RANGE: NumberBounds = { min: 1, max: 65535 };
export const SYSLOG_MARKER_INTERVAL_RANGE: NumberBounds = { min: 1, max: 65535 };

export const CONNTRACK_TABLE_SIZE_RANGE: NumberBounds = { min: 1, max: 50000000 };
export const CONNTRACK_HASH_SIZE_RANGE: NumberBounds = { min: 1024, max: 50000000 };
export const CONNTRACK_EXPECT_TABLE_SIZE_RANGE: NumberBounds = { min: 1, max: 50000000 };
export const CONNTRACK_TCP_HALF_OPEN_RANGE: NumberBounds = { min: 1, max: 2147483647 };
export const CONNTRACK_TCP_MAX_RETRANS_RANGE: NumberBounds = { min: 1, max: 255 };
export const CONNTRACK_LOG_QUEUE_SIZE_RANGE: NumberBounds = { min: 100, max: 2147483647 };
export const CONNTRACK_TIMEOUT_RANGE: NumberBounds = { min: 1, max: 21474836 };

/** `max-flows` and `sampling-rate`: a u32. */
export const NETFLOW_U32_RANGE: NumberBounds = { min: 0, max: 4294967295 };
export const NETFLOW_FLOW_TIMEOUT_RANGE: NumberBounds = { min: 0, max: 2147483647 };
export const NETFLOW_SERVER_PORT_RANGE: NumberBounds = { min: 1025, max: 65535 };

export const SFLOW_DROP_MONITOR_LIMIT_RANGE: NumberBounds = { min: 1, max: 65535 };
export const SFLOW_POLLING_RANGE: NumberBounds = { min: 1, max: 600 };
export const SFLOW_SAMPLING_RATE_RANGE: NumberBounds = { min: 1, max: 65535 };
export const SFLOW_SERVER_PORT_RANGE: NumberBounds = { min: 1, max: 65535 };

/** A tag name (host, file, user, collector): not blank, no whitespace. */
export function validName(text: string): boolean {
  return /^\S+$/.test(text.trim());
}

/** A value an op sends in a comma-joined value: no whitespace, no comma. */
export function validToken(text: string): boolean {
  const value = text.trim();
  return value === "" || /^[^\s,]+$/.test(value);
}

/** NetFlow `engine-id`: `0-255`, `0-255:0-255`, or a u32. */
export function validEngineId(text: string): boolean {
  const value = text.trim();
  if (value === "") return true;
  const pair = /^([0-9]{1,3}):([0-9]{1,3})$/.exec(value);
  if (pair) return Number(pair[1]) <= 255 && Number(pair[2]) <= 255;
  return inRange(value, NETFLOW_U32_RANGE);
}

/** Next free rule number of a family: one past the highest. */
export function nextRuleNumber(rules: { ip_version: string; rule_id: number }[], family: string): number {
  const numbers = rules.filter((rule) => rule.ip_version === family).map((rule) => rule.rule_id);
  return numbers.length === 0 ? 1 : Math.max(...numbers) + 1;
}
