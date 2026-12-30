import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  babelDeleteOps,
  babelDeleteSubjectPresent,
  babelDistributeListGlobalsOps,
  babelDistributeListGlobalsProblem,
  babelDistributeListInterfaceEmpty,
  babelDistributeListInterfaceOps,
  babelDistributeListInterfaceProblem,
  babelInterfaceOps,
  babelInterfaceProblem,
  babelParametersOps,
  babelParametersProblem,
  babelProblemArgs,
  babelRedistributeOps,
  babelRedistributeProblem,
  type BabelInterfaceDraft,
} from "./babel-save-ops";
import { apiClient } from "./client";
import {
  babelService,
  type BabelBatchOperation,
  type BabelCapabilities,
  type BabelConfig,
  type BabelInterface,
} from "./babel";
import { text } from "../save-ops";

const CAPS: Pick<BabelCapabilities, "ranges" | "features"> = {
  ranges: {
    interval: { min: 20, max: 655340 },
    rxcost: { min: 1, max: 65534 },
    max_rtt_penalty: { min: 0, max: 65535 },
    decay: { min: 1, max: 256 },
    rtt: { min: 1, max: 65535 },
    smoothing_half_life: { min: 0, max: 65534 },
    channel: { min: 1, max: 254 },
    access_list: { min: 0, max: 4294967295 },
  },
  features: {
    interfaces: {
      supported: true,
      description: "",
      type_values: ["auto", "wired", "wireless"],
      split_horizon_values: ["default", "enable", "disable"],
      channel_keywords: ["interfering", "non-interfering"],
    },
    parameters: { supported: true, description: "" },
    redistribute: {
      supported: true,
      description: "",
      protocols: { ipv4: ["bgp", "connected", "static"], ipv6: ["bgp", "ripng", "static"] },
    },
    distribute_list: { supported: true, description: "" },
  },
};

function config(over: Partial<BabelConfig> = {}): BabelConfig {
  return {
    configured: true,
    interfaces: [],
    parameters: { diversity: false, diversity_factor: null, resend_delay: null, smoothing_half_life: null },
    redistribute: { ipv4: [], ipv6: [] },
    distribute_list: { ipv4: {}, ipv6: {}, ipv4_interfaces: [], ipv6_interfaces: [] },
    ...over,
  };
}

const FULL_IFACE: BabelInterface = {
  name: "eth0",
  type: "wired",
  channel: "7",
  hello_interval: 4000,
  update_interval: 16000,
  rxcost: 96,
  split_horizon: "default",
  enable_timestamps: true,
  max_rtt_penalty: 150,
  rtt_decay: 42,
  rtt_min: 10,
  rtt_max: 120,
};

/** The interface form as the modal builds it from a stored interface (numbers as text). */
function ifaceForm(over: Partial<BabelInterfaceDraft> = {}, from: BabelInterface = FULL_IFACE): BabelInterfaceDraft {
  return {
    name: from.name,
    type: from.type ?? "",
    channel: from.channel ?? "",
    split_horizon: from.split_horizon ?? "",
    enable_timestamps: from.enable_timestamps,
    hello_interval: text(from.hello_interval),
    update_interval: text(from.update_interval),
    rxcost: text(from.rxcost),
    max_rtt_penalty: text(from.max_rtt_penalty),
    rtt_decay: text(from.rtt_decay),
    rtt_min: text(from.rtt_min),
    rtt_max: text(from.rtt_max),
    ...over,
  };
}

const EMPTIED_IFACE = ifaceForm({
  type: "",
  channel: "",
  split_horizon: "",
  enable_timestamps: false,
  hello_interval: "",
  update_interval: "",
  rxcost: "",
  max_rtt_penalty: "",
  rtt_decay: "",
  rtt_min: "",
  rtt_max: "",
});

const FULL_PARAMS = { diversity: true, diversity_factor: 128, resend_delay: 2000, smoothing_half_life: 4 };
const EMPTY_PARAMS = { diversity: false, diversity_factor: null, resend_delay: null, smoothing_half_life: null };
const FULL_FILTER = { access_list_in: "10", access_list_out: "20", prefix_list_in: "PL-IN", prefix_list_out: "PL-OUT" };
const FULL_FILTER6 = { access_list_in: "ACL6-IN", access_list_out: "ACL6-OUT", prefix_list_in: "PL6-IN", prefix_list_out: "PL6-OUT" };

