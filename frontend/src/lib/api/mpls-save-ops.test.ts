import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mplsDeleteInterfaceOps,
  mplsDeleteLdpInterfaceOps,
  mplsDeleteLdpNeighborOps,
  mplsDeleteLdpOps,
  mplsDeleteOps,
  mplsInterfaceAddOps,
  mplsLdpFiltersDraft,
  mplsLdpFiltersProblem,
  mplsLdpFiltersSaveOps,
  mplsLdpGeneralDraft,
  mplsLdpGeneralProblem,
  mplsLdpGeneralSaveOps,
  mplsLdpInterfaceDeleteProblem,
  mplsLdpInterfaceSaveOps,
  mplsLdpNeighborDraft,
  mplsLdpNeighborProblem,
  mplsLdpNeighborSaveOps,
  mplsLdpSetupDraft,
  mplsLdpSetupOps,
  mplsLdpSetupProblem,
  mplsLdpTargetedDraft,
  mplsLdpTargetedProblem,
  mplsLdpTargetedSaveOps,
  mplsLdpTargetedTypedCheck,
  mplsParametersDraft,
  mplsParametersProblem,
  mplsParametersSaveOps,
  normalizeLdpFiltersDraft,
  normalizeLdpGeneralDraft,
  normalizeLdpNeighborDraft,
  normalizeLdpSetupDraft,
  normalizeLdpTargetedDraft,
  NO_TARGETED_DRAFTS,
  normalizeParametersDraft,
  type MplsLdpFiltersDraft,
  type MplsLdpGeneralDraft,
  type MplsLdpNeighborDraft,
  type MplsLdpSetupDraft,
  type MplsLdpTargetedDraft,
  type MplsParametersDraft,
} from "./mpls-save-ops";
import {
  mplsService,
  type BatchOperation,
  type MplsLdpConfig,
  type MplsLdpNeighbor,
  type MplsParameters,
  type MplsRanges,
} from "./mpls";
import { apiClient } from "./client";
import { MASKED_SECRET } from "../save-ops";

const RANGES: MplsRanges = {
  maximum_ttl: { min: 1, max: 255 },
  hello_timer: { min: 1, max: 65535 },
  session_holdtime: { min: 15, max: 65535 },
  ttl_security_hops: { min: 1, max: 254 },
  access_list: { min: 1, max: 2699 },
};

/** Every op the backend builder takes (`grep -oP "def \K(set|delete)_\w+"` on MplsBatchBuilder). */
const ALL_OPS = [
  "delete_mpls", "set_interface", "delete_interface", "set_parameters_maximum_ttl", "delete_parameters_maximum_ttl",
  "set_parameters_no_propagate_ttl", "delete_parameters_no_propagate_ttl", "delete_parameters", "delete_ldp",
  "set_ldp_router_id", "delete_ldp_router_id", "set_ldp_interface", "delete_ldp_interface",
  "set_ldp_interface_disable_hello", "delete_ldp_interface_disable_hello", "set_ldp_neighbor", "delete_ldp_neighbor",
  "set_ldp_neighbor_password", "delete_ldp_neighbor_password", "set_ldp_neighbor_session_holdtime",
  "delete_ldp_neighbor_session_holdtime", "set_ldp_neighbor_ttl_security", "delete_ldp_neighbor_ttl_security",
  "delete_ldp_discovery", "set_ldp_discovery_hello_ipv4_holdtime", "delete_ldp_discovery_hello_ipv4_holdtime",
  "set_ldp_discovery_hello_ipv4_interval", "delete_ldp_discovery_hello_ipv4_interval",
  "set_ldp_discovery_hello_ipv6_holdtime", "delete_ldp_discovery_hello_ipv6_holdtime",
  "set_ldp_discovery_hello_ipv6_interval", "delete_ldp_discovery_hello_ipv6_interval",
  "set_ldp_discovery_session_ipv4_holdtime", "delete_ldp_discovery_session_ipv4_holdtime",
  "set_ldp_discovery_session_ipv6_holdtime", "delete_ldp_discovery_session_ipv6_holdtime",
  "set_ldp_discovery_transport_ipv4_address", "delete_ldp_discovery_transport_ipv4_address",
  "set_ldp_discovery_transport_ipv6_address", "delete_ldp_discovery_transport_ipv6_address",
  "delete_ldp_allocation", "set_ldp_allocation_ipv4_access_list", "delete_ldp_allocation_ipv4",
  "set_ldp_allocation_ipv6_access_list", "delete_ldp_allocation_ipv6", "delete_ldp_export", "delete_ldp_export_ipv4",
  "set_ldp_export_ipv4_explicit_null", "delete_ldp_export_ipv4_explicit_null", "delete_ldp_export_ipv4_filter",
  "set_ldp_export_ipv4_filter_access_list", "delete_ldp_export_ipv4_filter_access_list",
  "set_ldp_export_ipv4_neighbor_access_list", "delete_ldp_export_ipv4_neighbor_access_list", "delete_ldp_export_ipv6",
  "set_ldp_export_ipv6_explicit_null", "delete_ldp_export_ipv6_explicit_null", "delete_ldp_export_ipv6_filter",
  "set_ldp_export_ipv6_filter_access_list", "delete_ldp_export_ipv6_filter_access_list",
  "set_ldp_export_ipv6_neighbor_access_list", "delete_ldp_export_ipv6_neighbor_access_list", "delete_ldp_import",
  "delete_ldp_import_ipv4", "set_ldp_import_ipv4_filter_access_list", "delete_ldp_import_ipv4_filter_access_list",
  "set_ldp_import_ipv4_neighbor_access_list", "delete_ldp_import_ipv4_neighbor_access_list", "delete_ldp_import_ipv6",
  "set_ldp_import_ipv6_filter_access_list", "delete_ldp_import_ipv6_filter_access_list",
  "set_ldp_import_ipv6_neighbor_access_list", "delete_ldp_import_ipv6_neighbor_access_list",
  "delete_ldp_targeted_neighbor", "set_ldp_targeted_neighbor_ipv4_enable", "delete_ldp_targeted_neighbor_ipv4_enable",
  "set_ldp_targeted_neighbor_ipv4_address", "delete_ldp_targeted_neighbor_ipv4_address",
  "set_ldp_targeted_neighbor_ipv4_hello_holdtime", "delete_ldp_targeted_neighbor_ipv4_hello_holdtime",
  "set_ldp_targeted_neighbor_ipv4_hello_interval", "delete_ldp_targeted_neighbor_ipv4_hello_interval",
  "delete_ldp_targeted_neighbor_ipv4", "set_ldp_targeted_neighbor_ipv6_enable",
  "delete_ldp_targeted_neighbor_ipv6_enable", "set_ldp_targeted_neighbor_ipv6_address",
  "delete_ldp_targeted_neighbor_ipv6_address", "set_ldp_targeted_neighbor_ipv6_hello_holdtime",
  "delete_ldp_targeted_neighbor_ipv6_hello_holdtime", "set_ldp_targeted_neighbor_ipv6_hello_interval",
  "delete_ldp_targeted_neighbor_ipv6_hello_interval", "delete_ldp_targeted_neighbor_ipv6",
  "set_ldp_parameters_cisco_interop_tlv", "delete_ldp_parameters_cisco_interop_tlv",
  "set_ldp_parameters_ordered_control", "delete_ldp_parameters_ordered_control",
  "set_ldp_parameters_transport_prefer_ipv4", "delete_ldp_parameters_transport_prefer_ipv4", "delete_ldp_parameters",
];

