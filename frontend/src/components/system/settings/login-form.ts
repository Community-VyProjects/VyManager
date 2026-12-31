// Save checks of the login user, SSH key, RADIUS / TACACS+, operator group and task scheduler
// dialogs (the Login & Auth and Scheduler tabs), kept free of React so they can be unit-tested
// (login-form.test.ts).

import type { LoginUserValues } from "@/lib/api/system-save-ops";
import type { LoginUser } from "@/lib/api/system-settings";
import { saveIssue, type SaveIssue } from "@/lib/save-issue";
import { addedValues, changedValue, isSecretMask, secretMaskProblem, type SecretMaskProblem, secretText, text } from "@/lib/save-ops";
import { canonicalAddress } from "@/lib/validators/ip-address";

/** Keys under `userModal` in the systemLogin messages; `exists` is the shared "already configured". */
export type UserProblem =
  | "usernameRequired"
  | "usernameInvalid"
  | "exists"
  | "passwordMismatch"
  | "passwordQuote"
  | "passwordHashInvalid"
  | SecretMaskProblem;

/** A user name, a certificate principal and an operator group name on the labs. */
const LOGIN_NAME = /^[-_a-zA-Z0-9.]{1,100}$/;

/**
 * Add mode (`existing` = the configured user names) needs a new name; a typed plain-text password
 * must match its confirmation, and a crypt hash one of the device's `hashes`. Only spaces count as no
 * password. No config value can hold a quote.
 */
