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
  throwIfFailed,
  uiIsReachable,
  waitForBackend,
  waitForUi,
} from "./api-error";

describe("answeredMessage", () => {
  it("gives the text the backend put under detail", () => {
    assert.equal(
      answeredMessage({ message: "x", status: 400, details: { detail: "Interface eth9 does not exist" } }, "translated"),
      "Interface eth9 does not exist",
    );
  });

  it("gives the message of a detail that is an object", () => {
    const detail = { error: "No active instance", message: "Connect to an instance first", redirect: "/sites" };
    assert.equal(answeredMessage({ message: "x", status: 400, details: { detail } }, "translated"), "Connect to an instance first");
    assert.equal(answeredMessage({ message: "x", status: 400, details: { detail: { message: 1 } } }, "translated"), "translated");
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
  it("treats a request without a status as lost, whatever text the browser gives it", () => {
    for (const message of ["Failed to fetch", "The network connection was lost.", "Error in input stream"]) {
      assert.equal(isDisconnectError({ message, details: new Error(message) }), true, message);
    }
  });

  it("treats a 5xx that a server in between answered as lost", () => {
    assert.equal(
      isDisconnectError({ message: "x", status: 500, details: { error: "Failed to proxy request to backend" } }),
      true,
    );
    assert.equal(isDisconnectError({ message: "Internal Server Error", status: 500 }), true);
    assert.equal(isDisconnectError({ message: "Server returned an error page (502)", status: 502 }), true);
  });

  it("treats a failure the backend gave a text for, and any 4xx, as an answer", () => {
    for (const [status, detail] of [[500, "Internal server error"], [502, "GraphQL request failed"]] as const) {
      assert.equal(isDisconnectError({ message: detail, status, details: { detail } }), false);
    }
    assert.equal(isDisconnectError({ message: "x", status: 422, details: { detail: [] } }), false);
    assert.equal(isDisconnectError({ message: "x", status: 200 }), false);
    for (const err of [null, undefined, "network error"]) assert.equal(isDisconnectError(err), false);
  });
});

describe("stackRestartOrder", () => {
  it("restarts the frontend, which migrates the database, before the backend that needs the tables", () => {
    const names = ["vymanager-other", "vymanager-backend", "vymanager-postgres", "vymanager-frontend"];
    names.sort((a, b) => stackRestartOrder(a) - stackRestartOrder(b));
    assert.deepEqual(names, ["vymanager-postgres", "vymanager-frontend", "vymanager-backend", "vymanager-other"]);
  });
});

describe("backendIsReachable", () => {
  it("treats a 500 as down: the proxy has no backend, or the backend no database", async () => {
    assert.equal(await backendIsReachable(async () => ({ status: 500 })), false);
  });

  it("treats 401 as up (backend answered)", async () => {
    assert.equal(await backendIsReachable(async () => ({ status: 401 })), true);
  });
});

describe("uiIsReachable", () => {
  it("treats 500 as down", async () => {
    const fetcher = async () => ({ status: 500 });
    assert.equal(await uiIsReachable(fetcher), false);
  });

  it("treats 200 as up", async () => {
    const fetcher = async () => ({ status: 200 });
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
      return { status: 200 };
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
      return { status: n < 2 ? 500 : 200 };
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
