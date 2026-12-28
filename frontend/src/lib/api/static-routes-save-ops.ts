/**
 * Diff saves for `protocols static`.
 *
 * Every emit and every save check for the static routes screens lives here.
 * A route editor diffs its form against the loaded record, so an untouched
 * leaf is not rewritten, a cleared leaf emits its delete, and a next-hop or
 * interface keeps every child the form does not show. The same route leaves
 * run in three scopes: global, inside a routing table, and under a VRF (the
 * VRF builder runs the global ops under `vrf name <vrf>`).
 *
 * Batch values are the builder method's arguments joined with ",". Only the
 * last argument may hold a comma (description, segments).
 */

import { isIPv4Address } from "@/lib/validators/ipv4-address";
import { isIPv4Prefix } from "@/lib/validators/ipv4-prefix";
import { inRange, wholeText, type NumberRange } from "@/lib/validators/number-range";
import type {
  ArpEntry,
  MulticastRoute,
  StaticRoute,
  StaticRoutesBatchOperation,
} from "./static-routes";
import { isIPv6Address } from "@/lib/validators/ipv6-address";
import { canonicalAddress, canonicalPrefix, isFamilyAddress, isFamilyPrefix, isIPAddress } from "@/lib/validators/ip-address";
import { isMacAddress } from "@/lib/validators/mac-address";
import { utf8Length } from "@/lib/validators/utf8-length";
import { flag, leaf, multi, op, text, type SaveOp } from "@/lib/save-ops";

/** Lab `val_help` ranges under `protocols static` (1.4 and 1.5). */
export const DISTANCE_RANGE = { min: 1, max: 255 } as const;
export const TAG_RANGE = { min: 1, max: 4294967295 } as const;
export const TABLE_RANGE = { min: 1, max: 200 } as const;
const DESCRIPTION_MAX = 255;

export type RouteFamily = "ipv4" | "ipv6";

/** Version-only route leaves this device has (from capabilities). */
export interface StaticRouteFeatures {
  /** SRv6 `segments` on IPv4 next-hops and interfaces (IPv6 has them on both labs). */
  ipv4Segments: boolean;
  /**
   * 1.4: `bfd multi-hop source <addr>` is a tag (several sources, each with a
   * `profile`). 1.5: one `source-address` of the route's family, no profile.
   */
  bfdSourceProfile: boolean;
  /** `dhcp-interface` holds several values (1.5) or one (1.4). */
  dhcpInterfaceMulti: boolean;
}

/** Where a route lives; picks the op names and the leading arguments. */
export type StaticRouteScope =
  | { kind: "global" }
  | { kind: "table"; tableId: number }
  | { kind: "vrf"; vrf: string };

// ============================================================================
// Normalising and validating values
// ============================================================================

type RangeField = "distance" | "tag";

const RANGES: Record<RangeField, NumberRange> = {
  distance: DISTANCE_RANGE,
  tag: TAG_RANGE,
};

function rangeProblem(value: string, field: RangeField, name?: string) {
  if (inRange(value, RANGES[field])) return null;
  return { key: "range" as const, field, ...RANGES[field], name };
}

// ============================================================================
// Leaf ops
// ============================================================================

function byName<T>(rows: T[], name: (row: T) => string): Map<string, T> {
  return new Map(rows.map((row) => [name(row), row]));
}

// ============================================================================
// Routes
// ============================================================================

export interface BfdSourceFields {
  address: string;
  /** 1.4 only. */
  profile: string;
}

export interface NextHopFields {
  address: string;
  distance: string;
  disable: boolean;
  interface: string;
  vrf: string;
  segments: string;
  bfd: boolean;
  bfdProfile: string;
  multiHop: boolean;
  /** One entry at most on 1.5. */
  sources: BfdSourceFields[];
}

export interface InterfaceFields {
  interface: string;
  distance: string;
  disable: boolean;
  vrf: string;
  segments: string;
}

export interface StaticRouteFields {
  destination: string;
  description: string;
  nextHops: NextHopFields[];
  interfaces: InterfaceFields[];
  blackhole: boolean;
  blackholeDistance: string;
  blackholeTag: string;
  reject: boolean;
  rejectDistance: string;
  rejectTag: string;
  dhcpInterfaces: string[];
}