describe("interfaces", () => {
  it("creates the tag and every set leaf", () => {
    assert.deepEqual(babelInterfaceOps(null, ifaceForm()), [
      { op: "set_interface", value: "eth0" },
      { op: "set_interface_type", value: "eth0,wired" },
      { op: "set_interface_channel", value: "eth0,7" },
      { op: "set_interface_hello_interval", value: "eth0,4000" },
      { op: "set_interface_update_interval", value: "eth0,16000" },
      { op: "set_interface_rxcost", value: "eth0,96" },
      { op: "set_interface_split_horizon", value: "eth0,default" },
      { op: "set_interface_enable_timestamps", value: "eth0" },
      { op: "set_interface_max_rtt_penalty", value: "eth0,150" },
      { op: "set_interface_rtt_decay", value: "eth0,42" },
      { op: "set_interface_rtt_min", value: "eth0,10" },
      { op: "set_interface_rtt_max", value: "eth0,120" },
    ]);
  });

  it("a bare create sends only the tag; untouched optional leaves emit nothing", () => {
    assert.deepEqual(babelInterfaceOps(null, { name: " eth1 ", enable_timestamps: false }), [
      { op: "set_interface", value: "eth1" },
    ]);
    assert.deepEqual(babelInterfaceOps(null, ifaceForm({}, { name: "eth1", enable_timestamps: false })), [
      { op: "set_interface", value: "eth1" },
    ]);
  });

  it("an unchanged edit sends nothing, padded or with leading zeros", () => {
    assert.deepEqual(babelInterfaceOps(FULL_IFACE, ifaceForm()), []);
    assert.deepEqual(babelInterfaceOps(FULL_IFACE, ifaceForm({ hello_interval: " 04000 ", type: "wired " })), []);
  });

  it("a cleared field emits its leaf delete, never the interface delete", () => {
    assert.deepEqual(babelInterfaceOps(FULL_IFACE, EMPTIED_IFACE), [
      { op: "delete_interface_type", value: "eth0" },
      { op: "delete_interface_channel", value: "eth0" },
      { op: "delete_interface_hello_interval", value: "eth0" },
      { op: "delete_interface_update_interval", value: "eth0" },
      { op: "delete_interface_rxcost", value: "eth0" },
      { op: "delete_interface_split_horizon", value: "eth0" },
      { op: "delete_interface_enable_timestamps", value: "eth0" },
      { op: "delete_interface_max_rtt_penalty", value: "eth0" },
      { op: "delete_interface_rtt_decay", value: "eth0" },
      { op: "delete_interface_rtt_min", value: "eth0" },
      { op: "delete_interface_rtt_max", value: "eth0" },
    ]);
  });

  it("a changed single value replaces it with one set", () => {
    assert.deepEqual(babelInterfaceOps(FULL_IFACE, ifaceForm({ channel: "interfering", split_horizon: "disable" })), [
      { op: "set_interface_channel", value: "eth0,interfering" },
      { op: "set_interface_split_horizon", value: "eth0,disable" },
    ]);
    // max-rtt-penalty 0 is a value, not a cleared field.
    assert.deepEqual(babelInterfaceOps(FULL_IFACE, ifaceForm({ max_rtt_penalty: "0" })), [
      { op: "set_interface_max_rtt_penalty", value: "eth0,0" },
    ]);
  });

  it("requires an interface not yet configured on Add", () => {
    assert.deepEqual(babelInterfaceProblem(null, { name: "", enable_timestamps: false }, CAPS), { key: "selectInterface" });
    assert.deepEqual(babelInterfaceProblem(null, { name: "eth0", enable_timestamps: false }, CAPS, ["eth0"]), {
      key: "interfaceExists",
      value: "eth0",
    });
    assert.equal(babelInterfaceProblem(FULL_IFACE, ifaceForm(), CAPS, ["eth0"]), null);
  });

  it("checks every served range with strict digits; bad text is a problem, not a delete", () => {
    const cases: [keyof BabelInterfaceDraft, string, string, number, number][] = [
      ["hello_interval", "19", "helloIntervalRange", 20, 655340],
      ["update_interval", "655341", "updateIntervalRange", 20, 655340],
      ["rxcost", "0", "rxcostRange", 1, 65534],
      ["max_rtt_penalty", "65536", "maxRttPenaltyRange", 0, 65535],
      ["rtt_decay", "257", "rttDecayRange", 1, 256],
      ["rtt_min", "0", "rttMinRange", 1, 65535],
      ["rtt_max", "65536", "rttMaxRange", 1, 65535],
      ["channel", "255", "channelRange", 1, 254],
    ];
    for (const [field, value, key, min, max] of cases) {
      assert.deepEqual(babelInterfaceProblem(null, ifaceForm({ [field]: value }), CAPS), { key, min, max }, field);
    }
    for (const bad of ["1e3", "40.5", "-30", "64e", "0x40", "٣٠", "３０"]) {
      assert.deepEqual(babelInterfaceProblem(FULL_IFACE, ifaceForm({ hello_interval: bad }), CAPS)?.key, "helloIntervalRange", bad);
    }
    assert.equal(babelInterfaceProblem(null, ifaceForm({ channel: "non-interfering" }), CAPS), null);
    assert.equal(babelInterfaceProblem(null, ifaceForm({ max_rtt_penalty: "0" }), CAPS), null);
    assert.deepEqual(babelProblemArgs({ key: "rxcostRange", min: 1, max: 65534 }), { min: "1", max: "65534", value: "" });
  });

  it("checks type and split-horizon against the served values", () => {
    assert.deepEqual(babelInterfaceProblem(null, ifaceForm({ type: "mesh" }), CAPS), { key: "typeInvalid", value: "mesh" });
    assert.deepEqual(babelInterfaceProblem(null, ifaceForm({ split_horizon: "poison" }), CAPS), {
      key: "splitHorizonInvalid",
      value: "poison",
    });
  });

  it("never blocks on a stored value, and leaves bounds to the mapper without capabilities", () => {
    const stored: BabelInterface = { ...FULL_IFACE, type: "legacy", rxcost: 70000 };
    assert.equal(babelInterfaceProblem(stored, ifaceForm({ rtt_min: "11" }, stored), CAPS), null);
    assert.equal(babelInterfaceProblem(null, ifaceForm({ hello_interval: "1" }), null), null);
  });
});

