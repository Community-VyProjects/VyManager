import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BgpNeighborAddressFamilyConfig, BgpNeighborInterface } from "./bgp";
import { neighborSession, peerGroupMembersOf, peerProblem, remoteAsWordProblem, remoteAsWords } from "./bgp-ranges";
import {
  bgpNeighborInterfaceForm,
  bgpNeighborInterfaceFromForm,
  bgpNeighborInterfaceOps,
  bgpNeighborInterfaceProblem,
  bgpPeerAfOps,
  bgpPeerAfProblem,
  BLANK_PEER_AF,
  blankPeerAf,
  bgpDeleteProblem,
  deterministicMedOffProblem,
  type BgpNeighborInterfaceForm,
  bgpNeighborDraft,
  bgpNeighborOps,
  bgpNeighborProblem,
  bgpPeerGroupDeleteProblem,
  bgpPeerGroupDraft,
  bgpPeerGroupOps,
  bgpPeerGroupProblem,
  discardHolders,
} from "./bgp-save-ops";
import { neighbor, NEIGHBOR_FULL, peerGroup, PEER_GROUP_FULL, RANGES } from "./bgp-test-fixtures";
import { MASKED_SECRET } from "../save-ops";

const AFI = "ipv4-unicast";
const IFACE_NONE: BgpNeighborInterface = {
  remote_as: null, peer_group: null, v6only: false, v6only_remote_as: null, v6only_peer_group: null, source_interface: null,
};
const iface = (patch: Partial<BgpNeighborInterface>): BgpNeighborInterface => ({ ...IFACE_NONE, ...patch });
const WORDS = ["external", "internal"];
const CTX = { remoteAsWords: [...WORDS, "auto"], ranges: RANGES, routeReflectorClient: false, systemAs: "65000" };

describe("bgpNeighborInterface", () => {
  it("reads a loaded node into the form and back", () => {
    assert.deepEqual(bgpNeighborInterfaceForm(null), { mode: "none", remoteAs: "", peerGroup: "" });
    assert.deepEqual(bgpNeighborInterfaceForm(iface({ remote_as: "external", peer_group: "PG" })), {
      mode: "standard", remoteAs: "external", peerGroup: "PG",
    });
    assert.deepEqual(bgpNeighborInterfaceForm(iface({ v6only: true, v6only_peer_group: "PG" })), {
      mode: "v6only", remoteAs: "", peerGroup: "PG",
    });
    assert.equal(bgpNeighborInterfaceFromForm({ mode: "none", remoteAs: "1", peerGroup: "" }), null);
    assert.deepEqual(
      bgpNeighborInterfaceFromForm({ mode: "v6only", remoteAs: " internal ", peerGroup: " " }),
      iface({ v6only: true, v6only_remote_as: "internal" }),
    );
  });

  it("writes a new node, trimmed", () => {
    const standard = bgpNeighborInterfaceFromForm({ mode: "standard", remoteAs: " 65001 ", peerGroup: " PG " });
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", null, standard), [
      { op: "set_neighbor_interface_remote_as", value: "eth1,65001" },
      { op: "set_neighbor_interface_peer_group", value: "eth1,PG" },
    ]);
    const v6only = bgpNeighborInterfaceFromForm({ mode: "v6only", remoteAs: "internal", peerGroup: "" });
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", null, v6only), [
      { op: "set_neighbor_interface_v6only_remote_as", value: "eth1,internal" },
    ]);
  });

  it("reads a numeric remote-as as a whole number: padding alone is no change, a new one loses its zeros", () => {
    const typed = (remoteAs: string, mode: "standard" | "v6only" = "standard") =>
      bgpNeighborInterfaceFromForm({ mode, remoteAs, peerGroup: "" });
    assert.deepEqual(typed(" 065001 "), iface({ remote_as: "65001" }));
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", null, typed("065001")), [
      { op: "set_neighbor_interface_remote_as", value: "eth1,65001" },
    ]);
    // Typed padded against stored plain, and stored padded against typed plain, on both modes.
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", iface({ remote_as: "65001" }), typed("065001")), []);
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", iface({ remote_as: "065001" }), typed("65001")), []);
    const v6 = iface({ v6only: true, v6only_remote_as: "065001" });
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", v6, typed("65001", "v6only")), []);
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", v6, typed("0065002", "v6only")), [
      { op: "set_neighbor_interface_v6only_remote_as", value: "eth1,65002" },
    ]);
    // The check reads the number the save sends, whatever its padding.
    const check = (remoteAs: string) => bgpNeighborInterfaceProblem({ mode: "standard", remoteAs, peerGroup: "" }, CTX);
    assert.equal(check("00000065001"), null);
    assert.equal(check("04294967294"), null);
    assert.equal(check("04294967295")?.key, "form.remoteAsInvalid");
    assert.equal(check("000")?.key, "form.remoteAsInvalid");
    // A word is not a number and stays as typed; so does a peer-group name of digits.
    assert.deepEqual(typed(" internal "), iface({ remote_as: "internal" }));
    const group = bgpNeighborInterfaceFromForm({ mode: "standard", remoteAs: "", peerGroup: " 007 " });
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", iface({ peer_group: "7" }), group), [
      { op: "set_neighbor_interface_peer_group", value: "eth1,007" },
    ]);
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", iface({ remote_as: "65001" }), typed("")), [
      { op: "delete_neighbor_interface_remote_as", value: "eth1" },
    ]);
  });

  it("diffs the loaded node leaf by leaf", () => {
    const loaded = iface({ remote_as: "external", peer_group: "PG" });
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", loaded, iface({ remote_as: "external", peer_group: "PG" })), []);
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", loaded, iface({ remote_as: "65001" })), [
      { op: "delete_neighbor_interface_peer_group", value: "eth1" },
      { op: "set_neighbor_interface_remote_as", value: "eth1,65001" },
    ]);
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", loaded, null), [{ op: "delete_neighbor_interface", value: "eth1" }]);
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", null, null), []);
  });

  it("switches between standard and v6only", () => {
    const v6 = iface({ v6only: true, v6only_remote_as: "internal", v6only_peer_group: "PG" });
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", v6, iface({ remote_as: "internal" })), [
      { op: "delete_neighbor_interface_v6only", value: "eth1" },
      { op: "set_neighbor_interface_remote_as", value: "eth1,internal" },
    ]);
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", iface({ remote_as: "internal" }), v6), [
      { op: "delete_neighbor_interface_remote_as", value: "eth1" },
      { op: "set_neighbor_interface_v6only_remote_as", value: "eth1,internal" },
      { op: "set_neighbor_interface_v6only_peer_group", value: "eth1,PG" },
    ]);
    assert.deepEqual(bgpNeighborInterfaceOps("eth1", v6, iface({ v6only: true, v6only_remote_as: "internal" })), [
      { op: "delete_neighbor_interface_v6only_peer_group", value: "eth1" },
    ]);
  });

  it("needs a remote AS or a peer group and checks the remote AS", () => {
    const problem = (form: BgpNeighborInterfaceForm) => bgpNeighborInterfaceProblem(form, CTX)?.key ?? null;
    assert.equal(problem({ mode: "standard", remoteAs: " ", peerGroup: "" }), "neighborModal.interfaceSessionRequired");
    assert.equal(problem({ mode: "standard", remoteAs: "0", peerGroup: "" }), "form.remoteAsInvalid");
    assert.equal(problem({ mode: "v6only", remoteAs: "ebgp", peerGroup: "" }), "form.remoteAsInvalid");
    assert.deepEqual(bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: "4294967295", peerGroup: "" }, CTX), {
      key: "form.remoteAsInvalid",
      values: { min: 1, max: 4294967294 },
      lists: { words: ["external", "internal", "auto"] },
    });
    for (const asn of ["external", "internal", "auto", "4294967294"]) {
      assert.equal(problem({ mode: "standard", remoteAs: asn, peerGroup: "" }), null, asn);
    }
    assert.equal(problem({ mode: "none", remoteAs: "", peerGroup: "" }), null);
  });

  it("offers auto only where the device has it", () => {
    const noAuto = { ...CTX, remoteAsWords: WORDS };
    assert.deepEqual(bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: "auto", peerGroup: "" }, noAuto), {
      key: "form.remoteAsInvalid",
      values: { min: 1, max: 4294967294 },
      lists: { words: WORDS },
    });
    assert.equal(bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: "external", peerGroup: "" }, noAuto), null);
  });

  it("keeps route-reflector-client to iBGP sessions", () => {
    const rr = { ...CTX, routeReflectorClient: true };
    // Lab: `auto` counts as external.
    for (const asn of ["external", "65001", "auto"]) {
      assert.equal(
        bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: asn, peerGroup: "" }, rr)?.key,
        "form.routeReflectorNeedsIbgp",
        asn,
      );
    }
    for (const asn of ["internal", "65000", "065000"]) {
      assert.equal(bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: asn, peerGroup: "" }, rr), null, asn);
    }
  });
});

