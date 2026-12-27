/**
 * What a VyManager account's password and email must be. The auth configuration, the account route,
 * the first-run setup and the user form all read these, so none of them takes what another refuses.
 */

import { z } from "zod";
import type { NumberRange } from "./validators/number-range";

/** The shortest and the longest password; the backend's `CreateUserRequest` has the same limits. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** Both lengths, as the values the password messages name (`{min}`, `{max}`). */
export const PASSWORD_BOUNDS: NumberRange = { min: PASSWORD_MIN, max: PASSWORD_MAX };

/** Whether an account can have the address: the check Better Auth runs on a sign-up and on every sign-in. */
export function accountEmailValid(email: string): boolean {
  return z.email().safeParse(email).success;
}
