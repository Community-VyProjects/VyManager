import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BgpService, type BgpBatchOperation } from "./bgp";
import { bgpParametersForm } from "./bgp-save-ops";
import { parameters } from "./bgp-test-fixtures";

function stub() {
  const sent: BgpBatchOperation[][] = [];
  const service = new BgpService(async (operations) => {
    sent.push(operations);
    return { success: true };
  });
  return { service, sent };
}

const bestpath = (patch: Partial<ReturnType<typeof parameters>["bestpath"]> = {}) =>
  parameters({
    bestpath: {
      as_path_confed: false,
      as_path_ignore: false,
      as_path_multipath_relax: false,
      bandwidth: null,
      compare_routerid: false,
      med: null,
      peer_type_multipath_relax: false,
      ...patch,
    },
  });

describe("bgp saveParameters bestpath", () => {
  it("sets a flag, the bandwidth and each med value", async () => {
    const { service, sent } = stub();
    await service.saveParameters(bestpath(), bgpParametersForm(bestpath({ as_path_ignore: true, bandwidth: "ignore", med: ["confed", "missing-as-worst"] })));
    assert.deepEqual(sent, [[
      { op: "set_parameters_bestpath_as_path_ignore" },
      { op: "set_parameters_bestpath_bandwidth", value: "ignore" },
      { op: "set_parameters_bestpath_med", value: "confed" },
      { op: "set_parameters_bestpath_med", value: "missing-as-worst" },
    ]]);
  });

  it("deletes one med value while the other stays", async () => {
    const { service, sent } = stub();
    const loaded = bestpath({ med: ["confed", "missing-as-worst"] });
    await service.saveParameters(loaded, bgpParametersForm(bestpath({ med: ["confed"] })));
    assert.deepEqual(sent, [[{ op: "delete_parameters_bestpath_med", value: "missing-as-worst" }]]);
  });

  it("reads the med values as a set: another order is no change", async () => {
    const { service, sent } = stub();
    await service.saveParameters(bestpath({ med: ["confed", "missing-as-worst"] }), bgpParametersForm(bestpath({ med: ["missing-as-worst", "confed"] })));
    assert.deepEqual(sent, []);
  });

  it("deletes the bestpath node when its last leaf goes, and parameters when bestpath was all it held (lab: a leaf delete leaves the bare node)", async () => {
    const { service, sent } = stub();
    const loaded = bestpath({ compare_routerid: true, med: ["confed"] });
    await service.saveParameters({ ...loaded, cluster_id: "192.0.2.9" }, bgpParametersForm({ ...bestpath(), cluster_id: "192.0.2.9" }));
    await service.saveParameters({ ...loaded, router_id: "192.0.2.1" }, bgpParametersForm(bestpath()));
    await service.saveParameters(loaded, bgpParametersForm(bestpath()));
    assert.deepEqual(sent, [[{ op: "delete_parameters_bestpath" }], [{ op: "delete_parameters_bestpath" }], [{ op: "delete_parameters" }]]);
  });

  it("deletes `as-path` or `peer-type` with its last flag while another bestpath leaf stays (lab: the leaf delete alone fails the commit)", async () => {
    const { service, sent } = stub();
    const loaded = bestpath({ compare_routerid: true, as_path_confed: true, peer_type_multipath_relax: true });
    await service.saveParameters(loaded, bgpParametersForm(bestpath({ compare_routerid: true })));
    await service.saveParameters(loaded, bgpParametersForm(bestpath({ compare_routerid: true, peer_type_multipath_relax: true })));
    await service.saveParameters(loaded, bgpParametersForm(bestpath({ compare_routerid: true, as_path_confed: true })));
    // Every as-path flag at once: still one op.
    const three = bestpath({ med: ["confed"], as_path_confed: true, as_path_ignore: true, as_path_multipath_relax: true });
    await service.saveParameters(three, bgpParametersForm(bestpath({ med: ["confed"] })));
    assert.deepEqual(sent, [
      [{ op: "delete_parameters_bestpath_as_path" }, { op: "delete_parameters_bestpath_peer_type" }],
      [{ op: "delete_parameters_bestpath_as_path" }],
      [{ op: "delete_parameters_bestpath_peer_type" }],
      [{ op: "delete_parameters_bestpath_as_path" }],
    ]);
  });

  it("deletes one as-path flag with its own delete while another as-path flag stays, and sets one beside it", async () => {
    const { service, sent } = stub();
    const loaded = bestpath({ as_path_confed: true, as_path_ignore: true });
    await service.saveParameters(loaded, bgpParametersForm(bestpath({ as_path_ignore: true })));
    await service.saveParameters(loaded, bgpParametersForm(bestpath({ as_path_confed: true, as_path_multipath_relax: true })));
    assert.deepEqual(sent, [
      [{ op: "delete_parameters_bestpath_as_path_confed" }],
      [{ op: "delete_parameters_bestpath_as_path_ignore" }, { op: "set_parameters_bestpath_as_path_multipath_relax" }],
    ]);
  });

  it("deletes bestpath itself when as-path or peer-type was all it held", async () => {
    const { service, sent } = stub();
    const kept = { cluster_id: "192.0.2.9" };
    await service.saveParameters({ ...bestpath({ as_path_ignore: true }), ...kept }, bgpParametersForm({ ...bestpath(), ...kept }));
    await service.saveParameters({ ...bestpath({ peer_type_multipath_relax: true }), ...kept }, bgpParametersForm({ ...bestpath(), ...kept }));
    assert.deepEqual(sent, [[{ op: "delete_parameters_bestpath" }], [{ op: "delete_parameters_bestpath" }]]);
  });

  it("deletes one flag while another leaf keeps the node", async () => {
    const { service, sent } = stub();
    await service.saveParameters(bestpath({ compare_routerid: true, bandwidth: "ignore" }), bgpParametersForm(bestpath({ bandwidth: "ignore" })));
    assert.deepEqual(sent, [[{ op: "delete_parameters_bestpath_compare_routerid" }]]);
  });
});
