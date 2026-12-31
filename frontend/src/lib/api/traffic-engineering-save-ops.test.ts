import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  adminGroupFields,
  adminGroupOps,
  adminGroupProblem,
  teDeleteOps,
  teDeleteSubjectPresent,
  teInterfaceFields,
  teInterfaceOps,
  teInterfaceProblem,
  type TeInterfaceFields,
} from "./traffic-engineering-save-ops";
import {
  trafficEngineeringService,
  type AdminGroup,
  type TeBatchOperation,
  type TeInterface,
  type TrafficEngineeringCapabilities,
} from "./traffic-engineering";
import { apiClient } from "./client";

const flag = { supported: true, description: "" };
const CAPS: TrafficEngineeringCapabilities = {
  version: "1.5",
  features: { traffic_engineering: flag, admin_groups: flag, interface_params: flag },
  ranges: {
    bit_position: { min: 0, max: 31 },
    max_bandwidth: { min: 1, max: 4294967295 },
    max_reservable_bandwidth: { min: 1, max: 4294967295 },
    metric: { min: 1, max: 4294967295 },
  },
};

const GOLD: AdminGroup = { name: "gold", bit_position: 7 };
const SILVER: AdminGroup = { name: "silver", bit_position: 0 };
const GROUPS = [GOLD, SILVER];

const ETH0: TeInterface = {
  name: "eth0",
  admin_groups: ["gold"],
  max_bandwidth: 1000,
  max_reservable_bandwidth: 500,
  metric: 10,
};
const ETH1: TeInterface = {
  name: "eth1",
  admin_groups: ["gold", "silver"],
  max_bandwidth: null,
  max_reservable_bandwidth: null,
  metric: null,
};

function iface(patch: Partial<TeInterfaceFields>, base: TeInterface | null = null): TeInterfaceFields {
  return { ...teInterfaceFields(base), ...patch };
}

describe("admin group save check", () => {
  it("rejects what the lab commit rejects", () => {
    const check = (name: string, bit: string, original: AdminGroup | null = null) =>
      adminGroupProblem({ name, bitPosition: bit }, original, GROUPS, CAPS);
    assert.deepEqual(check("", "1"), { problem: "nameRequired", params: {} });
    assert.deepEqual(check("a_b", "1"), { problem: "nameInvalid", params: {} });
    assert.deepEqual(check(" gold ", "1"), { problem: "groupExists", params: { name: "gold" } });
    assert.deepEqual(check("bronze", ""), { problem: "bitRequired", params: {} });
    assert.deepEqual(check("bronze", " "), { problem: "bitRequired", params: {} });
    assert.deepEqual(check("bronze", "1.5"), { problem: "numberInvalid", params: {}, field: "bit_position" });
    assert.deepEqual(check("bronze", "32"), { problem: "range", params: { min: 0, max: 31 }, field: "bit_position" });
    assert.deepEqual(check("bronze", "07"), { problem: "bitTaken", params: { name: "gold" } });
    assert.equal(check("bronze", "31"), null);
    // An edit keeps its own bit, and may not clear it.
    assert.equal(check("", "7", GOLD), null);
    assert.deepEqual(check("", "", GOLD), { problem: "bitRequired", params: {} });
    assert.deepEqual(check("", "0", GOLD), { problem: "bitTaken", params: { name: "silver" } });
  });
});

