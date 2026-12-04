import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

// "Commit anyway" must name the collision report it is about: the backend takes force without
// one as "over whatever collides", which the browser must never ask for.

type Globals = { window?: unknown; fetch?: unknown };
const globals = globalThis as Globals;
let saved: Globals;
let bodies: unknown[];

beforeEach(() => {
  saved = { window: globals.window, fetch: globals.fetch };
  bodies = [];
  globals.window = { location: { pathname: "/" } };
  globals.fetch = async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };
});

afterEach(() => {
  globals.window = saved.window;
  globals.fetch = saved.fetch;
});

describe("pending commit request", () => {
  it("forces only together with the report that was shown", async () => {
    const { pendingService } = await import("./pending");

    await pendingService.commit("all");
    await pendingService.commit("mine", "abc");
    await pendingService.commit("all", "");

    assert.deepEqual(bodies, [
      { scope: "all", force: false },
      { scope: "mine", force: true, acknowledged: "abc" },
      { scope: "all", force: true, acknowledged: "" },
    ]);
  });
});
