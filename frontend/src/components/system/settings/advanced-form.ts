// Save checks of the Advanced and IP settings cards: the lab val_help ranges and value shapes.

import type { NumberBounds } from "./settings-ranges";

export const COMMIT_REVISIONS_BOUNDS: NumberBounds = { min: 1, max: 65535 };
export const WATCHDOG_TIMEOUT_BOUNDS: NumberBounds = { min: 1, max: 65535 };
/** ``reboot-timeout`` and ``shutdown-timeout``. */
export const WATCHDOG_ACTION_TIMEOUT_BOUNDS: NumberBounds = { min: 60, max: 65535 };
export const FRR_DESCRIPTORS_BOUNDS: NumberBounds = { min: 1024, max: 8192 };
export const TCP_MSS_BOUNDS: NumberBounds = { min: 48, max: 1460 };
export const LOG_MAX_SIZE_BOUNDS: NumberBounds = { min: 1, max: 1024 };
export const LOG_ROTATE_BOUNDS: NumberBounds = { min: 1, max: 100 };
export const PORT_BOUNDS: NumberBounds = { min: 1, max: 65535 };
/** Lab syntax ``numeric --range 5-30`` (its val_help says 1-30, which the commit refuses). */
export const REBOOT_ON_UPGRADE_FAILURE_BOUNDS: NumberBounds = { min: 5, max: 30 };
export const KERNEL_CPU_BOUNDS: NumberBounds = { min: 0, max: 511 };
/** The resource-limit value that lets the kernel decide. */
export const AUTO_LIMIT = "auto";
/** ``auto`` or a number in these ranges; shmmax is a u64, so both are compared as bigint. */
export const MAX_MAP_COUNT_BOUNDS = { min: BigInt(65530), max: BigInt(2147483647) };
export const SHMMAX_BOUNDS = { min: BigInt("8589934592"), max: BigInt("18446744073709551615") };

const DIGITS = /^[0-9]+$/;

/** Blank, ``auto`` or a whole number in the bigint range. */
export function optionalAutoOrRange(text: string, bounds: { min: bigint; max: bigint }): boolean {
  const value = text.trim();
  if (!value || value === AUTO_LIMIT) return true;
  if (!DIGITS.test(value)) return false;
  const n = BigInt(value);
  return n >= bounds.min && n <= bounds.max;
}

/**
 * Blank, or a comma list of CPUs (``3``) and ranges (``1-3``), each 0-511 and each range ascending
 * (lab val_help: "1", "4-7", "1,2-5,7").
 */
export function optionalCpuSet(text: string): boolean {
  const value = text.trim();
  if (!value) return true;
  return value.split(",").every((part) => {
    const match = /^([0-9]+)(?:-([0-9]+))?$/.exec(part);
    if (!match) return false;
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    return start >= KERNEL_CPU_BOUNDS.min && end <= KERNEL_CPU_BOUNDS.max && start <= end;
  });
}

/** A typed proxy password that would be mistaken for (or mixed with) the stored mask. */
export function maskedSecretProblem(stored: string, typed: string, mask: string): boolean {
  if (typed === stored) return false;
  return typed.includes(mask);
}

/** Keys under `opts` in the systemAdvanced messages. */
export type SystemOptionProblem = "httpSourceExclusive";

/** ``option http-client``: source-address and source-interface exclude each other (lab, both versions). */
export function systemOptionProblem(draft: { httpSourceAddress: string; httpSourceInterface: string }): SystemOptionProblem | null {
  return draft.httpSourceAddress.trim() && draft.httpSourceInterface.trim() ? "httpSourceExclusive" : null;
}

/** Keys under `proxy` in the systemAdvanced messages. */
export type ProxyProblem = "urlPortRequired" | "credentialsTogether";

/**
 * ``system proxy``: once any leaf is set it needs a url and a port, and username and password go
 * together (lab). The loaded mask counts as a present password.
 */
export function proxyProblem(draft: { url: string; port: string; username: string; password: string }): ProxyProblem | null {
  const url = draft.url.trim();
  const port = draft.port.trim();
  const username = draft.username.trim();
  if ((url || port || username || draft.password) && !(url && port)) return "urlPortRequired";
  if (!username !== !draft.password) return "credentialsTogether";
  return null;
}

/** Keys under `lcd` in the systemAdvanced messages. */
export type LcdProblem = "modelRequired" | "deviceRequired";

/** The one ``system lcd model`` that commits without a device (lab). */
export const LCD_MODEL_WITHOUT_DEVICE = "sdec";

/**
 * ``system lcd``: a device needs a model, and every model but sdec needs a device (lab: "Both
 * device and driver must be set!").
 */
export function lcdProblem(draft: { model: string; device: string }): LcdProblem | null {
  const device = draft.device.trim();
  if (device && !draft.model) return "modelRequired";
  if (draft.model && !device && draft.model !== LCD_MODEL_WITHOUT_DEVICE) return "deviceRequired";
  return null;
}