describe("parameters", () => {
  it("sets, replaces and clears each leaf; an unchanged form sends nothing", () => {
    assert.deepEqual(babelParametersOps(EMPTY_PARAMS, { diversity: true, diversity_factor: "128", resend_delay: "2000", smoothing_half_life: "4" }), [
      { op: "set_parameters_diversity" },
      { op: "set_parameters_diversity_factor", value: "128" },
      { op: "set_parameters_resend_delay", value: "2000" },
      { op: "set_parameters_smoothing_half_life", value: "4" },
    ]);
    assert.deepEqual(babelParametersOps(FULL_PARAMS, { diversity: false, diversity_factor: "", resend_delay: " ", smoothing_half_life: "" }), [
      { op: "delete_parameters_diversity" },
      { op: "delete_parameters_diversity_factor" },
      { op: "delete_parameters_resend_delay" },
      { op: "delete_parameters_smoothing_half_life" },
    ]);
    assert.deepEqual(babelParametersOps(FULL_PARAMS, { diversity: true, diversity_factor: "128", resend_delay: "2000 ", smoothing_half_life: "4" }), []);
    assert.deepEqual(babelParametersOps(FULL_PARAMS, { ...FULL_PARAMS, smoothing_half_life: "0" }), [
      { op: "set_parameters_smoothing_half_life", value: "0" },
    ]);
  });

  it("checks the served ranges", () => {
    assert.deepEqual(babelParametersProblem(EMPTY_PARAMS, { diversity: false, diversity_factor: "0" }, CAPS), {
      key: "diversityFactorRange", min: 1, max: 256,
    });
    assert.deepEqual(babelParametersProblem(EMPTY_PARAMS, { diversity: false, resend_delay: "2e3" }, CAPS), {
      key: "resendDelayRange", min: 20, max: 655340,
    });
    assert.deepEqual(babelParametersProblem(EMPTY_PARAMS, { diversity: false, smoothing_half_life: "65535" }, CAPS), {
      key: "smoothingHalfLifeRange", min: 0, max: 65534,
    });
    assert.equal(babelParametersProblem(EMPTY_PARAMS, { diversity: true, smoothing_half_life: "0" }, CAPS), null);
  });
});

