import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { proxyToBackend } from "../backend-proxy";
import { ApiClient } from "./client";
import {
  BASE_HEADER,
  ConfigRevisions,
  REVISION_HEADER,
  baseRevisionHeader,
  changesRouter,
  directoryOf,
  revisionHeader,
  rewritesConfig,
  STAGED_HEADER,
  stagedHeader,
} from "./config-revisions";

const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);

/** A page that has loaded these (endpoint, revision) pairs, in order. */
function loaded(...reads: Array<[string, string | null | undefined]>): ConfigRevisions {
  const revisions = new ConfigRevisions();
  for (const [endpoint, revision] of reads) {
    revisions.record(endpoint, revision, revisions.begin("/page"));
  }
  return revisions;
}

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
  it("is the first one the page loaded for its directory", () => {
    const revisions = loaded(["/vyos/ntp/config", A], ["/vyos/dns/config", B]);
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), A);
    assert.equal(revisions.baseFor("/vyos/dns/batch"), B);
  });

  it("is not replaced by a later read: a dialog's pick list, the search index, a refresh", () => {
    const revisions = loaded(
      ["/vyos/firewall/bridge/config", A],
      ["/vyos/firewall/bridge/interfaces", B],
      ["/vyos/firewall/bridge/config?refresh=true", C],
    );
    assert.equal(revisions.baseFor("/vyos/firewall/bridge/batch"), A);
  });

  it("is not changed by a response that names no config", () => {
    const revisions = loaded(["/vyos/ntp/capabilities", null], ["/vyos/ntp/capabilities", ""], ["/vyos/ntp/capabilities", undefined]);
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), undefined);
    revisions.record("/vyos/ntp/config", A, revisions.begin("/page"));
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), A);
  });

  it("is none when the page loaded nothing for it", () => {
    const revisions = loaded(["/vyos/ntp/config", A], ["/session/current", B]);
    assert.equal(revisions.baseFor("/vyos/dns/batch"), undefined);
    assert.equal(revisions.baseFor("/vyos/ntpd/batch"), undefined);
    assert.equal(revisions.baseFor("/vyos/nt/batch"), undefined);
    assert.equal(revisions.baseFor("/session/connect"), undefined);
    assert.equal(revisions.baseFor("/vyos/permissions"), undefined);
  });

  it("is its parent directory's when its own loaded nothing, as on the WireGuard screen", () => {
    const revisions = loaded(["/vyos/vpn/wireguard/config", A]);
    assert.equal(revisions.baseFor("/vyos/vpn/wireguard/peer/batch"), A);
    assert.equal(revisions.baseFor("/vyos/vpn/wireguard/interface/batch"), A);

    revisions.record("/vyos/vpn/wireguard/peer/config", B, revisions.begin("/page"));
    assert.equal(revisions.baseFor("/vyos/vpn/wireguard/peer/batch"), B);
    assert.equal(revisions.baseFor("/vyos/vpn/wireguard/interface/batch"), A);
  });

  it("is never another screen's: not a sibling's, a child's or the feature group's", () => {
    const revisions = loaded(
      ["/vyos/vpn/ipsec/config", A],
      ["/vyos/firewall/groups/config", B],
      ["/vyos/firewall/groups/address/config", C],
      ["/vyos/firewall/config", C],
      ["/vyos/vpn/config", C],
    );
    assert.equal(revisions.baseFor("/vyos/vpn/wireguard/peer/batch"), undefined);
    assert.equal(revisions.baseFor("/vyos/vpn/wireguard/batch"), undefined);
    assert.equal(revisions.baseFor("/vyos/firewall/zones/batch"), undefined);
    assert.equal(revisions.baseFor("/vyos/firewall/groups/network/batch"), B);
  });

  it("is not a sibling's or a child's, also where a parent fallback is allowed", () => {
    // Only a sibling loaded: nothing for the peer save.
    const siblingOnly = loaded(["/vyos/vpn/wireguard/interface/config", A]);
    assert.equal(siblingOnly.baseFor("/vyos/vpn/wireguard/peer/batch"), undefined);

    // A sibling loaded before the parent: the parent's is the one.
    const siblingFirst = loaded(["/vyos/vpn/wireguard/interface/config", A], ["/vyos/vpn/wireguard/config", B]);
    assert.equal(siblingFirst.baseFor("/vyos/vpn/wireguard/peer/batch"), B);

    // Only a child loaded below a directory with nothing of its own.
    const childOnly = loaded(["/vyos/vpn/wireguard/peer/keys/config", A]);
    assert.equal(childOnly.baseFor("/vyos/vpn/wireguard/peer/batch"), undefined);
    assert.equal(childOnly.baseFor("/vyos/vpn/wireguard/batch"), undefined);
  });

  it("is forgotten when the browser goes to another page, and an answer from the old page is not taken", () => {
    const revisions = new ConfigRevisions();
    const onNtp = revisions.begin("/service/ntp");
    revisions.record("/vyos/ntp/config", A, onNtp);
    assert.equal(revisions.begin("/service/ntp"), onNtp); // the same page: nothing forgotten
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), A);

    const onDns = revisions.begin("/service/dns");
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), undefined);
    revisions.record("/vyos/ntp/config", B, onNtp); // asked on the old page, answered on the new one
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), undefined);
    revisions.record("/vyos/ntp/config", C, onDns);
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), C);
  });

  it("is forgotten on clear, and an answer asked for before it is not taken", () => {
    const revisions = new ConfigRevisions();
    const before = revisions.begin("/page");
    revisions.record("/vyos/ntp/config", A, before);
    revisions.clear();
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), undefined);

    revisions.record("/vyos/ntp/config", A, before);
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), undefined);
    revisions.record("/vyos/ntp/config", B, revisions.begin("/page"));
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), B);
  });
});

