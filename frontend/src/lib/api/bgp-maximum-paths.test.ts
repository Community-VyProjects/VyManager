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
  const NETWORK = { prefix: "10.0.0.0/24", route_map: null, backdoor: false, path_limit: null, label: null, rd: null };
  /** The family keeps a network, so clearing maximum-paths never empties it. */
  const family = (ebgp: number | null, ibgp: number | null, afi = AFI) =>
    addressFamily(afi, { networks: [NETWORK], maximum_paths_ebgp: ebgp, maximum_paths_ibgp: ibgp });
  const loaded = family(4, 8);

  it("sets only the changed leaf", async () => {
    const { service, sent } = stub();
    await service.saveMaximumPaths([loaded], AFI, { ebgp: "6", ibgp: "8" });
    assert.deepEqual(sent, [[{ op: "set_af_maximum_paths_ebgp", value: "ipv4-unicast,6" }]]);
  });

  it("sets both leaves from unset", async () => {
    const { service, sent } = stub();
    await service.saveMaximumPaths([], "ipv4-labeled-unicast", { ebgp: "1", ibgp: "256" });
    await service.saveMaximumPaths([family(null, null)], AFI, { ebgp: "1", ibgp: "256" });
    assert.deepEqual(sent, [
      [
        { op: "set_af_maximum_paths_ebgp", value: "ipv4-labeled-unicast,1" },
        { op: "set_af_maximum_paths_ibgp", value: "ipv4-labeled-unicast,256" },
      ],
      [
        { op: "set_af_maximum_paths_ebgp", value: "ipv4-unicast,1" },
        { op: "set_af_maximum_paths_ibgp", value: "ipv4-unicast,256" },
      ],
    ]);
  });

  it("deletes one leaf while the other stays, and the node when both go", async () => {
    const { service, sent } = stub();
    await service.saveMaximumPaths([loaded], AFI, { ebgp: "", ibgp: "8" });
    await service.saveMaximumPaths([loaded], AFI, { ebgp: " ", ibgp: "" });
    assert.deepEqual(sent, [
      [{ op: "delete_af_maximum_paths_ebgp", value: "ipv4-unicast" }],
      [{ op: "delete_af_maximum_paths", value: "ipv4-unicast" }],
    ]);
  });

  it("clearing the only loaded leaf deletes the maximum-paths node", async () => {
    const { service, sent } = stub();
    await service.saveMaximumPaths([family(null, 8, "ipv6-unicast")], "ipv6-unicast", { ebgp: "", ibgp: "" });
    await service.saveMaximumPaths([family(4, null)], AFI, { ebgp: "", ibgp: "" });
    assert.deepEqual(sent, [
      [{ op: "delete_af_maximum_paths", value: "ipv6-unicast" }],
      [{ op: "delete_af_maximum_paths", value: "ipv4-unicast" }],
    ]);
  });

  it("deletes the family when maximum-paths was all it held, and the address-family node with the last family", async () => {
    const { service, sent } = stub();
    const only = addressFamily(AFI, { maximum_paths_ebgp: 4 });
    await service.saveMaximumPaths([only, family(null, null, "ipv6-unicast")], AFI, { ebgp: "", ibgp: "" });
    await service.saveMaximumPaths([only], AFI, { ebgp: "", ibgp: "" });
    assert.deepEqual(sent, [[{ op: "delete_af", value: "ipv4-unicast" }], [{ op: "delete_address_family" }]]);
  });

  it("sends nothing for an unchanged or still-empty form", async () => {
    const { service, sent } = stub();
    assert.equal((await service.saveMaximumPaths([loaded], AFI, { ebgp: "04", ibgp: " 8 " })).success, true);
    await service.saveMaximumPaths([], AFI, { ebgp: "", ibgp: "" });
    assert.deepEqual(sent, []);
  });

  it("throws the device error of a refused commit (#2069)", async () => {
    const { service } = stub({ success: false, error: "Commit failed: maximum-paths" });
    await assert.rejects(service.saveMaximumPaths([loaded], AFI, { ebgp: "6", ibgp: "8" }), { message: "Commit failed: maximum-paths" });
  });
});