export function emptyNextHop(): NextHopFields {
  return {
    address: "",
    distance: "",
    disable: false,
    interface: "",
    vrf: "",
    segments: "",
    bfd: false,
    bfdProfile: "",
    multiHop: false,
    sources: [],
  };
}

export function emptyBfdSource(): BfdSourceFields {
  return { address: "", profile: "" };
}

export function emptyInterface(): InterfaceFields {
  return { interface: "", distance: "", disable: false, vrf: "", segments: "" };
}

/** Form fields for a loaded route (an empty form when creating). */
export function staticRouteFields(route: StaticRoute | null | undefined): StaticRouteFields {
  return {
    destination: text(route?.destination),
    description: text(route?.description),
    nextHops: (route?.next_hops ?? []).map((nh) => ({
      address: text(nh.address),
      distance: text(nh.distance),
      disable: nh.disable,
      interface: text(nh.interface),
      vrf: text(nh.vrf),
      segments: text(nh.segments),
      bfd: nh.bfd_enable,
      bfdProfile: text(nh.bfd_profile),
      multiHop: nh.bfd_multi_hop,
      sources: nh.bfd_multi_hop_sources.map((src) => ({ address: text(src.address), profile: text(src.profile) })),
    })),
    interfaces: (route?.interfaces ?? []).map((iface) => ({
      interface: text(iface.interface),
      distance: text(iface.distance),
      disable: iface.disable,
      vrf: text(iface.vrf),
      segments: text(iface.segments),
    })),
    blackhole: route?.blackhole ?? false,
    blackholeDistance: text(route?.blackhole_distance),
    blackholeTag: text(route?.blackhole_tag),
    reject: route?.reject ?? false,
    rejectDistance: text(route?.reject_distance),
    rejectTag: text(route?.reject_tag),
    dhcpInterfaces: (route?.dhcp_interfaces ?? []).map(text).filter(Boolean),
  };
}

function hasSegments(family: RouteFamily, features: StaticRouteFeatures): boolean {
  return family === "ipv6" || features.ipv4Segments;
}

function normalizeNextHop(nh: NextHopFields): NextHopFields {
  return {
    address: text(nh.address),
    distance: text(nh.distance),
    disable: nh.disable,
    interface: text(nh.interface),
    vrf: text(nh.vrf),
    segments: text(nh.segments),
    bfd: nh.bfd,
    bfdProfile: text(nh.bfdProfile),
    multiHop: nh.multiHop,
    sources: nh.sources
      .map((src) => ({ address: text(src.address), profile: text(src.profile) }))
      .filter((src) => src.address || src.profile),
  };
}

function normalizeInterface(iface: InterfaceFields): InterfaceFields {
  return {
    interface: text(iface.interface),
    distance: text(iface.distance),
    disable: iface.disable,
    vrf: text(iface.vrf),
    segments: text(iface.segments),
  };
}

function nextHopHasData(nh: NextHopFields): boolean {
  return Boolean(
    nh.distance || nh.disable || nh.interface || nh.vrf || nh.segments || nh.bfd ||
      nh.bfdProfile || nh.multiHop || nh.sources.length > 0,
  );
}

function interfaceHasData(iface: InterfaceFields): boolean {
  return Boolean(iface.distance || iface.disable || iface.vrf || iface.segments);
}

/** The route as the emit reads it: trimmed, blank new rows dropped. */
function normalizeRoute(route: StaticRouteFields): StaticRouteFields {
  return {
    destination: text(route.destination),
    description: text(route.description),
    nextHops: route.nextHops
      .map(normalizeNextHop)
      .filter((nh) => nh.address || nextHopHasData(nh)),
    interfaces: route.interfaces
      .map(normalizeInterface)
      .filter((iface) => iface.interface || interfaceHasData(iface)),
    blackhole: route.blackhole,
    blackholeDistance: text(route.blackholeDistance),
    blackholeTag: text(route.blackholeTag),
    reject: route.reject,
    rejectDistance: text(route.rejectDistance),
    rejectTag: text(route.rejectTag),
    dhcpInterfaces: route.dhcpInterfaces.map(text).filter(Boolean),
  };
}

