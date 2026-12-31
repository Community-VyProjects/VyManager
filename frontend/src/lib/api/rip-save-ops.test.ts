import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ripDistributeListGlobalOps,
  ripDistributeListInterfaceEmpty,
  ripDeleteSubjectPresent,
  ripDistributeListInterfaceOps,
  ripInterfaceOps,
  ripInterfaceProblem,
  ripNetworkDistanceOps,
  ripNetworkDistanceProblem,
  ripNextKeyId,
  ripOverviewProblem,
  ripRedistributeOps,
  ripRedistributeProblem,
  ripSettingsOps,
  ripTimersOps,
  type RipOverviewField,
} from "./rip-save-ops";
import { apiClient } from "./client";
import { ripService, type RipBatchOperation, type RipConfig, type RipInterface, type RipRanges } from "./rip";
import { MASKED_SECRET } from "../save-ops";

/** Text a number input reported as "" or a parse turned into another number. */
const BAD_NUMBERS = ["64e", "1e3", "2.5", "-1", "50abc"];

/** As the capabilities serve them. */
const RANGES: RipRanges = {
  distance: { min: 1, max: 255 },
  metric: { min: 1, max: 16 },
  timer: { min: 5, max: 32767 },
  md5_key_id: { min: 1, max: 255 },
  access_list: { min: 0, max: 4294967295 },
};

const CONFIG: RipConfig = {
  configured: true,
  default_distance: 120,
  default_information_originate: false,
  default_metric: null,
  route_map: "RM",
  version: "2",
  networks: [],
  neighbors: [],
  routes: [],
  passive_interfaces: [],
  distribute_list: { global_filters: {}, interface_filters: [] },
  interfaces: [],
  network_distances: [],
  redistribute: [],
  timers: { update: 30, timeout: 180, garbage_collection: null },
};

const SETTINGS = {
  version: "2",
  default_distance: "120",
  default_metric: "",
  route_map: "RM",
  default_information_originate: false,
  timers: { update: "30", timeout: "180", garbage_collection: "" },
};

function iface(over: Partial<RipInterface> = {}): RipInterface {
  return {
    name: "eth0",
    authentication_type: null,
    md5_keys: [],
    plaintext_password: null,
    send_version: null,
    receive_version: null,
    split_horizon: null,
    ...over,
  };
}

const MD5_STORED = iface({
  authentication_type: "md5",
  md5_keys: [
    { key_id: "1", password: MASKED_SECRET },
    { key_id: "2", password: MASKED_SECRET },
  ],
});

const PLAIN_STORED = iface({ authentication_type: "plaintext", plaintext_password: MASKED_SECRET });

const interfaceProblem = (
  stored: Parameters<typeof ripInterfaceProblem>[0],
  updated: Parameters<typeof ripInterfaceProblem>[1],
) => ripInterfaceProblem(stored, updated, RANGES)?.problem ?? null;

