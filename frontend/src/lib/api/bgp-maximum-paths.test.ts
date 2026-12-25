import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BgpService, type BgpBatchOperation } from "./bgp";
import { addressFamily } from "./bgp-test-fixtures";

function stub(result: { success: boolean; error?: string } = { success: true }) {
  const sent: BgpBatchOperation[][] = [];
  const service = new BgpService(async (operations) => {
    sent.push(operations);
    return result;
  });
  return { service, sent };
}

describe("bgp saveMaximumPaths", () => {
  const AFI = "ipv4-unicast";
  const loaded = addressFamily(AFI, { maximum_paths_ebgp: 4, maximum_paths_ibgp: 8 });

  it("sets only the changed leaf", async () => {
    const { service, sent } = stub();
    await service.saveMaximumPaths(AFI, loaded, { ebgp: "6", ibgp: "8" });
    assert.deepEqual(sent, [[{ op: "set_af_maximum_paths_ebgp", value: "ipv4-unicast,6" }]]);
  });

  it("deletes one leaf while the other stays, and the node when both go", async () => {
    const { service, sent } = stub();
    await service.saveMaximumPaths(AFI, loaded, { ebgp: "", ibgp: "8" });
    await service.saveMaximumPaths(AFI, loaded, { ebgp: " ", ibgp: "" });
    assert.deepEqual(sent, [
      [{ op: "delete_af_maximum_paths_ebgp", value: "ipv4-unicast" }],
      [{ op: "delete_af_maximum_paths", value: "ipv4-unicast" }],
    ]);
  });

  it("sends nothing for an unchanged or still-empty form", async () => {
    const { service, sent } = stub();
    assert.equal((await service.saveMaximumPaths(AFI, loaded, { ebgp: "04", ibgp: " 8 " })).success, true);
    await service.saveMaximumPaths(AFI, undefined, { ebgp: "", ibgp: "" });
    assert.deepEqual(sent, []);
  });

  it("throws the device error of a refused commit (#2069)", async () => {
    const { service } = stub({ success: false, error: "Commit failed: maximum-paths" });
    await assert.rejects(service.saveMaximumPaths(AFI, loaded, { ebgp: "6", ibgp: "8" }), { message: "Commit failed: maximum-paths" });
  });
});