/**
 * Never emitted (lab, both versions): LDP verify needs a router id, and
 * `discovery` always holds a transport address while LDP exists.
 */
const UNREACHABLE = ["delete_ldp_router_id", "delete_ldp_discovery"];

const emitted = new Set<string>();

/** Every emit below goes through here, so the coverage suite sees it. */
function record(ops: BatchOperation[]): BatchOperation[] {
  for (const op of ops) emitted.add(op.op);
  return ops;
}

const EMPTY_FILTER = { filter_access_list: null, neighbor_access_list: null };

function emptyLdp(): MplsLdpConfig {
  return {
    router_id: "192.0.2.1",
    interfaces: [{ name: "eth1", disable_establish_hello: false }],
    neighbors: [],
    discovery: {
      hello_ipv4_holdtime: null,
      hello_ipv4_interval: null,
      hello_ipv6_holdtime: null,
      hello_ipv6_interval: null,
      session_ipv4_holdtime: null,
      session_ipv6_holdtime: null,
      transport_ipv4_address: "192.0.2.1",
      transport_ipv6_address: null,
    },
    allocation: { ipv4_access_list: null, ipv6_access_list: null },
    export: {
      ipv4_explicit_null: false,
      ipv4_export_filter: { ...EMPTY_FILTER },
      ipv6_explicit_null: false,
      ipv6_export_filter: { ...EMPTY_FILTER },
    },
    ldp_import: { ipv4_import_filter: { ...EMPTY_FILTER }, ipv6_import_filter: { ...EMPTY_FILTER } },
    targeted_neighbor_ipv4: { enable: false, addresses: [], hello_holdtime: null, hello_interval: null },
    targeted_neighbor_ipv6: { enable: false, addresses: [], hello_holdtime: null, hello_interval: null },
    parameters: { cisco_interop_tlv: false, ordered_control: false, transport_prefer_ipv4: false },
  };
}

function fullLdp(): MplsLdpConfig {
  return {
    ...emptyLdp(),
    interfaces: [
      { name: "eth1", disable_establish_hello: false },
      { name: "eth2", disable_establish_hello: true },
    ],
    neighbors: [{ address: "192.0.2.2", password: MASKED_SECRET, session_holdtime: 180, ttl_security: "5" }],
    discovery: {
      hello_ipv4_holdtime: 15,
      hello_ipv4_interval: 5,
      hello_ipv6_holdtime: 16,
      hello_ipv6_interval: 6,
      session_ipv4_holdtime: 180,
      session_ipv6_holdtime: 190,
      transport_ipv4_address: "192.0.2.1",
      transport_ipv6_address: "2001:db8::1",
    },
    allocation: { ipv4_access_list: "10", ipv6_access_list: "20" },
    export: {
      ipv4_explicit_null: true,
      ipv4_export_filter: { filter_access_list: "11", neighbor_access_list: "12" },
      ipv6_explicit_null: true,
      ipv6_export_filter: { filter_access_list: "21", neighbor_access_list: "22" },
    },
    ldp_import: {
      ipv4_import_filter: { filter_access_list: "13", neighbor_access_list: "14" },
      ipv6_import_filter: { filter_access_list: "23", neighbor_access_list: "24" },
    },
    targeted_neighbor_ipv4: { enable: true, addresses: ["192.0.2.10", "192.0.2.11"], hello_holdtime: 45, hello_interval: 15 },
    targeted_neighbor_ipv6: { enable: true, addresses: ["2001:db8::10"], hello_holdtime: 46, hello_interval: 16 },
    parameters: { cisco_interop_tlv: true, ordered_control: true, transport_prefer_ipv4: true },
  };
}

// ---------------------------------------------------------------------------
// Global interfaces and parameters
// ---------------------------------------------------------------------------

describe("global interfaces", () => {
  it("adds and deletes one name", () => {
    assert.deepEqual(record(mplsInterfaceAddOps("eth1")), [{ op: "set_interface", value: "eth1" }]);
    assert.deepEqual(record(mplsDeleteInterfaceOps("eth1")), [{ op: "delete_interface", value: "eth1" }]);
  });
});

const NO_PARAMS: MplsParameters = { maximum_ttl: null, no_propagate_ttl: false };
const PARAMS: MplsParameters = { maximum_ttl: 64, no_propagate_ttl: true };

function params(original: MplsParameters, patch: Partial<MplsParametersDraft>): BatchOperation[] {
  return record(mplsParametersSaveOps(original, normalizeParametersDraft({ ...mplsParametersDraft(original), ...patch })));
}