export type StaticRouteProblem =
  | { key: "destinationRequired" }
  | { key: "destinationInvalid" }
  | { key: "destinationExists"; name: string }
  | { key: "descriptionTooLong"; max: number }
  | { key: "nextHopAddressRequired" }
  | { key: "nextHopAddressInvalid"; name: string }
  | { key: "nextHopDuplicate"; name: string }
  | { key: "sourceRequired"; name: string }
  | { key: "sourceInvalid"; name: string }
  | { key: "sourceDuplicate"; name: string }
  | { key: "interfaceRequired" }
  | { key: "interfaceDuplicate"; name: string }
  | { key: "blackholeAndReject" }
  | { key: "range"; field: RangeField; min: number; max: number; name?: string };

/**
 * A route the lab would reject, or a form the emit cannot express.
 * `configured` holds the destinations this scope and family already have;
 * a create may not reuse one (it would merge into the existing route).
 */
export function staticRouteProblem(
  original: StaticRouteFields | null,
  route: StaticRouteFields,
  family: RouteFamily,
  configured: string[],
  features: StaticRouteFeatures,
): StaticRouteProblem | null {
  const r = normalizeRoute(route);
  if (!original) {
    if (!r.destination) return { key: "destinationRequired" };
    if (!isFamilyPrefix(r.destination, family)) return { key: "destinationInvalid" };
    const taken = configured.find((destination) => canonicalPrefix(destination) === canonicalPrefix(r.destination));
    if (taken !== undefined) return { key: "destinationExists", name: taken };
  }
  if (utf8Length(r.description) > DESCRIPTION_MAX) return { key: "descriptionTooLong", max: DESCRIPTION_MAX };

  const hops = new Set<string>();
  for (const nh of r.nextHops) {
    if (!nh.address) return { key: "nextHopAddressRequired" };
    if (!isFamilyAddress(nh.address, family)) return { key: "nextHopAddressInvalid", name: nh.address };
    if (hops.has(canonicalAddress(nh.address))) return { key: "nextHopDuplicate", name: nh.address };
    hops.add(canonicalAddress(nh.address));
    const range = rangeProblem(nh.distance, "distance", nh.address);
    if (range) return range;
    if (nh.bfd && nh.multiHop) {
      const sources = new Set<string>();
      for (const src of nh.sources) {
        if (!src.address) return { key: "sourceRequired", name: nh.address };
        // 1.4 `source` takes either family; 1.5 `source-address` the route's.
        const valid = features.bfdSourceProfile
          ? isIPAddress(src.address)
          : isFamilyAddress(src.address, family);
        if (!valid) return { key: "sourceInvalid", name: nh.address };
        if (sources.has(canonicalAddress(src.address))) return { key: "sourceDuplicate", name: nh.address };
        sources.add(canonicalAddress(src.address));
      }
    }
  }

  const ifaces = new Set<string>();
  for (const iface of r.interfaces) {
    if (!iface.interface) return { key: "interfaceRequired" };
    if (ifaces.has(iface.interface)) return { key: "interfaceDuplicate", name: iface.interface };
    ifaces.add(iface.interface);
    const range = rangeProblem(iface.distance, "distance", iface.interface);
    if (range) return range;
  }

  if (r.blackhole && r.reject) return { key: "blackholeAndReject" };
  if (r.blackhole) {
    const range = rangeProblem(r.blackholeDistance, "distance") ?? rangeProblem(r.blackholeTag, "tag");
    if (range) return range;
  }
  if (r.reject) {
    const range = rangeProblem(r.rejectDistance, "distance") ?? rangeProblem(r.rejectTag, "tag");
    if (range) return range;
  }
  return null;
}

function bfdSourceOps(
  ops: SaveOp[],
  key: string,
  before: BfdSourceFields[],
  after: BfdSourceFields[],
  features: StaticRouteFeatures,
): void {
  if (!features.bfdSourceProfile) {
    // 1.5: one `source-address` leaf; a set replaces it.
    const was = before[0]?.address ?? "";
    const now = after[0]?.address ?? "";
    if (canonicalAddress(was) === canonicalAddress(now)) return;
    ops.push(now ? op("set_next_hop_bfd_multi_hop_source", [key, now]) : op("delete_next_hop_bfd_multi_hop_source", [key, was]));
    return;
  }
  // 1.4: each source is a tag with its own profile; a kept one keeps its stored spelling.
  const oldSources = byName(before, (src) => canonicalAddress(src.address));
  const newSources = byName(after, (src) => canonicalAddress(src.address));
  for (const [k, src] of oldSources) {
    if (!newSources.has(k)) ops.push(op("delete_next_hop_bfd_multi_hop_source", [key, src.address]));
  }
  for (const [k, src] of newSources) {
    const was = oldSources.get(k);
    const address = was ? was.address : src.address;
    if (!was) ops.push(op("set_next_hop_bfd_multi_hop_source", [key, address]));
    leaf(ops, "set_next_hop_bfd_multi_hop_source_profile", "delete_next_hop_bfd_multi_hop_source_profile",
      was?.profile, src.profile, [key, address]);
  }
}

