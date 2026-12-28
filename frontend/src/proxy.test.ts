import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { NextRequest } from "next/server";

// The server's gate: what answers without a login, and what a user who must still set up a
// second factor may reach.

let session: { user: { id: string; twoFactorEnabled?: boolean } } | null = null;
let mustEnroll = false;
let sessionReads = 0;

mock.module("./lib/auth", {
  namedExports: {
    getAuth: async () => ({
      api: {
        getSession: async () => {
          sessionReads += 1;
          return session;
        },
      },
    }),
    userMustEnrollTwoFactor: async () => mustEnroll,
  },
});

/** Where the proxy sends a request for `path`: "through", or the path it redirects to. */
async function ask(path: string): Promise<string> {
  const { default: proxy } = await import("./proxy");
  const response = await proxy(new NextRequest(`http://localhost:3000${path}`));
  const to = response.headers.get("location");
  return to ? new URL(to).pathname + new URL(to).search : "through";
}

beforeEach(() => {
  session = null;
  mustEnroll = false;
  sessionReads = 0;
});

describe("proxy", () => {
  it("lets the public routes through without reading the session", async () => {
    for (const path of ["/login", "/login?signedOut=1", "/onboarding", "/api/auth/get-session", "/api/session/onboarding-status"]) {
      assert.equal(await ask(path), "through", path);
    }
    assert.equal(sessionReads, 0);
  });

  it("sends everything else to the bare login page when there is no login", async () => {
    for (const path of ["/", "/sites", "/console", "/network/nat?tab=source", "/api/session/current", "/api/vyos/ntp/config"]) {
      assert.equal(await ask(path), "/login", path);
    }
  });

  it("lets a signed-in user through", async () => {
    session = { user: { id: "1", twoFactorEnabled: true } };
    mustEnroll = true; // not asked of a user who has a second factor
    for (const path of ["/", "/sites", "/api/vyos/ntp/config"]) {
      assert.equal(await ask(path), "through", path);
    }
  });

  it("holds a user who must still set up a second factor to the login page and what it needs", async () => {
    session = { user: { id: "1" } };
    mustEnroll = true;
    for (const path of ["/login", "/api/auth/two-factor/enable", "/api/session/two-factor-policy", "/api/session/logout-auth"]) {
      assert.equal(await ask(path), "through", path);
    }
    for (const path of ["/", "/sites", "/api/session/current", "/api/vyos/ntp/config", "/api/session/two-factor-policy/x"]) {
      assert.equal(await ask(path), "/login", path);
    }
    mustEnroll = false;
    assert.equal(await ask("/sites"), "through");
  });
});
