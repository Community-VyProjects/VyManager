import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  isIpv4MulticastPrefix,
  pimDeleteOps,
  pimGlobalDraft,
  pimGlobalOps,
  pimGlobalProblem,
  pimInterfaceDeleteOps,
  pimInterfaceDeleteProblem,
  pimInterfaceOps,
  pimInterfaceProblem,
  pimJoinsForGroups,
  pimJoinsWithDrafts,
  pimRpGroupsWithDraft,
  pimRange,
  pimRpDeleteOps,
  pimRpOps,
  pimRpProblem,
  pimRpTimerOps,
  pimRpTimerProblem,
  rangeProblem,
  type PimGlobalDraft,
  type PimInterfaceDraft,
} from "./pim-save-ops";
import { apiClient } from "./client";
import { pimService, type PimBatchOperation, type PimCapabilities, type PimConfig, type PimInterface } from "./pim";
import { messageCatalog } from "@/lib/test-messages";

const CAPS: Pick<PimCapabilities, "ranges"> = {
  ranges: {
    timer: { min: 1, max: 65535 },
    packets: { min: 1, max: 255 },
    watermark_warning: { min: 1, max: 65535 },
    dr_priority: { min: 1, max: 4294967295 },
    hello: { min: 1, max: 180 },
    query_interval: { min: 1, max: 1800 },
    query_max_response_time: { min: 10, max: 250 },
    igmp_version: { min: 2, max: 3 },
  },
};

function config(over: Partial<PimConfig> = {}): PimConfig {
  return {
    configured: true,
    ecmp: false,
    ecmp_rebalance: false,
    igmp_watermark_warning: null,
    interfaces: [],
    join_prune_interval: null,
    keep_alive_timer: null,
    no_v6_secondary: false,
    packets: null,
    register_accept_list_prefix_list: null,
    register_suppress_time: null,
    rp: null,
    spt_switchover: null,
    ssm_prefix_list: null,
    ...over,
  };
}

const FILLED = config({
  interfaces: [],
  ecmp: true,
  ecmp_rebalance: true,
  igmp_watermark_warning: 100,
  join_prune_interval: 60,
  keep_alive_timer: 210,
  no_v6_secondary: true,
  packets: 3,
  register_accept_list_prefix_list: "REG",
  register_suppress_time: 60,
  rp: { addresses: [], keep_alive_timer: 180 },
  spt_switchover: { infinity_and_beyond: true, prefix_list: "SPT" },
  ssm_prefix_list: "SSM",
});

function draft(over: Partial<PimGlobalDraft> = {}): PimGlobalDraft {
  return { ...pimGlobalDraft(FILLED), ...over };
}

const IFACE: PimInterface = {
  name: "eth0",
  bfd: true,
  bfd_profile: "fast",
  dr_priority: 5,
  hello: 30,
  no_bsm: true,
  no_unicast_bsm: true,
  passive: true,
  source_address: "192.0.2.1",
  igmp: {
    disabled: true,
    joins: [{ group: "239.1.1.1", source_addresses: ["192.0.2.10", "192.0.2.11"] }],
    query_interval: 125,
    query_max_response_time: 100,
    version: 3,
  },
};

function ifaceDraft(over: Partial<PimInterfaceDraft> = {}): PimInterfaceDraft {
  return {
    name: "eth0",
    bfd: true,
    bfd_profile: "fast",
    dr_priority: "5",
    hello: "30",
    no_bsm: true,
    no_unicast_bsm: true,
    passive: true,
    source_address: "192.0.2.1",
    igmp: {
      disabled: true,
      joins: [{ group: "239.1.1.1", source_addresses: ["192.0.2.10", "192.0.2.11"] }],
      query_interval: "125",
      query_max_response_time: "100",
      version: "3",
    },
    ...over,
  };
}

