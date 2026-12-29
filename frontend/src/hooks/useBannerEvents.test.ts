import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { JSDOM } from "jsdom";
import { NextIntlClientProvider } from "next-intl";
import type { ActiveSession } from "@/lib/api/session";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
for (const [name, value] of Object.entries({
  window: dom.window,
  self: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, { value, configurable: true });
}

class FakeEventSource {
  static opened: FakeEventSource[] = [];
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.opened.push(this);
  }
  close() {
    this.closed = true;
  }
}
Object.defineProperty(globalThis, "EventSource", { value: FakeEventSource, configurable: true });

/** What the permission read answers with: the level on the configuration, or a failure of the backend. */
let level: "WRITE" | "READ" | "NONE" | "missing" | "noSession" | "down" = "READ";
let routerId = "one";
let permissionReads = 0;
/** Holds the answers back until it is resolved. */
let gate: Promise<void> = Promise.resolve();

globalThis.fetch = (async (input: string | URL | Request) => {
  assert.match(String(input), /\/user-management\/my-permissions$/);
  permissionReads += 1;
  const answer = level;
  await gate;
  if (answer === "down") return new Response("{}", { status: 502 });
  const permissions = answer === "missing" || answer === "noSession" ? { NAT: "READ" } : { CONFIGURATION: answer };
  return Response.json({ has_active_session: answer !== "noSession", instance_id: routerId, permissions: answer === "noSession" ? {} : permissions });
}) as typeof fetch;

const streams = () => FakeEventSource.opened;

describe("the banner event stream", () => {
  let act: typeof import("react").act;
  let root: import("react-dom/client").Root;
  let useSessionStore: typeof import("@/store/session-store").useSessionStore;
  let usePermissionsStore: typeof import("@/store/permissions-store").usePermissionsStore;
  let frame: HTMLElement;

  const settle = () => act(async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); });
  const wait = async (ms: number) => {
    await act(async () => mock.timers.tick(ms));
    await settle();
  };
  const fail = () => act(async () => streams().at(-1)!.onerror!());
  /** What the app frame does: once the session is known, and again for each page opened. */
  const openPage = async () => {
    await act(async () => { void usePermissionsStore.getState().read(routerId); });
    await settle();
  };
  const connectTo = async (id: string) => {
    routerId = id;
    await act(async () => useSessionStore.setState({ activeSession: id ? ({ instance_id: id } as ActiveSession) : null }));
  };
  const openStreams = () => streams().filter((stream) => !stream.closed).length;

  beforeEach(async () => {
    FakeEventSource.opened = [];
    permissionReads = 0;
    level = "READ";
    gate = Promise.resolve();
    const React = await import("react");
    act = React.act;
    const { createRoot } = await import("react-dom/client");
    ({ useSessionStore } = await import("@/store/session-store"));
    ({ usePermissionsStore } = await import("@/store/permissions-store"));
    const { useBannerEvents } = await import("./useBannerEvents");
    mock.timers.enable({ apis: ["setTimeout"] });
    usePermissionsStore.getState().reset();
    await connectTo("one");
    frame = document.createElement("div");
    root = createRoot(frame);
    function Frame() {
      return useBannerEvents().status;
    }
    const messages = { miscLib: { permissions: { fetchFailed: "failed" } } };
    const h = React.createElement;
    await act(async () => root.render(h(NextIntlClientProvider, { locale: "en", timeZone: "UTC", messages, children: h(Frame) })));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    mock.timers.reset();
  });
  after(() => dom.window.close());

  it("waits for the permissions, then opens without a read of its own", async () => {
    assert.equal(streams().length, 0);
    await openPage();
    assert.equal(streams().length, 1);
    assert.equal(permissionReads, 1);
  });

  for (const refused of ["NONE", "missing", "noSession"] as const) {
    it(`is never asked for by a user who may not read the configuration (${refused})`, async () => {
      level = refused;
      await openPage();
      await wait(60_000);
      await openPage();
      assert.equal(streams().length, 0);
      assert.equal(permissionReads, 2);
      assert.equal(frame.textContent, "disconnected");
    });
  }

  it("ends when the permission is taken away, and is back with the next page once it is given again", async () => {
    await openPage();
    level = "NONE";
    await fail();
    await wait(3000);
    await wait(60_000);
    assert.equal(openStreams(), 0);
    assert.equal(streams().length, 1);
    assert.equal(permissionReads, 2);
    assert.equal(frame.textContent, "disconnected");
    level = "READ";
    await openPage();
    assert.equal(openStreams(), 1);
  });

  for (const readable of ["READ", "WRITE"] as const) {
    it(`comes back after every dropped connection (${readable})`, async () => {
      level = readable;
      await openPage();
      for (let drops = 1; drops <= 5; drops++) {
        await fail();
        assert.equal(streams().length, drops);
        await wait(3000);
        assert.equal(streams().length, drops + 1);
      }
      assert.equal(openStreams(), 1);
    });
  }

  it("keeps trying while the backend is down", async () => {
    await openPage();
    level = "down";
    for (let i = 0; i < 4; i++) {
      await fail();
      await wait(3000);
    }
    assert.equal(streams().length, 5);
    assert.equal(openStreams(), 1);
  });

  it("keeps the one stream while another page is opened", async () => {
    await openPage();
    await openPage();
    await connectTo("one");
    assert.equal(streams().length, 1);
    assert.equal(openStreams(), 1);
  });

  it("closes without a router and opens for the next one", async () => {
    await openPage();
    await connectTo("");
    assert.equal(openStreams(), 0);
    await connectTo("two");
    assert.equal(streams().length, 1);
    await openPage();
    assert.equal(openStreams(), 1);
  });

  it("opens nothing for a router left while the permissions were read again", async () => {
    await openPage();
    let open = () => {};
    gate = new Promise((resolve) => (open = resolve));
    await fail();
    await wait(3000);
    level = "NONE";
    await connectTo("two");
    gate = Promise.resolve();
    await openPage();
    open();
    await settle();
    assert.equal(streams().length, 1);
    assert.equal(openStreams(), 0);
  });
});