describe("global settings and timers", () => {
  it("emits nothing for an untouched form", () => {
    assert.deepEqual(ripSettingsOps(CONFIG, SETTINGS), []);
  });

  it("sets changed leaves, deletes cleared ones and toggles originate in one batch", () => {
    assert.deepEqual(
      ripSettingsOps(CONFIG, {
        ...SETTINGS,
        version: "",
        default_distance: " 100 ",
        default_metric: "3",
        route_map: "",
        default_information_originate: true,
        timers: { update: "", timeout: "200", garbage_collection: "120" },
      }),
      [
        { op: "delete_version" },
        { op: "set_default_distance", value: "100" },
        { op: "set_default_metric", value: "3" },
        { op: "delete_route_map" },
        { op: "set_default_information_originate" },
        { op: "delete_timers_update" },
        { op: "set_timers_timeout", value: "200" },
        { op: "set_timers_garbage_collection", value: "120" },
      ],
    );
  });

  it("a padded number equal to the stored one is no change; a new one loses its padding", () => {
    const padded = {
      ...SETTINGS, default_distance: "0120", timers: { update: "030", timeout: "0180", garbage_collection: "" },
    };
    assert.deepEqual(ripSettingsOps(CONFIG, padded), []);
    assert.deepEqual(ripSettingsOps(CONFIG, { ...padded, default_metric: "007" }), [{ op: "set_default_metric", value: "7" }]);
  });

  it("clearing every timer deletes the timers node", () => {
    assert.deepEqual(ripTimersOps(CONFIG.timers, { update: "", timeout: " ", garbage_collection: "" }), [
      { op: "delete_timers" },
    ]);
    assert.deepEqual(ripTimersOps({}, { update: "", timeout: "", garbage_collection: "" }), []);
  });

  it("turning originate off deletes it", () => {
    assert.deepEqual(
      ripSettingsOps({ ...CONFIG, default_information_originate: true }, SETTINGS),
      [{ op: "delete_default_information_originate" }],
    );
  });
});

describe("interface authentication", () => {
  it("creates an interface with trimmed key ids and each password as typed", () => {
    assert.deepEqual(
      ripInterfaceOps(null, iface({
        name: " eth0 ",
        authentication_type: "md5",
        md5_keys: [{ key_id: " 1 ", password: "K,1" }, { key_id: "", password: "" }],
        send_version: "2",
        split_horizon: "poison-reverse",
      })),
      [
        { op: "set_interface", value: "eth0" },
        { op: "set_interface_authentication_md5_key", value: "eth0,1,K,1" },
        { op: "set_interface_send_version", value: "eth0,2" },
        { op: "set_interface_split_horizon_poison_reverse", value: "eth0" },
      ],
    );
  });

  it("keeps masked keys, deletes removed keys and sets new ones", () => {
    assert.deepEqual(
      ripInterfaceOps(MD5_STORED, iface({
        authentication_type: "md5",
        md5_keys: [
          { key_id: "1", password: MASKED_SECRET },
          { key_id: "3", password: "K3" },
        ],
      })),
      [
        { op: "delete_interface_authentication_md5", value: "eth0,2" },
        { op: "set_interface_authentication_md5_key", value: "eth0,3,K3" },
      ],
    );
  });

  it("replaces a stored key's password when the user types a new one", () => {
    assert.deepEqual(
      ripInterfaceOps(MD5_STORED, iface({ ...MD5_STORED, md5_keys: [MD5_STORED.md5_keys[0], { key_id: "2", password: "NEW" }] })),
      [{ op: "set_interface_authentication_md5_key", value: "eth0,2,NEW" }],
    );
  });

  it("emits nothing for an untouched masked interface", () => {
    assert.deepEqual(ripInterfaceOps(MD5_STORED, { ...MD5_STORED }), []);
    assert.deepEqual(ripInterfaceOps(PLAIN_STORED, { ...PLAIN_STORED }), []);
  });

  it("md5 to plaintext deletes every stored key in the same batch", () => {
    assert.deepEqual(
      ripInterfaceOps(MD5_STORED, iface({ authentication_type: "plaintext", plaintext_password: "P1" })),
      [
        { op: "delete_interface_authentication_md5", value: "eth0,1" },
        { op: "delete_interface_authentication_md5", value: "eth0,2" },
        { op: "set_interface_authentication_plaintext", value: "eth0,P1" },
      ],
    );
  });

  it("plaintext to md5 deletes the plaintext password", () => {
    assert.deepEqual(
      ripInterfaceOps(PLAIN_STORED, iface({ authentication_type: "md5", md5_keys: [{ key_id: "4", password: "K4" }] })),
      [
        { op: "delete_interface_authentication_plaintext", value: "eth0" },
        { op: "set_interface_authentication_md5_key", value: "eth0,4,K4" },
      ],
    );
  });

  it("a stored node holding both modes keeps only the target mode", () => {
    const both = iface({ ...MD5_STORED, plaintext_password: MASKED_SECRET });
    assert.deepEqual(ripInterfaceOps(both, { ...MD5_STORED }), [
      { op: "delete_interface_authentication_plaintext", value: "eth0" },
    ]);
  });

  it("choosing none deletes the authentication node", () => {
    assert.deepEqual(ripInterfaceOps(MD5_STORED, iface()), [
      { op: "delete_interface_authentication", value: "eth0" },
    ]);
    assert.deepEqual(ripInterfaceOps(PLAIN_STORED, iface()), [
      { op: "delete_interface_authentication", value: "eth0" },
    ]);
    assert.deepEqual(ripInterfaceOps(iface(), iface()), []);
  });

  it("a new plaintext password replaces the masked one", () => {
    assert.deepEqual(ripInterfaceOps(PLAIN_STORED, { ...PLAIN_STORED, plaintext_password: " P2 " }), [
      { op: "set_interface_authentication_plaintext", value: "eth0, P2 " },
    ]);
  });
});