function nextHopOps(
  ops: SaveOp[],
  before: NextHopFields | null,
  after: NextHopFields,
  family: RouteFamily,
  features: StaticRouteFeatures,
): void {
  const key = after.address;
  if (!before) ops.push(op("set_next_hop", key));
  leaf(ops, "set_next_hop_distance", "delete_next_hop_distance", before?.distance, after.distance, key);
  flag(ops, "set_next_hop_disable", "delete_next_hop_disable", before?.disable ?? false, after.disable, key);
  leaf(ops, "set_next_hop_interface", "delete_next_hop_interface", before?.interface, after.interface, key);
  leaf(ops, "set_next_hop_vrf", "delete_next_hop_vrf", before?.vrf, after.vrf, key);
  if (hasSegments(family, features)) {
    leaf(ops, "set_next_hop_segments", "delete_next_hop_segments", before?.segments, after.segments, key);
  }

  // `bfd` holds profile and multi-hop; its delete takes them with it.
  const hadBfd = before?.bfd ?? false;
  if (hadBfd && !after.bfd) {
    ops.push(op("delete_next_hop_bfd", key));
    return;
  }
  if (!after.bfd) return;
  if (!hadBfd) ops.push(op("set_next_hop_bfd", key));
  const was = hadBfd ? before : null;
  leaf(ops, "set_next_hop_bfd_profile", "delete_next_hop_bfd_profile", was?.bfdProfile, after.bfdProfile, key);
  const hadMultiHop = was?.multiHop ?? false;
  if (hadMultiHop && !after.multiHop) {
    ops.push(op("delete_next_hop_bfd_multi_hop", key));
    return;
  }
  if (!after.multiHop) return;
  if (!hadMultiHop) ops.push(op("set_next_hop_bfd_multi_hop", key));
  bfdSourceOps(ops, key, hadMultiHop && was ? was.sources : [], after.sources, features);
}

function interfaceOps(
  ops: SaveOp[],
  before: InterfaceFields | null,
  after: InterfaceFields,
  family: RouteFamily,
  features: StaticRouteFeatures,
): void {
  const key = after.interface;
  if (!before) ops.push(op("set_interface", key));
  leaf(ops, "set_interface_distance", "delete_interface_distance", before?.distance, after.distance, key);
  flag(ops, "set_interface_disable", "delete_interface_disable", before?.disable ?? false, after.disable, key);
  leaf(ops, "set_interface_vrf", "delete_interface_vrf", before?.vrf, after.vrf, key);
  if (hasSegments(family, features)) {
    leaf(ops, "set_interface_segments", "delete_interface_segments", before?.segments, after.segments, key);
  }
}

function targetOps(
  ops: SaveOp[],
  name: "blackhole" | "reject",
  before: { on: boolean; distance: string; tag: string },
  after: { on: boolean; distance: string; tag: string },
): void {
  if (before.on && !after.on) {
    ops.push(op(`delete_${name}`));
    return;
  }
  if (!after.on) return;
  if (!before.on) ops.push(op(`set_${name}`));
  const was = before.on ? before : { distance: "", tag: "" };
  leaf(ops, `set_${name}_distance`, `delete_${name}_distance`, was.distance, after.distance);
  leaf(ops, `set_${name}_tag`, `delete_${name}_tag`, was.tag, after.tag);
}

/**
 * Leaf ops that turn `original` (null when creating) into `updated`.
 * Leaves the device does not have are not emitted.
 */