describe("parameters", () => {
  it("sets both leaves from nothing", () => {
    assert.deepEqual(params(NO_PARAMS, { maximum_ttl: " 064 ", no_propagate_ttl: true }), [
      { op: "set_parameters_maximum_ttl", value: "64" },
      { op: "set_parameters_no_propagate_ttl" },
    ]);
  });

  it("sends nothing when untouched", () => {
    assert.deepEqual(params(PARAMS, {}), []);
  });

  it("deletes the section when both are cleared", () => {
    assert.deepEqual(params(PARAMS, { maximum_ttl: "", no_propagate_ttl: false }), [{ op: "delete_parameters" }]);
  });

  it("deletes one cleared leaf", () => {
    assert.deepEqual(params(PARAMS, { maximum_ttl: "" }), [{ op: "delete_parameters_maximum_ttl" }]);
    assert.deepEqual(params(PARAMS, { no_propagate_ttl: false }), [{ op: "delete_parameters_no_propagate_ttl" }]);
  });

  it("replaces a value with a set", () => {
    assert.deepEqual(params(PARAMS, { maximum_ttl: "200" }), [{ op: "set_parameters_maximum_ttl", value: "200" }]);
  });

  it("checks the served range", () => {
    const draft = { ...mplsParametersDraft(NO_PARAMS), maximum_ttl: "256" };
    assert.deepEqual(mplsParametersProblem(NO_PARAMS, draft, RANGES), {
      key: "maximumTtlRange",
      values: { min: 1, max: 255 },
    });
    assert.equal(mplsParametersProblem(NO_PARAMS, { ...draft, maximum_ttl: "1.5" }, RANGES)?.key, "maximumTtlRange");
    assert.equal(mplsParametersProblem(NO_PARAMS, { ...draft, maximum_ttl: "255" }, RANGES), null);
  });
});

// ---------------------------------------------------------------------------
// LDP setup, general, interfaces, neighbors
// ---------------------------------------------------------------------------

function setup(patch: Partial<MplsLdpSetupDraft>): MplsLdpSetupDraft {
  return { ...mplsLdpSetupDraft(), ...patch };
}

describe("LDP setup", () => {
  it("creates router id, interfaces and transport addresses in one batch", () => {
    const draft = setup({
      router_id: " 192.0.2.1 ",
      interfaces: ["eth1", "eth2", "eth1"],
      transport_ipv4_address: "192.0.2.1",
      transport_ipv6_address: "2001:db8::1",
    });
    assert.equal(mplsLdpSetupProblem(draft), null);
    assert.deepEqual(record(mplsLdpSetupOps(normalizeLdpSetupDraft(draft))), [
      { op: "set_ldp_router_id", value: "192.0.2.1" },
      { op: "set_ldp_interface", value: "eth1" },
      { op: "set_ldp_interface", value: "eth2" },
      { op: "set_ldp_discovery_transport_ipv4_address", value: "192.0.2.1" },
      { op: "set_ldp_discovery_transport_ipv6_address", value: "2001:db8::1" },
    ]);
  });

  it("needs every part LDP verify requires", () => {
    assert.equal(mplsLdpSetupProblem(setup({})), null);
    const base = setup({ router_id: "192.0.2.1", interfaces: ["eth1"], transport_ipv6_address: "2001:db8::1" });
    assert.equal(mplsLdpSetupProblem(base), null);
    assert.equal(mplsLdpSetupProblem({ ...base, router_id: "" })?.key, "routerIdRequired");
    assert.equal(mplsLdpSetupProblem({ ...base, router_id: "192.0.2.01" })?.key, "routerIdInvalid");
    assert.equal(mplsLdpSetupProblem({ ...base, interfaces: [] })?.key, "setupInterfaceRequired");
    assert.equal(mplsLdpSetupProblem({ ...base, transport_ipv6_address: "" })?.key, "transportRequired");
    assert.equal(mplsLdpSetupProblem({ ...base, transport_ipv4_address: "10.0.0.256" })?.key, "transportIpv4Invalid");
    assert.equal(mplsLdpSetupProblem({ ...base, transport_ipv6_address: "2001:db8::/64" })?.key, "transportIpv6Invalid");
    assert.equal(mplsLdpSetupProblem({ ...base, transport_ipv6_address: "fe80::1%eth0" })?.key, "transportIpv6Invalid");
  });
});

function general(original: MplsLdpConfig, fn: (draft: MplsLdpGeneralDraft) => void): BatchOperation[] {
  const draft = mplsLdpGeneralDraft(original);
  fn(draft);
  return record(mplsLdpGeneralSaveOps(original, normalizeLdpGeneralDraft(draft)));
}

describe("LDP general", () => {
  it("sets every leaf on a minimal LDP", () => {
    const ops = general(emptyLdp(), (d) => {
      d.router_id = "192.0.2.9";
      d.timers.hello_ipv4_holdtime = "15";
      d.timers.hello_ipv4_interval = "5";
      d.timers.hello_ipv6_holdtime = "16";
      d.timers.hello_ipv6_interval = "6";
      d.timers.session_ipv4_holdtime = "0180";
      d.timers.session_ipv6_holdtime = "190";
      d.transport_ipv6_address = "2001:db8::1";
      d.parameters = { cisco_interop_tlv: true, ordered_control: true, transport_prefer_ipv4: true };
    });
    assert.deepEqual(ops, [
      { op: "set_ldp_router_id", value: "192.0.2.9" },
      { op: "set_ldp_discovery_hello_ipv4_holdtime", value: "15" },
      { op: "set_ldp_discovery_hello_ipv4_interval", value: "5" },
      { op: "set_ldp_discovery_hello_ipv6_holdtime", value: "16" },
      { op: "set_ldp_discovery_hello_ipv6_interval", value: "6" },
      { op: "set_ldp_discovery_session_ipv4_holdtime", value: "180" },
      { op: "set_ldp_discovery_session_ipv6_holdtime", value: "190" },
      { op: "set_ldp_discovery_transport_ipv6_address", value: "2001:db8::1" },
      { op: "set_ldp_parameters_cisco_interop_tlv" },
      { op: "set_ldp_parameters_ordered_control" },
      { op: "set_ldp_parameters_transport_prefer_ipv4" },
    ]);
  });

  it("sends nothing when untouched", () => {
    assert.deepEqual(general(fullLdp(), () => undefined), []);
  });

  it("deletes cleared leaves and the parameters section", () => {
    const ops = general(fullLdp(), (d) => {
      for (const key of Object.keys(d.timers) as (keyof typeof d.timers)[]) d.timers[key] = "";
      d.transport_ipv4_address = "";
      d.parameters = { cisco_interop_tlv: false, ordered_control: false, transport_prefer_ipv4: false };
    });
    assert.deepEqual(ops, [
      { op: "delete_ldp_discovery_hello_ipv4_holdtime" },
      { op: "delete_ldp_discovery_hello_ipv4_interval" },
      { op: "delete_ldp_discovery_hello_ipv6_holdtime" },
      { op: "delete_ldp_discovery_hello_ipv6_interval" },
      { op: "delete_ldp_discovery_session_ipv4_holdtime" },
      { op: "delete_ldp_discovery_session_ipv6_holdtime" },
      { op: "delete_ldp_discovery_transport_ipv4_address" },
      { op: "delete_ldp_parameters" },
    ]);
  });

  it("deletes the v6 transport and single flags", () => {
    const ops = general(fullLdp(), (d) => {
      d.transport_ipv6_address = " ";
      d.parameters.cisco_interop_tlv = false;
      d.parameters.ordered_control = false;
    });
    assert.deepEqual(ops, [
      { op: "delete_ldp_discovery_transport_ipv6_address" },
      { op: "delete_ldp_parameters_cisco_interop_tlv" },
      { op: "delete_ldp_parameters_ordered_control" },
    ]);
    assert.deepEqual(general(fullLdp(), (d) => (d.parameters.transport_prefer_ipv4 = false)), [
      { op: "delete_ldp_parameters_transport_prefer_ipv4" },
    ]);
  });

  it("never deletes the router id", () => {
    const draft = { ...mplsLdpGeneralDraft(fullLdp()), router_id: "" };
    assert.deepEqual(mplsLdpGeneralSaveOps(fullLdp(), normalizeLdpGeneralDraft(draft)), []);
  });

  it("blocks what LDP verify or the validators reject", () => {
    const ldp = fullLdp();
    const check = (fn: (d: MplsLdpGeneralDraft) => void) => {
      const draft = mplsLdpGeneralDraft(ldp);
      fn(draft);
      return mplsLdpGeneralProblem(ldp, draft, RANGES);
    };
    assert.equal(check(() => undefined), null);
    assert.equal(check((d) => (d.router_id = ""))?.key, "routerIdRequired");
    assert.equal(check((d) => (d.router_id = "1.2.3"))?.key, "routerIdInvalid");
    assert.deepEqual(check((d) => (d.timers.hello_ipv6_interval = "0")), {
      key: "helloIpv6IntervalRange",
      values: { min: 1, max: 65535 },
    });
    assert.deepEqual(check((d) => (d.timers.session_ipv4_holdtime = "14")), {
      key: "sessionIpv4HoldtimeRange",
      values: { min: 15, max: 65535 },
    });
    assert.equal(
      check((d) => {
        d.transport_ipv4_address = "";
        d.transport_ipv6_address = "";
      })?.key,
      "transportRequired",
    );
    assert.equal(check((d) => (d.transport_ipv4_address = "010.0.0.1"))?.key, "transportIpv4Invalid");
    assert.equal(check((d) => (d.transport_ipv6_address = "2001:db8::1/64"))?.key, "transportIpv6Invalid");
  });
});

