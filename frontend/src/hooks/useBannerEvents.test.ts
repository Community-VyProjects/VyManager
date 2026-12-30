import assert from "node:assert/strict";
import { after, afterEach, before, describe, it, mock } from "node:test";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { onCommitted } from "@/lib/commit-signal";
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

const NOTHING = { configDiff: null, commitConfirm: null, powerStatus: null };

describe("the banner event stream", () => {
  let show: (session: string | null) => Promise<void>;
  let act: (step: () => void | Promise<void>) => Promise<void>;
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

  it("connects again a while after a stream ended, unless the session is another by then", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      await show("router-a 10:00");
      await act(() => FakeEventSource.made[0].onerror?.());
      assert.deepEqual(streams(), ["closed"]);
      await act(() => mock.timers.tick(2999));
      assert.deepEqual(streams(), ["closed"]);
      await act(() => mock.timers.tick(1));
      assert.deepEqual(streams(), ["closed", "open"]);

      await act(() => FakeEventSource.made[1].onerror?.());
      await show("router-b 10:05");
      await act(() => mock.timers.tick(10_000));
      assert.deepEqual(streams(), ["closed", "closed", "open"]);

      await act(() => FakeEventSource.made[2].onerror?.());
      await unmount();
      await act(() => mock.timers.tick(10_000));
      assert.equal(FakeEventSource.made.length, 3);
    } finally {
      mock.timers.reset();
    }
  });

  it("clears the banners of the router that was left, and hears nothing more of it", async () => {
    await show("router-a 10:00");
    const [left] = FakeEventSource.made;
    const diff = { config_diff: { has_changes: true } };
    await act(() => left.send("banner_state", diff));
    assert.notEqual(seen.data.configDiff, null);
    await show("router-b 10:05");
    assert.deepEqual(seen.data, NOTHING);
    await act(() => left.send("banner_state", diff));
    assert.deepEqual(seen.data, NOTHING);
  });

  it("drops the answer to a read begun for the router that was left", async () => {
    let answer: (response: Response) => void = () => {};
    const asked = mock.method(globalThis, "fetch", () => new Promise<Response>((resolve) => { answer = resolve; }));
    try {
      await show("router-a 10:00");
      await act(() => FakeEventSource.made[0].send("config_diff", null));
      assert.equal(asked.mock.callCount(), 1);
      await show("router-b 10:05");
      await act(() => answer(Response.json({ has_changes: true })));
      await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
      assert.deepEqual(seen.data, NOTHING);
    } finally {
      asked.mock.restore();
    }
  });

  it("takes the outcome of a confirm only for the session it was sent in", async () => {
    await show("router-a 10:00");
    const { setCommitConfirm } = seen;
    await act(() => setCommitConfirm({ active: false }));
    assert.deepEqual(seen.data.commitConfirm, { active: false });

    await show("router-b 10:05");
    await act(() => FakeEventSource.made[1].send("banner_state", { commit_confirm: { active: true } }));
    await act(() => setCommitConfirm({ active: false }));
    assert.deepEqual(seen.data.commitConfirm, { active: true });
    await act(() => seen.setCommitConfirm({ active: false }));
    assert.deepEqual(seen.data.commitConfirm, { active: false });
  });

  it("passes on the id of a commit", async () => {
    const heard: string[] = [];
    const off = onCommitted((id) => heard.push(id));
    await show("router-a 10:00");
    await act(() => FakeEventSource.made[0].send("config_committed", { id: "e1" }));
    off();
    assert.deepEqual(heard, ["e1"]);
  });

  it("is told the session by the frame once it is read, and the banners are kept per session", () => {
    const frame = readFileSync("src/components/layout/AppLayout.tsx", "utf8");
    assert.match(frame, /const bannerSession = `\$\{instanceKey\} \$\{sessionSince\}`;/);
    assert.match(frame, /const bannerEvents = useBannerEvents\(isChecking \? null : bannerSession\);/);
    // Their errors, dialogs and lists are about that router as well: each starts anew with the session.
    const kept = frame.slice(frame.indexOf("<Fragment key={bannerSession}>"), frame.indexOf("</Fragment>"));
    assert.deepEqual([...kept.matchAll(/<(\w+Banner) /g)].map((match) => match[1]), ["PowerActionBanner", "UnsavedChangesBanner", "PendingChangesBanner"]);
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

  it("takes the banners off the screen when the stream that follows no longer carries them", async () => {
    await show("router-a 10:00");
    await act(() => FakeEventSource.made[0].send("banner_state", { config_diff: { has_changes: true }, power_status: { scheduled: true } }));
    assert.deepEqual(seen.data, { configDiff: { has_changes: true }, commitConfirm: null, powerStatus: { scheduled: true } });
    await act(() => FakeEventSource.made[0].send("banner_state", {}));
    assert.deepEqual(seen.data, NOTHING);
  });
});
