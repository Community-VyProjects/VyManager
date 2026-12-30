import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeSlaDraft,
  portProblem,
  slaDeleteOps,
  slaDraft,
  slaSaveOps,
  type SLADraft,
} from "./sla-save-ops";
import { slaService, type SLAConfig } from "./sla";
import { apiClient } from "./client";

const RANGE = { min: 1, max: 65535 };

const OFF: SLAConfig = {
  configured: false,
  owamp_server: { enabled: false, port: null },
  twamp_server: { enabled: false, port: null },
};

const STORED: SLAConfig = {
  configured: true,
  owamp_server: { enabled: true, port: 8610 },
  twamp_server: { enabled: true, port: null },
};

function save(original: SLAConfig, patch: Partial<SLADraft>) {
  return slaSaveOps(original, normalizeSlaDraft({ ...slaDraft(original), ...patch }));
}

describe("ports", () => {
  it("reads an enabled server's port as a whole number; blank is the default port", () => {
    const port = (owampPort: string) =>
      normalizeSlaDraft({ owampEnabled: true, owampPort, twampEnabled: false, twampPort: "" }).owamp_server.port;
    assert.equal(port(""), null);
    assert.equal(port(" 862 "), 862);
    assert.ok(Number.isNaN(port("1e3") as number));
    assert.ok(Number.isNaN(port("86.1") as number));
  });

  it("checks an enabled server's port against the capability range", () => {
    assert.equal(portProblem(true, "", RANGE), null);
    assert.equal(portProblem(true, "65535", RANGE), null);
    assert.deepEqual(portProblem(true, "0", RANGE), { problem: "portRange", params: RANGE });
    assert.deepEqual(portProblem(true, "65536", RANGE), { problem: "portRange", params: RANGE });
    assert.deepEqual(portProblem(true, "1e3", RANGE), { problem: "portRange", params: RANGE });
    assert.equal(portProblem(false, "junk", RANGE), null);
  });

  it("takes a port at both bounds and refuses a sign, exponent or fraction", () => {
    for (const typed of ["", "  ", "1", "65535", " 862 ", "0862", "00000000862"]) {
      assert.equal(portProblem(true, typed, RANGE), null, typed);
    }
    for (const typed of ["0", "65536", "-862", "+862", "1e3", "86.1", "00000065536", "8 62"]) {
      assert.deepEqual(portProblem(true, typed, RANGE), { problem: "portRange", params: RANGE }, typed);
      assert.equal(portProblem(false, typed, RANGE), null, typed);
    }
  });
});

describe("save", () => {
  it("emits nothing for an untouched save", () => {
    assert.deepEqual(save(STORED, {}), []);
    assert.deepEqual(save(OFF, {}), []);
  });

  it("turns a server on with its port, and on with the default port", () => {
    assert.deepEqual(save(OFF, { owampEnabled: true, owampPort: " 0861 ", twampEnabled: true }), [
      { op: "set_owamp_server" },
      { op: "set_owamp_server_port", value: "861" },
      { op: "set_twamp_server" },
    ]);
  });

  it("turns a server off with one delete, its port included", () => {
    assert.deepEqual(save(STORED, { owampEnabled: false, owampPort: "" }), [{ op: "delete_owamp_server" }]);
  });

  it("sets a changed port and clears a blanked one", () => {
    assert.deepEqual(save(STORED, { owampPort: "", twampPort: "9000" }), [
      { op: "delete_owamp_server_port" },
      { op: "set_twamp_server_port", value: "9000" },
    ]);
  });

  it("deletes the service through its root", () => {
    assert.deepEqual(slaDeleteOps(), [{ op: "delete_sla" }]);
  });
});

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("posts the settings and service delete ops and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await slaService.updateSettings(STORED, normalizeSlaDraft({ ...slaDraft(STORED), twampEnabled: false }));
      await slaService.deleteService();
      assert.deepEqual(stub.calls, [
        ["/vyos/sla/batch", { operations: [{ op: "delete_twamp_server" }] }],
        ["/vyos/sla/batch", { operations: [{ op: "delete_sla" }] }],
      ]);
      assert.deepEqual(await slaService.updateSettings(STORED, STORED), { success: true });
      assert.equal(stub.calls.length, 2);
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(slaService.deleteService(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
    const empty = stubPost({ success: false, error: null });
    try {
      await assert.rejects(slaService.deleteService(), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});