function staticRouteLeafOps(
  original: StaticRouteFields | null,
  updated: StaticRouteFields,
  family: RouteFamily,
  features: StaticRouteFeatures,
): SaveOp[] {
  const before = original ? normalizeRoute(original) : null;
  const after = normalizeRoute(updated);
  const ops: SaveOp[] = [];
  if (!before) ops.push(op("set"));
  leaf(ops, "set_description", "delete_description", before?.description, after.description);

  // Next-hops compare on their address key; a kept one keeps its stored spelling in the ops.
  const oldHops = byName(before?.nextHops ?? [], (nh) => canonicalAddress(nh.address));
  const newHops = byName(after.nextHops, (nh) => canonicalAddress(nh.address));
  for (const [k, nh] of oldHops) if (!newHops.has(k)) ops.push(op("delete_next_hop", nh.address));
  for (const [k, nh] of newHops) {
    const was = oldHops.get(k) ?? null;
    nextHopOps(ops, was, was ? { ...nh, address: was.address } : nh, family, features);
  }

  const oldIfaces = byName(before?.interfaces ?? [], (i) => i.interface);
  const newIfaces = byName(after.interfaces, (i) => i.interface);
  for (const name of oldIfaces.keys()) if (!newIfaces.has(name)) ops.push(op("delete_interface", name));
  for (const [name, iface] of newIfaces) interfaceOps(ops, oldIfaces.get(name) ?? null, iface, family, features);

  targetOps(
    ops,
    "blackhole",
    { on: before?.blackhole ?? false, distance: before?.blackholeDistance ?? "", tag: before?.blackholeTag ?? "" },
    { on: after.blackhole, distance: after.blackholeDistance, tag: after.blackholeTag },
  );
  targetOps(
    ops,
    "reject",
    { on: before?.reject ?? false, distance: before?.rejectDistance ?? "", tag: before?.rejectTag ?? "" },
    { on: after.reject, distance: after.rejectDistance, tag: after.rejectTag },
  );

  if (family === "ipv4") {
    const was = before?.dhcpInterfaces ?? [];
    if (features.dhcpInterfaceMulti) {
      multi(ops, "set_dhcp_interface", "delete_dhcp_interface", was, after.dhcpInterfaces);
    } else if ((was[0] ?? "") !== (after.dhcpInterfaces[0] ?? "")) {
      // 1.4 holds one value: a set replaces it, a clear deletes it.
      const now = after.dhcpInterfaces[0];
      ops.push(now ? op("set_dhcp_interface", now) : op("delete_dhcp_interface", was[0]));
    }
  }
  return ops;
}

/** A leaf op (`set_next_hop`, or `set` for the route itself) under the route node of its scope. */
function scopedOp(scope: StaticRouteScope, family: RouteFamily, destination: string, leafOp: SaveOp) {
  const under = (node: string, ...args: string[]) =>
    op(leafOp.op.replace(/^(set|delete)/, `$1_${node}`), [...args, destination, ...(leafOp.value == null ? [] : [leafOp.value])]);
  if (scope.kind === "vrf") return under(`vrf_static_${family === "ipv4" ? "route" : "route6"}`, scope.vrf);
  if (scope.kind === "table") return under(`table_${family}_route`, String(scope.tableId));
  return under(`${family}_route`);
}

/** Batch ops (global and table routers, or the VRF router) for one route save. */
export function staticRouteSaveOps(
  scope: StaticRouteScope,
  family: RouteFamily,
  original: StaticRouteFields | null,
  updated: StaticRouteFields,
  features: StaticRouteFeatures,
): StaticRoutesBatchOperation[] {
  const destination = text(original ? original.destination : updated.destination);
  return staticRouteLeafOps(original, updated, family, features).map((leafOp) =>
    scopedOp(scope, family, destination, leafOp),
  );
}

export function deleteStaticRouteOps(
  scope: StaticRouteScope,
  family: RouteFamily,
  destination: string,
): StaticRoutesBatchOperation[] {
  return [scopedOp(scope, family, text(destination), op("delete"))];
}

// ============================================================================
// Routing tables and route-map
// ============================================================================

export interface RoutingTableFields {
  tableId: string;
  description: string;
}

export type RoutingTableProblem =
  | { key: "tableIdRequired" }
  | { key: "tableIdRange"; min: number; max: number }
  | { key: "tableExists"; name: string }
  | { key: "descriptionTooLong"; max: number };

export function routingTableProblem(
  original: RoutingTableFields | null,
  updated: RoutingTableFields,
  configured: number[],
): RoutingTableProblem | null {
  const id = text(updated.tableId);
  if (!original) {
    if (!id) return { key: "tableIdRequired" };
    if (!inRange(id, TABLE_RANGE)) return { key: "tableIdRange", ...TABLE_RANGE };
    if (configured.includes(Number(id))) return { key: "tableExists", name: id };
  }
  if (utf8Length(text(updated.description)) > DESCRIPTION_MAX) {
    return { key: "descriptionTooLong", max: DESCRIPTION_MAX };
  }
  return null;
}