describe("interface versions and split horizon", () => {
  it("deletes a cleared version and switches split horizon in one commit", () => {
    const stored = iface({ send_version: "1", receive_version: "2", split_horizon: "disable" });
    assert.deepEqual(
      ripInterfaceOps(stored, iface({ send_version: "", receive_version: "1", split_horizon: "poison-reverse" })),
      [
        { op: "delete_interface_send_version", value: "eth0" },
        { op: "set_interface_receive_version", value: "eth0,1" },
        { op: "delete_interface_split_horizon", value: "eth0" },
        { op: "set_interface_split_horizon_poison_reverse", value: "eth0" },
      ],
    );
    assert.deepEqual(ripInterfaceOps(stored, iface({ send_version: "1", receive_version: "2" })), [
      { op: "delete_interface_split_horizon", value: "eth0" },
    ]);
  });
});

describe("interface save check", () => {
  /** Rows the user added. */
  const md5 = (keys: { key_id: string; password: string }[]) =>
    ({ ...iface({ authentication_type: "md5" }), md5_keys: keys.map((key) => ({ ...key, loadedId: null })) });

  it("requires an interface", () => {
    assert.equal(interfaceProblem(null, { ...md5([]), name: " " }), "selectInterface");
  });

  it("checks md5 rows through the same normalizer as the emit", () => {
    assert.equal(interfaceProblem(null, md5([])), "md5KeyRequired");
    assert.equal(interfaceProblem(null, md5([{ key_id: "", password: "" }])), "md5KeyRequired");
    assert.equal(interfaceProblem(null, md5([{ key_id: "", password: "K" }])), "md5KeyIdRequired");
    for (const id of ["0", "00", "256", "0256", "1.5", "1e1", "-1", "0x1", "99999999999", ...BAD_NUMBERS]) {
      assert.equal(interfaceProblem(null, md5([{ key_id: id, password: "K" }])), "md5KeyIdRange", id);
    }
    const rows = md5([{ key_id: "1", password: "A" }, { key_id: "64e", password: "B" }]);
    assert.deepEqual(ripInterfaceProblem(null, rows, RANGES), { problem: "md5KeyIdRange", params: { min: 1, max: 255, id: "64e" } });
    assert.equal(
      interfaceProblem(null, md5([{ key_id: "1", password: "A" }, { key_id: " 1 ", password: "B" }])),
      "md5KeyIdDuplicate",
    );
    assert.equal(interfaceProblem(null, md5([{ key_id: "1", password: " " }])), "md5PasswordRequired");
    assert.equal(interfaceProblem(null, md5([{ key_id: "1", password: "a b" }])), "md5PasswordInvalid");
    assert.equal(interfaceProblem(null, md5([{ key_id: "1", password: "x".repeat(17) }])), "md5PasswordInvalid");
    assert.equal(interfaceProblem(null, md5([{ key_id: "255", password: "x".repeat(16) }])), null);
    // The device counts bytes: eight two-byte letters fit, nine do not.
    assert.equal(interfaceProblem(null, md5([{ key_id: "1", password: "é".repeat(8) }])), null);
    assert.equal(interfaceProblem(null, md5([{ key_id: "1", password: "é".repeat(9) }])), "md5PasswordInvalid");
    for (const password of ["a'b", 'a"b', "a\u0001b"]) {
      assert.equal(interfaceProblem(null, md5([{ key_id: "1", password }])), "md5PasswordInvalid", password);
    }
    // An outer space is refused like an inner one, not dropped.
    for (const password of [" K", "K "]) assert.equal(interfaceProblem(null, md5([{ key_id: "1", password }])), "md5PasswordInvalid", password);
  });

  it("accepts the mask only on a key that stores a password", () => {
    const untouched = MD5_STORED.md5_keys!.map((key) => ({ ...key, loadedId: key.key_id }));
    assert.equal(interfaceProblem(MD5_STORED, { ...MD5_STORED, md5_keys: untouched }), null);
    assert.equal(interfaceProblem(MD5_STORED, md5([{ key_id: "3", password: MASKED_SECRET }])), "secretIsMask");
    assert.equal(interfaceProblem(null, md5([{ key_id: "1", password: MASKED_SECRET }])), "secretIsMask");
    const noPassword = md5([{ key_id: "1", password: "" }]);
    assert.equal(interfaceProblem(noPassword, md5([{ key_id: "1", password: MASKED_SECRET }])), "secretIsMask");
  });

  it("refuses text around the loaded mask after the key id changed, naming the row", () => {
    const row = (key_id: string, password: string, loadedId: string | null) =>
      ({ ...md5([]), md5_keys: [{ key_id, password, loadedId }] });
    assert.deepEqual(ripInterfaceProblem(MD5_STORED, row("9", "***new", "1"), RANGES), { problem: "secretContainsMask", params: { id: "9" } });
    assert.deepEqual(ripInterfaceProblem(MD5_STORED, row("9", MASKED_SECRET, "1"), RANGES), { problem: "secretIsMask", params: { id: "9" } });
    assert.equal(ripInterfaceProblem(MD5_STORED, row("9", "a***b", null), RANGES), null);
    // Row 1 moved onto the id of the removed row 2 would keep the password of key 2.
    assert.deepEqual(ripInterfaceProblem(MD5_STORED, row("2", MASKED_SECRET, "1"), RANGES), { problem: "secretIsMask", params: { id: "2" } });
    assert.equal(ripInterfaceProblem(MD5_STORED, row("2", MASKED_SECRET, "2"), RANGES), null);
  });

  it("keeps a stored key that has no password and requires one on a new key", () => {
    const stored = md5([{ key_id: "1", password: "" }]);
    const edited = { ...stored, send_version: "2" };
    assert.equal(interfaceProblem(stored, edited), null);
    assert.deepEqual(ripInterfaceOps(stored, edited), [{ op: "set_interface_send_version", value: "eth0,2" }]);
    assert.equal(
      interfaceProblem(stored, md5([{ key_id: "1", password: "" }, { key_id: "2", password: "" }])),
      "md5PasswordRequired",
    );
    assert.equal(interfaceProblem(MD5_STORED, md5([{ key_id: "1", password: "" }])), "md5PasswordRequired");
  });

  it("checks the plaintext password and its mask", () => {
    const plain = (password: string) => ({ ...md5([]), authentication_type: "plaintext", plaintext_password: password });
    assert.equal(interfaceProblem(null, plain(" ")), "plaintextRequired");
    assert.equal(interfaceProblem(null, plain(MASKED_SECRET)), "secretIsMask");
    assert.equal(interfaceProblem(MD5_STORED, plain(MASKED_SECRET)), "secretIsMask");
    assert.equal(interfaceProblem(PLAIN_STORED, plain(MASKED_SECRET)), null);
    assert.equal(interfaceProblem(PLAIN_STORED, plain(`${MASKED_SECRET}x`)), "secretContainsMask");
    assert.equal(interfaceProblem(MD5_STORED, { ...md5([]), md5_keys: [{ key_id: "1", password: `x${MASKED_SECRET}`, loadedId: "1" }] }), "secretContainsMask");
    for (const password of ["a b", " a", "a ", "a'b", 'a"b', "a\u0001b"]) assert.equal(interfaceProblem(null, plain(password)), "plaintextInvalid", password);
    assert.equal(interfaceProblem(null, plain("x".repeat(17))), "plaintextInvalid");
    assert.equal(interfaceProblem(null, plain("é".repeat(9))), "plaintextInvalid");
    assert.equal(interfaceProblem(null, plain("P1")), null);
  });
});