describe("LDP interfaces", () => {
  it("creates one, with its flag", () => {
    assert.deepEqual(record(mplsLdpInterfaceSaveOps(null, { name: " eth3 ", disable_establish_hello: true })), [
      { op: "set_ldp_interface", value: "eth3" },
      { op: "set_ldp_interface_disable_hello", value: "eth3" },
    ]);
    assert.deepEqual(mplsLdpInterfaceSaveOps(null, { name: "", disable_establish_hello: true }), []);
  });

  it("toggles only the flag on edit", () => {
    const on = { name: "eth2", disable_establish_hello: true };
    assert.deepEqual(record(mplsLdpInterfaceSaveOps(on, { ...on, disable_establish_hello: false })), [
      { op: "delete_ldp_interface_disable_hello", value: "eth2" },
    ]);
    assert.deepEqual(mplsLdpInterfaceSaveOps(on, on), []);
  });

  it("deletes one, but never the last", () => {
    assert.deepEqual(record(mplsDeleteLdpInterfaceOps("eth2")), [{ op: "delete_ldp_interface", value: "eth2" }]);
    assert.equal(mplsLdpInterfaceDeleteProblem("eth2", fullLdp()), null);
    assert.deepEqual(mplsLdpInterfaceDeleteProblem("eth1", emptyLdp()), {
      key: "ldpInterfaceLast",
      values: { name: "eth1" },
    });
  });
});

const NEIGHBOR: MplsLdpNeighbor = fullLdp().neighbors[0];

function neighbor(original: MplsLdpNeighbor | null, patch: Partial<MplsLdpNeighborDraft>): BatchOperation[] {
  return record(
    mplsLdpNeighborSaveOps(original, normalizeLdpNeighborDraft({ ...mplsLdpNeighborDraft(original), ...patch })),
  );
}

