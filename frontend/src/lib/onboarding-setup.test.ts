import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";

import { NOTHING_CREATED, runSetup, type SetupProgress, type SetupSteps } from "./onboarding-setup";
import { randomHex } from "./random-hex";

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

  it("answers a refused sign-up with its text and a refused sign-in, keeping what exists", async () => {
    const refusedSignUp = recordingSteps({ signUp: async () => "refused" });
    const none: SetupProgress[] = [];
    assert.deepEqual(await runSetup(NOTHING_CREATED, FULL, refusedSignUp.steps, (p) => none.push(p)), {
      key: "createAccountFailed",
      detail: "refused",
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
});

describe("random hex", () => {
  it("is two lowercase hex digits for each byte the generator filled", () => {
    assert.equal(randomHex(4, (bytes) => bytes.forEach((_, index) => (bytes[index] = index * 16 + index))), "00112233");
    assert.equal(randomHex(2, (bytes) => bytes.fill(255)), "ffff");
    assert.equal(randomHex(0), "");
  });

  it("comes from the browser's generator when none is given", () => {
    const first = randomHex(32);
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.notEqual(first, randomHex(32));
  });
});
