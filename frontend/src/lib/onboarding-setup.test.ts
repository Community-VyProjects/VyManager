import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";

import { accountEmailValid, PASSWORD_BOUNDS } from "./account-rules";
import {
  NOTHING_CREATED,
  runSetup,
  signUpRefusalKey,
  type SetupProgress,
  type SetupSteps,
} from "./onboarding-setup";

/** Steps that all work and note the order they ran in; `change` replaces some. */
function recordingSteps(change: Partial<SetupSteps> = {}): { steps: SetupSteps; ran: string[] } {
  const ran: string[] = [];
  const note = <T>(name: string, answer: T) => async () => {
    ran.push(name);
    return answer;
  };
  const steps: SetupSteps = {
    needsOnboarding: note("needsOnboarding", true),
    signUp: note("signUp", null),
    signIn: note("signIn", true),
    createSite: note("createSite", "site-1"),
    createInstance: async (siteId) => {
      ran.push(`createInstance ${siteId}`);
    },
    ...change,
  };
  return { steps, ran };
}

const FULL = { site: true, instance: true };

describe("the first-run setup", () => {
  it("checks onboarding is still needed, then creates the account, the sign-in, the site and the instance", async () => {
    const { steps, ran } = recordingSteps();
    const recorded: SetupProgress[] = [];
    assert.equal(await runSetup(NOTHING_CREATED, FULL, steps, (p) => recorded.push(p)), null);
    assert.deepEqual(ran, ["needsOnboarding", "signUp", "signIn", "createSite", "createInstance site-1"]);
    assert.deepEqual(recorded, [
      { account: true, signedIn: false, siteId: null },
      { account: true, signedIn: true, siteId: null },
      { account: true, signedIn: true, siteId: "site-1" },
    ]);
  });

  it("creates only the account on an appliance, and no instance when the step is skipped", async () => {
    const appliance = recordingSteps();
    assert.equal(await runSetup(NOTHING_CREATED, { site: false, instance: false }, appliance.steps, () => {}), null);
    assert.deepEqual(appliance.ran, ["needsOnboarding", "signUp", "signIn"]);
    const skipped = recordingSteps();
    assert.equal(await runSetup(NOTHING_CREATED, { site: true, instance: false }, skipped.steps, () => {}), null);
    assert.deepEqual(skipped.ran, ["needsOnboarding", "signUp", "signIn", "createSite"]);
  });

  it("stops before creating anything when onboarding was completed meanwhile", async () => {
    const { steps, ran } = recordingSteps({ needsOnboarding: async () => false });
    const recorded: SetupProgress[] = [];
    assert.deepEqual(await runSetup(NOTHING_CREATED, FULL, steps, (p) => recorded.push(p)), { key: "alreadyCompleted" });
    assert.deepEqual(ran, []);
    assert.deepEqual(recorded, []);
  });

  it("answers a refused sign-up and a refused sign-in with their message keys, keeping what exists", async () => {
    const refusedSignUp = recordingSteps({ signUp: async () => "passwordTooLong" });
    const none: SetupProgress[] = [];
    assert.deepEqual(await runSetup(NOTHING_CREATED, FULL, refusedSignUp.steps, (p) => none.push(p)), {
      key: "passwordTooLong",
    });
    assert.deepEqual(none, []);

    const refusedSignIn = recordingSteps({ signIn: async () => false });
    const recorded: SetupProgress[] = [];
    assert.deepEqual(await runSetup(NOTHING_CREATED, FULL, refusedSignIn.steps, (p) => recorded.push(p)), {
      key: "signInFailed",
    });
    assert.deepEqual(recorded, [{ account: true, signedIn: false, siteId: null }]);
    assert.deepEqual(refusedSignIn.ran, ["needsOnboarding", "signUp"]);
  });

  it("retries a failed instance without asking whether onboarding is needed or creating anything twice", async () => {
    let fail = true;
    const { steps, ran } = recordingSteps({
      createInstance: async (siteId) => {
        ran.push(`createInstance ${siteId}`);
        if (fail) throw new Error("refused host");
      },
    });
    let progress = NOTHING_CREATED;
    const record = (p: SetupProgress) => {
      progress = p;
    };
    await assert.rejects(runSetup(progress, FULL, steps, record), /refused host/);
    assert.deepEqual(progress, { account: true, signedIn: true, siteId: "site-1" });

    fail = false;
    ran.length = 0;
    assert.equal(await runSetup(progress, FULL, steps, record), null);
    assert.deepEqual(ran, ["createInstance site-1"]);

    // Skipping the instance after the failure has nothing left to create.
    ran.length = 0;
    assert.equal(await runSetup(progress, { site: true, instance: false }, steps, record), null);
    assert.deepEqual(ran, []);
  });

  it("retries a failed site with the account kept, and a failed sign-in without a second sign-up", async () => {
    let fail = true;
    const { steps, ran } = recordingSteps({
      createSite: async () => {
        ran.push("createSite");
        if (fail) throw new Error("no site");
        return "site-2";
      },
    });
    let progress = NOTHING_CREATED;
    const record = (p: SetupProgress) => {
      progress = p;
    };
    await assert.rejects(runSetup(progress, FULL, steps, record), /no site/);
    assert.deepEqual(progress, { account: true, signedIn: true, siteId: null });
    fail = false;
    ran.length = 0;
    assert.equal(await runSetup(progress, FULL, steps, record), null);
    assert.deepEqual(ran, ["createSite", "createInstance site-2"]);

    const signIn = recordingSteps();
    assert.equal(await runSetup({ account: true, signedIn: false, siteId: null }, FULL, signIn.steps, () => {}), null);
    assert.deepEqual(signIn.ran, ["signIn", "createSite", "createInstance site-1"]);
  });

  it("is what the onboarding page runs, from the progress it keeps", () => {
    const page = readFileSync("src/app/onboarding/page.tsx", "utf8");
    assert.match(page, /await runSetup\(\s*created,/);
    assert.match(page, /useState<SetupProgress>\(NOTHING_CREATED\)/);
    // Asked when the page opens and before the account is created, never on a retry after that.
    assert.equal(page.match(/sessionService\.getOnboardingStatus\(\)/g)?.length, 2);
    assert.match(page, /needsOnboarding: async \(\) => \(await sessionService\.getOnboardingStatus\(\)\)\.needs_onboarding,/);
    // A step that already created its part is closed: its fields, and the way back to it.
    assert.match(page, /<fieldset disabled=\{loading \|\| created\.account\}/);
    assert.match(page, /<fieldset disabled=\{loading \|\| created\.siteId !== null\}/);
    assert.match(page, /onClick=\{\(\) => setStep\(1\)\}\n\s*className="flex-1"\n\s*disabled=\{isSubmitting \|\| created\.account\}/);
    assert.match(page, /onClick=\{\(\) => setStep\(2\)\}\n\s*className="flex-1"\n\s*disabled=\{isSubmitting \|\| created\.siteId !== null\}/);
    // What is sent is what the checks read: trimmed.
    assert.match(page, /name: adminData\.name\.trim\(\),/);
    assert.match(page, /sessionService\.createSite\(buildSiteCreate\(siteData\)\)/);
  });

  it("keeps no instance or site form of its own: the drafts, checks and payloads are the dialogs'", () => {
    const page = readFileSync("src/app/onboarding/page.tsx", "utf8");
    assert.match(page, /useState<SiteDraft>\(emptySiteDraft\)/);
    assert.match(page, /useState<InstanceDraft>\(emptyInstanceDraft\)/);
    assert.match(page, /validateSiteDraft\(siteData\)/);
    assert.match(page, /validateNewInstance\(instanceData\) \?\? httpConfirmProblem\(instanceData, httpConfirmed\)/);
    assert.match(page, /sessionService\.createInstance\(buildInstanceCreate\(instanceData, siteId\)\)/);
    // No payload written by hand, and no number read out of the port field.
    assert.doesNotMatch(page, /api_key:|site_id:|parseInt|type="number"/);
    // A refused sign-up is said in the page's language, not in the auth library's text.
    assert.doesNotMatch(page, /error\.message|refusal\.detail/);
    assert.match(page, /return result\.error \? signUpRefusalKey\(result\.error\) : null;/);
    assert.match(page, /setError\(t\(`errors\.\$\{refusal\.key\}`, PASSWORD_BOUNDS\)\)/);
  });

  it("says a refused sign-up in the page's own words: by code, by status, else the plain failure", () => {
    assert.equal(signUpRefusalKey({ code: "PASSWORD_TOO_SHORT", status: 400 }), "passwordTooShort");
    assert.equal(signUpRefusalKey({ code: "PASSWORD_TOO_LONG", status: 400 }), "passwordTooLong");
    assert.equal(signUpRefusalKey({ code: "INVALID_EMAIL", status: 400 }), "invalidEmail");
    assert.equal(signUpRefusalKey({ status: 429 }), "tooManyAttempts");
    // An account that exists, or the auth route's 403 with no code: onboarding was completed meanwhile.
    assert.equal(signUpRefusalKey({ code: "USER_ALREADY_EXISTS", status: 422 }), "alreadyCompleted");
    assert.equal(signUpRefusalKey({ code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", status: 422 }), "alreadyCompleted");
    assert.equal(signUpRefusalKey({ status: 403 }), "alreadyCompleted");
    // The library's own 403 (an origin it does not trust) is not that: no account was created.
    for (const code of ["INVALID_ORIGIN", "MISSING_OR_NULL_ORIGIN", "CROSS_SITE_NAVIGATION_LOGIN_BLOCKED"]) {
      assert.equal(signUpRefusalKey({ code, status: 403 }), "createAccountFailed", code);
    }
    assert.equal(signUpRefusalKey({ code: "FAILED_TO_CREATE_USER", status: 422 }), "createAccountFailed");
    // A request body the library refuses is not said to be any one field's fault.
    assert.equal(signUpRefusalKey({ code: "VALIDATION_ERROR", status: 400 }), "createAccountFailed");
    assert.equal(signUpRefusalKey({ code: "constructor" }), "createAccountFailed");
    assert.equal(signUpRefusalKey({}), "createAccountFailed");

    assert.deepEqual(PASSWORD_BOUNDS, { min: 8, max: 128 });
    const page = readFileSync("src/app/onboarding/page.tsx", "utf8");
    // The account step checks the address as the sign-up request does, so a bad one is refused
    // there with its own message and never comes back as a refused request body.
    for (const email of ["admin@example.c", "a..b@example.com", "admin@exa_mple.com", "ädmin@example.com", "admin", " admin@example.com", ""]) {
      assert.equal(accountEmailValid(email), false, email);
    }
    assert.equal(accountEmailValid("admin@example.com"), true);
    assert.match(page, /if \(!accountEmailValid\(adminData\.email\)\) \{\n\s*setError\(t\("errors\.invalidEmail"\)\);/);
    assert.match(page, /email: adminData\.email,/);
    assert.doesNotMatch(page, /emailRegex/);
    // The account step refuses both lengths before any request, with the bounds the messages name.
    assert.match(page, /adminData\.password\.length < PASSWORD_BOUNDS\.min\) \{\n\s*setError\(t\("errors\.passwordTooShort", PASSWORD_BOUNDS\)\);/);
    assert.match(page, /adminData\.password\.length > PASSWORD_BOUNDS\.max\) \{\n\s*setError\(t\("errors\.passwordTooLong", PASSWORD_BOUNDS\)\);/);
    assert.match(page, /t\("admin\.passwordHint", PASSWORD_BOUNDS\)/);
    // Every refusal key has its message in both locales, and no password message writes a length of its own.
    const keys = [
      "alreadyCompleted",
      "signInFailed",
      "createAccountFailed",
      "passwordTooShort",
      "passwordTooLong",
      "invalidEmail",
      "tooManyAttempts",
    ];
    for (const locale of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${locale}/onboarding.json`, "utf8"));
      for (const key of keys) assert.equal(typeof words.errors[key], "string", `${locale} ${key}`);
      assert.match(words.errors.passwordTooShort, /\{min\}/, locale);
      assert.match(words.errors.passwordTooLong, /\{max\}/, locale);
      assert.match(words.admin.passwordHint, /\{min\}/, locale);
      for (const text of [words.errors.passwordTooShort, words.errors.passwordTooLong, words.admin.passwordHint]) {
        assert.doesNotMatch(text, /\d/, locale);
      }
    }
  });
});