describe("LDP neighbors", () => {
  it("creates the neighbor and its set leaves", () => {
    assert.deepEqual(
      neighbor(null, { address: " 192.0.2.3 ", password: "s3cr,et#!", session_holdtime: "60", ttl_security: "3" }),
      [
        { op: "set_ldp_neighbor", value: "192.0.2.3" },
        { op: "set_ldp_neighbor_password", value: "192.0.2.3,s3cr,et#!" },
        { op: "set_ldp_neighbor_session_holdtime", value: "192.0.2.3,60" },
        { op: "set_ldp_neighbor_ttl_security", value: "192.0.2.3,3" },
      ],
    );
    assert.deepEqual(neighbor(null, { address: "192.0.2.4" }), [{ op: "set_ldp_neighbor", value: "192.0.2.4" }]);
  });

  it("keeps the masked password and sends nothing untouched", () => {
    assert.equal(mplsLdpNeighborDraft(NEIGHBOR).password, MASKED_SECRET);
    assert.deepEqual(neighbor(NEIGHBOR, {}), []);
    assert.deepEqual(neighbor(NEIGHBOR, { session_holdtime: "200" }), [
      { op: "set_ldp_neighbor_session_holdtime", value: "192.0.2.2,200" },
    ]);
  });

  it("keeps the typed password untrimmed (the check rejects the spaces)", () => {
    assert.equal(normalizeLdpNeighborDraft({ ...mplsLdpNeighborDraft(null), password: " abc " }).password, " abc ");
    assert.equal(normalizeLdpNeighborDraft({ ...mplsLdpNeighborDraft(null), password: "   " }).password, null);
  });

  it("replaces, then deletes, the password", () => {
    assert.deepEqual(neighbor(NEIGHBOR, { password: "new" }), [
      { op: "set_ldp_neighbor_password", value: "192.0.2.2,new" },
    ]);
    assert.deepEqual(neighbor(NEIGHBOR, { password: "  " }), [
      { op: "delete_ldp_neighbor_password", value: "192.0.2.2" },
    ]);
  });

  it("deletes every cleared leaf and keeps the bare neighbor", () => {
    assert.deepEqual(neighbor(NEIGHBOR, { password: "", session_holdtime: "", ttl_security: "" }), [
      { op: "delete_ldp_neighbor_password", value: "192.0.2.2" },
      { op: "delete_ldp_neighbor_session_holdtime", value: "192.0.2.2" },
      { op: "delete_ldp_neighbor_ttl_security", value: "192.0.2.2" },
    ]);
  });

  it("reads a stored padded ttl-security as its number: untouched it is no change", () => {
    const padded: MplsLdpNeighbor = { ...NEIGHBOR, ttl_security: "05" };
    assert.deepEqual(neighbor(padded, {}), []);
    assert.deepEqual(neighbor(padded, { ttl_security: "5" }), []);
    assert.deepEqual(neighbor(padded, { session_holdtime: "200" }), [
      { op: "set_ldp_neighbor_session_holdtime", value: "192.0.2.2,200" },
    ]);
    assert.deepEqual(neighbor(padded, { ttl_security: "06" }), [{ op: "set_ldp_neighbor_ttl_security", value: "192.0.2.2,6" }]);
  });

  it("never sends the mask", () => {
    const fresh = { address: "192.0.2.5", password: null, session_holdtime: null, ttl_security: null };
    const ops = mplsLdpNeighborSaveOps(fresh, normalizeLdpNeighborDraft({ ...mplsLdpNeighborDraft(fresh), password: "***" }));
    assert.deepEqual(ops, []);
  });

  it("deletes the row", () => {
    assert.deepEqual(record(mplsDeleteLdpNeighborOps("192.0.2.2")), [{ op: "delete_ldp_neighbor", value: "192.0.2.2" }]);
  });

  it("checks address, password and ranges", () => {
    const check = (original: MplsLdpNeighbor | null, patch: Partial<MplsLdpNeighborDraft>) =>
      mplsLdpNeighborProblem(original, { ...mplsLdpNeighborDraft(original), ...patch }, ["192.0.2.2"], RANGES);
    assert.equal(check(null, {}), null);
    assert.equal(check(null, { password: "x" })?.key, "neighborAddressRequired");
    assert.deepEqual(check(null, { address: "192.0.2.02" }), {
      key: "neighborAddressInvalid",
      values: { address: "192.0.2.02" },
    });
    assert.deepEqual(check(null, { address: " 192.0.2.2 " }), {
      key: "neighborExists",
      values: { address: "192.0.2.2" },
    });
    assert.deepEqual(check(null, { address: "192.0.2.3", password: "a b" }), {
      key: "neighborPasswordWhitespace",
      values: { address: "192.0.2.3" },
    });
    assert.equal(check(null, { address: "192.0.2.3", password: "***" })?.key, "secretIsMask");
    assert.equal(check(null, { address: "192.0.2.3", password: " abc" })?.key, "neighborPasswordWhitespace");
    assert.equal(check(null, { address: "192.0.2.3", password: "abc " })?.key, "neighborPasswordWhitespace");
    assert.equal(check(null, { address: "192.0.2.3", password: " *** " })?.key, "neighborPasswordWhitespace");
    const bare: MplsLdpNeighbor = { address: "192.0.2.2", password: null, session_holdtime: null, ttl_security: null };
    assert.deepEqual(check(bare, { password: MASKED_SECRET }), {
      key: "secretIsMask",
      values: {},
    });
    for (const typed of ["***new", "new***"]) assert.equal(check(NEIGHBOR, { password: typed })?.key, "secretContainsMask", typed);
    assert.equal(check(NEIGHBOR, { password: MASKED_SECRET, session_holdtime: "60" }), null);
    assert.deepEqual(check(NEIGHBOR, { session_holdtime: "14" }), {
      key: "neighborHoldtimeRange",
      values: { address: "192.0.2.2", min: 15, max: 65535 },
    });
    assert.deepEqual(check(NEIGHBOR, { ttl_security: "255" }), {
      key: "neighborTtlSecurityRange",
      values: { address: "192.0.2.2", min: 1, max: 254 },
    });
    assert.equal(check(NEIGHBOR, { ttl_security: "disable" })?.key, "neighborTtlSecurityRange");
    assert.equal(check(null, { address: "192.0.2.3", password: "a,b#!" }), null);
  });
});

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

function filters(original: MplsLdpConfig, fn: (draft: MplsLdpFiltersDraft) => void): BatchOperation[] {
  const draft = mplsLdpFiltersDraft(original);
  fn(draft);
  return record(mplsLdpFiltersSaveOps(original, normalizeLdpFiltersDraft(draft)));
}

function clearFamily(list: { filter_access_list: string; neighbor_access_list: string }): void {
  list.filter_access_list = "";
  list.neighbor_access_list = "";
}

