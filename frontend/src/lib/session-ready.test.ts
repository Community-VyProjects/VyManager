import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  askLogin, hookLogin, type Login, type LoginSeen, saysSignedOut, SESSION_CHECK_MS, SIGNED_OUT_LOGIN, watchSession,
} from "./session-ready";

const user = { user: { id: "1" } };

describe("askLogin", () => {
  it("says in or out from an answer", async () => {
    assert.equal(await askLogin(async () => ({ data: user, error: null })), "in");
    assert.equal(await askLogin(async () => ({ data: null, error: null })), "out");
    assert.equal(await askLogin(async () => ({ data: null, error: { status: 401 } })), "out");
  });

  it("does not take a failed request for a sign-out", async () => {
    for (const status of [0, 403, 429, 500, 503]) {
      assert.equal(await askLogin(async () => ({ data: null, error: { status } })), "unknown", String(status));
    }
    assert.equal(await askLogin(async () => ({ data: null, error: {} })), "unknown");
    assert.equal(
      await askLogin(async () => {
        throw new Error("network");
      }),
      "unknown",
    );
  });

  it("does not take a body that is no session for a sign-out", async () => {
    // A proxy's maintenance page comes back with status 200 and no error.
    assert.equal(await askLogin(async () => ({ data: "<!DOCTYPE html><html></html>", error: null })), "unknown");
    assert.equal(await askLogin(async () => ({ data: {}, error: null })), "unknown");
  });
});

describe("hookLogin", () => {
  it("reads the hook as askLogin reads an answer", () => {
    assert.equal(hookLogin({ data: user, error: null, isPending: false }), "in");
    assert.equal(hookLogin({ data: null, error: null, isPending: false }), "out");
    assert.equal(hookLogin({ data: null, error: { status: 401 }, isPending: false }), "out");
    assert.equal(hookLogin({ data: null, error: { status: 500 }, isPending: false }), "unknown");
    assert.equal(hookLogin({ data: "<html></html>", error: null, isPending: false }), "unknown");
  });

  it("says nothing while the hook has no session and is still asking", () => {
    assert.equal(hookLogin({ data: null, error: null, isPending: true }), "unknown");
    assert.equal(hookLogin({ data: undefined, error: null, isPending: true }), "unknown");
    // A session it already holds stays one while it reads again.
    assert.equal(hookLogin({ data: user, error: null, isPending: true }), "in");
  });
});

describe("watchSession", () => {
  // What the page does for each reading of the hook, in order.
  const run = (path: string, ...readings: Login[]) => {
    let seen: LoginSeen = "never";
    return readings.map((login) => {
      const step = watchSession(seen, login, path);
      seen = step.seen;
      return step.then;
    });
  };

  it("leaves once when a login that was there is gone", () => {
    assert.deepEqual(run("/network/nat", "unknown", "in", "in", "out", "out"), ["stay", "stay", "stay", "leave", "stay"]);
  });

  it("leaves every page that needs a login, the ones with a live connection too", () => {
    for (const path of ["/", "/sites", "/console", "/monitoring", "/settings"]) {
      assert.deepEqual(run(path, "in", "out"), ["stay", "leave"], path);
    }
  });

  it("asks the server on a page that never saw a login, as for a tick after sign-in", () => {
    assert.deepEqual(run("/", "unknown", "out", "out", "in"), ["stay", "ask", "ask", "stay"]);
  });

  it("stays while the hook says nothing", () => {
    assert.deepEqual(run("/", "unknown", "unknown"), ["stay", "stay"]);
    assert.deepEqual(run("/", "in", "unknown", "out"), ["stay", "stay", "leave"]);
  });

  it("stays on the pages that need no login, and starts over there", () => {
    assert.deepEqual(run("/login", "in", "out"), ["stay", "stay"]);
    assert.deepEqual(run("/onboarding", "in", "out"), ["stay", "stay"]);
    let step = watchSession("left", "out", "/login");
    assert.deepEqual(step, { seen: "never", then: "stay" });
    // Signed in again after the redirect: the next loss leaves again.
    step = watchSession(step.seen, "in", "/");
    assert.equal(watchSession(step.seen, "out", "/").then, "leave");
  });
});

describe("the check", () => {
  it("runs once a minute", () => {
    assert.equal(SESSION_CHECK_MS, 60_000);
  });
});