describe("which requests make what was loaded describe nothing", () => {
  it("are the session's connect and disconnect", () => {
    assert.equal(changesRouter("/session/connect"), true);
    assert.equal(changesRouter("/session/connect-local"), true);
    assert.equal(changesRouter("/session/disconnect?x=1"), true);
    assert.equal(changesRouter("/session/current"), false);
    assert.equal(changesRouter("/vyos/session/connect"), false);
  });

  it("and this client's own discard or restore of the config", () => {
    assert.equal(rewritesConfig("/vyos/config/discard"), true);
    assert.equal(rewritesConfig("/vyos/system/config/restore?x=1"), true);
    assert.equal(rewritesConfig("/vyos/config/save"), false);
    assert.equal(rewritesConfig("/vyos/config/diff"), false);
    assert.equal(rewritesConfig("/vyos/ntp/batch"), false);
  });
});

describe("what the proxy passes on", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("is the base revision to the backend and the revision to the browser, when there is one", () => {
    assert.deepEqual(baseRevisionHeader(new Headers({ [BASE_HEADER]: A, Cookie: "x" })), { [BASE_HEADER]: A });
    assert.deepEqual(baseRevisionHeader(new Headers({ Cookie: "x" })), {});
    assert.deepEqual(revisionHeader(new Headers({ [REVISION_HEADER]: B })), { [REVISION_HEADER]: B });
    assert.deepEqual(revisionHeader(new Headers()), {});
    assert.deepEqual(stagedHeader(new Headers({ [STAGED_HEADER]: "1", [REVISION_HEADER]: B })), { [STAGED_HEADER]: "1" });
    assert.deepEqual(stagedHeader(new Headers({ [STAGED_HEADER]: "0" })), {});
    assert.deepEqual(stagedHeader(new Headers()), {});
  });

  async function through(
    body: string, contentType: string, response: "json" | "json-or-text" | "passthrough", staged = false,
  ) {
    process.env.BACKEND_URL = "http://backend.test";
    const sent: Array<Headers> = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers));
      return new Response(body, { status: 200, headers: {
        "Content-Type": contentType, [REVISION_HEADER]: B, ...(staged ? { [STAGED_HEADER]: "1" } : {}),
      } });
    }) as typeof fetch;
    const request = new NextRequest("http://ui.test/api/vyos/ntp/batch", {
      method: "POST",
      headers: { [BASE_HEADER]: A, "Content-Type": "application/json", "X-Other": "kept out" },
      body: "{}",
    });
    const answer = await proxyToBackend(request, { path: "/vyos/ntp/batch", method: "POST", response });
    return { sent: sent[0], answer };
  }

  it("on a real request through the proxy, whichever shape the answer has", async () => {
    for (const [body, contentType, mode] of [
      ['{"success":true}', "application/json", "json-or-text"],
      ['{"success":true}', "application/json", "json"],
      ["plain text", "text/plain", "json-or-text"],
      ['{"success":true}', "application/json", "passthrough"],
    ] as const) {
      const { sent, answer } = await through(body, contentType, mode);
      assert.equal(sent.get(BASE_HEADER), A, mode);
      assert.equal(sent.get("X-Other"), null, mode); // the proxy still forwards nothing else
      assert.equal(answer.headers.get(REVISION_HEADER), B, `${mode} ${contentType}`);
      assert.equal(answer.headers.get(STAGED_HEADER), null, mode);
      assert.equal(await answer.text(), body);
      // The backend's word that the request staged a change reaches the browser too.
      const staged = await through(body, contentType, mode, true);
      assert.equal(staged.answer.headers.get(STAGED_HEADER), "1", `${mode} ${contentType}`);
      assert.equal(staged.answer.headers.get(REVISION_HEADER), B, mode);
    }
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
  type Answer = { revision?: string; status?: number; wait?: Promise<void> };

  function onPage(pathname: string) {
    scope.window = { location: { pathname } };
  }

  function stubFetch(calls: Call[], answers: Record<string, Answer | Answer[]>) {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? "GET", base: headers.get(BASE_HEADER) ?? undefined });
      const listed = answers[url] ?? {};
      const answer = Array.isArray(listed) ? listed.shift() ?? {} : listed;
      await answer.wait;
      return new Response(JSON.stringify({ success: true }), {
        status: answer.status ?? 200,
        headers: answer.revision ? { [REVISION_HEADER]: answer.revision } : {},
      });
    }) as typeof fetch;
  }

  it("sends a save with the config its page was loaded from", async () => {
    onPage("/service/ntp");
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

  it("keeps the page's base when a dialog or the search index reads the same directory later", async () => {
    onPage("/firewall/bridge");
    const calls: Call[] = [];
    stubFetch(calls, {
      "/api/vyos/firewall/bridge/config": [{ revision: A }, { revision: C }],
      "/api/vyos/firewall/bridge/interfaces": { revision: B },
    });
    const client = new ApiClient("/api");

    await client.get("/vyos/firewall/bridge/config");
    await client.get("/vyos/firewall/bridge/interfaces");
    await client.get("/vyos/firewall/bridge/config");
    await client.post("/vyos/firewall/bridge/batch", {});

    assert.equal(calls[3].base, A);
  });

  it("does not take a revision from a failed read or from a save's own answer", async () => {
    onPage("/service/ntp");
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

  it("sends no base from a page that loaded nothing for the save, whatever an earlier page loaded", async () => {
    onPage("/system/settings");
    const calls: Call[] = [];
    stubFetch(calls, { "/api/vyos/system/config": { revision: A } });
    const client = new ApiClient("/api");

    await client.get("/vyos/system/config");
    onPage("/sites");
    await client.post("/vyos/system/batch", {});

    assert.equal(calls[1].base, undefined);
  });

  it("forgets what it loaded when the session turns to another router", async () => {
    onPage("/service/ntp");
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

  it("does not take an answer from the old router that arrives after the session turned", async () => {
    onPage("/service/ntp");
    const calls: Call[] = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    stubFetch(calls, { "/api/vyos/ntp/config": { revision: A, wait: held } });
    const client = new ApiClient("/api");

    const slow = client.get("/vyos/ntp/config");
    await client.post("/session/connect", {});
    release();
    await slow;
    await client.post("/vyos/ntp/batch", {});

    assert.equal(calls[2].base, undefined);
  });

  it("forgets what it loaded when it discards or restores the config itself", async () => {
    onPage("/service/ntp");
    const calls: Call[] = [];
    stubFetch(calls, { "/api/vyos/ntp/config": [{ revision: A }, { revision: B }, { revision: C }] });
    const client = new ApiClient("/api");

    await client.get("/vyos/ntp/config");
    await client.post("/vyos/config/discard");
    await client.post("/vyos/ntp/batch", {});
    await client.get("/vyos/ntp/config");
    await client.post("/vyos/ntp/batch", {});
    await client.post("/vyos/system/config/restore", {});
    await client.post("/vyos/ntp/batch", {});

    assert.deepEqual([calls[2].base, calls[4].base, calls[6].base], [undefined, B, undefined]);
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
