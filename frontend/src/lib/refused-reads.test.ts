import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { thrownMessage } from "./api-error";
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

describe("a load of the interfaces page that fails for another reason", () => {
  it("shows the API's own message: the client throws plain objects, which are no Error", () => {
    const down = { message: "Failed to connect to VyOS device", status: 503 };
    assert.equal(thrownMessage(down, "Failed to load interfaces"), "Failed to connect to VyOS device");
    assert.equal(thrownMessage({ status: 500 }, "Failed to load interfaces"), "Failed to load interfaces");

    const page = readFileSync("src/app/network/interfaces/page.tsx", "utf8");
    const load = page.slice(page.indexOf("const loadData = async"));
    const caught = load.slice(load.indexOf("} catch (err) {"), load.indexOf("} finally {"));
    assert.match(caught, /setError\(thrownMessage\(err, t\("page\.loadFailed"\)\)\);/);
    assert.doesNotMatch(caught, /instanceof Error/);
  });
});
