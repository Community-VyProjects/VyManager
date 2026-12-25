/**
 * The order the first-run setup creates things in, and what a retry skips.
 *
 * The setup is several requests: the admin account, its sign-in, the site, the instance. Once the
 * account exists the backend no longer reports that onboarding is needed, so an attempt that
 * failed at a later step cannot start over. It continues from what is already created.
 */

import { z } from "zod";

import { PASSWORD_MAX, PASSWORD_MIN } from "@/components/user-management/user-form";

/** What earlier attempts of this page already created. */
export interface SetupProgress {
  account: boolean;
  signedIn: boolean;
  siteId: string | null;
}

export const NOTHING_CREATED: SetupProgress = { account: false, signedIn: false, siteId: null };

/**
 * The password lengths the account sign-up takes: the shortest the user forms accept and Better
 * Auth's default longest (`maxPasswordLength`). The password messages name them (`{min}`, `{max}`).
 */
export const PASSWORD_BOUNDS: { min: number; max: number } = { min: PASSWORD_MIN, max: PASSWORD_MAX };

/**
 * Whether the sign-up takes the address: the check Better Auth runs on the request (`z.email()`),
 * so the account step refuses a bad address itself, before anything is sent.
 */
export function adminEmailValid(email: string): boolean {
  return z.email().safeParse(email).success;
}

/** Why the sign-up was refused, as the message key (`onboarding.errors.*`) that says so. */
export type SignUpRefusalKey =
  | "alreadyCompleted"
  | "createAccountFailed"
  | "passwordTooShort"
  | "passwordTooLong"
  | "invalidEmail"
  | "tooManyAttempts";

/** Better Auth's refusal codes the page has its own words for. */
const SIGN_UP_REFUSALS: ReadonlyMap<string, SignUpRefusalKey> = new Map([
  ["PASSWORD_TOO_SHORT", "passwordTooShort"],
  ["PASSWORD_TOO_LONG", "passwordTooLong"],
  ["INVALID_EMAIL", "invalidEmail"],
  // An account exists: someone else completed onboarding meanwhile.
  ["USER_ALREADY_EXISTS", "alreadyCompleted"],
  ["USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", "alreadyCompleted"],
]);

/**
 * The page's own message for a refused sign-up, from the refusal's code and HTTP status: the
 * auth library's English text is never shown. A refusal it has no words for is the plain failure.
 * The auth route answers 403 with no code once onboarding is complete; a 403 that carries a code
 * is the library's own (an origin it does not trust) and is not that.
 */
export function signUpRefusalKey(refusal: { code?: string; status?: number }): SignUpRefusalKey {
  if (refusal.status === 429) return "tooManyAttempts";
  if (refusal.status === 403 && !refusal.code) return "alreadyCompleted";
  return SIGN_UP_REFUSALS.get(refusal.code ?? "") ?? "createAccountFailed";
}

/** A step that answered no, as the message key (`onboarding.errors.*`) that says so. */
export interface SetupRefusal {
  key: "signInFailed" | SignUpRefusalKey;
}

/** The requests of the setup. A request that fails throws; the two auth steps answer a refusal. */
export interface SetupSteps {
  needsOnboarding: () => Promise<boolean>;
  /** Null when the account was created, else why it was refused. */
  signUp: () => Promise<SignUpRefusalKey | null>;
  /** Whether the sign-in worked. */
  signIn: () => Promise<boolean>;
  /** The id of the created site. */
  createSite: () => Promise<string>;
  createInstance: (siteId: string) => Promise<void>;
}

/**
 * Run the steps not done yet, telling `record` after each one that created something. Answers the
 * refusal that stopped it, or null when everything asked for exists. A throwing step leaves the
 * progress recorded so far, so the next call continues after it.
 */
export async function runSetup(
  done: SetupProgress,
  plan: { site: boolean; instance: boolean },
  steps: SetupSteps,
  record: (progress: SetupProgress) => void,
): Promise<SetupRefusal | null> {
  let progress = done;
  const advance = (change: Partial<SetupProgress>) => {
    progress = { ...progress, ...change };
    record(progress);
  };

  if (!progress.account) {
    // Someone else may have completed onboarding while this form was open.
    if (!(await steps.needsOnboarding())) return { key: "alreadyCompleted" };
    const refused = await steps.signUp();
    if (refused !== null) return { key: refused };
    advance({ account: true });
  }
  if (!progress.signedIn) {
    if (!(await steps.signIn())) return { key: "signInFailed" };
    advance({ signedIn: true });
  }
  if (!plan.site) return null;
  if (progress.siteId === null) advance({ siteId: await steps.createSite() });
  if (plan.instance && progress.siteId !== null) await steps.createInstance(progress.siteId);
  return null;
}