export function userProblem(
  draft: { username: string; password: string; confirmPassword: string; encrypted: boolean },
  existing: string[] | null,
  hashes: string[],
): UserProblem | null {
  if (existing) {
    const name = draft.username.trim();
    if (!name) return "usernameRequired";
    if (!LOGIN_NAME.test(name)) return "usernameInvalid";
    if (existing.includes(name)) return "exists";
  }
  const password = secretText(draft.password);
  if (password && !draft.encrypted && draft.password !== draft.confirmPassword) return "passwordMismatch";
  const mask = secretMaskProblem(null, draft.password);
  if (mask || !password) return mask;
  if (draft.encrypted) return hashes.some((hash) => new RegExp(`^(?:${hash})$`).test(password)) ? null : "passwordHashInvalid";
  return /['"]/.test(password) ? "passwordQuote" : null;
}

/** Keys under `userModal` in the systemLogin messages. */
export type UserLeafProblem = "fullNameInvalid" | "homeDirectoryInvalid" | "otpKeyInvalid" | "principalInvalid";

/**
 * The leaves the edit changed, against the lab syntax. A home directory is an absolute path without a
 * closing slash or a `.` or `..` part: the commit gives the user everything below it.
 */
export function userLeafIssue(before: LoginUserValues, after: LoginUserValues): SaveIssue<UserLeafProblem> | null {
  if (/[:'"]/.test(changedValue(before.fullName, after.fullName) ?? "")) return saveIssue("fullNameInvalid");
  const home = changedValue(before.homeDirectory, after.homeDirectory);
  if (home && !/^(?:\/(?!\.{1,2}(?:\/|$))[-_a-zA-Z0-9.]+)+$/.test(home)) return saveIssue("homeDirectoryInvalid");
  const otpKey = text(after.otpKey);
  if (otpKey && !isSecretMask(otpKey) && !/^[a-zA-Z2-7]{26,10000}$/.test(otpKey)) return saveIssue("otpKeyInvalid");
  const principal = addedValues(before.principals, after.principals).find((value) => !LOGIN_NAME.test(value));
  return principal === undefined ? null : saveIssue("principalInvalid", { value: principal });
}

/** Users in the operator group; the router refuses to delete a group while it has one. */
export function operatorGroupUsers(name: string, users: LoginUser[]): string[] {
  return users.filter((user) => user.operator_groups.includes(name)).map((user) => user.username);
}

/** Keys under `sshModal` in the systemLogin messages; `exists` is the shared "already configured". */
export type SshKeyProblem =
  | "keyNameRequired"
  | "keyNameInvalid"
  | "exists"
  | "keyTypeRequired"
  | "keyDataRequired"
  | "keyDataInvalid"
  | "optionsInvalid";

/**
 * Add mode (`existing` = the user's key names) needs a new name, a type and the key body; edit mode only
 * a type. A name with a comma is refused in both: the batch splits `name,value` on the first comma, so an
 * edit would write another key. The router refuses a quote in the name. The body is the base64 part of a
 * public key file, without its type and comment. The options are the one text whose double quotes are
 * stored escaped; a single quote is refused, and sshd drops a key whose options hold a space outside
 * double quotes, an open quote or a leading `#`. `storedOptions` left as they are are not checked.
 */
export function sshKeyProblem(
  draft: { keyName: string; keyType: string; keyData: string; options: string },
  existing: string[] | null,
  storedOptions: string | null,
): SshKeyProblem | null {
  if (existing) {
    const name = draft.keyName.trim();
    if (!name) return "keyNameRequired";
    if (existing.includes(name)) return "exists";
  }
  if (draft.keyName.match(/[,'"]/)) return "keyNameInvalid";
  if (!draft.keyType) return "keyTypeRequired";
  const body = draft.keyData.trim();
  if (existing && !body) return "keyDataRequired";
  if (body && !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body)) return "keyDataInvalid";
  // The router's own spelling of a double quote reads as one, as in the builder.
  const options = changedValue(storedOptions, draft.options)?.replaceAll("&quot;", '"');
  if (options && !/^(?!#)(?:\\"|(?!\\")[^\s"']|"(?:\\"|(?!\\")[^"'])*")+$/.test(options)) return "optionsInvalid";
  return null;
}

/** Keys under `auth` in the systemLogin messages; `exists` is the shared "already configured". */
export type AuthServerProblem = "serverRequired" | "exists" | "keyRequired" | "keyInvalid" | "lastEnabledServer" | SecretMaskProblem;

/**
 * A new server needs an unused address and a key (the lab refuses a server without one). A key is up to 128
 * ASCII characters without a quote; the router's login modules read it as one word, so a space would cut
 * it. The last enabled server cannot be disabled ("All servers are disabled").
 */
export function authServerProblem(
  draft: { server: string; key: string; disable: boolean },
  servers: { server: string; disable: boolean }[],
  editing: string | null,
): AuthServerProblem | null {
  if (!editing) {
    const server = draft.server.trim();
    if (!server) return "serverRequired";
    if (servers.some((s) => canonicalAddress(s.server) === canonicalAddress(server))) return "exists";
    if (!secretText(draft.key)) return "keyRequired";
  }
  const mask = secretMaskProblem(null, draft.key);
  if (mask) return mask;
  const key = secretText(draft.key);
  if (key && !/^(?:(?!['"])[!-~]){1,128}$/.test(key)) return "keyInvalid";
  if (draft.disable) {
    const othersEnabled = servers.some((s) => s.server !== editing && !s.disable);
    if (!othersEnabled) return "lastEnabledServer";
  }
  return null;
}

/** Keys under `operatorGroups` in the systemLogin messages; `exists` is the shared "already configured". */
export type OperatorGroupProblem = "nameRequired" | "nameInvalid" | "exists" | "allowRequired" | "allowQuote";

export function operatorGroupProblem(
  draft: { name: string; allow: string[] },
  existing: string[] | null,
): OperatorGroupProblem | null {
  if (existing) {
    const name = draft.name.trim();
    if (!name) return "nameRequired";
    if (!LOGIN_NAME.test(name)) return "nameInvalid";
    if (existing.includes(name)) return "exists";
  }
  if (draft.allow.length === 0) return "allowRequired";
  if (draft.allow.some((command) => /['"]/.test(command))) return "allowQuote";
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
