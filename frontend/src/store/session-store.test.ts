import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { sessionService, type ActiveSession } from "@/lib/api/session";
import { useSessionStore } from "./session-store";

// The store keeps what the backend said about a failed call, or the key of a translated text:
// never the API client's own English.

const original = {
  connect: sessionService.connect,
  connectLocal: sessionService.connectLocal,
  disconnect: sessionService.disconnect,
  getOnboardingStatus: sessionService.getOnboardingStatus,
  getCurrentSession: sessionService.getCurrentSession,
};

afterEach(() => {
  Object.assign(sessionService, original);
  useSessionStore.setState({ activeSession: null, isLoading: false, error: null, errorKey: null, appliance: false });
});

const ACTIONS = [
  ["connect", () => useSessionStore.getState().connectToInstance("one"), "session.connectInstanceFailed"],
  ["connectLocal", () => useSessionStore.getState().connectLocal(), "session.connectRouterFailed"],
  ["disconnect", () => useSessionStore.getState().disconnectFromInstance(), "session.disconnectFailed"],
] as const;

/** Answers of one service call, given by the test in its own order. */
function held<T>() {
  const open: ((value: T) => void)[] = [];
  return { open, call: () => new Promise<T>((resolve) => { open.push(resolve); }) };
}

const on = (instance_id: string) => ({ instance_id }) as ActiveSession;
const shown = () => useSessionStore.getState().activeSession?.instance_id ?? null;

describe("session answers that overlap", () => {
  it("shows an older read until a newer one answered, and never after it", async () => {
    const session = held<ActiveSession | null>();
    sessionService.getOnboardingStatus = async () => ({ needs_onboarding: false }) as Awaited<ReturnType<typeof original.getOnboardingStatus>>;
    sessionService.getCurrentSession = session.call;
    const { loadSession } = useSessionStore.getState();
    const reads = [loadSession(), loadSession(), loadSession()];
    session.open[0](on("first"));
    await reads[0];
    assert.equal(shown(), "first"); // who waited for it finds a session
    session.open[2](on("third"));
    await reads[2];
    session.open[1](on("second"));
    await reads[1];
    assert.equal(shown(), "third");
    assert.equal(useSessionStore.getState().isLoading, false);
  });

  for (const [name, change, after] of [
    ["connecting", () => useSessionStore.getState().connectToInstance("new"), "new"],
    ["connecting to the local router", () => useSessionStore.getState().connectLocal(), "new"],
    ["disconnecting", () => useSessionStore.getState().disconnectFromInstance(), null],
  ] as const) {
    it(`drops a read begun before ${name}`, async () => {
      const session = held<ActiveSession | null>();
      sessionService.getOnboardingStatus = async () => ({ needs_onboarding: false }) as Awaited<ReturnType<typeof original.getOnboardingStatus>>;
      sessionService.getCurrentSession = session.call;
      sessionService.connect = async () => ({ success: true });
      sessionService.connectLocal = async () => ({ success: true });
      sessionService.disconnect = async () => ({ success: true });
      const before = useSessionStore.getState().loadSession();
      sessionService.getCurrentSession = async () => on("new");
      await change();
      session.open[0](on("old"));
      await before;
      assert.equal(shown(), after);
    });
  }

  it("keeps an older read's session when a newer read failed", async () => {
    const session = held<ActiveSession | null>();
    sessionService.getOnboardingStatus = async () => ({ needs_onboarding: false, appliance: true }) as Awaited<ReturnType<typeof original.getOnboardingStatus>>;
    sessionService.getCurrentSession = session.call;
    const { loadSession } = useSessionStore.getState();
    const older = loadSession();
    sessionService.getCurrentSession = async () => null;
    sessionService.connectLocal = async () => { throw { message: "unreachable", status: 503 }; };
    await loadSession();
    assert.equal(useSessionStore.getState().errorKey, "session.connectRouterFailed");
    session.open[0](on("one"));
    await older;
    const { errorKey, isLoading } = useSessionStore.getState();
    assert.deepEqual([shown(), errorKey, isLoading], ["one", null, false]);
  });

  for (const [name, status] of [
    ["the session alone", async () => ({ needs_onboarding: false }) as Awaited<ReturnType<typeof original.getOnboardingStatus>>],
    ["both answers", async () => { throw { message: "Network error occurred" }; }],
  ] as const) {
    it(`does not take a read that failed to get ${name} for an answer of no session`, async () => {
      const session = held<ActiveSession | null>();
      sessionService.getOnboardingStatus = status;
      sessionService.connectLocal = async () => { throw { message: "x", status: 404 }; };
      sessionService.getCurrentSession = session.call;
      const { loadSession } = useSessionStore.getState();
      const older = loadSession();
      sessionService.getCurrentSession = async () => { throw { message: "HTTP error! status: 502", status: 502 }; };
      await loadSession();
      assert.equal(useSessionStore.getState().errorKey, "session.loadFailed");
      session.open[0](on("one"));
      await older;
      const { errorKey, isLoading } = useSessionStore.getState();
      assert.deepEqual([shown(), errorKey, isLoading], ["one", null, false]);
      // A later failure leaves the known session alone.
      await loadSession();
      assert.equal(shown(), "one");
    });
  }

  it("keeps the known session and mode when nothing answers, and names the router when none is known", async () => {
    const outage = async () => { throw { message: "HTTP error! status: 502", status: 502 }; };
    Object.assign(sessionService, { getOnboardingStatus: outage, getCurrentSession: outage, connectLocal: outage });
    const state = () => {
      const { errorKey, appliance, isLoading } = useSessionStore.getState();
      return [shown(), errorKey, appliance, isLoading];
    };
    useSessionStore.setState({ activeSession: on("one") });
    await useSessionStore.getState().loadSession();
    assert.deepEqual(state(), ["one", "session.loadFailed", false, false]);
    useSessionStore.setState({ activeSession: null });
    await useSessionStore.getState().loadSession();
    assert.deepEqual(state(), [null, "session.connectRouterFailed", true, false]);
    // The mode is taken from whoever answers about it, also when the session stays unknown.
    sessionService.connectLocal = async () => { throw { message: "x", status: 404 }; };
    await useSessionStore.getState().loadSession();
    assert.deepEqual(state(), [null, "session.loadFailed", false, false]);
    useSessionStore.setState({ appliance: true });
    sessionService.getOnboardingStatus = async () => ({ needs_onboarding: false }) as Awaited<ReturnType<typeof original.getOnboardingStatus>>;
    await useSessionStore.getState().loadSession();
    assert.deepEqual(state(), [null, "session.loadFailed", false, false]);
  });

  it("says nothing of a failed session read when a newer one answered, but fails a connect that failed", async () => {
    let fail: (reason: unknown) => void = () => undefined;
    sessionService.connect = async () => ({ success: true });
    sessionService.getCurrentSession = () => new Promise((_, reject) => { fail = reject; });
    const { connectToInstance } = useSessionStore.getState();
    const first = connectToInstance("one");
    await new Promise<void>((resolve) => setImmediate(resolve));
    sessionService.getCurrentSession = async () => on("two");
    await connectToInstance("two");
    fail({ status: 503 });
    await first;
    assert.deepEqual([shown(), useSessionStore.getState().errorKey], ["two", null]);
    sessionService.connect = async () => { throw { status: 503 }; };
    await assert.rejects(connectToInstance("three"));
    assert.equal(useSessionStore.getState().errorKey, "session.connectInstanceFailed");
  });

  it("keeps the router connected to last when the first connect's session answers last", async () => {
    const session = held<ActiveSession | null>();
    sessionService.connect = async () => ({ success: true });
    sessionService.getCurrentSession = session.call;
    const { connectToInstance } = useSessionStore.getState();
    const first = connectToInstance("one");
    await new Promise<void>((resolve) => setImmediate(resolve));
    const second = connectToInstance("two");
    await new Promise<void>((resolve) => setImmediate(resolve));
    session.open[1](on("two"));
    await second;
    session.open[0](on("one"));
    await first;
    assert.equal(shown(), "two");
  });
});