describe("zero-padded md5 key ids", () => {
  const stored = iface({ authentication_type: "md5", md5_keys: [{ key_id: "01", password: MASKED_SECRET }] });
  const rows = (...keys: [id: string, password: string, loadedId: string | null][]) => ({
    ...stored, md5_keys: keys.map(([key_id, password, loadedId]) => ({ key_id, password, loadedId })),
  });

  it("a new id is its number", () => {
    const added = { ...iface({ authentication_type: "md5" }), md5_keys: [{ key_id: "07", password: "K", loadedId: null }] };
    assert.equal(interfaceProblem(null, added), null);
    assert.deepEqual(ripInterfaceOps(iface(), added), [{ op: "set_interface_authentication_md5_key", value: "eth0,7,K" }]);
    const twice = { ...added, md5_keys: [...added.md5_keys, { key_id: "7", password: "L", loadedId: null }] };
    assert.equal(interfaceProblem(null, twice), "md5KeyIdDuplicate");
  });

  it("a stored id keeps its spelling, however it is typed again", () => {
    for (const id of ["01", "1", "001"]) {
      const kept = rows([id, MASKED_SECRET, "01"]);
      assert.equal(interfaceProblem(stored, kept), null, id);
      assert.deepEqual(ripInterfaceOps(stored, kept), [], id);
      assert.deepEqual(ripInterfaceOps(stored, rows([id, "NEW", "01"])),
        [{ op: "set_interface_authentication_md5_key", value: "eth0,01,NEW" }], id);
    }
    assert.equal(interfaceProblem(stored, rows(["01", MASKED_SECRET, "01"], ["1", "K", null])), "md5KeyIdDuplicate");
    assert.deepEqual(ripInterfaceOps(stored, rows(["2", "K", null])), [
      { op: "delete_interface_authentication_md5", value: "eth0,01" },
      { op: "set_interface_authentication_md5_key", value: "eth0,2,K" },
    ]);
  });

  it("two stored spellings of one number stay two keys", () => {
    const both = iface({ ...stored, md5_keys: [...stored.md5_keys, { key_id: "1", password: MASKED_SECRET }] });
    const kept = rows(["01", MASKED_SECRET, "01"], ["1", MASKED_SECRET, "1"]);
    assert.equal(interfaceProblem(both, kept), null);
    assert.deepEqual(ripInterfaceOps(both, kept), []);
  });

  it("the next free id skips the number of a padded one", () => {
    assert.equal(ripNextKeyId([], stored.md5_keys, RANGES.md5_key_id), "2");
  });
});

