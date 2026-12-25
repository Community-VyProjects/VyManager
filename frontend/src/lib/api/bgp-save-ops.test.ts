import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BgpAddressFamily, BgpAddressFamilyVpn } from "./bgp";
import {
  bgpAfDistanceForm,
  bgpAfDistanceOps,
  bgpAfDistanceProblem,
  bgpAfVpnForm,
  bgpAfVpnOps,
  bgpAfVpnProblem,
  isRdOrRouteTarget,
  type BgpAfDistanceForm,
} from "./bgp-save-ops";
import {
  addressFamily,
  bgpConfig,
  BMP_FULL,
  EVPN_EMPTY,
  EVPN_FULL,
  parameters,
  PARAMETERS_FULL,
  RANGES,
} from "./bgp-test-fixtures";
import {
  bgpBmpMirrorBufferOps,
  bgpBmpTargetForm,
  bgpBmpTargetOps,
  bgpBmpTargetProblem,
  bgpEvpnForm,
  bgpEvpnOps,
  bgpEvpnProblem,
  bgpInterfacesOps,
  bgpListenForm,
  bgpListenOps,
  bgpListenProblem,
  bgpLocalInstallOps,
  bgpMaximumPathsOps,
  bgpMaximumPathsProblem,
  bgpNetworkAddOps,
  bgpNetworkPathLimitOps,
  bgpNetworkProblem,
  bgpOverviewForm,
  bgpOverviewOps,
  bgpOverviewProblem,
  bgpParametersForm,
  bgpParametersOps,
  bgpParametersProblem,
  bgpPathLimitProblem,
  bgpRedistributeAddOps,
  bgpSrv6Ops,
  bgpSrv6Problem,
  BLANK_NETWORK,
  evpnListId,
} from "./bgp-save-ops";

const SERVED = { ranges: RANGES, labelKeywords: ["auto"], sidKeywords: ["auto"] };

const AFI = "ipv4-unicast";

const NO_VPN: BgpAddressFamilyVpn = {
  export_vpn: false,
  import_vpn: false,
  import_vrfs: [],
  label_vpn_export: null,
  label_vpn_per_nexthop: false,
  nexthop_vpn_export: null,
  rd_vpn_export: null,
  route_target_vpn_both: null,
  route_target_vpn_import: null,
  route_target_vpn_export: null,
  route_map_vpn_import: null,
  route_map_vpn_export: null,
  route_map_vrf_import: null,
  sid_vpn_export: null,
};

function af(patch: Partial<BgpAddressFamily> = {}): BgpAddressFamily {
  return {
    afi: AFI,
    networks: [],
    aggregate_addresses: [],
    redistribute: [],
    maximum_paths_ebgp: null,
    maximum_paths_ibgp: null,
    evpn_flags: [],
    distance_external: null,
    distance_internal: null,
    distance_local: null,
    distance_prefixes: [],
    vpn: NO_VPN,
    ...patch,
  };
}

const TRIO = { distance_external: 20, distance_internal: 200, distance_local: 200 };

function distance(form: Partial<BgpAfDistanceForm>, loaded?: BgpAddressFamily) {
  const full = { ...bgpAfDistanceForm(loaded), ...form };
  return { problem: bgpAfDistanceProblem(AFI, full, RANGES)?.key ?? null, ops: bgpAfDistanceOps(AFI, loaded, full) };
}

describe("bgpAfDistance", () => {
  it("sets the trio together and a prefix, padded values trimmed", () => {
    const { problem, ops } = distance({
      external: " 20 ",
      internal: "200",
      local: "0200",
      prefixes: [{ prefix: " 10.0.0.0/8 ", distance: " 90 " }],
    });
    assert.equal(problem, null);
    assert.deepEqual(ops, [
      { op: "set_af_distance_external", value: `${AFI},20` },
      { op: "set_af_distance_internal", value: `${AFI},200` },
      { op: "set_af_distance_local", value: `${AFI},200` },
      { op: "set_af_distance_prefix", value: `${AFI},10.0.0.0/8,90` },
    ]);
  });

  it("emits nothing for an unchanged or untouched form", () => {
    const loaded = af({ ...TRIO, distance_prefixes: [{ prefix: "10.0.0.0/8", distance: 90 }] });
    assert.deepEqual(distance({}, loaded).ops, []);
    assert.deepEqual(distance({}, undefined).ops, []);
    assert.deepEqual(distance({ prefixes: [{ prefix: " ", distance: "" }] }, undefined).ops, []);
  });

  it("refuses a partial trio and a prefix without the trio", () => {
    assert.equal(distance({ external: "20" }).problem, "content.af.distanceIncomplete");
    assert.equal(distance({ external: "20", internal: "200", local: "" }).problem, "content.af.distanceIncomplete");
    assert.equal(distance({ prefixes: [{ prefix: "10.0.0.0/8", distance: "90" }] }).problem, "content.af.distancePrefixNeedsTrio");
  });

  it("reads the distance prefix in the family of the address family", () => {
    const trio = { external: "20", internal: "200", local: "200" };
    const v6 = (prefix: string) => bgpAfDistanceProblem("ipv6-unicast", { ...trio, prefixes: [{ prefix, distance: "90" }] }, RANGES);
    assert.equal(v6("2001:db8::/32"), null);
    assert.deepEqual(v6("10.0.0.0/8"), { key: "content.af.distancePrefixInvalid", values: { prefix: "10.0.0.0/8", family: "IPv6" } });
    assert.equal(bgpAfDistanceProblem("ipv6-multicast", { ...trio, prefixes: [{ prefix: "2001:db8::/48", distance: "90" }] }, RANGES), null);
    assert.deepEqual(bgpAfDistanceProblem("ipv4-multicast", { ...trio, prefixes: [{ prefix: "2001:db8::/32", distance: "90" }] }, RANGES), {
      key: "content.af.distancePrefixInvalid", values: { prefix: "2001:db8::/32", family: "IPv4" },
    });
    const loaded = af({ afi: "ipv6-unicast", ...TRIO, distance_prefixes: [{ prefix: "2001:db8::/32", distance: 90 }] });
    assert.deepEqual(bgpAfDistanceOps("ipv6-unicast", loaded, { ...bgpAfDistanceForm(loaded), prefixes: [] }), [
      { op: "delete_af_distance_prefix", value: "ipv6-unicast,2001:db8::/32" },
    ]);
  });

  it("checks ranges and prefixes", () => {
    const trio = { external: "20", internal: "200", local: "200" };
    assert.equal(distance({ ...trio, local: "256" }).problem, "content.af.distanceRange");
    assert.equal(distance({ ...trio, external: "0" }).problem, "content.af.distanceRange");
    assert.equal(distance({ ...trio, prefixes: [{ prefix: "10.0.0.1/8", distance: "90" }] }).problem, "content.af.distancePrefixInvalid");
    assert.equal(distance({ ...trio, prefixes: [{ prefix: "", distance: "90" }] }).problem, "content.af.distancePrefixRequired");
    assert.equal(distance({ ...trio, prefixes: [{ prefix: "10.0.0.0/8", distance: "" }] }).problem, "content.af.distancePrefixValueRange");
    assert.equal(
      distance({ ...trio, prefixes: [{ prefix: "10.0.0.0/8", distance: "1" }, { prefix: " 10.0.0.0/8", distance: "2" }] }).problem,
      "content.af.distancePrefixDuplicate",
    );
  });

  it("clears the distance node when every value is emptied", () => {
    const loaded = af(TRIO);
    assert.deepEqual(distance({ external: "", internal: " ", local: "" }, loaded).ops, [{ op: "delete_af_distance", value: AFI }]);
  });

  it("blocks clearing the trio while a prefix remains", () => {
    const loaded = af({ ...TRIO, distance_prefixes: [{ prefix: "10.0.0.0/8", distance: 90 }] });
    assert.equal(distance({ external: "", internal: "", local: "" }, loaded).problem, "content.af.distancePrefixNeedsTrio");
  });

  it("diffs prefixes: removed, changed and added", () => {
    const loaded = af({
      ...TRIO,
      distance_prefixes: [{ prefix: "10.0.0.0/8", distance: 90 }, { prefix: "172.16.0.0/12", distance: 100 }],
    });
    const { problem, ops } = distance({
      external: "30",
      prefixes: [{ prefix: "10.0.0.0/8", distance: "95" }, { prefix: "192.168.0.0/16", distance: "110" }],
    }, loaded);
    assert.equal(problem, null);
    assert.deepEqual(ops, [
      { op: "delete_af_distance_prefix", value: `${AFI},172.16.0.0/12` },
      { op: "set_af_distance_external", value: `${AFI},30` },
      { op: "set_af_distance_prefix", value: `${AFI},10.0.0.0/8,95` },
      { op: "set_af_distance_prefix", value: `${AFI},192.168.0.0/16,110` },
    ]);
  });
});

