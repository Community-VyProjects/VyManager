import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { NextIntlClientProvider } from "next-intl";
import type { DashboardSSEState } from "./useDashboardSSE";
import common from "../../messages/zh-CN/common.json";
import dashboard from "../../messages/zh-CN/dashboard.json";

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

// The cards read the ethernet descriptions; without them they show none.
globalThis.fetch = (async () => new Response("{}", { status: 503 })) as typeof fetch;
Object.defineProperty(globalThis, "ResizeObserver", {
  value: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  configurable: true,
});

class FakeEventSource extends EventTarget {
  static last: FakeEventSource;
  constructor(readonly url: string) {
    super();
    FakeEventSource.last = this;
  }
  close() {}
  send(name: string, data: unknown) {
    this.dispatchEvent(new MessageEvent(name, { data: JSON.stringify(data) }));
  }
}
Object.defineProperty(globalThis, "EventSource", { value: FakeEventSource, configurable: true });

async function renderCard() {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { DashboardDataProvider, useDashboardData } = await import("@/contexts/DashboardDataContext");
  const { useChannelError } = await import("./useChannelError");
  const { useStreamSnapshot } = await import("./useStreamSnapshot");
  const { CardStreamError } = await import("@/components/dashboard/CardStreamError");
  const { CardWaiting } = await import("@/components/dashboard/CardWaiting");
  const { CardLiveButton } = await import("@/components/dashboard/CardLiveButton");
  const { NetworkSpeedCard } = await import("@/components/dashboard/NetworkSpeedCard");

  function Card() {
    const [live, setLive] = React.useState(true);
    const { status, data, channelErrors, channelErrorSeq } = useDashboardData();
    const error = useChannelError("bgp-status");
    const snapshot = useStreamSnapshot(data.bgpStatus, live);
    return React.createElement(
      "div",
      { id: "card", "data-seen": JSON.stringify({ status, channelErrors, channelErrorSeq, snapshot }) },
      React.createElement(CardLiveButton, { live, onLiveChange: setLive }),
      React.createElement(CardStreamError, { message: error }),
      snapshot === null ? React.createElement(CardWaiting, { live, error }) : null,
    );
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const act = (step: () => void) => React.act(async () => step());
  const intl = { locale: "zh-CN", timeZone: "UTC", messages: { dashboard, common } } as React.ComponentProps<typeof NextIntlClientProvider>;
  await act(() =>
    root.render(
      React.createElement(NextIntlClientProvider, intl, 
        React.createElement(
          DashboardDataProvider,
          null,
          React.createElement(Card),
          React.createElement("div", { id: "speed" }, React.createElement(NetworkSpeedCard, { config: { interface: "eth0" } })),
        ),
      ),
    ),
  );
  return { act, unmount: () => act(() => root.unmount()) };
}

type Seen = Pick<DashboardSSEState, "status" | "channelErrors" | "channelErrorSeq"> & { snapshot: unknown };

describe("the dashboard stream", () => {
  let card: Awaited<ReturnType<typeof renderCard>>;
  const seen = () => JSON.parse(document.getElementById("card")!.dataset.seen!) as Seen;
  const act = (step: () => void) => card.act(step);
  const text = () => document.getElementById("card")!.textContent ?? "";
  const send = (name: string, data: unknown) => act(() => FakeEventSource.last.send(name, data));
  const press = () => act(() => document.querySelector("button")!.click());
  const refuse = (channel: string, message: string) => send("error", { channel, message });

  before(async () => {
    card = await renderCard();
  });
  after(() => card.unmount());

  it("keeps the readings and the connection when one channel's read is refused", async () => {
    await send("connected", {});
    assert.ok(text().includes(dashboard.stream.loading));
    assert.ok(document.querySelector("button")!.title.includes(dashboard.stream.status.connected));

    await refuse("ipsec-status", "other");
    assert.equal(seen().status, "connected");
    assert.ok(!text().includes(dashboard.stream.readFailed));

    await refuse("bgp-status", "");
    assert.ok(text().includes(dashboard.stream.readFailed));
    assert.ok(!text().includes(dashboard.stream.loading));
    await refuse("bgp-status", "bgpd is not running");
    assert.ok(text().includes(`${dashboard.stream.readFailed}\nbgpd is not running`));
    assert.equal(seen().channelErrorSeq["bgp-status"], 2);

    const payload = { address_families: [], total_peers: 1, established_peers: 1 };
    await send("bgp-status", payload);
    assert.deepEqual(seen().snapshot, payload);
    assert.deepEqual(seen().channelErrors, { "ipsec-status": "other" });
    await refuse("bgp-status", "");
    assert.deepEqual(seen().snapshot, payload);
  });

  it("holds the last readings while paused", async () => {
    const held = seen().snapshot;
    await press();
    const newer = { address_families: [], total_peers: 2, established_peers: 2 };
    await send("bgp-status", newer);
    assert.deepEqual(seen().snapshot, held);
    await press();
    assert.deepEqual(seen().snapshot, newer);
  });

  it("reports a lost connection and recovers from it", async () => {
    await act(() => FakeEventSource.last.dispatchEvent(new Event("error")));
    assert.equal(seen().status, "error");
    assert.ok(document.querySelector("button")!.title.includes(dashboard.stream.status.error));
    await send("connected", {});
    assert.equal(seen().status, "connected");
    assert.deepEqual(seen().channelErrors, {});
  });

  it("shows no speed for an interface before it has one", async () => {
    const speed = () => document.getElementById("speed")!.textContent ?? "";
    const counters = (name: string, bytes: number) =>
      send("interface-counters", { interfaces: [{ interface: name, rx_bytes: bytes, tx_bytes: bytes }], total: 1 });
    await counters("eth0", 0);
    assert.ok(speed().includes(dashboard.stream.loading) && !speed().includes("bps"));
    await new Promise((resolve) => setTimeout(resolve, 150));
    await counters("eth0", 1000);
    assert.ok(speed().includes("bps") && !speed().includes(dashboard.stream.loading));
    // The router stopped reporting it.
    await counters("eth1", 1000);
    assert.ok(speed().includes(dashboard.stream.noData) && !speed().includes("bps"));
  });

  it("says the connection is lost to a card that waits", async () => {
    const speed = () => document.getElementById("speed")!.textContent ?? "";
    await send("interface-counters", { interfaces: [{ interface: "eth0", rx_bytes: 0, tx_bytes: 0 }], total: 1 });
    assert.ok(speed().includes("bps"));
    const waiting = await renderCard();
    await waiting.act(() => FakeEventSource.last.dispatchEvent(new Event("error")));
    const cards = document.querySelectorAll("#card");
    assert.ok(cards[cards.length - 1].textContent!.includes(dashboard.stream.status.error));
    await waiting.unmount();
  });
});
