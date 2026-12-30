import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  arpProblem,
  arpSaveOps,
  deleteArpEntryOps,
  deleteMrouteOps,
  deleteNeighborProxyOps,
  deleteRoutingTableOps,
  deleteStaticRouteOps,
  emptyInterface,
  emptyNextHop,
  mrouteFields,
  mrouteProblem,
  mrouteSaveOps,
  neighborProxyProblem,
  neighborProxySaveOps,
  routeMapSaveOps,
  routingTableProblem,
  routingTableSaveOps,
  staticRouteFields,
  staticRouteProblem,
  staticRouteSaveOps,
  type StaticRouteFeatures,
  type StaticRouteFields,
} from "./static-routes-save-ops";
import { StaticRoutesService, type MulticastRoute, type StaticRoute, type StaticRouteRanges } from "./static-routes";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";

const V14: StaticRouteFeatures = { ipv4Segments: false, bfdSourceProfile: true, dhcpInterfaceMulti: false };
const V15: StaticRouteFeatures = { ipv4Segments: true, bfdSourceProfile: false, dhcpInterfaceMulti: true };
/** As the capabilities serve them. */
const RANGES: StaticRouteRanges = {
  distance: { min: 1, max: 255 },
  tag: { min: 1, max: 4294967295 },
  table: { min: 1, max: 200 },
};
const GLOBAL = { kind: "global" as const };
/** Text a number input reported as "" or a parse turned into another number. */
const BAD_NUMBERS = ["64e", "1e3", "2.5", "-1", "50abc", "0"];

function route(partial: Partial<StaticRoute> = {}): StaticRoute {
  return {
    destination: "198.51.100.0/24",
    description: null,
    next_hops: [],
    interfaces: [],
    blackhole: false,
    reject: false,
    dhcp_interfaces: [],
    route_type: "ipv4",
    ...partial,
  };
}

function nh(address: string, partial: Partial<StaticRoute["next_hops"][number]> = {}) {
  return { address, disable: false, bfd_enable: false, bfd_multi_hop: false, bfd_multi_hop_sources: [], ...partial };
}

function edit(loaded: StaticRoute, change: (f: StaticRouteFields) => StaticRouteFields) {
  const original = staticRouteFields(loaded);
  return { original, updated: change(structuredClone(original)) };
}