const af = (patch: Partial<BgpNeighborAddressFamilyConfig>): BgpNeighborAddressFamilyConfig => ({ ...blankPeerAf(), ...patch });

const FULL = af({
  prefix_list_import: "PL-IN",
  filter_list_export: "ASP",
  distribute_list_import: "10",
  weight: 100,
  allowas_in_number: 2,
  as_override: true,
  addpath_tx_all: true,
  addpath_tx_per_as: true,
  attribute_unchanged_as_path: true,
  attribute_unchanged_med: true,
  attribute_unchanged_next_hop: true,
  default_originate: true,
  default_originate_route_map: "DEF",
  disable_send_community_standard: true,
  disable_send_community_extended: true,
  remove_private_as: true,
  remove_private_as_all: true,
  route_server_client: true,
  unsuppress_map: "UNS",
  maximum_prefix: 1000,
  maximum_prefix_out: 50,
  nexthop_self: true,
  nexthop_self_force: true,
  nexthop_local_unchanged: true,
  capability_orf_prefix_list_send: true,
  capability_orf_prefix_list_receive: true,
  conditionally_advertise_advertise_map: "ADV",
  conditionally_advertise_exist_map: "EX",
});

describe("bgpPeerAfOps", () => {
  it("emits the same leaves for a neighbor and a peer-group", () => {
    const neighbor = bgpPeerAfOps("neighbor", "192.0.2.1", "ipv6-unicast", BLANK_PEER_AF, FULL);
    const group = bgpPeerAfOps("peer_group", "PG", "ipv6-unicast", BLANK_PEER_AF, FULL);
    assert.deepEqual(
      group.map((o) => ({ op: o.op.replace("_peer_group_af_", "_neighbor_af_"), value: o.value?.replace(/^PG,/, "192.0.2.1,") })),
      neighbor,
    );
    assert.equal(group.length, 28);
    assert.ok(group.every((o) => o.op.startsWith("set_peer_group_af_")));
  });

  it("clears a parent with its sub-option once", () => {
    const cleared = bgpPeerAfOps("peer_group", "PG", "ipv6-unicast", FULL, BLANK_PEER_AF).map((o) => o.op);
    assert.ok(cleared.every((op) => op.startsWith("delete_peer_group_af_")));
    for (const op of ["nexthop_self", "default_originate", "remove_private_as", "capability", "conditionally_advertise", "nexthop_local"]) {
      assert.ok(cleared.includes(`delete_peer_group_af_${op}`), op);
    }
    for (const op of [
      "nexthop_self_force", "default_originate_route_map", "remove_private_as_all", "conditionally_advertise_exist_map",
      "capability_orf", "soft_reconfiguration_inbound", "nexthop_local_unchanged",
    ]) {
      assert.ok(!cleared.includes(`delete_peer_group_af_${op}`), op);
    }
  });

  it("diffs ORF per direction and drops `capability` (all it holds is orf) with both", () => {
    const both = af({ capability_orf_prefix_list_send: true, capability_orf_prefix_list_receive: true });
    assert.deepEqual(bgpPeerAfOps("neighbor", "n", AFI, both, af({ capability_orf_prefix_list_send: true })), [
      { op: "delete_neighbor_af_capability_orf_prefix_list_receive", value: "n,ipv4-unicast" },
    ]);
    assert.deepEqual(bgpPeerAfOps("neighbor", "n", AFI, both, BLANK_PEER_AF), [
      { op: "delete_neighbor_af_capability", value: "n,ipv4-unicast" },
    ]);
  });

  it("clears soft-reconfiguration inbound and nexthop-local unchanged with their parent (lab: the leaf delete leaves it bare)", () => {
    const set = af({ soft_reconfiguration_inbound: true, nexthop_local_unchanged: true });
    assert.deepEqual(bgpPeerAfOps("neighbor", "n", "ipv6-unicast", BLANK_PEER_AF, set), [
      { op: "set_neighbor_af_soft_reconfiguration_inbound", value: "n,ipv6-unicast" },
      { op: "set_neighbor_af_nexthop_local_unchanged", value: "n,ipv6-unicast" },
    ]);
    for (const kind of ["neighbor", "peer_group"] as const) {
      assert.deepEqual(bgpPeerAfOps(kind, "n", "ipv6-unicast", set, BLANK_PEER_AF), [
        { op: `delete_${kind}_af_soft_reconfiguration`, value: "n,ipv6-unicast" },
        { op: `delete_${kind}_af_nexthop_local`, value: "n,ipv6-unicast" },
      ]);
    }
  });

  it("swaps the conditional-advertisement condition leaf by leaf", () => {
    const exist = af({ conditionally_advertise_advertise_map: "ADV", conditionally_advertise_exist_map: "EX" });
    const nonExist = af({ conditionally_advertise_advertise_map: "ADV", conditionally_advertise_non_exist_map: "NX" });
    assert.deepEqual(bgpPeerAfOps("peer_group", "PG", AFI, exist, nonExist), [
      { op: "delete_peer_group_af_conditionally_advertise_exist_map", value: "PG,ipv4-unicast" },
      { op: "set_peer_group_af_conditionally_advertise_non_exist_map", value: "PG,ipv4-unicast,NX" },
    ]);
    assert.deepEqual(bgpPeerAfOps("peer_group", "PG", AFI, exist, af({ ...exist, conditionally_advertise_advertise_map: "ADV2" })), [
      { op: "set_peer_group_af_conditionally_advertise_advertise_map", value: "PG,ipv4-unicast,ADV2" },
    ]);
    assert.deepEqual(bgpPeerAfOps("peer_group", "PG", AFI, exist, exist), []);
  });
});

