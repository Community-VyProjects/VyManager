import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { onPendingChanged } from "@/lib/pending-signal";
import type { BannerSSEState } from "./useBannerEvents";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
for (const [name, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, { value, configurable: true });
}

class FakeEventSource {
  static made: FakeEventSource[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeEventSource.made.push(this);
  }
  close() {
    this.closed = true;
  }
  send(type: string, data: unknown) {
    this.onmessage?.({ data: JSON.stringify({ type, data }) });
  }
}
Object.defineProperty(globalThis, "EventSource", { value: FakeEventSource, configurable: true });

describe("the banner event stream", () => {
  let show: (session: string | null) => Promise<void>;
  let act: (step: () => void) => Promise<void>;
  let unmount: () => Promise<void>;
  let seen: BannerSSEState;

  before(async () => {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { useBannerEvents } = await import("./useBannerEvents");
    function Frame({ session }: { session: string | null }) {
      const state = useBannerEvents(session);
      React.useEffect(() => {
        seen = state;
      });
      return null;
    }
    let root: ReturnType<typeof createRoot> | null = null;
    act = (step) => React.act(async () => step());
    show = (session) => act(() => {
      root ??= createRoot(document.body.appendChild(document.createElement("div")));
      root.render(React.createElement(Frame, { session }));
    });
    unmount = async () => {
      await act(() => root?.unmount());
      root = null;
    };
  });

  afterEach(async () => {
    await unmount();
    FakeEventSource.made = [];
  });
  after(() => dom.window.close());

  const streams = () => FakeEventSource.made.map((stream) => (stream.closed ? "closed" : "open"));

  it("opens once the session is known, and again for another session", async () => {
    await show(null);
    assert.deepEqual(streams(), []);
    await show("router-a 10:00");
    assert.deepEqual(streams(), ["open"]);
    await show("router-a 10:00");
    assert.deepEqual(streams(), ["open"]);
    await show("router-b 10:05");
    assert.deepEqual(streams(), ["closed", "open"]);
  });

  it("has the pending changes fetched again on the signal and on the first frame, also when that frame is empty", async () => {
    let asked = 0;
    const off = onPendingChanged(() => { asked += 1; });
    await show("router-a 10:00");
    const [stream] = FakeEventSource.made;
    await act(() => stream.send("banner_state", {}));
    assert.equal(asked, 1);
    await act(() => stream.send("pending_changes", null));
    assert.equal(asked, 2);
    off();
  });

  it("takes the banners off the screen when the next stream no longer carries them", async () => {
    await show("router-a 10:00");
    await act(() => FakeEventSource.made[0].send("banner_state", { config_diff: { has_changes: true }, power_status: { scheduled: true } }));
    assert.deepEqual(seen.data, { configDiff: { has_changes: true }, commitConfirm: null, powerStatus: { scheduled: true } });
    await show("router-a 10:05");
    await act(() => FakeEventSource.made[1].send("banner_state", {}));
    assert.deepEqual(seen.data, { configDiff: null, commitConfirm: null, powerStatus: null });
  });
});