describe("next md5 key id", () => {
  it("skips ids used by a row or a stored key", () => {
    assert.equal(ripNextKeyId([], [], RANGES.md5_key_id), "1");
    assert.equal(ripNextKeyId([{ key_id: "1", password: "" }, { key_id: "3", password: "" }], [], RANGES.md5_key_id), "2");
    // Key 2 was removed in this edit; reusing it would read as the stored key kept.
    assert.equal(ripNextKeyId([{ key_id: "1", password: MASKED_SECRET }], MD5_STORED.md5_keys, RANGES.md5_key_id), "3");
  });
});

describe("redistribute", () => {
  it("creates with optional leaves", () => {
    assert.deepEqual(ripRedistributeOps(null, { protocol: "ospf", metric: 3, route_map: "" }), [
      { op: "set_redistribute", value: "ospf" },
      { op: "set_redistribute_metric", value: "ospf,3" },
    ]);
  });

  it("deletes a cleared metric or route-map leaf without touching the parent", () => {
    const stored = { protocol: "bgp", metric: 3, route_map: "RM" };
    assert.deepEqual(ripRedistributeOps(stored, { protocol: "bgp", metric: null, route_map: null }), [
      { op: "delete_redistribute_metric", value: "bgp" },
      { op: "delete_redistribute_route_map", value: "bgp" },
    ]);
    assert.deepEqual(ripRedistributeOps(stored, { protocol: "bgp", metric: 5, route_map: "RM2" }), [
      { op: "set_redistribute_metric", value: "bgp,5" },
      { op: "set_redistribute_route_map", value: "bgp,RM2" },
    ]);
    assert.deepEqual(ripRedistributeOps(stored, { ...stored }), []);
  });
});