function vpn(form: Partial<ReturnType<typeof bgpAfVpnForm>>, loaded: BgpAddressFamilyVpn = NO_VPN) {
  const full = { ...bgpAfVpnForm(loaded), ...form };
  return { problem: bgpAfVpnProblem(full, SERVED)?.key ?? null, ops: bgpAfVpnOps(AFI, loaded, full) };
}

describe("bgpAfVpn", () => {
  it("sets every VPN leaf of an empty address family, trimmed", () => {
    const { problem, ops } = vpn({
      export_vpn: true,
      import_vpn: true,
      label_vpn_export: " auto ",
      label_vpn_per_nexthop: true,
      sid_vpn_export: " 0100 ",
      nexthop_vpn_export: " 192.0.2.1 ",
      rd_vpn_export: " 65001:10 ",
      route_target_vpn_import: " 65001:1   65001:2 ",
      route_target_vpn_export: "192.0.2.1:7",
      route_map_vpn_import: "RM-IN",
      route_map_vpn_export: "RM-OUT",
    });
    assert.equal(problem, null);
    assert.deepEqual(ops, [
      { op: "set_af_export_vpn", value: AFI },
      { op: "set_af_import_vpn", value: AFI },
      { op: "set_af_label_vpn_export", value: `${AFI},auto` },
      { op: "set_af_label_vpn_allocation_mode_per_nexthop", value: AFI },
      { op: "set_af_sid_vpn_export", value: `${AFI},100` },
      { op: "set_af_nexthop_vpn_export", value: `${AFI},192.0.2.1` },
      { op: "set_af_rd_vpn_export", value: `${AFI},65001:10` },
      { op: "set_af_route_map_vpn_import", value: `${AFI},RM-IN` },
      { op: "set_af_route_map_vpn_export", value: `${AFI},RM-OUT` },
      { op: "set_af_route_target_vpn_import", value: `${AFI},65001:1 65001:2` },
      { op: "set_af_route_target_vpn_export", value: `${AFI},192.0.2.1:7` },
    ]);
  });

  it("sets the VRF import leaves of an empty address family", () => {
    const { problem, ops } = vpn({ import_vrfs: ["BLUE", " default "], route_map_vrf_import: "RM-VRF" });
    assert.equal(problem, null);
    assert.deepEqual(ops, [
      { op: "set_af_import_vrf", value: `${AFI},BLUE` },
      { op: "set_af_import_vrf", value: `${AFI},default` },
      { op: "set_af_route_map_vrf_import", value: `${AFI},RM-VRF` },
    ]);
  });

  it("refuses import vrf together with any VPN leaking leaf of the same address family", () => {
    const vrfLeaks = [{ import_vrfs: ["BLUE"] }, { route_map_vrf_import: "RM-VRF" }];
    const vpnLeaks = [
      { import_vpn: true }, { export_vpn: true }, { rd_vpn_export: "65001:1" },
      { route_target_vpn_both: "65001:1" }, { route_target_vpn_import: "65001:1" }, { route_target_vpn_export: "65001:1" },
      { route_map_vpn_import: "RM" }, { route_map_vpn_export: "RM" },
    ];
    for (const a of vrfLeaks) {
      for (const b of vpnLeaks) {
        assert.equal(vpn({ ...a, ...b }).problem, "content.af.vpn.importVrfWithVpn", JSON.stringify({ ...a, ...b }));
      }
    }
    // Label, next hop and SID are not in the conflict.
    assert.equal(vpn({ import_vrfs: ["BLUE"], label_vpn_export: "auto", nexthop_vpn_export: "192.0.2.1", sid_vpn_export: "auto" }).problem, null);
  });

  it("sets, edits and clears sid vpn export and checks its range", () => {
    assert.deepEqual(vpn({ sid_vpn_export: "" }, { ...NO_VPN, sid_vpn_export: "auto" }).ops, [
      { op: "delete_af_sid_vpn_export", value: AFI },
    ]);
    assert.deepEqual(vpn({ sid_vpn_export: "7" }, { ...NO_VPN, sid_vpn_export: "auto" }).ops, [
      { op: "set_af_sid_vpn_export", value: `${AFI},7` },
    ]);
    assert.deepEqual(bgpAfVpnProblem({ ...bgpAfVpnForm(NO_VPN), sid_vpn_export: "0" }, SERVED), {
      key: "content.af.vpn.sidInvalid", values: { min: 1, max: 1048575 }, lists: { keywords: ["auto"] },
    });
    assert.equal(vpn({ sid_vpn_export: "1048576" }).problem, "content.af.vpn.sidInvalid");
    assert.equal(vpn({ sid_vpn_export: "1048575" }).problem, null);
    assert.equal(vpn({ sid_vpn_export: "auto" }).problem, null);
  });

  const LOADED: BgpAddressFamilyVpn = {
    ...NO_VPN,
    export_vpn: true,
    import_vpn: true,
    import_vrfs: ["BLUE", "GREEN"],
    label_vpn_export: "100",
    rd_vpn_export: "65001:10",
    route_target_vpn_both: "65001:1 65001:2",
    route_map_vpn_import: "RM-IN",
  };

  it("emits nothing for an untouched or padded-equal form", () => {
    assert.deepEqual(vpn({}, LOADED).ops, []);
    assert.deepEqual(vpn({ rd_vpn_export: " 65001:10 ", route_target_vpn_both: " 65001:1  65001:2", label_vpn_export: "0100" }, LOADED).ops, []);
  });

  it("diffs the import vrf list one entry at a time", () => {
    assert.deepEqual(vpn({ import_vrfs: ["GREEN", "RED"] }, LOADED).ops, [
      { op: "delete_af_import_vrf", value: `${AFI},BLUE` },
      { op: "set_af_import_vrf", value: `${AFI},RED` },
    ]);
  });

  it("clears a shared parent when its last leaf goes", () => {
    assert.deepEqual(vpn({ import_vpn: false, import_vrfs: [], label_vpn_export: "", route_target_vpn_both: " " }, LOADED).ops, [
      { op: "delete_af_import", value: AFI },
      { op: "delete_af_label_vpn", value: AFI },
      { op: "delete_af_route_target_vpn", value: AFI },
    ]);
  });

  it("clears one leaf while its sibling stays", () => {
    assert.deepEqual(vpn({ export_vpn: false, route_map_vpn_import: "", rd_vpn_export: "" }, LOADED).ops, [
      { op: "delete_af_export_vpn", value: AFI },
      { op: "delete_af_rd_vpn_export", value: AFI },
      { op: "delete_af_route_map_vpn_import", value: AFI },
    ]);
  });

  it("moves route targets from both to import and export, deletes first", () => {
    const loaded = { ...LOADED, import_vrfs: [] };
    const { problem, ops } = vpn({ route_target_vpn_both: "", route_target_vpn_import: "65001:1", route_target_vpn_export: "65001:2" }, loaded);
    assert.equal(problem, null);
    assert.deepEqual(ops, [
      { op: "delete_af_route_target_vpn_both", value: AFI },
      { op: "set_af_route_target_vpn_import", value: `${AFI},65001:1` },
      { op: "set_af_route_target_vpn_export", value: `${AFI},65001:2` },
    ]);
  });

  it("refuses both with import or export", () => {
    assert.equal(vpn({ route_target_vpn_import: "65001:3" }, LOADED).problem, "content.af.vpn.routeTargetBothConflict");
  });

  it("checks label, next hop, rd and route targets", () => {
    assert.equal(vpn({ label_vpn_export: "1048576" }).problem, "content.af.vpn.labelInvalid");
    assert.equal(vpn({ label_vpn_export: "1048575" }).problem, null);
    assert.equal(vpn({ nexthop_vpn_export: "eth0" }).problem, "content.af.vpn.nexthopInvalid");
    assert.equal(vpn({ nexthop_vpn_export: "2001:db8::1" }).problem, null);
    assert.equal(vpn({ rd_vpn_export: "65001" }).problem, "content.af.vpn.rdInvalid");
    assert.equal(vpn({ route_target_vpn_export: "65001:1 bad" }).problem, "content.af.vpn.routeTargetInvalid");
  });

  it("reads route distinguishers and targets as the lab validator", () => {
    for (const ok of ["65001:100", "0:4294967295", "4200000000:65535", "192.0.2.1:65535"]) assert.ok(isRdOrRouteTarget(ok), ok);
    for (const ok of [" 65001:100 ", "65535:4294967295", "65536:65535", "007:0100"]) assert.ok(isRdOrRouteTarget(ok), ok);
    for (const bad of [
      "4200000000:65536", "192.0.2.1:65536", "4294967296:1", "300.0.0.1:1", "a:1", ":1", "1:",
      "65535:4294967296", "65536:65536", "65001 :100", "65001: 100", "1e3:1", "-1:1", "+1:1", "1.5:1", "12345678901:1", "1:12345678901",
    ]) {
      assert.ok(!isRdOrRouteTarget(bad), bad);
    }
  });
});


