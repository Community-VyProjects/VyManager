import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { beginSave, onPendingChanged } from "../pending-signal";

// The client raises "the pending changes may have changed" after a write under /vyos/ that the
// server accepted: a browser's save is staged, and the banner must fetch its list again.

type Globals = { window?: unknown; fetch?: unknown };
const globals = globalThis as Globals;
let saved: Globals;
let status = 200;
let stagedAnswer = false;
let heard = 0;
let off: () => void;

beforeEach(() => {
  saved = { window: globals.window, fetch: globals.fetch };
  globals.window = { location: { pathname: "/system/ntp" } };
  globals.fetch = async () =>
    new Response(JSON.stringify({ success: true }), {
      status, headers: stagedAnswer ? { "X-VyManager-Staged": "1" } : {},
    });
  status = 200;
  stagedAnswer = false;
  heard = 0;
  off = onPendingChanged(() => {
    heard += 1;
  });
});

afterEach(() => {
  off();
  globals.window = saved.window;
  globals.fetch = saved.fetch;
});

describe("api client and the pending signal", () => {
  it("knows a save staged something only from the backend's word on an answer since it began", async () => {
    const { ApiClient } = await import("./client");
    const client = new ApiClient("/api");

    const nothingSent = beginSave();
    assert.equal(nothingSent(), false);

    const notStaged = beginSave();
    await client.post("/vyos/system/batch", { operations: [] }); // 200, but the backend staged nothing
    assert.equal(notStaged(), false);

    stagedAnswer = true;
    const staged = beginSave();
    await client.post("/vyos/system/batch", { operations: [] });
    assert.equal(staged(), true);
    assert.equal(notStaged(), true); // still open: something was staged since it began

    const after = beginSave();
    assert.equal(after(), false);
  });

  it("raises the signal after an accepted write under /vyos/, and after nothing else", async () => {
    const { ApiClient } = await import("./client");
    const client = new ApiClient("/api");

    await client.get("/vyos/ntp/config");
    assert.equal(heard, 0);

    await client.post("/vyos/ntp/batch", { operations: [] });
    assert.equal(heard, 1);

    await client.delete("/vyos/config/pending/abc");
    assert.equal(heard, 2);

    await client.post("/session/connect", {});
    assert.equal(heard, 2);

    status = 403;
    await assert.rejects(client.post("/vyos/ntp/batch", { operations: [] }));
    assert.equal(heard, 2);
  });
});
