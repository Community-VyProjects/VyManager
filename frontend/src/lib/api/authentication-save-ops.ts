/**
 * The `authentication username` / `authentication password` pair the PPPoE,
 * WWAN and OpenVPN interfaces share, with the mask the wireless interface's
 * secrets use too: its save check and its batch ops.
 *
 * The device needs both leaves or neither and rejects a bare `authentication`
 * node. The config response returns the mask in place of a stored password;
 * the mask is never sent back.
 */
import { requiredLeaf } from "../save-ops";

/** What the config response returns in place of a stored password. */
export const MASKED_SECRET = "***";

/** The two leaves as a form holds them: the username trimmed, the password as typed. */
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
  | "passwordMask"
  | "passwordContainsMask"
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
  const storedPassword = stored.password === MASKED_SECRET;
  if (n.password === MASKED_SECRET && !storedPassword) return { key: "passwordMask", values: { mask: MASKED_SECRET } };
  // Typed around the mask: refused, never stripped, and before the length check.
  if (storedPassword && n.password !== MASKED_SECRET && n.password.includes(MASKED_SECRET)) {
    return { key: "passwordContainsMask", values: { mask: MASKED_SECRET } };
  }
  if (Boolean(n.username) !== Boolean(n.password)) return { key: "authenticationIncomplete" };
  return (
    asciiProblem(n.username, limits.username, "usernameNotAscii", "usernameTooLong") ??
    (n.password === MASKED_SECRET
      ? null
      : asciiProblem(n.password, limits.password, "passwordNotAscii", "passwordTooLong"))
  );
}

/**
 * Ops that turn the loaded pair into the form's. Clearing both removes the
 * node, so the two leaf deletes are never sent. A password left as the mask is
 * not sent.
 */
export function authenticationOps(b: AuthenticationForm, a: AuthenticationForm): AuthenticationOp[] {
  if (!a.username && !a.password) {
    return b.username || b.password ? [{ op: "delete_authentication" }] : [];
  }
  const ops: AuthenticationOp[] = [];
  requiredLeaf(ops, "set_authentication_username", b.username, a.username);
  if (a.password && a.password !== MASKED_SECRET) ops.push({ op: "set_authentication_password", value: a.password });
  return ops;
}