describe("global settings", () => {
  it("an unchanged form sends nothing", () => {
    assert.deepEqual(pimGlobalOps(FILLED, draft()), []);
    assert.deepEqual(pimGlobalOps(FILLED, draft({ packets: " 3 ", ssm_prefix_list: "SSM " })), []);
    assert.deepEqual(pimGlobalOps(config(), pimGlobalDraft(config())), []);
  });

  it("sets every leaf from an empty config", () => {
    assert.deepEqual(pimGlobalOps(config(), draft()), [
      { op: "set_ecmp" },
      { op: "set_ecmp_rebalance" },
      { op: "set_no_v6_secondary" },
      { op: "set_join_prune_interval", value: "60" },
      { op: "set_keep_alive_timer", value: "210" },
      { op: "set_register_suppress_time", value: "60" },
      { op: "set_packets", value: "3" },
      { op: "set_igmp_watermark_warning", value: "100" },
      { op: "set_register_accept_list_prefix_list", value: "REG" },
      { op: "set_ssm_prefix_list", value: "SSM" },
      { op: "set_spt_switchover_infinity" },
      { op: "set_spt_switchover_infinity_prefix_list", value: "SPT" },
    ]);
  });

  it("a cleared leaf sends its leaf delete", () => {
    const cleared = draft({
      join_prune_interval: "", keep_alive_timer: "", register_suppress_time: "", packets: "",
      igmp_watermark_warning: "", register_accept_list_prefix_list: "", ssm_prefix_list: "", spt_prefix_list: "",
      ecmp_rebalance: false, no_v6_secondary: false,
    });
    assert.deepEqual(pimGlobalOps(FILLED, cleared), [
      { op: "delete_ecmp_rebalance" },
      { op: "delete_no_v6_secondary" },
      { op: "delete_join_prune_interval" },
      { op: "delete_keep_alive_timer" },
      { op: "delete_register_suppress_time" },
      { op: "delete_packets" },
      { op: "delete_igmp_watermark_warning" },
      { op: "delete_register_accept_list_prefix_list" },
      { op: "delete_ssm_prefix_list" },
      { op: "delete_spt_switchover_infinity_prefix_list" },
    ]);
  });

  it("turning ecmp or infinity-and-beyond off deletes the node once, not its child too", () => {
    assert.deepEqual(pimGlobalOps(FILLED, draft({ ecmp: false })), [{ op: "delete_ecmp" }]);
    assert.deepEqual(pimGlobalOps(FILLED, draft({ ecmp: false, ecmp_rebalance: false })), [{ op: "delete_ecmp" }]);
    assert.deepEqual(pimGlobalOps(FILLED, draft({ spt_infinity_and_beyond: false })), [{ op: "delete_spt_switchover" }]);
    // Rebalance left checked with ecmp off is not sent.
    assert.deepEqual(pimGlobalOps(config(), pimGlobalDraft(config({ ecmp_rebalance: true }))), []);
  });

  it("a bare ecmp or infinity-and-beyond only adds its child", () => {
    const bare = config({ ecmp: true, spt_switchover: { infinity_and_beyond: true, prefix_list: null } });
    assert.deepEqual(pimGlobalOps(bare, { ...pimGlobalDraft(bare), ecmp_rebalance: true, spt_prefix_list: "SPT" }), [
      { op: "set_ecmp_rebalance" },
      { op: "set_spt_switchover_infinity_prefix_list", value: "SPT" },
    ]);
  });

  it("checks the served ranges with strict digits", () => {
    assert.equal(pimGlobalProblem(draft(), CAPS), null);
    assert.equal(pimGlobalProblem(draft({ packets: "" }), CAPS), null);
    for (const bad of ["0", "256", "1e1", "3.0", "-1", "3abc", "0x3", "٣", "３"]) {
      assert.deepEqual(pimGlobalProblem(draft({ packets: bad }), CAPS), { problem: "packetsRange", params: { min: 1, max: 255 } }, bad);
    }
    assert.deepEqual(pimGlobalProblem(draft({ keep_alive_timer: "65536" }), CAPS), { problem: "keepAliveRange", params: { min: 1, max: 65535 } });
    assert.deepEqual(pimGlobalProblem(draft({ join_prune_interval: "0" }), CAPS)?.problem, "joinPruneRange");
    assert.deepEqual(pimGlobalProblem(draft({ register_suppress_time: "65536" }), CAPS)?.problem, "registerSuppressRange");
    assert.deepEqual(pimGlobalProblem(draft({ igmp_watermark_warning: "0" }), CAPS)?.problem, "watermarkRange");
  });
});

describe("rp keep-alive timer", () => {
  it("diffs the one leaf", () => {
    assert.deepEqual(pimRpTimerOps(FILLED, "180"), []);
    assert.deepEqual(pimRpTimerOps(FILLED, ""), [{ op: "delete_rp" }], "a timer-only rp node is deleted whole");
    const withRp = config({ rp: { addresses: [{ address: "192.0.2.50", groups: ["224.0.0.0/4"] }], keep_alive_timer: 180 } });
    assert.deepEqual(pimRpTimerOps(withRp, ""), [{ op: "delete_rp_keep_alive_timer" }]);
    assert.deepEqual(pimRpTimerOps(config(), "90"), [{ op: "set_rp_keep_alive_timer", value: "90" }]);
    assert.deepEqual(pimRpTimerProblem("0", CAPS), { problem: "rpKeepAliveRange", params: { min: 1, max: 65535 } });
    assert.equal(pimRpTimerProblem("", CAPS), null);
  });

  it("blocks a keep-alive-timer while no RP address exists", () => {
    const eth0 = config({ interfaces: [IFACE] });
    assert.deepEqual(pimRpTimerProblem("90", CAPS, eth0), { problem: "rpRequired", params: {} });
    assert.deepEqual(pimRpTimerProblem("90", CAPS, { ...eth0, rp: { addresses: [], keep_alive_timer: 90 } }), { problem: "rpRequired", params: {} });
    const withRp = { ...eth0, rp: { addresses: [{ address: "192.0.2.50", groups: ["224.0.0.0/4"] }], keep_alive_timer: null } };
    assert.equal(pimRpTimerProblem("90", CAPS, withRp), null);
    assert.equal(pimRpTimerProblem("", CAPS, eth0), null);
  });
});

