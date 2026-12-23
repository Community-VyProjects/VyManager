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
  return { problem: bgpAfDistanceProblem(AFI, full)?.key ?? null, ops: bgpAfDistanceOps(AFI, loaded, full) };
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
    const v6 = (prefix: string) => bgpAfDistanceProblem("ipv6-unicast", { ...trio, prefixes: [{ prefix, distance: "90" }] });
    assert.equal(v6("2001:db8::/32"), null);
    assert.deepEqual(v6("10.0.0.0/8"), { key: "content.af.distancePrefixInvalid", values: { prefix: "10.0.0.0/8", family: "IPv6" } });
    assert.equal(bgpAfDistanceProblem("ipv6-multicast", { ...trio, prefixes: [{ prefix: "2001:db8::/48", distance: "90" }] }), null);
    assert.deepEqual(bgpAfDistanceProblem("ipv4-multicast", { ...trio, prefixes: [{ prefix: "2001:db8::/32", distance: "90" }] }), {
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
  return { problem: bgpAfVpnProblem(full)?.key ?? null, ops: bgpAfVpnOps(AFI, loaded, full) };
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
    assert.deepEqual(bgpAfVpnProblem({ ...bgpAfVpnForm(NO_VPN), sid_vpn_export: "0" }), {
      key: "content.af.vpn.sidInvalid", values: { min: 1, max: 1048575 },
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