describe("redistribute", () => {
  it("diffs each family; kept sources send nothing", () => {
    assert.deepEqual(babelRedistributeOps({ ipv4: ["bgp"], ipv6: ["ripng"] }, { ipv4: ["static"], ipv6: ["ripng", "bgp"] }), [
      { op: "delete_redistribute_ipv4", value: "bgp" },
      { op: "set_redistribute_ipv4", value: "static" },
      { op: "set_redistribute_ipv6", value: "bgp" },
    ]);
    assert.deepEqual(babelRedistributeOps({ ipv4: ["bgp"], ipv6: [] }, { ipv4: ["bgp"], ipv6: [] }), []);
  });

  it("refuses a source the device does not offer", () => {
    assert.deepEqual(babelRedistributeProblem({ ipv4: [], ipv6: [] }, { ipv4: ["ripng"], ipv6: [] }, CAPS), {
      key: "protocolInvalid", value: "ripng",
    });
    assert.equal(babelRedistributeProblem({ ipv4: ["nhrp"], ipv6: [] }, { ipv4: ["nhrp", "bgp"], ipv6: [] }, CAPS), null);
  });
});

describe("distribute lists", () => {
  it("diffs each global family and direction in one batch", () => {
    assert.deepEqual(
      babelDistributeListGlobalsOps({ ipv4: {}, ipv6: {} }, { ipv4: { access_list_in: "10" }, ipv6: { prefix_list_out: "P6" } }),
      [
        { op: "set_distribute_list_ipv4_access_list_in", value: "10" },
        { op: "set_distribute_list_ipv6_prefix_list_out", value: "P6" },
      ],
    );
    assert.deepEqual(
      babelDistributeListGlobalsOps({ ipv4: FULL_FILTER, ipv6: {} }, { ipv4: { ...FULL_FILTER, access_list_out: null, prefix_list_in: "" }, ipv6: {} }),
      [{ op: "delete_distribute_list_ipv4_access_list_out" }, { op: "delete_distribute_list_ipv4_prefix_list_in" }],
    );
    assert.deepEqual(babelDistributeListGlobalsOps({ ipv4: FULL_FILTER, ipv6: FULL_FILTER6 }, { ipv4: FULL_FILTER, ipv6: FULL_FILTER6 }), []);
  });

  it("checks list names as the mapper does", () => {
    const none = { ipv4: {}, ipv6: {} };
    assert.deepEqual(babelDistributeListGlobalsProblem(none, { ipv4: { access_list_in: "ACL" }, ipv6: {} }, CAPS), {
      key: "accessListInvalid", value: "ACL", min: 0, max: 4294967295,
    });
    assert.deepEqual(babelDistributeListGlobalsProblem(none, { ipv4: { access_list_in: "4294967296" }, ipv6: {} }, CAPS)?.key, "accessListInvalid");
    assert.deepEqual(babelDistributeListGlobalsProblem(none, { ipv4: {}, ipv6: { access_list_out: "A B" } }, CAPS), {
      key: "accessList6Invalid", value: "A B",
    });
    assert.deepEqual(babelDistributeListGlobalsProblem(none, { ipv4: { prefix_list_in: "P.1" }, ipv6: {} }, CAPS), {
      key: "prefixListInvalid", value: "P.1",
    });
    assert.equal(babelDistributeListGlobalsProblem(none, { ipv4: FULL_FILTER, ipv6: FULL_FILTER6 }, CAPS), null);
  });

  it("sends a picked IPv4 access-list in its stored spelling, and reads another spelling as another list", () => {
    const none = { ipv4: {}, ipv6: {} };
    // `policy access-list 010` is its own tag beside `10`: the pick is sent as stored.
    assert.equal(babelDistributeListGlobalsProblem(none, { ipv4: { access_list_in: "010" }, ipv6: {} }, CAPS), null);
    assert.deepEqual(babelDistributeListGlobalsOps(none, { ipv4: { access_list_in: "010" }, ipv6: {} }), [
      { op: "set_distribute_list_ipv4_access_list_in", value: "010" },
    ]);
    assert.deepEqual(babelDistributeListGlobalsOps(
      { ipv4: { access_list_in: "010" }, ipv6: {} }, { ipv4: { access_list_in: "010" }, ipv6: {} }), []);
    assert.deepEqual(babelDistributeListGlobalsOps(
      { ipv4: { access_list_in: "010" }, ipv6: {} }, { ipv4: { access_list_in: "10" }, ipv6: {} }),
      [{ op: "set_distribute_list_ipv4_access_list_in", value: "10" }]);
    const stored = { interface: "eth0", access_list_out: "007" };
    assert.deepEqual(babelDistributeListInterfaceOps("ipv4", stored, { interface: "eth0", access_list_out: "007" }), []);
    assert.deepEqual(babelDistributeListInterfaceOps("ipv4", stored, { interface: "eth0", access_list_out: "7" }), [
      { op: "set_distribute_list_ipv4_iface_access_list_out", value: "eth0,7" },
    ]);
    assert.deepEqual(babelDistributeListInterfaceOps("ipv4", null, { interface: "eth1", access_list_in: "020" }), [
      { op: "set_distribute_list_ipv4_iface_access_list_in", value: "eth1,020" },
    ]);
    // The other spelling is a changed value, so it is range-checked: with a served range that leaves 7 out,
    // the stored `007` passes untouched and the typed `7` does not.
    const narrow = { ...CAPS, ranges: { ...CAPS.ranges, access_list: { min: 100, max: 199 } } };
    assert.equal(babelDistributeListInterfaceProblem("ipv4", stored, { interface: "eth0", access_list_out: "007" }, narrow), null);
    assert.deepEqual(babelDistributeListInterfaceProblem("ipv4", stored, { interface: "eth0", access_list_out: "7" }, narrow), {
      key: "accessListInvalid", value: "7", min: 100, max: 199,
    });
    assert.deepEqual(
      babelDistributeListGlobalsProblem({ ipv4: { access_list_in: "007" }, ipv6: {} }, { ipv4: { access_list_in: "7" }, ipv6: {} }, narrow)?.key,
      "accessListInvalid",
    );
    assert.equal(
      babelDistributeListGlobalsProblem({ ipv4: { access_list_in: "007" }, ipv6: {} }, { ipv4: { access_list_in: "007" }, ipv6: {} }, narrow),
      null,
    );
    assert.equal(babelDistributeListInterfaceProblem("ipv4", stored, { interface: "eth0", access_list_out: "7" }, CAPS), null);
  });

  it("sends a typed padded number plain, and nothing for a plain one against a stored padded one", () => {
    assert.deepEqual(babelInterfaceOps(FULL_IFACE, ifaceForm({ rxcost: "0300", channel: "011" })), [
      { op: "set_interface_channel", value: "eth0,11" },
      { op: "set_interface_rxcost", value: "eth0,300" },
    ]);
    // The channel is the one number the config serves as text.
    assert.deepEqual(babelInterfaceOps({ ...FULL_IFACE, channel: "007" }, ifaceForm({ channel: "7" })), []);
    assert.deepEqual(babelParametersOps({ diversity: false }, { diversity: false, resend_delay: "020" }), [
      { op: "set_parameters_resend_delay", value: "20" },
    ]);
  });

  it("diffs each per-interface direction without re-creating the interface tag", () => {
    assert.deepEqual(babelDistributeListInterfaceOps("ipv4", null, { interface: "eth0", ...FULL_FILTER }), [
      { op: "set_distribute_list_ipv4_iface_access_list_in", value: "eth0,10" },
      { op: "set_distribute_list_ipv4_iface_access_list_out", value: "eth0,20" },
      { op: "set_distribute_list_ipv4_iface_prefix_list_in", value: "eth0,PL-IN" },
      { op: "set_distribute_list_ipv4_iface_prefix_list_out", value: "eth0,PL-OUT" },
    ]);
    assert.deepEqual(
      babelDistributeListInterfaceOps("ipv6", { interface: "eth1", ...FULL_FILTER6 }, {
        interface: "eth1", access_list_in: null, access_list_out: "ACL6-OUT", prefix_list_in: "PL6-B", prefix_list_out: "",
      }),
      [
        { op: "delete_distribute_list_ipv6_iface_access_list_in", value: "eth1" },
        { op: "set_distribute_list_ipv6_iface_prefix_list_in", value: "eth1,PL6-B" },
        { op: "delete_distribute_list_ipv6_iface_prefix_list_out", value: "eth1" },
      ],
    );
  });

  it("an edit that clears all four lists deletes the per-interface node", () => {
    const cleared = { interface: "eth0", access_list_in: "", access_list_out: null, prefix_list_in: " ", prefix_list_out: null };
    assert.deepEqual(babelDistributeListInterfaceOps("ipv4", { interface: "eth0", ...FULL_FILTER }, cleared), [
      { op: "delete_distribute_list_ipv4_iface", value: "eth0" },
    ]);
    assert.deepEqual(babelDistributeListInterfaceOps("ipv6", { interface: "eth0" }, { interface: "eth0" }), babelDeleteOps.interfaceFilter("ipv6", "eth0"));
    assert.equal(babelDistributeListInterfaceProblem("ipv4", { interface: "eth0", ...FULL_FILTER }, cleared, CAPS, ["eth0"]), null);
  });

  it("requires an interface, a free one per family on Add, and at least one list", () => {
    assert.equal(babelDistributeListInterfaceEmpty({ access_list_in: " " }), true);
    assert.deepEqual(babelDistributeListInterfaceProblem("ipv4", null, { interface: "" }, CAPS), { key: "selectInterface" });
    assert.deepEqual(babelDistributeListInterfaceProblem("ipv4", null, { interface: "eth0", access_list_in: "1" }, CAPS, ["eth0"]), {
      key: "interfaceExists",
      value: "eth0",
    });
    assert.deepEqual(babelDistributeListInterfaceProblem("ipv6", null, { interface: "eth1" }, CAPS), { key: "selectList" });
    assert.deepEqual(babelDistributeListInterfaceProblem("ipv4", null, { interface: "eth1", access_list_in: "A6" }, CAPS)?.key, "accessListInvalid");
    assert.equal(babelDistributeListInterfaceProblem("ipv6", null, { interface: "eth1", access_list_in: "A6" }, CAPS), null);
  });
});