export function routingTableSaveOps(
  original: RoutingTableFields | null,
  updated: RoutingTableFields,
): StaticRoutesBatchOperation[] {
  // A loaded table keeps its stored id; a new one is named by its number.
  const id = original ? text(original.tableId) : wholeText(updated.tableId);
  const ops: StaticRoutesBatchOperation[] = [];
  if (!original) ops.push({ op: "set_table", value: id });
  leaf(ops, "set_table_description", "delete_table_description", original?.description, updated.description, id);
  return ops;
}

export function deleteRoutingTableOps(tableId: number): StaticRoutesBatchOperation[] {
  return [{ op: "delete_table", value: String(tableId) }];
}

export function routeMapSaveOps(before: string, after: string): StaticRoutesBatchOperation[] {
  const ops: StaticRoutesBatchOperation[] = [];
  leaf(ops, "set_route_map", "delete_route_map", before, after);
  return ops;
}

// ============================================================================
// Static ARP
// ============================================================================

export interface ArpFields {
  interface: string;
  address: string;
  mac: string;
  description: string;
}

export function arpFields(interfaceName: string, entry: ArpEntry | null | undefined): ArpFields {
  return {
    interface: text(interfaceName),
    address: text(entry?.ip_address),
    mac: text(entry?.mac_address),
    description: text(entry?.description),
  };
}

export type ArpProblem =
  | { key: "interfaceRequired" }
  | { key: "ipAddressRequired" }
  | { key: "invalidIpv4Address" }
  | { key: "macAddressRequired" }
  | { key: "invalidMacAddress" }
  | { key: "arpEntryExists"; name: string }
  | { key: "descriptionTooLong"; max: number };

/** `configured` holds `interface|address` of every entry on the device. */
export function arpProblem(original: ArpFields | null, updated: ArpFields, configured: string[]): ArpProblem | null {
  const iface = text(updated.interface);
  const address = text(updated.address);
  const mac = text(updated.mac);
  if (!original) {
    if (!iface) return { key: "interfaceRequired" };
    if (!address) return { key: "ipAddressRequired" };
    if (!isIPv4Address(address)) return { key: "invalidIpv4Address" };
    if (configured.includes(`${iface}|${address}`)) return { key: "arpEntryExists", name: address };
  }
  if (!mac) return { key: "macAddressRequired" };
  if (!isMacAddress(mac)) return { key: "invalidMacAddress" };
  if (utf8Length(text(updated.description)) > DESCRIPTION_MAX) {
    return { key: "descriptionTooLong", max: DESCRIPTION_MAX };
  }
  return null;
}

export function arpSaveOps(original: ArpFields | null, updated: ArpFields): StaticRoutesBatchOperation[] {
  const iface = text(original ? original.interface : updated.interface);
  const address = text(original ? original.address : updated.address);
  const ops: StaticRoutesBatchOperation[] = [];
  if (!original) ops.push({ op: "set_arp_interface", value: iface });
  const mac = text(updated.mac);
  if (mac !== text(original?.mac)) ops.push({ op: "set_arp_entry", value: `${iface},${address},${mac}` });
  leaf(ops, "set_arp_entry_description", "delete_arp_entry_description",
    original?.description, updated.description, [iface, address]);
  return ops;
}

/** The last entry of an interface takes the interface node with it. */
export function deleteArpEntryOps(
  interfaceName: string,
  address: string,
  entriesOnInterface: number,
): StaticRoutesBatchOperation[] {
  const iface = text(interfaceName);
  if (entriesOnInterface <= 1) return [{ op: "delete_arp_interface", value: iface }];
  return [{ op: "delete_arp_entry", value: `${iface},${text(address)}` }];
}

// ============================================================================
// Multicast routes
// ============================================================================

export interface MrouteTargetFields {
  name: string;
  distance: string;
  disable: boolean;
}

export interface MrouteFields {
  prefix: string;
  nextHops: MrouteTargetFields[];
  interfaces: MrouteTargetFields[];
}