describe("static route save ops", () => {
  it("creates a route node first, then its leaves", () => {
    const updated = staticRouteFields(null);
    updated.destination = " 198.51.100.0/24 ";
    updated.description = "T-desc,comma";
    updated.nextHops = [{ ...emptyNextHop(), address: "192.0.2.1", distance: "10" }];
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", null, updated, V15), [
      { op: "set_ipv4_route", value: "198.51.100.0/24" },
      { op: "set_ipv4_route_description", value: "198.51.100.0/24,T-desc,comma" },
      { op: "set_ipv4_route_next_hop", value: "198.51.100.0/24,192.0.2.1" },
      { op: "set_ipv4_route_next_hop_distance", value: "198.51.100.0/24,192.0.2.1,10" },
    ]);
  });

  it("emits nothing for an untouched edit", () => {
    const loaded = route({
      description: "x",
      next_hops: [nh("192.0.2.1", { distance: 5, bfd_enable: true, bfd_profile: "T-P" })],
      interfaces: [{ interface: "eth1", disable: true }],
      blackhole: true,
      blackhole_tag: 7,
      dhcp_interfaces: ["eth2"],
    });
    const { original, updated } = edit(loaded, (f) => f);
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", original, updated, V15), []);
  });

  it("deletes cleared leaves and keeps the next-hop", () => {
    const loaded = route({ next_hops: [nh("192.0.2.1", { distance: 5, vrf: "T-V", interface: "eth0" })] });
    const { original, updated } = edit(loaded, (f) => {
      f.nextHops[0] = { ...f.nextHops[0], distance: "", vrf: " ", interface: "" };
      return f;
    });
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", original, updated, V15), [
      { op: "delete_ipv4_route_next_hop_distance", value: "198.51.100.0/24,192.0.2.1" },
      { op: "delete_ipv4_route_next_hop_interface", value: "198.51.100.0/24,192.0.2.1" },
      { op: "delete_ipv4_route_next_hop_vrf", value: "198.51.100.0/24,192.0.2.1" },
    ]);
  });

  it("removes a next-hop and an interface the user dropped", () => {
    const loaded = route({ next_hops: [nh("192.0.2.1"), nh("192.0.2.2")], interfaces: [{ interface: "eth1", disable: false }] });
    const { original, updated } = edit(loaded, (f) => ({ ...f, nextHops: f.nextHops.slice(1), interfaces: [] }));
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", original, updated, V15), [
      { op: "delete_ipv4_route_next_hop", value: "198.51.100.0/24,192.0.2.1" },
      { op: "delete_ipv4_route_interface", value: "198.51.100.0/24,eth1" },
    ]);
  });

  it("turning BFD off deletes the bfd node only", () => {
    const loaded = route({ next_hops: [nh("192.0.2.1", { bfd_enable: true, bfd_profile: "T-P", bfd_multi_hop: true })] });
    const { original, updated } = edit(loaded, (f) => {
      f.nextHops[0].bfd = false;
      return f;
    });
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", original, updated, V15), [
      { op: "delete_ipv4_route_next_hop_bfd", value: "198.51.100.0/24,192.0.2.1" },
    ]);
  });

  it("1.5 multi-hop source is one leaf: a set replaces it, a clear deletes it", () => {
    const loaded = route({ next_hops: [nh("192.0.2.1", {
      bfd_enable: true, bfd_multi_hop: true, bfd_multi_hop_sources: [{ address: "192.0.2.9" }],
    })] });
    const changed = edit(loaded, (f) => {
      f.nextHops[0].sources = [{ address: "192.0.2.10", profile: "" }];
      return f;
    });
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", changed.original, changed.updated, V15), [
      { op: "set_ipv4_route_next_hop_bfd_multi_hop_source", value: "198.51.100.0/24,192.0.2.1,192.0.2.10" },
    ]);
    const cleared = edit(loaded, (f) => {
      f.nextHops[0].sources = [];
      return f;
    });
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", cleared.original, cleared.updated, V15), [
      { op: "delete_ipv4_route_next_hop_bfd_multi_hop_source", value: "198.51.100.0/24,192.0.2.1,192.0.2.9" },
    ]);
  });

  it("1.4 multi-hop sources are tags: only the removed one is deleted, profiles diff per source", () => {
    const loaded = route({
      next_hops: [nh("192.0.2.1", {
        bfd_enable: true,
        bfd_multi_hop: true,
        bfd_multi_hop_sources: [
          { address: "192.0.2.9", profile: "T-P" },
          { address: "192.0.2.8", profile: null },
        ],
      })],
    });
    const { original, updated } = edit(loaded, (f) => {
      f.nextHops[0].sources = [
        { address: "192.0.2.8", profile: "T-P" },
        { address: " 192.0.2.10 ", profile: "T-Q" },
      ];
      return f;
    });
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", original, updated, V14), [
      { op: "delete_ipv4_route_next_hop_bfd_multi_hop_source", value: "198.51.100.0/24,192.0.2.1,192.0.2.9" },
      { op: "set_ipv4_route_next_hop_bfd_multi_hop_source_profile", value: "198.51.100.0/24,192.0.2.1,192.0.2.8,T-P" },
      { op: "set_ipv4_route_next_hop_bfd_multi_hop_source", value: "198.51.100.0/24,192.0.2.1,192.0.2.10" },
      { op: "set_ipv4_route_next_hop_bfd_multi_hop_source_profile", value: "198.51.100.0/24,192.0.2.1,192.0.2.10,T-Q" },
    ]);
  });

  it("1.5 source-address must match the route family; 1.4 takes either", () => {
    const f = staticRouteFields(null);
    f.destination = "198.51.100.0/24";
    f.nextHops = [{ ...emptyNextHop(), address: "192.0.2.1", bfd: true, multiHop: true,
      sources: [{ address: "2001:db8::9", profile: "" }] }];
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V15, RANGES)?.problem, "sourceInvalid");
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V14, RANGES), null);
    f.nextHops[0].sources = [{ address: "192.0.2.9", profile: "" }, { address: "192.0.2.9", profile: "T-P" }];
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V14, RANGES)?.problem, "sourceDuplicate");
    f.nextHops[0].sources = [{ address: "", profile: "T-P" }];
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V14, RANGES)?.problem, "sourceRequired");
    f.nextHops[0].sources = [{ address: "192.0.2.09", profile: "" }];
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V14, RANGES)?.problem, "sourceInvalid");
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V15, RANGES)?.problem, "sourceInvalid");
  });

  it("IPv4 segments are emitted only where the device has them", () => {
    const updated = staticRouteFields(null);
    updated.destination = "198.51.100.0/24";
    updated.nextHops = [{ ...emptyNextHop(), address: "192.0.2.1", segments: "fc00::1" }];
    const ops14 = staticRouteSaveOps(GLOBAL, "ipv4", null, updated, V14).map((o) => o.op);
    const ops15 = staticRouteSaveOps(GLOBAL, "ipv4", null, updated, V15).map((o) => o.op);
    assert.ok(!ops14.includes("set_ipv4_route_next_hop_segments"));
    assert.ok(ops15.includes("set_ipv4_route_next_hop_segments"));
    const ops6 = staticRouteSaveOps(GLOBAL, "ipv6", null, { ...updated, destination: "2001:db8:100::/48",
      nextHops: [{ ...emptyNextHop(), address: "2001:db8::1", segments: "fc00::1" }] }, V14).map((o) => o.op);
    assert.ok(ops6.includes("set_ipv6_route_next_hop_segments"));
  });

  it("switching blackhole to reject deletes one and sets the other", () => {
    const loaded = route({ blackhole: true, blackhole_distance: 9 });
    const { original, updated } = edit(loaded, (f) => ({ ...f, blackhole: false, reject: true, rejectTag: "3" }));
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", original, updated, V15), [
      { op: "delete_ipv4_route_blackhole", value: "198.51.100.0/24" },
      { op: "set_ipv4_route_reject", value: "198.51.100.0/24" },
      { op: "set_ipv4_route_reject_tag", value: "198.51.100.0/24,3" },
    ]);
  });

  it("1.4 DHCP interface is one value: a set replaces it, a clear deletes it", () => {
    const loaded = route({ dhcp_interfaces: ["eth1"] });
    const changed = edit(loaded, (f) => ({ ...f, dhcpInterfaces: ["eth2"] }));
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", changed.original, changed.updated, V14), [
      { op: "set_ipv4_route_dhcp_interface", value: "198.51.100.0/24,eth2" },
    ]);
    const cleared = edit(loaded, (f) => ({ ...f, dhcpInterfaces: [] }));
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", cleared.original, cleared.updated, V14), [
      { op: "delete_ipv4_route_dhcp_interface", value: "198.51.100.0/24,eth1" },
    ]);
  });

  it("diffs DHCP interfaces as a multi leaf on 1.5", () => {
    const loaded = route({ dhcp_interfaces: ["eth1", "eth2"] });
    const { original, updated } = edit(loaded, (f) => ({ ...f, dhcpInterfaces: ["eth2", "eth3"] }));
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv4", original, updated, V15), [
      { op: "delete_ipv4_route_dhcp_interface", value: "198.51.100.0/24,eth1" },
      { op: "set_ipv4_route_dhcp_interface", value: "198.51.100.0/24,eth3" },
    ]);
  });

  it("table and VRF scopes prefix the same leaves", () => {
    const updated = staticRouteFields(null);
    updated.destination = "2001:db8:100::/48";
    updated.interfaces = [{ ...emptyInterface(), interface: "eth1", vrf: "default" }];
    assert.deepEqual(staticRouteSaveOps({ kind: "table", tableId: 10 }, "ipv6", null, updated, V15), [
      { op: "set_table_ipv6_route", value: "10,2001:db8:100::/48" },
      { op: "set_table_ipv6_route_interface", value: "10,2001:db8:100::/48,eth1" },
      { op: "set_table_ipv6_route_interface_vrf", value: "10,2001:db8:100::/48,eth1,default" },
    ]);
    assert.deepEqual(staticRouteSaveOps({ kind: "vrf", vrf: "T-V" }, "ipv6", null, updated, V15), [
      { op: "set_vrf_static_route6", value: "T-V,2001:db8:100::/48" },
      { op: "set_vrf_static_route6_interface", value: "T-V,2001:db8:100::/48,eth1" },
      { op: "set_vrf_static_route6_interface_vrf", value: "T-V,2001:db8:100::/48,eth1,default" },
    ]);
    assert.deepEqual(deleteStaticRouteOps({ kind: "vrf", vrf: "T-V" }, "ipv4", "198.51.100.0/24"), [
      { op: "delete_vrf_static_route", value: "T-V,198.51.100.0/24" },
    ]);
  });

  it("rejects what the lab would refuse", () => {
    const f = staticRouteFields(null);
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V15, RANGES)?.problem, "destinationRequired");
    f.destination = "198.51.100.0/24";
    assert.equal(staticRouteProblem(null, f, "ipv4", ["198.51.100.0/24"], V15, RANGES)?.problem, "destinationExists");
    f.nextHops = [{ ...emptyNextHop(), address: "192.0.2.1", distance: "256" }];
    assert.deepEqual(staticRouteProblem(null, f, "ipv4", [], V15, RANGES), { problem: "range", params: { min: 1, max: 255, name: "192.0.2.1" }, field: "distance" });
    f.nextHops = [{ ...emptyNextHop(), address: "192.0.2.1" }, { ...emptyNextHop(), address: " 192.0.2.1" }];
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V15, RANGES)?.problem, "nextHopDuplicate");
    f.nextHops = [{ ...emptyNextHop(), distance: "4" }];
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V15, RANGES)?.problem, "nextHopAddressRequired");
    f.nextHops = [];
    for (const [family, destination] of [["ipv4", "198.51.100.1/24"], ["ipv6", "2001:db8:100::1/48"], ["ipv4", "010.0.0.0/8"], ["ipv4", "10.0.0.0/08"], ["ipv6", "2001:db8::/032"]] as const) {
      assert.equal(staticRouteProblem(null, { ...f, destination }, family, [], V15, RANGES)?.problem, "destinationInvalid");
    }
    f.nextHops = [{ ...emptyNextHop(), address: "192.0.2.01" }];
    assert.equal(staticRouteProblem(null, { ...f, destination: "198.51.100.0/24" }, "ipv4", [], V15, RANGES)?.problem, "nextHopAddressInvalid");
    f.nextHops = [];
    for (const [family, destination] of [["ipv4", "198.51.100.0/24"], ["ipv6", "2001:db8:100::/48"], ["ipv6", "::/0"]] as const) {
      assert.equal(staticRouteProblem(null, { ...f, destination }, family, [], V15, RANGES), null);
    }
    f.blackhole = true;
    f.reject = true;
    assert.equal(staticRouteProblem(null, f, "ipv4", [], V15, RANGES)?.problem, "blackholeAndReject");
  });

  it("refuses an IPv6 next-hop with a zone or a dotted tail and compares IPv6 by its key", () => {
    const f = { ...staticRouteFields(null), destination: "2001:db8:100::/48" };
    for (const address of ["fe80::1%eth0", "::ffff:192.0.2.1", "2001:db8::1.2.3.4"]) {
      const bad = { ...f, nextHops: [{ ...emptyNextHop(), address }] };
      assert.equal(staticRouteProblem(null, bad, "ipv6", [], V15, RANGES)?.problem, "nextHopAddressInvalid", address);
    }
    const twice = { ...f, nextHops: [{ ...emptyNextHop(), address: "2001:db8::1" }, { ...emptyNextHop(), address: "2001:DB8:0::1" }] };
    assert.equal(staticRouteProblem(null, twice, "ipv6", [], V15, RANGES)?.problem, "nextHopDuplicate");
    assert.deepEqual(staticRouteProblem(null, { ...f, destination: "2001:DB8:100:0::/48" }, "ipv6", ["2001:db8:100::/48"], V15, RANGES), { problem: "destinationExists", params: { name: "2001:db8:100::/48" } });
    const loaded = route({ destination: "2001:db8:100::/48", route_type: "ipv6", next_hops: [nh("2001:DB8::1")] });
    const respelled = edit(loaded, (u) => ({ ...u, nextHops: u.nextHops.map((hop) => ({ ...hop, address: "2001:db8::1" })) }));
    assert.deepEqual(staticRouteSaveOps(GLOBAL, "ipv6", respelled.original, respelled.updated, V15), []);
  });
});

