import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { RefusedReads, isRefused } from "./refused-reads";

const refusal = { message: "Permission denied", status: 403 };

describe("a read the user's role does not allow", () => {
  it("is told from any other failure by its status", () => {
    assert.equal(isRefused(refusal), true);
    const others = [
      ...[400, 401, 402, 404, 409, 422, 500, 502, 503].map((status) => ({ message: "no", status })),
      { message: "a status that is not a number", status: "403" },
      { message: "no status" }, new Error("403"), null, undefined, "403", 403,
    ];
    for (const other of others) {
      assert.equal(isRefused(other), false);
    }
  });

  it("gives null and is remembered by its kind, while the other reads give what they read", async () => {
    const reads = new RefusedReads<"dummy" | "wireguard" | "bridge">();

    const got = await Promise.all([
      reads.read("dummy", Promise.resolve({ interfaces: ["dum0"] })),
      reads.read("wireguard", Promise.reject(refusal)),
      reads.read("wireguard", Promise.reject(refusal)),
      reads.read("bridge", Promise.resolve(null)),
    ]);

    assert.deepEqual(got, [{ interfaces: ["dum0"] }, null, null, null]);
    assert.deepEqual([...reads.refused], ["wireguard"]);
  });

  it("does not hide a failure that is not a refusal", async () => {
    const reads = new RefusedReads<"dummy">();
    const down = { message: "Failed to connect", status: 503 };

    await assert.rejects(reads.read("dummy", Promise.reject(down)), (err) => err === down);
    await assert.rejects(Promise.all([reads.read("dummy", Promise.resolve(1)), reads.read("dummy", Promise.reject(new Error("boom")))]), /boom/);
    assert.deepEqual([...reads.refused], []);
  });
});