describe("admin group emit", () => {
  it("creates the group with its bit in one batch, trimmed and without leading zeros", () => {
    assert.deepEqual(adminGroupOps(null, { name: " bronze ", bitPosition: " 05 " }), [
      { op: "set_admin_group", value: "bronze" },
      { op: "set_admin_group_bit_position", value: "bronze,5" },
    ]);
  });

  it("an edit only replaces a changed bit", () => {
    assert.deepEqual(adminGroupOps(GOLD, adminGroupFields(GOLD)), []);
    assert.deepEqual(adminGroupOps(GOLD, { name: "gold", bitPosition: "07" }), []);
    assert.deepEqual(adminGroupOps(GOLD, { name: "renamed", bitPosition: "9" }), [
      { op: "set_admin_group_bit_position", value: "gold,9" },
    ]);
  });

  it("a group delete drops every interface reference in the same batch", () => {
    assert.deepEqual(teDeleteOps.adminGroup("silver", [ETH0, ETH1]), [
      { op: "delete_interface_admin_group", value: "eth1,silver" },
      { op: "delete_admin_group", value: "silver" },
    ]);
    assert.deepEqual(teDeleteOps.adminGroup("gold", [ETH0, ETH1]), [
      { op: "delete_interface_admin_group", value: "eth0,gold" },
      { op: "delete_interface_admin_group", value: "eth1,gold" },
      { op: "delete_admin_group", value: "gold" },
    ]);
  });
});

describe("interface save check", () => {
  it("rejects an empty or configured interface and out-of-range numbers", () => {
    const check = (fields: TeInterfaceFields, original: TeInterface | null = null) =>
      teInterfaceProblem(fields, original, [ETH0, ETH1], CAPS);
    assert.deepEqual(check(iface({ name: " " })), { problem: "interfaceRequired", params: {} });
    assert.deepEqual(check(iface({ name: "eth0" })), { problem: "interfaceExists", params: { name: "eth0" } });
    assert.deepEqual(check(iface({ name: "eth2", metric: "0" })), { problem: "range", params: { min: 1, max: 4294967295 }, field: "metric" });
    assert.deepEqual(check(iface({ name: "eth2", max_bandwidth: "4294967296" })), { problem: "range", params: { min: 1, max: 4294967295 }, field: "max_bandwidth" });
    assert.deepEqual(check(iface({ name: "eth2", max_reservable_bandwidth: "-1" })), { problem: "numberInvalid", params: {}, field: "max_reservable_bandwidth" });
    assert.equal(check(iface({ name: "eth2", metric: " 4294967295 " })), null);
    assert.equal(check(iface({}, ETH0), ETH0), null);
  });
});

describe("interface emit", () => {
  it("creates the bare node, then each group and number", () => {
    assert.deepEqual(teInterfaceOps(null, iface({ name: " eth2 " })), [{ op: "set_interface", value: "eth2" }]);
    assert.deepEqual(
      teInterfaceOps(
        null,
        iface({ name: "eth2", adminGroups: ["gold", " silver ", "gold", ""], max_bandwidth: " 0100 ", metric: "5" }),
      ),
      [
        { op: "set_interface", value: "eth2" },
        { op: "set_interface_admin_group", value: "eth2,gold" },
        { op: "set_interface_admin_group", value: "eth2,silver" },
        { op: "set_interface_max_bandwidth", value: "eth2,100" },
        { op: "set_interface_metric", value: "eth2,5" },
      ],
    );
  });

  it("an unchanged edit sends nothing", () => {
    assert.deepEqual(teInterfaceOps(ETH0, teInterfaceFields(ETH0)), []);
    assert.deepEqual(teInterfaceOps(ETH0, iface({ metric: " 010 " }, ETH0)), []);
  });

  it("an edit diffs groups by value and sets or deletes each number", () => {
    assert.deepEqual(
      teInterfaceOps(
        ETH0,
        iface({ adminGroups: ["silver"], max_bandwidth: "2000", max_reservable_bandwidth: "", metric: " " }, ETH0),
      ),
      [
        { op: "delete_interface_admin_group", value: "eth0,gold" },
        { op: "set_interface_admin_group", value: "eth0,silver" },
        { op: "set_interface_max_bandwidth", value: "eth0,2000" },
        { op: "delete_interface_max_reservable_bandwidth", value: "eth0" },
        { op: "delete_interface_metric", value: "eth0" },
      ],
    );
    assert.deepEqual(teInterfaceOps(ETH1, iface({ adminGroups: [] }, ETH1)), [
      { op: "delete_interface_admin_group", value: "eth1,gold" },
      { op: "delete_interface_admin_group", value: "eth1,silver" },
    ]);
  });

  it("deletes one interface or the whole tree", () => {
    assert.deepEqual(teDeleteOps.interface("eth0"), [{ op: "delete_interface", value: "eth0" }]);
    assert.deepEqual(teDeleteOps.all(), [{ op: "delete_traffic_engineering" }]);
  });
});