describe("interfaces", () => {
  it("creates every leaf and igmp join from scratch", () => {
    assert.deepEqual(pimInterfaceOps(null, ifaceDraft()), [
      { op: "set_interface", value: "eth0" },
      { op: "set_interface_bfd", value: "eth0" },
      { op: "set_interface_bfd_profile", value: "eth0,fast" },
      { op: "set_interface_dr_priority", value: "eth0,5" },
      { op: "set_interface_hello", value: "eth0,30" },
      { op: "set_interface_source_address", value: "eth0,192.0.2.1" },
      { op: "set_interface_no_bsm", value: "eth0" },
      { op: "set_interface_no_unicast_bsm", value: "eth0" },
      { op: "set_interface_passive", value: "eth0" },
      { op: "set_interface_igmp", value: "eth0" },
      { op: "set_interface_igmp_disable", value: "eth0" },
      { op: "set_interface_igmp_query_interval", value: "eth0,125" },
      { op: "set_interface_igmp_query_max_response_time", value: "eth0,100" },
      { op: "set_interface_igmp_version", value: "eth0,3" },
      { op: "set_interface_igmp_join", value: "eth0,239.1.1.1" },
      { op: "set_interface_igmp_join_source", value: "eth0,239.1.1.1,192.0.2.10" },
      { op: "set_interface_igmp_join_source", value: "eth0,239.1.1.1,192.0.2.11" },
    ]);
  });

  it("an unchanged form sends nothing", () => {
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft()), []);
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({ dr_priority: " 5 " })), []);
  });

  it("a cleared leaf sends its leaf delete and never re-creates the interface", () => {
    const igmp = ifaceDraft().igmp!;
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({
      bfd_profile: "", dr_priority: "", hello: "", source_address: "",
      no_bsm: false, no_unicast_bsm: false, passive: false,
      igmp: { ...igmp, disabled: false, query_interval: "", query_max_response_time: "", version: "" },
    })), [
      { op: "delete_interface_bfd_profile", value: "eth0" },
      { op: "delete_interface_dr_priority", value: "eth0" },
      { op: "delete_interface_hello", value: "eth0" },
      { op: "delete_interface_source_address", value: "eth0" },
      { op: "delete_interface_no_bsm", value: "eth0" },
      { op: "delete_interface_no_unicast_bsm", value: "eth0" },
      { op: "delete_interface_passive", value: "eth0" },
      { op: "delete_interface_igmp_disable", value: "eth0" },
      { op: "delete_interface_igmp_query_interval", value: "eth0" },
      { op: "delete_interface_igmp_query_max_response_time", value: "eth0" },
      { op: "delete_interface_igmp_version", value: "eth0" },
    ]);
  });

  it("turning bfd or igmp off deletes that node once", () => {
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({ bfd: false })), [{ op: "delete_interface_bfd", value: "eth0" }]);
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({ igmp: null })), [{ op: "delete_interface_igmp", value: "eth0" }]);
  });

  it("a bare bfd or igmp is kept and only gains its leaves", () => {
    const bare: PimInterface = { ...IFACE, bfd: true, bfd_profile: null, igmp: { disabled: false, joins: [], query_interval: null, query_max_response_time: null, version: null } };
    assert.deepEqual(pimInterfaceOps(bare, ifaceDraft({ igmp: { ...ifaceDraft().igmp!, disabled: false, joins: [], query_interval: "", query_max_response_time: "", version: "2" } })), [
      { op: "set_interface_bfd_profile", value: "eth0,fast" },
      { op: "set_interface_igmp_version", value: "eth0,2" },
    ]);
  });

  it("diffs joins and their sources without deleting and re-creating a kept join", () => {
    const igmp = ifaceDraft().igmp!;
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({
      igmp: {
        ...igmp,
        joins: [
          { group: "239.1.1.1", source_addresses: ["192.0.2.11", "192.0.2.12"] },
          { group: "239.2.2.2", source_addresses: ["192.0.2.20"] },
        ],
      },
    })), [
      { op: "delete_interface_igmp_join_source", value: "eth0,239.1.1.1,192.0.2.10" },
      { op: "set_interface_igmp_join_source", value: "eth0,239.1.1.1,192.0.2.12" },
      { op: "set_interface_igmp_join", value: "eth0,239.2.2.2" },
      { op: "set_interface_igmp_join_source", value: "eth0,239.2.2.2,192.0.2.20" },
    ]);
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({ igmp: { ...igmp, joins: [] } })), [
      { op: "delete_interface_igmp_join", value: "eth0,239.1.1.1" },
    ]);
  });

  it("checks ranges, addresses, join groups and a free interface on Add", () => {
    assert.equal(pimInterfaceProblem(null, ifaceDraft(), CAPS, ["eth1"]), null);
    assert.deepEqual(pimInterfaceProblem(null, ifaceDraft({ name: "" }), CAPS), { problem: "selectInterface", params: {} });
    assert.deepEqual(pimInterfaceProblem(null, ifaceDraft(), CAPS, ["eth0"]), { problem: "interfaceExists", params: {} });
    assert.equal(pimInterfaceProblem(IFACE, ifaceDraft(), CAPS, ["eth0"]), null);
    assert.deepEqual(pimInterfaceProblem(null, ifaceDraft({ dr_priority: "4294967296" }), CAPS),
      { problem: "drPriorityRange", params: { min: 1, max: 4294967295 } });
    assert.deepEqual(pimInterfaceProblem(null, ifaceDraft({ hello: "181" }), CAPS)?.problem, "helloRange");
    assert.deepEqual(pimInterfaceProblem(null, ifaceDraft({ source_address: "192.0.2.256" }), CAPS), { problem: "sourceAddressInvalid", params: {} });
    const igmp = ifaceDraft().igmp!;
    const withIgmp = (over: Partial<typeof igmp>) => ifaceDraft({ igmp: { ...igmp, ...over } });
    assert.deepEqual(pimInterfaceProblem(null, withIgmp({ query_interval: "1801" }), CAPS)?.problem, "queryIntervalRange");
    assert.deepEqual(pimInterfaceProblem(null, withIgmp({ query_max_response_time: "9" }), CAPS)?.problem, "queryMaxResponseRange");
    assert.deepEqual(pimInterfaceProblem(null, withIgmp({ version: "4" }), CAPS)?.problem, "igmpVersionRange");
    assert.deepEqual(pimInterfaceProblem(null, withIgmp({ joins: [{ group: "10.0.0", source_addresses: [] }] }), CAPS)?.problem, "joinGroupInvalid");
    assert.deepEqual(pimInterfaceProblem(null, withIgmp({ joins: [{ group: "224.0.0.5", source_addresses: [] }] }), CAPS)?.problem, "joinGroupReserved");
    // The lab takes a unicast join group.
    assert.equal(pimInterfaceProblem(null, withIgmp({ joins: [{ group: "10.0.0.1", source_addresses: ["192.0.2.1"] }] }), CAPS), null);
    assert.deepEqual(pimInterfaceProblem(null, withIgmp({ joins: [{ group: "239.1.1.1", source_addresses: ["x"] }] }), CAPS)?.problem, "joinSourceInvalid");
    // A disabled IGMP section is not checked.
    assert.equal(pimInterfaceProblem(null, ifaceDraft({ igmp: null }), CAPS), null);
  });

  it("checks every join the chip editors hand over, typed text included", () => {
    const withIgmp = (joins: { group: string; source_addresses: string[] }[]) =>
      ifaceDraft({ igmp: { disabled: false, joins, query_interval: "", query_max_response_time: "", version: "" } });
    // 224.0.0.0/24 is reserved on both labs.
    for (const reserved of ["224.0.0.1", "224.0.0.22", "224.0.0.255"]) {
      assert.deepEqual(pimInterfaceProblem(null, withIgmp([{ group: reserved, source_addresses: [] }]), CAPS), { problem: "joinGroupReserved", params: {} }, reserved);
    }
    assert.equal(pimInterfaceProblem(null, withIgmp([{ group: "224.0.1.1", source_addresses: [] }]), CAPS), null);
    assert.deepEqual(pimInterfaceProblem(null, withIgmp([{ group: "192.0.2.256", source_addresses: [] }]), CAPS), { problem: "joinGroupInvalid", params: {} });
    assert.deepEqual(pimInterfaceProblem(null, withIgmp([{ group: "239.1.1.1", source_addresses: ["192.0.2.01"] }]), CAPS), { problem: "joinSourceInvalid", params: {} });
    assert.deepEqual(
      pimInterfaceProblem(null, withIgmp([{ group: "239.1.1.1", source_addresses: [] }, { group: " 239.1.1.1", source_addresses: [] }]), CAPS),
      { problem: "joinExists", params: {} },
    );
    assert.deepEqual(
      pimInterfaceProblem(null, withIgmp([{ group: "239.1.1.1", source_addresses: ["192.0.2.1", "192.0.2.1 "] }]), CAPS),
      { problem: "joinSourceExists", params: {} },
    );
  });

  it("maps an edited join group list onto the joins, keeping the sources of a kept group", () => {
    const joins = [
      { group: "239.1.1.1", source_addresses: ["192.0.2.1"] },
      { group: "239.2.2.2", source_addresses: [] as string[] },
    ];
    assert.deepEqual(pimJoinsForGroups(joins, ["239.1.1.1", "239.2.2.2"]), joins);
    assert.deepEqual(pimJoinsForGroups(joins, ["239.2.2.2", "239.3.3.3"]), [
      { group: "239.2.2.2", source_addresses: [] },
      { group: "239.3.3.3", source_addresses: [] },
    ]);
    assert.equal(pimJoinsForGroups(joins, ["239.1.1.1"])[0], joins[0]);
    assert.deepEqual(pimJoinsForGroups(joins, []), []);
  });

  it("merges the typed join group and each group's typed source once, trimmed and compared as typed", () => {
    const joins = [{ group: "239.1.1.1", source_addresses: ["192.0.2.1"] }];
    const sourceDraft = (drafts: Record<string, string>) => (group: string) => drafts[group] ?? "";
    assert.deepEqual(pimJoinsWithDrafts(joins, ["239.1.1.1"], " 239.2.2.2 ", sourceDraft({ "239.1.1.1": " 192.0.2.2 ", "239.2.2.2": "192.0.2.3" })), [
      { group: "239.1.1.1", source_addresses: ["192.0.2.1", "192.0.2.2"] },
      { group: "239.2.2.2", source_addresses: ["192.0.2.3"] },
    ]);
    // A blank box, or text that is already listed, adds nothing.
    assert.deepEqual(pimJoinsWithDrafts(joins, ["239.1.1.1"], "  ", sourceDraft({})), joins);
    assert.deepEqual(pimJoinsWithDrafts(joins, ["239.1.1.1"], " 239.1.1.1", sourceDraft({ "239.1.1.1": "192.0.2.1 " })), joins);
    // No compare key: another spelling of a listed group or source is a value of its own.
    assert.deepEqual(pimJoinsWithDrafts(joins, ["239.1.1.1"], "239.1.1.01", sourceDraft({ "239.1.1.1": "192.0.2.01" })), [
      { group: "239.1.1.1", source_addresses: ["192.0.2.1", "192.0.2.01"] },
      { group: "239.1.1.01", source_addresses: [] },
    ]);
    assert.deepEqual(pimRpGroupsWithDraft(["239.0.0.0/8"], "239.00.0.0/8"), ["239.0.0.0/8", "239.00.0.0/8"]);
    const groups = ["239.0.0.0/8"];
    assert.deepEqual(pimRpGroupsWithDraft(groups, " 224.0.0.0/4 "), ["239.0.0.0/8", "224.0.0.0/4"]);
    assert.equal(pimRpGroupsWithDraft(groups, " 239.0.0.0/8 "), groups);
    assert.equal(pimRpGroupsWithDraft(groups, ""), groups);
  });
});

