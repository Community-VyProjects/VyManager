import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { ApiClient } from "./client";
import {
  BASE_HEADER,
  ConfigRevisions,
  REVISION_HEADER,
  baseRevisionHeader,
  changesRouter,
  directoryOf,
  revisionHeader,
} from "./config-revisions";

const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);

describe("the directory an endpoint belongs to", () => {
  it("is the path without its last part and its query", () => {
    assert.equal(directoryOf("/vyos/ntp/config"), "/vyos/ntp");
    assert.equal(directoryOf("/vyos/ntp/batch"), "/vyos/ntp");
    assert.equal(directoryOf("/vyos/ntp/config?refresh=true"), "/vyos/ntp");
    assert.equal(directoryOf("/vyos/system/config/archive-diff?archive_location=sftp://b/x&filename=a"), "/vyos/system/config");
    assert.equal(directoryOf("/vyos/firewall/groups/batch/"), "/vyos/firewall/groups");
    assert.equal(directoryOf("/vyos/ethernet/eth0.10/details#x"), "/vyos/ethernet/eth0.10");
  });

  it("is nothing outside a feature's routes", () => {
    assert.equal(directoryOf("/vyos/permissions"), null);
    assert.equal(directoryOf("/session/current"), null);
    assert.equal(directoryOf("/vyosx/ntp/config"), null);
    assert.equal(directoryOf(""), null);
  });
});

describe("the config a save was built from", () => {
  it("is the one its own directory last loaded", () => {
    const revisions = new ConfigRevisions();
    revisions.record("/vyos/ntp/config", A);
    revisions.record("/vyos/dns/config", B);
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), A);
    assert.equal(revisions.baseFor("/vyos/dns/batch"), B);

    revisions.record("/vyos/ntp/config?refresh=true", C);
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), C);
  });

  it("is not changed by a response that names no config", () => {
    const revisions = new ConfigRevisions();
    revisions.record("/vyos/ntp/config", A);
    revisions.record("/vyos/ntp/capabilities", null);
    revisions.record("/vyos/ntp/capabilities", "");
    revisions.record("/vyos/ntp/capabilities", undefined);
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), A);
  });

  it("is none when nothing was loaded for it", () => {
    const revisions = new ConfigRevisions();
    revisions.record("/vyos/ntp/config", A);
    revisions.record("/session/current", B);
    assert.equal(revisions.baseFor("/vyos/dns/batch"), undefined);
    assert.equal(revisions.baseFor("/vyos/ntpd/batch"), undefined);
    assert.equal(revisions.baseFor("/vyos/nt/batch"), undefined); // a name that only starts the same
    assert.equal(revisions.baseFor("/session/connect"), undefined);
    assert.equal(revisions.baseFor("/vyos/permissions"), undefined);
  });

  it("falls back to the oldest config loaded under the nearest parent", () => {
    const revisions = new ConfigRevisions();
    revisions.record("/vyos/firewall/groups/config", A);
    revisions.record("/vyos/firewall/ipv4/config", B);
    revisions.record("/vyos/firewall/config", C);
    // /vyos/firewall/zones loaded nothing: the nearest parent with anything is /vyos/firewall.
    assert.equal(revisions.baseFor("/vyos/firewall/zones/batch"), A);
    // A deeper route looks at its own parent first.
    assert.equal(revisions.baseFor("/vyos/firewall/groups/address/batch"), A);
    revisions.record("/vyos/firewall/groups/address/list/config", B);
    assert.equal(revisions.baseFor("/vyos/firewall/groups/address/batch"), B);
  });

  it("prefers its own directory to anything older below it", () => {
    const revisions = new ConfigRevisions();
    revisions.record("/vyos/firewall/groups/address/config", A);
    revisions.record("/vyos/firewall/groups/config", B);
    assert.equal(revisions.baseFor("/vyos/firewall/groups/batch"), B);
  });

  it("never falls back across features", () => {
    const revisions = new ConfigRevisions();
    revisions.record("/vyos/ntp/config", A);
    assert.equal(revisions.baseFor("/vyos/firewall/zones/batch"), undefined);
  });

  it("keeps a config's age while reads keep naming it, so the fallback stays the oldest", () => {
    const revisions = new ConfigRevisions();
    revisions.record("/vyos/firewall/groups/config", A);
    revisions.record("/vyos/firewall/ipv4/config", B);
    revisions.record("/vyos/firewall/groups/config", A);
    assert.equal(revisions.baseFor("/vyos/firewall/zones/batch"), A);

    revisions.record("/vyos/firewall/groups/config", C); // reloaded after a change: now the newer one
    assert.equal(revisions.baseFor("/vyos/firewall/zones/batch"), B);
  });

  it("is forgotten when the pages turn to another router", () => {
    const revisions = new ConfigRevisions();
    revisions.record("/vyos/ntp/config", A);
    revisions.clear();
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), undefined);
  });
});

