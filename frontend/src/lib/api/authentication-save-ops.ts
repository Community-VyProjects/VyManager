/**
 * The `authentication username` / `authentication password` pair the PPPoE,
 * WWAN and OpenVPN interfaces share: its save check and its batch ops.
 *
 * The device needs both leaves or neither and rejects a bare `authentication`
 * node. The config response returns the mask in place of a stored password;
 * the mask is never sent back.
 */
import {
  isSecretMask,
  requiredLeaf,
  requiredSecretLeaf,
  secretMaskProblem,
  type SecretMaskProblem,
  secretText,
} from "../save-ops";

/** The two leaves as a form holds them: the username trimmed, the password as typed (only spaces count as none). */
export interface AuthenticationForm {
  username: string;
  /** MASKED_SECRET while the stored password is kept. */
  password: string;
}

/** The longest value each leaf takes on this device (null until capabilities load). */
export interface AuthenticationLimits {
  username: number | null;
  password: number | null;
}

export type AuthenticationProblemKey =
  | "authenticationIncomplete"
  | "usernameNotAscii"
  | "usernameTooLong"
  | SecretMaskProblem
  | "passwordNotAscii"
  | "passwordTooLong";

export interface AuthenticationProblem {
  key: AuthenticationProblemKey;
  values?: Record<string, string | number>;
}

/** An op as the batch routers take it; `value` is the op's one argument. */
export interface AuthenticationOp {
  op: string;
  value?: string;
}

/** The lab `[[:ascii:]]` class: every character below 128. */
export function isAscii(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) if (value.charCodeAt(i) > 127) return false;
  return true;
}

/** ASCII only and at most `max` characters. */
function asciiProblem(
  value: string,
  max: number | null,
  asciiKey: AuthenticationProblemKey,
  lengthKey: AuthenticationProblemKey,
): AuthenticationProblem | null {
  if (!isAscii(value)) return { key: asciiKey };
  return max !== null && value.length > max ? { key: lengthKey, values: { max } } : null;
}

/**
 * Username and password: both or neither, and the mask is never a new
 * password. `stored` is the loaded pair (empty on create).
 */
export function authenticationProblem(
  n: AuthenticationForm,
  stored: AuthenticationForm,
  limits: AuthenticationLimits,
): AuthenticationProblem | null {
  const password = secretText(n.password);
  const mask = secretMaskProblem(stored.password, password);
  if (mask) return { key: mask };
  if (Boolean(n.username) !== Boolean(password)) return { key: "authenticationIncomplete" };
  return (
    asciiProblem(n.username, limits.username, "usernameNotAscii", "usernameTooLong") ??
    (isSecretMask(password)
      ? null
      : asciiProblem(password, limits.password, "passwordNotAscii", "passwordTooLong"))
  );
}

/**
 * Ops that turn the loaded pair into the form's. Clearing both removes the
 * node, so the two leaf deletes are never sent. A password left as the mask is
 * not sent.
 */
export function authenticationOps(b: AuthenticationForm, a: AuthenticationForm): AuthenticationOp[] {
  const password = secretText(a.password);
  if (!a.username && !password) {
    return b.username || b.password ? [{ op: "delete_authentication" }] : [];
  }
  const ops: AuthenticationOp[] = [];
  requiredLeaf(ops, "set_authentication_username", b.username, a.username);
  requiredSecretLeaf(ops, "set_authentication_password", password);
  return ops;
}