describe("overview", () => {
  const loaded = bgpConfig({ system_as: "65001", timers: { keepalive: 30, holdtime: 90 }, parameters: parameters({ router_id: "192.0.2.1" }) });

  it("sets each leaf against nothing, clears each, and ignores padding", () => {
    assert.deepEqual(bgpOverviewOps(bgpConfig(), bgpOverviewForm(loaded)), [
      { op: "set_system_as", value: "65001" },
      { op: "set_parameters_router_id", value: "192.0.2.1" },
      { op: "set_timers_keepalive", value: "30" },
      { op: "set_timers_holdtime", value: "90" },
    ]);
    assert.deepEqual(bgpOverviewOps(loaded, { systemAs: " 065001 ", routerId: " 192.0.2.1 ", keepalive: "030", holdtime: "90" }), []);
    assert.deepEqual(bgpOverviewOps(loaded, { systemAs: "065002", routerId: "", keepalive: "", holdtime: "0" }), [
      { op: "set_system_as", value: "65002" },
      { op: "delete_parameters_router_id" },
      { op: "delete_timers_keepalive" },
      { op: "set_timers_holdtime", value: "0" },
    ]);
  });

  it("needs the system AS and checks ranges and the router id", () => {
    const form = bgpOverviewForm(loaded);
    assert.equal(bgpOverviewProblem(form, RANGES), null);
    assert.deepEqual(bgpOverviewProblem({ ...form, systemAs: " " }, RANGES), { key: "content.systemAsRequired" });
    assert.deepEqual(bgpOverviewProblem({ ...form, systemAs: "4294967295" }, RANGES), {
      key: "form.rangeInvalid", values: { min: 1, max: 4294967294 }, fieldKey: "content.overview.systemAs",
    });
    assert.deepEqual(bgpOverviewProblem({ ...form, keepalive: "0" }, RANGES), {
      key: "form.rangeInvalid", values: { min: 1, max: 65535 }, fieldKey: "content.overview.keepalive",
    });
    assert.deepEqual(bgpOverviewProblem({ ...form, routerId: "192.0.2.01" }, RANGES), {
      key: "form.ipv4Invalid", fieldKey: "content.overview.routerId",
    });
  });
});