describe("which requests change the router", () => {
  it("are the session's connect and disconnect", () => {
    assert.equal(changesRouter("/session/connect"), true);
    assert.equal(changesRouter("/session/connect-local"), true);
    assert.equal(changesRouter("/session/disconnect?x=1"), true);
    assert.equal(changesRouter("/session/current"), false);
    assert.equal(changesRouter("/vyos/session/connect"), false);
  });
});

describe("what the proxy passes on", () => {
  it("is the base revision to the backend and the revision to the browser, when there is one", () => {
    assert.deepEqual(baseRevisionHeader(new Headers({ [BASE_HEADER]: A, Cookie: "x" })), { [BASE_HEADER]: A });
    assert.deepEqual(baseRevisionHeader(new Headers({ Cookie: "x" })), {});
    assert.deepEqual(revisionHeader(new Headers({ [REVISION_HEADER]: B })), { [REVISION_HEADER]: B });
    assert.deepEqual(revisionHeader(new Headers()), {});
  });
});

describe("the API client", () => {
  const realFetch = globalThis.fetch;
  const scope = globalThis as { window?: unknown };
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete scope.window;
  });

  type Call = { url: string; method: string; base: string | undefined };

  function stubFetch(calls: Call[], answers: Record<string, { revision?: string; status?: number }>) {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? "GET", base: headers.get(BASE_HEADER) ?? undefined });
      const answer = answers[url] ?? {};
      return new Response(JSON.stringify({ success: true }), {
        status: answer.status ?? 200,
        headers: answer.revision ? { [REVISION_HEADER]: answer.revision } : {},
      });
    }) as typeof fetch;
  }

  it("sends a save with the config its page was loaded from", async () => {
    scope.window = {};
    const calls: Call[] = [];
    stubFetch(calls, { "/api/vyos/ntp/config": { revision: A }, "/api/vyos/ntp/batch": { revision: B } });
    const client = new ApiClient("/api");

    await client.post("/vyos/ntp/batch", {});
    await client.get("/vyos/ntp/config");
    await client.post("/vyos/ntp/batch", {});
    await client.get("/vyos/ntp/capabilities");
    await client.put("/vyos/ntp/batch", {});
    await client.delete("/vyos/ntp/server");
    await client.post("/vyos/dns/batch", {});

    assert.deepEqual(
      calls.map((call) => call.base),
      [undefined, undefined, A, undefined, A, A, undefined],
    );
  });

  it("does not take a revision from a failed read or from a save's own answer", async () => {
    scope.window = {};
    const calls: Call[] = [];
    stubFetch(calls, {
      "/api/vyos/ntp/config": { revision: A, status: 500 },
      "/api/vyos/ntp/batch": { revision: B },
    });
    const client = new ApiClient("/api");

    await assert.rejects(client.get("/vyos/ntp/config"));
    await client.post("/vyos/ntp/batch", {});
    await client.post("/vyos/ntp/batch", {});

    assert.deepEqual(calls.map((call) => call.base), [undefined, undefined, undefined]);
  });

  it("forgets what it loaded when the session turns to another router", async () => {
    scope.window = {};
    const calls: Call[] = [];
    stubFetch(calls, { "/api/vyos/ntp/config": { revision: A }, "/api/session/connect": { status: 500 } });
    const client = new ApiClient("/api");

    await client.get("/vyos/ntp/config");
    await assert.rejects(client.post("/session/connect", {})); // it failed: still the same router
    await client.post("/vyos/ntp/batch", {});
    await client.post("/session/disconnect");
    await client.post("/vyos/ntp/batch", {});

    assert.deepEqual(calls.map((call) => call.base), [undefined, undefined, A, undefined, undefined]);
  });

  it("keeps nothing on the server, where one client serves every user", async () => {
    const calls: Call[] = [];
    stubFetch(calls, { "http://backend/vyos/ntp/config": { revision: A } });
    const client = new ApiClient("http://backend");

    await client.get("/vyos/ntp/config");
    await client.post("/vyos/ntp/batch", {});

    assert.deepEqual(calls.map((call) => call.base), [undefined, undefined]);
  });
});
