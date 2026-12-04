import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

// What the client knows of the open page: which features' config the page itself read
// (pageShows), and when that stops counting (pageLoad, onPageLoad). The commit notices ask it.

type Globals = { window?: unknown; fetch?: unknown };
const globals = globalThis as Globals;
let saved: Globals;
let sent: Array<{ url: string; base: string | null }>;
let status = 200;

const onPage = (pathname: string) => {
  globals.window = { location: { pathname } };
};

beforeEach(() => {
  saved = { window: globals.window, fetch: globals.fetch };
  sent = [];
  status = 200;
  onPage("/service/ntp");
  globals.fetch = async (url: string, init?: RequestInit) => {
    sent.push({ url, base: new Headers(init?.headers).get("X-VyManager-Base-Revision") });
    return new Response(JSON.stringify({ success: true }), {
      status, headers: { "X-VyManager-Config-Revision": "a".repeat(32) },
    });
  };
});

afterEach(() => {
  globals.window = saved.window;
  globals.fetch = saved.fetch;
});

describe("api client and what the page shows", () => {
  it("shows the feature whose config the page read, and no other", async () => {
    const { ApiClient } = await import("./client");
    const client = new ApiClient("/api");
    assert.equal(client.pageShows(), false);

    await client.get("/vyos/ntp/config");

    assert.equal(client.pageShows("ntp"), true);
    assert.equal(client.pageShows("firewall/groups"), false);
    assert.equal(client.pageShows(), true);
  });

  it("does not take a read made for the app's frame for the page's, but still judges a save against it", async () => {
    const { ApiClient } = await import("./client");
    const client = new ApiClient("/api");

    await client.background(() => client.get("/vyos/firewall/groups/config"));
    assert.equal(client.pageShows("firewall/groups"), false);
    assert.equal(client.pageShows(), false);

    await client.post("/vyos/firewall/groups/batch", {});
    assert.equal(sent[1].base, "a".repeat(32));

    // The page reads the same config afterwards: now it shows it. A read after `background` returned is the page's.
    await client.get("/vyos/firewall/groups/config");
    assert.equal(client.pageShows("firewall/groups"), true);
  });

  it("does not count the frame's own endpoints, whoever reads them", async () => {
    const { ApiClient } = await import("./client");
    const client = new ApiClient("/api");

    await client.get("/vyos/config/diff");
    await client.get("/vyos/config/pending");
    await client.get("/vyos/config/pending/history");

    assert.equal(client.pageShows(), false);
    assert.equal(client.pageShows("config"), false);
    assert.equal(client.pageShows("config/pending"), false);
  });

  it("says when what the page loaded stops counting: another page, another router, its own discard", async () => {
    const { ApiClient } = await import("./client");
    const client = new ApiClient("/api");
    const loads: number[] = [];
    const off = client.onPageLoad(() => loads.push(client.pageLoad()));

    await client.get("/vyos/ntp/config");
    const first = client.pageLoad();
    await client.get("/vyos/ntp/config"); // the same page: the same load
    assert.equal(client.pageLoad(), first);

    onPage("/firewall/groups");
    await client.get("/vyos/firewall/groups/config");
    assert.equal(client.pageShows("ntp"), false);
    await client.post("/session/connect", {});
    await client.post("/vyos/config/discard");
    off();
    await client.post("/vyos/config/discard");

    assert.deepEqual(loads, [first, first + 1, first + 2, first + 3]);
    assert.equal(client.pageLoad(), first + 4);
  });

  it("names the router the session is on: another once it connects elsewhere or disconnects, not for anything else", async () => {
    const { ApiClient } = await import("./client");
    const client = new ApiClient("/api");
    const first = client.router();

    await client.get("/vyos/ntp/config");
    await client.post("/vyos/config/discard");
    await client.get("/session/current"); // asking about the session does not turn it
    await client.get("/session/sites");
    status = 503; // a connect that failed leaves the session where it was
    await assert.rejects(client.post("/session/connect", {}));
    await assert.rejects(client.post("/session/disconnect"));
    status = 200;
    assert.equal(client.router(), first);

    await client.post("/session/connect", {});
    assert.equal(client.router(), first + 1);
    await client.post("/session/disconnect");
    assert.equal(client.router(), first + 2);
  });

  it("knows no page on the server", async () => {
    const { ApiClient } = await import("./client");
    globals.window = undefined;
    const client = new ApiClient("http://backend");

    assert.equal(client.pageShows(), false);
    assert.equal(client.pageLoad(), 0);
    client.onPageLoad(() => assert.fail("no page, no load"))();
  });
});