describe("padded numbers: the check and the emit read one text", () => {
  const bitCheck = (bit: string, caps: TrafficEngineeringCapabilities | null = CAPS) =>
    adminGroupProblem({ name: "bronze", bitPosition: bit }, null, GROUPS, caps);
  const ifaceCheck = (fields: Partial<TeInterfaceFields>, caps: TrafficEngineeringCapabilities | null = CAPS) =>
    teInterfaceProblem(iface({ name: "eth2", ...fields }), null, [ETH0, ETH1], caps);

  it("a group name of digits with a leading zero is text: checked and sent as typed", () => {
    assert.equal(adminGroupProblem({ name: "007", bitPosition: "5" }, null, GROUPS, CAPS), null);
    assert.deepEqual(adminGroupOps(null, { name: " 007 ", bitPosition: "05" }), [
      { op: "set_admin_group", value: "007" },
      { op: "set_admin_group_bit_position", value: "007,5" },
    ]);
  });

  it("an 11-character padded value in range passes and is sent without its zeros", () => {
    assert.equal(bitCheck("00000000005"), null);
    assert.deepEqual(adminGroupOps(null, { name: "bronze", bitPosition: "00000000005" }), [
      { op: "set_admin_group", value: "bronze" },
      { op: "set_admin_group_bit_position", value: "bronze,5" },
    ]);
    assert.equal(ifaceCheck({ metric: " 00000000005 " }), null);
    assert.equal(ifaceCheck({ max_bandwidth: "04294967295" }), null);
    assert.deepEqual(teInterfaceOps(null, iface({ name: "eth2", metric: "00000000005", max_bandwidth: "04294967295" })), [
      { op: "set_interface", value: "eth2" },
      { op: "set_interface_max_bandwidth", value: "eth2,4294967295" },
      { op: "set_interface_metric", value: "eth2,5" },
    ]);
  });

  it("a padded value outside the range is still refused", () => {
    assert.deepEqual(bitCheck("00000000032"), { problem: "range", params: { min: 0, max: 31 }, field: "bit_position" });
    assert.deepEqual(bitCheck("031"), null);
    assert.deepEqual(ifaceCheck({ metric: "000" }), { problem: "range", params: { min: 1, max: 4294967295 }, field: "metric" });
    assert.deepEqual(ifaceCheck({ max_bandwidth: "04294967296" }), { problem: "range", params: { min: 1, max: 4294967295 }, field: "max_bandwidth" });
    // A padded bit that another group holds is taken, whatever its padding.
    assert.deepEqual(bitCheck("00000000007"), { problem: "bitTaken", params: { name: "gold" } });
  });

  it("text that is not a whole number is numberInvalid, with or without a served range", () => {
    for (const bad of ["-1", "+1", "1e3", "1.0", "0x10", "1 0"]) {
      assert.deepEqual(ifaceCheck({ metric: bad }), { problem: "numberInvalid", params: {}, field: "metric" }, bad);
      assert.deepEqual(ifaceCheck({ metric: bad }, null), { problem: "numberInvalid", params: {}, field: "metric" }, bad);
    }
  });

  it("a leaf with no served range takes any whole number up to 10 digits", () => {
    assert.equal(ifaceCheck({ metric: "00000000005" }, null), null);
    assert.equal(ifaceCheck({ metric: "9999999999" }, null), null);
    assert.deepEqual(ifaceCheck({ metric: "10000000000" }, null), { problem: "numberInvalid", params: {}, field: "metric" });
    assert.equal(bitCheck("099", null), null);
  });

  it("a stored number typed padded is no change; blank stays unset", () => {
    assert.deepEqual(teInterfaceOps(ETH0, iface({ max_bandwidth: "0001000", metric: "00000000010" }, ETH0)), []);
    assert.deepEqual(adminGroupOps(GOLD, { name: "gold", bitPosition: "00000000007" }), []);
    assert.equal(ifaceCheck({ metric: " " }), null);
    assert.deepEqual(teInterfaceOps(null, iface({ name: "eth2", metric: " " })), [{ op: "set_interface", value: "eth2" }]);
  });
});

