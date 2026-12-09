import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BgpNeighborAddressFamilyConfig, BgpNeighborInterface } from "./bgp";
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
    for (const asn of ["external", "65001"]) {
      assert.equal(
        bgpNeighborInterfaceProblem({ mode: "standard", remoteAs: asn, peerGroup: "" }, rr)?.key,
        "form.routeReflectorNeedsIbgp",
        asn,
      );
    }
    for (const asn of ["internal", "65000", "auto"]) {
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