describe("bgpPeerAfProblem", () => {
  const ok = { deterministicMed: true, ranges: RANGES };

  it("needs an advertise map and exactly one condition", () => {
    const problem = (patch: Partial<BgpNeighborAddressFamilyConfig>) => bgpPeerAfProblem({ [AFI]: af(patch) }, ok)?.key ?? null;
    assert.equal(problem({ conditionally_advertise_exist_map: "EX" }), "form.conditionalAdvertiseNeedsAdvertiseMap");
    assert.equal(problem({ conditionally_advertise_advertise_map: "ADV" }), "form.conditionalAdvertiseNeedsOneCondition");
    assert.equal(problem({
      conditionally_advertise_advertise_map: "ADV",
      conditionally_advertise_exist_map: "EX",
      conditionally_advertise_non_exist_map: "NX",
    }), "form.conditionalAdvertiseNeedsOneCondition");
    assert.equal(problem({ conditionally_advertise_advertise_map: "ADV", conditionally_advertise_non_exist_map: "NX" }), null);
  });

  it("refuses a prefix list and a distribute list in the same direction", () => {
    for (const direction of ["import", "export"] as const) {
      assert.deepEqual(
        bgpPeerAfProblem({ [AFI]: af({ [`prefix_list_${direction}`]: "PL", [`distribute_list_${direction}`]: "10" }) }, ok),
        { key: "form.prefixListWithDistributeList", values: { afi: AFI, direction } },
      );
    }
    // Lab: crossed directions and distribute-list both ways commit.
    assert.equal(bgpPeerAfProblem({ [AFI]: af({ prefix_list_import: "PL", distribute_list_export: "10" }) }, ok), null);
    assert.equal(bgpPeerAfProblem({ [AFI]: af({ prefix_list_export: "PL", distribute_list_import: "10" }) }, ok), null);
    assert.equal(bgpPeerAfProblem({ [AFI]: af({ distribute_list_import: "10", distribute_list_export: "20" }) }, ok), null);
    assert.equal(bgpPeerAfProblem({ [AFI]: af({ prefix_list_import: " ", distribute_list_import: "10" }) }, ok), null);
  });

  it("needs deterministic-med for addpath-tx-per-as", () => {
    const perAs = { [AFI]: af({ addpath_tx_per_as: true }) };
    assert.deepEqual(bgpPeerAfProblem(perAs, { deterministicMed: false, ranges: RANGES }), {
      key: "form.addpathPerAsNeedsDeterministicMed",
      values: { afi: AFI },
    });
    assert.equal(bgpPeerAfProblem(perAs, ok), null);
  });

  it("checks the counts against their ranges", () => {
    assert.deepEqual(bgpPeerAfProblem({ [AFI]: af({ maximum_prefix_out: 0 }) }, ok), {
      key: "form.afRangeInvalid",
      values: { afi: AFI, min: 1, max: 4294967295 },
      fieldKey: "neighborModal.maximumPrefixOut",
    });
    assert.equal(bgpPeerAfProblem({ [AFI]: af({ weight: 65535, allowas_in_number: 10, maximum_prefix: 1 }) }, ok), null);
    assert.equal(bgpPeerAfProblem({ [AFI]: af({ allowas_in_number: 11 }) }, ok)?.fieldKey, "neighborModal.allowasIn");
  });
});

describe("bgpDeleteProblem", () => {
  it("names the VRFs whose BGP keeps the global instance", () => {
    assert.deepEqual(bgpDeleteProblem(["T-V", "T-W"], false), {
      key: "content.deleteBgp.dependentVrfs",
      lists: { vrfs: ["T-V", "T-W"] },
    });
    assert.equal(bgpDeleteProblem([], false), null);
    assert.equal(bgpDeleteProblem(undefined, false), null);
  });

  it("never blocks the VRF-scoped delete", () => {
    assert.equal(bgpDeleteProblem(["T-V"], true), null);
  });
});

describe("deterministicMedOffProblem", () => {
  const perAs = { "ipv4-unicast": af({ addpath_tx_per_as: true }) };
  const plain = { "ipv4-unicast": af({}) };
  const config = {
    neighbors: [
      { address: "192.0.2.1", address_families: perAs },
      { address: "192.0.2.2", address_families: plain },
    ],
    peer_groups: [
      { name: "PG", address_families: { "ipv6-unicast": af({}), "ipv4-unicast": af({ addpath_tx_per_as: true }) } },
      { name: "QG", address_families: {} },
    ],
  } as unknown as Parameters<typeof deterministicMedOffProblem>[0];

  it("names every neighbor and peer-group that uses addpath-tx-per-as", () => {
    assert.deepEqual(deterministicMedOffProblem(config, true, false), {
      key: "content.params.deterministicMedInUse",
      lists: { peers: ["192.0.2.1", "PG"] },
    });
  });

  it("only blocks turning it off", () => {
    assert.equal(deterministicMedOffProblem(config, true, true), null);
    assert.equal(deterministicMedOffProblem(config, false, false), null);
    assert.equal(deterministicMedOffProblem(config, false, true), null);
    const unused = { neighbors: [], peer_groups: [] } as unknown as Parameters<typeof deterministicMedOffProblem>[0];
    assert.equal(deterministicMedOffProblem(unused, true, false), null);
  });
});

