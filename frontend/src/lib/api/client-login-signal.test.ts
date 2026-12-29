import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { onLoginQuestioned } from "../login-signal";

// A request without a login does not reach the backend: the proxy redirects it to the login
// page, and the browser hands the client that page with status 200. The client says so, as
// it does for a 401 of the backend, and SessionWatch asks about the login at once.

type Globals = { window?: unknown; fetch?: unknown };
const globals = globalThis as Globals;
let saved: Globals;
let answer: () => Response;
let heard = 0;
let off: () => void;

const redirectedTo = (url: string, body: string) =>
  Object.defineProperties(new Response(body, { status: 200 }), {
    redirected: { value: true },
    url: { value: url },
  });

beforeEach(() => {
  saved = { window: globals.window, fetch: globals.fetch };
  globals.window = { location: { pathname: "/system/ntp" } };
  globals.fetch = async () => answer();
  heard = 0;
  off = onLoginQuestioned(() => {
    heard += 1;
  });
});

afterEach(() => {
  off();
  globals.window = saved.window;
  globals.fetch = saved.fetch;
});

describe("api client and the login signal", () => {
  it("raises the signal when a request is answered by the login page or with 401, and still fails the request", async () => {
    const { ApiClient } = await import("./client");
    const client = new ApiClient("/api");
    answer = () => redirectedTo("http://localhost:3000/login", "<!DOCTYPE html><html></html>");

    await assert.rejects(client.get("/vyos/ntp/config"), { message: "Server returned an HTML page instead of JSON" });
    assert.equal(heard, 1);
    await assert.rejects(client.post("/vyos/ntp/batch", { operations: [] }));
    assert.equal(heard, 2);
    answer = () => new Response(JSON.stringify({ detail: "Session expired. Please log in again." }), { status: 401 });
    await assert.rejects(client.get("/vyos/ntp/config"), { status: 401 });
    assert.equal(heard, 3);
  });

  it("stays quiet for any other answer", async () => {
    const { ApiClient } = await import("./client");
    const client = new ApiClient("/api");

    answer = () => new Response(JSON.stringify({ success: true }), { status: 200 });
    await client.get("/vyos/ntp/config");
    answer = () => new Response(JSON.stringify({ detail: "no" }), { status: 403 });
    await assert.rejects(client.get("/vyos/ntp/config"));
    answer = () => redirectedTo("http://localhost:3000/api/vyos/ntp/config/", JSON.stringify({ success: true }));
    await client.get("/vyos/ntp/config");
    assert.equal(heard, 0);
  });
});