describe("numeric route leaves", () => {
  const form = { ...staticRouteFields(null), destination: "198.51.100.0/24" };
  const problem = (over: Partial<StaticRouteFields>) => staticRouteProblem(null, { ...form, ...over }, "ipv4", [], V15, RANGES);

  it("refuses bad text in every distance and tag", () => {
    for (const bad of [...BAD_NUMBERS, "4294967296"]) {
      const distance = { problem: "range", params: { min: 1, max: 255 }, field: "distance" };
      const tag = { problem: "range", params: { min: 1, max: 4294967295 }, field: "tag" };
      assert.deepEqual(problem({ nextHops: [{ ...emptyNextHop(), address: "192.0.2.1", distance: bad }] }), { ...distance, params: { ...distance.params, name: "192.0.2.1" } }, bad);
      assert.deepEqual(problem({ interfaces: [{ ...emptyInterface(), interface: "eth1", distance: bad }] }), { ...distance, params: { ...distance.params, name: "eth1" } }, bad);
      assert.deepEqual(problem({ blackhole: true, blackholeDistance: bad }), distance, bad);
      assert.deepEqual(problem({ blackhole: true, blackholeTag: bad }), tag, bad);
      assert.deepEqual(problem({ reject: true, rejectDistance: bad }), distance, bad);
      assert.deepEqual(problem({ reject: true, rejectTag: bad }), tag, bad);
    }
    assert.equal(problem({ blackhole: true, blackholeDistance: "0255", blackholeTag: "04294967295" }), null);
  });

  it("padding is no change, and a new value is sent without it, in every scope", () => {
    const loaded = route({
      next_hops: [nh("192.0.2.1", { distance: 10 })],
      interfaces: [{ interface: "eth1", distance: 20, disable: false }],
      blackhole: true, blackhole_distance: 30, blackhole_tag: 40,
    });
    const typed = (hop: string, iface: string, distance: string, tag: string) =>
      edit(loaded, (f) => ({
        ...f,
        nextHops: [{ ...f.nextHops[0], distance: hop }],
        interfaces: [{ ...f.interfaces[0], distance: iface }],
        blackholeDistance: distance,
        blackholeTag: tag,
      }));
    const values = (scope: Parameters<typeof staticRouteSaveOps>[0], { original, updated }: ReturnType<typeof typed>) =>
      staticRouteSaveOps(scope, "ipv4", original, updated, V15).map((entry) => entry.value);
    for (const [scope, prefix] of [
      [GLOBAL, ""], [{ kind: "table", tableId: 10 }, "10,"], [{ kind: "vrf", vrf: "T-V" }, "T-V,"],
    ] as const) {
      const key = `${prefix}198.51.100.0/24`;
      assert.deepEqual(values(scope, typed("010", "020", "030", "0040")), [], scope.kind);
      assert.deepEqual(values(scope, typed("011", "021", "031", "0041")),
        [`${key},192.0.2.1,11`, `${key},eth1,21`, `${key},31`, `${key},41`], scope.kind);
    }
  });
});