describe("whole-object deletes", () => {
  it("names one object each", () => {
    assert.deepEqual(babelDeleteOps.interface("eth0"), [{ op: "delete_interface", value: "eth0" }]);
    assert.deepEqual(babelDeleteOps.interfaceFilter("ipv4", "eth0"), [{ op: "delete_distribute_list_ipv4_iface", value: "eth0" }]);
    assert.deepEqual(babelDeleteOps.interfaceFilter("ipv6", "eth0"), [{ op: "delete_distribute_list_ipv6_iface", value: "eth0" }]);
    assert.deepEqual(babelDeleteOps.all(), [{ op: "delete_babel" }]);
  });
});

describe("op coverage", () => {
  const BUILDER = fileURLToPath(new URL("../../../../backend/vyos_builders/babel/babel_batch_builder.py", import.meta.url));

  // The frontend image is built from frontend/ alone, so the backend file is only there in the repo.
  it("emits every builder op and nothing else", { skip: !existsSync(BUILDER) }, () => {
    const emitted = new Set<string>();
    const add = (ops: BabelBatchOperation[]) => ops.forEach((o) => emitted.add(o.op));
    add(babelInterfaceOps(null, ifaceForm()));
    add(babelInterfaceOps(FULL_IFACE, EMPTIED_IFACE));
    add(babelDeleteOps.interface("eth0"));
    add(babelParametersOps(EMPTY_PARAMS, FULL_PARAMS));
    add(babelParametersOps(FULL_PARAMS, EMPTY_PARAMS));
    add(babelRedistributeOps({ ipv4: [], ipv6: [] }, { ipv4: ["bgp"], ipv6: ["bgp"] }));
    add(babelRedistributeOps({ ipv4: ["bgp"], ipv6: ["bgp"] }, { ipv4: [], ipv6: [] }));
    add(babelDistributeListGlobalsOps({ ipv4: {}, ipv6: {} }, { ipv4: FULL_FILTER, ipv6: FULL_FILTER6 }));
    add(babelDistributeListGlobalsOps({ ipv4: FULL_FILTER, ipv6: FULL_FILTER6 }, { ipv4: {}, ipv6: {} }));
    for (const [af, filter] of [["ipv4", FULL_FILTER], ["ipv6", FULL_FILTER6]] as const) {
      add(babelDistributeListInterfaceOps(af, null, { interface: "eth0", ...filter }));
      // Each direction cleared while another list stays, then every list cleared (the node delete).
      add(babelDistributeListInterfaceOps(af, { interface: "eth0", ...filter }, { interface: "eth0", access_list_in: filter.access_list_in }));
      add(babelDistributeListInterfaceOps(af, { interface: "eth0", ...filter }, { interface: "eth0", prefix_list_out: filter.prefix_list_out }));
      add(babelDistributeListInterfaceOps(af, { interface: "eth0", ...filter }, { interface: "eth0" }));
      add(babelDeleteOps.interfaceFilter(af, "eth0"));
    }
    add(babelDeleteOps.all());
    const source = readFileSync(BUILDER, "utf8");
    const builder = new Set([...source.matchAll(/def ((?:set|delete|create)_\w+)\(/g)].map((m) => m[1]));
    assert.deepEqual([...emitted].sort(), [...builder].sort());
  });
});

describe("service", () => {
  function stub() {
    const sent: BabelBatchOperation[][] = [];
    const service = Object.create(babelService) as typeof babelService;
    service.batchConfigure = async (ops: BabelBatchOperation[]) => {
      if (ops.length) sent.push(ops);
      return { success: true };
    };
    return { service, sent };
  }

  it("an unchanged form sends nothing", async () => {
    const { service, sent } = stub();
    await service.updateInterface(FULL_IFACE, ifaceForm({ rxcost: " 96 " }));
    await service.updateParameters(FULL_PARAMS, { diversity: true, diversity_factor: "128", resend_delay: "2000", smoothing_half_life: "4" });
    await service.updateRedistribute({ ipv4: ["bgp"], ipv6: [] }, { ipv4: ["bgp"], ipv6: [] });
    await service.updateDistributeListGlobals(config().distribute_list, { ipv4: {}, ipv6: {} });
    await service.updateDistributeListInterface("ipv4", { interface: "eth0", ...FULL_FILTER }, { interface: "eth0", ...FULL_FILTER });
    assert.deepEqual(sent, []);
  });

  it("sends each save as one batch", async () => {
    const { service, sent } = stub();
    await service.createInterface({ name: "eth1", enable_timestamps: false, rxcost: "5" });
    await service.deleteDistributeListInterface("ipv6", "eth2");
    await service.deleteBabel();
    assert.deepEqual(sent, [
      [{ op: "set_interface", value: "eth1" }, { op: "set_interface_rxcost", value: "eth1,5" }],
      [{ op: "delete_distribute_list_ipv6_iface", value: "eth2" }],
      [{ op: "delete_babel" }],
    ]);
  });
});

describe("batchConfigure", () => {
  it("throws the device error (or an empty message) on success:false and skips an empty batch", async () => {
    const posts: unknown[] = [];
    const original = apiClient.post;
    let error: string | null = "Commit failed";
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return { success: false, error };
    }) as typeof apiClient.post;
    try {
      assert.deepEqual(await babelService.batchConfigure([]), { success: true, data: null });
      assert.equal(posts.length, 0);
      await assert.rejects(babelService.batchConfigure([{ op: "delete_babel" }]), { message: "Commit failed" });
      assert.deepEqual(posts, [["/vyos/babel/batch", { operations: [{ op: "delete_babel" }] }]]);
      error = null;
      await assert.rejects(babelService.batchConfigure([{ op: "delete_babel" }]), { message: "" });
      assert.equal(posts.length, 2, "no config refresh after the batch");
    } finally {
      apiClient.post = original;
    }
  });
});

