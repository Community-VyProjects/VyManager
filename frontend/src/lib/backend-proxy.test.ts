import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { backendPath, proxyToBackend } from "./backend-proxy";

// Next decodes the path parameters of a route once, and the backend decodes the path it is
// sent once more. The proxy encodes in between, so the backend reads what the client wrote.

const VALUES = ["bob%41", "a/b", "a?b=c", "a#b", "CORP\\bob", "a b", "a+b", "%2e%2e", "../x", "böb", "eth0.100"];

describe("the path the proxy sends to the backend", () => {
  const realFetch = globalThis.fetch;
  const realBackend = process.env.BACKEND_URL;
  let sent: string[] = [];

  beforeEach(() => {
    sent = [];
    process.env.BACKEND_URL = "http://backend.test";
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      sent.push(String(input));
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realBackend === undefined) delete process.env.BACKEND_URL;
    else process.env.BACKEND_URL = realBackend;
  });

  const forward = (path: readonly string[], query = "") =>
    proxyToBackend(new NextRequest(`http://ui.test/api/x${query}`, { method: "POST" }), { path, method: "POST" });

  it("carries every value as one segment that decodes to itself", async () => {
    for (const value of VALUES) {
      sent = [];
      const answer = await forward(["vyos", "pppoe-server", "sessions", value, "reset"], "?limit=1");
      assert.equal(answer.status, 200, value);
      const url = new URL(sent[0]);
      const segments = url.pathname.split("/").slice(1).map(decodeURIComponent);
      assert.deepEqual(segments, ["vyos", "pppoe-server", "sessions", value, "reset"], value);
      assert.equal(url.search, "?limit=1", value);
      assert.equal(url.hash, "", value);
    }
  });

  it("refuses a segment that would lead to another route, and sends nothing", async () => {
    for (const segment of ["", ".", ".."]) {
      assert.equal(backendPath(["vyos", segment, "session"]), null);
      const answer = await forward(["vyos", segment, "session"]);
      assert.equal(answer.status, 400, segment);
      assert.deepEqual(await answer.json(), { error: "Invalid request path" });
    }
    assert.deepEqual(sent, []);
  });

  it("is built by the proxy alone: a route hands over the segments", () => {
    const routes = readdirSync("src/app/api", { recursive: true, encoding: "utf8" })
      .map((name) => `src/app/api/${name.replaceAll("\\", "/")}`)
      .filter((name) => name.endsWith("/route.ts"));
    const proxying = routes.filter((name) => /proxyToBackend\(|proxyOauthConfig\(/.test(readFileSync(name, "utf8")));
    assert.ok(proxying.length >= 12, String(proxying.length));
    for (const name of proxying) {
      assert.doesNotMatch(readFileSync(name, "utf8"), /encodeURIComponent|\.join\(|`\//, name);
    }
  });
});
