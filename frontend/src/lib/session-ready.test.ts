import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { askLogin, saysSignedOut, SESSION_ASK_MS, SESSION_CHECK_MS, SIGNED_OUT_LOGIN } from "./session-ready";
import { sourceCode } from "./test-source";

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

describe("the check", () => {
  it("runs once a minute, and gives a question a third of that to be answered", () => {
    assert.equal(SESSION_CHECK_MS, 60_000);
    assert.equal(SESSION_ASK_MS, 20_000);
  });

  it("has no answer when the request is left hanging, and ends that request", async () => {
    // Raced against a second, so that a question which waits forever fails here instead of hanging the run.
    const within = (ms: number) => new Promise<string>((resolve) => setTimeout(() => resolve("still waiting"), ms));
    let given: AbortSignal | undefined;
    const hanging = (signal: AbortSignal) => {
      given = signal;
      return new Promise<never>(() => {});
    };
    assert.equal(await Promise.race([askLogin(hanging, 30), within(1000)]), "unknown");
    assert.equal(given?.aborted, true);
  });

  it("leaves an answered request alone", async () => {
    let given: AbortSignal | undefined;
    const answer = await askLogin(async (signal) => {
      given = signal;
      return { data: null, error: null };
    }, 60_000);
    assert.equal(answer, "out");
    assert.equal(given?.aborted, false);
  });
});

describe("the login page's reason", () => {
  it("is read from the address SessionWatch goes to", () => {
    assert.equal(saysSignedOut(SIGNED_OUT_LOGIN.slice(SIGNED_OUT_LOGIN.indexOf("?"))), true);
    assert.equal(saysSignedOut(""), false);
    assert.equal(saysSignedOut("?twoFactor=1"), false);
    assert.equal(saysSignedOut("?signedOut=0"), false);
  });

  it("is shown with the password form only, and gives way to an error", () => {
    const page = sourceCode("app/login/page.tsx");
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
  const code = (path: string) => sourceCode(relative(src, path));
  // The login page's path wherever a string can hold it (not inside a longer path, a host
  // name or a file name), or the address SessionWatch goes to, by name.
  const NAMES_LOGIN = /(?<![\w/.-])\/login(?![\w.-])|\bSIGNED_OUT_LOGIN\b/g;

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
    // The app frame is left off those pages and the site manager.
    const frame = code(join(src, "components/layout/AppLayout.tsx"));
    assert.match(frame, /function hasNoAppFrame\(pathname: string\) \{\s*return isPublicRoute\(pathname\) \|\| pathname === "\/sites";/);
    assert.match(frame, /if \(isNestedLayout \|\| hasNoAppFrame\(pathname\)\) \{/);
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
      /if \(!userId && \(await askLogin\(\(signal\) => authClient\.getSession\(\{ fetchOptions: \{ signal \} \}\)\)\) === "out"\) \{\s*return;\s*\}\s*if \(stale\) return;\s*await loadSession\(\);/,
    );
    // The permission read is the store's, through the API client, which raises the login signal.
    assert.match(code(join(src, "store/permissions-store.ts")), /userManagementService\s*\.getMyPermissions\(\)/);
    assert.match(code(join(src, "lib/api/user-management.ts")), /apiClient\.get<MyPermissionsResponse>\("\/user-management\/my-permissions"\)/);
  });
});