describe("redistribute save check", () => {
  it("needs a protocol and a whole metric in 1-16", () => {
    assert.deepEqual(ripRedistributeProblem({ protocol: "", metric: "" }, RANGES), { problem: "selectProtocol", params: {} });
    for (const metric of [...BAD_NUMBERS, "0", "17"]) {
      assert.deepEqual(ripRedistributeProblem({ protocol: "bgp", metric }, RANGES), { problem: "metricRange", params: { min: 1, max: 16 } }, metric);
    }
    for (const metric of ["", " ", null, "1", "16", "016"]) {
      assert.equal(ripRedistributeProblem({ protocol: "bgp", metric }, RANGES), null, String(metric));
    }
  });

  it("a padded metric is compared and sent as its number", () => {
    const stored = { protocol: "bgp", metric: 3 };
    assert.deepEqual(ripRedistributeOps(stored, { protocol: "bgp", metric: "03" }), []);
    assert.deepEqual(ripRedistributeOps(stored, { protocol: "bgp", metric: " 05 " }), [{ op: "set_redistribute_metric", value: "bgp,5" }]);
  });
});

describe("network distance", () => {
  it("needs a new, valid prefix and a whole distance in 1-255", () => {
    const problem = (prefix: string, distance: string) => ripNetworkDistanceProblem(null, { prefix, distance }, RANGES, ["10.0.0.0/8"])?.problem;
    assert.equal(problem(" ", "5"), "prefixRequired");
    assert.equal(problem("10.0.0.1/8", "5"), "prefixInvalid");
    assert.equal(problem(" 10.0.0.0/8 ", "5"), "prefixExists");
    assert.equal(problem("10.1.0.0/16", " "), "distanceRequired");
    for (const distance of [...BAD_NUMBERS, "0", "256"]) {
      assert.deepEqual(ripNetworkDistanceProblem(null, { prefix: "10.1.0.0/16", distance }, RANGES, []),
        { problem: "distanceRange", params: { min: 1, max: 255 } }, distance);
    }
    for (const distance of ["1", "255", "0255"]) assert.equal(problem("10.1.0.0/16", distance), undefined, distance);
    const stored = { prefix: "10.0.0.0/8", distance: 50 };
    assert.equal(ripNetworkDistanceProblem(stored, { ...stored, distance: "60" }, RANGES, ["10.0.0.0/8"]), null);
  });

  it("a padded distance is compared and sent as its number", () => {
    const stored = { prefix: "10.0.0.0/8", distance: 50 };
    assert.deepEqual(ripNetworkDistanceOps(stored, { ...stored, distance: "050" }), []);
    assert.deepEqual(ripNetworkDistanceOps(stored, { ...stored, distance: "060" }), [
      { op: "set_network_distance_value", value: "10.0.0.0/8,60" },
    ]);
  });

  it("creates and edits leaves in place", () => {
    assert.deepEqual(ripNetworkDistanceOps(null, { prefix: "10.0.0.0/8", distance: 50, access_list: "10" }), [
      { op: "set_network_distance", value: "10.0.0.0/8" },
      { op: "set_network_distance_value", value: "10.0.0.0/8,50" },
      { op: "set_network_distance_access_list", value: "10.0.0.0/8,10" },
    ]);
    const stored = { prefix: "10.0.0.0/8", distance: 50, access_list: "10" };
    assert.deepEqual(ripNetworkDistanceOps(stored, { ...stored, distance: 60, access_list: null }), [
      { op: "set_network_distance_value", value: "10.0.0.0/8,60" },
      { op: "delete_network_distance_access_list", value: "10.0.0.0/8" },
    ]);
    assert.deepEqual(ripNetworkDistanceOps(stored, { ...stored }), []);
  });
});