describe("rp addresses", () => {
  const RP = { address: "192.0.2.50", groups: ["224.0.0.0/4"] };

  it("creates the address with every group", () => {
    assert.deepEqual(pimRpOps(null, { address: "192.0.2.50", groups: ["224.0.0.0/4", "239.0.0.0/8"] }), [
      { op: "set_rp_address", value: "192.0.2.50" },
      { op: "set_rp_address_group", value: "192.0.2.50,224.0.0.0/4" },
      { op: "set_rp_address_group", value: "192.0.2.50,239.0.0.0/8" },
    ]);
  });

  const RP2 = { address: "192.0.2.51", groups: ["239.0.0.0/8"] };
  const two = config({ interfaces: [IFACE], rp: { addresses: [RP, RP2], keep_alive_timer: 180 } });
  const last = (timer: number | null) => config({ interfaces: [IFACE], rp: { addresses: [RP], keep_alive_timer: timer } });

  it("removing the last group never deletes the RP or the rp node silently", () => {
    assert.deepEqual(pimRpOps(RP, { ...RP, groups: [] }), []);
  });

  it("the last RP address deletes the whole rp node, with or without a keep-alive-timer", () => {
    // An `rp` node with no address fails the commit; delete_rp also clears the timer.
    assert.deepEqual(pimRpDeleteOps(last(null), "192.0.2.50"), [{ op: "delete_rp" }]);
    assert.deepEqual(pimRpDeleteOps(last(180), "192.0.2.50"), [{ op: "delete_rp" }]);
    assert.deepEqual(pimRpDeleteOps(two, "192.0.2.50"), [{ op: "delete_rp_address", value: "192.0.2.50" }]);
  });

  it("diffs groups without deleting and re-creating the address", () => {
    assert.deepEqual(pimRpOps(RP, { ...RP }), []);
    assert.deepEqual(pimRpOps(RP, { ...RP, groups: ["239.0.0.0/8"] }), [
      { op: "delete_rp_address_group", value: "192.0.2.50,224.0.0.0/4" },
      { op: "set_rp_address_group", value: "192.0.2.50,239.0.0.0/8" },
    ]);
  });

  it("checks address, groups (multicast, no host bits, unique, at least one) and reuse", () => {
    assert.equal(pimRpProblem(null, RP, []), null);
    assert.deepEqual(pimRpProblem(null, { ...RP, address: "192.0.2" }), { problem: "rpAddressInvalid", params: {} });
    assert.deepEqual(pimRpProblem(null, RP, [RP]), { problem: "rpAddressExists", params: {} });
    assert.deepEqual(pimRpProblem(null, { ...RP, groups: [] }), { problem: "groupRequired", params: {} });
    assert.deepEqual(pimRpProblem(null, { ...RP, groups: ["224.0.0.1/4"] }), { problem: "groupInvalid", params: {} });
    // An edit may not remove the last group; the user deletes the RP instead.
    assert.deepEqual(pimRpProblem(RP, { ...RP, groups: [] }), { problem: "groupLast", params: {} });
    assert.deepEqual(pimRpProblem(RP, { ...RP, groups: [" "] }), { problem: "groupLast", params: {} });
    assert.deepEqual(pimRpProblem(null, RP, [], []), { problem: "interfaceRequired", params: {} });
    assert.equal(pimRpProblem(null, RP, [], ["eth0"]), null);
    assert.deepEqual(pimRpProblem(null, { ...RP, groups: ["224.1.1.1/16"] }), { problem: "groupInvalid", params: {} });
    assert.deepEqual(pimRpProblem(null, { ...RP, groups: ["10.0.0.0/8"] }), { problem: "groupInvalid", params: {} });
    assert.deepEqual(pimRpProblem(null, { ...RP, groups: ["224.0.0.0/4", "224.0.0.0/4"] }), { problem: "groupExists", params: {} });
    assert.deepEqual(pimRpProblem(null, { address: "192.0.2.51", groups: ["224.0.0.0/4"] }, [RP]), { problem: "groupUsed", params: {} });
    assert.deepEqual(pimRpProblem(null, { ...RP, groups: ["239.0.0.1/8"] }), { problem: "groupInvalid", params: {} });
  });

  it("tells multicast prefixes apart", () => {
    assert.ok(isIpv4MulticastPrefix("224.0.0.0/4") && isIpv4MulticastPrefix("232.1.1.1/32"));
    assert.ok(!isIpv4MulticastPrefix("0.0.0.0/0") && !isIpv4MulticastPrefix("224.0.0.0/3") && !isIpv4MulticastPrefix("224.0.0.0/04"));
  });
});