describe("listen ranges", () => {
  const listen = { limit: 10, ranges: [{ prefix: "10.9.0.0/24", peer_group: "PG" }, { prefix: "2001:DB8::/64", peer_group: "PG" }] };

  it("adds ranges with their peer group and changes one with a set", () => {
    assert.deepEqual(bgpListenOps({ limit: null, ranges: [] }, bgpListenForm(listen)), [
      { op: "set_listen_limit", value: "10" },
      { op: "set_listen_range", value: "10.9.0.0/24" },
      { op: "set_listen_range_peer_group", value: "10.9.0.0/24,PG" },
      { op: "set_listen_range", value: "2001:DB8::/64" },
      { op: "set_listen_range_peer_group", value: "2001:DB8::/64,PG" },
    ]);
    assert.deepEqual(bgpListenOps(listen, bgpListenForm(listen)), []);
    // The same IPv6 range in another spelling is the stored one: its stored text names it.
    assert.deepEqual(
      bgpListenOps(listen, { limit: "010", ranges: [{ prefix: "10.9.0.0/24", peerGroup: "PG" }, { prefix: "2001:db8::/64", peerGroup: "QG" }] }),
      [{ op: "set_listen_range_peer_group", value: "2001:DB8::/64,QG" }],
    );
  });

  it("removes one range with its delete and the emptied node with the node delete", () => {
    assert.deepEqual(bgpListenOps(listen, { limit: "", ranges: [{ prefix: "10.9.0.0/24", peerGroup: "PG" }] }), [
      { op: "delete_listen_range", value: "2001:DB8::/64" },
      { op: "delete_listen_limit" },
    ]);
    assert.deepEqual(bgpListenOps(listen, { limit: "", ranges: [] }), [{ op: "delete_listen" }]);
    assert.deepEqual(bgpListenOps({ limit: null, ranges: [] }, { limit: " ", ranges: [{ prefix: "", peerGroup: "" }] }), []);
  });

  it("needs a strict prefix, no repeat and a peer group", () => {
    const key = (ranges: { prefix: string; peerGroup: string }[], limit = "") => bgpListenProblem({ limit, ranges }, RANGES)?.key ?? null;
    assert.equal(key([{ prefix: "10.9.0.0/24", peerGroup: "PG" }], "5000"), null);
    assert.equal(key([], "5001"), "content.listen.limitRange");
    assert.equal(key([{ prefix: "", peerGroup: "PG" }]), "content.listen.prefixRequired");
    assert.equal(key([{ prefix: "10.9.0.1/24", peerGroup: "PG" }]), "content.listen.prefixInvalid");
    assert.equal(key([{ prefix: "2001:db8::/64", peerGroup: "PG" }, { prefix: "2001:DB8:0::/64", peerGroup: "PG" }]), "content.listen.prefixDuplicate");
    assert.equal(key([{ prefix: "10.9.0.0/24", peerGroup: " " }]), "content.listen.peerGroupRequired");
  });
});

describe("srv6, sid and interfaces", () => {
  it("clears the per-VRF SID with the sid node", () => {
    const loaded = { srv6_locator: "LOC", sid_vpn_per_vrf_export: "auto" };
    assert.deepEqual(bgpSrv6Ops({ srv6_locator: null, sid_vpn_per_vrf_export: null }, { locator: " LOC ", sidExport: "0100" }), [
      { op: "set_srv6_locator", value: "LOC" },
      { op: "set_sid_vpn_per_vrf_export", value: "100" },
    ]);
    assert.deepEqual(bgpSrv6Ops(loaded, { locator: "", sidExport: "" }), [{ op: "delete_srv6_locator" }, { op: "delete_sid" }]);
    assert.deepEqual(bgpSrv6Ops(loaded, { locator: "LOC", sidExport: "auto" }), []);
  });

  it("takes a keyword or an index in range, and a one-word locator", () => {
    const served = { ranges: RANGES, sidKeywords: ["auto"] };
    assert.equal(bgpSrv6Problem({ locator: "LOC", sidExport: "auto" }, served), null);
    assert.equal(bgpSrv6Problem({ locator: "LOC", sidExport: "1048575" }, served), null);
    assert.deepEqual(bgpSrv6Problem({ locator: "", sidExport: "0" }, served), {
      key: "content.af.vpn.sidInvalid", values: { min: 1, max: 1048575 }, lists: { keywords: ["auto"] },
    });
    assert.equal(bgpSrv6Problem({ locator: "", sidExport: "any" }, served)?.key, "content.af.vpn.sidInvalid");
    assert.deepEqual(bgpSrv6Problem({ locator: "a b", sidExport: "" }, served), { key: "content.srv6.locatorInvalid" });
  });

  it("deletes the interface entry when MPLS forwarding goes off or the row is removed", () => {
    const stored = [{ name: "eth1", mpls_forwarding: true }, { name: "eth2", mpls_forwarding: true }, { name: "eth3", mpls_forwarding: false }];
    assert.deepEqual(bgpInterfacesOps([], [{ name: "eth1", mplsForwarding: true }, { name: "eth9", mplsForwarding: false }]), [
      { op: "set_interface_mpls_forwarding", value: "eth1" },
    ]);
    assert.deepEqual(
      bgpInterfacesOps(stored, [{ name: "eth1", mplsForwarding: true }, { name: "eth2", mplsForwarding: false }, { name: "eth3", mplsForwarding: true }]),
      [{ op: "delete_interface", value: "eth2" }, { op: "set_interface_mpls_forwarding", value: "eth3" }],
    );
    // A loaded bare entry is cleaned by the next save that leaves it off.
    assert.deepEqual(bgpInterfacesOps(stored, [{ name: "eth1", mplsForwarding: true }, { name: "eth2", mplsForwarding: true }]), [
      { op: "delete_interface", value: "eth3" },
    ]);
  });
});

