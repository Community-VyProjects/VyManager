// Save checks of the login user, SSH key, RADIUS / TACACS+, operator group and task scheduler
// dialogs (the Login & Auth and Scheduler tabs), kept free of React so they can be unit-tested
// (login-form.test.ts).

import { secretMaskProblem, type SecretMaskProblem, secretText } from "@/lib/save-ops";

/** Keys under `userModal` in the systemLogin messages; `exists` is the shared "already configured". */
export type UserProblem = "usernameRequired" | "exists" | "passwordMismatch" | SecretMaskProblem;

/**
 * Add mode (`existing` = the configured user names) needs a new name; a typed plain-text password
 * must match its confirmation (a crypt hash has none). Only spaces count as no password.
 */
export function userProblem(
  draft: { username: string; password: string; confirmPassword: string; encrypted: boolean },
  existing: string[] | null,
): UserProblem | null {
  if (existing) {
    const name = draft.username.trim();
    if (!name) return "usernameRequired";
    if (existing.includes(name)) return "exists";
  }
  if (secretText(draft.password) && !draft.encrypted && draft.password !== draft.confirmPassword) return "passwordMismatch";
  return secretMaskProblem(null, draft.password);
}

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
export type AuthServerProblem = "serverRequired" | "exists" | "keyRequired" | "lastEnabledServer" | SecretMaskProblem;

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
    if (!secretText(draft.key)) return "keyRequired";
  }
  const mask = secretMaskProblem(null, draft.key);
  if (mask) return mask;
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
