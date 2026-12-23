import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BgpNeighborAddressFamilyConfig, BgpNeighborInterface } from "./bgp";
import { neighborSession, peerGroupMembersOf, peerProblem, remoteAsWordProblem } from "./bgp-ranges";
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
  bgpPasswordProblem,
  deterministicMedOffProblem,
  MASKED_SECRET,
  type BgpNeighborInterfaceForm,
} from "./bgp-save-ops";

const AFI = "ipv4-unicast";
const IFACE_NONE: BgpNeighborInterface = {
  remote_as: null, peer_group: null, v6only: false, v6only_remote_as: null, v6only_peer_group: null,
};
const iface = (patch: Partial<BgpNeighborInterface>): BgpNeighborInterface => ({ ...IFACE_NONE, ...patch });
const CTX = { remoteAsAuto: true, routeReflectorClient: false, systemAs: "65000" };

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
    assert.equal(check("04294967295")?.key, "neighborModal.interfaceRemoteAsInvalid");
    assert.equal(check("000")?.key, "neighborModal.interfaceRemoteAsInvalid");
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
    assert.equal(problem({ mode: "standard", remoteAs: "0", peerGroup: "" }), "neighborModal.interfaceRemoteAsInvalid");
    assert.equal(problem({ mode: "v6only", remoteAs: "ebgp", peerGroup: "" }), "neighborModal.interfaceRemoteAsInvalid");
    for (const asn of ["external", "internal", "auto", "4294967294"]) {
      assert.equal(problem({ mode: "standard", remoteAs: asn, peerGroup: "" }), null, asn);
    }
    assert.equal(problem({ mode: "none", remoteAs: "", peerGroup: "" }), null);
  });

  it("offers auto only where the device has it", () => {
    const noAuto = { ...CTX, remoteAsAuto: false };
    assert.equal(
      bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: "auto", peerGroup: "" }, noAuto)?.key,
      "neighborModal.interfaceRemoteAsInvalidNoAuto",
    );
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
    for (const op of ["nexthop_self", "default_originate", "remove_private_as", "capability_orf", "conditionally_advertise"]) {
      assert.ok(cleared.includes(`delete_peer_group_af_${op}`), op);
    }
    for (const op of ["nexthop_self_force", "default_originate_route_map", "remove_private_as_all", "conditionally_advertise_exist_map"]) {
      assert.ok(!cleared.includes(`delete_peer_group_af_${op}`), op);
    }
  });

  it("diffs ORF per direction and drops the node with both", () => {
    const both = af({ capability_orf_prefix_list_send: true, capability_orf_prefix_list_receive: true });
    assert.deepEqual(bgpPeerAfOps("neighbor", "n", AFI, both, af({ capability_orf_prefix_list_send: true })), [
      { op: "delete_neighbor_af_capability_orf_prefix_list_receive", value: "n,ipv4-unicast" },
    ]);
    assert.deepEqual(bgpPeerAfOps("neighbor", "n", AFI, both, BLANK_PEER_AF), [
      { op: "delete_neighbor_af_capability_orf", value: "n,ipv4-unicast" },
    ]);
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
  const ok = { deterministicMed: true };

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
    assert.deepEqual(bgpPeerAfProblem(perAs, { deterministicMed: false }), {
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
      values: { vrfs: "T-V, T-W" },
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
      values: { peers: "192.0.2.1, PG" },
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
    assert.equal(remoteAsWordProblem("auto", true), null);
    assert.equal(remoteAsWordProblem("auto", false), "remoteAsInvalidNoAuto");
    assert.equal(remoteAsWordProblem("ebgp", true), "remoteAsInvalid");
    for (const ok of ["", " external ", "internal", "65001"]) assert.equal(remoteAsWordProblem(ok, false), null, ok);
  });
});

describe("bgpPasswordProblem", () => {
  it("refuses the mask unless a password is stored", () => {
    assert.deepEqual(bgpPasswordProblem(MASKED_SECRET, null), { key: "form.passwordIsMask" });
    assert.deepEqual(bgpPasswordProblem(` ${MASKED_SECRET} `, undefined), { key: "form.passwordIsMask" });
    assert.equal(bgpPasswordProblem(MASKED_SECRET, MASKED_SECRET), null);
    assert.equal(bgpPasswordProblem("s3cret", null), null);
    assert.equal(bgpPasswordProblem("", null), null);
  });
});