describe("parameters", () => {
  const names = (ops: { op: string }[]) => ops.map((op) => op.op);
  const save = (was: Parameters<typeof parameters>[0], now: Parameters<typeof parameters>[0]) =>
    bgpParametersOps(parameters(was), bgpParametersForm(parameters({ ...was, ...now })));
  const tcp = { idle: 60, interval: 10, probes: 3 };
  const dampening = { half_life: 15, re_use: 750, start_suppress_time: 2000, max_suppress_time: 60 };
  const none = { half_life: null, re_use: null, start_suppress_time: null, max_suppress_time: null };

  it("sends nothing for an unchanged form and every leaf against nothing", () => {
    assert.deepEqual(bgpParametersOps(PARAMETERS_FULL, bgpParametersForm(PARAMETERS_FULL)), []);
    const ops = bgpParametersOps(parameters(), bgpParametersForm(PARAMETERS_FULL));
    assert.ok(ops.every((op) => op.op.startsWith("set_parameters_")));
    for (const expected of [
      { op: "set_parameters_minimum_holdtime", value: "30" },
      { op: "set_parameters_labeled_unicast", value: "explicit-null" },
      { op: "set_parameters_tcp_keepalive_idle", value: "60" },
      { op: "set_parameters_dampening_half_life", value: "15" },
      { op: "set_parameters_confederation_identifier", value: "65100" },
      { op: "set_parameters_confederation_peers", value: "65101" },
      { op: "set_parameters_confederation_peers", value: "65102" },
      { op: "set_parameters_distance_prefix", value: "10.0.0.0/8,90" },
      { op: "set_parameters_graceful_restart_stalepath_time", value: "360" },
      { op: "set_parameters_conditional_advertisement_timer", value: "60" },
    ]) {
      assert.ok(ops.some((op) => op.op === expected.op && op.value === expected.value), expected.op);
    }
  });

  it("clears each container with its own delete", () => {
    const ops = names(bgpParametersOps(PARAMETERS_FULL, bgpParametersForm(parameters())));
    for (const op of [
      "delete_parameters_bestpath",
      "delete_parameters_distance_global",
      "delete_parameters_distance_prefix",
      "delete_parameters_graceful_restart",
      "delete_parameters_conditional_advertisement",
      "delete_parameters_tcp_keepalive",
      "delete_parameters_dampening",
      "delete_parameters_confederation_identifier",
      "delete_parameters_confederation_peers",
      "delete_parameters_minimum_holdtime",
      "delete_parameters_labeled_unicast",
    ]) {
      assert.ok(ops.includes(op), op);
    }
    assert.ok(!ops.some((op) => op.startsWith("set_")));
  });

  it("changes tcp-keepalive and dampening leaf by leaf, and re-sets the kept ones after a cleared leaf", () => {
    assert.deepEqual(save({ tcp_keepalive: tcp }, { tcp_keepalive: { ...tcp, probes: 4 } }), [{ op: "set_parameters_tcp_keepalive_probes", value: "4" }]);
    assert.deepEqual(save({ tcp_keepalive: tcp }, { tcp_keepalive: { idle: null, interval: null, probes: null } }), [
      { op: "delete_parameters_tcp_keepalive" },
    ]);
    assert.deepEqual(save({ dampening }, { dampening: { ...none, half_life: 16 } }), [
      { op: "delete_parameters_dampening" },
      { op: "set_parameters_dampening_half_life", value: "16" },
    ]);
    assert.deepEqual(save({ dampening }, { dampening: { ...dampening, re_use: 800 } }), [{ op: "set_parameters_dampening_re_use", value: "800" }]);
  });

  it("re-sets the kept confederation peers after one is removed, and merges the typed peer", () => {
    const confederation = { identifier: 65100, peers: ["65101", "65102"] };
    assert.deepEqual(save({ confederation }, { confederation: { identifier: 65100, peers: ["65102"] } }), [
      { op: "delete_parameters_confederation_peers" },
      { op: "set_parameters_confederation_peers", value: "65102" },
    ]);
    const form = bgpParametersForm(parameters({ confederation }));
    const typed = { ...form, confederation: { ...form.confederation, peersInput: " 065103 " } };
    assert.deepEqual(bgpParametersOps(parameters({ confederation }), typed), [{ op: "set_parameters_confederation_peers", value: "65103" }]);
    assert.equal(bgpParametersProblem(bgpConfig({ parameters: parameters({ confederation }) }), typed, RANGES), null);
    const bad = { ...form, confederation: { ...form.confederation, peersInput: "0" } };
    assert.deepEqual(bgpParametersProblem(bgpConfig(), bad, RANGES), {
      key: "content.params.confederationPeerInvalid", values: { value: "0", min: 1, max: 4294967294 },
    });
  });

  it("changes a distance prefix with a set and removes it with the prefix delete", () => {
    const distance_prefixes = [{ prefix: "10.0.0.0/8", distance: 90 }, { prefix: "10.1.0.0/16", distance: 91 }];
    assert.deepEqual(save({ distance_prefixes }, { distance_prefixes: [{ prefix: "10.0.0.0/8", distance: 95 }] }), [
      { op: "delete_parameters_distance_prefix", value: "10.1.0.0/16" },
      { op: "set_parameters_distance_prefix", value: "10.0.0.0/8,95" },
    ]);
  });

  it("checks the lab rules", () => {
    const config = bgpConfig();
    const key = (patch: Parameters<typeof parameters>[0]) =>
      bgpParametersProblem(config, bgpParametersForm(parameters(patch)), RANGES)?.key ?? null;
    assert.equal(bgpParametersProblem(config, bgpParametersForm(PARAMETERS_FULL), RANGES), null);
    assert.equal(key({ tcp_keepalive: { idle: 60, interval: null, probes: 3 } }), "content.params.tcpKeepaliveIncomplete");
    assert.equal(key({ dampening: { ...none, half_life: 15 } }), null);
    assert.equal(key({ dampening: { ...none, half_life: 15, re_use: 750 } }), "content.params.dampeningIncomplete");
    assert.equal(key({ dampening: { ...dampening, max_suppress_time: null } }), "content.params.dampeningIncomplete");
    // Without a half-life the lab has no rule.
    assert.equal(key({ dampening: { ...none, re_use: 750 } }), null);
    assert.equal(key({ distance_global: { external: 20, internal: null, local: null } }), "content.params.distanceIncomplete");
    assert.equal(key({ distance_prefixes: [{ prefix: "10.0.0.0/8", distance: null }] }), "content.af.distancePrefixValueRange");
    assert.equal(key({ distance_prefixes: [{ prefix: "10.0.0.1/8", distance: 90 }] }), "content.af.distancePrefixInvalid");
    assert.equal(key({ cluster_id: "10.0.0.01" }), "form.ipv4Invalid");
    assert.deepEqual(bgpParametersProblem(config, bgpParametersForm(parameters({ tcp_keepalive: { ...tcp, probes: 31 } })), RANGES), {
      key: "form.rangeInvalid", values: { min: 1, max: 30 }, fieldKey: "content.params.tcpKeepalive.probes",
    });
    assert.equal(key({ minimum_holdtime: 0 }), "form.rangeInvalid");
    assert.equal(key({ update_delay_max_delay: 0 }), null);
    assert.equal(key({ update_delay_establish_wait: 10 }), "content.params.updateDelayNeedsMaxDelay");
    assert.equal(key({ update_delay_establish_wait: 10, update_delay_max_delay: 5 }), "content.params.updateDelayEstablishTooLarge");
    assert.equal(key({ update_delay_establish_wait: 10, update_delay_max_delay: 10 }), null);
  });
});