describe("bgpPeerAfOps groups (lab: the last leaf delete leaves the bare parent)", () => {
  const groups = [
    ["prefix_list", { prefix_list_import: "PI", prefix_list_export: "PE" }],
    ["filter_list", { filter_list_import: "FI", filter_list_export: "FE" }],
    ["distribute_list", { distribute_list_import: "1", distribute_list_export: "2" }],
    ["route_map", { route_map_import: "RI", route_map_export: "RE" }],
    ["attribute_unchanged", { attribute_unchanged_as_path: true, attribute_unchanged_med: true, attribute_unchanged_next_hop: true }],
    ["disable_send_community", { disable_send_community_standard: true, disable_send_community_extended: true }],
  ] as const;

  for (const [parent, leaves] of groups) {
    it(`${parent}: the last leaf out deletes the parent, one leaf out deletes the leaf`, () => {
      const full = af(leaves);
      for (const kind of ["neighbor", "peer_group"] as const) {
        assert.deepEqual(bgpPeerAfOps(kind, "X", AFI, full, BLANK_PEER_AF), [{ op: `delete_${kind}_af_${parent}`, value: "X,ipv4-unicast" }]);
        const [first, ...rest] = Object.keys(leaves) as (keyof BgpNeighborAddressFamilyConfig)[];
        const one = af(Object.fromEntries([[first, (leaves as Record<string, unknown>)[first]]]));
        // Only one leaf loaded: clearing it still removes the parent.
        assert.deepEqual(bgpPeerAfOps(kind, "X", AFI, one, BLANK_PEER_AF), [{ op: `delete_${kind}_af_${parent}`, value: "X,ipv4-unicast" }]);
        // Clearing one of several keeps the parent.
        const kept = af({ ...leaves, [first]: typeof full[first] === "boolean" ? false : null });
        assert.deepEqual(bgpPeerAfOps(kind, "X", AFI, full, kept), [{ op: `delete_${kind}_af_${first}`, value: "X,ipv4-unicast" }]);
        assert.ok(rest.length > 0);
      }
    });
  }
});

describe("bgpNeighborInterfaceProblem local-as", () => {
  const ctx = { ...CTX, localAs: "65100" };
  it("refuses a local-as equal to the interface remote-as", () => {
    assert.equal(bgpNeighborInterfaceProblem({ mode: "v6only", remoteAs: "65100", peerGroup: "" }, ctx)?.key, "form.localAsIsRemoteAs");
  });
  it("refuses local-as only against a numeric remote-as equal to the system AS (lab)", () => {
    for (const asn of ["65000", "065000"]) {
      assert.equal(bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: asn, peerGroup: "" }, ctx)?.key, "form.localAsNeedsEbgp", asn);
    }
  });
  it("refuses a local-as equal to the system AS (lab: Cannot have local-as same as system-as number)", () => {
    for (const localAs of ["65000", "065000"]) {
      assert.equal(
        bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: "external", peerGroup: "" }, { ...ctx, localAs })?.key,
        "form.localAsIsSystemAs",
        localAs,
      );
    }
  });
  it("allows local-as on an internal or eBGP session, auto counting as eBGP (lab: internal commits)", () => {
    for (const asn of ["internal", "external", "65001", "auto"]) {
      assert.equal(bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: asn, peerGroup: "" }, ctx), null, asn);
    }
    const ebgpGroup = { ...ctx, peerGroupRemoteAs: { PG: "65001" } };
    assert.equal(bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: "", peerGroup: "PG" }, ebgpGroup), null);
  });
});

describe("bgpNeighborInterfaceProblem against the session's peer group", () => {
  const groups = { PG: "65001", IBGP: "internal", BARE: null, AUTO: "auto" };
  const ctx = { ...CTX, peerGroupRemoteAs: groups };
  const key = (form: BgpNeighborInterfaceForm, extra: Partial<typeof ctx & { memberRemoteAs: (string | null)[]; localAs: string }> = {}) =>
    bgpNeighborInterfaceProblem(form, { ...ctx, ...extra })?.key ?? null;

  it("refuses an own remote-as on top of the peer group's (lab: cannot override remote-as of peer-group)", () => {
    assert.equal(key({ mode: "standard", remoteAs: "65002", peerGroup: "PG" }), "form.remoteAsOverridesPeerGroup");
    assert.equal(key({ mode: "v6only", remoteAs: "external", peerGroup: "IBGP" }), "form.remoteAsOverridesPeerGroup");
    assert.equal(key({ mode: "v6only", remoteAs: "external", peerGroup: "BARE" }), null);
  });

  it("needs a remote-as from the session or its peer group", () => {
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "BARE" }), "form.remoteAsRequired");
    assert.equal(key({ mode: "v6only", remoteAs: "", peerGroup: "UNKNOWN" }), "form.remoteAsRequired");
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "PG" }), null);
  });

  it("reads local-as and route-reflector-client against the inherited remote-as", () => {
    // Lab: local-as with an inherited `internal` commits; a numeric system AS does not.
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "IBGP" }, { localAs: "65100" }), null);
    assert.equal(
      bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: "", peerGroup: "SYS" }, { ...ctx, peerGroupRemoteAs: { SYS: "65000" }, localAs: "65100" })?.key,
      "form.localAsNeedsEbgp",
    );
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "PG" }, { localAs: "65100" }), null);
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "PG" }, { routeReflectorClient: true }), "form.routeReflectorNeedsIbgp");
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "IBGP" }, { routeReflectorClient: true }), null);
    // Lab: `auto` counts as external — route-reflector-client is refused, local-as is not.
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "AUTO" }, { routeReflectorClient: true }), "form.routeReflectorNeedsIbgp");
    assert.equal(key({ mode: "v6only", remoteAs: "auto", peerGroup: "" }, { routeReflectorClient: true }), "form.routeReflectorNeedsIbgp");
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "AUTO" }, { localAs: "65100" }), null);
  });

  it("refuses a local-as equal to the remote-as the session inherits", () => {
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "PG" }, { localAs: "65001" }), "form.localAsIsRemoteAs");
    assert.equal(key({ mode: "v6only", remoteAs: "", peerGroup: "PG" }, { localAs: "065001" }), "form.localAsIsRemoteAs");
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "PG" }, { localAs: "65100" }), null);
    // An inherited `auto` does not hide a local-as equal to the system AS.
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "AUTO" }, { localAs: "65000" }), "form.localAsIsSystemAs");
  });

  it("keeps the peer group all internal or all external", () => {
    assert.equal(key({ mode: "standard", remoteAs: "external", peerGroup: "BARE" }, { memberRemoteAs: ["internal"] }), "form.peerGroupMixed");
    assert.equal(key({ mode: "standard", remoteAs: "65000", peerGroup: "BARE" }, { memberRemoteAs: ["65002"] }), "form.peerGroupMixed");
    assert.equal(key({ mode: "standard", remoteAs: "", peerGroup: "IBGP" }, { memberRemoteAs: ["external"] }), "form.peerGroupMixed");
    // Lab: `auto` counts as external — internal + auto is refused, external + auto commits.
    assert.equal(key({ mode: "standard", remoteAs: "internal", peerGroup: "BARE" }, { memberRemoteAs: ["auto"] }), "form.peerGroupMixed");
    assert.equal(key({ mode: "standard", remoteAs: "auto", peerGroup: "BARE" }, { memberRemoteAs: ["internal"] }), "form.peerGroupMixed");
    assert.equal(key({ mode: "standard", remoteAs: "external", peerGroup: "BARE" }, { memberRemoteAs: ["auto"] }), null);
    assert.equal(key({ mode: "standard", remoteAs: "auto", peerGroup: "BARE" }, { memberRemoteAs: ["65009"] }), null);
    assert.equal(key({ mode: "standard", remoteAs: "external", peerGroup: "BARE" }, { memberRemoteAs: ["65009", null] }), null);
  });
});

