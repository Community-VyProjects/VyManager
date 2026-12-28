import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  askLogin, confirmLoggedIn, type LoginSeen, saysSignedOut, SIGNED_OUT_LOGIN, watchSession,
} from "./session-ready";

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

describe("askLogin", () => {
  it("says in or out from an answer", async () => {
    assert.equal(await askLogin(async () => ({ data: { user: { id: "1" } }, error: null })), "in");
    assert.equal(await askLogin(async () => ({ data: null, error: null })), "out");
    assert.equal(await askLogin(async () => ({ data: null, error: { status: 401 } })), "out");
  });

  it("does not take a failed request for a sign-out", async () => {
    assert.equal(await askLogin(async () => ({ data: null, error: { status: 500 } })), "unknown");
    assert.equal(await askLogin(async () => ({ data: null, error: { status: 429 } })), "unknown");
    assert.equal(await askLogin(async () => ({ data: null, error: {} })), "unknown");
    assert.equal(
      await askLogin(async () => {
        throw new Error("network");
      }),
      "unknown",
    );
  });
});

describe("watchSession", () => {
  const user = { user: { id: "1" } };
  type Answer = typeof user | null | "pending" | number;
  // What the page does for each answer of the session hook, in order. A number is a failed request's status.
  const run = (path: string, ...answers: Answer[]) => {
    let seen: LoginSeen = "never";
    return answers.map((answer) => {
      const step = watchSession(
        seen,
        {
          data: answer === "pending" || typeof answer === "number" ? null : answer,
          error: typeof answer === "number" ? { status: answer } : null,
          isPending: answer === "pending",
        },
        path,
      );
      seen = step.seen;
      return step.then;
    });
  };

  it("leaves once when a login that was there is gone", () => {
    assert.deepEqual(run("/network/nat", "pending", user, user, null, null), ["stay", "stay", "stay", "leave", "stay"]);
    assert.deepEqual(run("/", user, 401, 401), ["stay", "leave", "stay"]);
  });

  it("leaves every page that needs a login, the ones with a live connection too", () => {
    for (const path of ["/", "/sites", "/console", "/monitoring", "/settings"]) {
      assert.deepEqual(run(path, user, null), ["stay", "leave"], path);
    }
  });

  it("asks the server on a page that never saw a login, as for a tick after sign-in", () => {
    assert.deepEqual(run("/", "pending", null, null, user), ["stay", "ask", "ask", "stay"]);
  });

  it("does not take a failed request for a sign-out", () => {
    assert.deepEqual(run("/", "pending", 500, 0, 429), ["stay", "stay", "stay", "stay"]);
    assert.deepEqual(run("/", user, 500, null), ["stay", "stay", "leave"]);
  });

  it("stays on the pages that need no login, and starts over there", () => {
    assert.deepEqual(run("/login", user, null), ["stay", "stay"]);
    assert.deepEqual(run("/onboarding", user, null), ["stay", "stay"]);
    let step = watchSession("left", { data: null, isPending: false }, "/login");
    assert.deepEqual(step, { seen: "never", then: "stay" });
    // Signed in again after the redirect: the next loss leaves again.
    step = watchSession(step.seen, { data: user, isPending: false }, "/");
    assert.equal(watchSession(step.seen, { data: null, isPending: false }, "/").then, "leave");
  });
});

describe("the login page's reason", () => {
  it("is read from the address SessionWatch goes to", () => {
    assert.equal(saysSignedOut(SIGNED_OUT_LOGIN.slice(SIGNED_OUT_LOGIN.indexOf("?"))), true);
    assert.equal(saysSignedOut(""), false);
    assert.equal(saysSignedOut("?twoFactor=1"), false);
    assert.equal(saysSignedOut("?signedOut=0"), false);
  });
});

describe("going to the login page", () => {
  const src = join(import.meta.dirname, "..");
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sources(path);
      return /\.tsx?$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : [];
    });
  // Client code that navigates to the login page, by any router call or address assignment.
  const NAVIGATES = /(?:\.(?:push|replace)\(|location\.(?:href|pathname)\s*=|location\.(?:assign|replace)\()\s*[`'"]\/login/;

  it("on a login that is gone is done by SessionWatch alone", () => {
    const found = sources(src)
      .filter((path) => NAVIGATES.test(readFileSync(path, "utf8")))
      .map((path) => relative(src, path).replaceAll("\\", "/"))
      .sort();
    // Each of these goes there for another reason, from a page that needs no login.
    assert.deepEqual(found, [
      "app/onboarding/page.tsx", // setup is finished or was restored: the user signs in next
      "lib/auth-client.ts", // a sign-in that needs its second factor
    ]);
    const watch = readFileSync(join(src, "components/auth/SessionWatch.tsx"), "utf8");
    assert.match(watch, /router\.replace\(SIGNED_OUT_LOGIN\)/);
  });

  it("is mounted for every page, in the root layout", () => {
    assert.match(readFileSync(join(src, "app/layout.tsx"), "utf8"), /<SessionWatch \/>/);
  });

  it("takes the pages that need no login from the list the proxy reads", () => {
    const proxy = readFileSync(join(src, "proxy.ts"), "utf8");
    assert.match(proxy, /import \{ isPublicRoute \} from "\.\/lib\/public-routes"/);
    assert.match(proxy, /if \(isPublicRoute\(pathname\) \|\| isStaticFile\)/);
    assert.doesNotMatch(proxy, /publicRoutes/);
  });
});
