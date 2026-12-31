import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { ApiClient as Client } from "./client";

// A browser holds six HTTP/1.1 connections to a site. Reads of a router that does not answer once
// took them all, and the permission read of the next page waited behind them for minutes.

type Globals = { window?: unknown; fetch?: unknown };
const globals = globalThis as Globals;
const saved: Globals = { window: globals.window, fetch: globals.fetch };
/** What is on its way, by path; `sent` keeps the order for good. */
let open: Map<string, (status: number) => void>;
let sent: string[];
let client: Client;

const settled = () => new Promise(setImmediate);
const answer = async (path: string, status = 200) => {
  open.get(path)!(status);
  open.delete(path);
  await settled();
};
const goTo = (pathname: string) => {
  globals.window = { location: { pathname } };
};
/** Asks for each path; a read that fails gives its failure's message. */
const ask = (...paths: string[]) =>
  paths.map((path) => client.get(path).then(() => "read", (error: { message: string }) => error.message));

beforeEach(async () => {
  open = new Map();
  sent = [];
  goTo("/network/interfaces");
  globals.fetch = (url: string) =>
    new Promise((resolve) => {
      const path = String(url).replace("/api", "");
      sent.push(path);
      open.set(path, (status) => resolve(new Response("{}", { status })));
    });
  const { ApiClient } = await import("./client");
  client = new ApiClient("/api");
});
afterEach(() => {
  Object.assign(globals, saved);
});