describe("a failed session call", () => {
  for (const [method, act, key] of ACTIONS) {
    it(`${method} keeps the backend's own text`, async () => {
      const failure = { message: "Failed to connect", status: 503, details: { detail: "Failed to connect to 192.0.2.1" } };
      sessionService[method] = async () => { throw failure; };
      // The caller still gets the failure itself.
      await assert.rejects(act(), (err: unknown) => err === failure);
      const { error, errorKey, isLoading } = useSessionStore.getState();
      assert.deepEqual({ error, errorKey, isLoading }, { error: "Failed to connect to 192.0.2.1", errorKey: null, isLoading: false });
    });

    it(`${method} keeps the key for a failure the backend did not word`, async () => {
      for (const failure of [
        { message: "HTTP error! status: 502", status: 502 },
        { message: "Network error occurred" },
        { message: "Failed to proxy request to backend", status: 500, details: { error: "Failed to proxy request to backend" } },
      ]) {
        sessionService[method] = async () => { throw failure; };
        await assert.rejects(act());
        const { error, errorKey } = useSessionStore.getState();
        assert.deepEqual({ error, errorKey }, { error: null, errorKey: key });
      }
    });
  }

  it("loadSession words a router the appliance cannot reach, and leaves a host without one alone", async () => {
    sessionService.getOnboardingStatus = async () => { throw { message: "Network error occurred" }; };
    sessionService.getCurrentSession = async () => null;
    for (const [failure, expected] of [
      [{ message: "HTTP error! status: 502", status: 502 }, { error: null, errorKey: "session.connectRouterFailed", appliance: true }],
      [{ message: "x", status: 503, details: { detail: "No route to host" } }, { error: "No route to host", errorKey: null, appliance: true }],
      [{ message: "x", status: 404, details: { detail: "Not an appliance" } }, { error: null, errorKey: null, appliance: false }],
    ] as const) {
      sessionService.connectLocal = async () => { throw failure; };
      await useSessionStore.getState().loadSession();
      const { error, errorKey, appliance, isLoading } = useSessionStore.getState();
      assert.deepEqual({ error, errorKey, appliance }, expected);
      assert.equal(isLoading, false);
    }
  });

  it("is shown by the appliance page: the key's text first, then the backend's", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    assert.match(page, /\{\(sessionErrorKey \? tm\(sessionErrorKey\) : sessionError\) \|\| t\("routerUnreachable"\)\}/);
  });

  it("has a text for every key in both languages", () => {
    for (const locale of ["en", "zh-CN"]) {
      const { session } = JSON.parse(readFileSync(`messages/${locale}/miscLib.json`, "utf8"));
      for (const key of ["connectRouterFailed", "loadFailed", "connectInstanceFailed", "disconnectFailed"]) {
        assert.ok(session[key], `${locale} ${key}`);
      }
    }
  });
});