/** Whether the device holds multicast routes as one `mroute` node with `disable`. */
export interface MrouteFeatures {
  mroute: boolean;
}

export function emptyMrouteTarget(): MrouteTargetFields {
  return { name: "", distance: "", disable: false };
}

export function mrouteFields(route: MulticastRoute | null | undefined): MrouteFields {
  return {
    prefix: text(route?.prefix),
    nextHops: (route?.next_hops ?? []).map((nh) => ({
      name: text(nh.address),
      distance: text(nh.distance),
      disable: nh.disable,
    })),
    interfaces: (route?.interfaces ?? []).map((iface) => ({
      name: text(iface.interface),
      distance: text(iface.distance),
      disable: iface.disable,
    })),
  };
}

function normalizeTargets(rows: MrouteTargetFields[]): MrouteTargetFields[] {
  return rows
    .map((row) => ({ name: text(row.name), distance: text(row.distance), disable: row.disable }))
    .filter((row) => row.name || row.distance || row.disable);
}

export type MrouteProblem =
  | { key: "prefixRequired" }
  | { key: "prefixInvalid" }
  | { key: "mrouteExists"; name: string }
  | { key: "targetRequired" }
  | { key: "nextHopAddressRequired" }
  | { key: "nextHopAddressInvalid"; name: string }
  | { key: "nextHopDuplicate"; name: string }
  | { key: "interfaceRequired" }
  | { key: "interfaceDuplicate"; name: string }
  | { key: "range"; field: "distance"; min: number; max: number; name?: string };

export function mrouteProblem(
  original: MrouteFields | null,
  updated: MrouteFields,
  configured: string[],
  features: MrouteFeatures,
): MrouteProblem | null {
  const prefix = text(updated.prefix);
  const hops = normalizeTargets(updated.nextHops);
  const ifaces = normalizeTargets(updated.interfaces);
  if (!original) {
    if (!prefix) return { key: "prefixRequired" };
    if (!isIPv4Prefix(prefix)) return { key: "prefixInvalid" };
    if (configured.includes(prefix)) return { key: "mrouteExists", name: prefix };
  }
  // 1.4 has no node for the prefix itself; it exists only through a target,
  // so an edit that drops every target would delete the route.
  if (!features.mroute && hops.length === 0 && ifaces.length === 0) return { key: "targetRequired" };
  const seenHops = new Set<string>();
  for (const nh of hops) {
    if (!nh.name) return { key: "nextHopAddressRequired" };
    if (!isIPv4Address(nh.name)) return { key: "nextHopAddressInvalid", name: nh.name };
    if (seenHops.has(nh.name)) return { key: "nextHopDuplicate", name: nh.name };
    seenHops.add(nh.name);
    if (!inRange(nh.distance, DISTANCE_RANGE)) {
      return { key: "range", field: "distance", ...DISTANCE_RANGE, name: nh.name };
    }
  }
  const seenIfaces = new Set<string>();
  for (const iface of ifaces) {
    if (!iface.name) return { key: "interfaceRequired" };
    if (seenIfaces.has(iface.name)) return { key: "interfaceDuplicate", name: iface.name };
    seenIfaces.add(iface.name);
    if (!inRange(iface.distance, DISTANCE_RANGE)) {
      return { key: "range", field: "distance", ...DISTANCE_RANGE, name: iface.name };
    }
  }
  return null;
}

function mrouteTargetOps(
  ops: StaticRoutesBatchOperation[],
  kind: "next_hop" | "interface",
  prefix: string,
  before: MrouteTargetFields[],
  after: MrouteTargetFields[],
  rootConfigured: boolean,
  features: MrouteFeatures,
): void {
  const oldRows = byName(before, (row) => row.name);
  const newRows = byName(after, (row) => row.name);
  if (after.length === 0 && before.length > 0 && rootConfigured) {
    // Removing the last one deletes the node that holds the list, so 1.4
    // does not keep an empty `multicast route <prefix>`.
    ops.push({ op: kind === "next_hop" ? "delete_mroute_next_hops" : "delete_mroute_interfaces", value: prefix });
    return;
  }
  for (const name of oldRows.keys()) {
    if (!newRows.has(name)) ops.push({ op: `delete_mroute_${kind}`, value: `${prefix},${name}` });
  }
  for (const [name, row] of newRows) {
    const was = oldRows.get(name);
    if (!was) ops.push({ op: `set_mroute_${kind}`, value: `${prefix},${name}` });
    const distanceBefore = was?.distance ?? "";
    if (distanceBefore !== row.distance) {
      ops.push(row.distance
        ? { op: `set_mroute_${kind}_distance`, value: `${prefix},${name},${row.distance}` }
        : { op: `delete_mroute_${kind}_distance`, value: `${prefix},${name}` });
    }
    const disableBefore = features.mroute ? (was?.disable ?? false) : false;
    const disableAfter = features.mroute ? row.disable : false;
    if (disableBefore !== disableAfter) {
      ops.push({ op: `${disableAfter ? "set" : "delete"}_mroute_${kind}_disable`, value: `${prefix},${name}` });
    }
  }
}