describe("LDP filters", () => {
  it("sets every list from nothing", () => {
    const ops = filters(emptyLdp(), (d) => {
      d.allocation = { ipv4: "10", ipv6: "20" };
      d.export.ipv4 = { explicit_null: true, filter_access_list: "11", neighbor_access_list: "12" };
      d.export.ipv6 = { explicit_null: true, filter_access_list: "21", neighbor_access_list: "22" };
      d.import.ipv4 = { filter_access_list: "13", neighbor_access_list: "14" };
      d.import.ipv6 = { filter_access_list: "23", neighbor_access_list: "024" };
    });
    assert.deepEqual(ops, [
      { op: "set_ldp_allocation_ipv4_access_list", value: "10" },
      { op: "set_ldp_allocation_ipv6_access_list", value: "20" },
      { op: "set_ldp_export_ipv4_explicit_null" },
      { op: "set_ldp_export_ipv4_filter_access_list", value: "11" },
      { op: "set_ldp_export_ipv4_neighbor_access_list", value: "12" },
      { op: "set_ldp_export_ipv6_explicit_null" },
      { op: "set_ldp_export_ipv6_filter_access_list", value: "21" },
      { op: "set_ldp_export_ipv6_neighbor_access_list", value: "22" },
      { op: "set_ldp_import_ipv4_filter_access_list", value: "13" },
      { op: "set_ldp_import_ipv4_neighbor_access_list", value: "14" },
      { op: "set_ldp_import_ipv6_filter_access_list", value: "23" },
      { op: "set_ldp_import_ipv6_neighbor_access_list", value: "024" },
    ]);
  });

  it("keeps the stored spelling of a picked list: 010 is another list than 10", () => {
    const stored = fullLdp();
    stored.allocation = { ipv4_access_list: "010", ipv6_access_list: "010" };
    for (const family of ["ipv4", "ipv6"] as const) {
      stored.export[`${family}_export_filter`] = { filter_access_list: "010", neighbor_access_list: "010" };
      stored.ldp_import[`${family}_import_filter`] = { filter_access_list: "010", neighbor_access_list: "010" };
    }
    // Untouched: nothing is sent.
    assert.deepEqual(filters(stored, () => undefined), []);
    // Each pick moved to list 10 is a change, sent as picked.
    const ops = filters(stored, (d) => {
      d.allocation = { ipv4: "10", ipv6: "10" };
      for (const family of ["ipv4", "ipv6"] as const) {
        d.export[family] = { ...d.export[family], filter_access_list: "10", neighbor_access_list: "10" };
        d.import[family] = { filter_access_list: "10", neighbor_access_list: "10" };
      }
    });
    assert.deepEqual(ops.map((op) => op.value), Array(10).fill("10"));
    assert.deepEqual(ops.map((op) => op.op), [
      "set_ldp_allocation_ipv4_access_list",
      "set_ldp_allocation_ipv6_access_list",
      "set_ldp_export_ipv4_filter_access_list",
      "set_ldp_export_ipv4_neighbor_access_list",
      "set_ldp_export_ipv6_filter_access_list",
      "set_ldp_export_ipv6_neighbor_access_list",
      "set_ldp_import_ipv4_filter_access_list",
      "set_ldp_import_ipv4_neighbor_access_list",
      "set_ldp_import_ipv6_filter_access_list",
      "set_ldp_import_ipv6_neighbor_access_list",
    ]);
    // And the other way: picking the stored 010 where 10 is set sends 010.
    const picked = filters(fullLdp(), (d) => {
      d.allocation = { ...d.allocation, ipv4: "010" };
    });
    assert.deepEqual(picked, [{ op: "set_ldp_allocation_ipv4_access_list", value: "010" }]);
  });

  it("sends nothing when untouched", () => {
    assert.deepEqual(filters(fullLdp(), () => undefined), []);
  });

  it("deletes each whole section when emptied", () => {
    const ops = filters(fullLdp(), (d) => {
      d.allocation = { ipv4: "", ipv6: "" };
      for (const family of ["ipv4", "ipv6"] as const) {
        d.export[family].explicit_null = false;
        clearFamily(d.export[family]);
        clearFamily(d.import[family]);
      }
    });
    assert.deepEqual(ops, [{ op: "delete_ldp_allocation" }, { op: "delete_ldp_export" }, { op: "delete_ldp_import" }]);
  });

  it("deletes one family when only it is emptied", () => {
    const ops = filters(fullLdp(), (d) => {
      d.allocation.ipv4 = "";
      d.export.ipv6.explicit_null = false;
      clearFamily(d.export.ipv6);
      clearFamily(d.import.ipv4);
    });
    assert.deepEqual(ops, [
      { op: "delete_ldp_allocation_ipv4" },
      { op: "delete_ldp_export_ipv6" },
      { op: "delete_ldp_import_ipv4" },
    ]);
    assert.deepEqual(
      filters(fullLdp(), (d) => {
        d.allocation.ipv6 = "";
        d.export.ipv4.explicit_null = false;
        clearFamily(d.export.ipv4);
        clearFamily(d.import.ipv6);
      }),
      [{ op: "delete_ldp_allocation_ipv6" }, { op: "delete_ldp_export_ipv4" }, { op: "delete_ldp_import_ipv6" }],
    );
  });

  it("keeps explicit-null when both export lists are cleared (#1048)", () => {
    const ops = filters(fullLdp(), (d) => {
      clearFamily(d.export.ipv4);
      clearFamily(d.export.ipv6);
    });
    assert.deepEqual(ops, [{ op: "delete_ldp_export_ipv4_filter" }, { op: "delete_ldp_export_ipv6_filter" }]);
  });

  it("deletes only the one list cleared (#1048)", () => {
    const ops = filters(fullLdp(), (d) => {
      d.export.ipv4.filter_access_list = "";
      d.export.ipv6.neighbor_access_list = "";
      d.import.ipv4.neighbor_access_list = "";
      d.import.ipv6.filter_access_list = "";
    });
    assert.deepEqual(ops, [
      { op: "delete_ldp_export_ipv4_filter_access_list" },
      { op: "delete_ldp_export_ipv6_neighbor_access_list" },
      { op: "delete_ldp_import_ipv4_neighbor_access_list" },
      { op: "delete_ldp_import_ipv6_filter_access_list" },
    ]);
    assert.deepEqual(
      filters(fullLdp(), (d) => {
        d.export.ipv4.neighbor_access_list = "";
        d.export.ipv6.filter_access_list = "";
        d.import.ipv4.filter_access_list = "";
        d.import.ipv6.neighbor_access_list = "";
      }),
      [
        { op: "delete_ldp_export_ipv4_neighbor_access_list" },
        { op: "delete_ldp_export_ipv6_filter_access_list" },
        { op: "delete_ldp_import_ipv4_filter_access_list" },
        { op: "delete_ldp_import_ipv6_neighbor_access_list" },
      ],
    );
  });

  it("turns explicit-null off while the lists stay", () => {
    const ops = filters(fullLdp(), (d) => {
      d.export.ipv4.explicit_null = false;
      d.export.ipv6.explicit_null = false;
    });
    assert.deepEqual(ops, [
      { op: "delete_ldp_export_ipv4_explicit_null" },
      { op: "delete_ldp_export_ipv6_explicit_null" },
    ]);
  });

  it("replaces a list with a set", () => {
    assert.deepEqual(filters(fullLdp(), (d) => (d.import.ipv4.filter_access_list = "99")), [
      { op: "set_ldp_import_ipv4_filter_access_list", value: "99" },
    ]);
  });

  it("checks the access-list range per field", () => {
    const draft = mplsLdpFiltersDraft(emptyLdp());
    draft.export.ipv6.neighbor_access_list = "2700";
    assert.deepEqual(mplsLdpFiltersProblem(emptyLdp(), draft, RANGES), {
      key: "exportIpv6NeighborRange",
      values: { min: 1, max: 2699 },
    });
    draft.export.ipv6.neighbor_access_list = "";
    draft.allocation.ipv4 = "abc";
    assert.equal(mplsLdpFiltersProblem(emptyLdp(), draft, RANGES)?.key, "allocationIpv4Range");
    draft.allocation.ipv4 = "2699";
    assert.equal(mplsLdpFiltersProblem(emptyLdp(), draft, RANGES), null);
  });
});

