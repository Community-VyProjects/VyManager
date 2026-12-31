import assert from "node:assert/strict";
import { after, beforeEach, describe, it, mock } from "node:test";
import { JSDOM } from "jsdom";

// The real component and the real better-auth client, with the network, the router and the
// minute timer in the test's hands.

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/network/nat" });
for (const [name, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

const went: string[] = [];
let pathname = "/network/nat";
const router = {
  replace: (to: string) => went.push(to),
  push: (to: string) => went.push(`push ${to}`),
};
mock.module("next/navigation", { namedExports: { useRouter: () => router, usePathname: () => pathname } });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const signedIn = () => json({ session: { id: "s", expiresAt: "2030-01-01T00:00:00Z" }, user: { id: "1", email: "a@b.c" } });
const signedOut = () => json(null);
const failing = () => json({}, 500);

let answer: () => Response | Promise<Response> = signedIn;
// When set, what the hook's own request gets (it asks without disableRefresh); the watch's asks get `answer`.
let byHook: (() => Response) | null = null;
const asked: string[] = [];
const realFetch = globalThis.fetch;
const signals: AbortSignal[] = [];
globalThis.fetch = (async (input: unknown, init?: { signal?: AbortSignal | null }) => {
  const url = String((input as { url?: string }).url ?? input);
  asked.push(url);
  const signal = init?.signal ?? (input as { signal?: AbortSignal }).signal;
  if (signal) signals.push(signal);
  return byHook && !url.includes("disableRefresh") ? byHook() : answer();
}) as typeof fetch;

// The minute timer and the time a question may stay open: kept aside, and run by the test.
const minutes = new Map<() => void, number>();
const waits = new Set<() => void>();
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
globalThis.setInterval = ((run: () => void, ms: number) => {
  if (ms < 10_000) return realSetInterval(run, ms);
  minutes.set(run, ms);
  return run;
}) as never;
globalThis.clearInterval = ((handle: unknown) => {
  if (typeof handle === "function") minutes.delete(handle as () => void);
  else realClearInterval(handle as never);
}) as never;
globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => {
  if (ms === undefined || ms < 10_000) return realSetTimeout(run, ms, ...rest);
  waits.add(run);
  return run;
}) as never;
globalThis.clearTimeout = ((handle: unknown) => {
  if (typeof handle === "function") waits.delete(handle as () => void);
  else realClearTimeout(handle as never);
}) as never;

after(() => {
  globalThis.fetch = realFetch;
  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;
  globalThis.setTimeout = realSetTimeout;
  globalThis.clearTimeout = realClearTimeout;
});

import * as React from "react";
import { createRoot } from "react-dom/client";
import { holdPage, notifyLoginQuestioned } from "@/lib/login-signal";
import { SIGNED_OUT_LOGIN } from "@/lib/session-ready";

const settle = (ms = 60) =>
  React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const theQuestionTimesOut = async () => {
  await React.act(async () => {
    for (const run of [...waits]) run();
  });
  await settle();
};
const aMinutePasses = async () => {
  await React.act(async () => {
    for (const run of [...minutes.keys()]) run();
  });
  await settle();
};
const signal = async () => {
  await React.act(async () => notifyLoginQuestioned());
  await settle();
};

type Root = ReturnType<typeof createRoot>;
let root: Root | null = null;

/** Opens a page with the watch on it, the first session request answered by `first`. */
async function open(path: string, first: () => Response | Promise<Response>): Promise<Root> {
  if (root) {
    const previous = root;
    await React.act(async () => previous.unmount());
    await settle(20);
  }
  pathname = path;
  dom.reconfigure({ url: `http://localhost:3000${path}` });
  answer = first;
  went.length = 0;
  asked.length = 0;
  // Loaded here: the component must meet the router mocked above.
  const { SessionWatch } = await import("./SessionWatch");
  // The session store outlives a page: start it as a newly loaded page has it.
  const { authClient } = await import("@/lib/auth-client");
  const store = authClient.$store.atoms.session;
  store.set({ ...store.get(), data: null, error: null, isPending: true });
  authClient.$store.notify("$sessionSignal");
  const opened = createRoot(document.createElement("div"));
  root = opened;
  await React.act(async () => opened.render(React.createElement(SessionWatch)));
  await settle();
  return opened;
}

beforeEach(() => {
  assert.equal(minutes.size <= 1, true);
});

describe("SessionWatch", () => {
  it("asks every minute without moving the session's expiry, and stays while the login is good", async () => {
    await open("/network/nat", signedIn);
    assert.deepEqual([...minutes.values()], [60_000]);
    // While the hook is still reading the session, the watch does not ask beside it.
    assert.deepEqual(asked.filter((url) => url.includes("disableRefresh")), []);
    asked.length = 0;
    await aMinutePasses();
    await aMinutePasses();
    assert.deepEqual(asked, [
      "http://localhost:3000/api/auth/get-session?disableRefresh=true",
      "http://localhost:3000/api/auth/get-session?disableRefresh=true",
    ]);
    assert.deepEqual(went, []);
    // An answered question leaves no timer behind.
    assert.equal(waits.size, 0);
  });

  it("goes to the login page at the check after the login is gone", async () => {
    await open("/network/nat", signedIn);
    answer = signedOut;
    assert.deepEqual(went, []);
    await aMinutePasses();
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("lets go of the router session when the login page opens or another user is signed in, and only then", async () => {
    const { useSessionStore } = await import("@/store/session-store");
    const { authClient } = await import("@/lib/auth-client");
    const shown = () => useSessionStore.getState().activeSession?.instance_id ?? null;
    const connected = () => React.act(async () => useSessionStore.setState({ activeSession: { instance_id: "one" } as never }));
    await open("/network/nat", signedIn);
    await connected();
    authClient.$store.notify("$sessionSignal");
    await settle();
    assert.equal(shown(), "one"); // the same user, read again
    byHook = () => json({ session: { id: "t", expiresAt: "2030-01-01T00:00:00Z" }, user: { id: "2", email: "b@b.c" } });
    authClient.$store.notify("$sessionSignal");
    await settle();
    byHook = null;
    assert.notEqual(shown(), "one");
    await connected();
    await open("/login", signedOut);
    assert.equal(shown(), null);
  });

  it("asks at once when a request questions the login", async () => {
    await open("/console", signedIn);
    answer = signedOut;
    await signal();
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("asks once for many questions at a time", async () => {
    await open("/network/nat", signedIn);
    asked.length = 0;
    await React.act(async () => {
      notifyLoginQuestioned();
      notifyLoginQuestioned();
      notifyLoginQuestioned();
    });
    await settle();
    assert.equal(asked.length, 1);
    await signal();
    assert.equal(asked.length, 2);
  });

  it("stays through a check that failed, and leaves at a later one that says the login is gone", async () => {
    await open("/network/nat", signedIn);
    answer = failing;
    await aMinutePasses();
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    await aMinutePasses();
    await signal();
    assert.deepEqual(went, []);
    answer = signedOut;
    await aMinutePasses();
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("keeps checking a page whose first session request failed", async () => {
    await open("/network/nat", failing);
    assert.deepEqual(went, []);
    assert.equal(minutes.size, 1);
    answer = signedOut;
    await aMinutePasses();
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("asks the server when the hook has no session, and stays when the server knows the login", async () => {
    // The tick after sign-in: the hook says none, the server says the user is in.
    byHook = signedOut;
    await open("/sites", signedIn);
    assert.equal(asked.filter((url) => url.endsWith("disableRefresh=true")).length, 1);
    assert.deepEqual(went, []);
    byHook = null;

    await open("/sites", signedOut);
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("does not leave on the hook's word alone", async () => {
    const { authClient } = await import("@/lib/auth-client");
    await open("/network/nat", signedIn);
    // The hook loses its session, as after a sign-out elsewhere, but the server still knows the login.
    byHook = signedOut;
    asked.length = 0;
    await React.act(async () => authClient.$store.notify("$sessionSignal"));
    await settle();
    byHook = null;
    assert.equal(asked.filter((url) => url.endsWith("disableRefresh=true")).length, 1);
    assert.deepEqual(went, []);
  });

  it("leaves when the hook itself learns the login is gone", async () => {
    const { authClient } = await import("@/lib/auth-client");
    await open("/network/nat", signedIn);
    answer = signedOut;
    await React.act(async () => {
      await authClient.signOut();
    });
    await settle();
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("does nothing on a page that needs no login", async () => {
    for (const path of ["/login", "/onboarding"]) {
      await open(path, signedOut);
      assert.equal(minutes.size, 0, path);
      asked.length = 0;
      await signal();
      assert.deepEqual(asked, [], path);
      assert.deepEqual(went, [], path);
    }
  });

  it("does not leave again once the page is the login page", async () => {
    await open("/network/nat", signedIn);
    answer = async () => {
      // The answer comes after the page has moved on.
      dom.reconfigure({ url: "http://localhost:3000/login" });
      return signedOut();
    };
    await aMinutePasses();
    assert.deepEqual(went, []);
  });

  it("keeps a held page, and leaves when the hold ends", async () => {
    await open("/sites", signedIn);
    const endHold = holdPage();
    answer = signedOut;
    await aMinutePasses();
    await signal();
    assert.deepEqual(went, []);
    await React.act(async () => endHold());
    await settle();
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("goes on watching one page after another, as the root layout does", async () => {
    const opened = await open("/login", signedOut);
    const goTo = async (path: string) => {
      pathname = path;
      dom.reconfigure({ url: `http://localhost:3000${path}` });
      const { SessionWatch } = await import("./SessionWatch");
      await React.act(async () => opened.render(React.createElement(SessionWatch)));
      await settle();
    };
    assert.equal(minutes.size, 0);
    // Signed in on the login page and pushed on: the hook lags, the server knows the login.
    answer = signedIn;
    await goTo("/");
    assert.equal(minutes.size, 1);
    assert.deepEqual(went, []);
    await goTo("/login");
    assert.equal(minutes.size, 0);
    await goTo("/sites");
    assert.equal(minutes.size, 1);
    answer = signedOut;
    await aMinutePasses();
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("is not stopped by a question that is never answered", async () => {
    await open("/network/nat", signedIn);
    answer = () => new Promise<Response>(() => {});
    await aMinutePasses();
    await aMinutePasses();
    await signal();
    assert.deepEqual(went, []);
    assert.equal(waits.size, 1);
    assert.equal(signals.at(-1)?.aborted, false);
    answer = signedOut;
    await theQuestionTimesOut();
    // The request left hanging is ended, and the page stays: no answer is not a sign-out.
    assert.equal(signals.at(-1)?.aborted, true);
    assert.deepEqual(went, []);
    await aMinutePasses();
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("keeps a page that came to be held while the question was open", async () => {
    await open("/sites", signedIn);
    let give: (response: Response) => void = () => {};
    answer = () => new Promise<Response>((resolve) => (give = resolve));
    await signal();
    const endHold = holdPage();
    await React.act(async () => give(signedOut()));
    await settle();
    assert.deepEqual(went, []);
    answer = signedOut;
    await React.act(async () => endHold());
    await settle();
    assert.deepEqual(went, [SIGNED_OUT_LOGIN]);
  });

  it("stops asking when it is taken off the page", async () => {
    const opened = await open("/network/nat", signedIn);
    await React.act(async () => opened.unmount());
    root = null;
    assert.equal(minutes.size, 0);
    asked.length = 0;
    await signal();
    assert.deepEqual(asked, []);
  });
});