describe("screens", () => {
  const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
  const read = (file: string) => readFileSync(join(FRONTEND, "src/components/babel", file), "utf8");
  const MODALS = ["BabelInterfaceModal.tsx", "BabelDistributeListInterfaceModal.tsx"];

  it("the client only posts and does not refresh the config", () => {
    const client = readFileSync(join(FRONTEND, "src/lib/api/babel.ts"), "utf8");
    assert.doesNotMatch(client, /config\/refresh|refreshConfig|version_info|Operation failed/);
    assert.match(client, /return throwIfFailed\(result\);/);
  });

  it("dialogs cannot close mid-save, scroll inside an 85vh frame and seed from props", () => {
    for (const file of MODALS) {
      const src = read(file);
      assert.match(src, /onOpenChange=\{handleOpenChange\}/, file);
      assert.match(src, /if \(!next && loading\) return;/, file);
      assert.match(src, /DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/, file);
      assert.match(src, /<DialogDescription>/, file);
      assert.doesNotMatch(src, /ScrollArea|useEffect|instanceof Error|bg-destructive\/10|AlertCircle/, file);
      assert.match(src, /setError\(caughtMessage\(err, tc\("operationFailed"\)\)\);/, file);
      assert.match(src, /await onSubmit\([^)]*\);\n\s*onOpenChange\(false\);/, file);
    }
    const page = read("BabelContent.tsx");
    assert.match(page, /key=\{`iface-\$\{modalKey\}`\}/);
    assert.match(page, /key=\{`dl-\$\{modalKey\}`\}/);
    assert.equal(existsSync(join(FRONTEND, "src/components/babel/DeleteBabelInterfaceModal.tsx")), false);
  });

  it("an interface edit stays in edit mode until the modal closes after success", () => {
    const page = read("BabelContent.tsx");
    assert.match(page, /if \(editingIface\) await babelService\.updateInterface\(editingIface, iface\);\n\s*else await babelService\.createInterface\(iface\);\n\s*await reload\(\);/);
    assert.doesNotMatch(page, /setEditingIface\(null\)/);
  });

  it("numbers are text fields checked by the save-ops, never number inputs", () => {
    for (const file of ["BabelContent.tsx", "BabelInterfaceModal.tsx"]) {
      const src = read(file);
      assert.doesNotMatch(src, /type="number"|parseInt|isOptionalWholeInt/, file);
      assert.match(src, /inputMode="numeric"/, file);
    }
    assert.match(read("BabelInterfaceModal.tsx"), /<form noValidate onSubmit=\{handleSubmit\}/);
  });

  it("offers only unconfigured interfaces on Add", () => {
    assert.match(read("BabelInterfaceModal.tsx"), /filter=\{\(item\) => isEditMode \|\| !configuredInterfaces\.includes\(item\.name\)\}/);
    assert.match(read("BabelDistributeListInterfaceModal.tsx"), /filter=\{\(item\) => isEditMode \|\| !configured\[family\]\.includes\(item\.name\)\}/);
    for (const file of MODALS) assert.doesNotMatch(read(file), /showService|interfaces=\{/, file);
  });

  it("shows an unset split-horizon apart from the explicit default", () => {
    const page = read("BabelContent.tsx");
    assert.match(page, /iface\.split_horizon \? \(\n\s*<Badge variant="outline">\{iface\.split_horizon\}<\/Badge>\n\s*\) : \(\n\s*<span className="text-muted-foreground">\{tc\("notSet"\)\}<\/span>/);
  });

  it("reports a failed picker list load unless it is a 403", () => {
    const page = read("BabelContent.tsx");
    assert.match(page, /const PICKS = \["accessLists", "prefixLists"\] as const;/);
    assert.match(page, /readPickLists\(PICKS, pickListText\)/);
    assert.doesNotMatch(page, /\.catch\(\(\) => /);
  });

  it("every section save and Refresh wait for any running commit", () => {
    const page = read("BabelContent.tsx");
    assert.match(page, /const writeBusy = refreshing \|\| savingParams \|\| savingRedist \|\| savingDistList;/);
    assert.match(page, /onClick=\{\(\) => void reload\(\)\} disabled=\{writeBusy\}/);
    assert.match(page, /<Button size="sm" onClick=\{save\} disabled=\{writeBusy\}>/);
    assert.doesNotMatch(page, /disabled=\{refreshing\}/);
  });

  it("offers the whole-protocol delete when Babel is configured", () => {
    const page = read("BabelContent.tsx");
    assert.match(page, /hasWritePermission && config\?\.configured && \(/);
    assert.match(page, /openDelete\("babel", ""\)/);
    assert.match(page, /babel: \(\) => babelService\.deleteBabel\(\),/);
  });

  it("reads ranges only from capabilities", () => {
    for (const file of ["BabelContent.tsx", "BabelInterfaceModal.tsx"]) {
      assert.doesNotMatch(read(file), /655340|65534|\b254\b|placeholder="\d/, file);
    }
  });
});

describe("page delete subjects", () => {
  const loaded = config({
    interfaces: [{ name: "eth0", enable_timestamps: false }],
    distribute_list: {
      ipv4: {},
      ipv6: {},
      ipv4_interfaces: [{ interface: "eth1", access_list_in: "1" }],
      ipv6_interfaces: [{ interface: "eth2", prefix_list_in: "P6" }],
    },
  });

  it("finds every kind in the loaded config and loses it once a refresh drops it", () => {
    const present = [
      { kind: "interface", name: "eth0" },
      { kind: "ipv4Filter", name: "eth1" },
      { kind: "ipv6Filter", name: "eth2" },
      { kind: "babel", name: "" },
    ] as const;
    for (const subject of present) {
      assert.equal(babelDeleteSubjectPresent(loaded, subject), true, subject.kind);
      assert.equal(babelDeleteSubjectPresent(loaded, { ...subject, name: "gone" }), subject.kind === "babel", subject.kind);
    }
    // A filter is per family: eth1 has only an IPv4 filter.
    assert.equal(babelDeleteSubjectPresent(loaded, { kind: "ipv6Filter", name: "eth1" }), false);
    assert.equal(babelDeleteSubjectPresent(config({ configured: false }), { kind: "babel", name: "" }), false);
  });
});