describe("no interface", () => {
  const ETH0 = { ...IFACE };
  it("blocks global and rp-timer saves that set something while no interface exists", () => {
    assert.deepEqual(pimGlobalProblem(draft(), CAPS, config()), { problem: "interfaceRequired", params: {} });
    assert.equal(pimGlobalProblem(draft(), CAPS, config({ interfaces: [ETH0] })), null);
    const empty = pimGlobalDraft(config());
    assert.equal(pimGlobalProblem(empty, CAPS, config()), null, "clearing everything is allowed");
    assert.deepEqual(pimRpTimerProblem("90", CAPS, config()), { problem: "interfaceRequired", params: {} });
    assert.equal(pimRpTimerProblem("", CAPS, config()), null);
  });

  it("blocks deleting the last interface while other PIM config remains", () => {
    const withRp = config({ interfaces: [ETH0], rp: { addresses: [{ address: "192.0.2.50", groups: ["224.0.0.0/4"] }], keep_alive_timer: null } });
    assert.deepEqual(pimInterfaceDeleteProblem(withRp, "eth0"), { problem: "lastInterface", params: {} });
    assert.deepEqual(pimInterfaceDeleteProblem(config({ interfaces: [ETH0], packets: 3 }), "eth0"), { problem: "lastInterface", params: {} });
    assert.equal(pimInterfaceDeleteProblem(config({ interfaces: [ETH0, { ...ETH0, name: "eth1" }], packets: 3 }), "eth0"), null);
    assert.equal(pimInterfaceDeleteProblem(config({ interfaces: [ETH0] }), "eth0"), null);
  });

  it("the last interface with nothing else deletes all of protocols pim", () => {
    assert.deepEqual(pimInterfaceDeleteOps(config({ interfaces: [ETH0] }), "eth0"), [{ op: "delete_pim" }]);
    assert.deepEqual(pimInterfaceDeleteOps(config({ interfaces: [ETH0, { ...ETH0, name: "eth1" }] }), "eth0"),
      [{ op: "delete_interface", value: "eth0" }]);
  });
});

describe("whole-object deletes", () => {
  it("names one object each", () => {
    assert.deepEqual(pimDeleteOps.interface(" eth0 "), [{ op: "delete_interface", value: "eth0" }]);
    assert.deepEqual(pimDeleteOps.rpAddress("192.0.2.50"), [{ op: "delete_rp_address", value: "192.0.2.50" }]);
    assert.deepEqual(pimDeleteOps.all(), [{ op: "delete_pim" }]);
    assert.deepEqual(pimDeleteOps.rp(), [{ op: "delete_rp" }]);
  });
});