describe("interface neighbors in a peer group", () => {
  const plain = { address: "192.0.2.1", remote_as: null, peer_group: "PG", local_as: { asn: null }, interface: null };
  const viaIface = {
    address: "eth1", remote_as: null, peer_group: null, local_as: { asn: null },
    interface: iface({ remote_as: "external", peer_group: "PG" }),
  };
  const viaV6 = {
    address: "eth2", remote_as: null, peer_group: null, local_as: { asn: null },
    interface: iface({ v6only: true, v6only_peer_group: "PG" }),
  };

  it("reads the session from the interface node", () => {
    assert.deepEqual(neighborSession(viaIface), { remoteAs: "external", peerGroup: "PG", viaInterface: true });
    assert.deepEqual(neighborSession(viaV6), { remoteAs: null, peerGroup: "PG", viaInterface: true });
    assert.deepEqual(neighborSession(plain), { remoteAs: null, peerGroup: "PG", viaInterface: false });
  });

  it("counts members that join through interface [v6only] peer-group", () => {
    assert.deepEqual(peerGroupMembersOf([plain, viaIface, viaV6]), {
      PG: [
        { address: "192.0.2.1", remoteAs: null, localAs: null },
        { address: "eth1", remoteAs: "external", localAs: null, viaInterface: true },
        { address: "eth2", remoteAs: null, localAs: null, viaInterface: true },
      ],
    });
  });

  const base = {
    localAs: "", systemAs: "65000", ebgpMultihop: "", ttlSecurityHops: "", overrideCapability: false,
    password: "", routeReflectorClient: false,
  };
  it("applies the peer-group member rules to interface members", () => {
    const members = peerGroupMembersOf([viaIface]).PG;
    assert.equal(peerProblem({ ...base, remoteAs: "65001", members }), "memberOverridesRemoteAs");
    const bare = peerGroupMembersOf([viaV6]).PG;
    assert.equal(peerProblem({ ...base, remoteAs: "", members: bare }), "memberNeedsRemoteAs");
    assert.equal(peerProblem({ ...base, remoteAs: "65001", members: bare }), null);
  });
});

describe("remote-as words", () => {
  it("offers auto only where the device has it", () => {
    assert.deepEqual(remoteAsWords(WORDS, true), ["external", "internal", "auto"]);
    assert.deepEqual(remoteAsWords(WORDS, false), WORDS);
    assert.deepEqual(remoteAsWords(undefined, false), []);
    assert.equal(remoteAsWordProblem("auto", remoteAsWords(WORDS, true)), null);
    assert.equal(remoteAsWordProblem("auto", WORDS), "remoteAsInvalid");
    assert.equal(remoteAsWordProblem("ebgp", remoteAsWords(WORDS, true)), "remoteAsInvalid");
    for (const ok of ["", " external ", "internal", "65001"]) assert.equal(remoteAsWordProblem(ok, WORDS), null, ok);
  });
});

