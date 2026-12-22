/**
 * The order the first-run setup creates things in, and what a retry skips.
 *
 * The setup is several requests: the admin account, its sign-in, the site, the instance. Once the
 * account exists the backend no longer reports that onboarding is needed, so an attempt that
 * failed at a later step cannot start over. It continues from what is already created.
 */

/** What earlier attempts of this page already created. */
export interface SetupProgress {
  account: boolean;
  signedIn: boolean;
  siteId: string | null;
}

export const NOTHING_CREATED: SetupProgress = { account: false, signedIn: false, siteId: null };

/** A step that answered no. `detail` is the text the sign-up refusal came with, if any. */
export interface SetupRefusal {
  key: "alreadyCompleted" | "createAccountFailed" | "signInFailed";
  detail?: string;
}

/** The requests of the setup. A request that fails throws; the two auth steps answer a refusal. */
export interface SetupSteps {
  needsOnboarding: () => Promise<boolean>;
  /** Null when the account was created, else the refusal's text ("" when it has none). */
  signUp: () => Promise<string | null>;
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
    const refusal = await steps.signUp();
    if (refusal !== null) return { key: "createAccountFailed", detail: refusal };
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