// ---------------------------------------------------------------------------
// Targeted neighbors
// ---------------------------------------------------------------------------

function targeted(original: MplsLdpConfig, fn: (draft: MplsLdpTargetedDraft) => void): BatchOperation[] {
  const draft = mplsLdpTargetedDraft(original);
  fn(draft);
  return record(mplsLdpTargetedSaveOps(original, normalizeLdpTargetedDraft(draft)));
}

function emptyFamily(d: MplsLdpTargetedDraft["ipv4"]): void {
  d.enable = false;
  d.addresses = [];
  d.hello_holdtime = "";
  d.hello_interval = "";
}

describe("targeted neighbors", () => {
  it("sets both families from nothing", () => {
    const ops = targeted(emptyLdp(), (d) => {
      d.ipv4 = { enable: true, addresses: [" 192.0.2.10 "], hello_holdtime: "45", hello_interval: "15" };
      d.ipv6 = { enable: true, addresses: ["2001:db8::10"], hello_holdtime: "46", hello_interval: "16" };
    });
    assert.deepEqual(ops, [
      { op: "set_ldp_targeted_neighbor_ipv4_enable" },
      { op: "set_ldp_targeted_neighbor_ipv4_address", value: "192.0.2.10" },
      { op: "set_ldp_targeted_neighbor_ipv4_hello_holdtime", value: "45" },
      { op: "set_ldp_targeted_neighbor_ipv4_hello_interval", value: "15" },
      { op: "set_ldp_targeted_neighbor_ipv6_enable" },
      { op: "set_ldp_targeted_neighbor_ipv6_address", value: "2001:db8::10" },
      { op: "set_ldp_targeted_neighbor_ipv6_hello_holdtime", value: "46" },
      { op: "set_ldp_targeted_neighbor_ipv6_hello_interval", value: "16" },
    ]);
  });

  it("diffs addresses by value (IPv6 by its expanded form)", () => {
    const ops = targeted(fullLdp(), (d) => {
      d.ipv4.addresses = ["192.0.2.11", "192.0.2.12"];
      d.ipv6.addresses = ["2001:DB8:0::10", "2001:db8::11"];
    });
    assert.deepEqual(ops, [
      { op: "delete_ldp_targeted_neighbor_ipv4_address", value: "192.0.2.10" },
      { op: "set_ldp_targeted_neighbor_ipv4_address", value: "192.0.2.12" },
      { op: "set_ldp_targeted_neighbor_ipv6_address", value: "2001:db8::11" },
    ]);
  });

  it("deletes cleared leaves", () => {
    const ops = targeted(fullLdp(), (d) => {
      d.ipv4.enable = false;
      d.ipv4.hello_holdtime = "";
      d.ipv4.hello_interval = "";
      d.ipv6.enable = false;
      d.ipv6.hello_holdtime = "";
      d.ipv6.hello_interval = "";
    });
    assert.deepEqual(ops, [
      { op: "delete_ldp_targeted_neighbor_ipv4_enable" },
      { op: "delete_ldp_targeted_neighbor_ipv4_hello_holdtime" },
      { op: "delete_ldp_targeted_neighbor_ipv4_hello_interval" },
      { op: "delete_ldp_targeted_neighbor_ipv6_enable" },
      { op: "delete_ldp_targeted_neighbor_ipv6_hello_holdtime" },
      { op: "delete_ldp_targeted_neighbor_ipv6_hello_interval" },
    ]);
    assert.deepEqual(targeted(fullLdp(), (d) => (d.ipv6.addresses = [])), [
      { op: "delete_ldp_targeted_neighbor_ipv6_address", value: "2001:db8::10" },
    ]);
  });

  it("deletes an emptied family, and the whole node when both are emptied", () => {
    assert.deepEqual(targeted(fullLdp(), (d) => emptyFamily(d.ipv4)), [{ op: "delete_ldp_targeted_neighbor_ipv4" }]);
    assert.deepEqual(targeted(fullLdp(), (d) => emptyFamily(d.ipv6)), [{ op: "delete_ldp_targeted_neighbor_ipv6" }]);
    assert.deepEqual(
      targeted(fullLdp(), (d) => {
        emptyFamily(d.ipv4);
        emptyFamily(d.ipv6);
      }),
      [{ op: "delete_ldp_targeted_neighbor" }],
    );
    assert.deepEqual(targeted(emptyLdp(), () => undefined), []);
  });

  it("checks addresses and timers", () => {
    const ldp = emptyLdp();
    const check = (fn: (d: MplsLdpTargetedDraft) => void) => {
      const draft = mplsLdpTargetedDraft(ldp);
      fn(draft);
      return mplsLdpTargetedProblem(ldp, draft, RANGES);
    };
    assert.equal(check(() => undefined), null);
    assert.deepEqual(check((d) => (d.ipv4.addresses = ["2001:db8::1"])), {
      key: "targetedAddressInvalid",
      values: { family: "IPv4", address: "2001:db8::1" },
    });
    assert.equal(check((d) => (d.ipv6.addresses = ["2001:db8::/64"]))?.key, "targetedAddressInvalid");
    assert.deepEqual(check((d) => (d.ipv6.addresses = ["2001:db8::1", "2001:DB8::1"])), {
      key: "targetedAddressDuplicate",
      values: { family: "IPv6", address: "2001:DB8::1" },
    });
    assert.deepEqual(check((d) => (d.ipv6.hello_interval = "65536")), {
      key: "targetedIntervalRange",
      values: { family: "IPv6", min: 1, max: 65535 },
    });
    assert.equal(check((d) => (d.ipv4.hello_holdtime = "0"))?.key, "targetedHoldtimeRange");
  });
});

// ---------------------------------------------------------------------------
// Whole-feature deletes and the client
// ---------------------------------------------------------------------------