describe("routing table, route-map, ARP and neighbor proxy ops", () => {
  it("a new table id is a whole number in range, compared by its number", () => {
    for (const tableId of [...BAD_NUMBERS, "201"]) {
      assert.deepEqual(routingTableProblem(null, { tableId, description: "" }, [], RANGES), { problem: "tableIdRange", params: { min: 1, max: 200 } }, tableId);
    }
    assert.deepEqual(routingTableProblem(null, { tableId: "010", description: "" }, [10], RANGES), { problem: "tableExists", params: { name: "10" } });
    // A stored table is named as loaded.
    assert.deepEqual(routingTableSaveOps({ tableId: "010", description: "" }, { tableId: "010", description: "x" }), [
      { op: "set_table_description", value: "010,x" },
    ]);
  });

  it("table create and description clear", () => {
    assert.deepEqual(routingTableSaveOps(null, { tableId: "010", description: "x" }), [
      { op: "set_table", value: "10" },
      { op: "set_table_description", value: "10,x" },
    ]);
    assert.deepEqual(routingTableSaveOps({ tableId: "10", description: "x" }, { tableId: "10", description: "" }), [
      { op: "delete_table_description", value: "10" },
    ]);
    assert.equal(routingTableProblem(null, { tableId: "201", description: "" }, [], RANGES)?.problem, "tableIdRange");
    assert.equal(routingTableProblem(null, { tableId: "10", description: "" }, [10], RANGES)?.problem, "tableExists");
    assert.deepEqual(deleteRoutingTableOps(10), [{ op: "delete_table", value: "10" }]);
  });

  it("route, table and ARP descriptions count UTF-8 bytes (85 CJK characters commit, 86 do not)", () => {
    const fits = "中".repeat(85);
    const over = "中".repeat(86);
    const tooLong = { problem: "descriptionTooLong", params: { max: 255 } };
    const r = { ...staticRouteFields(null), destination: "198.51.100.0/24" };
    assert.equal(staticRouteProblem(null, { ...r, description: fits }, "ipv4", [], V15, RANGES), null);
    assert.deepEqual(staticRouteProblem(null, { ...r, description: over }, "ipv4", [], V15, RANGES), tooLong);
    assert.equal(staticRouteProblem(null, { ...r, description: "a".repeat(255) }, "ipv4", [], V15, RANGES), null);
    assert.deepEqual(staticRouteProblem(null, { ...r, description: "a".repeat(256) }, "ipv4", [], V15, RANGES), tooLong);
    assert.equal(routingTableProblem(null, { tableId: "10", description: fits }, [], RANGES), null);
    assert.deepEqual(routingTableProblem(null, { tableId: "10", description: over }, [], RANGES), tooLong);
    const arp = { interface: "eth1", address: "192.0.2.5", mac: "00:11:22:33:44:55" };
    assert.equal(arpProblem(null, { ...arp, description: fits }, []), null);
    assert.deepEqual(arpProblem(null, { ...arp, description: over }, []), tooLong);
  });

  it("route, table and ARP descriptions take no quote and no line break", () => {
    const quote = { problem: "descriptionQuote", params: { character: "'" } };
    const multiline = { problem: "descriptionMultiline", params: {} };
    const r = { ...staticRouteFields(null), destination: "198.51.100.0/24" };
    assert.deepEqual(staticRouteProblem(null, { ...r, description: "it's" }, "ipv4", [], V15, RANGES), quote);
    assert.deepEqual(staticRouteProblem(null, { ...r, description: "a\nb" }, "ipv4", [], V15, RANGES), multiline);
    assert.deepEqual(routingTableProblem(null, { tableId: "10", description: "it's" }, [], RANGES), quote);
    assert.deepEqual(routingTableProblem(null, { tableId: "10", description: "a\nb" }, [], RANGES), multiline);
    const arp = { interface: "eth1", address: "192.0.2.5", mac: "00:11:22:33:44:55" };
    assert.deepEqual(arpProblem(null, { ...arp, description: "it's" }, []), quote);
    assert.deepEqual(arpProblem(null, { ...arp, description: "a\nb" }, []), multiline);
  });

  it("route-map set and clear", () => {
    assert.deepEqual(routeMapSaveOps("", "T-RM"), [{ op: "set_route_map", value: "T-RM" }]);
    assert.deepEqual(routeMapSaveOps("T-RM", ""), [{ op: "delete_route_map" }]);
    assert.deepEqual(routeMapSaveOps("T-RM", "T-RM "), []);
  });

  it("ARP create, edit, and last-entry delete", () => {
    const fields = { interface: "eth1", address: "192.0.2.5", mac: "00:11:22:33:44:55", description: "" };
    assert.deepEqual(arpSaveOps(null, fields), [
      { op: "set_arp_interface", value: "eth1" },
      { op: "set_arp_entry", value: "eth1,192.0.2.5,00:11:22:33:44:55" },
    ]);
    assert.deepEqual(arpSaveOps({ ...fields, description: "d" }, fields), [
      { op: "delete_arp_entry_description", value: "eth1,192.0.2.5" },
    ]);
    assert.deepEqual(deleteArpEntryOps("eth1", "192.0.2.5", 1), [{ op: "delete_arp_interface", value: "eth1" }]);
    assert.deepEqual(deleteArpEntryOps("eth1", "192.0.2.5", 2), [{ op: "delete_arp_entry", value: "eth1,192.0.2.5" }]);
    assert.equal(arpProblem(null, fields, ["eth1|192.0.2.5"])?.problem, "arpEntryExists");
    assert.equal(arpProblem(null, { ...fields, mac: "00-11-22-33-44-55" }, [])?.problem, "invalidMacAddress");
    assert.equal(arpProblem(null, { ...fields, address: "192.0.2.05" }, [])?.problem, "invalidIpv4Address");
  });

  it("neighbor proxy interfaces are diffed", () => {
    const before = { kind: "nd" as const, address: "2001:db8::5", interfaces: ["eth1", "eth2"] };
    assert.deepEqual(neighborProxySaveOps(before, { ...before, interfaces: ["eth2", "eth3"] }), [
      { op: "delete_neighbor_proxy_nd_interface", value: "2001:db8::5,eth1" },
      { op: "set_neighbor_proxy_nd", value: "2001:db8::5,eth3" },
    ]);
    assert.equal(neighborProxyProblem(before, { ...before, interfaces: [] }, [])?.problem, "interfaceRequired");
    const arp = { kind: "arp" as const, address: "192.0.2.05", interfaces: ["eth1"] };
    assert.equal(neighborProxyProblem(null, arp, [])?.problem, "invalidIpv4Address");
    assert.equal(neighborProxyProblem(null, { ...arp, address: "192.0.2.5" }, []), null);
    const nd = { kind: "nd" as const, address: "fe80::1%eth0", interfaces: ["eth1"] };
    for (const address of ["fe80::1%eth0", "::ffff:192.0.2.1", "2001:db8::1.2.3.4"]) {
      assert.equal(neighborProxyProblem(null, { ...nd, address }, [])?.problem, "invalidIpv6Address", address);
    }
    assert.equal(neighborProxyProblem(null, { ...nd, address: "2001:DB8:0::5" }, ["nd|2001:db8::5"])?.problem, "neighborProxyExists");
    assert.equal(neighborProxyProblem(null, { ...nd, address: "2001:db8::5" }, ["arp|2001:db8::5"]), null);
    assert.deepEqual(deleteNeighborProxyOps("arp", "192.0.2.5"), [
      { op: "delete_neighbor_proxy_arp", value: "192.0.2.5" },
    ]);
  });
});