describe("bgpNeighborOps and bgpPeerGroupOps", () => {
  const edit = (stored: Parameters<typeof neighbor>[0], next: Parameters<typeof neighbor>[0]) =>
    bgpNeighborOps(neighbor(stored), bgpNeighborDraft(neighbor({ ...stored, ...next })));
  const editGroup = (stored: Parameters<typeof peerGroup>[0], next: Parameters<typeof peerGroup>[0]) =>
    bgpPeerGroupOps(peerGroup(stored), bgpPeerGroupDraft(peerGroup({ ...stored, ...next })));
  const noAs = { asn: null, no_prepend: false, no_prepend_replace_as: false };

  it("creates against nothing and sends nothing for an unchanged edit", () => {
    assert.deepEqual(bgpNeighborOps(null, bgpNeighborDraft(neighbor())), [
      { op: "set_neighbor", value: "192.0.2.1" },
      { op: "set_neighbor_remote_as", value: "192.0.2.1,65002" },
    ]);
    assert.deepEqual(bgpPeerGroupOps(null, bgpPeerGroupDraft(peerGroup({ remote_as: null }))), [{ op: "set_peer_group", value: "PG" }]);
    assert.deepEqual(bgpNeighborOps(NEIGHBOR_FULL, bgpNeighborDraft(NEIGHBOR_FULL)), []);
    assert.deepEqual(bgpPeerGroupOps(PEER_GROUP_FULL, bgpPeerGroupDraft(PEER_GROUP_FULL)), []);
  });

  it("reads numbers as whole numbers: padding alone is no change, a new one loses its zeros (#2216)", () => {
    const draft = bgpNeighborDraft(neighbor({ port: 179 }));
    assert.deepEqual(bgpNeighborOps(neighbor({ port: 179 }), { ...draft, remote_as: " 065002 ", port: "0179" }), []);
    assert.deepEqual(bgpNeighborOps(neighbor(), { ...draft, remote_as: "065003", port: "0180", local_as: "065010" }), [
      { op: "set_neighbor_remote_as", value: "192.0.2.1,65003" },
      { op: "set_neighbor_port", value: "192.0.2.1,180" },
      { op: "set_neighbor_local_as", value: "192.0.2.1,65010" },
    ]);
    // A keyword stays as typed.
    assert.deepEqual(bgpNeighborOps(neighbor(), { ...bgpNeighborDraft(neighbor()), remote_as: "external" }), [
      { op: "set_neighbor_remote_as", value: "192.0.2.1,external" },
    ]);
  });

  it("steps the local-as mode without replacing the tag, and replaces it for a new number (#1300)", () => {
    const plain = { asn: "65010", no_prepend: false, no_prepend_replace_as: false };
    const noPrepend = { asn: "65010", no_prepend: true, no_prepend_replace_as: false };
    const replaceAs = { asn: "65010", no_prepend: true, no_prepend_replace_as: true };
    const steps = (was: typeof plain, now: typeof plain) => edit({ local_as: was }, { local_as: now });
    assert.deepEqual(steps(plain, noPrepend), [{ op: "set_neighbor_local_as_no_prepend", value: "192.0.2.1,65010" }]);
    assert.deepEqual(steps(plain, replaceAs), [{ op: "set_neighbor_local_as_no_prepend_replace_as", value: "192.0.2.1,65010" }]);
    assert.deepEqual(steps(noPrepend, replaceAs), [{ op: "set_neighbor_local_as_no_prepend_replace_as", value: "192.0.2.1,65010" }]);
    assert.deepEqual(steps(replaceAs, noPrepend), [{ op: "delete_neighbor_local_as_no_prepend_replace_as", value: "192.0.2.1,65010" }]);
    assert.deepEqual(steps(replaceAs, plain), [{ op: "delete_neighbor_local_as_no_prepend", value: "192.0.2.1,65010" }]);
    assert.deepEqual(steps(noPrepend, plain), [{ op: "delete_neighbor_local_as_no_prepend", value: "192.0.2.1,65010" }]);
    assert.deepEqual(steps(replaceAs, noAs), [{ op: "delete_neighbor_local_as", value: "192.0.2.1" }]);
    // One local-as per peer: a new number is the delete and the new sets in one batch.
    assert.deepEqual(editGroup({ local_as: plain }, { local_as: { ...replaceAs, asn: "65011" } }), [
      { op: "delete_peer_group_local_as", value: "PG" },
      { op: "set_peer_group_local_as", value: "PG,65011" },
      { op: "set_peer_group_local_as_no_prepend_replace_as", value: "PG,65011" },
    ]);
    // A stored tag keeps its stored spelling in a child op.
    assert.deepEqual(steps({ ...plain, asn: "065010" }, { ...noPrepend, asn: "065010" }), [
      { op: "set_neighbor_local_as_no_prepend", value: "192.0.2.1,065010" },
    ]);
  });

  it("replaces the role in one batch and steps strict (#1511)", () => {
    assert.deepEqual(edit({}, { local_role: "customer", local_role_strict: true }), [
      { op: "set_neighbor_local_role", value: "192.0.2.1,customer" },
      { op: "set_neighbor_local_role_strict", value: "192.0.2.1,customer" },
    ]);
    assert.deepEqual(edit({ local_role: "customer" }, { local_role: "peer" }), [
      { op: "delete_neighbor_local_role", value: "192.0.2.1" },
      { op: "set_neighbor_local_role", value: "192.0.2.1,peer" },
    ]);
    assert.deepEqual(editGroup({ local_role: "customer" }, { local_role_strict: true }), [
      { op: "set_peer_group_local_role_strict", value: "PG,customer" },
    ]);
    // Strict has no delete of its own: the tag is replaced.
    assert.deepEqual(editGroup({ local_role: "customer", local_role_strict: true }, { local_role_strict: false }), [
      { op: "delete_peer_group_local_role", value: "PG" },
      { op: "set_peer_group_local_role", value: "PG,customer" },
    ]);
    assert.deepEqual(edit({ local_role: "customer", local_role_strict: true }, { local_role: null }), [
      { op: "delete_neighbor_local_role", value: "192.0.2.1" },
    ]);
  });

  it("clears treat-as-withdraw with the parent, or the leaf alone beside discard values (#1952)", () => {
    const set = { configured: true, discard: [], treat_as_withdraw: 20 };
    const none = { configured: false, discard: [], treat_as_withdraw: null };
    assert.deepEqual(edit({}, { path_attribute: set }), [{ op: "set_neighbor_path_attribute_treat_as_withdraw", value: "192.0.2.1,20" }]);
    assert.deepEqual(edit({ path_attribute: set }, { path_attribute: { ...set, treat_as_withdraw: 21 } }), [
      { op: "set_neighbor_path_attribute_treat_as_withdraw", value: "192.0.2.1,21" },
    ]);
    assert.deepEqual(edit({ path_attribute: set }, { path_attribute: none }), [{ op: "delete_neighbor_path_attribute", value: "192.0.2.1" }]);
    // A loaded bare parent is cleaned by the next save.
    const bare = { configured: true, discard: [], treat_as_withdraw: null };
    assert.deepEqual(bgpPeerGroupOps(peerGroup({ path_attribute: bare }), bgpPeerGroupDraft(peerGroup())), [
      { op: "delete_peer_group_path_attribute", value: "PG" },
    ]);
    const discarding = { configured: true, discard: [5, 6], treat_as_withdraw: 20 };
    const cleared = bgpNeighborOps(neighbor({ path_attribute: discarding }), {
      ...bgpNeighborDraft(neighbor({ path_attribute: discarding })),
      treat_as_withdraw: "",
    });
    assert.deepEqual(cleared, [{ op: "delete_neighbor_path_attribute_treat_as_withdraw", value: "192.0.2.1" }]);
    // Discard values alone: no save touches the node.
    const onlyDiscard = { configured: true, discard: [5], treat_as_withdraw: null };
    assert.deepEqual(bgpNeighborOps(neighbor({ path_attribute: onlyDiscard }), bgpNeighborDraft(neighbor({ path_attribute: onlyDiscard }))), []);
  });

  it("sets source-interface on an address neighbor and clears it with the interface node", () => {
    const sourced = { remote_as: null, peer_group: null, v6only: false, v6only_remote_as: null, v6only_peer_group: null, source_interface: "eth0" };
    assert.deepEqual(edit({}, { interface: sourced }), [{ op: "set_neighbor_interface_source_interface", value: "192.0.2.1,eth0" }]);
    assert.deepEqual(edit({ interface: sourced }, { interface: { ...sourced, source_interface: "eth1" } }), [
      { op: "set_neighbor_interface_source_interface", value: "192.0.2.1,eth1" },
    ]);
    assert.deepEqual(edit({ interface: sourced }, { interface: null }), [{ op: "delete_neighbor_interface", value: "192.0.2.1" }]);
    // An interface neighbor never sends it (the lab refuses it there).
    const byInterface = neighbor({ address: "eth1", remote_as: null, interface: { ...sourced, source_interface: null, remote_as: "external" } });
    const ops = bgpNeighborOps(byInterface, { ...bgpNeighborDraft(byInterface), source_interface: "eth0" });
    assert.deepEqual(ops, []);
  });

  it("writes update-source by its kind and drops it for none (#1164)", () => {
    const draft = bgpNeighborDraft(neighbor());
    assert.equal(bgpNeighborDraft(neighbor({ update_source: "eth0" })).update_source_kind, "interface");
    assert.equal(bgpNeighborDraft(neighbor({ update_source: "2001:db8::1" })).update_source_kind, "address");
    assert.equal(draft.update_source_kind, "none");
    assert.deepEqual(bgpNeighborOps(neighbor(), { ...draft, update_source_kind: "address", update_source: " 192.0.2.9 " }), [
      { op: "set_neighbor_update_source", value: "192.0.2.1,192.0.2.9" },
    ]);
    const stored = neighbor({ update_source: "eth0" });
    assert.deepEqual(bgpNeighborOps(stored, { ...bgpNeighborDraft(stored), update_source_kind: "none" }), [
      { op: "delete_neighbor_update_source", value: "192.0.2.1" },
    ]);
  });

  it("keeps a masked password and re-sets the kept timers after a cleared one", () => {
    const stored = neighbor({ password: MASKED_SECRET, timers: { connect: 10, keepalive: 30, holdtime: 90 } });
    assert.deepEqual(bgpNeighborOps(stored, bgpNeighborDraft(stored)), []);
    assert.deepEqual(bgpNeighborOps(stored, { ...bgpNeighborDraft(stored), password: "", timers: { connect: "", keepalive: "30", holdtime: "91" } }), [
      { op: "delete_neighbor_password", value: "192.0.2.1" },
      { op: "delete_neighbor_timers", value: "192.0.2.1" },
      { op: "set_neighbor_timers_keepalive", value: "192.0.2.1,30" },
      { op: "set_neighbor_timers_holdtime", value: "192.0.2.1,91" },
    ]);
  });

  it("clears one capability with its delete and the capability node with the last one (lab: the leaf delete leaves it bare)", () => {
    const all = { dynamic: true, extended_nexthop: true, software_version: true };
    const none = { dynamic: false, extended_nexthop: false, software_version: false };
    assert.deepEqual(edit({ capability: all }, { capability: { ...all, dynamic: false } }), [
      { op: "delete_neighbor_capability_dynamic", value: "192.0.2.1" },
    ]);
    assert.deepEqual(edit({ capability: all }, { capability: none }), [{ op: "delete_neighbor_capability", value: "192.0.2.1" }]);
    assert.deepEqual(editGroup({ capability: { ...none, software_version: true } }, { capability: none }), [
      { op: "delete_peer_group_capability", value: "PG" },
    ]);
    assert.deepEqual(editGroup({ capability: none }, { capability: { ...none, extended_nexthop: true } }), [
      { op: "set_peer_group_capability_extended_nexthop", value: "PG" },
    ]);
  });

  it("counts link-state into the address-family node: it keeps the node, and the last of the two out takes it", () => {
    const one = { "ipv4-unicast": BLANK_PEER_AF };
    for (const [kind, id, run] of [["neighbor", "192.0.2.1", edit], ["peer_group", "PG", editGroup]] as const) {
      // The last family off beside a kept link-state: only the family goes.
      assert.deepEqual(run({ address_families: one, link_state: true }, { address_families: {} }), [
        { op: `delete_${kind}_af`, value: `${id},ipv4-unicast` },
      ], kind);
      // Link-state on and the last family off in one save: no container delete after the set.
      assert.deepEqual(run({ address_families: one }, { address_families: {}, link_state: true }), [
        { op: `set_${kind}_link_state`, value: id },
        { op: `delete_${kind}_af`, value: `${id},ipv4-unicast` },
      ], kind);
      // Link-state off with no family left: the node goes, not the leaf.
      assert.deepEqual(run({ link_state: true }, { link_state: false }), [{ op: `delete_${kind}_address_family`, value: id }], kind);
      // Link-state off beside a kept family: its own delete.
      assert.deepEqual(run({ address_families: one, link_state: true }, { link_state: false }), [
        { op: `delete_${kind}_link_state`, value: id },
      ], kind);
      // Both off in one save: one op.
      assert.deepEqual(run({ address_families: one, link_state: true }, { address_families: {}, link_state: false }), [
        { op: `delete_${kind}_address_family`, value: id },
      ], kind);
      assert.deepEqual(run({}, { link_state: true }), [{ op: `set_${kind}_link_state`, value: id }], kind);
    }
  });

  it("switches one address family off with its delete, and the last one with the address-family node", () => {
    const two = { "ipv4-unicast": BLANK_PEER_AF, "ipv6-unicast": BLANK_PEER_AF };
    assert.deepEqual(edit({ address_families: two }, { address_families: { "ipv6-unicast": BLANK_PEER_AF } }), [
      { op: "delete_neighbor_af", value: "192.0.2.1,ipv4-unicast" },
    ]);
    assert.deepEqual(edit({ address_families: two }, { address_families: {} }), [{ op: "delete_neighbor_address_family", value: "192.0.2.1" }]);
    assert.deepEqual(editGroup({ address_families: { "ipv4-unicast": BLANK_PEER_AF } }, { address_families: {} }), [
      { op: "delete_peer_group_address_family", value: "PG" },
    ]);
    // A family with every leaf cleared stays switched on: the bare node is the switch.
    const leaf = { ...BLANK_PEER_AF, nexthop_self: true };
    assert.deepEqual(editGroup({ address_families: { "ipv4-unicast": leaf } }, { address_families: { "ipv4-unicast": BLANK_PEER_AF } }), [
      { op: "delete_peer_group_af_nexthop_self", value: "PG,ipv4-unicast" },
    ]);
    // One swapped for another: the node keeps a family.
    assert.deepEqual(editGroup({ address_families: { "ipv4-unicast": BLANK_PEER_AF } }, { address_families: { "ipv6-unicast": BLANK_PEER_AF } }), [
      { op: "delete_peer_group_af", value: "PG,ipv4-unicast" },
      { op: "set_peer_group_af", value: "PG,ipv6-unicast" },
    ]);
  });

  it("deletes the BFD node when BFD is turned off and only changed leaves otherwise", () => {
    const bfd = { enabled: true, check_control_plane_failure: true, profile: "P", strict: true, strict_hold_time: 30 };
    assert.deepEqual(editGroup({ bfd }, { bfd: { ...bfd, enabled: false } }), [{ op: "delete_peer_group_bfd", value: "PG" }]);
    assert.deepEqual(editGroup({ bfd }, { bfd: { ...bfd, profile: null, strict_hold_time: 31 } }), [
      { op: "delete_peer_group_bfd_profile", value: "PG" },
      { op: "set_peer_group_bfd_strict_hold_time", value: "PG,31" },
    ]);
  });
});

