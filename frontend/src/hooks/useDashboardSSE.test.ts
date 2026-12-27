import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import { JSDOM } from "jsdom";
import { NextIntlClientProvider } from "next-intl";
import type { DashboardSSEState } from "./useDashboardSSE";
import common from "../../messages/zh-CN/common.json";
import dashboard from "../../messages/zh-CN/dashboard.json";
import pppoeServer from "../../messages/zh-CN/pppoeServer.json";
import qos from "../../messages/zh-CN/qos.json";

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
  const { InterfaceStatisticsCard } = await import("@/components/dashboard/InterfaceStatisticsCard");
  const { QoSStatsCard } = await import("@/components/dashboard/QoSStatsCard");
  const { PppoeStatsCard } = await import("@/components/dashboard/PppoeStatsCard");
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
  const intl = { locale: "zh-CN", timeZone: "UTC", messages: { dashboard, common, qos, pppoeServer } } as React.ComponentProps<typeof NextIntlClientProvider>;
  const pick = (picked: string) => act(() =>
    root.render(
      React.createElement(NextIntlClientProvider, intl,
        React.createElement(
          DashboardDataProvider,
          null,
          React.createElement(Card),
          React.createElement("div", { id: "speed" }, React.createElement(NetworkSpeedCard, { config: { interface: picked } })),
          React.createElement("div", { id: "pppoe" }, React.createElement(PppoeStatsCard)),
          React.createElement("div", { id: "qos" }, React.createElement(QoSStatsCard)),
          React.createElement("div", { id: "interfaces" }, React.createElement(InterfaceStatisticsCard)),
        ),
      ),
    ),
  );
  await pick("eth0");
  const settle = (step: () => void) =>
    React.act(async () => {
      step();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  return { act, pick, settle, unmount: () => act(() => root.unmount()) };
}

type Seen = Pick<DashboardSSEState, "status" | "channelErrors" | "channelErrorSeq"> & { snapshot: unknown };

describe("the dashboard stream", () => {
  let card: Awaited<ReturnType<typeof renderCard>>;
  const seen = () => JSON.parse(document.getElementById("card")!.dataset.seen!) as Seen;
  const act = (step: () => void) => card.act(step);
  const shown = (id: string) => document.getElementById(id)!.textContent ?? "";
  const text = () => shown("card");
  const speed = () => shown("speed");
  const buttons = (id: string) => [...document.querySelectorAll<HTMLButtonElement>(`#${id} button`)];
  const pressIn = (id: string, label: string) =>
    act(() => buttons(id).find((button) => button.textContent!.includes(label))!.click());
  const wait = (ms: number) => mock.timers.tick(ms);
  const counters = (names: string[], bytes: number) =>
    send("interface-counters", {
      interfaces: names.map((name) => ({ interface: name, rx_bytes: bytes, tx_bytes: bytes })),
      total: names.length,
    });
  const send = (name: string, data: unknown) => act(() => FakeEventSource.last.send(name, data));
  const press = () => act(() => document.querySelector("button")!.click());
  const refuse = (channel: string, message: string) => send("error", { channel, message });

  before(async () => {
    mock.timers.enable({ apis: ["Date"] });
    card = await renderCard();
  });
  after(async () => {
    await card.unmount();
    mock.timers.reset();
  });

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
    await counters(["eth0"], 0);
    assert.ok(speed().includes(dashboard.stream.loading) && !speed().includes("bps"));
    // The same payload again is no second sample.
    wait(2700);
    await pressIn("speed", dashboard.stream.live);
    await pressIn("speed", dashboard.stream.paused);
    assert.ok(!speed().includes("bps"));
    // 3 s after the first one, however late the card resumed.
    wait(300);
    await counters(["eth0"], 3_000_000);
    assert.equal(speed().split("8.00 Mbps").length - 1, 2, speed());
    // The router stopped reporting it.
    await counters(["eth1"], 1000);
    assert.ok(speed().includes(dashboard.stream.noData) && !speed().includes("bps"));
  });

  it("measures an interface picked during a pause from the time of the held payload", async () => {
    await card.pick("eth0");
    await counters(["eth0", "eth7"], 0);
    await pressIn("speed", dashboard.stream.live);
    wait(60_000);
    await card.pick("eth7");
    wait(1000);
    await pressIn("speed", dashboard.stream.paused);
    await counters(["eth0", "eth7"], 61_000_000);
    assert.equal(speed().split("8.00 Mbps").length - 1, 2, speed());
  });

  it("adds a PPPoE payload to the chart once", async () => {
    const button = (title: string) => buttons("pppoe").find((candidate) => candidate.title === title)!;
    await send("pppoe-sessions", { sessions: [], total: 3 });
    await act(() => button(dashboard.pppoe.pause).click());
    await send("pppoe-sessions", { sessions: [], total: 4 });
    assert.ok(shown("pppoe").includes("3"));
    await act(() => button(dashboard.pppoe.resume).click());
    assert.ok(shown("pppoe").includes("4"));
    globalThis.fetch = (async () => Response.json({ sessions: [], total: 5 })) as typeof fetch;
    wait(1000);
    await card.settle(() => button(common.refresh).click());
    assert.ok(shown("pppoe").includes("5"), shown("pppoe"));
    // The payload on the chart does not come again, nor one held since before a refresh.
    await act(() => button(dashboard.pppoe.pause).click());
    await act(() => button(dashboard.pppoe.resume).click());
    assert.ok(shown("pppoe").includes("5"), shown("pppoe"));
    await act(() => button(dashboard.pppoe.pause).click());
    wait(1000);
    await send("pppoe-sessions", { sessions: [], total: 6 });
    wait(1000);
    await card.settle(() => button(common.refresh).click());
    await act(() => button(dashboard.pppoe.resume).click());
    assert.ok(shown("pppoe").includes("5"), shown("pppoe"));
    // A payload that comes while a refresh runs is newer than its answer.
    let answer!: (response: Response) => void;
    globalThis.fetch = (() => new Promise<Response>((resolve) => (answer = resolve))) as typeof fetch;
    await card.settle(() => button(common.refresh).click());
    wait(1000);
    await send("pppoe-sessions", { sessions: [], total: 7 });
    await card.settle(() => answer(Response.json({ sessions: [], total: 8 })));
    assert.ok(shown("pppoe").includes("7") && !button(common.refresh).disabled, shown("pppoe"));
  });

  it("shows no QoS rate before a class and a CAKE interface have one, and keeps it over a pause", async () => {
    const stats = (bytes: number) =>
      send("qos-stats", {
        applied: true,
        interfaces: [{ interface: "eth0", policy_name: "P", classes: [{ class_name: "default", bytes, packets: 1, drops: 1500 }] }],
        cake: [{ interface: "eth1", bytes, drops: 1500, tins: [] }],
      });
    const rates = () => shown("qos").match(/[\d.]+ [KMGT]?bps|—/g);
    await stats(0);
    assert.deepEqual(rates(), ["—", "—"]);
    assert.ok(!shown("qos").includes("NaN"));
    wait(3000);
    await stats(3_000_000);
    assert.deepEqual(rates(), ["8.0 Mbps", "8.0 Mbps"]);
    wait(2700);
    await pressIn("qos", dashboard.stream.live);
    await pressIn("qos", dashboard.stream.paused);
    assert.deepEqual(rates(), ["8.0 Mbps", "8.0 Mbps"]);
    wait(300);
    await stats(6_000_000);
    assert.deepEqual(rates(), ["8.0 Mbps", "8.0 Mbps"]);
  });

  it("goes to the last page when the interfaces of the chosen one are gone", async () => {
    const names = Array.from({ length: 9 }, (_, index) => `eth${index}`);
    await counters(names, 1);
    await pressIn("interfaces", dashboard.interfaceStatistics.next);
    assert.ok(shown("interfaces").includes("eth8") && !shown("interfaces").includes("eth0"));
    await counters(names.slice(0, 8), 1);
    assert.ok(shown("interfaces").includes("eth0"));
  });

  it("says the connection is lost to a card that waits", async () => {
    const waiting = await renderCard();
    await waiting.act(() => FakeEventSource.last.dispatchEvent(new Event("error")));
    const cards = document.querySelectorAll("#card");
    assert.ok(cards[cards.length - 1].textContent!.includes(dashboard.stream.status.error));
    await waiting.unmount();
  });
});