describe("networks, redistribution, maximum paths, local-install", () => {
  const leaves = ["network", "network route-map", "network path-limit"];

  it("adds a network with only the leaves its address family has", () => {
    const form = { ...BLANK_NETWORK, prefix: " 2001:db8::/32 ", route_map: "RM", backdoor: true, path_limit: "07", rd: "65001:1", label: "5" };
    assert.deepEqual(bgpNetworkAddOps("ipv6-unicast", leaves, form), [
      { op: "set_af_network", value: "ipv6-unicast,2001:db8::/32" },
      { op: "set_af_network_route_map", value: "ipv6-unicast,2001:db8::/32,RM" },
      { op: "set_af_network_path_limit", value: "ipv6-unicast,2001:db8::/32,7" },
    ]);
    assert.equal(bgpNetworkProblem("ipv6-unicast", leaves, [], form, RANGES), null);
    assert.deepEqual(bgpNetworkProblem("ipv6-unicast", leaves, [], { ...form, path_limit: "256" }, RANGES), {
      key: "content.af.pathLimitRange", values: { min: 0, max: 255 },
    });
    const stored = [{ prefix: "2001:DB8::/32", route_map: null, backdoor: false, path_limit: null, label: null, rd: null }];
    assert.equal(bgpNetworkProblem("ipv6-unicast", leaves, stored, form, RANGES)?.key, "content.networkExists");
    assert.equal(bgpNetworkProblem("ipv4-unicast", leaves, [], form, RANGES)?.key, "content.prefixInvalid");
  });

  it("sets, keeps and clears the path-limit of a network (0 is a value)", () => {
    const network = { prefix: "2001:db8::/32", path_limit: 5 };
    assert.deepEqual(bgpNetworkPathLimitOps("ipv6-unicast", network, "0"), [{ op: "set_af_network_path_limit", value: "ipv6-unicast,2001:db8::/32,0" }]);
    assert.deepEqual(bgpNetworkPathLimitOps("ipv6-unicast", network, " 05 "), []);
    assert.deepEqual(bgpNetworkPathLimitOps("ipv6-unicast", network, ""), [{ op: "delete_af_network_path_limit", value: "ipv6-unicast,2001:db8::/32" }]);
    assert.deepEqual(bgpNetworkPathLimitOps("ipv6-unicast", { ...network, path_limit: 0 }, ""), [
      { op: "delete_af_network_path_limit", value: "ipv6-unicast,2001:db8::/32" },
    ]);
    assert.equal(bgpPathLimitProblem("255", RANGES), null);
    assert.equal(bgpPathLimitProblem("1.5", RANGES)?.key, "content.af.pathLimitRange");
  });

  it("redistributes a protocol or a table with its optional leaves", () => {
    assert.deepEqual(bgpRedistributeAddOps("ipv4-unicast", { protocol: "static" }, "", ""), [{ op: "set_af_redistribute", value: "ipv4-unicast,static" }]);
    assert.deepEqual(bgpRedistributeAddOps("ipv4-unicast", { table: "100" }, " RM ", "010"), [
      { op: "set_af_redistribute_table", value: "ipv4-unicast,100" },
      { op: "set_af_redistribute_table_route_map", value: "ipv4-unicast,100,RM" },
      { op: "set_af_redistribute_table_metric", value: "ipv4-unicast,100,10" },
    ]);
  });

  it("clears maximum-paths with the node when both go", () => {
    const af = addressFamily("ipv4-unicast", { maximum_paths_ebgp: 4, maximum_paths_ibgp: 4 });
    assert.deepEqual(bgpMaximumPathsOps("ipv4-unicast", af, { ebgp: "04", ibgp: "" }), [{ op: "delete_af_maximum_paths_ibgp", value: "ipv4-unicast" }]);
    assert.deepEqual(bgpMaximumPathsOps("ipv4-unicast", af, { ebgp: "", ibgp: "" }), [{ op: "delete_af_maximum_paths", value: "ipv4-unicast" }]);
    assert.deepEqual(bgpMaximumPathsOps("ipv4-unicast", undefined, { ebgp: "", ibgp: "" }), []);
    assert.deepEqual(bgpMaximumPathsProblem({ ebgp: "257", ibgp: "" }, RANGES), { key: "content.af.maximumPathsRange", values: { min: 1, max: 256 } });
  });

  it("deletes local-install when its last interface goes, also a loaded bare node", () => {
    const af = addressFamily("ipv4-flowspec", { local_install: true, local_install_interfaces: ["eth0", "eth1"] });
    assert.deepEqual(bgpLocalInstallOps("ipv4-flowspec", undefined, ["eth0"]), [{ op: "set_af_local_install_interface", value: "ipv4-flowspec,eth0" }]);
    assert.deepEqual(bgpLocalInstallOps("ipv4-flowspec", af, ["eth1", "eth2"]), [
      { op: "delete_af_local_install_interface", value: "ipv4-flowspec,eth0" },
      { op: "set_af_local_install_interface", value: "ipv4-flowspec,eth2" },
    ]);
    assert.deepEqual(bgpLocalInstallOps("ipv4-flowspec", af, []), [{ op: "delete_af_local_install", value: "ipv4-flowspec" }]);
    const bare = addressFamily("ipv4-flowspec", { local_install: true });
    assert.deepEqual(bgpLocalInstallOps("ipv4-flowspec", bare, []), [{ op: "delete_af_local_install", value: "ipv4-flowspec" }]);
    assert.deepEqual(bgpLocalInstallOps("ipv4-flowspec", addressFamily("ipv4-flowspec"), []), []);
  });
});

