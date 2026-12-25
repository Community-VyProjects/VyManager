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

  it("deletes one flag while another leaf keeps the node", async () => {
    const { service, sent } = stub();
    await service.saveParameters(bestpath({ compare_routerid: true, bandwidth: "ignore" }), bgpParametersForm(bestpath({ bandwidth: "ignore" })));
    assert.deepEqual(sent, [[{ op: "delete_parameters_bestpath_compare_routerid" }]]);
  });
});
