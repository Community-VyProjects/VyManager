import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { confirmLoggedIn, watchSession } from "./session-ready";

describe("confirmLoggedIn", () => {
  it("trusts a hook session with a user", async () => {
    let fetched = false;
    const ok = await confirmLoggedIn({ user: { id: "1" } }, async () => {
      fetched = true;
      return { data: null };
    });
    assert.equal(ok, true);
    assert.equal(fetched, false);
  });

  it("refetches when the hook has no user", async () => {
    const ok = await confirmLoggedIn(null, async () => ({ data: { user: { id: "1" } } }));
    assert.equal(ok, true);
  });

  it("is logged out when refetch has no user", async () => {
    const ok = await confirmLoggedIn(undefined, async () => ({ data: null }));
    assert.equal(ok, false);
  });
});

describe("watchSession", () => {
  const user = { user: { id: "1" } };
  // What the page does for each answer of the session hook, in order.
  const run = (path: string, ...answers: (typeof user | null | "pending")[]) => {
    let signedIn = false;
    return answers.map((answer) => {
      const step = watchSession(signedIn, answer === "pending" ? null : answer, answer === "pending", path);
      signedIn = step.signedIn;
      return step.leave;
    });
  };

  it("leaves once when a session that was there is gone", () => {
    assert.deepEqual(run("/network/nat", "pending", user, user, null, null), [false, false, false, true, false]);
  });

  it("stays while there never was a session, as for a tick after sign-in", () => {
    assert.deepEqual(run("/", "pending", null, user), [false, false, false]);
    // Signed in again after an expiry: the empty tick counts as a new start.
    assert.deepEqual(run("/", user, null, null, user), [false, true, false, false]);
  });

  it("stays on the login and onboarding pages", () => {
    assert.deepEqual(run("/login", user, null), [false, false]);
    assert.deepEqual(run("/onboarding", user, null), [false, false]);
  });

  it("leaves a page with a live connection only when the user goes to another page", () => {
    for (const path of ["/console", "/monitoring"]) {
      const step = watchSession(true, null, false, path);
      assert.deepEqual(step, { signedIn: true, leave: false });
      assert.equal(watchSession(step.signedIn, null, false, "/network/nat").leave, true);
    }
  });
});
