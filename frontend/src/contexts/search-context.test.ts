import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it, type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { NextIntlClientProvider } from "next-intl";
import type { useSearch as UseSearch } from "./SearchContext";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
for (const [name, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  localStorage: dom.window.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, { value, configurable: true });
}

const realFetch = globalThis.fetch;
/** The router the session is on: the backend answers every read from it, whoever asked. */
let router: string | null = null;
/** The reads under way, each answered by the test. */
let reads: { url: string; answer: () => void }[] = [];

const answerOf = (url: string, from: string | null) => {
  if (url.includes("/dhcp-server/config")) {
    return { shared_networks: [{ name: `lan-of-${from}`, authoritative: true, subnets: [] }] };
  }
  return url.includes("/firewall/zones/config")
    ? { zones: [{ name: "firewall", interfaces: [], vrfs: [], description: "firewall" }] }
    : {};
};

describe("the search while its index is read", { timeout: 20_000 }, () => {
  let react: typeof import("react");
  let mount: () => Promise<void>;
  let close: () => Promise<void>;
  let connect: (to: string | null) => Promise<void>;
  let search: ReturnType<typeof UseSearch>;
  let opened: string[] = [];

  before(async () => {
    react = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { default: messages } = await import("../../messages/en");
    const { SearchProvider, useSearch } = await import("./SearchContext");
    const { UnifiedViewProvider } = await import("./UnifiedViewContext");
    const { SearchOverlay } = await import("@/components/search/SearchOverlay");
    const { useSessionStore } = await import("@/store/session-store");
    const { apiClient } = await import("@/lib/api/client");
    const h = react.createElement;
    function Probe() {
      const now = useSearch();
      react.useEffect(() => {
        search = now;
      });
      return null;
    }
    const nav = { push: (href: string) => opened.push(href) } as never;
    let root: import("react-dom/client").Root | null = null;
    connect = (to) =>
      react.act(async () => {
        router = to;
        await apiClient.post(to ? "/session/connect" : "/session/disconnect");
        useSessionStore.setState({ activeSession: to ? ({ instance_id: to } as never) : null });
      });
    mount = async () => {
      const mounted = (root = createRoot(document.body.appendChild(document.createElement("div"))));
      const overlay = h(SearchOverlay, { open: true, onOpenChange: () => {} });
      const inner = h(UnifiedViewProvider, null, h(Probe), overlay);
      const app = h(AppRouterContext.Provider, { value: nav }, h(SearchProvider, null, inner));
      await react.act(async () =>
        mounted.render(h(NextIntlClientProvider, { locale: "en", timeZone: "UTC", messages, children: app })),
      );
    };
    close = async () => {
      await react.act(async () => root?.unmount());
      root = null;
      document.body.innerHTML = "";
    };
  });

  beforeEach(async (t) => {
    // The sources whose answer is left empty here.
    (t as TestContext).mock.method(console, "warn", () => {});
    reads = [];
    opened = [];
    localStorage.clear();
    globalThis.fetch = ((url: string) =>
      new Promise((resolve) => {
        if (String(url).startsWith("/api/session/")) return resolve(Response.json({}));
        const from = router;
        reads.push({ url: String(url), answer: () => resolve(Response.json(answerOf(String(url), from))) });
      })) as typeof fetch;
    await connect(null);
    await mount();
  });
  afterEach(async () => {
    await connect(null);
    await finish();
    await close();
  });
  after(() => {
    globalThis.fetch = realFetch;
  });

  /** Answers the reads under way, and lets the next ones begin. */
  const answer = () =>
    react.act(async () => {
      for (const read of reads.splice(0)) read.answer();
      await new Promise(setImmediate);
    });
  const finish = async () => {
    while (reads.length) await answer();
  };
  const networks = () => search.runSearch("lan-of").map((r) => r.title).filter((title) => title.startsWith("lan-of"));
  const rows = () => [...document.querySelectorAll<HTMLButtonElement>("button.group")];
  const starOf = (row: HTMLElement) => row.querySelector<HTMLElement>("[aria-label]")!;
  const type = (text: string) =>
    react.act(async () => {
      const input = document.querySelector("input")!;
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  const press = (key: string) =>
    react.act(async () => {
      dom.window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key, bubbles: true }));
    });

  it("finds the pages, and says the index is not ready", async () => {
    await connect("A");
    assert.equal(search.indexReady, false);
    assert.match(document.body.textContent!, /Start typing/);
    await type("zzqqxx");
    assert.match(document.body.textContent!, /Building search index/);
    await type("firewall");
    assert.ok(rows().length > 0);
    await finish();
    assert.equal(search.indexReady, true);
    assert.deepEqual(networks(), ["lan-of-A"]);
    await type("zzqqxx");
    assert.equal(rows().length, 0);
    assert.match(document.body.textContent!, /No results found/);
  });

  it("drops the build of the router it left, and reads each source of the next one once", async () => {
    await connect("A");
    for (let turn = 0; turn < 5; turn += 1) await answer();
    // Two reads of A stay open; whatever is asked from here on is asked of B.
    const left = reads.splice(0);
    assert.equal(left.length, 2);
    await connect("B");
    assert.deepEqual(networks(), []);
    assert.equal(reads.length, 0);

    await react.act(async () => {
      for (const read of left) read.answer();
      await new Promise(setImmediate);
    });
    assert.equal(search.indexReady, false);
    assert.equal(search.isIndexing, true);
    const asked: string[] = [];
    while (reads.length) {
      asked.push(...reads.map((read) => read.url));
      assert.deepEqual(networks(), []);
      await answer();
    }
    // The first and the last source: A's were waiting too.
    assert.equal(asked.filter((url) => url.includes("/ethernet/config")).length, 1);
    assert.equal(asked.filter((url) => url.includes("/vxlan/config")).length, 1);
    assert.deepEqual(networks(), ["lan-of-B"]);
    assert.equal(search.indexReady, true);
    assert.equal(search.isIndexing, false);

    await connect("C");
    assert.deepEqual(networks(), [], "nothing of B while C is read");
  });

  it("keeps the next router's index when a read of the last one ends after it", async () => {
    await connect("A");
    // One read of A hangs while the others are answered.
    const late = reads.find((read) => read.url.includes("/ethernet/config"))!;
    reads = reads.filter((read) => read !== late);
    await finish();
    await connect("B");
    await finish();
    assert.deepEqual(networks(), ["lan-of-B"]);
    await react.act(async () => {
      late.answer();
      await new Promise(setImmediate);
    });
    await finish();
    assert.deepEqual(networks(), ["lan-of-B"]);
  });

  it("holds only the pages once disconnected, and is ready", async () => {
    await connect("A");
    for (let turn = 0; turn < 5; turn += 1) await answer();
    await connect(null);
    assert.equal(search.isIndexing, false);
    assert.equal(search.indexReady, true);
    await finish();
    assert.deepEqual(networks(), []);
    assert.equal(search.isIndexing, false);
  });

  it("keeps a star set, and a star taken away, once the index is ready", async () => {
    await connect("A");
    await type("firewall");
    await react.act(async () => starOf(rows()[1]).click());
    const [{ id }] = search.getFavoriteResults();
    const starred = () => search.runSearch("firewall").find((r) => r.id === id)!.starred;
    assert.equal(starred(), true);
    await finish();
    assert.equal(starred(), true);

    await connect("B");
    await react.act(async () => search.toggleFavorite(id));
    await finish();
    assert.equal(starred(), false);
  });

  it("keeps the selected result when the rows change under it", async () => {
    await connect("A");
    await type("firewall");
    await press("ArrowDown");
    await press("ArrowDown");
    const before = rows().map((row) => row.textContent);
    const selected = () => document.querySelector(".ring-primary\\/30")?.textContent;
    const mine = selected();
    assert.equal(mine, before[1]);
    await finish();
    assert.notEqual(rows()[1].textContent, mine, "the finished index moves the row");
    assert.equal(selected(), mine);
    const { href } = search.runSearch("firewall")[rows().findIndex((row) => row.textContent === mine)];
    await press("Enter");
    assert.deepEqual(opened, [href]);
  });
});
