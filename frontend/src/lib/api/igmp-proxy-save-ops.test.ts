import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  igmpDeleteAllGroups,
  igmpDeleteInterfaceGroups,
  igmpInterfaceGroups,
  igmpInterfaceOps,
  igmpSetupGroups,
  igmpThreshold,
  igmpToggleGroups,
} from "./igmp-proxy-save-ops";
import { igmpProxyService, type IgmpProxyBatchGroup, type IgmpProxyInterface } from "./igmp-proxy";
import { apiClient } from "./client";

/** As the capabilities serve it. */
const THRESHOLD = { min: 1, max: 255 };

const STORED: IgmpProxyInterface = {
  name: "eth1",
  role: "upstream",
  threshold: 5,
  alt_subnets: ["10.0.0.0/24", "10.1.0.0/24"],
  whitelists: ["239.1.0.0/16"],
};

/** The service with batchConfigure captured instead of posted. */
function capture() {
  const sent: IgmpProxyBatchGroup[][] = [];
  const service = Object.create(igmpProxyService) as typeof igmpProxyService;
  service.batchConfigure = async (groups: IgmpProxyBatchGroup[]) => {
    sent.push(groups);
    return { success: true, data: null };
  };
  return { service, sent };
}

describe("igmpInterfaceOps create", () => {
  it("creates the interface and sets every filled leaf", () => {
    assert.deepEqual(igmpInterfaceOps(null, STORED), [
      { op: "set_interface" },
      { op: "set_interface_role", value: "upstream" },
      { op: "set_interface_threshold", value: "5" },
      { op: "set_interface_alt_subnet", value: "10.0.0.0/24" },
      { op: "set_interface_alt_subnet", value: "10.1.0.0/24" },
      { op: "set_interface_whitelist", value: "239.1.0.0/16" },
    ]);
  });

  it("leaves unset leaves unset", () => {
    assert.deepEqual(
      igmpInterfaceOps(null, { name: "eth2", role: null, threshold: null, alt_subnets: [], whitelists: [] }),
      [{ op: "set_interface" }],
    );
  });
});

describe("igmpInterfaceOps edit", () => {
  it("sends nothing for an unchanged interface", () => {
    assert.deepEqual(igmpInterfaceOps(STORED, { ...STORED }), []);
    assert.deepEqual(igmpInterfaceGroups(STORED, { ...STORED }), []);
  });

  it("deletes a cleared role and threshold and sets changed ones", () => {
    assert.deepEqual(igmpInterfaceOps(STORED, { ...STORED, role: null, threshold: null }), [
      { op: "delete_interface_role" },
      { op: "delete_interface_threshold" },
    ]);
    assert.deepEqual(igmpInterfaceOps(STORED, { ...STORED, role: "disabled", threshold: 9 }), [
      { op: "set_interface_role", value: "disabled" },
      { op: "set_interface_threshold", value: "9" },
    ]);
  });

  it("deletes removed entries and sets added ones without touching kept ones", () => {
    assert.deepEqual(
      igmpInterfaceOps(STORED, {
        ...STORED,
        alt_subnets: ["10.1.0.0/24", "10.2.0.0/24"],
        whitelists: ["239.1.0.0/16", "239.2.0.0/16"],
      }),
      [
        { op: "delete_interface_alt_subnet", value: "10.0.0.0/24" },
        { op: "set_interface_alt_subnet", value: "10.2.0.0/24" },
        { op: "set_interface_whitelist", value: "239.2.0.0/16" },
      ],
    );
  });

  it("an emptied list emits the bulk delete", () => {
    assert.deepEqual(igmpInterfaceOps(STORED, { ...STORED, alt_subnets: [], whitelists: [] }), [
      { op: "delete_interface_all_alt_subnets" },
      { op: "delete_interface_all_whitelists" },
    ]);
  });

  it("an emptied list that was already empty sends nothing", () => {
    const bare = { ...STORED, alt_subnets: [], whitelists: [] };
    assert.deepEqual(igmpInterfaceOps(bare, { ...bare }), []);
  });

  it("trims and de-duplicates entries before diffing", () => {
    assert.deepEqual(
      igmpInterfaceOps(STORED, {
        ...STORED,
        alt_subnets: [" 10.0.0.0/24", "10.1.0.0/24 ", "10.1.0.0/24", "  "],
        whitelists: ["239.1.0.0/16"],
      }),
      [],
    );
  });

  it("names the stored interface in the group", () => {
    assert.deepEqual(igmpInterfaceGroups(STORED, { ...STORED, threshold: 2 }), [
      { interface: "eth1", operations: [{ op: "set_interface_threshold", value: "2" }] },
    ]);
  });
});

