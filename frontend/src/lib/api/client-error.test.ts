import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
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
});