describe("service", () => {
  it("each save method posts the save-ops batch", async () => {
    const sent: TeBatchOperation[][] = [];
    const service = Object.create(trafficEngineeringService) as typeof trafficEngineeringService;
    service.batchConfigure = async (ops: TeBatchOperation[]) => {
      sent.push(ops);
      return { success: true, data: null };
    };
    await service.createAdminGroup({ name: "bronze", bitPosition: "3" });
    await service.updateAdminGroup(GOLD, { name: "gold", bitPosition: "8" });
    await service.deleteAdminGroup("gold", [ETH0]);
    await service.createInterface(iface({ name: "eth2" }));
    await service.updateInterface(ETH0, iface({ metric: "" }, ETH0));
    await service.deleteInterface("eth0");
    await service.deleteTrafficEngineering();
    assert.deepEqual(sent, [
      [
        { op: "set_admin_group", value: "bronze" },
        { op: "set_admin_group_bit_position", value: "bronze,3" },
      ],
      [{ op: "set_admin_group_bit_position", value: "gold,8" }],
      [
        { op: "delete_interface_admin_group", value: "eth0,gold" },
        { op: "delete_admin_group", value: "gold" },
      ],
      [{ op: "set_interface", value: "eth2" }],
      [{ op: "delete_interface_metric", value: "eth0" }],
      [{ op: "delete_interface", value: "eth0" }],
      [{ op: "delete_traffic_engineering" }],
    ]);
  });

  it("batchConfigure throws the device error on success:false and skips an empty batch", async () => {
    const posts: unknown[] = [];
    const original = apiClient.post;
    let error: string | null = "Commit failed";
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return { success: false, error };
    }) as typeof apiClient.post;
    try {
      assert.deepEqual(await trafficEngineeringService.batchConfigure([]), { success: true, data: null });
      assert.equal(posts.length, 0);
      const ops = [{ op: "delete_traffic_engineering" }];
      await assert.rejects(trafficEngineeringService.batchConfigure(ops), { message: "Commit failed" });
      assert.deepEqual(posts, [["/vyos/traffic-engineering/batch", { operations: ops }]]);
      error = null;
      await assert.rejects(trafficEngineeringService.batchConfigure(ops), { message: "" });
    } finally {
      apiClient.post = original;
    }
  });
});

describe("traffic engineering page deletes", () => {
  it("keep the confirm only while the loaded config holds the subject", () => {
    const loaded = { configured: true, admin_groups: GROUPS, interfaces: [ETH0, ETH1] };
    assert.equal(teDeleteSubjectPresent(loaded, { kind: "group", name: "gold" }), true);
    assert.equal(teDeleteSubjectPresent(loaded, { kind: "group", name: "eth0" }), false);
    assert.equal(teDeleteSubjectPresent(loaded, { kind: "interface", name: "eth1" }), true);
    assert.equal(teDeleteSubjectPresent(loaded, { kind: "interface", name: "gold" }), false);
    assert.equal(teDeleteSubjectPresent(loaded, { kind: "all", name: "" }), true);
    assert.equal(teDeleteSubjectPresent({ configured: false, admin_groups: [], interfaces: [] }, { kind: "all", name: "" }), false);
  });
});