describe("global and delete groups", () => {
  it("setup creates every interface in one batch", () => {
    const down = { name: "eth2", role: "downstream", threshold: null, alt_subnets: [], whitelists: [] };
    assert.deepEqual(igmpSetupGroups([STORED, down]), [
      { interface: "eth1", operations: igmpInterfaceOps(null, STORED) },
      { interface: "eth2", operations: [{ op: "set_interface" }, { op: "set_interface_role", value: "downstream" }] },
    ]);
  });

  it("toggles set the flag when it turns on and delete it when it turns off", () => {
    assert.deepEqual(igmpToggleGroups("disable", true), [{ operations: [{ op: "set_disable" }] }]);
    assert.deepEqual(igmpToggleGroups("disable", false), [{ operations: [{ op: "delete_disable" }] }]);
    assert.deepEqual(igmpToggleGroups("quickleave", true), [{ operations: [{ op: "set_disable_quickleave" }] }]);
    assert.deepEqual(igmpToggleGroups("quickleave", false), [{ operations: [{ op: "delete_disable_quickleave" }] }]);
  });

  it("deletes one interface or the whole proxy", () => {
    assert.deepEqual(igmpDeleteInterfaceGroups("eth1"), [
      { interface: "eth1", operations: [{ op: "delete_interface" }] },
    ]);
    assert.deepEqual(igmpDeleteAllGroups(), [{ operations: [{ op: "delete_igmp_proxy" }] }]);
  });
});

describe("igmpThreshold", () => {
  it("accepts the lab range only", () => {
    assert.equal(igmpThreshold(String(THRESHOLD.min), THRESHOLD), 1);
    assert.equal(igmpThreshold(" 255 ", THRESHOLD), 255);
    assert.equal(igmpThreshold("0", THRESHOLD), null);
    assert.equal(igmpThreshold("256", THRESHOLD), null);
    assert.equal(igmpThreshold("1.5", THRESHOLD), null);
    assert.equal(igmpThreshold("", THRESHOLD), null);
  });
});

describe("igmpProxyService", () => {
  it("each save method posts the save-ops groups", async () => {
    const { service, sent } = capture();
    await service.updateInterface(STORED, { ...STORED, whitelists: [] });
    await service.deleteInterface("eth1");
    await service.deleteProxy();
    await service.setDisabled(true);
    await service.setDisableQuickleave(false);
    assert.deepEqual(sent, [
      [{ interface: "eth1", operations: [{ op: "delete_interface_all_whitelists" }] }],
      igmpDeleteInterfaceGroups("eth1"),
      igmpDeleteAllGroups(),
      igmpToggleGroups("disable", true),
      igmpToggleGroups("quickleave", false),
    ]);
  });

  it("batchConfigure skips an empty batch and throws the device error on a refused commit", async () => {
    const posted: unknown[] = [];
    const original = apiClient.post;
    try {
      apiClient.post = (async (_url: string, body: unknown) => {
        posted.push(body);
        return { success: false, error: "Commit failed" };
      }) as typeof apiClient.post;
      assert.deepEqual(await igmpProxyService.updateInterface(STORED, { ...STORED }), { success: true, data: null });
      assert.deepEqual(posted, []);
      await assert.rejects(igmpProxyService.deleteProxy(), { message: "Commit failed" });
      assert.deepEqual(posted, [{ groups: igmpDeleteAllGroups() }]);

      apiClient.post = (async () => ({ success: false, error: null })) as typeof apiClient.post;
      await assert.rejects(igmpProxyService.deleteInterface("eth1"), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      apiClient.post = original;
    }
  });
});

describe("igmpThreshold range edges", () => {
  it("returns the number for both edges and ignores surrounding spaces", () => {
    assert.equal(igmpThreshold("1", THRESHOLD), 1);
    assert.equal(igmpThreshold("255", THRESHOLD), 255);
    assert.equal(igmpThreshold(" 7 ", THRESHOLD), 7);
    assert.equal(igmpThreshold("007", THRESHOLD), 7);
  });

  it("returns null for a blank: the callers treat a blank as unset before the call", () => {
    for (const blank of ["", " ", "\t"]) assert.equal(igmpThreshold(blank, THRESHOLD), null);
  });

  it("returns null outside the range or for text that is not a plain whole number", () => {
    for (const bad of ["0", "256", "64e", "2.5", "-1", "50abc", "+5", "-5", "1e3", "1e2", "1.5", "5 5", "abc", "12345678901", "00000000256"]) {
      assert.equal(igmpThreshold(bad, THRESHOLD), null, bad);
    }
  });

  it("reads a leading-zero value by its number, however padded", () => {
    assert.equal(igmpThreshold("0255", THRESHOLD), 255);
    assert.equal(igmpThreshold("0000000001", THRESHOLD), 1);
    assert.equal(igmpThreshold("00000000005", THRESHOLD), 5);
    assert.equal(igmpThreshold("0256", THRESHOLD), null);
  });
});