describe("bgpNeighborProblem and bgpPeerGroupProblem", () => {
  const context = {
    ranges: RANGES,
    remoteAsWords: ["external", "internal"],
    systemAs: "65000",
    deterministicMed: false,
    configuredAddresses: ["192.0.2.9", "2001:db8::1"],
    peerGroupRemoteAs: {},
    peerGroupMembers: {},
  };
  const draft = bgpNeighborDraft(neighbor());
  const key = (patch: Partial<typeof draft>, stored: Parameters<typeof bgpNeighborProblem>[0] = null) =>
    bgpNeighborProblem(stored, { ...draft, ...patch }, context)?.key ?? null;

  it("accepts a plain neighbor and names a taken or malformed address", () => {
    assert.equal(key({}), null);
    assert.equal(key({ address: " " }), "neighborModal.addressRequired");
    assert.equal(key({ address: "", by_interface: true }), "neighborModal.interfaceRequired");
    assert.equal(key({ address: "192.0.2.300" }), "neighborModal.addressInvalid");
    assert.equal(key({ address: "2001:DB8::1" }), "neighborModal.addressExists");
    // An edit keeps its own address.
    assert.equal(key({}, neighbor({ address: "192.0.2.9" })), null);
  });

  it("checks the remote-as, the update source and every range against the served bounds", () => {
    assert.deepEqual(bgpNeighborProblem(null, { ...draft, remote_as: "auto" }, context), {
      key: "form.remoteAsInvalid", values: { min: 1, max: 4294967294 }, lists: { words: ["external", "internal"] },
    });
    assert.equal(key({ remote_as: "auto" }, null), "form.remoteAsInvalid");
    assert.equal(key({ update_source_kind: "interface", update_source: "" }), "form.updateSourceInterfaceRequired");
    assert.deepEqual(bgpNeighborProblem(null, { ...draft, update_source_kind: "address", update_source: "192.0.2.01" }, context), {
      key: "form.ipAddressInvalid", fieldKey: "form.updateSource",
    });
    assert.equal(key({ update_source_kind: "address", update_source: "2001:db8::2" }), null);
    assert.deepEqual(bgpNeighborProblem(null, { ...draft, treat_as_withdraw: "256" }, context), {
      key: "rangeError", values: { min: 1, max: 255 }, fieldKey: "form.treatAsWithdraw",
    });
    assert.deepEqual(bgpNeighborProblem(null, { ...draft, remote_as: "4294967295" }, context), {
      key: "rangeError", values: { min: 1, max: 4294967294 }, fieldKey: "form.remoteAs",
    });
    assert.deepEqual(bgpNeighborProblem(null, { ...draft, timers: { connect: "", keepalive: "0", holdtime: "" } }, context), {
      key: "rangeError", values: { min: 1, max: 65535 }, fieldKey: "neighborModal.keepalive",
    });
    // A leaf whose switch is off is not read.
    assert.equal(key({ bfd: { ...draft.bfd, strict_hold_time: "0" } }), null);
    assert.equal(key({ bfd: { ...draft.bfd, enabled: true, strict: true, strict_hold_time: "0" } }), "rangeError");
  });

  it("keeps the lab rules of local-as (#1300)", () => {
    assert.equal(key({ local_as: "65002" }), "form.localAsIsRemoteAs");
    assert.equal(key({ local_as: "065002" }), "form.localAsIsRemoteAs");
    assert.equal(key({ local_as: "65000" }), "form.localAsIsSystemAs");
    assert.equal(key({ local_as: "65010", remote_as: "internal" }), null);
    assert.equal(key({ local_as: "65010" }), null);
  });

  it("takes a description of one line without quotes, up to 255 UTF-8 bytes, on a neighbor and a peer-group", () => {
    const group = { ...bgpPeerGroupDraft(peerGroup()), name: "NEW" };
    const groupContext = { ...context, configuredNames: ["PG"], members: [] };
    const checks = [
      (description: string) => bgpNeighborProblem(null, { ...draft, description }, context),
      (description: string) => bgpPeerGroupProblem(null, { ...group, description }, groupContext),
    ];
    for (const described of checks) {
      assert.equal(described(` ${"中".repeat(85)} `), null);
      assert.deepEqual(described("中".repeat(86)), { key: "descriptionTooLong", values: { max: 255 } });
      assert.deepEqual(described("it's"), { key: "descriptionQuote", values: { character: "'" } });
      assert.deepEqual(described("a\nb"), { key: "descriptionMultiline", values: {} });
    }
  });

  it("checks a peer-group the same way", () => {
    const groupContext = { ...context, configuredNames: ["PG"], members: [] };
    const group = bgpPeerGroupDraft(peerGroup());
    const groupKey = (patch: Partial<typeof group>, stored: Parameters<typeof bgpPeerGroupProblem>[0] = null) =>
      bgpPeerGroupProblem(stored, { ...group, ...patch }, groupContext)?.key ?? null;
    assert.equal(groupKey({ name: " " }), "peerGroupModal.nameRequired");
    assert.equal(groupKey({}), "peerGroupModal.nameExists");
    assert.equal(groupKey({}, peerGroup()), null);
    assert.equal(groupKey({ name: "NEW", local_as: "65000" }), "form.localAsIsSystemAs");
    assert.equal(groupKey({ name: "NEW", port: "65536" }), "rangeError");
    assert.equal(groupKey({ name: "NEW", password: MASKED_SECRET }), "secretIsMask");
    assert.equal(groupKey({ name: "NEW", password: " spaced" }), "form.passwordWhitespace");
    const stored = peerGroup({ name: "OLD", password: MASKED_SECRET });
    const around = bgpPeerGroupProblem(stored, { ...bgpPeerGroupDraft(stored), password: `${MASKED_SECRET}x` }, groupContext);
    assert.equal(around?.key, "secretContainsMask");
  });
});

describe("delete guards", () => {
  it("names every neighbor and peer-group that holds discard values (#1952)", () => {
    const discard = { configured: true, discard: [5], treat_as_withdraw: null };
    const config = {
      neighbors: [neighbor(), neighbor({ address: "192.0.2.2", path_attribute: discard })],
      peer_groups: [peerGroup({ path_attribute: discard }), peerGroup({ name: "QG" })],
    };
    assert.deepEqual(discardHolders(config), ["192.0.2.2", "PG"]);
    assert.deepEqual(discardHolders({ neighbors: [neighbor()], peer_groups: [] }), []);
  });

  it("refuses to delete a peer-group a listen range names", () => {
    const config = { listen: { limit: null, ranges: [{ prefix: "10.0.0.0/24", peer_group: "PG" }, { prefix: "10.1.0.0/24", peer_group: "QG" }] } };
    assert.deepEqual(bgpPeerGroupDeleteProblem(config, "PG"), {
      key: "deletePeerGroup.listenRangeInUse", values: { name: "PG", count: 1 }, lists: { ranges: ["10.0.0.0/24"] },
    });
    assert.equal(bgpPeerGroupDeleteProblem(config, "XG"), null);
  });
});