describe("distribute lists", () => {
  it("diffs the global lists", () => {
    assert.deepEqual(
      ripDistributeListGlobalOps({ access_list_in: "10", prefix_list_out: "PL" }, { access_list_in: null, access_list_out: "20", prefix_list_out: "PL" }),
      [
        { op: "delete_distribute_list_access_list_in" },
        { op: "set_distribute_list_access_list_out", value: "20" },
      ],
    );
  });

  it("diffs the per-interface lists", () => {
    assert.deepEqual(ripDistributeListInterfaceOps(null, { interface: "eth0", access_list_in: "10" }), [
      { op: "set_distribute_list_interface_access_list_in", value: "eth0,10" },
    ]);
    assert.deepEqual(
      ripDistributeListInterfaceOps({ interface: "eth0", access_list_in: "10" }, { interface: "eth0", prefix_list_in: "PL" }),
      [
        { op: "delete_distribute_list_interface_access_list_in", value: "eth0" },
        { op: "set_distribute_list_interface_prefix_list_in", value: "eth0,PL" },
      ],
    );
    assert.equal(ripDistributeListInterfaceEmpty({ interface: "eth0", access_list_in: " " }), true);
    assert.equal(ripDistributeListInterfaceEmpty({ interface: "eth0", prefix_list_out: "PL" }), false);
  });
});

describe("service", () => {
  function stubbed() {
    const sent: RipBatchOperation[][] = [];
    const service = Object.create(ripService) as typeof ripService;
    service.batchConfigure = async (ops: RipBatchOperation[]) => {
      if (ops.length) sent.push(ops);
      return { success: true };
    };
    return { service, sent };
  }

  it("updateInterface sends the normalized diff and never the mask", async () => {
    const { service, sent } = stubbed();
    await service.updateInterface(MD5_STORED, iface({
      authentication_type: "md5",
      md5_keys: [
        { key_id: " 1 ", password: ` ${MASKED_SECRET} ` },
        { key_id: "5", password: " K5 " },
        { key_id: "", password: "" },
      ],
    }));
    assert.deepEqual(sent, [[
      { op: "delete_interface_authentication_md5", value: "eth0,2" },
      { op: "set_interface_authentication_md5_key", value: "eth0,5, K5 " },
    ]]);
    assert.ok(!JSON.stringify(sent).includes(MASKED_SECRET));
  });

  it("updateSettings sends global settings and timers as one batch", async () => {
    const { service, sent } = stubbed();
    await service.updateSettings(CONFIG, { ...SETTINGS, version: "1", timers: { update: "", timeout: "", garbage_collection: "" } });
    assert.deepEqual(sent, [[{ op: "set_version", value: "1" }, { op: "delete_timers" }]]);
  });

  it("batchConfigure skips an empty batch and throws the device error", async () => {
    const posts: unknown[] = [];
    const original = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return { success: false, error: "Commit failed" };
    }) as typeof apiClient.post;
    try {
      assert.deepEqual(await ripService.batchConfigure([]), { success: true, data: null });
      assert.equal(posts.length, 0);
      await assert.rejects(ripService.batchConfigure([{ op: "delete_rip" }]), { message: "Commit failed" });
      assert.deepEqual(posts, [["/vyos/rip/batch", { operations: [{ op: "delete_rip" }] }]]);
    } finally {
      apiClient.post = original;
    }
  });
});

