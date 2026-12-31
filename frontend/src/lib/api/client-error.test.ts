import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { clearRecentErrors, getRecentErrors } from "../error-capture";
import type { ApiError } from "../types/api";

type Globals = { window?: unknown; fetch?: unknown };
const globals = globalThis as Globals;
let saved: Globals;
let nextStatus = 400;
let nextBody = "{}";

beforeEach(() => {
  saved = { window: globals.window, fetch: globals.fetch };
  globals.window = { location: { pathname: "/test" } };
  globals.fetch = async () =>
    new Response(nextBody, {
      status: nextStatus,
      headers: { "Content-Type": "application/json" },
    });
  nextStatus = 400;
  nextBody = "{}";
});

afterEach(() => {
  globals.window = saved.window;
  globals.fetch = saved.fetch;
});

async function expectApiError(endpoint = "/vyos/test"): Promise<ApiError> {
  const { ApiClient } = await import("./client");
  const client = new ApiClient("/api");
  let caught: unknown;
  try {
    await client.get(endpoint);
  } catch (err) {
    caught = err;
  }
  assert.ok(caught && typeof caught === "object", "expected ApiError object to be thrown");
  return caught as ApiError;
}

describe("ApiClient error message extraction", () => {
  it("extracts string messages from FastAPI 422 validation detail arrays while preserving details", async () => {
    const payload = {
      detail: [{ loc: ["body", "address"], msg: "Field required", type: "missing" }],
    };
    nextStatus = 422;
    nextBody = JSON.stringify(payload);

    const err = await expectApiError();
    assert.equal(typeof err.message, "string");
    assert.equal(err.message, "address: Field required");
    assert.equal(err.status, 422);
    assert.deepEqual(err.details, payload);
  });

  it("joins multiple string or msg items in detail arrays", async () => {
    const payload = {
      detail: [
        { loc: ["body", "a"], msg: "First error", type: "value_error" },
        "Second error",
      ],
    };
    nextStatus = 422;
    nextBody = JSON.stringify(payload);

    const err = await expectApiError();
    assert.equal(err.message, "a: First error; Second error");
  });

  it("names the field of each validation item, nested ones too, and says a repeated item once", async () => {
    nextStatus = 422;
    nextBody = JSON.stringify({
      detail: [
        { loc: ["body", "address"], msg: "Field required", type: "missing" },
        { loc: ["body", "peers", 0, "port"], msg: "Field required", type: "missing" },
        { loc: ["query", "limit"], msg: "Input should be a valid integer", type: "int_parsing" },
        { loc: ["body", "address"], msg: "Field required", type: "missing" },
        { loc: ["body"], msg: "Field required", type: "missing" },
        { msg: "No location" },
      ],
    });

    const err = await expectApiError();
    assert.equal(
      err.message,
      "address: Field required; peers.0.port: Field required; limit: Input should be a valid integer; Field required; No location",
    );
  });

  it("falls back to the HTTP status message for a blank detail", async () => {
    for (const payload of [{ detail: "   " }, { detail: ["  ", { loc: ["body", "a"], msg: " " }] }, { detail: { message: " " } }]) {
      nextStatus = 400;
      nextBody = JSON.stringify(payload);
      const err = await expectApiError();
      assert.equal(err.message, "HTTP error! status: 400");
    }
  });

  it("keeps a plain string detail, message or error as it is", async () => {
    for (const [payload, said] of [
      [{ detail: "Interface eth9 does not exist" }, "Interface eth9 does not exist"],
      [{ message: "From message" }, "From message"],
      [{ error: "Failed to proxy request to backend" }, "Failed to proxy request to backend"],
      [{ detail: { code: 1 }, error: "From error" }, "From error"],
    ] as const) {
      nextStatus = 400;
      nextBody = JSON.stringify(payload);
      const err = await expectApiError();
      assert.equal(err.message, said);
    }
  });

  it("falls back to HTTP status message on empty or non-msg 422 arrays", async () => {
    nextStatus = 422;
    nextBody = JSON.stringify({ detail: [] });
    const emptyErr = await expectApiError();
    assert.equal(emptyErr.message, "HTTP error! status: 422");
    assert.equal(emptyErr.status, 422);

    nextBody = JSON.stringify({ detail: [{ loc: ["body"], type: "missing" }, 42] });
    const nonMsgErr = await expectApiError();
    assert.equal(nonMsgErr.message, "HTTP error! status: 422");
    assert.equal(nonMsgErr.status, 422);
  });

  it("never assigns a raw object or [object Object] for object detail, message, or error fields", async () => {
    for (const payload of [
      { detail: { code: "E_BAD" } },
      { message: { nested: true } },
      { error: { reason: 123 } },
    ]) {
      nextStatus = 400;
      nextBody = JSON.stringify(payload);
      const err = await expectApiError();
      assert.equal(typeof err.message, "string");
      assert.notEqual(err.message, "[object Object]");
      assert.equal(err.message, "HTTP error! status: 400");
      assert.deepEqual(err.details, payload);
    }

    nextStatus = 400;
    nextBody = JSON.stringify({ detail: { message: "Nested detail error" } });
    const nestedErr = await expectApiError();
    assert.equal(typeof nestedErr.message, "string");
    assert.equal(nestedErr.message, "Nested detail error");
  });

  it("preserves status 503 when detail is an object without throwing TypeError on .includes", async () => {
    const payload = { detail: { reason: "upstream unavailable" } };
    nextStatus = 503;
    nextBody = JSON.stringify(payload);

    const err = await expectApiError();
    assert.equal(err.status, 503);
    assert.equal(typeof err.message, "string");
    assert.equal(err.message, "HTTP error! status: 503");
    assert.deepEqual(err.details, payload);
  });

  it("normalizes 503 Failed to connect message while keeping err.details.detail intact", async () => {
    const rawDetail = "Failed to connect to VyOS device: timed out";
    nextStatus = 503;
    nextBody = JSON.stringify({ detail: rawDetail });

    const err = await expectApiError();
    assert.equal(err.status, 503);
    assert.equal(err.message, "Failed to connect");
    assert.deepEqual(err.details, { detail: rawDetail });
  });

  it("handles JSON null body cleanly without throwing TypeError", async () => {
    nextStatus = 400;
    nextBody = "null";

    const err = await expectApiError();
    assert.equal(err.status, 400);
    assert.equal(err.message, "HTTP error! status: 400");
    assert.equal(err.details, null);
  });

  it("reads a validation item whose loc is not what FastAPI sends, without failing", async () => {
    nextStatus = 422;
    nextBody = JSON.stringify({
      detail: [
        { loc: [{ toString: 1 }, "address", null, ["x"], 2], msg: "Field required" },
        { loc: "body", msg: "Not a list" },
        { loc: ["address", "body"], msg: "Named body" },
      ],
    });

    const err = await expectApiError();
    assert.equal(err.message, "address.2: Field required; Not a list; address.body: Named body");
    assert.equal(err.status, 422);
  });

  it("says the first few items of a long validation list and how many more there are", async () => {
    nextStatus = 422;
    nextBody = JSON.stringify({
      detail: Array.from({ length: 2000 }, (_, index) => ({ loc: ["body", `f${index}`], msg: "Field required" })),
    });

    const err = await expectApiError();
    assert.equal(
      err.message,
      "f0: Field required; f1: Field required; f2: Field required; f3: Field required; f4: Field required; (+1995 more)",
    );

    nextBody = JSON.stringify({
      detail: Array.from({ length: 5 }, (_, index) => ({ loc: ["body", `f${index}`], msg: "Field required" })),
    });
    assert.doesNotMatch((await expectApiError()).message, /more\)$/);
  });

  it("calls an HTML body an error page, however the page begins", async () => {
    for (const body of [
      "<!DOCTYPE html><html><body>Bad Gateway</body></html>",
      "<!doctype html>\n<html>",
      "<html>\r\n<head><title>502 Bad Gateway</title></head>",
      "  <HTML lang=\"en\">",
    ]) {
      nextStatus = 502;
      nextBody = body;
      const err = await expectApiError();
      assert.equal(err.message, "Server returned an error page (502)");
      assert.equal(err.details, undefined);
    }
  });

  it("gives the start of a plain text body, and the HTTP status message for a blank one", async () => {
    nextStatus = 500;
    nextBody = `  Internal Server Error ${"x".repeat(400)}`;
    const long = await expectApiError();
    assert.equal(long.message.length, 200);
    assert.ok(long.message.startsWith("Internal Server Error x"));

    for (const body of ["", "   \n"]) {
      nextStatus = 500;
      nextBody = body;
      assert.equal((await expectApiError()).message, "HTTP error! status: 500");
    }
  });
});