describe("targeted neighbor add boxes", () => {
  const check = (ldp: MplsLdpConfig, drafts: { ipv4: string; ipv6: string }, edit: (draft: MplsLdpTargetedDraft) => void = () => {}) => {
    const draft = mplsLdpTargetedDraft(ldp);
    edit(draft);
    return { draft, ...mplsLdpTargetedTypedCheck(ldp, draft, drafts, RANGES) };
  };
  const ops = (ldp: MplsLdpConfig, submitted: MplsLdpTargetedDraft) =>
    record(mplsLdpTargetedSaveOps(ldp, normalizeLdpTargetedDraft(submitted))).map((op) => op.op);

  it("merges each family's typed address once, trimmed", () => {
    const { draft, submitted } = check(emptyLdp(), { ipv4: " 192.0.2.2 ", ipv6: " 2001:db8::1 " }, (d) => { d.ipv4.addresses = ["192.0.2.1"]; });
    assert.deepEqual(submitted.ipv4.addresses, ["192.0.2.1", "192.0.2.2"]);
    assert.deepEqual(submitted.ipv6.addresses, ["2001:db8::1"]);
    assert.deepEqual(mplsLdpTargetedTypedCheck(emptyLdp(), draft, NO_TARGETED_DRAFTS, RANGES).submitted, draft);
  });

  it("ignores a blank box and an address already listed in another spelling", () => {
    const listed = (d: MplsLdpTargetedDraft) => { d.ipv4.addresses = ["192.0.2.1"]; d.ipv6.addresses = ["2001:db8::1"]; };
    const same = check(emptyLdp(), { ipv4: "192.0.2.1", ipv6: "2001:DB8:0::1" }, listed);
    assert.deepEqual(same.submitted, same.draft);
    assert.equal(same.onSave, null);
    assert.equal(same.shown, null);
    const blank = check(emptyLdp(), { ipv4: "  ", ipv6: "" }, listed);
    assert.deepEqual(blank.submitted, blank.draft);
  });

  it("has a typed-only valid address in what Save sends, so Save is enabled", () => {
    const ldp = emptyLdp();
    const typed = check(ldp, { ipv4: "192.0.2.9", ipv6: "" });
    assert.deepEqual(typed.submitted.ipv4.addresses, ["192.0.2.9"]);
    assert.deepEqual(ops(ldp, typed.submitted), ["set_ldp_targeted_neighbor_ipv4_address"]);
    assert.equal(typed.onSave, null);
    assert.equal(typed.shown, null);
  });

  it("shows nothing for half-typed text, keeps Save enabled and has Save return the problem", () => {
    const ldp = emptyLdp();
    for (const [drafts, family, address] of [[{ ipv4: "192.", ipv6: "" }, "IPv4", "192."], [{ ipv4: "", ipv6: " 2001:db8: " }, "IPv6", "2001:db8:"]] as const) {
      const half = check(ldp, drafts);
      assert.equal(half.shown, null);
      assert.ok(ops(ldp, half.submitted).length > 0);
      assert.deepEqual(half.onSave, { key: "targetedAddressInvalid", values: { family, address } });
    }
  });

  it("shows a problem of the listed values live, typed text or not", () => {
    const ldp = emptyLdp();
    const duplicate = (d: MplsLdpTargetedDraft) => { d.ipv6.addresses = ["2001:db8::1", "2001:DB8:0::1"]; };
    const expected = { key: "targetedAddressDuplicate", values: { family: "IPv6", address: "2001:DB8:0::1" } };
    assert.deepEqual(check(ldp, NO_TARGETED_DRAFTS, duplicate).shown, expected);
    assert.deepEqual(check(ldp, { ipv4: "192.", ipv6: "" }, duplicate).shown, expected);
    const invalid = check(ldp, { ipv4: "192.", ipv6: "" }, (d) => { d.ipv4.addresses = ["2001:db8::1"]; });
    assert.deepEqual(invalid.shown, { key: "targetedAddressInvalid", values: { family: "IPv4", address: "2001:db8::1" } });
    // Typed text that is a listed address adds nothing, so the listed one is still checked.
    assert.deepEqual(check(ldp, { ipv4: " 2001:db8::1 ", ipv6: "" }, (d) => { d.ipv4.addresses = ["2001:db8::1"]; }).shown, invalid.shown);
    // A number out of range next to half-typed text shows too.
    const range = check(ldp, { ipv4: "192.", ipv6: "" }, (d) => { d.ipv4.hello_holdtime = "0"; });
    assert.equal(range.shown?.key, "targetedHoldtimeRange");
  });
});

describe("deletes", () => {
  it("removes LDP and MPLS", () => {
    assert.deepEqual(record(mplsDeleteLdpOps()), [{ op: "delete_ldp" }]);
    assert.deepEqual(record(mplsDeleteOps()), [{ op: "delete_mpls" }]);
  });
});

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("posts the save-ops with the normalized values and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await mplsService.saveLdpNeighbor(
        NEIGHBOR,
        normalizeLdpNeighborDraft({ ...mplsLdpNeighborDraft(NEIGHBOR), password: "p,w", ttl_security: " " }),
      );
      await mplsService.deleteMpls();
      assert.deepEqual(stub.calls, [
        [
          "/vyos/mpls/batch",
          {
            operations: [
              { op: "set_ldp_neighbor_password", value: "192.0.2.2,p,w" },
              { op: "delete_ldp_neighbor_ttl_security", value: "192.0.2.2" },
            ],
          },
        ],
        ["/vyos/mpls/batch", { operations: [{ op: "delete_mpls" }] }],
      ]);
      assert.deepEqual(await mplsService.saveLdpNeighbor(NEIGHBOR, normalizeLdpNeighborDraft(mplsLdpNeighborDraft(NEIGHBOR))), {
        success: true,
      });
      assert.deepEqual(await mplsService.saveLdpFilters(fullLdp(), normalizeLdpFiltersDraft(mplsLdpFiltersDraft(fullLdp()))), {
        success: true,
      });
      assert.equal(stub.calls.length, 2);
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: "LDP router-id is mandatory" });
    try {
      await assert.rejects(mplsService.deleteLdp(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "LDP router-id is mandatory", status: 200, details: { detail: "LDP router-id is mandatory" } });
        return true;
      });
    } finally {
      stub.restore();
    }
    const empty = stubPost({ success: false, error: null });
    try {
      await assert.rejects(mplsService.deleteLdp(), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});

// Runs last: top-level suites run in file order.
describe("op coverage", () => {
  it("emits every reachable builder op from some save or delete above, and nothing unknown", () => {
    const unknown = [...emitted].filter((op) => !ALL_OPS.includes(op));
    const missing = ALL_OPS.filter((op) => !emitted.has(op) && !UNREACHABLE.includes(op));
    assert.deepEqual({ missing, unknown }, { missing: [], unknown: [] });
  });

  it("never emits the unreachable ops", () => {
    const neverEmitted = ALL_OPS.filter((op) => !emitted.has(op));
    assert.deepEqual(neverEmitted.sort(), [...UNREACHABLE].sort());
  });
});