describe("page delete subjects", () => {
  const loaded: RipConfig = {
    ...CONFIG,
    networks: ["10.0.0.0/8"],
    neighbors: ["192.0.2.1"],
    routes: ["198.51.100.0/24"],
    passive_interfaces: ["eth1"],
    interfaces: [iface()],
    network_distances: [{ prefix: "10.1.0.0/16", distance: 90 }],
    redistribute: [{ protocol: "ospf" }],
    distribute_list: { global_filters: {}, interface_filters: [{ interface: "eth2", access_list_in: "10" }] },
  };

  it("finds every kind in the loaded config and loses it once a refresh drops it", () => {
    const present = [
      { kind: "interface", name: "eth0" },
      { kind: "redistribution", name: "ospf" },
      { kind: "networkDistance", name: "10.1.0.0/16" },
      { kind: "interfaceFilter", name: "eth2" },
      { kind: "network", name: "10.0.0.0/8" },
      { kind: "neighbor", name: "192.0.2.1" },
      { kind: "route", name: "198.51.100.0/24" },
      { kind: "passiveInterface", name: "eth1" },
      { kind: "rip", name: "" },
    ] as const;
    for (const subject of present) {
      assert.equal(ripDeleteSubjectPresent(loaded, subject), true, subject.kind);
      assert.equal(ripDeleteSubjectPresent(loaded, { ...subject, name: "gone" }), subject.kind === "rip", subject.kind);
    }
    assert.equal(ripDeleteSubjectPresent({ ...loaded, configured: false }, { kind: "rip", name: "" }), false);
  });
});

describe("RIP overview numbers", () => {
  const FIELDS: [RipOverviewField, RipRanges[keyof RipRanges]][] = [
    ["default_distance", RANGES.distance],
    ["default_metric", RANGES.metric],
    ["update", RANGES.timer],
    ["timeout", RANGES.timer],
    ["garbage_collection", RANGES.timer],
  ];
  const overview = (values: Partial<Record<RipOverviewField, string>>) =>
    ripOverviewProblem(
      { default_distance: "", default_metric: "", update: "", timeout: "", garbage_collection: "", ...values },
      RANGES,
    );

  it("refuses text that is not a whole number in range in every overview field, naming the field", () => {
    for (const [field, range] of FIELDS) {
      for (const bad of ["64e", "1e3", "2.5", "-1", "50abc", String(range.min - 1), String(range.max + 1)]) {
        assert.deepEqual(overview({ [field]: bad }), { problem: "rangeError", params: range, field }, `${field} ${bad}`);
      }
      for (const ok of [String(range.min), `000000000${range.max}`]) assert.equal(overview({ [field]: ok }), null, `${field} ${ok}`);
    }
    assert.equal(overview({}), null);
  });

  it("names the first overview problem", () => {
    assert.equal(overview({ default_distance: "0", default_metric: "17", update: "4" })?.field, "default_distance");
    assert.equal(overview({ default_distance: "120", default_metric: "17", update: "4" })?.field, "default_metric");
    assert.equal(overview({ update: "30", timeout: "4", garbage_collection: "120" })?.field, "timeout");
  });
});
