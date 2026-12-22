import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  answeredMessage,
  answeredRun,
  backendIsReachable,
  caughtMessage,
  isDisconnectError,
  rejectedCommit,
  stackRestartOrder,
  thrownMessage,
  throwIfFailed,
  uiIsReachable,
  waitForBackend,
  waitForUi,
} from "./api-error";

describe("thrownMessage", () => {
  it("reads ApiError objects", () => {
    assert.equal(
      thrownMessage({ message: "Failed to proxy request to backend" }),
      "Failed to proxy request to backend",
    );
  });

  it("uses the caller fallback when the throw has no message", () => {
    assert.equal(thrownMessage(null, "translated"), "translated");
    assert.equal(thrownMessage({ message: "" }, "translated"), "translated");
    assert.equal(thrownMessage({}, "translated"), "translated");
    assert.equal(thrownMessage(new Error(""), "translated"), "translated");
    assert.equal(thrownMessage("text", "translated"), "translated");
    assert.equal(thrownMessage(undefined), "Command failed");
  });

  it("uses the fallback for a message that is no text", () => {
    assert.equal(thrownMessage({ message: { a: 1 } }, "translated"), "translated");
    assert.equal(thrownMessage({ message: ["x"] }, "translated"), "translated");
    assert.equal(thrownMessage({ message: 42 }, "translated"), "translated");
    assert.equal(thrownMessage({ message: null }, "translated"), "translated");
  });

  it("reads an Error's message", () => {
    assert.equal(thrownMessage(new Error("boom"), "translated"), "boom");
  });
});

describe("answeredMessage", () => {
  it("gives the text the backend put under detail", () => {
    assert.equal(
      answeredMessage({ message: "x", status: 400, details: { detail: "Interface eth9 does not exist" } }, "translated"),
      "Interface eth9 does not exist",
    );
  });

  it("gives the fallback for the client's own texts and the proxy's answers", () => {
    assert.equal(answeredMessage({ message: "HTTP error! status: 500", status: 500 }, "translated"), "translated");
    assert.equal(answeredMessage({ message: "Network error occurred" }, "translated"), "translated");
    assert.equal(
      answeredMessage({ message: "x", status: 500, details: { error: "Failed to proxy request to backend" } }, "translated"),
      "translated",
    );
    assert.equal(answeredMessage({ message: "x", status: 502, details: "<html>" }, "translated"), "translated");
    assert.equal(answeredMessage({ message: "x", details: { detail: "no status" } }, "translated"), "translated");
    assert.equal(answeredMessage(null, "translated"), "translated");
    assert.equal(answeredMessage("text", "translated"), "translated");
  });

  it("gives the fallback for a detail that is no text or is blank", () => {
    const list = [{ loc: ["body", "address"], msg: "Field required", type: "missing" }];
    assert.equal(answeredMessage({ message: "x", status: 422, details: { detail: list } }, "translated"), "translated");
    assert.equal(answeredMessage({ message: "x", status: 400, details: { detail: { code: 1 } } }, "translated"), "translated");
    assert.equal(answeredMessage({ message: "x", status: 400, details: { detail: "  " } }, "translated"), "translated");
  });
});

describe("caughtMessage", () => {
  it("gives the message of an Error the try threw itself", () => {
    assert.equal(caughtMessage(new Error("VLAN ID must be 1-4094"), "translated"), "VLAN ID must be 1-4094");
  });

  it("gives what the backend answered for an API failure", () => {
    assert.equal(
      caughtMessage({ message: "x", status: 400, details: { detail: "Interface eth9 does not exist" } }, "translated"),
      "Interface eth9 does not exist",
    );
  });

  it("gives the fallback for the client's own texts, a detail that is no text and an empty Error", () => {
    assert.equal(caughtMessage({ message: "HTTP error! status: 500", status: 500 }, "translated"), "translated");
    assert.equal(caughtMessage({ message: "Network error occurred" }, "translated"), "translated");
    const list = [{ loc: ["body", "address"], msg: "Field required", type: "missing" }];
    assert.equal(caughtMessage({ message: "x", status: 422, details: { detail: list } }, "translated"), "translated");
    assert.equal(caughtMessage(new Error(""), "translated"), "translated");
    assert.equal(caughtMessage(null, "translated"), "translated");
  });
});

