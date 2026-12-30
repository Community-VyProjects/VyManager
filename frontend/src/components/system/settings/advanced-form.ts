// Save checks of the Advanced and IP settings cards: value shapes. Numeric bounds come from the
// capabilities `ranges`.

import { secretMaskProblem, type SecretMaskProblem, secretText } from "@/lib/save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

/** The resource-limit value that lets the kernel decide. */
export const AUTO_LIMIT = "auto";

const DIGITS = /^[0-9]+$/;

/**
 * The exact max of a range that may sit past 2^53. shmmax is a u64: its max (2^64 - 1) arrives
 * rounded up to 2^64, so an unsafe max stands for the integer just below it.
 */
export function bigMax(bounds: NumberRange): bigint {
  const max = BigInt(bounds.max);
  return Number.isSafeInteger(bounds.max) ? max : max - BigInt(1);
}

/** Blank, ``auto`` or a whole number in the bounds, compared as a bigint (the router checks the exact bounds). */
export function optionalAutoOrRange(text: string, bounds: NumberRange): boolean {
  const value = text.trim();
  if (!value || value === AUTO_LIMIT) return true;
  if (!DIGITS.test(value)) return false;
  const n = BigInt(value);
  return n >= BigInt(bounds.min) && n <= bigMax(bounds);
}

/**
 * Blank, or a comma list of CPUs (``3``) and ranges (``1-3``), each in the bounds, each range
 * ascending, and the CPUs the list names rising strictly (no repeat, no overlap), as the lab ``cpu``
 * validator checks (val_help: "1", "4-7", "1,2-5,7"). A CPU number with a leading zero is refused:
 * the device takes it, and the backend refuses it, since a save writes no padded number.
 */
export function optionalCpuSet(text: string, bounds: NumberRange): boolean {
  const value = text.trim();
  if (!value) return true;
  let last = -1;
  return value.split(",").every((part) => {
    const match = /^(0|[1-9][0-9]*)(?:-(0|[1-9][0-9]*))?$/.exec(part);
    if (!match) return false;
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    const ok = start >= bounds.min && end <= bounds.max && start <= end && start > last;
    last = end;
    return ok;
  });
}

/**
 * The save check of a CPU list field: the list the router already holds is not sent, so it passes as
 * stored (the device takes `01-03`); anything else is a list the save writes.
 */
export function cpuSetAllowed(text: string, stored: string, bounds: NumberRange): boolean {
  return text.trim() === stored.trim() || optionalCpuSet(text, bounds);
}

/** Keys under `opts` in the systemAdvanced messages. */
export type SystemOptionProblem = "httpSourceExclusive";

/** ``option http-client``: source-address and source-interface exclude each other (lab, both versions). */
export function systemOptionProblem(draft: { httpSourceAddress: string; httpSourceInterface: string }): SystemOptionProblem | null {
  return draft.httpSourceAddress.trim() && draft.httpSourceInterface.trim() ? "httpSourceExclusive" : null;
}

/** Keys under `proxy` in the systemAdvanced messages. */
export type ProxyProblem = "urlPortRequired" | "credentialsTogether" | SecretMaskProblem;

/**
 * ``system proxy``: once any leaf is set it needs a url and a port, and username and password go
 * together (lab). The loaded mask counts as a present password; `stored` is the loaded password.
 */
export function proxyProblem(
  stored: string,
  draft: { url: string; port: string; username: string; password: string },
): ProxyProblem | null {
  const mask = secretMaskProblem(stored, draft.password);
  if (mask) return mask;
  const url = draft.url.trim();
  const port = draft.port.trim();
  const username = draft.username.trim();
  const password = secretText(draft.password);
  if ((url || port || username || password) && !(url && port)) return "urlPortRequired";
  if (!username !== !password) return "credentialsTogether";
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