describe("l2vpn-evpn", () => {
  const loaded = addressFamily("l2vpn-evpn", { evpn_flags: ["advertise-all-vni", "rt-auto-derive"], evpn: EVPN_FULL });
  const full = bgpEvpnForm(loaded);
  const blank = bgpEvpnForm(undefined);
  const names = (ops: { op: string }[]) => ops.map((op) => op.op);

  it("sends nothing unchanged, every leaf against nothing, and one delete for an emptied address family", () => {
    assert.deepEqual(bgpEvpnOps(loaded, full), []);
    const ops = bgpEvpnOps(undefined, full);
    assert.ok(ops.every((op) => op.op.startsWith("set_af_l2vpn_evpn_")));
    for (const expected of [
      { op: "set_af_l2vpn_evpn_advertise_all_vni" },
      { op: "set_af_l2vpn_evpn_advertise_pip", value: "192.0.2.7" },
      { op: "set_af_l2vpn_evpn_advertise_ipv4_unicast_route_map", value: "RM4" },
      { op: "set_af_l2vpn_evpn_route_target_both", value: "65001:11" },
      { op: "set_af_l2vpn_evpn_ead_es_frag_evi_limit", value: "100" },
      { op: "set_af_l2vpn_evpn_vni", value: "200" },
      { op: "set_af_l2vpn_evpn_vni_rd", value: "100,65001:100" },
      { op: "set_af_l2vpn_evpn_vni_route_target_import", value: "100,65001:121" },
      { op: "set_af_l2vpn_evpn_vni_advertise_svi_ip", value: "100" },
    ]) {
      assert.ok(ops.some((op) => op.op === expected.op && op.value === expected.value), expected.op);
    }
    // A route-map set creates its unicast node: the bare flag is not sent beside it.
    assert.ok(!names(ops).includes("set_af_l2vpn_evpn_advertise_ipv4_unicast"));
    assert.deepEqual(bgpEvpnOps(loaded, blank), [{ op: "delete_af_l2vpn_evpn" }]);
    assert.deepEqual(bgpEvpnOps(undefined, blank), []);
  });

  it("deletes the highest container an edit leaves empty, and never one that keeps a leaf", () => {
    const edit = (patch: Partial<typeof full>) => bgpEvpnOps(loaded, { ...full, ...patch });
    assert.deepEqual(edit({ advertise_ipv4_unicast_route_map: "" }), [{ op: "delete_af_l2vpn_evpn_advertise_ipv4_unicast_route_map" }]);
    assert.deepEqual(edit({ advertise_ipv4_unicast: false }), [{ op: "delete_af_l2vpn_evpn_advertise_ipv4" }]);
    assert.deepEqual(edit({ advertise_ipv4_unicast: false, advertise_ipv6_unicast: false }), [{ op: "delete_af_l2vpn_evpn_advertise" }]);
    assert.deepEqual(edit({ default_originate_ipv4: false }), [{ op: "delete_af_l2vpn_evpn_default_originate_ipv4" }]);
    assert.deepEqual(edit({ default_originate_ipv4: false, default_originate_ipv6: false }), [{ op: "delete_af_l2vpn_evpn_default_originate" }]);
    assert.deepEqual(edit({ flooding_head_end_replication: false }), [{ op: "delete_af_l2vpn_evpn_flooding_head_end_replication" }]);
    assert.deepEqual(edit({ flooding_disable: false, flooding_head_end_replication: false }), [{ op: "delete_af_l2vpn_evpn_flooding" }]);
    assert.deepEqual(edit({ mac_vrf_soo: " " }), [{ op: "delete_af_l2vpn_evpn_mac_vrf" }]);
    assert.deepEqual(edit({ ead_es_frag_evi_limit: "" }), [{ op: "delete_af_l2vpn_evpn_ead_es_frag" }]);
    assert.deepEqual(edit({ route_target_import: ["65001:20"] }), [{ op: "delete_af_l2vpn_evpn_route_target_import", value: "65001:21" }]);
    assert.deepEqual(edit({ route_target_import: [] }), [
      { op: "delete_af_l2vpn_evpn_route_target_import", value: "65001:20" },
      { op: "delete_af_l2vpn_evpn_route_target_import", value: "65001:21" },
    ]);
    assert.deepEqual(edit({ route_target_both: [], route_target_import: [], route_target_export: [] }), [{ op: "delete_af_l2vpn_evpn_route_target" }]);
    assert.deepEqual(edit({ ead_es_route_target_export: ["65001:41"] }), [{ op: "delete_af_l2vpn_evpn_ead_es_route_target_export", value: "65001:40" }]);
    assert.deepEqual(edit({ ead_es_route_target_export: [] }), [{ op: "delete_af_l2vpn_evpn_ead_es_route_target" }]);
    assert.deepEqual(edit({ rd: "", advertise_pip: "" }), [{ op: "delete_af_l2vpn_evpn_advertise_pip" }, { op: "delete_af_l2vpn_evpn_rd" }]);
    assert.deepEqual(edit({ flags: ["advertise-all-vni"] }), [{ op: "delete_af_l2vpn_evpn_rt_auto_derive" }]);
  });

  it("cleans a loaded bare container with the next save that leaves it empty", () => {
    const bare = addressFamily("l2vpn-evpn", {
      evpn_flags: ["advertise-all-vni"],
      evpn: { ...EVPN_EMPTY, advertise: true, advertise_ipv4: true, default_originate: true, flooding: true, mac_vrf: true, ead_es_frag: true, ead_es_route_target: true, route_target: true },
    });
    assert.deepEqual(names(bgpEvpnOps(bare, { ...bgpEvpnForm(bare), rd: "65001:1" })), [
      "delete_af_l2vpn_evpn_advertise",
      "delete_af_l2vpn_evpn_default_originate",
      "delete_af_l2vpn_evpn_flooding",
      "set_af_l2vpn_evpn_rd",
      "delete_af_l2vpn_evpn_mac_vrf",
      "delete_af_l2vpn_evpn_ead_es_frag",
      "delete_af_l2vpn_evpn_route_target",
      "delete_af_l2vpn_evpn_ead_es_route_target",
    ]);
    // `advertise ipv4` bare beside a kept ipv6 unicast: only the bare family goes.
    const half = addressFamily("l2vpn-evpn", { evpn: { ...EVPN_EMPTY, advertise: true, advertise_ipv4: true, advertise_ipv6: true, advertise_ipv6_unicast: true } });
    assert.deepEqual(bgpEvpnOps(half, { ...bgpEvpnForm(half), rd: "65001:1" }), [
      { op: "delete_af_l2vpn_evpn_advertise_ipv4" },
      { op: "set_af_l2vpn_evpn_rd", value: "65001:1" },
    ]);
  });

  it("edits VNIs by their stored tag", () => {
    const vnis = full.vnis;
    const edit = (rows: typeof vnis) => bgpEvpnOps(loaded, { ...full, vnis: rows });
    assert.deepEqual(edit([vnis[0]]), [{ op: "delete_af_l2vpn_evpn_vni", value: "200" }]);
    assert.deepEqual(edit([...vnis, { ...vnis[1], vni: "0300" }]), [{ op: "set_af_l2vpn_evpn_vni", value: "300" }]);
    assert.deepEqual(edit([{ ...vnis[0], rd: "", advertise_default_gw: false, route_target_both: ["65001:110"] }, vnis[1]]), [
      { op: "delete_af_l2vpn_evpn_vni_advertise_default_gw", value: "100" },
      { op: "delete_af_l2vpn_evpn_vni_rd", value: "100" },
      { op: "delete_af_l2vpn_evpn_vni_route_target_both", value: "100,65001:111" },
    ]);
    assert.deepEqual(edit([{ ...vnis[0], route_target_both: [], route_target_import: [], route_target_export: [] }, vnis[1]]), [
      { op: "delete_af_l2vpn_evpn_vni_route_target", value: "100" },
    ]);
    // A stored tag with a leading zero is named by its stored text; its number typed without the zero is the same VNI.
    const padded = addressFamily("l2vpn-evpn", { evpn: { ...EVPN_EMPTY, vnis: [{ ...EVPN_FULL.vnis[1], vni: "0100" }] } });
    const row = { ...bgpEvpnForm(padded).vnis[0], vni: "100", advertise_svi_ip: true };
    assert.deepEqual(bgpEvpnOps(padded, { ...bgpEvpnForm(padded), vnis: [row] }), [{ op: "set_af_l2vpn_evpn_vni_advertise_svi_ip", value: "0100" }]);
    assert.deepEqual(bgpEvpnOps(padded, { ...bgpEvpnForm(padded), vnis: [] }), [{ op: "delete_af_l2vpn_evpn" }]);
  });

  it("merges a typed-but-not-added route target into the save and the check", () => {
    const typed = { ...blank, pending: { [evpnListId("route_target_export")]: " 65001:9 " } };
    assert.deepEqual(bgpEvpnOps(undefined, typed), [{ op: "set_af_l2vpn_evpn_route_target_export", value: "65001:9" }]);
    const bad = { ...blank, pending: { [evpnListId("route_target_export")]: "banana" } };
    assert.deepEqual(bgpEvpnProblem(bad, RANGES), { key: "content.af.vpn.routeTargetInvalid", values: { value: "banana" } });
  });

  it("checks the lab rules", () => {
    const key = (patch: Partial<typeof full>) => bgpEvpnProblem({ ...full, ...patch }, RANGES)?.key ?? null;
    assert.equal(key({}), null);
    assert.equal(key({ advertise_pip: "2001:db8::1" }), "content.af.evpn.advertisePipInvalid");
    assert.equal(key({ advertise_pip: "192.0.2.07" }), "content.af.evpn.advertisePipInvalid");
    assert.equal(key({ ead_es_frag_evi_limit: "1001" }), "content.af.evpn.eviLimitRange");
    assert.equal(key({ rd: "banana" }), "content.af.vpn.rdInvalid");
    assert.equal(key({ mac_vrf_soo: "banana" }), "content.af.evpn.sooInvalid");
    assert.equal(key({ vnis: [{ ...full.vnis[0], vni: "" }] }), "content.af.evpn.vniRequired");
    assert.equal(key({ vnis: [{ ...full.vnis[1], vni: "0" }] }), "content.af.evpn.vniRange");
    assert.equal(key({ vnis: [{ ...full.vnis[1], vni: "16777216" }] }), "content.af.evpn.vniRange");
    assert.equal(key({ vnis: [full.vnis[1], { ...full.vnis[1], vni: "0200" }] }), "content.af.evpn.vniDuplicate");
    assert.equal(key({ vnis: [{ ...full.vnis[0], rd: "banana" }] }), "content.af.evpn.vniRdInvalid");
    // A VNI's rd and route targets need advertise-all-vni; the global ones and a bare VNI do not.
    assert.equal(key({ flags: [] }), "content.af.evpn.vniNeedsAdvertiseAllVni");
    assert.equal(key({ flags: [], vnis: [full.vnis[1], { ...full.vnis[0], rd: "", route_target_both: [], route_target_import: [], route_target_export: [] }] }), null);
    // A row left wholly blank is dropped, not refused.
    assert.equal(key({ vnis: [...full.vnis, { ...full.vnis[1], vni: " " }] }), null);
  });
});