describe("the reads of the router", { timeout: 20_000 }, () => {
  it("are three at a time, sent in the order they were asked, though some fail", async () => {
    const paths = [1, 2, 3, 4, 5, 6, 7].map((n) => `/vyos/f${n}/config`);
    const reads = ask(...paths);
    for (let answered = 0; answered < paths.length; answered += 1) {
      assert.deepEqual(sent, paths.slice(0, answered + 3));
      await answer(paths[answered], answered % 2 ? 503 : 200);
    }
    assert.equal((await Promise.all(reads)).filter((read) => read === "read").length, 4);

    // Every turn was given back, once.
    sent = [];
    ask("/vyos/a/config", "/vyos/b/config", "/vyos/c/config", "/vyos/d/config");
    assert.equal(sent.length, 3);
  });

  it("give the turn back when the request never reached the server", async () => {
    const reach = globals.fetch;
    globals.fetch = () => Promise.reject(new Error("offline"));
    assert.deepEqual(await Promise.all(ask("/vyos/a/config", "/vyos/b/config", "/vyos/c/config")), Array(3).fill("offline"));
    globals.fetch = reach;
    ask("/vyos/d/config", "/vyos/e/config", "/vyos/f/config");
    assert.equal(sent.length, 3);
  });

  it("hold up neither a save nor what is answered without the router", () => {
    ask("/vyos/a/config", "/vyos/b/config", "/vyos/c/config", "/vyos/d/config");
    void client.post("/vyos/ntp/batch", {});
    const others = [
      "/user-management/my-permissions", "/session/current", "/vyos/version/check",
      "/vyos/sites/one/updates?refresh=false", "/vyos/config/pending", "/vyos/config/pending/history?limit=5",
      "/vyos/config/commit-confirm/status", "/vyos/bug-report/status", "/vyos/console/status",
      "/vyos/monitoring/status", "/vyos/monitoring/commands", "/vyos/monitoring/instances/one/ssh-key/status",
      "/vyos/pppoe-server/labels", "/vyos/firewall/separators", "/vyos/vpn/ipsec/capabilities",
    ];
    ask(...others);
    // These do ask it.
    ask("/vyos/config/pending/diff", "/vyos/config/diff", "/vyos/pppoe-server/config", "/vyos/power/status");
    assert.deepEqual(sent.slice(3), ["/vyos/ntp/batch", ...others]);
  });

  it("go to the frame first, then to the open page, then to the page that was left, then to the index", async () => {
    void client.whenFree(() => ask("/vyos/index/1", "/vyos/index/2", "/vyos/index/3"));
    // The index holds two: the page finds a turn at once.
    ask("/vyos/left/1", "/vyos/left/2");
    assert.deepEqual(sent, ["/vyos/index/1", "/vyos/index/2", "/vyos/left/1"]);
    goTo("/service/ntp");
    ask("/vyos/ntp/config");
    void client.background(() => ask("/vyos/config/diff"));

    await answer("/vyos/left/1");
    await answer("/vyos/index/1");
    await answer("/vyos/index/2");
    assert.deepEqual(sent.slice(3), ["/vyos/config/diff", "/vyos/ntp/config", "/vyos/left/2"]);
    await answer("/vyos/config/diff");
    assert.deepEqual(sent.slice(6), ["/vyos/index/3"]);
  });

  it("leave a turn free of the index once the page's read has ended", async () => {
    void client.whenFree(() => ask("/vyos/index/1", "/vyos/index/2", "/vyos/index/3"));
    ask("/vyos/ntp/config");
    await answer("/vyos/ntp/config");
    assert.deepEqual(sent, ["/vyos/index/1", "/vyos/index/2", "/vyos/ntp/config"]);
    ask("/vyos/snmp/config");
    assert.equal(sent.at(-1), "/vyos/snmp/config");
  });

  it("are not sent to another router than the one they were asked of", async () => {
    const reads = ask("/vyos/a/config", "/vyos/b/config", "/vyos/c/config", "/vyos/d/config");
    // A connect that failed leaves the session, and what is asked of its router, where they were.
    const failed = assert.rejects(client.post("/session/connect", {}));
    await answer("/session/connect", 503);
    await failed;
    await answer("/vyos/a/config");
    assert.equal(sent.at(-1), "/vyos/d/config");

    reads.push(...ask("/vyos/e/config"));
    void client.post("/session/connect", {});
    await answer("/session/connect");
    assert.equal(await reads[4], "The session turned to another router");
    ask("/vyos/next/config");
    await answer("/vyos/b/config");
    assert.equal(sent.at(-1), "/vyos/next/config");
    assert.equal(sent.includes("/vyos/e/config"), false);

    const [left] = ask("/vyos/f/config");
    void client.post("/session/disconnect");
    await answer("/session/disconnect");
    assert.equal(await left, "The session turned to another router");

    // An appliance connects to the one router it has.
    ask("/vyos/g/config");
    void client.post("/session/connect-local");
    await answer("/session/connect-local");
    await answer("/vyos/c/config");
    assert.equal(sent.at(-1), "/vyos/g/config");
  });

  it("belong to who asked, however long they waited", async () => {
    const revision = () => new Response("{}", { headers: { "X-VyManager-Config-Revision": "a".repeat(32) } });
    globals.fetch = async () => revision();
    const early = ask("/vyos/config/diff", "/vyos/power/status", "/vyos/config/pending/diff");
    const index = client.whenFree(() => client.get("/vyos/dhcp-server/config"));
    const page = client.get("/vyos/ntp/config");
    await Promise.all([...early, index, page]);
    assert.equal(client.pageShows("dhcp-server"), false);
    assert.equal(client.pageShows("ntp"), true);

    // Asked by a page that was left before its turn came: not the new page's config.
    const last = ["/vyos/a/x", "/vyos/b/x", "/vyos/c/x", "/vyos/snmp/config"].map((path) => client.get(path));
    goTo("/service/lldp");
    await client.get("/session/current");
    await Promise.all(last);
    assert.equal(client.pageShows("snmp"), false);
  });

  it("take no turns on the server, where one client serves every user", async () => {
    globals.window = undefined;
    const { ApiClient } = await import("./client");
    client = new ApiClient("http://backend");
    ask("/vyos/a/config", "/vyos/b/config", "/vyos/c/config", "/vyos/d/config");
    assert.equal(sent.length, 4);
  });

  it("all go through the one client, beside at most two event streams a page", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.tsx?$/.test(file) && !file.endsWith(".test.ts") && !file.startsWith(join("app", "api")),
    );
    assert.ok(files.length > 500);
    const having = (text: RegExp) =>
      files.filter((file) => text.test(readFileSync(join("src", file), "utf8"))).map((file) => file.replaceAll("\\", "/")).sort();
    // The others ask for logins, a backup, or the server's own upstream: never the router.
    assert.deepEqual(having(/(?<![.\w])fetch\(|XMLHttpRequest/), [
      "app/login/page.tsx", "components/auth/TwoFactorSettings.tsx", "lib/api/client.ts", "lib/api/session.ts",
      "lib/auth.ts", "lib/backend-proxy.ts",
    ]);
    assert.deepEqual(having(/new ApiClient\(|extends ApiClient/), ["lib/api/client.ts"]);
    // Each keeps a connection for as long as it is open: a third leaves none beside three reads. The banner's is
    // open on every page, and the other two never together: one belongs to the dashboard, one to the site manager.
    assert.deepEqual(having(/new EventSource\(/), ["hooks/useBannerEvents.ts", "hooks/useDashboardSSE.ts", "hooks/useSiteOverview.ts"]);
    assert.deepEqual(having(/<SiteOverview\b/), ["app/sites/page.tsx"]);
  });
});
