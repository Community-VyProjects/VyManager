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
let everything: () => Record<string, string>;
/** What the user may do on the router the session is on. */
let granted: () => Response | Promise<Response>;
const grant = (permissions: Record<string, string>) => {
  granted = () => Response.json({ has_active_session: true, instance_id: router, permissions });
};
/** The reads under way, each answered by the test. */
let reads: { url: string; answer: () => void }[] = [];

const INTERFACES = [
  { name: "lan-of-wg", type: "wireguard" },
  { name: "lan-of-ovpn", type: "openvpn" },
  { name: "lan-of-vrf", type: "vrf" },
];

const answerOf = (url: string, from: string | null) => {
  if (url.includes("/dhcp-server/config")) {
    return { shared_networks: [{ name: `lan-of-${from}`, authoritative: true, subnets: [] }] };
  }
  if (url.includes("/ethernet/config")) return { interfaces: [{ name: "lan-of-eth", type: "ethernet", addresses: [] }] };
  if (url.includes("/show/all-interfaces")) return { interfaces: INTERFACES, total: INTERFACES.length };
  return url.includes("/firewall/zones/config")
    ? { zones: [{ name: "firewall", interfaces: [], vrfs: [], description: "firewall" }] }
    : {};
};

describe("the search while its index is read", { timeout: 20_000 }, () => {
  let react: typeof import("react");
  let mount: () => Promise<void>;
  let close: () => Promise<void>;
  let connect: (to: string | null) => Promise<void>;
  /** The app frame reads the permissions for a new session, and again for each page opened. */
  let openPage: () => Promise<void>;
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
    const { usePermissionsStore } = await import("@/store/permissions-store");
    const { apiClient } = await import("@/lib/api/client");
    const { FeatureGroup } = await import("@/lib/api/user-management");
    everything = () => Object.fromEntries(Object.values(FeatureGroup).map((feature) => [feature, "WRITE"]));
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
        void usePermissionsStore.getState().read(to ?? "");
      });
    openPage = () =>
      react.act(async () => {
        void usePermissionsStore.getState().read(router ?? "");
        await new Promise(setImmediate);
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
    grant(everything());
    localStorage.clear();
    globalThis.fetch = ((url: string) =>
      new Promise((resolve) => {
        if (String(url).startsWith("/api/session/")) return resolve(Response.json({}));
        if (String(url).endsWith("/my-permissions")) return resolve(granted());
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
  const networks = () => search.runSearch("lan-of").filter((r) => r.kind !== "interface").map((r) => r.title).filter((title) => title.startsWith("lan-of"));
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
    grant({});
    await connect(null);
    assert.equal(search.isIndexing, false);
    assert.equal(search.indexReady, true);
    await finish();
    assert.deepEqual(networks(), []);
    assert.equal(search.isIndexing, false);
    // Grants are per router: without one, every page is offered.
    assert.ok(search.runSearch("firewall").length > 0);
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

  /** Every endpoint the index asks until it is ready. */
  const askedPaths = async () => {
    const asked: string[] = [];
    while (reads.length) {
      asked.push(...reads.map((read) => new URL(read.url, "http://localhost").pathname.replace("/api/vyos/", "")));
      await answer();
    }
    return asked.sort();
  };

  it("asks only for what the user may read", async () => {
    grant({ DHCP: "READ", OSPF: "WRITE", NAT: "NONE", ETHERNET: "NONE" });
    await connect("A");
    // OSPF is read for its own entries and for its fields.
    assert.deepEqual(await askedPaths(), ["dhcp-server/config", "ospf/config", "ospf/config"]);
    assert.deepEqual(networks(), ["lan-of-A"]);
    assert.equal(search.indexReady, true);
  });

  it("asks for nothing and offers no page that is refused, without a grant", async () => {
    grant({});
    await connect("A");
    assert.deepEqual(await askedPaths(), []);
    assert.equal(search.indexReady, true);
    assert.deepEqual(search.runSearch("firewall"), []);
    assert.ok(search.runSearch("dashboard").length > 0);
  });

  it("offers an interface only when the list that has it opens", async () => {
    const interfaces = () => search.runSearch("lan-of").filter((r) => r.kind === "interface").map((r) => r.title).sort();
    grant({ ETHERNET: "READ" });
    await connect("A");
    await finish();
    assert.deepEqual(interfaces(), ["lan-of-eth"]);
    grant({ ETHERNET: "READ", WIREGUARD: "READ" });
    await openPage();
    await finish();
    assert.deepEqual(interfaces(), ["lan-of-eth", "lan-of-wg"]);
    // Without the ethernet config, the list of names still has it.
    grant({ WIREGUARD: "READ" });
    await openPage();
    assert.deepEqual(await askedPaths(), ["show/all-interfaces", "vpn/wireguard/config"]);
    assert.deepEqual(interfaces(), ["lan-of-wg"]);
    // The interfaces with a screen outside the Interfaces page.
    for (const [feature, name] of [["OPENVPN", "lan-of-ovpn"], ["VRF", "lan-of-vrf"]]) {
      grant({ [feature]: "READ" });
      await openPage();
      await finish();
      assert.deepEqual(interfaces(), [name]);
    }
  });

  it("offers the pages of the grants while the router is read", async () => {
    grant({ NAT: "READ" });
    await connect("A");
    assert.equal(search.indexReady, false);
    const pages = () => search.runSearch("page").map((page) => page.href!.split("?")[0]);
    assert.deepEqual([...new Set(pages())].sort(), ["/", "/network/nat"]);
    await finish();
    assert.deepEqual([...new Set(pages())].sort(), ["/", "/network/nat"]);
  });

  it("goes by the next router's grants after a switch", async () => {
    grant({ DHCP: "READ" });
    await connect("A");
    await finish();
    grant({ NAT: "READ" });
    await connect("B");
    assert.deepEqual(await askedPaths(), ["nat/config"]);
    assert.deepEqual(networks(), []);
  });

  it("asks nothing of the next router by the grants of the one it left", async () => {
    let late!: (answer: Response) => void;
    granted = () => new Promise((resolve) => (late = resolve));
    await connect("A");
    // Nothing is known of the grants: the search goes on waiting, and says so.
    assert.equal(search.indexReady, false);
    assert.equal(search.isIndexing, true);
    assert.equal(reads.length, 0);
    grant({ NAT: "READ" });
    await connect("B");
    await react.act(async () => {
      late(Response.json({ has_active_session: true, instance_id: "A", permissions: everything() }));
      await new Promise(setImmediate);
    });
    assert.deepEqual(await askedPaths(), ["nat/config"]);
  });

  it("asks for nothing more when another page finds the same grants, and again when they changed", async () => {
    grant({ DHCP: "READ" });
    await connect("A");
    await finish();
    grant({ DHCP: "WRITE", NAT: "NONE" });
    await openPage();
    assert.deepEqual(await askedPaths(), []);
    assert.equal(search.indexReady, true);
    assert.deepEqual(networks(), ["lan-of-A"]);
    grant({ NAT: "READ" });
    await openPage();
    assert.deepEqual(await askedPaths(), ["nat/config"]);
    assert.deepEqual(networks(), []);
    assert.equal(search.indexReady, true);
  });

  it("offers what the menu does when the grants cannot be read, and the rest once they are", async () => {
    granted = () => Response.json({ detail: "down" }, { status: 500 });
    await connect("A");
    assert.deepEqual(await askedPaths(), []);
    assert.equal(search.indexReady, true);
    assert.deepEqual(search.runSearch("firewall"), []);
    assert.ok(search.runSearch("dashboard").length > 0);
    grant(everything());
    await openPage();
    assert.ok((await askedPaths()).length > 50);
    // A later failure takes nothing away.
    granted = () => Response.json({ detail: "down" }, { status: 500 });
    await openPage();
    assert.deepEqual(await askedPaths(), []);
    assert.ok(search.runSearch("firewall").length > 0);
    assert.deepEqual(networks(), ["lan-of-A"]);
  });
});