describe("the login page's reason", () => {
  const src = join(import.meta.dirname, "..");

  it("is read from the address SessionWatch goes to", () => {
    assert.equal(saysSignedOut(SIGNED_OUT_LOGIN.slice(SIGNED_OUT_LOGIN.indexOf("?"))), true);
    assert.equal(saysSignedOut(""), false);
    assert.equal(saysSignedOut("?twoFactor=1"), false);
    assert.equal(saysSignedOut("?signedOut=0"), false);
  });

  it("is shown with the password form only, and gives way to an error", () => {
    const page = readFileSync(join(src, "app/login/page.tsx"), "utf8");
    assert.match(page, /setSignedOut\(saysSignedOut\(window\.location\.search\)\);/);
    assert.match(
      page,
      /\{signedOut && !error && !forceEnroll && !twoFactorMethods && \(\s*<p className=\{styles\.prompt\} role="status">\{t\("signedOut"\)\}<\/p>\s*\)\}/,
    );
    assert.equal(page.match(/t\("signedOut"\)/g)?.length, 1);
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
  const code = (path: string) =>
    readFileSync(path, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
  // The login page's path in a string of any kind, or the address SessionWatch goes to, by name.
  const NAMES_LOGIN = /[`'"]\/login(?![\w-])|\bSIGNED_OUT_LOGIN\b/g;

  it("is named nowhere but in these places, so nothing else can send a page there", () => {
    const found: Record<string, number> = {};
    for (const path of sources(src)) {
      const count = code(path).match(NAMES_LOGIN)?.length ?? 0;
      if (count) found[relative(src, path).replaceAll("\\", "/")] = count;
    }
    assert.deepEqual(found, {
      // A sign-in that the provider refused comes back to the login page with the reason.
      "app/api/auth/[...all]/route.ts": 1,
      "app/login/page.tsx": 1,
      // Setup is finished, was finished by someone else, or was restored: the user signs in next.
      "app/onboarding/page.tsx": 4,
      // The import, and the one call that leaves.
      "components/auth/SessionWatch.tsx": 2,
      // An example of a URL path for a rule, not this application's page.
      "components/load-balancing/HAProxyRuleModal.tsx": 1,
      // A sign-in that needs its second factor: stays if already there, else goes there.
      "lib/auth-client.ts": 2,
      "lib/login-signal.ts": 1,
      "lib/public-routes.ts": 1,
      // The address and its name, and nothing else.
      "lib/session-ready.ts": 2,
      // The server's own gate: no login, and a second factor not yet set up.
      "proxy.ts": 2,
    });
  });

  it("on a login that is gone is done by SessionWatch, through one function", () => {
    const watch = code(join(src, "components/auth/SessionWatch.tsx"));
    assert.equal(watch.match(/router\.(?:push|replace)\(/g)?.length, 1);
    assert.match(watch, /router\.replace\(SIGNED_OUT_LOGIN\);/);
  });

  it("is mounted for every page, in the root layout", () => {
    assert.match(code(join(src, "app/layout.tsx")), /<body[^>]*>\s*(?:\{[^\n]*\}\s*)?<SessionWatch \/>/);
  });

  it("takes the pages that need no login from the list the proxy reads", () => {
    const proxy = code(join(src, "proxy.ts"));
    assert.match(proxy, /import \{ isPublicRoute \} from "\.\/lib\/public-routes"/);
    assert.match(proxy, /if \(isPublicRoute\(pathname\) \|\| isStaticFile\)/);
    assert.match(code(join(src, "components/auth/SessionWatch.tsx")), /import \{ isPublicRoute \} from "@\/lib\/public-routes"/);
    assert.match(code(join(src, "components/layout/AppLayout.tsx")), /return isPublicRoute\(pathname\) \|\| pathname === "\/sites";/);
  });

  it("is not done by a sign-out button or the dashboard themselves", () => {
    for (const file of ["components/layout/Sidebar.tsx", "app/sites/page.tsx"]) {
      const handler = code(join(src, file)).match(/const handleLogout = async \(\) => \{([\s\S]*?)\n  \};/)?.[1];
      assert.equal(
        handler?.trim(),
        "await signOutFully(activeSession ? () => disconnectFromInstance() : undefined);",
        file,
      );
    }
    const dashboard = code(join(src, "app/page.tsx"));
    assert.match(
      dashboard,
      /if \(!session\?\.user && \(await askLogin\(\(\) => authClient\.getSession\(\)\)\) === "out"\) \{\s*return;\s*\}\s*await loadSession\(\);/,
    );
  });
});