describe("ApiClient with an answer that is not an error status", () => {
  it("records a save VyOS refused with its text, and in plain words when the error is no text", async () => {
    const { ApiClient } = await import("./client");
    for (const [error, said] of [
      ["Commit failed", "200 Commit failed"],
      [{ reason: 1 }, "200 Operation failed"],
      ["  ", "200 Operation failed"],
      [undefined, "200 Operation failed"],
    ] as const) {
      clearRecentErrors();
      nextStatus = 200;
      nextBody = JSON.stringify({ success: false, error });
      await new ApiClient("/api").get("/vyos/test");
      assert.deepEqual(getRecentErrors().map((entry) => entry.message), [said]);
    }
    clearRecentErrors();
  });

  it("does not record a refusal that carries a reason code: its screen explains it", async () => {
    const { ApiClient } = await import("./client");
    for (const [reason, recorded] of [["busy", 0], ["unreachable", 0], [null, 1], ["", 1]] as const) {
      clearRecentErrors();
      nextStatus = 200;
      const answer = { success: false, reason, detail: null };
      nextBody = JSON.stringify(answer);
      assert.deepEqual(await new ApiClient("/api").delete("/session/instances/one/router-access"), answer);
      assert.equal(getRecentErrors().length, recorded, String(reason));
    }
    clearRecentErrors();
  });

  it("does not record the conflicts of a pending commit, and records any other refused one", async () => {
    const { ApiClient } = await import("./client");
    for (const [conflicts, recorded] of [[[{ change_id: "1", reason: "changed" }], 0], [[], 1]] as const) {
      clearRecentErrors();
      nextStatus = 200;
      nextBody = JSON.stringify({ success: false, committed: 0, error: "Commit failed", conflicts });
      await new ApiClient("/api").post("/vyos/config/pending/commit", { scope: "mine" });
      assert.equal(getRecentErrors().length, recorded);
    }
    clearRecentErrors();
  });

  it("calls an HTML page an HTML page, however it begins", async () => {
    for (const body of ["<!DOCTYPE html><html></html>", "<!doctype html>\n<html>", "<html>\n<head></head>"]) {
      nextStatus = 200;
      nextBody = body;
      assert.equal((await expectApiError()).message, "Server returned an HTML page instead of JSON");
    }
    nextStatus = 200;
    nextBody = "plain text";
    assert.equal((await expectApiError()).message, "Server returned non-JSON response");
  });
});
