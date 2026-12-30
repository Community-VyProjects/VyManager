import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { BgpAddressFamily, BgpAddressFamilyVpn } from "./bgp";
import {
  bgpAfDistanceForm,
  bgpAfDistanceOps,
  bgpAfDistanceProblem,
  bgpAfVpnForm,
  bgpAfVpnOps,
  bgpAfVpnProblem,
  bgpAggregateDeleteOps,
  bgpAggregateFlagOps,
  bgpAggregateProblem,
  bgpAggregateRouteMapOps,
  bgpBmpMirrorBufferOps,
  bgpBmpMonitorOps,
  bgpBmpTargetDeleteOps,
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
  bgpNetworkDeleteOps,
  bgpNetworkPathLimitOps,
  bgpNetworkRouteMapOps,
  bgpNetworkProblem,
  bgpOverviewForm,
  bgpOverviewOps,
  bgpOverviewProblem,
  bgpConfederationPatch,
  bgpParametersForm,
  bgpParametersOps,
  bgpParametersProblem,
  bgpPathLimitProblem,
  bgpRedistributeAddOps,
  bgpRedistributeDeleteOps,
  bgpRedistributeLeafOps,
  bgpRedistributeMetricProblem,
  bgpSrv6Ops,
  bgpSrv6Problem,
  BLANK_NETWORK,
  evpnListId,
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
  VPN_EMPTY,
} from "./bgp-test-fixtures";

const SERVED = { ranges: RANGES, labelKeywords: ["auto"], sidKeywords: ["auto"] };

const AFI = "ipv4-unicast";
const NETWORK = { prefix: "10.0.0.0/24", route_map: null, backdoor: false, path_limit: null, label: null, rd: null };

/** The loaded family under test. It holds a network, so an edit of another card never empties it. */
const af = (patch: Partial<BgpAddressFamily> = {}): BgpAddressFamily => addressFamily(AFI, { networks: [NETWORK], ...patch });

const TRIO = { distance_external: 20, distance_internal: 200, distance_local: 200 };