describe("BMP", () => {
  it("creates a target, edits by leaf and clears leaves", () => {
    assert.deepEqual(bgpBmpTargetOps(null, { name: " B1 ", address: "192.0.2.50", port: "05000", min_retry: "", max_retry: "" }), [
      { op: "set_bmp_target", value: "B1" },
      { op: "set_bmp_target_address", value: "B1,192.0.2.50" },
      { op: "set_bmp_target_port", value: "B1,5000" },
    ]);
    assert.deepEqual(bgpBmpTargetOps(BMP_FULL, bgpBmpTargetForm(BMP_FULL)), []);
    assert.deepEqual(bgpBmpTargetOps(BMP_FULL, { ...bgpBmpTargetForm(BMP_FULL), port: "", max_retry: "3000" }), [
      { op: "delete_bmp_target_port", value: "B1" },
      { op: "set_bmp_target_max_retry", value: "B1,3000" },
    ]);
    assert.deepEqual(bgpBmpMirrorBufferOps(null, "0"), [{ op: "set_bmp_mirror_buffer_limit", value: "0" }]);
    assert.deepEqual(bgpBmpMirrorBufferOps(0, ""), [{ op: "delete_bmp_mirror_buffer_limit" }]);
    assert.deepEqual(bgpBmpMirrorBufferOps(10, "010"), []);
  });

  it("needs an address, a free name and values in range", () => {
    const context = { ranges: RANGES, configuredNames: ["B1"] };
    const form = bgpBmpTargetForm(BMP_FULL);
    assert.equal(bgpBmpTargetProblem(BMP_FULL, form, context), null);
    assert.deepEqual(bgpBmpTargetProblem(null, form, context), { key: "content.bmpTargetExists", values: { name: "B1" } });
    assert.deepEqual(bgpBmpTargetProblem(BMP_FULL, { ...form, address: "" }, context), { key: "form.ipAddressInvalid", fieldKey: "content.address" });
    assert.deepEqual(bgpBmpTargetProblem(BMP_FULL, { ...form, min_retry: "99" }, context), {
      key: "form.rangeInvalid", values: { min: 100, max: 86400000 }, fieldKey: "content.bmp.minRetry",
    });
  });
});