describe("multicast route ops", () => {
  const loaded: MulticastRoute = {
    prefix: "233.252.0.0/24",
    next_hops: [{ address: "192.0.2.1", distance: 5, disable: false }],
    interfaces: [{ interface: "eth1", disable: true }],
    next_hops_configured: true,
    interfaces_configured: true,
  };

  it("1.5 creates the mroute node and edits disable", () => {
    const create = mrouteFields(null);
    create.prefix = "233.252.0.0/24";
    assert.deepEqual(mrouteSaveOps(null, create, { mroute: true }), [{ op: "set_mroute", value: "233.252.0.0/24" }]);
    const updated = mrouteFields(loaded);
    updated.interfaces[0].disable = false;
    assert.deepEqual(mrouteSaveOps(loaded, updated, { mroute: true }), [
      { op: "delete_mroute_interface_disable", value: "233.252.0.0/24,eth1" },
    ]);
  });

  it("a distance is a whole number in range; padding is no change", () => {
    const typed = (distance: string) => {
      const form = mrouteFields(loaded);
      form.nextHops[0].distance = distance;
      return form;
    };
    for (const bad of [...BAD_NUMBERS, "256"]) {
      assert.deepEqual(mrouteProblem(mrouteFields(loaded), typed(bad), [], { mroute: true }, RANGES),
        { problem: "range", params: { min: 1, max: 255, name: "192.0.2.1" }, field: "distance" }, bad);
      const iface = { ...mrouteFields(loaded), interfaces: [{ name: "eth1", distance: bad, disable: true }] };
      assert.equal(mrouteProblem(mrouteFields(loaded), iface, [], { mroute: true }, RANGES)?.problem, "range", bad);
    }
    assert.deepEqual(mrouteSaveOps(loaded, typed("005"), { mroute: true }), []);
    assert.deepEqual(mrouteSaveOps(loaded, typed("006"), { mroute: true }), [
      { op: "set_mroute_next_hop_distance", value: "233.252.0.0/24,192.0.2.1,6" },
    ]);
  });

  it("removing the last next-hop deletes its holder node", () => {
    const updated = mrouteFields(loaded);
    updated.nextHops = [];
    assert.deepEqual(mrouteSaveOps(loaded, updated, { mroute: false }), [
      { op: "delete_mroute_next_hops", value: "233.252.0.0/24" },
    ]);
  });

  it("1.4 needs a target and deletes through the holder nodes", () => {
    const create = mrouteFields(null);
    create.prefix = "233.252.0.0/24";
    assert.equal(mrouteProblem(null, create, [], { mroute: false }, RANGES)?.problem, "targetRequired");
    assert.equal(mrouteProblem(null, create, [], { mroute: true }, RANGES), null);
    for (const prefix of ["010.0.0.0/8", "10.0.0.0/08"]) {
      assert.equal(mrouteProblem(null, { ...create, prefix }, [], { mroute: true }, RANGES)?.problem, "prefixInvalid", prefix);
    }
    const hop = { name: "192.0.2.01", distance: "", disable: false };
    assert.equal(mrouteProblem(null, { ...create, nextHops: [hop] }, [], { mroute: true }, RANGES)?.problem, "nextHopAddressInvalid");
    const hopRange = { name: "192.0.2.1", distance: "256", disable: false };
    assert.equal(mrouteProblem(null, { ...create, nextHops: [hopRange] }, [], { mroute: true }, RANGES)?.problem, "range");
    const emptied = mrouteFields(loaded);
    emptied.nextHops = [];
    emptied.interfaces = [];
    assert.equal(mrouteProblem(mrouteFields(loaded), emptied, [], { mroute: false }, RANGES)?.problem, "targetRequired");
    assert.equal(mrouteProblem(mrouteFields(loaded), emptied, [], { mroute: true }, RANGES), null);
    assert.deepEqual(deleteMrouteOps(loaded, { mroute: false }), [
      { op: "delete_mroute_next_hops", value: "233.252.0.0/24" },
      { op: "delete_mroute_interfaces", value: "233.252.0.0/24" },
    ]);
    assert.deepEqual(deleteMrouteOps(loaded, { mroute: true }), [{ op: "delete_mroute", value: "233.252.0.0/24" }]);
  });
});