function distance(form: Partial<BgpAfDistanceForm>, loaded: BgpAddressFamily = af()) {
  const full = { ...bgpAfDistanceForm(loaded), ...form };
  return { problem: bgpAfDistanceProblem(AFI, full, RANGES)?.key ?? null, ops: bgpAfDistanceOps([loaded], AFI, full) };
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
    // The same against a family that is not configured yet.
    assert.deepEqual(bgpAfDistanceOps([], AFI, { external: "20", internal: "200", local: "200", prefixes: [] }).length, 3);
  });

  it("emits nothing for an unchanged or untouched form", () => {
    const loaded = af({ ...TRIO, distance_prefixes: [{ prefix: "10.0.0.0/8", distance: 90 }] });
    assert.deepEqual(distance({}, loaded).ops, []);
    assert.deepEqual(distance({}).ops, []);
    assert.deepEqual(distance({ prefixes: [{ prefix: " ", distance: "" }] }).ops, []);
    assert.deepEqual(bgpAfDistanceOps([], AFI, bgpAfDistanceForm(undefined)), []);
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
  });

  it("matches a prefix by its network, not its text, and names a loaded one as it is stored", () => {
    const loaded = addressFamily("ipv6-unicast", { ...TRIO, distance_prefixes: [{ prefix: "2001:DB8::/32", distance: 90 }] });
    const form = bgpAfDistanceForm(loaded);
    // Another spelling of the stored prefix is the stored prefix.
    assert.deepEqual(bgpAfDistanceOps([loaded], "ipv6-unicast", { ...form, prefixes: [{ prefix: "2001:db8:0::/32", distance: "90" }] }), []);
    assert.deepEqual(bgpAfDistanceOps([loaded], "ipv6-unicast", { ...form, prefixes: [{ prefix: "2001:db8::/32", distance: "91" }] }), [
      { op: "set_af_distance_prefix", value: "ipv6-unicast,2001:DB8::/32,91" },
    ]);
    assert.deepEqual(bgpAfDistanceOps([loaded], "ipv6-unicast", { ...form, prefixes: [] }), [
      { op: "delete_af_distance_prefix", value: "ipv6-unicast,2001:DB8::/32" },
    ]);
    assert.equal(
      bgpAfDistanceProblem("ipv6-unicast", { ...form, prefixes: [{ prefix: "2001:db8::/32", distance: "1" }, { prefix: "2001:DB8:0::/32", distance: "2" }] }, RANGES)?.key,
      "content.af.distancePrefixDuplicate",
    );
  });

  it("checks ranges and prefixes", () => {
    const trio = { external: "20", internal: "200", local: "200" };
    assert.deepEqual(bgpAfDistanceProblem(AFI, { ...trio, local: "256", prefixes: [] }, RANGES), {
      key: "rangeError", values: { min: 1, max: 255 }, fieldKey: "content.params.distance.local", sectionKey: "content.af.distanceTitle",
    });
    assert.equal(distance({ ...trio, external: "0" }).problem, "rangeError");
    assert.equal(distance({ ...trio, prefixes: [{ prefix: "10.0.0.1/8", distance: "90" }] }).problem, "content.af.distancePrefixInvalid");
    assert.equal(distance({ ...trio, prefixes: [{ prefix: "", distance: "90" }] }).problem, "content.af.distancePrefixRequired");
    assert.equal(distance({ ...trio, prefixes: [{ prefix: "10.0.0.0/8", distance: "" }] }).problem, "content.af.distancePrefixValueRange");
    assert.equal(
      distance({ ...trio, prefixes: [{ prefix: "10.0.0.0/8", distance: "1" }, { prefix: " 10.0.0.0/8", distance: "2" }] }).problem,
      "content.af.distancePrefixDuplicate",
    );
  });

  it("clears the highest node the edit leaves empty: distance, the family, the address-family node", () => {
    const cleared = { external: "", internal: " ", local: "" };
    assert.deepEqual(distance(cleared, af(TRIO)).ops, [{ op: "delete_af_distance", value: AFI }]);
    const only = addressFamily(AFI, TRIO);
    const other = addressFamily("ipv6-unicast", { networks: [{ ...NETWORK, prefix: "2001:db8::/32" }] });
    assert.deepEqual(bgpAfDistanceOps([only, other], AFI, { ...cleared, prefixes: [] }), [{ op: "delete_af", value: AFI }]);
    assert.deepEqual(bgpAfDistanceOps([only], AFI, { ...cleared, prefixes: [] }), [{ op: "delete_address_family" }]);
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

function vpn(form: Partial<ReturnType<typeof bgpAfVpnForm>>, loaded: BgpAddressFamilyVpn = VPN_EMPTY) {
  const full = { ...bgpAfVpnForm(loaded), ...form };
  return { problem: bgpAfVpnProblem(full, SERVED)?.key ?? null, ops: bgpAfVpnOps([af({ vpn: loaded })], AFI, full) };
}

describe("bgpAfVpn", () => {
  it("sets every VPN leaf of an empty address family, trimmed; a route-target list is one value", () => {
    const { problem, ops } = vpn({
      export_vpn: true,
      import_vpn: true,
      label_vpn_export: " auto ",
      label_vpn_per_nexthop: true,
      sid_vpn_export: " 0100 ",
      nexthop_vpn_export: " 192.0.2.1 ",
      rd_vpn_export: " 65001:10 ",
      route_target_vpn_import: [" 65001:1 ", "65001:2"],
      route_target_vpn_export: ["192.0.2.1:7"],
      route_map_vpn_import: "RM-IN",
      route_map_vpn_export: "RM-OUT",
    });
    assert.equal(problem, null);
    assert.deepEqual(ops, [
      { op: "set_af_export_vpn", value: AFI },
      { op: "set_af_import_vpn", value: AFI },
      { op: "set_af_label_vpn_export", value: `${AFI},auto` },
      { op: "set_af_label_vpn_allocation_mode_per_nexthop", value: AFI },
      { op: "set_af_nexthop_vpn_export", value: `${AFI},192.0.2.1` },
      { op: "set_af_rd_vpn_export", value: `${AFI},65001:10` },
      { op: "set_af_route_map_vpn_import", value: `${AFI},RM-IN` },
      { op: "set_af_route_map_vpn_export", value: `${AFI},RM-OUT` },
      { op: "set_af_route_target_vpn_import", value: `${AFI},65001:1 65001:2` },
      { op: "set_af_route_target_vpn_export", value: `${AFI},192.0.2.1:7` },
      { op: "set_af_sid_vpn_export", value: `${AFI},100` },
    ]);
  });

  it("reads a stored route-target value into its list and merges a typed-but-not-added one", () => {
    const loaded = { ...VPN_EMPTY, route_target_vpn_import: " 65001:1   65001:2 " };
    const form = bgpAfVpnForm(loaded);
    assert.deepEqual(form.route_target_vpn_import, ["65001:1", "65001:2"]);
    assert.deepEqual(vpn({}, loaded).ops, []);
    const typed = { drafts: { route_target_vpn_import: " 65001:3 " } };
    assert.deepEqual(vpn(typed, loaded).ops, [{ op: "set_af_route_target_vpn_import", value: `${AFI},65001:1 65001:2 65001:3` }]);
    assert.equal(vpn({ drafts: { route_target_vpn_import: "bad" } }, loaded).problem, "content.af.vpn.routeTargetInvalid");
    assert.equal(vpn({ drafts: { route_target_vpn_both: "65001:9" } }, loaded).problem, "content.af.vpn.routeTargetBothConflict");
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
      { route_target_vpn_both: ["65001:1"] }, { route_target_vpn_import: ["65001:1"] }, { route_target_vpn_export: ["65001:1"] },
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

  it("sets and edits sid vpn export and checks its range", () => {
    assert.deepEqual(vpn({ sid_vpn_export: "7" }, { ...VPN_EMPTY, sid_vpn_export: "auto" }).ops, [
      { op: "set_af_sid_vpn_export", value: `${AFI},7` },
    ]);
    assert.deepEqual(bgpAfVpnProblem({ ...bgpAfVpnForm(VPN_EMPTY), sid_vpn_export: "0" }, SERVED), {
      key: "content.af.vpn.sidInvalid", values: { min: 1, max: 1048575 }, lists: { keywords: ["auto"] },
    });
    assert.equal(vpn({ sid_vpn_export: "1048576" }).problem, "content.af.vpn.sidInvalid");
    assert.equal(vpn({ sid_vpn_export: "1048575" }).problem, null);
    assert.equal(vpn({ sid_vpn_export: "auto" }).problem, null);
  });

  const LOADED: BgpAddressFamilyVpn = {
    ...VPN_EMPTY,
    export_vpn: true,
    import_vpn: true,
    label_vpn_export: "100",
    label_vpn_per_nexthop: true,
    nexthop_vpn_export: "192.0.2.1",
    rd_vpn_export: "65001:10",
    route_target_vpn_import: "65001:1 65001:2",
    route_target_vpn_export: "65001:3",
    route_map_vpn_import: "RM-IN",
    route_map_vpn_export: "RM-OUT",
    sid_vpn_export: "auto",
  };

  it("emits nothing for an untouched or padded-equal form", () => {
    assert.deepEqual(vpn({}, LOADED).ops, []);
    assert.deepEqual(vpn({ rd_vpn_export: " 65001:10 ", label_vpn_export: "0100" }, LOADED).ops, []);
  });

  it("diffs the import vrf list one entry at a time", () => {
    assert.deepEqual(vpn({ import_vrfs: ["GREEN", "RED"] }, { ...VPN_EMPTY, import_vrfs: ["BLUE", "GREEN"] }).ops, [
      { op: "delete_af_import_vrf", value: `${AFI},BLUE` },
      { op: "set_af_import_vrf", value: `${AFI},RED` },
    ]);
  });

  it("clears one leaf with its own delete while a sibling keeps the container", () => {
    assert.deepEqual(vpn({ label_vpn_export: "", route_map_vpn_import: "", route_target_vpn_export: [] }, LOADED).ops, [
      { op: "delete_af_label_vpn_export", value: AFI },
      { op: "delete_af_route_map_vpn_import", value: AFI },
      { op: "delete_af_route_target_vpn_export", value: AFI },
    ]);
    assert.deepEqual(vpn({ label_vpn_per_nexthop: false }, LOADED).ops, [{ op: "delete_af_label_vpn_allocation_mode", value: AFI }]);
  });

  it("clears the highest container an emptied leaf leaves bare (lab: a leaf delete leaves its parent)", () => {
    const one = (form: Parameters<typeof vpn>[0]) => vpn(form, LOADED).ops;
    assert.deepEqual(one({ export_vpn: false }), [{ op: "delete_af_export", value: AFI }]);
    assert.deepEqual(one({ import_vpn: false }), [{ op: "delete_af_import", value: AFI }]);
    assert.deepEqual(one({ rd_vpn_export: "" }), [{ op: "delete_af_rd", value: AFI }]);
    assert.deepEqual(one({ nexthop_vpn_export: " " }), [{ op: "delete_af_nexthop", value: AFI }]);
    assert.deepEqual(one({ sid_vpn_export: "" }), [{ op: "delete_af_sid", value: AFI }]);
    assert.deepEqual(one({ label_vpn_export: "", label_vpn_per_nexthop: false }), [{ op: "delete_af_label", value: AFI }]);
    assert.deepEqual(one({ route_map_vpn_import: "", route_map_vpn_export: "" }), [{ op: "delete_af_route_map", value: AFI }]);
    assert.deepEqual(one({ route_target_vpn_import: [], route_target_vpn_export: [] }), [{ op: "delete_af_route_target", value: AFI }]);
  });

  it("deletes `route-map vpn` or `route-map vrf` alone when the other one keeps `route-map`", () => {
    const vrf = { ...VPN_EMPTY, route_map_vrf_import: "RM-VRF" };
    assert.deepEqual(vpn({ route_map_vrf_import: "", route_map_vpn_import: "RM-IN" }, vrf).ops, [
      { op: "delete_af_route_map_vrf", value: AFI },
      { op: "set_af_route_map_vpn_import", value: `${AFI},RM-IN` },
    ]);
    const leak = { ...VPN_EMPTY, route_map_vpn_import: "RM-IN", route_map_vpn_export: "RM-OUT" };
    assert.deepEqual(vpn({ route_map_vpn_import: "", route_map_vpn_export: "", route_map_vrf_import: "RM-VRF" }, leak).ops, [
      { op: "delete_af_route_map_vpn", value: AFI },
      { op: "set_af_route_map_vrf_import", value: `${AFI},RM-VRF` },
    ]);
    assert.deepEqual(vpn({ route_map_vrf_import: "" }, vrf).ops, [{ op: "delete_af_route_map", value: AFI }]);
  });

  it("deletes the family when the edit empties it, and the address-family node with the last family", () => {
    const only = addressFamily(AFI, { vpn: LOADED });
    const other = addressFamily("ipv6-unicast", { networks: [{ ...NETWORK, prefix: "2001:db8::/32" }] });
    assert.deepEqual(bgpAfVpnOps([only, other], AFI, bgpAfVpnForm(undefined)), [{ op: "delete_af", value: AFI }]);
    assert.deepEqual(bgpAfVpnOps([only], AFI, bgpAfVpnForm(undefined)), [{ op: "delete_address_family" }]);
    // A family that keeps a leaf of another card stays: each emptied container goes on its own.
    assert.deepEqual(vpn(bgpAfVpnForm(undefined), LOADED).ops.map((op) => op.op), [
      "delete_af_export", "delete_af_import", "delete_af_label", "delete_af_nexthop", "delete_af_rd", "delete_af_route_map",
      "delete_af_route_target", "delete_af_sid",
    ]);
  });

  it("moves route targets from both to import and export, deletes first", () => {
    const loaded = { ...VPN_EMPTY, route_target_vpn_both: "65001:1 65001:2" };
    const { problem, ops } = vpn({ route_target_vpn_both: [], route_target_vpn_import: ["65001:1"], route_target_vpn_export: ["65001:2"] }, loaded);
    assert.equal(problem, null);
    assert.deepEqual(ops, [
      { op: "delete_af_route_target_vpn_both", value: AFI },
      { op: "set_af_route_target_vpn_import", value: `${AFI},65001:1` },
      { op: "set_af_route_target_vpn_export", value: `${AFI},65001:2` },
    ]);
  });

  it("refuses both with import or export", () => {
    assert.equal(vpn({ route_target_vpn_both: ["65001:3"] }, LOADED).problem, "content.af.vpn.routeTargetBothConflict");
  });

  it("checks label, next hop, rd and route targets", () => {
    assert.equal(vpn({ label_vpn_export: "1048576" }).problem, "content.af.vpn.labelInvalid");
    assert.equal(vpn({ label_vpn_export: "1048575" }).problem, null);
    assert.equal(vpn({ nexthop_vpn_export: "eth0" }).problem, "content.af.vpn.nexthopInvalid");
    assert.equal(vpn({ nexthop_vpn_export: "2001:db8::1" }).problem, null);
    assert.equal(vpn({ rd_vpn_export: "65001" }).problem, "content.af.vpn.rdInvalid");
    assert.deepEqual(bgpAfVpnProblem({ ...bgpAfVpnForm(undefined), route_target_vpn_export: ["65001:1", "bad"] }, SERVED), {
      key: "content.af.vpn.routeTargetInvalid", values: { value: "bad" },
    });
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
    assert.deepEqual(bgpOverviewOps(loaded, { systemAs: "065002", routerId: "192.0.2.1", keepalive: "", holdtime: "0" }), [
      { op: "set_system_as", value: "65002" },
      { op: "delete_timers_keepalive" },
      { op: "set_timers_holdtime", value: "0" },
    ]);
  });

  it("deletes the timers node when both timers go, and parameters when the router id was all it held", () => {
    const form = bgpOverviewForm(loaded);
    assert.deepEqual(bgpOverviewOps(loaded, { ...form, keepalive: "", holdtime: " " }), [{ op: "delete_timers" }]);
    assert.deepEqual(bgpOverviewOps(loaded, { ...form, holdtime: "" }), [{ op: "delete_timers_holdtime" }]);
    assert.deepEqual(bgpOverviewOps(loaded, { ...form, routerId: "" }), [{ op: "delete_parameters" }]);
    // A leaf of the parameters tab keeps the node: only the router id goes.
    const shared = { ...loaded, parameters: parameters({ router_id: "192.0.2.1", cluster_id: "192.0.2.9" }) };
    assert.deepEqual(bgpOverviewOps(shared, { ...form, routerId: "" }), [{ op: "delete_parameters_router_id" }]);
    const flagged = { ...loaded, parameters: parameters({ router_id: "192.0.2.1", graceful_shutdown: true }) };
    assert.deepEqual(bgpOverviewOps(flagged, { ...form, routerId: "" }), [{ op: "delete_parameters_router_id" }]);
  });

  it("needs the system AS and checks ranges and the router id", () => {
    const form = bgpOverviewForm(loaded);
    assert.equal(bgpOverviewProblem(form, RANGES), null);
    assert.deepEqual(bgpOverviewProblem({ ...form, systemAs: " " }, RANGES), { key: "content.systemAsRequired" });
    assert.deepEqual(bgpOverviewProblem({ ...form, systemAs: "4294967295" }, RANGES), {
      key: "rangeError", values: { min: 1, max: 4294967294 }, fieldKey: "content.overview.systemAs",
    });
    assert.deepEqual(bgpOverviewProblem({ ...form, keepalive: "0" }, RANGES), {
      key: "rangeError", values: { min: 1, max: 65535 }, fieldKey: "content.overview.keepalive",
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
    assert.deepEqual(bgpListenProblem({ limit: "5001", ranges: [] }, RANGES), {
      key: "rangeError", values: { min: 1, max: 5000 }, fieldKey: "content.overview.connectionLimit",
    });
    assert.equal(key([{ prefix: "", peerGroup: "PG" }]), "content.listen.prefixRequired");
    assert.equal(key([{ prefix: "10.9.0.1/24", peerGroup: "PG" }]), "content.listen.prefixInvalid");
    assert.equal(key([{ prefix: "2001:db8::/64", peerGroup: "PG" }, { prefix: "2001:DB8:0::/64", peerGroup: "PG" }]), "content.listen.prefixDuplicate");
    assert.equal(key([{ prefix: "10.9.0.0/24", peerGroup: " " }]), "content.listen.peerGroupRequired");
  });
});

describe("srv6, sid and interfaces", () => {
  it("clears the locator with the srv6 node and the per-VRF SID with the sid node", () => {
    const loaded = { srv6_locator: "LOC", sid_vpn_per_vrf_export: "auto" };
    assert.deepEqual(bgpSrv6Ops({ srv6_locator: null, sid_vpn_per_vrf_export: null }, { locator: " LOC ", sidExport: "0100" }), [
      { op: "set_srv6_locator", value: "LOC" },
      { op: "set_sid_vpn_per_vrf_export", value: "100" },
    ]);
    assert.deepEqual(bgpSrv6Ops(loaded, { locator: "", sidExport: "" }), [{ op: "delete_srv6" }, { op: "delete_sid" }]);
    assert.deepEqual(bgpSrv6Ops(loaded, { locator: "LOC", sidExport: "auto" }), []);
  });

  it("takes a keyword or an index in range; the locator is a pick, a stored one outside the list is kept", () => {
    const served = { ranges: RANGES, sidKeywords: ["auto"] };
    assert.equal(bgpSrv6Problem({ locator: "LOC", sidExport: "auto" }, served), null);
    assert.equal(bgpSrv6Problem({ locator: "LOC", sidExport: "1048575" }, served), null);
    assert.deepEqual(bgpSrv6Problem({ locator: "", sidExport: "0" }, served), {
      key: "content.af.vpn.sidInvalid", values: { min: 1, max: 1048575 }, lists: { keywords: ["auto"] },
    });
    assert.equal(bgpSrv6Problem({ locator: "", sidExport: "any" }, served)?.key, "content.af.vpn.sidInvalid");
    assert.equal(bgpSrv6Problem({ locator: "NOT-CONFIGURED", sidExport: "" }, served), null);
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
    bgpParametersOps(parameters({ ...KEPT, ...was }), bgpParametersForm(parameters({ ...KEPT, ...was, ...now })));
  /** A leaf that stays through every edit, so the parameters node does. */
  const KEPT = { cluster_id: "192.0.2.9" };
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

  it("deletes the parameters node when the form ends empty, and each emptied container while a leaf stays", () => {
    assert.deepEqual(bgpParametersOps(PARAMETERS_FULL, bgpParametersForm(parameters())), [{ op: "delete_parameters" }]);
    // The router id (the overview's leaf) keeps the node.
    const withId = { ...PARAMETERS_FULL, router_id: "192.0.2.1" };
    const ops = names(bgpParametersOps(withId, bgpParametersForm(parameters())));
    for (const op of [
      "delete_parameters_cluster_id",
      "delete_parameters_default",
      "delete_parameters_bestpath",
      "delete_parameters_update_delay",
      "delete_parameters_distance",
      "delete_parameters_graceful_restart",
      "delete_parameters_conditional_advertisement",
      "delete_parameters_tcp_keepalive",
      "delete_parameters_dampening",
      "delete_parameters_confederation",
      "delete_parameters_minimum_holdtime",
      "delete_parameters_labeled_unicast",
    ]) {
      assert.ok(ops.includes(op), op);
    }
    assert.ok(ops.every((op) => op.startsWith("delete_")));
    // One op per emptied container: nothing below it is sent beside it.
    for (const below of ["delete_parameters_distance_global", "delete_parameters_distance_prefix", "delete_parameters_confederation_peers", "delete_parameters_bestpath_med"]) {
      assert.ok(!ops.includes(below), below);
    }
  });

  it("deletes default, update-delay, distance and confederation as the highest node an edit empties", () => {
    assert.deepEqual(save({ default_local_pref: 200 }, { default_local_pref: null }), [{ op: "delete_parameters_default" }]);
    const delay = { update_delay_establish_wait: 10, update_delay_max_delay: 20 };
    assert.deepEqual(save(delay, { update_delay_establish_wait: null, update_delay_max_delay: null }), [{ op: "delete_parameters_update_delay" }]);
    assert.deepEqual(save(delay, { update_delay_establish_wait: null }), [{ op: "delete_parameters_update_delay_establish_wait" }]);
    const distance = { distance_global: { external: 20, internal: 200, local: 200 }, distance_prefixes: [{ prefix: "10.0.0.0/8", distance: 90 }] };
    const noTrio = { external: null, internal: null, local: null };
    assert.deepEqual(save(distance, { distance_global: noTrio, distance_prefixes: [] }), [{ op: "delete_parameters_distance" }]);
    assert.deepEqual(save(distance, { distance_global: noTrio }), [{ op: "delete_parameters_distance_global" }]);
    assert.deepEqual(save(distance, { distance_prefixes: [] }), [{ op: "delete_parameters_distance_prefix", value: "10.0.0.0/8" }]);
    const confederation = { identifier: 65100, peers: ["65101"] };
    assert.deepEqual(save({ confederation }, { confederation: { identifier: null, peers: [] } }), [{ op: "delete_parameters_confederation" }]);
    assert.deepEqual(save({ confederation }, { confederation: { identifier: null, peers: ["65101"] } }), [
      { op: "delete_parameters_confederation_identifier" },
    ]);
    assert.deepEqual(save({ confederation }, { confederation: { identifier: 65100, peers: [] } }), [{ op: "delete_parameters_confederation_peers" }]);
    assert.deepEqual(save({ conditional_advertisement_timer: 60 }, { conditional_advertisement_timer: null }), [
      { op: "delete_parameters_conditional_advertisement" },
    ]);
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
    const typed = { ...form, confederation: { ...form.confederation, peersDraft: " 065103 " } };
    assert.deepEqual(bgpParametersOps(parameters({ confederation }), typed), [{ op: "set_parameters_confederation_peers", value: "65103" }]);
    assert.equal(bgpParametersProblem(bgpConfig({ parameters: parameters({ confederation }) }), typed, RANGES), null);
    // A listed peer typed with a leading zero is that peer: nothing is sent.
    const padded = { ...form, confederation: { ...form.confederation, peersDraft: "065101" } };
    assert.deepEqual(bgpParametersOps(parameters({ confederation }), padded), []);
    assert.equal(bgpParametersProblem(bgpConfig({ parameters: parameters({ confederation }) }), padded, RANGES), null);
    const bad = { ...form, confederation: { ...form.confederation, peersDraft: "0" } };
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
    assert.equal(key({ distance_prefixes: [{ prefix: "2001:db8::/32", distance: 90 }] }), "content.af.distancePrefixInvalid");
    assert.equal(
      key({ distance_prefixes: [{ prefix: "10.0.0.0/8", distance: 90 }, { prefix: "10.0.0.0/8", distance: 91 }] }),
      "content.af.distancePrefixDuplicate",
    );
    assert.equal(key({ cluster_id: "10.0.0.01" }), "form.ipv4Invalid");
    assert.deepEqual(bgpParametersProblem(config, bgpParametersForm(parameters({ tcp_keepalive: { ...tcp, probes: 31 } })), RANGES), {
      key: "rangeError", values: { min: 1, max: 30 }, fieldKey: "content.params.tcpKeepalive.probes", sectionKey: "content.params.tcpKeepalive.title",
    });
    assert.equal(key({ minimum_holdtime: 0 }), "rangeError");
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
      key: "rangeError", values: { min: 0, max: 255 }, fieldKey: "content.af.pathLimit",
    });
    const labeled = { ...BLANK_NETWORK, prefix: "10.9.0.0/24", label: "1048576" };
    assert.deepEqual(bgpNetworkProblem("ipv4-vpn", ["network label"], [], labeled, RANGES), {
      key: "rangeError", values: { min: 0, max: 1048575 }, fieldKey: "content.af.label",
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
    assert.deepEqual(bgpPathLimitProblem("1.5", RANGES), { key: "rangeError", values: { min: 0, max: 255 }, fieldKey: "content.af.pathLimit" });
  });

  it("redistributes a protocol or a table with its optional leaves", () => {
    assert.deepEqual(bgpRedistributeAddOps("ipv4-unicast", { protocol: "static" }, "", ""), [{ op: "set_af_redistribute", value: "ipv4-unicast,static" }]);
    assert.deepEqual(bgpRedistributeAddOps("ipv4-unicast", { table: "100" }, " RM ", "010"), [
      { op: "set_af_redistribute_table", value: "ipv4-unicast,100" },
      { op: "set_af_redistribute_table_route_map", value: "ipv4-unicast,100,RM" },
      { op: "set_af_redistribute_table_metric", value: "ipv4-unicast,100,10" },
    ]);
  });

  it("edits the route-map of a configured network: changed is one set, cleared one delete, untouched nothing", () => {
    const stored = { prefix: "2001:DB8::/32", route_map: "RM" };
    assert.deepEqual(bgpNetworkRouteMapOps("ipv6-unicast", stored, " RM2 "), [
      { op: "set_af_network_route_map", value: "ipv6-unicast,2001:DB8::/32,RM2" },
    ]);
    assert.deepEqual(bgpNetworkRouteMapOps("ipv6-unicast", stored, " "), [{ op: "delete_af_network_route_map", value: "ipv6-unicast,2001:DB8::/32" }]);
    assert.deepEqual(bgpNetworkRouteMapOps("ipv6-unicast", stored, "RM"), []);
    assert.deepEqual(bgpNetworkRouteMapOps("ipv6-unicast", { ...stored, route_map: null }, ""), []);
    assert.deepEqual(bgpNetworkRouteMapOps("ipv6-unicast", { ...stored, route_map: null }, "RM"), [
      { op: "set_af_network_route_map", value: "ipv6-unicast,2001:DB8::/32,RM" },
    ]);
  });

  it("edits the route-map and metric of a configured redistribute source, a table named as it is stored", () => {
    const connected = { protocol: "connected", route_map: "RM", metric: "10", table: null };
    const table = { protocol: "table", route_map: "RM", metric: "10", table: "010" };
    for (const [row, name, at] of [[connected, "af_redistribute", `${AFI},connected`], [table, "af_redistribute_table", `${AFI},010`]] as const) {
      assert.deepEqual(bgpRedistributeLeafOps(AFI, row, "route_map", "RM2"), [{ op: `set_${name}_route_map`, value: `${at},RM2` }]);
      assert.deepEqual(bgpRedistributeLeafOps(AFI, row, "route_map", ""), [{ op: `delete_${name}_route_map`, value: at }]);
      assert.deepEqual(bgpRedistributeLeafOps(AFI, row, "route_map", " RM "), []);
      assert.deepEqual(bgpRedistributeLeafOps(AFI, row, "metric", "020"), [{ op: `set_${name}_metric`, value: `${at},20` }]);
      assert.deepEqual(bgpRedistributeLeafOps(AFI, row, "metric", " "), [{ op: `delete_${name}_metric`, value: at }]);
      // Padding alone is no change.
      assert.deepEqual(bgpRedistributeLeafOps(AFI, row, "metric", "010"), []);
      assert.deepEqual(bgpRedistributeLeafOps(AFI, { ...row, metric: null, route_map: null }, "metric", ""), []);
    }
    assert.deepEqual(bgpRedistributeMetricProblem("0", RANGES), {
      key: "rangeError", values: { min: 1, max: 4294967295 }, fieldKey: "content.af.metric",
    });
    assert.equal(bgpRedistributeMetricProblem("", RANGES), null);
  });

  it("edits as-set, summary-only and the route-map of a configured aggregate", () => {
    const stored = { prefix: "2001:DB8::/32", as_set: true, summary_only: false, route_map: "RM" };
    const at = "ipv6-unicast,2001:DB8::/32";
    assert.deepEqual(bgpAggregateRouteMapOps("ipv6-unicast", stored, "RM2"), [{ op: "set_af_aggregate_address_route_map", value: `${at},RM2` }]);
    assert.deepEqual(bgpAggregateRouteMapOps("ipv6-unicast", stored, ""), [{ op: "delete_af_aggregate_address_route_map", value: at }]);
    assert.deepEqual(bgpAggregateRouteMapOps("ipv6-unicast", stored, "RM"), []);
    assert.deepEqual(bgpAggregateFlagOps("ipv6-unicast", stored, "as_set", false), [{ op: "delete_af_aggregate_address_as_set", value: at }]);
    assert.deepEqual(bgpAggregateFlagOps("ipv6-unicast", stored, "as_set", true), []);
    assert.deepEqual(bgpAggregateFlagOps("ipv6-unicast", stored, "summary_only", true), [{ op: "set_af_aggregate_address_summary_only", value: at }]);
    assert.deepEqual(bgpAggregateFlagOps("ipv6-unicast", { ...stored, summary_only: true }, "summary_only", false), [
      { op: "delete_af_aggregate_address_summary_only", value: at },
    ]);
    assert.deepEqual(bgpAggregateFlagOps("ipv6-unicast", stored, "summary_only", false), []);
  });

  it("takes a new aggregate that is a network of the family and not configured yet", () => {
    const stored = [{ prefix: "2001:DB8::/32" }];
    assert.equal(bgpAggregateProblem("ipv6-unicast", stored, " 2001:db8:1::/48 "), null);
    assert.deepEqual(bgpAggregateProblem("ipv6-unicast", stored, "10.0.0.0/8"), {
      key: "content.prefixInvalid", values: { prefix: "10.0.0.0/8", afi: "ipv6-unicast" },
    });
    assert.deepEqual(bgpAggregateProblem(AFI, [], "10.0.0.1/8"), { key: "content.prefixInvalid", values: { prefix: "10.0.0.1/8", afi: AFI } });
    // Another spelling of a configured prefix is the same aggregate.
    assert.deepEqual(bgpAggregateProblem("ipv6-unicast", stored, "2001:db8:0::/32"), {
      key: "content.aggregateExists", values: { prefix: "2001:db8:0::/32" },
    });
    assert.equal(bgpAggregateProblem(AFI, [{ prefix: "10.0.0.0/8" }], "10.0.0.0/16"), null);
  });

  it("removes a table row with its delete, the family with its last row, the address-family node with the last family", () => {
    const row = { prefix: "10.0.0.0/24", route_map: null, backdoor: false, path_limit: null, label: null, rd: null };
    const aggregate = { prefix: "10.0.0.0/16", as_set: false, summary_only: false, route_map: null };
    const connected = { protocol: "connected", route_map: null, metric: null, table: null };
    const table = { protocol: "table", route_map: null, metric: null, table: "0100" };
    const full = addressFamily(AFI, { networks: [row], aggregate_addresses: [aggregate], redistribute: [connected, table] });
    assert.deepEqual(bgpNetworkDeleteOps([full], AFI, row.prefix), [{ op: "delete_af_network", value: `${AFI},10.0.0.0/24` }]);
    assert.deepEqual(bgpAggregateDeleteOps([full], AFI, aggregate.prefix), [{ op: "delete_af_aggregate_address", value: `${AFI},10.0.0.0/16` }]);
    assert.deepEqual(bgpRedistributeDeleteOps([full], AFI, { protocol: "connected" }), [{ op: "delete_af_redistribute", value: `${AFI},connected` }]);
    // The stored table spelling names it.
    assert.deepEqual(bgpRedistributeDeleteOps([full], AFI, { table: "0100" }), [{ op: "delete_af_redistribute_table", value: `${AFI},0100` }]);
    // The last source out, while the family keeps another leaf: the redistribute node (lab: the row delete leaves it bare).
    for (const [rows, source] of [[[connected], { protocol: "connected" }], [[table], { table: "0100" }]] as const) {
      const last = addressFamily(AFI, { networks: [row], redistribute: [...rows] });
      assert.deepEqual(bgpRedistributeDeleteOps([last], AFI, source), [{ op: "delete_af_redistribute_all", value: AFI }]);
    }
    // A protocol and a table are both sources: either keeps the node for the other.
    const sources = addressFamily(AFI, { redistribute: [connected, { ...connected, protocol: "static" }] });
    assert.deepEqual(bgpRedistributeDeleteOps([sources], AFI, { protocol: "static" }), [{ op: "delete_af_redistribute", value: `${AFI},static` }]);
    const other = addressFamily("ipv6-unicast", { networks: [{ ...row, prefix: "2001:db8::/32" }] });
    for (const [only, ops] of [
      [addressFamily(AFI, { networks: [row] }), (families: BgpAddressFamily[]) => bgpNetworkDeleteOps(families, AFI, row.prefix)],
      [addressFamily(AFI, { aggregate_addresses: [aggregate] }), (families: BgpAddressFamily[]) => bgpAggregateDeleteOps(families, AFI, aggregate.prefix)],
      [addressFamily(AFI, { redistribute: [table] }), (families: BgpAddressFamily[]) => bgpRedistributeDeleteOps(families, AFI, { table: "0100" })],
    ] as const) {
      assert.deepEqual(ops([only, other]), [{ op: "delete_af", value: AFI }]);
      assert.deepEqual(ops([only]), [{ op: "delete_address_family" }]);
    }
    // A second row of the same table keeps the family.
    const two = addressFamily(AFI, { networks: [row, { ...row, prefix: "10.1.0.0/24" }] });
    assert.deepEqual(bgpNetworkDeleteOps([two], AFI, row.prefix), [{ op: "delete_af_network", value: `${AFI},10.0.0.0/24` }]);
  });

  it("clears maximum-paths with the node when both go, and the family when that was all it held", () => {
    const paths = { maximum_paths_ebgp: 4, maximum_paths_ibgp: 4 };
    assert.deepEqual(bgpMaximumPathsOps([af(paths)], AFI, { ebgp: "04", ibgp: "" }), [{ op: "delete_af_maximum_paths_ibgp", value: AFI }]);
    assert.deepEqual(bgpMaximumPathsOps([af(paths)], AFI, { ebgp: "", ibgp: "" }), [{ op: "delete_af_maximum_paths", value: AFI }]);
    assert.deepEqual(bgpMaximumPathsOps([addressFamily(AFI, paths)], AFI, { ebgp: "", ibgp: "" }), [{ op: "delete_address_family" }]);
    assert.deepEqual(bgpMaximumPathsOps([], AFI, { ebgp: "", ibgp: "" }), []);
    assert.deepEqual(bgpMaximumPathsProblem({ ebgp: "257", ibgp: "" }, RANGES), { key: "rangeError", values: { min: 1, max: 256 }, fieldKey: "content.af.ebgp", sectionKey: "content.af.maximumPaths" });
  });

  it("removes one local-install interface with its delete; the last one takes the flowspec family (all it holds)", () => {
    const FLOW = "ipv4-flowspec";
    const installed = addressFamily(FLOW, { local_install: true, local_install_interfaces: ["eth0", "eth1"] });
    const other = af();
    assert.deepEqual(bgpLocalInstallOps([], FLOW, ["eth0"]), [{ op: "set_af_local_install_interface", value: `${FLOW},eth0` }]);
    assert.deepEqual(bgpLocalInstallOps([installed], FLOW, ["eth1", "eth2"]), [
      { op: "delete_af_local_install_interface", value: `${FLOW},eth0` },
      { op: "set_af_local_install_interface", value: `${FLOW},eth2` },
    ]);
    assert.deepEqual(bgpLocalInstallOps([installed, other], FLOW, []), [{ op: "delete_af", value: FLOW }]);
    assert.deepEqual(bgpLocalInstallOps([installed], FLOW, []), [{ op: "delete_address_family" }]);
    // A loaded bare node, and a loaded bare family, are cleaned by the next save that leaves them empty.
    assert.deepEqual(bgpLocalInstallOps([addressFamily(FLOW, { local_install: true }), other], FLOW, []), [{ op: "delete_af", value: FLOW }]);
    assert.deepEqual(bgpLocalInstallOps([addressFamily(FLOW), other], FLOW, []), [{ op: "delete_af", value: FLOW }]);
    assert.deepEqual(bgpLocalInstallOps([other], FLOW, []), []);
  });
});

describe("l2vpn-evpn", () => {
  const loaded = addressFamily("l2vpn-evpn", { evpn_flags: ["advertise-all-vni", "rt-auto-derive"], evpn: EVPN_FULL });
  const full = bgpEvpnForm(loaded);
  const blank = bgpEvpnForm(undefined);
  const names = (ops: { op: string }[]) => ops.map((op) => op.op);

  it("sends nothing unchanged, every leaf against nothing, and one delete for an emptied address family", () => {
    assert.deepEqual(bgpEvpnOps([loaded], full), []);
    const ops = bgpEvpnOps([], full);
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
    assert.deepEqual(bgpEvpnOps([loaded, af()], blank), [{ op: "delete_af_l2vpn_evpn" }]);
    assert.deepEqual(bgpEvpnOps([loaded], blank), [{ op: "delete_address_family" }]);
    assert.deepEqual(bgpEvpnOps([], blank), []);
  });

  it("deletes the highest container an edit leaves empty, and never one that keeps a leaf", () => {
    const edit = (patch: Partial<typeof full>) => bgpEvpnOps([loaded], { ...full, ...patch });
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
    assert.deepEqual(names(bgpEvpnOps([bare], { ...bgpEvpnForm(bare), rd: "65001:1" })), [
      "delete_af_l2vpn_evpn_advertise",
      "delete_af_l2vpn_evpn_default_originate",
      "delete_af_l2vpn_evpn_flooding",
      "delete_af_l2vpn_evpn_mac_vrf",
      "delete_af_l2vpn_evpn_ead_es_frag",
      "delete_af_l2vpn_evpn_route_target",
      "delete_af_l2vpn_evpn_ead_es_route_target",
      "set_af_l2vpn_evpn_rd",
    ]);
    // `advertise ipv4` bare beside a kept ipv6 unicast: only the bare family goes.
    const half = addressFamily("l2vpn-evpn", { evpn: { ...EVPN_EMPTY, advertise: true, advertise_ipv4: true, advertise_ipv6: true, advertise_ipv6_unicast: true } });
    assert.deepEqual(bgpEvpnOps([half], { ...bgpEvpnForm(half), rd: "65001:1" }), [
      { op: "delete_af_l2vpn_evpn_advertise_ipv4" },
      { op: "set_af_l2vpn_evpn_rd", value: "65001:1" },
    ]);
  });

  it("edits VNIs: a removed one with its delete, a new one normalized", () => {
    const vnis = full.vnis;
    const edit = (rows: typeof vnis) => bgpEvpnOps([loaded], { ...full, vnis: rows });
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
  });

  it("names a loaded VNI by its stored spelling in every op, and normalizes and range-checks only a new one (lab: `0100` is its own tag)", () => {
    const stored = { ...EVPN_FULL.vnis[1], vni: "0100" };
    const padded = addressFamily("l2vpn-evpn", { evpn_flags: ["advertise-all-vni"], evpn: { ...EVPN_EMPTY, vnis: [stored] } });
    const form = bgpEvpnForm(padded);
    assert.equal(form.vnis[0].vni, "0100");
    const save = (rows: typeof form.vnis) => bgpEvpnOps([padded], { ...form, vnis: rows });
    // Every child op carries the stored text, whether the row still reads `0100` or was retyped as `100`.
    for (const typed of ["0100", "100", " 0100 "]) {
      const row = { ...form.vnis[0], vni: typed, advertise_svi_ip: true, advertise_default_gw: true, rd: "65001:1", route_target_both: ["65001:2"], route_target_import: ["65001:3"], route_target_export: ["65001:4"] };
      assert.equal(bgpEvpnProblem(padded, { ...form, vnis: [row] }, RANGES), null, typed);
      assert.deepEqual(save([row]), [
        { op: "set_af_l2vpn_evpn_vni_advertise_default_gw", value: "0100" },
        { op: "set_af_l2vpn_evpn_vni_advertise_svi_ip", value: "0100" },
        { op: "set_af_l2vpn_evpn_vni_rd", value: "0100,65001:1" },
        { op: "set_af_l2vpn_evpn_vni_route_target_both", value: "0100,65001:2" },
        { op: "set_af_l2vpn_evpn_vni_route_target_import", value: "0100,65001:3" },
        { op: "set_af_l2vpn_evpn_vni_route_target_export", value: "0100,65001:4" },
      ], typed);
    }
    // Its deletes too: a child leaf, and the tag itself.
    const set = { ...stored, advertise_svi_ip: true, rd: "65001:1", route_target: true, route_target_import: ["65001:3"] };
    const filled = addressFamily("l2vpn-evpn", { evpn_flags: ["advertise-all-vni"], evpn: { ...EVPN_EMPTY, vnis: [set] } });
    const filledForm = bgpEvpnForm(filled);
    assert.deepEqual(bgpEvpnOps([filled], { ...filledForm, vnis: [{ ...filledForm.vnis[0], advertise_svi_ip: false, rd: "", route_target_import: [] }] }), [
      { op: "delete_af_l2vpn_evpn_vni_advertise_svi_ip", value: "0100" },
      { op: "delete_af_l2vpn_evpn_vni_rd", value: "0100" },
      { op: "delete_af_l2vpn_evpn_vni_route_target", value: "0100" },
    ]);
    assert.deepEqual(save([]), [{ op: "delete_af_l2vpn_evpn_vni", value: "0100" }]);
    // A new VNI beside it is normalized and range-checked; the stored one is neither.
    assert.deepEqual(save([form.vnis[0], { ...form.vnis[0], vni: "0300" }]), [{ op: "set_af_l2vpn_evpn_vni", value: "300" }]);
    const key = (vni: string) => bgpEvpnProblem(padded, { ...form, vnis: [form.vnis[0], { ...form.vnis[0], vni }] }, RANGES)?.key ?? null;
    assert.equal(key("0300"), null);
    assert.equal(key("16777216"), "content.af.evpn.vniRange");
    assert.equal(key("0"), "content.af.evpn.vniRange");
    // The stored VNI's number typed again is the stored VNI, twice.
    assert.equal(key("100"), "content.af.evpn.vniDuplicate");
    // `100` and `0100` both stored are two tags: each row names its own.
    const twins = addressFamily("l2vpn-evpn", { evpn: { ...EVPN_EMPTY, vnis: [stored, { ...stored, vni: "100" }] } });
    const twinForm = bgpEvpnForm(twins);
    assert.equal(bgpEvpnProblem(twins, twinForm, RANGES), null);
    assert.deepEqual(bgpEvpnOps([twins], { ...twinForm, vnis: [twinForm.vnis[0], { ...twinForm.vnis[1], advertise_svi_ip: true }] }), [
      { op: "set_af_l2vpn_evpn_vni_advertise_svi_ip", value: "100" },
    ]);
  });

  it("merges a typed-but-not-added route target into the save and the check", () => {
    const typed = { ...blank, drafts: { [evpnListId("route_target_export")]: " 65001:9 " } };
    assert.deepEqual(bgpEvpnOps([], typed), [{ op: "set_af_l2vpn_evpn_route_target_export", value: "65001:9" }]);
    const bad = { ...blank, drafts: { [evpnListId("route_target_export")]: "banana" } };
    assert.deepEqual(bgpEvpnProblem(undefined, bad, RANGES), { key: "content.af.vpn.routeTargetInvalid", values: { value: "banana" } });
  });

  it("checks the lab rules", () => {
    const key = (patch: Partial<typeof full>) => bgpEvpnProblem(loaded, { ...full, ...patch }, RANGES)?.key ?? null;
    assert.equal(key({}), null);
    assert.equal(key({ advertise_pip: "2001:db8::1" }), "content.af.evpn.advertisePipInvalid");
    assert.equal(key({ advertise_pip: "192.0.2.07" }), "content.af.evpn.advertisePipInvalid");
    assert.deepEqual(bgpEvpnProblem(loaded, { ...full, ead_es_frag_evi_limit: "1001" }, RANGES), {
      key: "rangeError", values: { min: 1, max: 1000 }, fieldKey: "content.af.evpn.eviLimit",
    });
    assert.equal(key({ rd: "banana" }), "content.af.vpn.rdInvalid");
    assert.equal(key({ mac_vrf_soo: "banana" }), "content.af.evpn.sooInvalid");
    assert.equal(key({ vnis: [{ ...full.vnis[0], vni: "" }] }), "content.af.evpn.vniRequired");
    assert.deepEqual(bgpEvpnProblem(loaded, { ...full, vnis: [{ ...full.vnis[1], vni: "0" }] }, RANGES), {
      key: "content.af.evpn.vniRange", values: { vni: "0", min: 1, max: 16777215 },
    });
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
  });

  const bmp = (mirror_buffer_limit: number | null, ...targets: (typeof BMP_FULL)[]) => ({ mirror_buffer_limit, targets });

  it("clears the mirror buffer limit or a target with its delete, and the bmp node with its last child", () => {
    assert.deepEqual(bgpBmpMirrorBufferOps(bmp(null), "0"), [{ op: "set_bmp_mirror_buffer_limit", value: "0" }]);
    assert.deepEqual(bgpBmpMirrorBufferOps(null, "0"), [{ op: "set_bmp_mirror_buffer_limit", value: "0" }]);
    assert.deepEqual(bgpBmpMirrorBufferOps(bmp(10), "010"), []);
    assert.deepEqual(bgpBmpMirrorBufferOps(bmp(0, BMP_FULL), ""), [{ op: "delete_bmp_mirror_buffer_limit" }]);
    assert.deepEqual(bgpBmpMirrorBufferOps(bmp(0), ""), [{ op: "delete_bmp" }]);
    const second = { ...BMP_FULL, name: "B2" };
    assert.deepEqual(bgpBmpTargetDeleteOps(bmp(null, BMP_FULL, second), "B1"), [{ op: "delete_bmp_target", value: "B1" }]);
    assert.deepEqual(bgpBmpTargetDeleteOps(bmp(10, BMP_FULL), "B1"), [{ op: "delete_bmp_target", value: "B1" }]);
    assert.deepEqual(bgpBmpTargetDeleteOps(bmp(null, BMP_FULL), "B1"), [{ op: "delete_bmp" }]);
  });

  it("switches a monitor policy off with the highest node it empties: the policy, its family, the monitor node", () => {
    const monitors = [
      { afi: "ipv4-unicast", policy: "pre-policy" },
      { afi: "ipv4-unicast", policy: "post-policy" },
      { afi: "ipv6-unicast", policy: "pre-policy" },
    ];
    const target = { ...BMP_FULL, monitors };
    assert.deepEqual(bgpBmpMonitorOps(BMP_FULL, "ipv4-unicast", "pre-policy", true), [{ op: "set_bmp_target_monitor", value: "B1,ipv4-unicast,pre-policy" }]);
    assert.deepEqual(bgpBmpMonitorOps(target, "ipv6-unicast", "post-policy", true), [{ op: "set_bmp_target_monitor", value: "B1,ipv6-unicast,post-policy" }]);
    assert.deepEqual(bgpBmpMonitorOps(target, "ipv4-unicast", "pre-policy", true), []);
    assert.deepEqual(bgpBmpMonitorOps(target, "ipv4-unicast", "pre-policy", false), [{ op: "delete_bmp_target_monitor", value: "B1,ipv4-unicast,pre-policy" }]);
    assert.deepEqual(bgpBmpMonitorOps(target, "ipv6-unicast", "pre-policy", false), [{ op: "delete_bmp_target_monitor_afi", value: "B1,ipv6-unicast" }]);
    assert.deepEqual(bgpBmpMonitorOps({ ...BMP_FULL, monitors: monitors.slice(2) }, "ipv6-unicast", "pre-policy", false), [
      { op: "delete_bmp_target_monitor_all", value: "B1" },
    ]);
    assert.deepEqual(bgpBmpMonitorOps(BMP_FULL, "ipv4-unicast", "pre-policy", false), []);
  });

  it("needs an address, a free name and values in range", () => {
    const context = { ranges: RANGES, configuredNames: ["B1"] };
    const form = bgpBmpTargetForm(BMP_FULL);
    assert.equal(bgpBmpTargetProblem(BMP_FULL, form, context), null);
    assert.deepEqual(bgpBmpTargetProblem(null, form, context), { key: "content.bmpTargetExists", values: { name: "B1" } });
    assert.deepEqual(bgpBmpTargetProblem(BMP_FULL, { ...form, address: "" }, context), { key: "form.ipAddressInvalid", fieldKey: "content.address" });
    assert.deepEqual(bgpBmpTargetProblem(BMP_FULL, { ...form, min_retry: "99" }, context), {
      key: "rangeError", values: { min: 100, max: 86400000 }, fieldKey: "content.bmp.minRetry",
    });
  });
});

describe("confederation peers chip editor", () => {
  it("keeps both writes of an add: the new peer and the cleared add box, in either order", () => {
    const form = bgpParametersForm(parameters({ confederation: { identifier: 65100, peers: ["65101"] } }));
    const typed = { ...form, confederation: { ...form.confederation, peersDraft: "65102" } };
    const apply = (f: typeof form, patch: ReturnType<typeof bgpConfederationPatch>) => ({ ...f, ...patch(f) });
    const peers = bgpConfederationPatch({ peers: ["65101", "65102"] });
    const cleared = bgpConfederationPatch({ peersDraft: "" });
    const expected = { identifier: "65100", peers: ["65101", "65102"], peersDraft: "" };
    assert.deepEqual(apply(apply(typed, peers), cleared).confederation, expected);
    assert.deepEqual(apply(apply(typed, cleared), peers).confederation, expected);
    // The screen sends both through it, and the section editor applies a function to the form it holds then.
    const screen = readFileSync(fileURLToPath(new URL("../../components/bgp/BgpContent.tsx", import.meta.url)), "utf8");
    assert.ok(screen.includes("onChange={(peers) => updateParams(bgpConfederationPatch({ peers }))}"));
    assert.ok(screen.includes("onDraftChange={(peersDraft) => updateParams(bgpConfederationPatch({ peersDraft }))}"));
    const editor = readFileSync(fileURLToPath(new URL("../../components/ui/section-editor.tsx", import.meta.url)), "utf8");
    assert.ok(editor.includes('...(typeof patch === "function" ? patch(prev) : patch)'));
  });
});