describe("service", () => {
  function stub() {
    const sent: PimBatchOperation[][] = [];
    const service = Object.create(pimService) as typeof pimService;
    service.batchConfigure = async (ops: PimBatchOperation[]) => {
      if (ops.length) sent.push(ops);
      return { success: true };
    };
    return { service, sent };
  }

  it("an unchanged form sends nothing", async () => {
    const { service, sent } = stub();
    await service.updateGlobalSettings(FILLED, draft());
    await service.updateRpKeepAliveTimer(FILLED, "180");
    await service.updateInterface(IFACE, ifaceDraft());
    await service.updateRpAddress({ address: "192.0.2.50", groups: ["224.0.0.0/4"] }, { address: "192.0.2.50", groups: ["224.0.0.0/4"] });
    assert.deepEqual(sent, []);
  });

  it("sends each save as one batch", async () => {
    const { service, sent } = stub();
    await service.updateGlobalSettings(FILLED, draft({ packets: "", ecmp: false }));
    await service.deleteInterface(config({ interfaces: [IFACE, { ...IFACE, name: "eth1" }] }), "eth0");
    await service.deletePim();
    await service.deleteRpAddress(config({ rp: { addresses: [{ address: "192.0.2.50", groups: ["224.0.0.0/4"] }], keep_alive_timer: 180 } }), "192.0.2.50");
    assert.deepEqual(sent, [
      [{ op: "delete_ecmp" }, { op: "delete_packets" }],
      [{ op: "delete_interface", value: "eth0" }],
      [{ op: "delete_pim" }],
      [{ op: "delete_rp" }],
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
      assert.deepEqual(await pimService.batchConfigure([]), { success: true, data: null });
      assert.equal(posts.length, 0);
      await assert.rejects(pimService.batchConfigure([{ op: "delete_pim" }]), { message: "Commit failed" });
      assert.deepEqual(posts, [["/vyos/pim/batch", { operations: [{ op: "delete_pim" }] }]]);
      error = null;
      await assert.rejects(pimService.batchConfigure([{ op: "delete_pim" }]), { message: "" });
      assert.equal(posts.length, 2, "no config refresh after the batch");
    } finally {
      apiClient.post = original;
    }
  });
});

describe("screens", () => {
  const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
  const read = (file: string) => readFileSync(join(FRONTEND, "src/components/pim", file), "utf8");

  it("the client only posts and does not refresh the config", () => {
    const client = readFileSync(join(FRONTEND, "src/lib/api/pim.ts"), "utf8");
    assert.doesNotMatch(client, /config\/refresh|refreshConfig|version_info|Operation failed/);
  });

  it("dialogs cannot close mid-save and scroll as a whole inside an 85vh frame", () => {
    for (const file of ["PimInterfaceModal.tsx", "PimRpAddressModal.tsx"]) {
      const src = read(file);
      assert.match(src, /onOpenChange=\{handleOpenChange\}/, file);
      assert.match(src, /if \(!next && loading\) return;/, file);
      assert.match(src, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/, file);
      assert.doesNotMatch(src, /ScrollArea|overflow-hidden/, file);
      assert.match(src, /<FormErrorLine message=\{error\} \/>/, file);
      assert.doesNotMatch(src, /AlertCircle/, file);
    }
  });

  it("deletes through the shared page confirm, which stays open with the device error", () => {
    const page = read("PimContent.tsx");
    assert.match(page, /<PageConfirmDialog\n\s*open=\{deleteOpen\}\n\s*onOpenChange=\{setDeleteOpen\}\n\s*action=\{deleteTarget && deleteAction\(deleteTarget\)\}/);
    const action = page.slice(page.indexOf("const deleteAction = "), page.indexOf("// Derived data"));
    assert.match(action, /failedMessage: t\(`deleteModal\.\$\{target\.kind\}\.failed`\),/);
    assert.match(action, /destructive: true,/);
    // The last-interface block throws before the commit, so it shows in the open dialog.
    assert.match(action, /if \(problem\) throw new Error\(problemText\(problem\)\);\n\s*await DELETE_ACTIONS\[target\.kind\]\(target\.name, config\);/);
    // The re-read runs after the dialog closed, so it cannot hold it open.
    assert.match(action, /onSuccess: \(\) => void reload\(\),/);
    assert.doesNotMatch(page, /AlertCircle|setDeleteOpen\(false\)/);
    assert.equal(page.match(/<FormErrorLine/g)?.length, 4);
  });

  it("every write control waits while a commit runs", () => {
    const page = read("PimContent.tsx");
    assert.match(page, /const writeBusy = refreshing \|\| generalSaving \|\| rpTimerSaving;/);
    // header delete, general edit, rp-timer edit, 2 interface adds, 2 rp adds, edit/delete on each table row
    assert.equal(page.match(/disabled=\{writeBusy\}/g)?.length, 11);
    // Every chip editor is disabled with the rest of its form.
    assert.equal(read("PimRpAddressModal.tsx").match(/<MultiValueInput[^>]*disabled=\{loading\}/g)?.length, 1);
    assert.equal(read("PimInterfaceModal.tsx").match(/<MultiValueInput[^>]*disabled=\{igmpOff\}/g)?.length, 2);
    assert.match(read("PimInterfaceModal.tsx"), /const igmpOff = loading \|\| !igmpEnabled;/);
  });

  it("uses the shared pickers and reports a failed picker load unless it is a 403", () => {
    const page = read("PimContent.tsx");
    assert.match(page, /const PICKS = \["prefixLists", "bfdProfiles"\] as const;/);
    assert.match(page, /readPickLists\(PICKS, pickListText\)/);
    assert.equal(page.match(/<NamedListSelect/g)?.length, 3);
    const modal = read("PimInterfaceModal.tsx");
    assert.match(modal, /<NamedListSelect\n\s*id="pim-bfd-profile"/);
    assert.match(modal, /filter=\{\(item\) => isEditMode \|\| !configuredInterfaces\.includes\(item\.name\)\}/);
    assert.doesNotMatch(modal, /showService/);
  });

  it("adds a typed-but-not-added value on save or blocks it", () => {
    const modal = read("PimInterfaceModal.tsx");
    assert.ok(modal.includes("const joins = pimJoinsWithDrafts(igmpJoins, joinGroups, joinGroupDraft, sourceDraft);"));
    assert.ok(modal.includes("values={join.source_addresses}"));
    assert.ok(modal.includes("draft={sourceDraft(join.group)}"));
    assert.ok(read("PimRpAddressModal.tsx").includes("const saved = pimRpGroupsWithDraft(groups, groupDraft);"));
    // A removed join group takes its source add-box text with it, so adding it back starts empty.
    assert.ok(modal.includes("setSourceDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([group]) => groups.includes(group))));"));
    // A join group is free text (`constructor`), so its add-box text is only read as an own key.
    assert.ok(modal.includes('const sourceDraft = (group: string) => (Object.hasOwn(sourceDrafts, group) ? sourceDrafts[group] : "");'));
    assert.doesNotMatch(modal, /sourceDrafts\[join\.group\]/);
    // A list edit clears the last save-check error.
    assert.equal(modal.match(/on(Draft)?Change=\{editList\(/g)?.length, 4);
    assert.equal(read("PimRpAddressModal.tsx").match(/on(Draft)?Change=\{editList\(/g)?.length, 2);
  });

  it("offers the IGMP versions of the served range", () => {
    const modal = read("PimInterfaceModal.tsx");
    assert.match(modal, /const versionRange = pimRange\(capabilities, "igmp_version"\);/);
    assert.match(modal, /<NamedListSelect\n\s*id="igmp-version"\n\s*value=\{igmpVersion\}\n\s*names=\{igmpVersions\}/);
    assert.doesNotMatch(modal, /<SelectItem|NONE_SENTINEL/);
  });

  it("switches to the tab of any problem's field", () => {
    const modal = read("PimInterfaceModal.tsx");
    assert.equal(modal.match(/setActiveTab\(pimProblemTab\(/g)?.length, 1);
    assert.doesNotMatch(modal, /setActiveTab\("igmp"\)/);
    for (const key of ["queryIntervalRange", "queryMaxResponseRange", "igmpVersionRange", "joinGroupInvalid",
      "joinGroupReserved", "joinExists", "joinSourceInvalid", "joinSourceExists"]) {
      assert.match(modal, new RegExp(`"${key}",`), key);
    }
  });

  it("the last RP address delete says it clears the keep-alive timer", () => {
    const page = read("PimContent.tsx");
    // Decided when the dialog opens, so the text does not change while it closes over the re-read config.
    assert.match(page, /const clearsRpTimer = kind === "rpAddress" && config\?\.rp\?\.addresses\.length === 1 && config\.rp\.keep_alive_timer != null;\n\s*setDeleteTarget\(\{ kind, name, clearsRpTimer \}\);/);
    assert.match(page, /target\.clearsRpTimer \? t\("deleteModal\.rpAddress\.descriptionLast"\)/);
  });

  it("the search clear button has an accessible name and RP rows with no group show a dash", () => {
    const page = read("PimContent.tsx");
    assert.match(page, /aria-label=\{tc\("clear"\)\}\n\s*onClick=\{\(\) => setIfaceSearch\(""\)\}/);
    assert.doesNotMatch(page, /allGroups/);
    assert.match(page, /placeholder=\{t\("content\.searchInterfaces"\)\}\n\s*aria-label=\{t\("content\.searchInterfaces"\)\}/);
  });

  it("labels carry no hardcoded ranges; the served ranges are the placeholders", () => {
    for (const locale of ["en", "zh-CN"]) {
      const messages = messageCatalog(locale, "pim");
      for (const key of ["joinPruneInterval", "keepAliveTimer", "registerSuppressTime", "packets", "watermarkWarning", "rpKeepAliveTimer"]) {
        assert.doesNotMatch(messages.content[key], /\d+-\d+/, `${locale} ${key}`);
      }
      assert.equal(messages.validation.timerRange, undefined, locale);
      assert.ok(messages.deleteModal.rpAddress.descriptionLast, locale);
      assert.equal(messages.deleteModal.removing, undefined, locale);
      assert.doesNotMatch(messages.deleteModal.rpAddress.failed, /rp-address/, locale);
      assert.equal(messages.interfaceModal.sourceAddresses, undefined, locale);
      assert.match(messages.interfaceModal.joinSources, /\{group\}/, locale);
    }
  });

  it("offers the whole-protocol delete when PIM is configured", () => {
    const page = read("PimContent.tsx");
    assert.match(page, /config\?\.configured && \(/);
    assert.match(page, /openDelete\("pim", ""\)/);
  });

  it("has no parseInt or English error fallback in the save path", () => {
    for (const file of ["PimContent.tsx", "PimInterfaceModal.tsx", "PimRpAddressModal.tsx"]) {
      const src = read(file);
      assert.doesNotMatch(src, /parseInt|err instanceof Error/, file);
    }
  });
});

describe("shared range check", () => {
  const packets = (value: string) => pimGlobalProblem(draft({ packets: value }), CAPS);
  const problem = { problem: "packetsRange", params: { min: 1, max: 255 } };

  it("takes a blank and both edges of the served range", () => {
    for (const ok of ["", "   ", "1", "255", " 5 ", "007"]) assert.equal(packets(ok), null, ok);
  });

  it("refuses a value outside the range or not a plain whole number", () => {
    for (const bad of ["0", "256", "+5", "-5", "1e3", "1.5", "5 5", "12345678901"]) {
      assert.deepEqual(packets(bad), problem, bad);
    }
  });

  it("reads a number the config returned like the typed text", () => {
    assert.equal(rangeProblem(CAPS, "packets", "packetsRange", 255), null);
    assert.deepEqual(rangeProblem(CAPS, "packets", "packetsRange", 256), problem);
    assert.equal(rangeProblem(CAPS, "packets", "packetsRange", null), null);
    assert.equal(rangeProblem(CAPS, "packets", "packetsRange", undefined), null);
  });

  it("still needs a whole number of at most 10 digits where no range is served", () => {
    const unserved = (value: string) => rangeProblem({ ranges: {} }, "timer", "joinPruneRange", value);
    for (const caps of [null, undefined, {}, { ranges: {} }]) assert.equal(pimRange(caps, "timer"), null);
    assert.deepEqual(pimRange(CAPS, "timer"), { min: 1, max: 65535 });
    for (const ok of ["", " ", "0", "65536", " 7 ", "4294967296", "9999999999"]) assert.equal(unserved(ok), null, ok);
    for (const bad of ["+5", "-1", "1e3", "1.5", "abc", "12345678901"]) {
      assert.deepEqual(unserved(bad), { problem: "joinPruneRange", params: { min: "", max: "" } }, bad);
    }
    assert.equal(rangeProblem(null, "timer", "joinPruneRange", "70000"), null);
  });

  it("is the shared helper, with no private digit check or range type", () => {
    const SRC = fileURLToPath(new URL("../..", import.meta.url));
    const ops = readFileSync(join(SRC, "lib/api/pim-save-ops.ts"), "utf8");
    assert.match(ops, /import \{ ANY_WHOLE, inRange, wholeText, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.doesNotMatch(ops, /\\d\{1,10\}|n < range\.min|n > range\.max|\{ min: number; max: number \}/);
    for (const client of ["pim.ts", "pim6.ts", "openfabric.ts", "nhrp.ts"]) {
      const source = readFileSync(join(SRC, "lib/api", client), "utf8");
      assert.doesNotMatch(source, /\{ min: number; max: number \}|interface \w+Range\b/, client);
      assert.match(source, /import type \{ NumberRange \} from "\.\.\/validators\/number-range";/, client);
    }
  });
});

describe("padded whole numbers", () => {
  const packets = (value: string) => pimGlobalProblem(draft({ packets: value }), CAPS);

  it("sends nothing for a padded number equal to the stored one", () => {
    assert.deepEqual(pimGlobalOps(FILLED, draft({ packets: "003", join_prune_interval: " 0060 " })), []);
    assert.deepEqual(pimRpTimerOps(FILLED, "0180"), []);
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({ dr_priority: "005", hello: "030" })), []);
    const igmp = ifaceDraft().igmp!;
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({
      igmp: { ...igmp, query_interval: "0125", query_max_response_time: "0100", version: "03" },
    })), []);
  });

  it("sends nothing for a plain number against a stored padded one", () => {
    const stored = ifaceDraft({ dr_priority: "005", igmp: { ...ifaceDraft().igmp!, version: "03" } });
    assert.deepEqual(pimInterfaceOps(stored, ifaceDraft()), []);
  });

  it("sends a new padded number without its zeros", () => {
    assert.deepEqual(pimGlobalOps(FILLED, draft({ packets: "007", igmp_watermark_warning: "000" })), [
      { op: "set_packets", value: "7" },
      { op: "set_igmp_watermark_warning", value: "0" },
    ]);
    assert.deepEqual(pimRpTimerOps(FILLED, " 0200 "), [{ op: "set_rp_keep_alive_timer", value: "200" }]);
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({
      hello: "020", igmp: { ...ifaceDraft().igmp!, version: "02" },
    })), [
      { op: "set_interface_hello", value: "eth0,20" },
      { op: "set_interface_igmp_version", value: "eth0,2" },
    ]);
  });

  it("checks the range on the number, whatever its padding", () => {
    assert.equal(packets("0255"), null);
    assert.deepEqual(packets("0256"), { problem: "packetsRange", params: { min: 1, max: 255 } });
    assert.deepEqual(packets("000"), { problem: "packetsRange", params: { min: 1, max: 255 } });
    // Padding is not counted as digits: this is 5, the text the save sends.
    assert.equal(packets("00000000005"), null);
    assert.deepEqual(pimGlobalOps(FILLED, draft({ packets: "00000000005" })), [{ op: "set_packets", value: "5" }]);
    assert.equal(rangeProblem({ ranges: {} }, "timer", "joinPruneRange", "00000000000000000007"), null);
  });

  it("keeps a blank unset and text that is not digits as typed", () => {
    assert.deepEqual(pimGlobalOps(FILLED, draft({ packets: "  " })), [{ op: "delete_packets" }]);
    assert.deepEqual(pimGlobalOps(FILLED, draft({ packets: "+07" })), [{ op: "set_packets", value: "+07" }]);
    assert.deepEqual(packets("+07"), { problem: "packetsRange", params: { min: 1, max: 255 } });
  });

  it("sends a text leaf of digits with a leading zero as typed", () => {
    assert.deepEqual(pimGlobalOps(FILLED, draft({ ssm_prefix_list: "007", register_accept_list_prefix_list: "01" })), [
      { op: "set_register_accept_list_prefix_list", value: "01" },
      { op: "set_ssm_prefix_list", value: "007" },
    ]);
    assert.deepEqual(pimInterfaceOps(IFACE, ifaceDraft({ bfd_profile: "007" })), [
      { op: "set_interface_bfd_profile", value: "eth0,007" },
    ]);
    // A stored text `007` and a typed `7` are two names.
    assert.deepEqual(pimInterfaceOps(ifaceDraft({ bfd_profile: "007" }), ifaceDraft({ bfd_profile: "7" })), [
      { op: "set_interface_bfd_profile", value: "eth0,7" },
    ]);
  });
});