describe("answeredRun", () => {
  it("resolves when the call does", async () => {
    let called = 0;
    await answeredRun(async () => {
      called += 1;
      return { success: true };
    }, "Failed")();
    assert.equal(called, 1);
  });

  it("throws the backend's own text as an Error", async () => {
    const run = answeredRun(
      () => Promise.reject({ message: "Site has active sessions", status: 409, details: { detail: "Site has active sessions" } }),
      "Failed to delete site",
    );
    await assert.rejects(run, (err: unknown) => err instanceof Error && err.message === "Site has active sessions");
  });

  it("throws the translated fallback for what the client or the proxy made up", async () => {
    for (const failure of [
      { message: "HTTP error! status: 502", status: 502 },
      { message: "Network error occurred", status: 0 },
      { message: "Failed to proxy request to backend", status: 500, details: { error: "Failed to proxy request to backend" } },
      { message: "[object Object]", status: 422, details: { detail: [{ msg: "field required" }] } },
      new Error("fetch failed"),
      null,
    ]) {
      const run = answeredRun(() => Promise.reject(failure), "删除站点失败");
      await assert.rejects(run, (err: unknown) => err instanceof Error && err.message === "删除站点失败");
    }
  });
});

describe("rejectedCommit", () => {
  it("carries the device error where caughtMessage reads it, and an empty one gives the fallback", () => {
    assert.equal(caughtMessage(rejectedCommit({ error: "Commit failed" }), "translated"), "Commit failed");
    assert.equal(caughtMessage(rejectedCommit({ error: null }), "translated"), "translated");
    assert.equal(caughtMessage(rejectedCommit({}), "translated"), "translated");
  });
});

describe("throwIfFailed", () => {
  it("returns a committed answer as it is", () => {
    const answer = { success: true, data: { message: "ok" } };
    assert.equal(throwIfFailed(answer), answer);
  });

  it("throws the rejectedCommit of a refused answer", () => {
    assert.throws(() => throwIfFailed({ success: false, error: "Commit failed" }), (err: unknown) => {
      assert.deepEqual(err, rejectedCommit({ error: "Commit failed" }));
      return true;
    });
    assert.throws(() => throwIfFailed({ success: false }), (err: unknown) => {
      assert.equal(caughtMessage(err, "translated"), "translated");
      return true;
    });
  });
});

describe("isDisconnectError", () => {
  it("treats the Next.js proxy 500 as a drop", () => {
    assert.equal(
      isDisconnectError({ message: "Failed to proxy request to backend" }),
      true,
    );
  });

  it("treats Internal Server Error as a drop", () => {
    assert.equal(isDisconnectError({ message: "Internal Server Error" }), true);
  });
});

describe("stackRestartOrder", () => {
  it("restarts frontend last so the UI can wait on the API", () => {
    const names = ["vymanager-backend", "vymanager-postgres", "vymanager-frontend"];
    names.sort((a, b) => stackRestartOrder(a) - stackRestartOrder(b));
    assert.deepEqual(names, [
      "vymanager-postgres",
      "vymanager-backend",
      "vymanager-frontend",
    ]);
  });
});

describe("backendIsReachable", () => {
  it("treats 500 proxy failures as down", async () => {
    const fetcher = async () => ({
      status: 500,
      json: async () => ({ error: "Failed to proxy request to backend" }),
    });
    assert.equal(await backendIsReachable(fetcher), false);
  });

  it("treats 401 as up (backend answered)", async () => {
    const fetcher = async () => ({
      status: 401,
      json: async () => ({ detail: "Authentication required" }),
    });
    assert.equal(await backendIsReachable(fetcher), true);
  });
});

describe("uiIsReachable", () => {
  it("treats 500 as down", async () => {
    const fetcher = async () => ({ status: 500, json: async () => ({}) });
    assert.equal(await uiIsReachable(fetcher), false);
  });

  it("treats 200 as up", async () => {
    const fetcher = async () => ({ status: 200, json: async () => ({}) });
    assert.equal(await uiIsReachable(fetcher), true);
  });
});

describe("waitForBackend", () => {
  it("returns true once a probe succeeds", async () => {
    let n = 0;
    const fetcher = async () => {
      n += 1;
      if (n < 3) {
        throw new Error("fetch failed");
      }
      return { status: 200, json: async () => ({}) };
    };
    const ok = await waitForBackend({
      fetcher,
      timeoutMs: 5_000,
      intervalMs: 1,
      sleep: async () => undefined,
    });
    assert.equal(ok, true);
    assert.equal(n, 3);
  });
});

describe("waitForUi", () => {
  it("keeps waiting while the UI returns 500", async () => {
    let n = 0;
    const fetcher = async () => {
      n += 1;
      return { status: n < 2 ? 500 : 200, json: async () => ({}) };
    };
    const ok = await waitForUi({
      fetcher,
      timeoutMs: 5_000,
      intervalMs: 1,
      sleep: async () => undefined,
    });
    assert.equal(ok, true);
    assert.equal(n, 2);
  });
});
