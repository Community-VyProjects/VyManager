// Save checks of the login, RADIUS / TACACS+, operator group and task scheduler forms, kept free of
// React so they can be unit-tested (login-form.test.ts). Bounds are the lab val_help ranges.

import type { NumberBounds } from "./settings-ranges";

/** ``system login timeout`` (u32:5-604800). */
export const LOGIN_TIMEOUT_BOUNDS: NumberBounds = { min: 5, max: 604800 };
/** ``system login max-login-session`` (u32:1-65536). */
export const MAX_LOGIN_SESSION_BOUNDS: NumberBounds = { min: 1, max: 65536 };
/** RADIUS / TACACS+ server ``port`` (u32:1-65535). */
export const AUTH_PORT_BOUNDS: NumberBounds = { min: 1, max: 65535 };
/** RADIUS server ``priority`` (u32:1-255). */
export const RADIUS_PRIORITY_BOUNDS: NumberBounds = { min: 1, max: 255 };
/** RADIUS server ``timeout`` and TACACS+ ``timeout`` (u32:1-240). */
export const AUTH_TIMEOUT_BOUNDS: NumberBounds = { min: 1, max: 240 };

/** Keys under `sshModal` in the systemLogin messages; `exists` is the shared "already configured". */
export type SshKeyProblem = "keyNameRequired" | "keyNameComma" | "exists" | "keyTypeRequired" | "keyDataRequired";

/**
 * Add mode (`existing` = the user's key names) needs a new name without a comma (the batch splits
 * `name,value` on the first comma), a type and the key body; edit mode only a type.
 */
export function sshKeyProblem(
  draft: { keyName: string; keyType: string; keyData: string },
  existing: string[] | null,
): SshKeyProblem | null {
  if (existing) {
    const name = draft.keyName.trim();
    if (!name) return "keyNameRequired";
    if (name.includes(",")) return "keyNameComma";
    if (existing.includes(name)) return "exists";
  }
  if (!draft.keyType) return "keyTypeRequired";
  if (existing && !draft.keyData.trim()) return "keyDataRequired";
  return null;
}

/** Keys under `auth` in the systemLogin messages; `exists` is the shared "already configured". */
export type AuthServerProblem = "serverRequired" | "exists" | "keyRequired" | "lastEnabledServer";

/**
 * A new server needs an unused address and a key (the lab refuses a server without one); the last
 * enabled server cannot be disabled ("All servers are disabled").
 */
export function authServerProblem(
  draft: { server: string; key: string; disable: boolean },
  servers: { server: string; disable: boolean }[],
  editing: string | null,
): AuthServerProblem | null {
  if (!editing) {
    const server = draft.server.trim();
    if (!server) return "serverRequired";
    if (servers.some((s) => s.server === server)) return "exists";
    if (!draft.key) return "keyRequired";
  }
  if (draft.disable) {
    const othersEnabled = servers.some((s) => s.server !== editing && !s.disable);
    if (!othersEnabled) return "lastEnabledServer";
  }
  return null;
}

/** Keys under `operatorGroups` in the systemLogin messages; `exists` is the shared "already configured". */
export type OperatorGroupProblem = "nameRequired" | "exists" | "allowRequired";

export function operatorGroupProblem(
  draft: { name: string; allow: string[] },
  existing: string[] | null,
): OperatorGroupProblem | null {
  if (existing) {
    const name = draft.name.trim();
    if (!name) return "nameRequired";
    if (existing.includes(name)) return "exists";
  }
  if (draft.allow.length === 0) return "allowRequired";
  return null;
}

/** ``task <name> interval``: `<days>d`, `<hours>h`, `<minutes>` or `<minutes>m`. */
export function taskIntervalValid(text: string): boolean {
  const value = text.trim();
  return !value || /^[1-9]\d*[dhm]?$/.test(value);
}

/** Keys under `scheduler` in the systemSyslog messages; `exists` is the shared "already configured". */
export type TaskProblem = "nameRequired" | "exists" | "pathRequired" | "scheduleRequired" | "intervalInvalid";

/**
 * A task needs an executable path and exactly one of interval and crontab-spec (lab); the dialog
 * clears one when the other is typed.
 */
export function taskProblem(
  draft: { name: string; interval: string; crontabSpec: string; executablePath: string },
  existing: string[] | null,
): TaskProblem | null {
  if (existing) {
    const name = draft.name.trim();
    if (!name) return "nameRequired";
    if (existing.includes(name)) return "exists";
  }
  if (!draft.executablePath.trim()) return "pathRequired";
  if (!draft.interval.trim() === !draft.crontabSpec.trim()) return "scheduleRequired";
  if (!taskIntervalValid(draft.interval)) return "intervalInvalid";
  return null;
}