export function mrouteSaveOps(
  original: MulticastRoute | null,
  updated: MrouteFields,
  features: MrouteFeatures,
): StaticRoutesBatchOperation[] {
  const before = original ? mrouteFields(original) : null;
  const prefix = text(before ? before.prefix : updated.prefix);
  const ops: StaticRoutesBatchOperation[] = [];
  if (!before && features.mroute) ops.push({ op: "set_mroute", value: prefix });
  mrouteTargetOps(
    ops, "next_hop", prefix, before?.nextHops ?? [], normalizeTargets(updated.nextHops),
    original?.next_hops_configured ?? false, features,
  );
  mrouteTargetOps(
    ops, "interface", prefix, before?.interfaces ?? [], normalizeTargets(updated.interfaces),
    original?.interfaces_configured ?? false, features,
  );
  return ops;
}

export function deleteMrouteOps(route: MulticastRoute, features: MrouteFeatures): StaticRoutesBatchOperation[] {
  const prefix = text(route.prefix);
  if (features.mroute) return [{ op: "delete_mroute", value: prefix }];
  const ops: StaticRoutesBatchOperation[] = [];
  if (route.next_hops_configured) ops.push({ op: "delete_mroute_next_hops", value: prefix });
  if (route.interfaces_configured) ops.push({ op: "delete_mroute_interfaces", value: prefix });
  return ops;
}

// ============================================================================
// Neighbor proxy
// ============================================================================

export type NeighborProxyKind = "arp" | "nd";

export interface NeighborProxyFields {
  kind: NeighborProxyKind;
  address: string;
  interfaces: string[];
}

export type NeighborProxyProblem =
  | { key: "ipAddressRequired" }
  | { key: "invalidIpv4Address" }
  | { key: "invalidIpv6Address" }
  | { key: "interfaceRequired" }
  | { key: "neighborProxyExists"; name: string };

/** `configured` holds `kind|address` of every entry on the device. */
export function neighborProxyProblem(
  original: NeighborProxyFields | null,
  updated: NeighborProxyFields,
  configured: string[],
): NeighborProxyProblem | null {
  const address = text(updated.address);
  if (!original) {
    if (!address) return { key: "ipAddressRequired" };
    if (updated.kind === "arp" && !isIPv4Address(address)) return { key: "invalidIpv4Address" };
    if (updated.kind === "nd" && !isIPv6Address(address)) return { key: "invalidIpv6Address" };
    const key = canonicalAddress(address);
    const taken = configured.some((entry) => {
      const bar = entry.indexOf("|");
      return entry.slice(0, bar) === updated.kind && canonicalAddress(entry.slice(bar + 1)) === key;
    });
    if (taken) return { key: "neighborProxyExists", name: address };
  }
  // VyOS verify refuses an entry without an interface.
  if (updated.interfaces.map(text).filter(Boolean).length === 0) return { key: "interfaceRequired" };
  return null;
}

export function neighborProxySaveOps(
  original: NeighborProxyFields | null,
  updated: NeighborProxyFields,
): StaticRoutesBatchOperation[] {
  const kind = original ? original.kind : updated.kind;
  const address = text(original ? original.address : updated.address);
  const ops: StaticRoutesBatchOperation[] = [];
  multi(ops, `set_neighbor_proxy_${kind}`, `delete_neighbor_proxy_${kind}_interface`,
    original?.interfaces, updated.interfaces, { target: address });
  return ops;
}

export function deleteNeighborProxyOps(kind: NeighborProxyKind, address: string): StaticRoutesBatchOperation[] {
  return [{ op: `delete_neighbor_proxy_${kind}`, value: text(address) }];
}