describe("service", () => {
  it("skips the request when nothing changed and posts the diff otherwise", async () => {
    const sent: unknown[] = [];
    const service = Object.create(new StaticRoutesService()) as StaticRoutesService;
    service.batchConfigure = async (ops) => {
      sent.push(ops);
      return { success: true };
    };
    const original = staticRouteFields(route({ description: "a" }));
    await service.saveRoute(null, "ipv4", original, structuredClone(original), V15);
    assert.deepEqual(sent, [[]]);
    await service.saveRoute(7, "ipv4", original, { ...original, description: " b " }, V15);
    assert.deepEqual(sent[1], [{ op: "set_table_ipv4_route_description", value: "7,198.51.100.0/24,b" }]);
  });

  it("batchConfigure skips an empty batch, throws a refused commit and does not refresh the config", async () => {
    const posts: unknown[] = [];
    const originalPost = apiClient.post;
    let error: string | null = "Commit failed";
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return { success: false, error };
    }) as typeof apiClient.post;
    try {
      const service = new StaticRoutesService();
      assert.deepEqual(await service.batchConfigure([]), { success: true, data: null });
      assert.equal(posts.length, 0);
      const refused = await service.deleteRoutingTable(10).then(() => null, (err: unknown) => err);
      assert.equal(caughtMessage(refused, "fallback"), "Commit failed");
      assert.deepEqual(posts, [["/vyos/static-routes/batch", { operations: [{ op: "delete_table", value: "10" }] }]]);
      error = null;
      const silent = await service.deleteRoutingTable(10).then(() => null, (err: unknown) => err);
      assert.equal(caughtMessage(silent, "fallback"), "fallback");
      assert.equal(posts.length, 2, "no config refresh after the batch");
    } finally {
      apiClient.post = originalPost;
    }
    const client = readFileSync(new URL("./static-routes.ts", import.meta.url), "utf8");
    assert.doesNotMatch(client, /config\/refresh|refreshConfig/);
    assert.match(client, /return throwIfFailed\(result\);/);
  });
});
