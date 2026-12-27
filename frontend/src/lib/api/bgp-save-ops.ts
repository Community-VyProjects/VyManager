// Pure emits and save checks of the BGP screen. Each save diffs the loaded
// config against a form; the service methods in bgp.ts only post the result.
// Every check and its emit read the form through the same normalizers (trim,
// `wholeText` for a number, the mask rule for a password). Numeric bounds come
// from `capabilities.ranges`.

import type {
  BgpAddressFamily,
  BgpAddressFamilyEvpn,
  BgpAddressFamilyVpn,
  BgpBatchOperation,
  BgpBmp,
  BgpBmpTarget,
  BgpConfig,
  BgpEvpnVni,
  BgpInterface,
  BgpListen,
  BgpNeighbor,
  BgpNeighborAddressFamilyConfig,
  BgpNeighborBfd,
  BgpNeighborInterface,
  BgpNeighborLocalAs,
  BgpAggregateAddress,
  BgpNetwork,
  BgpRedistribute,
  BgpParameters,
  BgpPathAttribute,
  BgpPeerGroup,
} from "./bgp";
import {
  afiFamily,
  bgpFieldRanges,
  bgpRange,
  BMP_TARGET_RANGE_KEYS,
  isIbgpRemoteAs,
  labeledUnicastConflict,
  NEIGHBOR_AF_RANGE_KEYS,
  NEIGHBOR_RANGE_KEYS,
  OVERVIEW_RANGE_KEYS,
  PARAMETERS_RANGE_KEYS,
  PEER_GROUP_RANGE_KEYS,
  peerProblem,
  remoteAsNumber,
  remoteAsWordProblem,
  sameNeighborAddress,
  type BgpRanges,
  type NeighborAfRangeField,
  type NeighborRangeField,
  type OverviewRangeField,
  type ParametersRangeField,
  type PeerGroupMember,
  type PeerGroupRangeField,
  type BmpTargetRangeField,
} from "./bgp-ranges";
import { flag as flagOp, leaf as leafOp, wholeLeaf } from "./pim-save-ops";
import { firstRangeProblem, inRange, wholeOrNull, wholeText, type NumberRange } from "../validators/number-range";
import { isIPv4Address } from "../validators/ipv4-address";
import { canonicalPrefix, isFamilyPrefix, isIPAddress, isIPPrefix } from "../validators/ip-address";
import { withPendingValue } from "../multi-value-pending";

/**
 * A save check result: a `bgp` message key and its values. `fieldKey` is the
 * message key of the field label (the `{field}` value); `lists` are values the
 * screen joins with the catalog separator.
 */
export interface BgpSaveProblem<K extends string, F extends string = never> {
  key: K;
  values?: Record<string, string | number>;
  fieldKey?: F;
  lists?: Record<string, string[]>;
}

type Ops = BgpBatchOperation[];

/** What the config read returns for a stored neighbor or peer-group password. */
export const MASKED_SECRET = "***";

/**
 * A typed password equal to the mask can only mean "keep" when a password is
 * stored; otherwise the mask itself would be saved.
 */
export function bgpPasswordProblem(
  typed: string,
  stored: string | null | undefined,
): BgpSaveProblem<"form.passwordIsMask"> | null {
  return typed.trim() === MASKED_SECRET && stored !== MASKED_SECRET ? { key: "form.passwordIsMask" } : null;
}

const text = (value: string | number | null | undefined): string => (value == null ? "" : String(value).trim());
/** A list of one-word values: trimmed, blanks and repeats dropped. */
const wordList = (values: readonly string[] | null | undefined): string[] => [...new Set((values ?? []).map(text).filter(Boolean))];
/** A list of numbers in one spelling each. */
const wholeList = (values: readonly (string | number)[] | null | undefined): string[] =>
  [...new Set((values ?? []).map(wholeText).filter(Boolean))];
/** Per-value ops of a multi leaf: a delete per removed value, a set per added one. */
function listOps(ops: Ops, setOp: string, deleteOp: string, target: string | undefined, before: readonly string[], after: readonly string[]): void {
  const at = (value: string) => (target === undefined ? value : `${target},${value}`);
  for (const value of before) if (!after.includes(value)) ops.push({ op: deleteOp, value: at(value) });
  for (const value of after) if (!before.includes(value)) ops.push({ op: setOp, value: at(value) });
}

/** One delete op, of the root (`target` undefined) or of a tag. */
const del = (op: string, target?: string): BgpBatchOperation => (target === undefined ? { op } : { op, value: target });

/**
 * One node of the config tree across an edit: whether it existed, whether it
 * stays, and the ops that take it there while its parent stays.
 */
interface Part {
  was: boolean;
  now: boolean;
  ops: Ops;
}

/** A node the edit does not touch (another card's leaves, another tag). */
const kept = (present: boolean): Part => ({ was: present, now: present, ops: [] });

/**
 * The one rule of every clear (lab: a leaf delete leaves its parent bare): a
 * container the edit leaves empty goes with its own delete, and nested, the
 * highest emptied container wins. `remove` null: the node has no delete of
 * its own, its parts go one by one. `bare`: the loaded node exists, also with
 * nothing under it.
 */
function container(remove: BgpBatchOperation | null, parts: readonly Part[], bare = false): Part {
  const was = bare || parts.some((part) => part.was);
  const now = parts.some((part) => part.now);
  if (now || !remove) return { was, now, ops: parts.flatMap((part) => part.ops) };
  return { was, now, ops: was ? [remove] : [] };
}

/**
 * A single-value leaf; both values in the spelling the emit compares.
 * `deleteOp` null: the leaf is cleared only through its container.
 */
function valuePart(setOp: string, deleteOp: string | null, target: string | undefined, before: string, after: string): Part {
  const ops: Ops = [];
  if (after) leafOp(ops, setOp, "", target, before, after);
  else if (before && deleteOp) ops.push(del(deleteOp, target));
  return { was: Boolean(before), now: Boolean(after), ops };
}

/** A valueless leaf; `deleteOp` null as in `valuePart`. */
function flagPart(setOp: string, deleteOp: string | null, target: string | undefined, before: boolean, after: boolean): Part {
  const ops: Ops = [];
  if (after && !before) ops.push(del(setOp, target));
  else if (before && !after && deleteOp) ops.push(del(deleteOp, target));
  return { was: before, now: after, ops };
}

/** A multi leaf: one op per added or removed value. */
function listPart(setOp: string, deleteOp: string, target: string | undefined, before: readonly string[], after: readonly string[]): Part {
  const ops: Ops = [];
  listOps(ops, setOp, deleteOp, target, before, after);
  return { was: before.length > 0, now: after.length > 0, ops };
}

/**
 * Leaves whose node is their only delete (the lab refuses one of them cleared
 * alone, or the builder has no leaf delete): a leaf cleared beside kept ones
 * deletes the node and sets the kept ones again.
 */
function regroupPart<K extends string>(
  setPrefix: string,
  remove: BgpBatchOperation,
  target: string | undefined,
  keys: readonly K[],
  was: Record<K, string>,
  now: Record<K, string>,
): Part {
  const cleared = keys.some((key) => was[key] && !now[key]);
  const sets = keys
    .filter((key) => now[key] && (cleared || now[key] !== was[key]))
    .map((key) => ({ op: `${setPrefix}_${key}`, value: target === undefined ? now[key] : `${target},${now[key]}` }));
  return container(remove, [{ was: keys.some((key) => was[key]), now: keys.some((key) => now[key]), ops: cleared ? [remove, ...sets] : sets }]);
}

/** Deletes before sets: a replaced tag (one local-as, one role) goes before its new value comes. */
const deletesFirst = (ops: Ops): Ops => [...ops.filter((op) => op.op.startsWith("delete_")), ...ops.filter((op) => !op.op.startsWith("delete_"))];

/** A keyword-or-number leaf (`auto` or an index) outside its keywords and range. */
function keywordNumberOk(value: string, keywords: readonly string[], range: NumberRange): boolean {
  return !value || keywords.includes(value) || (/^\d+$/.test(value) && inRange(value, range));
}

// ============================================================================
// Address-family administrative distance
// ============================================================================

export interface BgpDistancePrefixRow {
  prefix: string;
  distance: string;
}

export interface BgpAfDistanceForm {
  external: string;
  internal: string;
  local: string;
  prefixes: BgpDistancePrefixRow[];
}

export function bgpAfDistanceForm(af: BgpAddressFamily | undefined): BgpAfDistanceForm {
  return {
    external: wholeText(af?.distance_external),
    internal: wholeText(af?.distance_internal),
    local: wholeText(af?.distance_local),
    prefixes: (af?.distance_prefixes ?? []).map((p) => ({ prefix: p.prefix, distance: wholeText(p.distance) })),
  };
}

/** Rows the user filled, in the spelling the check and the emit read; a row left blank is dropped. */
function distanceRows(rows: readonly BgpDistancePrefixRow[]): BgpDistancePrefixRow[] {
  return rows
    .map((row) => ({ prefix: text(row.prefix), distance: wholeText(row.distance) }))
    .filter((row) => row.prefix || row.distance);
}

export type BgpDistancePrefixProblemKey =
  | "content.af.distancePrefixRequired"
  | "content.af.distancePrefixInvalid"
  | "content.af.distancePrefixDuplicate"
  | "content.af.distancePrefixValueRange";

/**
 * First problem of the `distance prefix` rows of an address family or of
 * `parameters`. Lab: a prefix needs its distance; the prefix is a network of
 * the family, once (another spelling of a listed prefix is the same prefix).
 */
function distancePrefixProblem(
  rows: readonly BgpDistancePrefixRow[],
  family: "ipv4" | "ipv6",
  range: NumberRange,
): BgpSaveProblem<BgpDistancePrefixProblemKey> | null {
  const seen = new Set<string>();
  for (const row of distanceRows(rows)) {
    if (!row.prefix) return { key: "content.af.distancePrefixRequired" };
    if (!isFamilyPrefix(row.prefix, family)) {
      return { key: "content.af.distancePrefixInvalid", values: { prefix: row.prefix, family: family === "ipv6" ? "IPv6" : "IPv4" } };
    }
    const key = canonicalPrefix(row.prefix);
    if (seen.has(key)) return { key: "content.af.distancePrefixDuplicate", values: { prefix: row.prefix } };
    seen.add(key);
    if (!row.distance || !inRange(row.distance, range)) {
      return { key: "content.af.distancePrefixValueRange", values: { prefix: row.prefix, ...range } };
    }
  }
  return null;
}

/**
 * The `distance prefix` rows across an edit. A removed prefix is its delete;
 * a new or changed distance is a set (the lab refuses a prefix without one).
 * A loaded prefix keeps its stored spelling in both.
 */
function distancePrefixPart(
  setOp: string,
  deleteOp: string,
  target: string | undefined,
  loaded: readonly BgpDistancePrefixRow[],
  rows: readonly BgpDistancePrefixRow[],
): Part {
  const at = (value: string) => (target === undefined ? value : `${target},${value}`);
  const before = distanceRows(loaded);
  const after = distanceRows(rows);
  const ops: Ops = [];
  const stays = new Set(after.map((row) => canonicalPrefix(row.prefix)));
  for (const stored of before) {
    if (!stays.has(canonicalPrefix(stored.prefix))) ops.push({ op: deleteOp, value: at(stored.prefix) });
  }
  const stored = new Map(before.map((row) => [canonicalPrefix(row.prefix), row]));
  for (const row of after) {
    const was = stored.get(canonicalPrefix(row.prefix));
    if (was?.distance !== row.distance) ops.push({ op: setOp, value: at(`${was?.prefix ?? row.prefix},${row.distance}`) });
  }
  return { was: before.length > 0, now: after.length > 0, ops };
}

const TRIO = ["external", "internal", "local"] as const;

/** The distance trio: set together (the save check), so it is cleared only through its container. */
function trioPart(setPrefix: string, target: string | undefined, was: Record<(typeof TRIO)[number], string>, now: Record<(typeof TRIO)[number], string>): Part {
  return container(null, TRIO.map((leaf) => valuePart(`${setPrefix}_${leaf}`, null, target, wholeText(was[leaf]), wholeText(now[leaf]))));
}

export type BgpAfDistanceProblemKey =
  | "content.af.distanceRange"
  | "content.af.distanceIncomplete"
  | BgpDistancePrefixProblemKey
  | "content.af.distancePrefixNeedsTrio";

/**
 * The lab refuses a partial trio (external, internal and local are set together)
 * and a distance prefix without the trio. The prefix is ipv6net on ipv6-*
 * address families and ipv4net otherwise.
 */
export function bgpAfDistanceProblem(
  afi: string,
  form: BgpAfDistanceForm,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<BgpAfDistanceProblemKey> | null {
  const distanceRange = bgpRange(ranges, "distance");
  const trio = TRIO.map((leaf) => wholeText(form[leaf]));
  if (trio.some((value) => !inRange(value, distanceRange))) {
    return { key: "content.af.distanceRange", values: { ...distanceRange } };
  }
  const setCount = trio.filter(Boolean).length;
  if (setCount > 0 && setCount < trio.length) return { key: "content.af.distanceIncomplete" };
  const prefixProblem = distancePrefixProblem(form.prefixes, afiFamily(afi), distanceRange);
  if (prefixProblem) return prefixProblem;
  if (distanceRows(form.prefixes).length > 0 && setCount === 0) return { key: "content.af.distancePrefixNeedsTrio" };
  return null;
}

// ============================================================================
// One address family among the others
// ============================================================================

/** The cards of the address-family tab: each edits its own leaves of one family. */
type AfSection = "networks" | "aggregates" | "redistribute" | "maximumPaths" | "distance" | "vpn" | "localInstall" | "evpn";

/** What a loaded address family holds, by the card that edits it. */
function afHolds(af: BgpAddressFamily): Record<AfSection, boolean> {
  const vpn = normalVpn(bgpAfVpnForm(af.vpn));
  return {
    networks: af.networks.length > 0,
    aggregates: af.aggregate_addresses.length > 0,
    redistribute: af.redistribute.length > 0,
    maximumPaths: af.maximum_paths_ebgp != null || af.maximum_paths_ibgp != null,
    distance: TRIO.some((leaf) => af[`distance_${leaf}`] != null) || af.distance_prefixes.length > 0,
    vpn: Object.values(vpn).some((value) => (typeof value === "object" ? Object.keys(value).length > 0 : Boolean(value))),
    localInstall: af.local_install || af.local_install_interfaces.length > 0,
    evpn: (af.evpn_flags ?? []).length > 0
      || Object.values(af.evpn ?? {}).some((value) => (Array.isArray(value) ? value.length > 0 : Boolean(value))),
  };
}

/**
 * The ops of one card's edit (`part`) of address family `afi`. An edit that
 * leaves the family with nothing deletes the family, and the last family
 * takes the `address-family` node with it.
 */
function familyOps(families: readonly BgpAddressFamily[], afi: string, section: AfSection, part: Part): Ops {
  const af = families.find((family) => family.afi === afi);
  const holds = af ? afHolds(af) : null;
  const rest = holds !== null && (Object.keys(holds) as AfSection[]).some((name) => name !== section && holds[name]);
  // The l2vpn-evpn family has its own delete (the same path).
  const remove = afi === "l2vpn-evpn" ? del("delete_af_l2vpn_evpn") : del("delete_af", afi);
  const family = container(remove, [part, kept(rest)], af !== undefined);
  return deletesFirst(container(del("delete_address_family"), [family, kept(families.some((other) => other.afi !== afi))]).ops);
}

/** Ops from the loaded address family to the form; run bgpAfDistanceProblem first. */
export function bgpAfDistanceOps(families: readonly BgpAddressFamily[], afi: string, form: BgpAfDistanceForm): BgpBatchOperation[] {
  const before = bgpAfDistanceForm(families.find((family) => family.afi === afi));
  return familyOps(families, afi, "distance", container(del("delete_af_distance", afi), [
    trioPart("set_af_distance", afi, before, form),
    distancePrefixPart("set_af_distance_prefix", "delete_af_distance_prefix", afi, before.prefixes, form.prefixes),
  ]));
}

// ============================================================================
// Address-family VPN export / import
// ============================================================================

const ROUTE_TARGETS = ["both", "import", "export"] as const;
type VpnRouteTargets = `route_target_vpn_${(typeof ROUTE_TARGETS)[number]}`;
const VPN_ROUTE_TARGETS = ROUTE_TARGETS.map((rt) => `route_target_vpn_${rt}` as const);

export interface BgpAfVpnForm extends Record<VpnRouteTargets, string[]> {
  export_vpn: boolean;
  import_vpn: boolean;
  import_vrfs: string[];
  label_vpn_export: string;
  label_vpn_per_nexthop: boolean;
  nexthop_vpn_export: string;
  rd_vpn_export: string;
  route_map_vpn_import: string;
  route_map_vpn_export: string;
  route_map_vrf_import: string;
  sid_vpn_export: string;
  /** Text typed in a route-target add box and not added yet, by list. */
  pending: Partial<Record<VpnRouteTargets, string>>;
}

/** Lab: `route-target vpn <x>` is one value holding a space-separated list. */
const targetList = (value: string | null | undefined): string[] => wordList(text(value).split(/\s+/));

export function bgpAfVpnForm(vpn: BgpAddressFamilyVpn | undefined): BgpAfVpnForm {
  return {
    export_vpn: vpn?.export_vpn ?? false,
    import_vpn: vpn?.import_vpn ?? false,
    import_vrfs: [...(vpn?.import_vrfs ?? [])],
    label_vpn_export: text(vpn?.label_vpn_export),
    label_vpn_per_nexthop: vpn?.label_vpn_per_nexthop ?? false,
    nexthop_vpn_export: text(vpn?.nexthop_vpn_export),
    rd_vpn_export: text(vpn?.rd_vpn_export),
    route_target_vpn_both: targetList(vpn?.route_target_vpn_both),
    route_target_vpn_import: targetList(vpn?.route_target_vpn_import),
    route_target_vpn_export: targetList(vpn?.route_target_vpn_export),
    route_map_vpn_import: text(vpn?.route_map_vpn_import),
    route_map_vpn_export: text(vpn?.route_map_vpn_export),
    route_map_vrf_import: text(vpn?.route_map_vrf_import),
    sid_vpn_export: text(vpn?.sid_vpn_export),
    pending: {},
  };
}

/** The form with every value in the spelling the emit compares; a typed-but-not-added route target is merged. */
function normalVpn(form: BgpAfVpnForm): BgpAfVpnForm {
  const targets = (name: VpnRouteTargets) => wordList(withPendingValue(form[name], form.pending[name] ?? ""));
  return {
    ...form,
    import_vrfs: wordList(form.import_vrfs),
    label_vpn_export: wholeText(form.label_vpn_export),
    nexthop_vpn_export: text(form.nexthop_vpn_export),
    rd_vpn_export: text(form.rd_vpn_export),
    route_target_vpn_both: targets("route_target_vpn_both"),
    route_target_vpn_import: targets("route_target_vpn_import"),
    route_target_vpn_export: targets("route_target_vpn_export"),
    route_map_vpn_import: text(form.route_map_vpn_import),
    route_map_vpn_export: text(form.route_map_vpn_export),
    route_map_vrf_import: text(form.route_map_vrf_import),
    sid_vpn_export: wholeText(form.sid_vpn_export),
    pending: {},
  };
}

const U16: NumberRange = { min: 0, max: 65535 };
const U32: NumberRange = { min: 0, max: 4294967295 };

/**
 * A route distinguisher or one route target as the lab's bgp-rd-rt validator
 * reads it: `A.B.C.D:MN` (MN 0-65535), `EF:OPQR` (2-byte AS, 4-byte number)
 * or `GHJK:MN` (4-byte AS, 2-byte number).
 */
export function isRdOrRouteTarget(value: string): boolean {
  // Neither part holds a space or is empty, so the shared check's trimming and blank pass never apply.
  const match = /^(\S+):(\d+)$/.exec(value.trim());
  if (!match) return false;
  const [, head, tail] = match;
  if (head.includes(".")) return isIPv4Address(head) && inRange(tail, U16);
  if (!inRange(head, U32)) return false;
  return inRange(tail, inRange(head, U16) ? U32 : U16);
}

export type BgpAfVpnProblemKey =
  | "content.af.vpn.labelInvalid"
  | "content.af.vpn.nexthopInvalid"
  | "content.af.vpn.rdInvalid"
  | "content.af.vpn.routeTargetInvalid"
  | "content.af.vpn.routeTargetBothConflict"
  | "content.af.vpn.sidInvalid"
  | "content.af.vpn.importVrfWithVpn";

/** What the keyword-or-number leaves of the VPN card take: the served keywords and ranges. */
export interface BgpKeywordLeaves {
  ranges: BgpRanges | null | undefined;
  /** `features.label_vpn_export.values`. */
  labelKeywords: readonly string[];
  /** `features.sid_export.values`. */
  sidKeywords: readonly string[];
}

export function bgpAfVpnProblem(form: BgpAfVpnForm, served: BgpKeywordLeaves): BgpSaveProblem<BgpAfVpnProblemKey> | null {
  const vpn = normalVpn(form);
  const labelRange = bgpRange(served.ranges, "label");
  const sidRange = bgpRange(served.ranges, "sid_index");
  if (!keywordNumberOk(vpn.label_vpn_export, served.labelKeywords, labelRange)) {
    return { key: "content.af.vpn.labelInvalid", values: { ...labelRange }, lists: { keywords: [...served.labelKeywords] } };
  }
  if (!keywordNumberOk(vpn.sid_vpn_export, served.sidKeywords, sidRange)) {
    return { key: "content.af.vpn.sidInvalid", values: { ...sidRange }, lists: { keywords: [...served.sidKeywords] } };
  }
  if (vpn.nexthop_vpn_export && !isIPAddress(vpn.nexthop_vpn_export)) return { key: "content.af.vpn.nexthopInvalid" };
  if (vpn.rd_vpn_export && !isRdOrRouteTarget(vpn.rd_vpn_export)) return { key: "content.af.vpn.rdInvalid" };
  const bad = VPN_ROUTE_TARGETS.flatMap((name) => vpn[name]).find((target) => !isRdOrRouteTarget(target));
  if (bad) return { key: "content.af.vpn.routeTargetInvalid", values: { value: bad } };
  const targets = (name: VpnRouteTargets) => vpn[name].length > 0;
  // Lab: "conflicts with route-target vpn both".
  if (targets("route_target_vpn_both") && (targets("route_target_vpn_import") || targets("route_target_vpn_export"))) {
    return { key: "content.af.vpn.routeTargetBothConflict" };
  }
  // Lab: `import vrf` / `route-map vrf import` and the VPN leaking leaves of
  // the same address family refuse each other.
  const vrfLeak = vpn.import_vrfs.length > 0 || vpn.route_map_vrf_import;
  const vpnLeak = vpn.import_vpn || vpn.export_vpn || vpn.rd_vpn_export
    || VPN_ROUTE_TARGETS.some(targets)
    || vpn.route_map_vpn_import || vpn.route_map_vpn_export;
  if (vrfLeak && vpnLeak) return { key: "content.af.vpn.importVrfWithVpn" };
  return null;
}

/** The VPN leaves of address family `afi` across an edit, container by container. */
function vpnPart(afi: string, was: BgpAfVpnForm, now: BgpAfVpnForm): Part {
  type TextLeaf = {
    [K in keyof BgpAfVpnForm]: BgpAfVpnForm[K] extends string ? K : never;
  }[keyof BgpAfVpnForm];
  const value = (name: TextLeaf) => valuePart(`set_af_${name}`, `delete_af_${name}`, afi, was[name], now[name]);
  const node = (name: string, parts: Part[]) => container(del(`delete_af_${name}`, afi), parts);
  return container(null, [
    node("export", [flagPart("set_af_export_vpn", "delete_af_export_vpn", afi, was.export_vpn, now.export_vpn)]),
    node("import", [
      flagPart("set_af_import_vpn", "delete_af_import_vpn", afi, was.import_vpn, now.import_vpn),
      listPart("set_af_import_vrf", "delete_af_import_vrf", afi, was.import_vrfs, now.import_vrfs),
    ]),
    node("label", [node("label_vpn", [
      value("label_vpn_export"),
      flagPart("set_af_label_vpn_allocation_mode_per_nexthop", "delete_af_label_vpn_allocation_mode", afi, was.label_vpn_per_nexthop, now.label_vpn_per_nexthop),
    ])]),
    node("nexthop", [node("nexthop_vpn", [value("nexthop_vpn_export")])]),
    node("rd", [node("rd_vpn", [value("rd_vpn_export")])]),
    node("route_map", [
      node("route_map_vpn", [value("route_map_vpn_import"), value("route_map_vpn_export")]),
      node("route_map_vrf", [value("route_map_vrf_import")]),
    ]),
    // One value per list: the targets joined by a space.
    node("route_target", [node("route_target_vpn", VPN_ROUTE_TARGETS.map((name) =>
      valuePart(`set_af_${name}`, `delete_af_${name}`, afi, was[name].join(" "), now[name].join(" ")),
    ))]),
    node("sid", [node("sid_vpn", [value("sid_vpn_export")])]),
  ]);
}

/** Ops from the loaded VPN leaves to the form; run bgpAfVpnProblem first. */
export function bgpAfVpnOps(families: readonly BgpAddressFamily[], afi: string, form: BgpAfVpnForm): BgpBatchOperation[] {
  const was = normalVpn(bgpAfVpnForm(families.find((family) => family.afi === afi)?.vpn));
  return familyOps(families, afi, "vpn", vpnPart(afi, was, normalVpn(form)));
}

// ============================================================================
// Interface (unnumbered) neighbor
// ============================================================================

/** `none`: the neighbor has no interface node (an address neighbor); the others write it. */
export type BgpNeighborInterfaceMode = "none" | "standard" | "v6only";

export interface BgpNeighborInterfaceForm {
  mode: BgpNeighborInterfaceMode;
  remoteAs: string;
  peerGroup: string;
}

const NO_INTERFACE: BgpNeighborInterface = {
  remote_as: null, peer_group: null, v6only: false, v6only_remote_as: null, v6only_peer_group: null, source_interface: null,
};

/** The form of a loaded interface node. A v6only node shows its v6only leaves. */
export function bgpNeighborInterfaceForm(iface: BgpNeighborInterface | null | undefined): BgpNeighborInterfaceForm {
  if (!iface) return { mode: "none", remoteAs: "", peerGroup: "" };
  if (iface.v6only) {
    return { mode: "v6only", remoteAs: iface.v6only_remote_as ?? "", peerGroup: iface.v6only_peer_group ?? "" };
  }
  return { mode: "standard", remoteAs: iface.remote_as ?? "", peerGroup: iface.peer_group ?? "" };
}

/** The interface node a form writes (null removes it). */
export function bgpNeighborInterfaceFromForm(form: BgpNeighborInterfaceForm): BgpNeighborInterface | null {
  if (form.mode === "none") return null;
  // A number in one spelling (`065000` is `65000`); a word (`internal`, `external`, `auto`) as typed.
  const remoteAs = wholeOrNull(form.remoteAs);
  const peerGroup = text(form.peerGroup) || null;
  return form.mode === "v6only"
    ? { ...NO_INTERFACE, v6only: true, v6only_remote_as: remoteAs, v6only_peer_group: peerGroup }
    : { ...NO_INTERFACE, remote_as: remoteAs, peer_group: peerGroup };
}

export type BgpNeighborInterfaceProblemKey =
  | "neighborModal.interfaceSessionRequired"
  | "form.remoteAsInvalid"
  | "form.routeReflectorNeedsIbgp"
  | "form.localAsIsSystemAs"
  | "form.localAsIsRemoteAs"
  | "form.localAsNeedsEbgp"
  | "form.remoteAsRequired"
  | "form.remoteAsOverridesPeerGroup"
  | "form.peerGroupMixed";

export interface BgpNeighborInterfaceContext {
  /** Words the device takes as a remote-as (`remoteAsWords`). */
  remoteAsWords: readonly string[];
  ranges: BgpRanges | null | undefined;
  /** Any enabled address family sets route-reflector-client. */
  routeReflectorClient: boolean;
  systemAs: string | null | undefined;
  /** The neighbor's local-as (blank when none). */
  localAs?: string;
  /** Remote-as each configured peer group sets, by name (null when it sets none). */
  peerGroupRemoteAs?: Record<string, string | null>;
  /** Own remote-as of the other members of the session's peer group. */
  memberRemoteAs?: (string | null)[];
}

export function bgpNeighborInterfaceProblem(
  form: BgpNeighborInterfaceForm,
  context: BgpNeighborInterfaceContext,
): BgpSaveProblem<BgpNeighborInterfaceProblemKey> | null {
  if (form.mode === "none") return null;
  // The text `bgpNeighborInterfaceFromForm` sends: a number in one spelling, a word as typed.
  const remoteAs = wholeText(form.remoteAs);
  if (!remoteAs && !text(form.peerGroup)) return { key: "neighborModal.interfaceSessionRequired" };
  const asnRange = bgpRange(context.ranges, "asn");
  if (remoteAs && !context.remoteAsWords.includes(remoteAs) && !(/^\d+$/.test(remoteAs) && inRange(remoteAs, asnRange))) {
    return { key: "form.remoteAsInvalid", values: { ...asnRange }, lists: { words: [...context.remoteAsWords] } };
  }
  // The session against its peer group and the local-as / route-reflector
  // rules, as peerProblem reads an address neighbor: the effective remote-as
  // is the session's own, else its peer group's.
  const peerGroup = text(form.peerGroup);
  const inherited = peerGroup ? text(context.peerGroupRemoteAs?.[peerGroup]) : "";
  if (!remoteAs && !inherited) return { key: "form.remoteAsRequired" };
  // Lab: 'Peer-group member "<if>" cannot override remote-as of peer-group "<pg>"!'
  if (remoteAs && inherited) return { key: "form.remoteAsOverridesPeerGroup" };
  const systemAs = wholeText(context.systemAs);
  const localAs = wholeText(context.localAs);
  const effective = remoteAs || inherited;
  const isIbgp = (asn: string) => isIbgpRemoteAs(asn, systemAs);
  const numeric = /^\d+$/.test(effective);
  // Lab: members must be all internal or all external; `auto` counts as external.
  if (peerGroup && (context.memberRemoteAs ?? []).some((asn) => asn && isIbgp(asn) !== isIbgp(effective))) {
    return { key: "form.peerGroupMixed" };
  }
  if (localAs && localAs === systemAs) return { key: "form.localAsIsSystemAs" };
  if (localAs && numeric && wholeText(effective) === localAs) return { key: "form.localAsIsRemoteAs" };
  // Lab: local-as is refused only against a numeric remote-as equal to the
  // system AS; `internal` (own or inherited) commits.
  if (localAs && numeric && wholeText(effective) === systemAs) return { key: "form.localAsNeedsEbgp" };
  // Lab: route-reflector-client only for iBGP peers; `auto` counts as external.
  if (context.routeReflectorClient && !isIbgp(effective)) return { key: "form.routeReflectorNeedsIbgp" };
  return null;
}

/**
 * Ops of the interface node of neighbor `address`: a removed node is one
 * delete, a new node its sets, an edited node the changed leaves only. A
 * switch from v6only to standard deletes the v6only node with its leaves;
 * within v6only each changed leaf is set or deleted on its own.
 */
export function bgpNeighborInterfaceOps(
  address: string,
  original: BgpNeighborInterface | null | undefined,
  updated: BgpNeighborInterface | null | undefined,
): BgpBatchOperation[] {
  if (!updated) return original ? [{ op: "delete_neighbor_interface", value: address }] : [];
  const was: BgpNeighborInterface = original ?? NO_INTERFACE;
  const deletes: BgpBatchOperation[] = [];
  const sets: BgpBatchOperation[] = [];
  const leaf = (before: string | null | undefined, after: string | null | undefined, name: string) => {
    if ((before ?? "") === (after ?? "")) return;
    if (after) sets.push({ op: `set_neighbor_interface_${name}`, value: `${address},${after}` });
    else deletes.push({ op: `delete_neighbor_interface_${name}`, value: address });
  };
  // The remote-as compares as `wholeText` on both sides: a stored `065000` against `65000` is no change.
  leaf(wholeText(was.remote_as), wholeText(updated.remote_as), "remote_as");
  leaf(was.peer_group, updated.peer_group, "peer_group");
  if (was.v6only && !updated.v6only) {
    deletes.push({ op: "delete_neighbor_interface_v6only", value: address });
  } else {
    leaf(wholeText(was.v6only_remote_as), wholeText(updated.v6only_remote_as), "v6only_remote_as");
    leaf(was.v6only_peer_group, updated.v6only_peer_group, "v6only_peer_group");
  }
  // Only an address neighbor takes it; clearing it removes the node (the null `updated` above).
  leaf(was.source_interface, updated.source_interface, "source_interface");
  return [...deletes, ...sets];
}

// ============================================================================
// Neighbor and peer-group address families
// ============================================================================

export type BgpPeerKind = "neighbor" | "peer_group";

export const BLANK_PEER_AF: Readonly<BgpNeighborAddressFamilyConfig> = Object.freeze({
  route_map_export: null,
  route_map_import: null,
  prefix_list_export: null,
  prefix_list_import: null,
  filter_list_export: null,
  filter_list_import: null,
  distribute_list_export: null,
  distribute_list_import: null,
  soft_reconfiguration_inbound: false,
  route_reflector_client: false,
  route_server_client: false,
  nexthop_self: false,
  nexthop_self_force: false,
  addpath_tx_all: false,
  addpath_tx_per_as: false,
  allowas_in_number: null,
  as_override: false,
  attribute_unchanged_as_path: false,
  attribute_unchanged_med: false,
  attribute_unchanged_next_hop: false,
  default_originate: false,
  default_originate_route_map: null,
  maximum_prefix: null,
  maximum_prefix_out: null,
  remove_private_as: false,
  remove_private_as_all: false,
  disable_send_community_extended: false,
  disable_send_community_standard: false,
  weight: null,
  unsuppress_map: null,
  capability_orf_prefix_list_receive: false,
  capability_orf_prefix_list_send: false,
  conditionally_advertise_advertise_map: null,
  conditionally_advertise_exist_map: null,
  conditionally_advertise_non_exist_map: null,
  nexthop_local_unchanged: false,
});

type PeerAfNumber = "allowas_in_number" | "maximum_prefix" | "maximum_prefix_out" | "weight";

/**
 * One address family of a neighbor or peer-group as its form holds it: the
 * loaded leaves, with each number as the text typed (a loaded config passes as is).
 */
export type BgpPeerAfDraft = Omit<BgpNeighborAddressFamilyConfig, PeerAfNumber> & Record<PeerAfNumber, string | number | null>;

export const blankPeerAf = (): BgpPeerAfDraft => ({ ...BLANK_PEER_AF });

type GroupField =
  | `${"route_map" | "prefix_list" | "filter_list" | "distribute_list"}_${"import" | "export"}`
  | "soft_reconfiguration_inbound" | "nexthop_local_unchanged"
  | "attribute_unchanged_as_path" | "attribute_unchanged_med" | "attribute_unchanged_next_hop"
  | "disable_send_community_extended" | "disable_send_community_standard"
  | "capability_orf_prefix_list_send" | "capability_orf_prefix_list_receive";

/**
 * Ops of one address family of a neighbor or peer-group (`kind`), from the
 * loaded leaves to the edited ones. A leaf with a sub-option (nexthop-self
 * force, default-originate route-map, remove-private-as all) is removed with
 * its parent. A group (route-map, prefix-list, filter-list, distribute-list,
 * soft-reconfiguration, nexthop-local, attribute-unchanged,
 * disable-send-community, ORF, conditional advertisement) drops its node
 * when every leaf goes, and per leaf otherwise.
 */
export function bgpPeerAfOps(
  kind: BgpPeerKind,
  owner: string,
  afi: string,
  original: BgpPeerAfDraft,
  updated: BgpPeerAfDraft,
): BgpBatchOperation[] {
  const ops: BgpBatchOperation[] = [];
  const v = `${owner},${afi}`;
  const op = (verb: "set" | "delete", leaf: string) => `${verb}_${kind}_af_${leaf}`;
  const flag = (before: boolean, after: boolean, leaf: string) => {
    if (Boolean(before) !== Boolean(after)) ops.push({ op: op(after ? "set" : "delete", leaf), value: v });
  };
  const value = (
    before: string | number | null,
    after: string | number | null,
    setLeaf: string,
    deleteLeaf = setLeaf,
    spell: (raw: string | number | null) => string = text,
  ) => {
    const was = spell(before);
    const now = spell(after);
    if (was === now) return;
    ops.push(now ? { op: op("set", setLeaf), value: `${v},${now}` } : { op: op("delete", deleteLeaf), value: v });
  };
  // A group of leaves under one node: the last one out deletes the node (`parent`), or the
  // node above it (`top`) where the group is all that node holds.
  const group = (parent: string, fields: readonly GroupField[], top?: string) => {
    const node = container(del(op("delete", parent), v), fields.map((field) => {
      const was = original[field];
      const now = updated[field];
      return typeof was === "boolean" || typeof now === "boolean"
        ? flagPart(op("set", field), op("delete", field), v, Boolean(was), Boolean(now))
        : valuePart(op("set", field), op("delete", field), v, text(was), text(now));
    }));
    ops.push(...(top ? container(del(op("delete", top), v), [node]) : node).ops);
  };
  for (const parent of ["route_map", "prefix_list", "filter_list", "distribute_list"] as const) {
    group(parent, [`${parent}_import`, `${parent}_export`]);
  }
  group("soft_reconfiguration", ["soft_reconfiguration_inbound"]);
  flag(original.route_reflector_client, updated.route_reflector_client, "route_reflector_client");
  flag(original.route_server_client, updated.route_server_client, "route_server_client");
  if (!updated.nexthop_self && original.nexthop_self) {
    ops.push({ op: op("delete", "nexthop_self"), value: v });
  } else if (updated.nexthop_self) {
    flag(original.nexthop_self, true, "nexthop_self");
    flag(original.nexthop_self_force, updated.nexthop_self_force, "nexthop_self_force");
  }
  flag(original.addpath_tx_all, updated.addpath_tx_all, "addpath_tx_all");
  flag(original.addpath_tx_per_as, updated.addpath_tx_per_as, "addpath_tx_per_as");
  value(original.allowas_in_number, updated.allowas_in_number, "allowas_in_number", "allowas_in", wholeText);
  flag(original.as_override, updated.as_override, "as_override");
  group("attribute_unchanged", ["attribute_unchanged_as_path", "attribute_unchanged_med", "attribute_unchanged_next_hop"]);
  if (!updated.default_originate && original.default_originate) {
    ops.push({ op: op("delete", "default_originate"), value: v });
  } else if (updated.default_originate) {
    flag(original.default_originate, true, "default_originate");
    value(original.default_originate_route_map, updated.default_originate_route_map, "default_originate_route_map");
  }
  value(original.maximum_prefix, updated.maximum_prefix, "maximum_prefix", "maximum_prefix", wholeText);
  value(original.maximum_prefix_out, updated.maximum_prefix_out, "maximum_prefix_out", "maximum_prefix_out", wholeText);
  if (!updated.remove_private_as && original.remove_private_as) {
    ops.push({ op: op("delete", "remove_private_as"), value: v });
  } else if (updated.remove_private_as) {
    flag(original.remove_private_as, true, "remove_private_as");
    flag(original.remove_private_as_all, updated.remove_private_as_all, "remove_private_as_all");
  }
  group("disable_send_community", ["disable_send_community_extended", "disable_send_community_standard"]);
  value(original.weight, updated.weight, "weight", "weight", wholeText);
  value(original.unsuppress_map, updated.unsuppress_map, "unsuppress_map");
  group("nexthop_local", ["nexthop_local_unchanged"]);
  // ORF is all `capability` holds: the node goes when both directions go.
  group("capability_orf", ["capability_orf_prefix_list_send", "capability_orf_prefix_list_receive"], "capability");
  // Conditional advertisement: the node goes with its advertise-map.
  const caWas = text(original.conditionally_advertise_advertise_map);
  const caNow = text(updated.conditionally_advertise_advertise_map);
  if (caWas && !caNow) {
    ops.push({ op: op("delete", "conditionally_advertise"), value: v });
  } else if (caNow) {
    for (const leaf of ["exist_map", "non_exist_map"] as const) {
      const key = `conditionally_advertise_${leaf}` as const;
      if (!text(updated[key]) && text(original[key])) ops.push({ op: op("delete", key), value: v });
    }
    value(original.conditionally_advertise_advertise_map, updated.conditionally_advertise_advertise_map, "conditionally_advertise_advertise_map");
    for (const leaf of ["exist_map", "non_exist_map"] as const) {
      const key = `conditionally_advertise_${leaf}` as const;
      if (text(updated[key]) && text(updated[key]) !== text(original[key])) {
        ops.push({ op: op("set", key), value: `${v},${text(updated[key])}` });
      }
    }
  }
  return ops;
}

/** Label of each range-checked address-family field. */
export const AF_RANGE_LABEL_KEYS = {
  maximumPrefix: "neighborModal.maximumPrefix",
  maximumPrefixOut: "neighborModal.maximumPrefixOut",
  allowasIn: "neighborModal.allowasIn",
  weight: "neighborModal.weight",
} as const satisfies Record<NeighborAfRangeField, string>;

export type BgpPeerAfProblemKey =
  | "form.afRangeInvalid"
  | "form.conditionalAdvertiseNeedsAdvertiseMap"
  | "form.conditionalAdvertiseNeedsOneCondition"
  | "form.addpathPerAsNeedsDeterministicMed"
  | "form.prefixListWithDistributeList";

export interface BgpPeerAfProblem
  extends BgpSaveProblem<BgpPeerAfProblemKey, (typeof AF_RANGE_LABEL_KEYS)[NeighborAfRangeField]> {
  values: Record<string, string | number>;
}

/**
 * First save problem of the enabled address families of a neighbor or
 * peer-group. Lab rules: conditional advertisement takes an advertise-map
 * and exactly one of exist-map / non-exist-map; a prefix-list and a
 * distribute-list cannot share a direction; addpath-tx-per-as needs
 * `parameters deterministic-med`.
 */
export function bgpPeerAfProblem(
  families: Record<string, BgpPeerAfDraft>,
  context: { deterministicMed: boolean; ranges: BgpRanges | null | undefined },
): BgpPeerAfProblem | null {
  const afRanges = bgpFieldRanges(context.ranges, NEIGHBOR_AF_RANGE_KEYS);
  for (const [afi, af] of Object.entries(families)) {
    const ranges: Record<NeighborAfRangeField, string | number | null> = {
      maximumPrefix: af.maximum_prefix,
      maximumPrefixOut: af.maximum_prefix_out,
      allowasIn: af.allowas_in_number,
      weight: af.weight,
    };
    for (const field of Object.keys(afRanges) as NeighborAfRangeField[]) {
      const range = afRanges[field];
      if (!inRange(wholeText(ranges[field]), range)) {
        return { key: "form.afRangeInvalid", values: { afi, min: range.min, max: range.max }, fieldKey: AF_RANGE_LABEL_KEYS[field] };
      }
    }
    const advertise = text(af.conditionally_advertise_advertise_map);
    const conditions = [af.conditionally_advertise_exist_map, af.conditionally_advertise_non_exist_map].filter((m) => text(m)).length;
    if (!advertise && conditions > 0) return { key: "form.conditionalAdvertiseNeedsAdvertiseMap", values: { afi } };
    if (advertise && conditions !== 1) return { key: "form.conditionalAdvertiseNeedsOneCondition", values: { afi } };
    // Lab: "Prefix/distribute list can not co-exist" in the same direction.
    for (const direction of ["import", "export"] as const) {
      if (text(af[`prefix_list_${direction}`]) && text(af[`distribute_list_${direction}`])) {
        return { key: "form.prefixListWithDistributeList", values: { afi, direction } };
      }
    }
    if (af.addpath_tx_per_as && !context.deterministicMed) {
      return { key: "form.addpathPerAsNeedsDeterministicMed", values: { afi } };
    }
  }
  return null;
}

// ============================================================================
// Overview: system AS, router id, timers
// ============================================================================

export interface BgpOverviewForm {
  systemAs: string;
  routerId: string;
  keepalive: string;
  holdtime: string;
}

export function bgpOverviewForm(config: Pick<BgpConfig, "system_as" | "parameters" | "timers">): BgpOverviewForm {
  return {
    systemAs: wholeText(config.system_as),
    routerId: text(config.parameters.router_id),
    keepalive: wholeText(config.timers.keepalive),
    holdtime: wholeText(config.timers.holdtime),
  };
}

/** Label of each range-checked overview field. */
export const OVERVIEW_RANGE_LABEL_KEYS = {
  systemAs: "content.overview.systemAs",
  keepalive: "content.overview.keepalive",
  holdtime: "content.overview.holdTime",
} as const satisfies Record<OverviewRangeField, string>;

type OverviewLabelKey = (typeof OVERVIEW_RANGE_LABEL_KEYS)[OverviewRangeField] | "content.overview.routerId";

export function bgpOverviewProblem(
  form: BgpOverviewForm,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<"content.systemAsRequired" | "form.rangeInvalid" | "form.ipv4Invalid", OverviewLabelKey> | null {
  const now = { systemAs: wholeText(form.systemAs), keepalive: wholeText(form.keepalive), holdtime: wholeText(form.holdtime) };
  if (!now.systemAs) return { key: "content.systemAsRequired" };
  const range = firstRangeProblem(now, bgpFieldRanges(ranges, OVERVIEW_RANGE_KEYS));
  if (range) return { key: "form.rangeInvalid", values: { ...range.range }, fieldKey: OVERVIEW_RANGE_LABEL_KEYS[range.field] };
  const routerId = text(form.routerId);
  if (routerId && !isIPv4Address(routerId)) return { key: "form.ipv4Invalid", fieldKey: "content.overview.routerId" };
  return null;
}

/** Ops from the loaded config to the overview form; run bgpOverviewProblem first. */
export function bgpOverviewOps(config: Pick<BgpConfig, "system_as" | "parameters" | "timers">, form: BgpOverviewForm): Ops {
  const ops: Ops = [];
  wholeLeaf(ops, "set_system_as", "delete_system_as", undefined, config.system_as, form.systemAs);
  // The router id is one leaf of `parameters`; the parameters tab holds the others.
  ops.push(...parametersPart(config.parameters, form.routerId, bgpParametersForm(config.parameters)).ops);
  ops.push(...container(del("delete_timers"), [
    valuePart("set_timers_keepalive", "delete_timers_keepalive", undefined, wholeText(config.timers.keepalive), wholeText(form.keepalive)),
    valuePart("set_timers_holdtime", "delete_timers_holdtime", undefined, wholeText(config.timers.holdtime), wholeText(form.holdtime)),
  ]).ops);
  return ops;
}

// ============================================================================
// Listen ranges (dynamic neighbors)
// ============================================================================

export interface BgpListenRangeRow {
  prefix: string;
  peerGroup: string;
}

export interface BgpListenForm {
  limit: string;
  ranges: BgpListenRangeRow[];
}

export function bgpListenForm(listen: BgpListen | null | undefined): BgpListenForm {
  return {
    limit: wholeText(listen?.limit),
    ranges: (listen?.ranges ?? []).map((range) => ({ prefix: range.prefix, peerGroup: text(range.peer_group) })),
  };
}

/** Rows the user filled; a row left blank is dropped. */
function listenRows(form: BgpListenForm): BgpListenRangeRow[] {
  return form.ranges
    .map((row) => ({ prefix: text(row.prefix), peerGroup: text(row.peerGroup) }))
    .filter((row) => row.prefix || row.peerGroup);
}

export type BgpListenProblemKey =
  | "form.rangeInvalid"
  | "content.listen.prefixRequired"
  | "content.listen.prefixInvalid"
  | "content.listen.prefixDuplicate"
  | "content.listen.peerGroupRequired";

/** Lab: a listen range needs its peer-group; the prefix is an IPv4 or IPv6 network. */
export function bgpListenProblem(
  form: BgpListenForm,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<BgpListenProblemKey, "content.overview.connectionLimit"> | null {
  const limitRange = bgpRange(ranges, "listen_limit");
  if (!inRange(wholeText(form.limit), limitRange)) {
    return { key: "form.rangeInvalid", values: { ...limitRange }, fieldKey: "content.overview.connectionLimit" };
  }
  const seen = new Set<string>();
  for (const row of listenRows(form)) {
    if (!row.prefix) return { key: "content.listen.prefixRequired" };
    if (!isIPPrefix(row.prefix)) return { key: "content.listen.prefixInvalid", values: { prefix: row.prefix } };
    const key = canonicalPrefix(row.prefix);
    if (seen.has(key)) return { key: "content.listen.prefixDuplicate", values: { prefix: row.prefix } };
    seen.add(key);
    if (!row.peerGroup) return { key: "content.listen.peerGroupRequired", values: { prefix: row.prefix } };
  }
  return null;
}

/** Ops from the loaded listen node to the form; run bgpListenProblem first. */
export function bgpListenOps(listen: BgpListen | null | undefined, form: BgpListenForm): Ops {
  const before = bgpListenForm(listen);
  const rows = listenRows(form);
  const stays = new Set(rows.map((row) => canonicalPrefix(row.prefix)));
  const removed: Ops = before.ranges
    .filter((stored) => !stays.has(canonicalPrefix(stored.prefix)))
    .map((stored) => ({ op: "delete_listen_range", value: stored.prefix }));
  const stored = new Map(before.ranges.map((range) => [canonicalPrefix(range.prefix), range]));
  const added: Ops = [];
  for (const row of rows) {
    const was = stored.get(canonicalPrefix(row.prefix));
    if (!was) added.push({ op: "set_listen_range", value: row.prefix });
    // A peer-group change is a set: the lab refuses a range without one.
    if (!was || was.peerGroup !== row.peerGroup) {
      added.push({ op: "set_listen_range_peer_group", value: `${was?.prefix ?? row.prefix},${row.peerGroup}` });
    }
  }
  return container(del("delete_listen"), [
    { was: false, now: false, ops: removed },
    valuePart("set_listen_limit", "delete_listen_limit", undefined, before.limit, wholeText(form.limit)),
    { was: before.ranges.length > 0, now: rows.length > 0, ops: added },
  ]).ops;
}

// ============================================================================
// SRv6 locator and per-VRF SID
// ============================================================================

export interface BgpSrv6Form {
  locator: string;
  sidExport: string;
}

export function bgpSrv6Form(config: Pick<BgpConfig, "srv6_locator" | "sid_vpn_per_vrf_export">): BgpSrv6Form {
  return { locator: text(config.srv6_locator), sidExport: wholeText(config.sid_vpn_per_vrf_export) };
}

export function bgpSrv6Problem(
  form: BgpSrv6Form,
  served: Pick<BgpKeywordLeaves, "ranges" | "sidKeywords">,
): BgpSaveProblem<"content.af.vpn.sidInvalid"> | null {
  const range = bgpRange(served.ranges, "sid_index");
  if (!keywordNumberOk(wholeText(form.sidExport), served.sidKeywords, range)) {
    return { key: "content.af.vpn.sidInvalid", values: { ...range }, lists: { keywords: [...served.sidKeywords] } };
  }
  return null;
}

export function bgpSrv6Ops(config: Pick<BgpConfig, "srv6_locator" | "sid_vpn_per_vrf_export">, form: BgpSrv6Form): Ops {
  return [
    ...container(del("delete_srv6"), [
      valuePart("set_srv6_locator", "delete_srv6_locator", undefined, text(config.srv6_locator), text(form.locator)),
    ]).ops,
    // `sid vpn per-vrf export` is all the sid node holds.
    ...container(del("delete_sid"), [
      valuePart("set_sid_vpn_per_vrf_export", "delete_sid_vpn_per_vrf_export", undefined, wholeText(config.sid_vpn_per_vrf_export), wholeText(form.sidExport)),
    ]).ops,
  ];
}

// ============================================================================
// MPLS forwarding interfaces
// ============================================================================

export interface BgpInterfaceRow {
  name: string;
  mplsForwarding: boolean;
}

export function bgpInterfaceRows(interfaces: readonly BgpInterface[] | null | undefined): BgpInterfaceRow[] {
  return (interfaces ?? []).map((iface) => ({ name: iface.name, mplsForwarding: iface.mpls_forwarding }));
}

/**
 * Ops of the `interface <if> mpls forwarding` list. `mpls` is all an entry
 * holds and `forwarding` all `mpls` holds, so an interface without the flag
 * goes as an entry; a loaded entry without the flag goes the same way.
 */
export function bgpInterfacesOps(interfaces: readonly BgpInterface[] | null | undefined, rows: readonly BgpInterfaceRow[]): Ops {
  const stored = new Map((interfaces ?? []).map((iface) => [iface.name, iface.mpls_forwarding]));
  const now = new Map(rows.map((row) => [text(row.name), row.mplsForwarding] as const).filter(([name]) => name));
  const entry = (name: string) =>
    container(del("delete_interface", name), [
      container(del("delete_interface_mpls", name), [
        flagPart("set_interface_mpls_forwarding", null, name, stored.get(name) ?? false, now.get(name) ?? false),
      ]),
    ], stored.has(name));
  return deletesFirst([...new Set([...stored.keys(), ...now.keys()])].flatMap((name) => entry(name).ops));
}

// ============================================================================
// Parameters
// ============================================================================

export const BGP_PARAMETER_FLAGS = [
  "log_neighbor_changes",
  "always_compare_med",
  "deterministic_med",
  "ebgp_requires_policy",
  "graceful_shutdown",
  "no_client_to_client_reflection",
  "no_fast_external_failover",
  "allow_martian_nexthop",
  "disable_ebgp_connected_route_check",
  "fast_convergence",
  "network_import_check",
  "reject_as_sets",
  "route_reflector_allow_outbound_policy",
  "suppress_fib_pending",
  "no_suppress_duplicates",
  "no_ipv6_auto_ra",
  "no_hard_administrative_reset",
  "shutdown",
] as const satisfies readonly (keyof BgpParameters)[];

export type BgpParameterFlag = (typeof BGP_PARAMETER_FLAGS)[number];

export const BGP_BESTPATH_FLAGS = [
  "as_path_confed",
  "as_path_ignore",
  "as_path_multipath_relax",
  "compare_routerid",
  "peer_type_multipath_relax",
] as const;

export type BgpBestpathFlag = (typeof BGP_BESTPATH_FLAGS)[number];

/** The flags under `bestpath as-path`. */
const BESTPATH_AS_PATH_FLAGS = ["as_path_confed", "as_path_ignore", "as_path_multipath_relax"] as const satisfies readonly BgpBestpathFlag[];

const TCP_KEEPALIVE_LEAVES = ["idle", "interval", "probes"] as const;
const DAMPENING_LEAVES = ["half_life", "re_use", "start_suppress_time", "max_suppress_time"] as const;

export interface BgpParametersForm {
  cluster_id: string;
  default_local_pref: string;
  minimum_holdtime: string;
  labeled_unicast: string;
  flags: Record<BgpParameterFlag, boolean>;
  bestpath: Record<BgpBestpathFlag, boolean> & { bandwidth: string; med: string[] };
  as_notation: string;
  input_queue_limit: string;
  output_queue_limit: string;
  update_delay_establish_wait: string;
  update_delay_max_delay: string;
  distance: Record<(typeof TRIO)[number], string>;
  distance_prefixes: BgpDistancePrefixRow[];
  stalepath_time: string;
  conditional_advertisement_timer: string;
  tcp_keepalive: Record<(typeof TCP_KEEPALIVE_LEAVES)[number], string>;
  dampening: Record<(typeof DAMPENING_LEAVES)[number], string>;
  confederation: { identifier: string; peers: string[]; peersInput: string };
}

/**
 * An edit of the confederation fields, applied to the form as it is when it lands: the chip editor
 * sends the peers and the cleared add box in one event, and neither may undo the other.
 */
export function bgpConfederationPatch(
  patch: Partial<BgpParametersForm["confederation"]>,
): (form: BgpParametersForm) => Partial<BgpParametersForm> {
  return (form) => ({ confederation: { ...form.confederation, ...patch } });
}

export function bgpParametersForm(p: BgpParameters): BgpParametersForm {
  const pick = <K extends string>(keys: readonly K[], read: (key: K) => boolean) =>
    Object.fromEntries(keys.map((key) => [key, read(key)])) as Record<K, boolean>;
  return {
    cluster_id: text(p.cluster_id),
    default_local_pref: wholeText(p.default_local_pref),
    minimum_holdtime: wholeText(p.minimum_holdtime),
    labeled_unicast: text(p.labeled_unicast),
    flags: pick(BGP_PARAMETER_FLAGS, (key) => Boolean(p[key])),
    bestpath: {
      ...pick(BGP_BESTPATH_FLAGS, (key) => Boolean(p.bestpath[key])),
      bandwidth: text(p.bestpath.bandwidth),
      med: wordList(p.bestpath.med),
    },
    as_notation: text(p.as_notation),
    input_queue_limit: wholeText(p.input_queue_limit),
    output_queue_limit: wholeText(p.output_queue_limit),
    update_delay_establish_wait: wholeText(p.update_delay_establish_wait),
    update_delay_max_delay: wholeText(p.update_delay_max_delay),
    distance: {
      external: wholeText(p.distance_global.external),
      internal: wholeText(p.distance_global.internal),
      local: wholeText(p.distance_global.local),
    },
    distance_prefixes: (p.distance_prefixes ?? []).map((row) => ({ prefix: row.prefix, distance: wholeText(row.distance) })),
    stalepath_time: wholeText(p.graceful_restart_stalepath_time),
    conditional_advertisement_timer: wholeText(p.conditional_advertisement_timer),
    tcp_keepalive: {
      idle: wholeText(p.tcp_keepalive.idle),
      interval: wholeText(p.tcp_keepalive.interval),
      probes: wholeText(p.tcp_keepalive.probes),
    },
    dampening: {
      half_life: wholeText(p.dampening.half_life),
      re_use: wholeText(p.dampening.re_use),
      start_suppress_time: wholeText(p.dampening.start_suppress_time),
      max_suppress_time: wholeText(p.dampening.max_suppress_time),
    },
    confederation: { identifier: wholeText(p.confederation.identifier), peers: wholeList(p.confederation.peers), peersInput: "" },
  };
}

/** The form with every value in the spelling the emit compares; the typed peer is merged. */
function normalParameters(form: BgpParametersForm): BgpParametersForm {
  const whole = <K extends string>(group: Record<K, string>) =>
    Object.fromEntries(Object.entries<string>(group).map(([key, value]) => [key, wholeText(value)])) as Record<K, string>;
  return {
    ...form,
    cluster_id: text(form.cluster_id),
    default_local_pref: wholeText(form.default_local_pref),
    minimum_holdtime: wholeText(form.minimum_holdtime),
    labeled_unicast: text(form.labeled_unicast),
    bestpath: { ...form.bestpath, bandwidth: text(form.bestpath.bandwidth), med: wordList(form.bestpath.med).sort() },
    as_notation: text(form.as_notation),
    input_queue_limit: wholeText(form.input_queue_limit),
    output_queue_limit: wholeText(form.output_queue_limit),
    update_delay_establish_wait: wholeText(form.update_delay_establish_wait),
    update_delay_max_delay: wholeText(form.update_delay_max_delay),
    distance: whole(form.distance),
    distance_prefixes: distanceRows(form.distance_prefixes),
    stalepath_time: wholeText(form.stalepath_time),
    conditional_advertisement_timer: wholeText(form.conditional_advertisement_timer),
    tcp_keepalive: whole(form.tcp_keepalive),
    dampening: whole(form.dampening),
    confederation: {
      identifier: wholeText(form.confederation.identifier),
      peers: wholeList(withPendingValue(form.confederation.peers, form.confederation.peersInput, wholeText)),
      peersInput: "",
    },
  };
}

/** Label of each range-checked parameter. */
export const PARAMETERS_RANGE_LABEL_KEYS = {
  defaultLocalPref: "content.params.defaultLocalPref",
  minimumHoldtime: "content.params.minimumHoldtime",
  inputQueueLimit: "content.params.inputQueueLimit",
  outputQueueLimit: "content.params.outputQueueLimit",
  updateDelayEstablishWait: "content.params.updateDelayEstablishWait",
  updateDelayMaxDelay: "content.params.updateDelayMaxDelay",
  distanceExternal: "content.params.distance.external",
  distanceInternal: "content.params.distance.internal",
  distanceLocal: "content.params.distance.local",
  stalepathTime: "content.params.stalepathTime",
  conditionalAdvertisementTimer: "content.params.conditionalAdvertisementTimer",
  tcpKeepaliveIdle: "content.params.tcpKeepalive.idle",
  tcpKeepaliveInterval: "content.params.tcpKeepalive.interval",
  tcpKeepaliveProbes: "content.params.tcpKeepalive.probes",
  dampeningHalfLife: "content.params.dampening.half_life",
  dampeningReUse: "content.params.dampening.re_use",
  dampeningStartSuppressTime: "content.params.dampening.start_suppress_time",
  dampeningMaxSuppressTime: "content.params.dampening.max_suppress_time",
  confederationIdentifier: "content.params.confederationIdentifier",
} as const satisfies Record<ParametersRangeField, string>;

export type BgpParametersProblemKey =
  | "form.rangeInvalid"
  | "form.ipv4Invalid"
  | "content.params.deterministicMedInUse"
  | "content.params.distanceIncomplete"
  | "content.params.updateDelayNeedsMaxDelay"
  | "content.params.updateDelayEstablishTooLarge"
  | "content.params.tcpKeepaliveIncomplete"
  | "content.params.dampeningIncomplete"
  | "content.params.confederationPeerInvalid"
  | BgpDistancePrefixProblemKey;

type ParametersLabelKey = (typeof PARAMETERS_RANGE_LABEL_KEYS)[ParametersRangeField] | "content.params.clusterId";

/**
 * First save problem of the parameters form. Lab rules: the distance trio and
 * the tcp-keepalive trio are set together; with a dampening half-life the
 * other three dampening leaves are all set or all empty; establish-wait needs
 * a max-delay at least as large; a distance prefix is an IPv4 network with a
 * distance.
 */
export function bgpParametersProblem(
  config: Pick<BgpConfig, "neighbors" | "peer_groups" | "parameters">,
  form: BgpParametersForm,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<BgpParametersProblemKey, ParametersLabelKey> | null {
  const now = normalParameters(form);
  const range = firstRangeProblem(
    {
      defaultLocalPref: now.default_local_pref,
      minimumHoldtime: now.minimum_holdtime,
      inputQueueLimit: now.input_queue_limit,
      outputQueueLimit: now.output_queue_limit,
      updateDelayEstablishWait: now.update_delay_establish_wait,
      updateDelayMaxDelay: now.update_delay_max_delay,
      distanceExternal: now.distance.external,
      distanceInternal: now.distance.internal,
      distanceLocal: now.distance.local,
      stalepathTime: now.stalepath_time,
      conditionalAdvertisementTimer: now.conditional_advertisement_timer,
      tcpKeepaliveIdle: now.tcp_keepalive.idle,
      tcpKeepaliveInterval: now.tcp_keepalive.interval,
      tcpKeepaliveProbes: now.tcp_keepalive.probes,
      dampeningHalfLife: now.dampening.half_life,
      dampeningReUse: now.dampening.re_use,
      dampeningStartSuppressTime: now.dampening.start_suppress_time,
      dampeningMaxSuppressTime: now.dampening.max_suppress_time,
      confederationIdentifier: now.confederation.identifier,
    },
    bgpFieldRanges(ranges, PARAMETERS_RANGE_KEYS),
  );
  if (range) return { key: "form.rangeInvalid", values: { ...range.range }, fieldKey: PARAMETERS_RANGE_LABEL_KEYS[range.field] };
  if (now.cluster_id && !isIPv4Address(now.cluster_id)) return { key: "form.ipv4Invalid", fieldKey: "content.params.clusterId" };
  const med = deterministicMedOffProblem(config, config.parameters.deterministic_med, now.flags.deterministic_med);
  if (med) return med;
  const filled = (group: Record<string, string>) => Object.values(group).filter(Boolean).length;
  const distances = filled(now.distance);
  if (distances > 0 && distances < TRIO.length) return { key: "content.params.distanceIncomplete" };
  if (now.update_delay_establish_wait && !now.update_delay_max_delay) return { key: "content.params.updateDelayNeedsMaxDelay" };
  if (now.update_delay_establish_wait && Number(now.update_delay_establish_wait) > Number(now.update_delay_max_delay)) {
    return { key: "content.params.updateDelayEstablishTooLarge" };
  }
  const keepalive = filled(now.tcp_keepalive);
  if (keepalive > 0 && keepalive < TCP_KEEPALIVE_LEAVES.length) return { key: "content.params.tcpKeepaliveIncomplete" };
  if (now.dampening.half_life) {
    const rest = [now.dampening.re_use, now.dampening.start_suppress_time, now.dampening.max_suppress_time].filter(Boolean).length;
    if (rest > 0 && rest < 3) return { key: "content.params.dampeningIncomplete" };
  }
  const asnRange = bgpRange(ranges, "asn");
  const badPeer = now.confederation.peers.find((peer) => !/^\d+$/.test(peer) || !inRange(peer, asnRange));
  if (badPeer) return { key: "content.params.confederationPeerInvalid", values: { value: badPeer, ...asnRange } };
  // `parameters distance prefix` is an IPv4 network.
  return distancePrefixProblem(now.distance_prefixes, "ipv4", bgpRange(ranges, "distance"));
}

/**
 * The `parameters` node across an edit. Two forms share it: the overview
 * holds the router id, the parameters tab everything else; each passes the
 * loaded values for the half it does not edit, so the node goes only when
 * both halves end empty.
 */
function parametersPart(current: BgpParameters, routerId: string, form: BgpParametersForm): Part {
  const was = normalParameters(bgpParametersForm(current));
  const now = normalParameters(form);
  type TextLeaf = {
    [K in keyof BgpParametersForm]: BgpParametersForm[K] extends string ? K : never;
  }[keyof BgpParametersForm];
  const value = (name: TextLeaf) => valuePart(`set_parameters_${name}`, `delete_parameters_${name}`, undefined, was[name], now[name]);
  const flag = (name: string, before: boolean, after: boolean) =>
    flagPart(`set_parameters_${name}`, `delete_parameters_${name}`, undefined, before, after);
  const bestpathFlag = (key: BgpBestpathFlag) => flag(`bestpath_${key}`, was.bestpath[key], now.bestpath[key]);
  // The peers delete takes no value: a removed peer clears the list and the kept ones are set again.
  const peersWas = was.confederation.peers;
  const peersNow = now.confederation.peers;
  const removed = peersWas.some((peer) => !peersNow.includes(peer));
  const peers: Ops = peersNow
    .filter((peer) => removed || !peersWas.includes(peer))
    .map((peer) => ({ op: "set_parameters_confederation_peers", value: peer }));

  return container(del("delete_parameters"), [
    valuePart("set_parameters_router_id", "delete_parameters_router_id", undefined, text(current.router_id), text(routerId)),
    value("cluster_id"),
    container(del("delete_parameters_default"), [value("default_local_pref")]),
    value("minimum_holdtime"),
    value("labeled_unicast"),
    ...BGP_PARAMETER_FLAGS.map((key) => flag(key, was.flags[key], now.flags[key])),
    container(del("delete_parameters_bestpath"), [
      // Lab: a bare `as-path` or `peer-type` fails the commit, so the last flag out takes its node.
      container(del("delete_parameters_bestpath_as_path"), BESTPATH_AS_PATH_FLAGS.map(bestpathFlag)),
      bestpathFlag("compare_routerid"),
      container(del("delete_parameters_bestpath_peer_type"), [bestpathFlag("peer_type_multipath_relax")]),
      valuePart("set_parameters_bestpath_bandwidth", "delete_parameters_bestpath_bandwidth", undefined, was.bestpath.bandwidth, now.bestpath.bandwidth),
      listPart("set_parameters_bestpath_med", "delete_parameters_bestpath_med", undefined, was.bestpath.med, now.bestpath.med),
    ]),
    value("as_notation"),
    value("input_queue_limit"),
    value("output_queue_limit"),
    container(del("delete_parameters_update_delay"), [value("update_delay_establish_wait"), value("update_delay_max_delay")]),
    container(del("delete_parameters_distance"), [
      container(del("delete_parameters_distance_global"), [trioPart("set_parameters_distance_global", undefined, was.distance, now.distance)]),
      distancePrefixPart("set_parameters_distance_prefix", "delete_parameters_distance_prefix", undefined, was.distance_prefixes, now.distance_prefixes),
    ]),
    container(del("delete_parameters_graceful_restart"), [
      valuePart("set_parameters_graceful_restart_stalepath_time", null, undefined, was.stalepath_time, now.stalepath_time),
    ]),
    container(del("delete_parameters_conditional_advertisement"), [
      valuePart(
        "set_parameters_conditional_advertisement_timer",
        "delete_parameters_conditional_advertisement_timer",
        undefined,
        was.conditional_advertisement_timer,
        now.conditional_advertisement_timer,
      ),
    ]),
    regroupPart("set_parameters_tcp_keepalive", del("delete_parameters_tcp_keepalive"), undefined, TCP_KEEPALIVE_LEAVES, was.tcp_keepalive, now.tcp_keepalive),
    regroupPart("set_parameters_dampening", del("delete_parameters_dampening"), undefined, DAMPENING_LEAVES, was.dampening, now.dampening),
    container(del("delete_parameters_confederation"), [
      valuePart(
        "set_parameters_confederation_identifier",
        "delete_parameters_confederation_identifier",
        undefined,
        was.confederation.identifier,
        now.confederation.identifier,
      ),
      { was: peersWas.length > 0, now: peersNow.length > 0, ops: removed ? [del("delete_parameters_confederation_peers"), ...peers] : peers },
    ]),
  ]);
}

/** Ops from the loaded parameters to the form; run bgpParametersProblem first. */
export function bgpParametersOps(current: BgpParameters, form: BgpParametersForm): Ops {
  return parametersPart(current, text(current.router_id), form).ops;
}

// ============================================================================
// Address-family networks, redistribution, aggregates, maximum paths
// ============================================================================

export interface BgpNetworkForm {
  prefix: string;
  route_map: string;
  backdoor: boolean;
  path_limit: string;
  label: string;
  rd: string;
}

export const BLANK_NETWORK: Readonly<BgpNetworkForm> = Object.freeze({
  prefix: "", route_map: "", backdoor: false, path_limit: "", label: "", rd: "",
});

export type BgpNetworkProblemKey =
  | "content.prefixInvalid"
  | "content.networkExists"
  | "form.rangeInvalid"
  | "content.af.vpn.rdInvalid";

/** A leaf the address family does not have is not read: its control is hidden. */
function networkLeaves(leaves: readonly string[], form: BgpNetworkForm): BgpNetworkForm {
  const has = (leaf: string) => leaves.includes(`network ${leaf}`);
  return {
    prefix: text(form.prefix),
    route_map: has("route-map") ? text(form.route_map) : "",
    backdoor: has("backdoor") && form.backdoor,
    path_limit: has("path-limit") ? wholeText(form.path_limit) : "",
    label: has("label") ? wholeText(form.label) : "",
    rd: has("rd") ? text(form.rd) : "",
  };
}

export function bgpNetworkProblem(
  afi: string,
  leaves: readonly string[],
  networks: readonly BgpNetwork[],
  form: BgpNetworkForm,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<BgpNetworkProblemKey, "content.af.pathLimit" | "content.af.label"> | null {
  const now = networkLeaves(leaves, form);
  if (!isFamilyPrefix(now.prefix, afiFamily(afi))) return { key: "content.prefixInvalid", values: { prefix: now.prefix, afi } };
  if (networks.some((n) => canonicalPrefix(n.prefix) === canonicalPrefix(now.prefix))) {
    return { key: "content.networkExists", values: { prefix: now.prefix } };
  }
  const pathLimit = bgpPathLimitProblem(now.path_limit, ranges);
  if (pathLimit) return pathLimit;
  const labelRange = bgpRange(ranges, "label");
  if (!inRange(now.label, labelRange)) return { key: "form.rangeInvalid", values: { ...labelRange }, fieldKey: "content.af.label" };
  if (now.rd && !isRdOrRouteTarget(now.rd)) return { key: "content.af.vpn.rdInvalid" };
  return null;
}

/** Ops that add one network with the leaves its address family has. */
export function bgpNetworkAddOps(afi: string, leaves: readonly string[], form: BgpNetworkForm): Ops {
  const now = networkLeaves(leaves, form);
  const at = `${afi},${now.prefix}`;
  const ops: Ops = [{ op: "set_af_network", value: at }];
  if (now.route_map) ops.push({ op: "set_af_network_route_map", value: `${at},${now.route_map}` });
  if (now.backdoor) ops.push({ op: "set_af_network_backdoor", value: at });
  if (now.path_limit) ops.push({ op: "set_af_network_path_limit", value: `${at},${now.path_limit}` });
  if (now.rd) ops.push({ op: "set_af_network_rd", value: `${at},${now.rd}` });
  if (now.label) ops.push({ op: "set_af_network_label", value: `${at},${now.label}` });
  return ops;
}

export function bgpPathLimitProblem(
  value: string,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<"form.rangeInvalid", "content.af.pathLimit"> | null {
  const range = bgpRange(ranges, "network_path_limit");
  return inRange(wholeText(value), range) ? null : { key: "form.rangeInvalid", values: { ...range }, fieldKey: "content.af.pathLimit" };
}

/** The path-limit of a configured network: a set replaces, a cleared value deletes the leaf (the network stays). */
export function bgpNetworkPathLimitOps(afi: string, network: Pick<BgpNetwork, "prefix" | "path_limit">, value: string): Ops {
  const ops: Ops = [];
  const at = `${afi},${network.prefix}`;
  wholeLeaf(ops, "set_af_network_path_limit", "delete_af_network_path_limit", at, network.path_limit, value);
  return ops;
}

/** The route-map of a configured network: a set replaces, a cleared value deletes the leaf (lab: the bare network stays). */
export function bgpNetworkRouteMapOps(afi: string, network: Pick<BgpNetwork, "prefix" | "route_map">, value: string): Ops {
  const ops: Ops = [];
  leafOp(ops, "set_af_network_route_map", "delete_af_network_route_map", `${afi},${network.prefix}`, text(network.route_map), text(value));
  return ops;
}

export function bgpNetworkBackdoorOps(afi: string, prefix: string, backdoor: boolean): Ops {
  return [{ op: backdoor ? "set_af_network_backdoor" : "delete_af_network_backdoor", value: `${afi},${prefix}` }];
}

/** One row of an address-family table (a network, an aggregate) removed: its delete, or the family's when it was the last thing there. */
function rowDeleteOps(families: readonly BgpAddressFamily[], afi: string, section: AfSection, remove: BgpBatchOperation, others: boolean): Ops {
  return familyOps(families, afi, section, container(null, [{ was: true, now: false, ops: [remove] }, kept(others)]));
}

export function bgpNetworkDeleteOps(families: readonly BgpAddressFamily[], afi: string, prefix: string): Ops {
  const af = families.find((family) => family.afi === afi);
  return rowDeleteOps(families, afi, "networks", del("delete_af_network", `${afi},${prefix}`), (af?.networks ?? []).some((n) => n.prefix !== prefix));
}

export function bgpAggregateDeleteOps(families: readonly BgpAddressFamily[], afi: string, prefix: string): Ops {
  const af = families.find((family) => family.afi === afi);
  return rowDeleteOps(
    families,
    afi,
    "aggregates",
    del("delete_af_aggregate_address", `${afi},${prefix}`),
    (af?.aggregate_addresses ?? []).some((a) => a.prefix !== prefix),
  );
}

/**
 * Removes one redistributed protocol, or one routing table (`table` set).
 * Lab: the last source out leaves a bare `redistribute`, so it takes that
 * node (or the family, when that was all it held).
 */
export function bgpRedistributeDeleteOps(
  families: readonly BgpAddressFamily[],
  afi: string,
  source: { protocol: string } | { table: string },
): Ops {
  const af = families.find((family) => family.afi === afi);
  const same = (row: BgpAddressFamily["redistribute"][number]) =>
    "table" in source ? row.protocol === "table" && row.table === source.table : row.protocol === source.protocol;
  const remove = "table" in source
    ? del("delete_af_redistribute_table", `${afi},${source.table}`)
    : del("delete_af_redistribute", `${afi},${source.protocol}`);
  return familyOps(families, afi, "redistribute", container(del("delete_af_redistribute_all", afi), [
    { was: true, now: false, ops: [remove] },
    kept((af?.redistribute ?? []).some((row) => !same(row))),
  ]));
}

export function bgpRedistributeMetricProblem(
  metric: string,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<"form.rangeInvalid", "content.af.metric"> | null {
  const range = bgpRange(ranges, "redistribute_metric");
  return inRange(wholeText(metric), range) ? null : { key: "form.rangeInvalid", values: { ...range }, fieldKey: "content.af.metric" };
}

/** Ops that redistribute one protocol, or one routing table (`table` set), into the address family. */
export function bgpRedistributeAddOps(
  afi: string,
  source: { protocol: string } | { table: string },
  routeMap: string,
  metric: string,
): Ops {
  const table = "table" in source;
  const at = `${afi},${table ? source.table : source.protocol}`;
  const name = table ? "set_af_redistribute_table" : "set_af_redistribute";
  const ops: Ops = [{ op: name, value: at }];
  if (text(routeMap)) ops.push({ op: `${name}_route_map`, value: `${at},${text(routeMap)}` });
  if (wholeText(metric)) ops.push({ op: `${name}_metric`, value: `${at},${wholeText(metric)}` });
  return ops;
}

/** The leaves of a configured redistribute source that its row edits. */
export type BgpRedistributeLeaf = "route_map" | "metric";

/**
 * One leaf of a configured redistribute source (a protocol, or a routing
 * table named as it is stored): a set replaces, a cleared value deletes the
 * leaf (lab: the bare source stays). Run bgpRedistributeMetricProblem first
 * for a metric.
 */
export function bgpRedistributeLeafOps(
  afi: string,
  row: Pick<BgpRedistribute, "protocol" | "table" | BgpRedistributeLeaf>,
  leaf: BgpRedistributeLeaf,
  value: string,
): Ops {
  const table = row.protocol === "table";
  const name = table ? "af_redistribute_table" : "af_redistribute";
  const at = `${afi},${table ? row.table : row.protocol}`;
  const ops: Ops = [];
  if (leaf === "metric") wholeLeaf(ops, `set_${name}_metric`, `delete_${name}_metric`, at, row.metric, value);
  else leafOp(ops, `set_${name}_route_map`, `delete_${name}_route_map`, at, text(row.route_map), text(value));
  return ops;
}

/**
 * A new aggregate is a network of the address family that is not configured
 * yet (another spelling of a configured prefix is the same aggregate).
 */
export function bgpAggregateProblem(
  afi: string,
  aggregates: readonly Pick<BgpAggregateAddress, "prefix">[],
  prefix: string,
): BgpSaveProblem<"content.prefixInvalid" | "content.aggregateExists"> | null {
  const now = text(prefix);
  if (!isFamilyPrefix(now, afiFamily(afi))) return { key: "content.prefixInvalid", values: { prefix: now, afi } };
  if (aggregates.some((aggregate) => canonicalPrefix(aggregate.prefix) === canonicalPrefix(now))) {
    return { key: "content.aggregateExists", values: { prefix: now } };
  }
  return null;
}

/** The route-map of a configured aggregate: a set replaces, a cleared value deletes the leaf (lab: the bare aggregate stays). */
export function bgpAggregateRouteMapOps(afi: string, aggregate: Pick<BgpAggregateAddress, "prefix" | "route_map">, value: string): Ops {
  const ops: Ops = [];
  leafOp(
    ops,
    "set_af_aggregate_address_route_map",
    "delete_af_aggregate_address_route_map",
    `${afi},${aggregate.prefix}`,
    text(aggregate.route_map),
    text(value),
  );
  return ops;
}

/** `as-set` or `summary-only` of a configured aggregate switched on or off. */
export function bgpAggregateFlagOps(
  afi: string,
  aggregate: Pick<BgpAggregateAddress, "prefix" | "as_set" | "summary_only">,
  flag: "as_set" | "summary_only",
  enabled: boolean,
): Ops {
  const ops: Ops = [];
  flagOp(ops, `set_af_aggregate_address_${flag}`, `delete_af_aggregate_address_${flag}`, `${afi},${aggregate.prefix}`, aggregate[flag], enabled);
  return ops;
}

export function bgpAggregateAddOps(
  afi: string,
  form: { prefix: string; asSet: boolean; summaryOnly: boolean; routeMap: string },
): Ops {
  const at = `${afi},${text(form.prefix)}`;
  const ops: Ops = [{ op: "set_af_aggregate_address", value: at }];
  if (form.asSet) ops.push({ op: "set_af_aggregate_address_as_set", value: at });
  if (form.summaryOnly) ops.push({ op: "set_af_aggregate_address_summary_only", value: at });
  if (text(form.routeMap)) ops.push({ op: "set_af_aggregate_address_route_map", value: `${at},${text(form.routeMap)}` });
  return ops;
}

export interface BgpMaximumPathsForm {
  ebgp: string;
  ibgp: string;
}

export function bgpMaximumPathsForm(af: Pick<BgpAddressFamily, "maximum_paths_ebgp" | "maximum_paths_ibgp"> | undefined): BgpMaximumPathsForm {
  return { ebgp: wholeText(af?.maximum_paths_ebgp), ibgp: wholeText(af?.maximum_paths_ibgp) };
}

export function bgpMaximumPathsProblem(
  form: BgpMaximumPathsForm,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<"content.af.maximumPathsRange"> | null {
  // One message for both leaves: it names neither field.
  const range = bgpRange(ranges, "maximum_paths");
  return inRange(wholeText(form.ebgp), range) && inRange(wholeText(form.ibgp), range)
    ? null
    : { key: "content.af.maximumPathsRange", values: { ...range } };
}

export function bgpMaximumPathsOps(families: readonly BgpAddressFamily[], afi: string, form: BgpMaximumPathsForm): Ops {
  const was = bgpMaximumPathsForm(families.find((family) => family.afi === afi));
  return familyOps(families, afi, "maximumPaths", container(del("delete_af_maximum_paths", afi), [
    valuePart("set_af_maximum_paths_ebgp", "delete_af_maximum_paths_ebgp", afi, was.ebgp, wholeText(form.ebgp)),
    valuePart("set_af_maximum_paths_ibgp", "delete_af_maximum_paths_ibgp", afi, was.ibgp, wholeText(form.ibgp)),
  ]));
}

// ============================================================================
// Flowspec local-install
// ============================================================================

/**
 * Ops of `local-install interface` (multi): an emptied list deletes the
 * node; a loaded bare node is removed the same way.
 */
export function bgpLocalInstallOps(families: readonly BgpAddressFamily[], afi: string, interfaces: readonly string[]): Ops {
  const af = families.find((family) => family.afi === afi);
  return familyOps(families, afi, "localInstall", container(del("delete_af_local_install", afi), [
    listPart("set_af_local_install_interface", "delete_af_local_install_interface", afi, wordList(af?.local_install_interfaces), wordList(interfaces)),
  ], af?.local_install));
}

// ============================================================================
// l2vpn-evpn address family
// ============================================================================

const EVPN_RT_LISTS = ["route_target_both", "route_target_import", "route_target_export"] as const;
type EvpnRtList = (typeof EVPN_RT_LISTS)[number];
const EVPN_FAMILIES = ["ipv4", "ipv6"] as const;

export type BgpEvpnVniRow = Record<EvpnRtList, string[]> & {
  vni: string;
  advertise_default_gw: boolean;
  advertise_svi_ip: boolean;
  rd: string;
};

export type BgpEvpnForm = Record<EvpnRtList, string[]> & {
  /** Control flags that are set (`features.l2vpn_evpn_control_flags.flags`). */
  flags: string[];
  advertise_pip: string;
  advertise_ipv4_unicast: boolean;
  advertise_ipv4_unicast_route_map: string;
  advertise_ipv6_unicast: boolean;
  advertise_ipv6_unicast_route_map: string;
  default_originate_ipv4: boolean;
  default_originate_ipv6: boolean;
  flooding_disable: boolean;
  flooding_head_end_replication: boolean;
  rd: string;
  mac_vrf_soo: string;
  ead_es_frag_evi_limit: string;
  ead_es_route_target_export: string[];
  vnis: BgpEvpnVniRow[];
  /** Text typed in a chip list's add box and not added yet, by list id (`evpnListId`). */
  pending: Record<string, string>;
};

/** Id of a chip list of the form: a global list, or one of VNI row `index`. */
export function evpnListId(list: EvpnRtList | "ead_es_route_target_export", index?: number): string {
  return index === undefined ? list : `vni.${index}.${list}`;
}

export const BLANK_EVPN_VNI: Readonly<BgpEvpnVniRow> = Object.freeze({
  vni: "", advertise_default_gw: false, advertise_svi_ip: false, rd: "",
  route_target_both: [], route_target_import: [], route_target_export: [],
});

export function bgpEvpnForm(af: Pick<BgpAddressFamily, "evpn" | "evpn_flags"> | undefined): BgpEvpnForm {
  const evpn: Partial<BgpAddressFamilyEvpn> = af?.evpn ?? {};
  return {
    flags: wordList(af?.evpn_flags),
    advertise_pip: text(evpn.advertise_pip),
    advertise_ipv4_unicast: Boolean(evpn.advertise_ipv4_unicast),
    advertise_ipv4_unicast_route_map: text(evpn.advertise_ipv4_unicast_route_map),
    advertise_ipv6_unicast: Boolean(evpn.advertise_ipv6_unicast),
    advertise_ipv6_unicast_route_map: text(evpn.advertise_ipv6_unicast_route_map),
    default_originate_ipv4: Boolean(evpn.default_originate_ipv4),
    default_originate_ipv6: Boolean(evpn.default_originate_ipv6),
    flooding_disable: Boolean(evpn.flooding_disable),
    flooding_head_end_replication: Boolean(evpn.flooding_head_end_replication),
    rd: text(evpn.rd),
    mac_vrf_soo: text(evpn.mac_vrf_soo),
    ead_es_frag_evi_limit: wholeText(evpn.ead_es_frag_evi_limit),
    route_target_both: wordList(evpn.route_target_both),
    route_target_import: wordList(evpn.route_target_import),
    route_target_export: wordList(evpn.route_target_export),
    ead_es_route_target_export: wordList(evpn.ead_es_route_target_export),
    vnis: (evpn.vnis ?? []).map(vniRow),
    pending: {},
  };
}

function vniRow(vni: BgpEvpnVni): BgpEvpnVniRow {
  return {
    vni: vni.vni,
    advertise_default_gw: vni.advertise_default_gw,
    advertise_svi_ip: vni.advertise_svi_ip,
    rd: text(vni.rd),
    route_target_both: wordList(vni.route_target_both),
    route_target_import: wordList(vni.route_target_import),
    route_target_export: wordList(vni.route_target_export),
  };
}

const vniHasData = (row: BgpEvpnVniRow): boolean =>
  row.advertise_default_gw || row.advertise_svi_ip || Boolean(row.rd) || EVPN_RT_LISTS.some((list) => row[list].length > 0);

/**
 * The loaded VNI a typed number names: the one stored under that very text,
 * else the one with the same value (lab: a VNI created as `0100` on the CLI
 * is its own tag, and every op that names it sends `0100`).
 */
function storedVni(vnis: readonly BgpEvpnVni[], typed: string): BgpEvpnVni | undefined {
  return vnis.find((vni) => vni.vni === typed) ?? vnis.find((vni) => wholeText(vni.vni) === wholeText(typed));
}

/**
 * The form in the spelling the check and the emit read: text trimmed, numbers
 * in one spelling, typed-but-not-added chips merged, a route-map only under
 * its switched-on family, and a VNI row left wholly blank dropped. A VNI
 * number stays as typed: `bgpEvpnOps` and the check name a loaded one by its
 * stored text and normalize only a new one.
 */
function normalEvpn(form: BgpEvpnForm): BgpEvpnForm {
  const list = (values: string[], id: string) => wordList(withPendingValue(values, form.pending[id] ?? ""));
  return {
    ...form,
    flags: wordList(form.flags),
    advertise_pip: text(form.advertise_pip),
    advertise_ipv4_unicast_route_map: form.advertise_ipv4_unicast ? text(form.advertise_ipv4_unicast_route_map) : "",
    advertise_ipv6_unicast_route_map: form.advertise_ipv6_unicast ? text(form.advertise_ipv6_unicast_route_map) : "",
    rd: text(form.rd),
    mac_vrf_soo: text(form.mac_vrf_soo),
    ead_es_frag_evi_limit: wholeText(form.ead_es_frag_evi_limit),
    route_target_both: list(form.route_target_both, evpnListId("route_target_both")),
    route_target_import: list(form.route_target_import, evpnListId("route_target_import")),
    route_target_export: list(form.route_target_export, evpnListId("route_target_export")),
    ead_es_route_target_export: list(form.ead_es_route_target_export, evpnListId("ead_es_route_target_export")),
    vnis: form.vnis
      .map((row, index) => ({
        ...row,
        vni: text(row.vni),
        rd: text(row.rd),
        route_target_both: list(row.route_target_both, evpnListId("route_target_both", index)),
        route_target_import: list(row.route_target_import, evpnListId("route_target_import", index)),
        route_target_export: list(row.route_target_export, evpnListId("route_target_export", index)),
      }))
      .filter((row) => row.vni || vniHasData(row)),
    pending: {},
  };
}

export type BgpEvpnProblemKey =
  | "content.af.evpn.advertisePipInvalid"
  | "form.rangeInvalid"
  | "content.af.evpn.sooInvalid"
  | "content.af.evpn.vniRequired"
  | "content.af.evpn.vniRange"
  | "content.af.evpn.vniDuplicate"
  | "content.af.evpn.vniRdInvalid"
  | "content.af.evpn.vniRouteTargetInvalid"
  | "content.af.evpn.vniNeedsAdvertiseAllVni"
  | "content.af.vpn.rdInvalid"
  | "content.af.vpn.routeTargetInvalid";

/**
 * First save problem of the l2vpn-evpn form. Lab rules: `advertise-pip` is an
 * IPv4 address; rd, route targets and soo are well-formed; a VNI's rd and
 * route targets need `advertise-all-vni` in the same address family.
 */
export function bgpEvpnProblem(
  af: Pick<BgpAddressFamily, "evpn"> | undefined,
  form: BgpEvpnForm,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<BgpEvpnProblemKey, "content.af.evpn.eviLimit"> | null {
  const now = normalEvpn(form);
  const loaded = af?.evpn?.vnis ?? [];
  if (now.advertise_pip && !isIPv4Address(now.advertise_pip)) return { key: "content.af.evpn.advertisePipInvalid" };
  const eviRange = bgpRange(ranges, "evi_limit");
  if (!inRange(now.ead_es_frag_evi_limit, eviRange)) {
    return { key: "form.rangeInvalid", values: { ...eviRange }, fieldKey: "content.af.evpn.eviLimit" };
  }
  if (now.rd && !isRdOrRouteTarget(now.rd)) return { key: "content.af.vpn.rdInvalid" };
  if (now.mac_vrf_soo && !isRdOrRouteTarget(now.mac_vrf_soo)) return { key: "content.af.evpn.sooInvalid" };
  for (const values of [...EVPN_RT_LISTS.map((name) => now[name]), now.ead_es_route_target_export]) {
    const bad = values.find((value) => !isRdOrRouteTarget(value));
    if (bad) return { key: "content.af.vpn.routeTargetInvalid", values: { value: bad } };
  }
  const vniRange = bgpRange(ranges, "vni");
  const seen = new Set<string>();
  for (const row of now.vnis) {
    // A row whose number was cleared still holds data: refused, not dropped.
    if (!row.vni) return { key: "content.af.evpn.vniRequired" };
    // A loaded VNI is named as it is stored; only a new one is a number in range.
    const stored = storedVni(loaded, row.vni);
    if (!stored && (!/^\d+$/.test(row.vni) || !inRange(row.vni, vniRange))) {
      return { key: "content.af.evpn.vniRange", values: { vni: row.vni, ...vniRange } };
    }
    const tag = stored?.vni ?? wholeText(row.vni);
    if (seen.has(tag)) return { key: "content.af.evpn.vniDuplicate", values: { vni: row.vni } };
    seen.add(tag);
    if (row.rd && !isRdOrRouteTarget(row.rd)) return { key: "content.af.evpn.vniRdInvalid", values: { vni: row.vni } };
    const bad = EVPN_RT_LISTS.flatMap((name) => row[name]).find((value) => !isRdOrRouteTarget(value));
    if (bad) return { key: "content.af.evpn.vniRouteTargetInvalid", values: { vni: row.vni, value: bad } };
    if ((row.rd || EVPN_RT_LISTS.some((name) => row[name].length > 0)) && !now.flags.includes("advertise-all-vni")) {
      return { key: "content.af.evpn.vniNeedsAdvertiseAllVni", values: { vni: row.vni } };
    }
  }
  return null;
}

const evpnOp = (verb: "set" | "delete", leaf: string) => `${verb}_af_l2vpn_evpn_${leaf}`;

/** The three route-target lists under their node (global, or of VNI `target`); `bare`: the loaded node exists empty. */
function evpnRouteTargets(
  prefix: string,
  target: string | undefined,
  bare: boolean,
  was: Record<EvpnRtList, string[]>,
  now: Record<EvpnRtList, string[]>,
): Part {
  return container(
    del(evpnOp("delete", `${prefix}route_target`), target),
    EVPN_RT_LISTS.map((name) => listPart(evpnOp("set", `${prefix}${name}`), evpnOp("delete", `${prefix}${name}`), target, was[name], now[name])),
    bare,
  );
}

/**
 * Ops from the loaded l2vpn-evpn address family to the form; run
 * bgpEvpnProblem first. Each edit deletes the highest container it leaves
 * empty (one op) and never a container that keeps a leaf; a loaded bare
 * container goes the same way.
 */
export function bgpEvpnOps(families: readonly BgpAddressFamily[], form: BgpEvpnForm): Ops {
  const af = families.find((family) => family.afi === "l2vpn-evpn");
  const was = normalEvpn(bgpEvpnForm(af));
  const now = normalEvpn(form);
  const node: Partial<BgpAddressFamilyEvpn> = af?.evpn ?? {};
  const flag = (name: keyof BgpEvpnForm & string) => flagPart(evpnOp("set", name), evpnOp("delete", name), undefined, Boolean(was[name]), Boolean(now[name]));

  // advertise > ipv4|ipv6 > unicast > route-map
  const advertise = EVPN_FAMILIES.map((family) => {
    const unicast = `advertise_${family}_unicast` as const;
    const routeMap = `${unicast}_route_map` as const;
    const ops: Ops = [];
    // A route-map set creates its unicast node; without one the flag is set alone.
    if (now[unicast] && !was[unicast] && !now[routeMap]) ops.push({ op: evpnOp("set", unicast) });
    if (now[unicast]) leafOp(ops, evpnOp("set", routeMap), evpnOp("delete", routeMap), undefined, was[routeMap], now[routeMap]);
    // `unicast` is all `advertise <family>` holds.
    return container(del(evpnOp("delete", `advertise_${family}`)), [{ was: was[unicast], now: now[unicast], ops }], node[`advertise_${family}`]);
  });

  // VNIs: a loaded tag is named by its stored text in its delete and in every child op; a new one is normalized.
  const loaded = node.vnis ?? [];
  const rows = now.vnis.map((row) => ({ row, stored: storedVni(loaded, row.vni) }));
  const vnis: Part[] = loaded
    .filter((vni) => !rows.some(({ stored }) => stored === vni))
    .map((vni) => ({ was: true, now: false, ops: [del(evpnOp("delete", "vni"), vni.vni)] }));
  for (const { row, stored } of rows) {
    const tag = stored?.vni ?? wholeText(row.vni);
    const before = stored ? vniRow(stored) : BLANK_EVPN_VNI;
    vnis.push({
      was: stored !== undefined,
      now: true,
      // The bare tag is a valid VNI: only its route-target node is a container.
      ops: [
        ...(stored ? [] : [{ op: evpnOp("set", "vni"), value: tag }]),
        ...flagPart(evpnOp("set", "vni_advertise_default_gw"), evpnOp("delete", "vni_advertise_default_gw"), tag, before.advertise_default_gw, row.advertise_default_gw).ops,
        ...flagPart(evpnOp("set", "vni_advertise_svi_ip"), evpnOp("delete", "vni_advertise_svi_ip"), tag, before.advertise_svi_ip, row.advertise_svi_ip).ops,
        ...valuePart(evpnOp("set", "vni_rd"), evpnOp("delete", "vni_rd"), tag, before.rd, row.rd).ops,
        ...evpnRouteTargets("vni_", tag, Boolean(stored?.route_target), before, row).ops,
      ],
    });
  }

  // The family is a container too: emptied, `familyOps` deletes it with one op.
  return familyOps(families, "l2vpn-evpn", "evpn", container(null, [
    { was: was.flags.length > 0, now: now.flags.length > 0, ops: [
      ...was.flags.filter((name) => !now.flags.includes(name)).map((name) => del(evpnOp("delete", name.replace(/-/g, "_")))),
      ...now.flags.filter((name) => !was.flags.includes(name)).map((name) => del(evpnOp("set", name.replace(/-/g, "_")))),
    ] },
    valuePart(evpnOp("set", "advertise_pip"), evpnOp("delete", "advertise_pip"), undefined, was.advertise_pip, now.advertise_pip),
    container(del(evpnOp("delete", "advertise")), advertise, node.advertise),
    container(del(evpnOp("delete", "default_originate")), [flag("default_originate_ipv4"), flag("default_originate_ipv6")], node.default_originate),
    container(del(evpnOp("delete", "flooding")), [flag("flooding_disable"), flag("flooding_head_end_replication")], node.flooding),
    valuePart(evpnOp("set", "rd"), evpnOp("delete", "rd"), undefined, was.rd, now.rd),
    // Single-leaf containers: the cleared leaf deletes its container.
    container(del(evpnOp("delete", "mac_vrf")), [
      valuePart(evpnOp("set", "mac_vrf_soo"), evpnOp("delete", "mac_vrf_soo"), undefined, was.mac_vrf_soo, now.mac_vrf_soo),
    ], node.mac_vrf),
    container(del(evpnOp("delete", "ead_es_frag")), [
      valuePart(evpnOp("set", "ead_es_frag_evi_limit"), evpnOp("delete", "ead_es_frag_evi_limit"), undefined, was.ead_es_frag_evi_limit, now.ead_es_frag_evi_limit),
    ], node.ead_es_frag),
    evpnRouteTargets("", undefined, Boolean(node.route_target), was, now),
    container(del(evpnOp("delete", "ead_es_route_target")), [
      listPart(evpnOp("set", "ead_es_route_target_export"), evpnOp("delete", "ead_es_route_target_export"), undefined, was.ead_es_route_target_export, now.ead_es_route_target_export),
    ], node.ead_es_route_target),
    ...vnis,
  ]));
}

// ============================================================================
// BMP
// ============================================================================

export interface BgpBmpTargetForm {
  name: string;
  address: string;
  port: string;
  min_retry: string;
  max_retry: string;
}

export function bgpBmpTargetForm(target: BgpBmpTarget | null): BgpBmpTargetForm {
  return {
    name: target?.name ?? "",
    address: text(target?.address),
    port: wholeText(target?.port),
    min_retry: wholeText(target?.min_retry),
    max_retry: wholeText(target?.max_retry),
  };
}

/** Label of each range-checked BMP target field. */
export const BMP_RANGE_LABEL_KEYS = {
  port: "neighborModal.port",
  minRetry: "content.bmp.minRetry",
  maxRetry: "content.bmp.maxRetry",
} as const satisfies Record<BmpTargetRangeField, string>;

/** Lab: a BMP target needs its address; a new target's name is not one already configured. */
export function bgpBmpTargetProblem(
  original: BgpBmpTarget | null,
  form: BgpBmpTargetForm,
  context: { ranges: BgpRanges | null | undefined; configuredNames: readonly string[] },
): BgpSaveProblem<"content.bmpTargetExists" | "form.ipAddressInvalid" | "form.rangeInvalid", (typeof BMP_RANGE_LABEL_KEYS)[BmpTargetRangeField] | "content.address"> | null {
  const name = text(form.name);
  if (!original && context.configuredNames.includes(name)) return { key: "content.bmpTargetExists", values: { name } };
  if (!isIPAddress(text(form.address))) return { key: "form.ipAddressInvalid", fieldKey: "content.address" };
  const range = firstRangeProblem(
    { port: wholeText(form.port), minRetry: wholeText(form.min_retry), maxRetry: wholeText(form.max_retry) },
    bgpFieldRanges(context.ranges, BMP_TARGET_RANGE_KEYS),
  );
  return range ? { key: "form.rangeInvalid", values: { ...range.range }, fieldKey: BMP_RANGE_LABEL_KEYS[range.field] } : null;
}

export function bgpBmpTargetOps(original: BgpBmpTarget | null, form: BgpBmpTargetForm): Ops {
  const name = original?.name ?? text(form.name);
  const ops: Ops = original ? [] : [{ op: "set_bmp_target", value: name }];
  leafOp(ops, "set_bmp_target_address", "delete_bmp_target_address", name, original?.address, form.address);
  wholeLeaf(ops, "set_bmp_target_port", "delete_bmp_target_port", name, original?.port, form.port);
  wholeLeaf(ops, "set_bmp_target_min_retry", "delete_bmp_target_min_retry", name, original?.min_retry, form.min_retry);
  wholeLeaf(ops, "set_bmp_target_max_retry", "delete_bmp_target_max_retry", name, original?.max_retry, form.max_retry);
  return ops;
}

export function bgpBmpMirrorBufferProblem(
  value: string,
  ranges: BgpRanges | null | undefined,
): BgpSaveProblem<"form.rangeInvalid", "content.bmp.mirrorBufferLimit"> | null {
  const range = bgpRange(ranges, "bmp_mirror_buffer_limit");
  return inRange(wholeText(value), range) ? null : { key: "form.rangeInvalid", values: { ...range }, fieldKey: "content.bmp.mirrorBufferLimit" };
}

/**
 * The `bmp` node across an edit of one of its children (`part`): the last
 * child out takes the node with it. `target`: the target the edit is on.
 */
function bmpOps(bmp: BgpBmp | null | undefined, part: Part, target?: string): Ops {
  return container(del("delete_bmp"), [
    part,
    kept(target !== undefined && bmp?.mirror_buffer_limit != null),
    kept((bmp?.targets ?? []).some((other) => other.name !== target)),
  ]).ops;
}

export function bgpBmpMirrorBufferOps(bmp: BgpBmp | null | undefined, value: string): Ops {
  return bmpOps(bmp, valuePart("set_bmp_mirror_buffer_limit", "delete_bmp_mirror_buffer_limit", undefined, wholeText(bmp?.mirror_buffer_limit), wholeText(value)));
}

export function bgpBmpTargetDeleteOps(bmp: BgpBmp | null | undefined, name: string): Ops {
  return bmpOps(bmp, { was: true, now: false, ops: [del("delete_bmp_target", name)] }, name);
}

export function bgpBmpToggleOps(name: string, leaf: "mirror", enabled: boolean): Ops {
  return [{ op: `${enabled ? "set" : "delete"}_bmp_target_${leaf}`, value: name }];
}

export function bgpBmpSourceInterfaceOps(name: string, iface: string | null): Ops {
  return [text(iface)
    ? { op: "set_bmp_target_source_interface", value: `${name},${text(iface)}` }
    : { op: "delete_bmp_target_source_interface", value: name }];
}

/**
 * One monitor policy of a target switched on or off: `monitor <afi> <policy>`.
 * The last policy of a family takes the family node, the last family the
 * monitor node.
 */
export function bgpBmpMonitorOps(target: Pick<BgpBmpTarget, "name" | "monitors">, afi: string, policy: string, enabled: boolean): Ops {
  const has = (a: string, p: string) => target.monitors.some((monitor) => monitor.afi === a && monitor.policy === p);
  const afis = [...new Set([...target.monitors.map((monitor) => monitor.afi), afi])];
  return container(del("delete_bmp_target_monitor_all", target.name), afis.map((a) => {
    const policies = [...new Set([...target.monitors.filter((monitor) => monitor.afi === a).map((monitor) => monitor.policy), ...(a === afi ? [policy] : [])])];
    return container(del("delete_bmp_target_monitor_afi", `${target.name},${a}`), policies.map((p) =>
      flagPart("set_bmp_target_monitor", "delete_bmp_target_monitor", `${target.name},${a},${p}`, has(a, p), a === afi && p === policy ? enabled : has(a, p)),
    ));
  })).ops;
}

// ============================================================================
// Neighbors and peer-groups
// ============================================================================

/** How `local-as <asn>` is applied: plain, `no-prepend`, or `no-prepend replace-as`. */
export type BgpLocalAsMode = "plain" | "no-prepend" | "replace-as";
export const BGP_LOCAL_AS_MODES = ["plain", "no-prepend", "replace-as"] as const satisfies readonly BgpLocalAsMode[];

/** What `update-source` holds: nothing, an interface name, or an address. */
export type BgpUpdateSourceKind = "none" | "interface" | "address";
export const BGP_UPDATE_SOURCE_KINDS = ["none", "interface", "address"] as const satisfies readonly BgpUpdateSourceKind[];

const PEER_FLAGS = [
  "shutdown",
  "passive",
  "solo",
  "link_state",
  "override_capability",
  "disable_capability_negotiation",
  "disable_connected_check",
] as const;
const NEIGHBOR_FLAGS = ["enforce_first_as", "strict_capability_match"] as const;
const CAPABILITY_FLAGS = ["dynamic", "extended_nexthop", "software_version"] as const;
const TIMER_LEAVES = ["connect", "keepalive", "holdtime"] as const;

/** The leaves a neighbor and a peer-group share, as their form holds them (numbers as typed text). */
export interface BgpPeerDraft extends Record<(typeof PEER_FLAGS)[number], boolean> {
  remote_as: string;
  description: string;
  update_source_kind: BgpUpdateSourceKind;
  update_source: string;
  /** The stored mask means keep; blank deletes. */
  password: string;
  port: string;
  ebgp_multihop: string;
  ttl_security_hops: string;
  graceful_restart: string;
  local_as: string;
  local_as_mode: BgpLocalAsMode;
  local_role: string;
  local_role_strict: boolean;
  bfd: { enabled: boolean; check_control_plane_failure: boolean; profile: string; strict: boolean; strict_hold_time: string };
  capability: Record<(typeof CAPABILITY_FLAGS)[number], boolean>;
  /** `path-attribute treat-as-withdraw`. */
  treat_as_withdraw: string;
  address_families: Record<string, BgpPeerAfDraft>;
}

export interface BgpNeighborDraft extends BgpPeerDraft, Record<(typeof NEIGHBOR_FLAGS)[number], boolean> {
  address: string;
  /** The neighbor id is an interface name (unnumbered peering), not an address. */
  by_interface: boolean;
  /** The interface node of an interface neighbor. */
  iface: BgpNeighborInterfaceForm;
  /** `interface source-interface` of an address neighbor. */
  source_interface: string;
  peer_group: string;
  advertisement_interval: string;
  timers: Record<(typeof TIMER_LEAVES)[number], string>;
}

export interface BgpPeerGroupDraft extends BgpPeerDraft {
  name: string;
}

function localAsMode(localAs: BgpNeighborLocalAs | undefined): BgpLocalAsMode {
  if (localAs?.no_prepend_replace_as) return "replace-as";
  return localAs?.no_prepend ? "no-prepend" : "plain";
}

function peerDraft(peer: BgpNeighbor | BgpPeerGroup | null): BgpPeerDraft {
  const source = text(peer?.update_source);
  const bfd: Partial<BgpNeighborBfd> = peer?.bfd ?? {};
  return {
    remote_as: text(peer?.remote_as),
    description: text(peer?.description),
    update_source_kind: !source ? "none" : isIPAddress(source) ? "address" : "interface",
    update_source: source,
    password: peer?.password ?? "",
    port: wholeText(peer?.port),
    shutdown: Boolean(peer?.shutdown),
    passive: Boolean(peer?.passive),
    solo: Boolean(peer?.solo),
    link_state: Boolean(peer?.link_state),
    override_capability: Boolean(peer?.override_capability),
    disable_capability_negotiation: Boolean(peer?.disable_capability_negotiation),
    disable_connected_check: Boolean(peer?.disable_connected_check),
    ebgp_multihop: wholeText(peer?.ebgp_multihop),
    ttl_security_hops: wholeText(peer?.ttl_security_hops),
    graceful_restart: text(peer?.graceful_restart),
    local_as: text(peer?.local_as.asn),
    local_as_mode: localAsMode(peer?.local_as),
    local_role: text(peer?.local_role),
    local_role_strict: Boolean(peer?.local_role_strict),
    bfd: {
      enabled: Boolean(bfd.enabled),
      check_control_plane_failure: Boolean(bfd.check_control_plane_failure),
      profile: text(bfd.profile),
      strict: Boolean(bfd.strict),
      strict_hold_time: wholeText(bfd.strict_hold_time),
    },
    capability: {
      dynamic: Boolean(peer?.capability.dynamic),
      extended_nexthop: Boolean(peer?.capability.extended_nexthop),
      software_version: Boolean(peer?.capability.software_version),
    },
    treat_as_withdraw: wholeText(peer?.path_attribute?.treat_as_withdraw),
    address_families: Object.fromEntries(Object.entries(peer?.address_families ?? {}).map(([afi, af]) => [afi, { ...af }])),
  };
}

/** The form of a loaded neighbor, or of a new one (`null`). */
export function bgpNeighborDraft(neighbor: BgpNeighbor | null): BgpNeighborDraft {
  const byInterface = neighbor ? !isIPAddress(neighbor.address) : false;
  return {
    ...peerDraft(neighbor),
    address: neighbor?.address ?? "",
    by_interface: byInterface,
    iface: byInterface ? bgpNeighborInterfaceForm(neighbor?.interface) : { mode: "standard", remoteAs: "", peerGroup: "" },
    source_interface: byInterface ? "" : text(neighbor?.interface?.source_interface),
    peer_group: text(neighbor?.peer_group),
    enforce_first_as: Boolean(neighbor?.enforce_first_as),
    strict_capability_match: Boolean(neighbor?.strict_capability_match),
    advertisement_interval: wholeText(neighbor?.advertisement_interval),
    timers: {
      connect: wholeText(neighbor?.timers.connect),
      keepalive: wholeText(neighbor?.timers.keepalive),
      holdtime: wholeText(neighbor?.timers.holdtime),
    },
  };
}

/** The form of a loaded peer-group, or of a new one (`null`). */
export function bgpPeerGroupDraft(group: BgpPeerGroup | null): BgpPeerGroupDraft {
  return { ...peerDraft(group), name: group?.name ?? "" };
}

/**
 * The shared leaves in the spelling the check and the emit read: text
 * trimmed, a number in one spelling (a remote-as word as typed), and a leaf
 * whose switch is off blank (update-source kind, BFD, local-as mode, role strict).
 */
function normalPeer<D extends BgpPeerDraft>(draft: D): D {
  const bfdOn = draft.bfd.enabled;
  const strict = bfdOn && draft.bfd.strict;
  const localAs = wholeText(draft.local_as);
  const role = text(draft.local_role);
  return {
    ...draft,
    remote_as: wholeText(draft.remote_as),
    description: text(draft.description),
    update_source: draft.update_source_kind === "none" ? "" : text(draft.update_source),
    password: text(draft.password),
    port: wholeText(draft.port),
    ebgp_multihop: wholeText(draft.ebgp_multihop),
    ttl_security_hops: wholeText(draft.ttl_security_hops),
    graceful_restart: text(draft.graceful_restart),
    local_as: localAs,
    local_as_mode: localAs ? draft.local_as_mode : "plain",
    local_role: role,
    local_role_strict: Boolean(role) && draft.local_role_strict,
    bfd: {
      enabled: bfdOn,
      check_control_plane_failure: bfdOn && draft.bfd.check_control_plane_failure,
      profile: bfdOn ? text(draft.bfd.profile) : "",
      strict,
      strict_hold_time: strict ? wholeText(draft.bfd.strict_hold_time) : "",
    },
    treat_as_withdraw: wholeText(draft.treat_as_withdraw),
  };
}

function normalNeighbor(draft: BgpNeighborDraft): BgpNeighborDraft {
  return {
    ...normalPeer(draft),
    address: text(draft.address),
    source_interface: draft.by_interface ? "" : text(draft.source_interface),
    peer_group: text(draft.peer_group),
    advertisement_interval: wholeText(draft.advertisement_interval),
    timers: {
      connect: wholeText(draft.timers.connect),
      keepalive: wholeText(draft.timers.keepalive),
      holdtime: wholeText(draft.timers.holdtime),
    },
  };
}

/** The interface node a neighbor form writes (null: none). */
function neighborInterface(draft: BgpNeighborDraft): BgpNeighborInterface | null {
  if (draft.by_interface) return bgpNeighborInterfaceFromForm(draft.iface);
  const source = text(draft.source_interface);
  return source ? { ...NO_INTERFACE, source_interface: source } : null;
}

/**
 * `local-as <asn>` is a tag with one number: a new number replaces the tag
 * (delete and sets in one batch, lab), a mode change steps `no-prepend` /
 * `replace-as` on the stored tag.
 */
function localAsOps(ops: Ops, kind: BgpPeerKind, id: string, stored: BgpNeighborLocalAs | undefined, asn: string, mode: BgpLocalAsMode): void {
  const op = (verb: "set" | "delete", leaf = "") => `${verb}_${kind}_local_as${leaf}`;
  const storedAsn = text(stored?.asn);
  const was = localAsMode(stored);
  if (wholeText(storedAsn) !== asn) {
    if (storedAsn) ops.push({ op: op("delete"), value: id });
    if (!asn) return;
    ops.push({ op: op("set"), value: `${id},${asn}` });
    if (mode === "no-prepend") ops.push({ op: op("set", "_no_prepend"), value: `${id},${asn}` });
    if (mode === "replace-as") ops.push({ op: op("set", "_no_prepend_replace_as"), value: `${id},${asn}` });
    return;
  }
  if (!asn || was === mode) return;
  // The stored tag keeps its stored spelling.
  const at = `${id},${storedAsn}`;
  if (mode === "plain") ops.push({ op: op("delete", "_no_prepend"), value: at });
  else if (mode === "no-prepend") {
    ops.push(was === "replace-as" ? { op: op("delete", "_no_prepend_replace_as"), value: at } : { op: op("set", "_no_prepend"), value: at });
  } else ops.push({ op: op("set", "_no_prepend_replace_as"), value: at });
}

/**
 * `path-attribute treat-as-withdraw`. Lab: the leaf delete leaves a bare
 * parent, so the parent is deleted, unless discard values are stored
 * (removing those aborts bgpd): they keep the node and only the leaf goes.
 */
function pathAttributeOps(ops: Ops, kind: BgpPeerKind, id: string, stored: BgpPathAttribute | undefined, value: string): void {
  ops.push(...container(del(`delete_${kind}_path_attribute`, id), [
    valuePart(
      `set_${kind}_path_attribute_treat_as_withdraw`,
      `delete_${kind}_path_attribute_treat_as_withdraw`,
      id,
      wholeText(stored?.treat_as_withdraw),
      value,
    ),
    kept((stored?.discard ?? []).length > 0),
  ], stored?.configured).ops);
}

/** Ops of the leaves a neighbor and a peer-group share. `stored` is null for a new one. */
function peerOps(ops: Ops, kind: BgpPeerKind, id: string, stored: BgpNeighbor | BgpPeerGroup | null, draft: BgpPeerDraft): void {
  const was = normalPeer(peerDraft(stored));
  const now = normalPeer(draft);
  const set = (name: string) => `set_${kind}_${name}`;
  const unset = (name: string) => `delete_${kind}_${name}`;
  const value = (name: "remote_as" | "description" | "update_source" | "port" | "ebgp_multihop" | "graceful_restart") =>
    leafOp(ops, set(name), unset(name), id, was[name], now[name]);
  value("remote_as");
  value("description");
  value("update_source");
  // The mask is the stored password, kept.
  if (now.password !== MASKED_SECRET) leafOp(ops, set("password"), unset("password"), id, was.password, now.password);
  value("port");
  value("ebgp_multihop");
  leafOp(ops, set("ttl_security_hops"), unset("ttl_security"), id, was.ttl_security_hops, now.ttl_security_hops);
  // `link_state` is `address-family link-state`: peerAfsOps emits it inside the address-family container.
  for (const name of PEER_FLAGS) {
    if (name !== "link_state") flagOp(ops, set(name), unset(name), id, was[name], now[name]);
  }

  // BFD: disabling deletes the node; otherwise only the changed leaf is sent.
  if (was.bfd.enabled && !now.bfd.enabled) {
    ops.push({ op: unset("bfd"), value: id });
  } else if (now.bfd.enabled) {
    flagOp(ops, set("bfd"), unset("bfd"), id, was.bfd.enabled, true);
    flagOp(ops, set("bfd_check_control_plane_failure"), unset("bfd_check_control_plane_failure"), id, was.bfd.check_control_plane_failure, now.bfd.check_control_plane_failure);
    leafOp(ops, set("bfd_profile"), unset("bfd_profile"), id, was.bfd.profile, now.bfd.profile);
    flagOp(ops, set("bfd_strict"), unset("bfd_strict"), id, was.bfd.strict, now.bfd.strict);
    if (now.bfd.strict) leafOp(ops, set("bfd_strict_hold_time"), unset("bfd_strict_hold_time"), id, was.bfd.strict_hold_time, now.bfd.strict_hold_time);
  }
  ops.push(...container({ op: unset("capability"), value: id }, CAPABILITY_FLAGS.map((name) =>
    flagPart(set(`capability_${name}`), unset(`capability_${name}`), id, was.capability[name], now.capability[name]),
  )).ops);
  value("graceful_restart");
  localAsOps(ops, kind, id, stored?.local_as, now.local_as, now.local_as_mode);

  // One role per peer (lab): a new role, or strict turned off (it has no delete), replaces the tag in one batch.
  if (was.local_role !== now.local_role || (was.local_role_strict && !now.local_role_strict)) {
    if (was.local_role) ops.push({ op: unset("local_role"), value: id });
    if (now.local_role) {
      ops.push({ op: set("local_role"), value: `${id},${now.local_role}` });
      if (now.local_role_strict) ops.push({ op: set("local_role_strict"), value: `${id},${now.local_role}` });
    }
  } else if (now.local_role && now.local_role_strict && !was.local_role_strict) {
    ops.push({ op: set("local_role_strict"), value: `${id},${now.local_role}` });
  }
  pathAttributeOps(ops, kind, id, stored?.path_attribute, now.treat_as_withdraw);
}

/**
 * The `address-family` node of a neighbor or peer-group: its enabled families
 * and the link-state flag (`address-family link-state`). The last of them
 * switched off takes the node.
 */
function peerAfsOps(
  ops: Ops,
  kind: BgpPeerKind,
  id: string,
  stored: Record<string, BgpPeerAfDraft>,
  now: Record<string, BgpPeerAfDraft>,
  linkState: { was: boolean; now: boolean },
): void {
  const removed = Object.keys(stored).filter((afi) => !(afi in now));
  ops.push(...container(del(`delete_${kind}_address_family`, id), [
    flagPart(`set_${kind}_link_state`, `delete_${kind}_link_state`, id, linkState.was, linkState.now),
    ...removed.map((afi) => ({ was: true, now: false, ops: [del(`delete_${kind}_af`, `${id},${afi}`)] })),
    ...Object.entries(now).map(([afi, af]) => ({
      was: afi in stored,
      // The bare family node is the switch itself.
      now: true,
      ops: [
        ...(afi in stored ? [] : [del(`set_${kind}_af`, `${id},${afi}`)]),
        ...bgpPeerAfOps(kind, id, afi, stored[afi] ?? BLANK_PEER_AF, af),
      ],
    })),
  ]).ops);
}

/** Ops from the loaded neighbor (null: a new one) to the form; run bgpNeighborProblem first. */
export function bgpNeighborOps(stored: BgpNeighbor | null, draft: BgpNeighborDraft): Ops {
  const was = normalNeighbor(bgpNeighborDraft(stored));
  const now = normalNeighbor(draft);
  const id = stored?.address ?? now.address;
  const ops: Ops = stored ? [] : [{ op: "set_neighbor", value: id }];
  ops.push(...bgpNeighborInterfaceOps(id, stored?.interface, neighborInterface(now)));
  leafOp(ops, "set_neighbor_peer_group", "delete_neighbor_peer_group", id, was.peer_group, now.peer_group);
  peerOps(ops, "neighbor", id, stored, now);
  for (const name of NEIGHBOR_FLAGS) flagOp(ops, `set_neighbor_${name}`, `delete_neighbor_${name}`, id, was[name], now[name]);
  leafOp(ops, "set_neighbor_advertisement_interval", "delete_neighbor_advertisement_interval", id, was.advertisement_interval, now.advertisement_interval);
  ops.push(...regroupPart("set_neighbor_timers", del("delete_neighbor_timers", id), id, TIMER_LEAVES, was.timers, now.timers).ops);
  peerAfsOps(ops, "neighbor", id, stored?.address_families ?? {}, now.address_families, { was: was.link_state, now: now.link_state });
  return ops;
}

/** Ops from the loaded peer-group (null: a new one) to the form; run bgpPeerGroupProblem first. */
export function bgpPeerGroupOps(stored: BgpPeerGroup | null, draft: BgpPeerGroupDraft): Ops {
  const id = stored?.name ?? text(draft.name);
  const ops: Ops = stored ? [] : [{ op: "set_peer_group", value: id }];
  peerOps(ops, "peer_group", id, stored, draft);
  peerAfsOps(ops, "peer_group", id, stored?.address_families ?? {}, draft.address_families, {
    was: Boolean(stored?.link_state),
    now: Boolean(draft.link_state),
  });
  return ops;
}

/** Label of each range-checked neighbor or peer-group field. */
export const PEER_RANGE_LABEL_KEYS = {
  ebgpMultihop: "form.ebgpMultihop",
  ttlSecurityHops: "form.ttlSecurityHops",
  port: "neighborModal.port",
  advertisementInterval: "neighborModal.advertisementInterval",
  connect: "neighborModal.connectTimer",
  keepalive: "neighborModal.keepalive",
  holdtime: "neighborModal.holdtime",
  bfdHoldTime: "form.bfdStrictHoldTime",
  localAs: "form.localAs",
  remoteAs: "form.remoteAs",
  treatAsWithdraw: "form.treatAsWithdraw",
} as const satisfies Record<NeighborRangeField, string>;

type PeerLabelKey = (typeof PEER_RANGE_LABEL_KEYS)[NeighborRangeField] | "form.updateSource" | (typeof AF_RANGE_LABEL_KEYS)[NeighborAfRangeField];

export type BgpPeerProblemKey =
  | "form.remoteAsInvalid"
  | "form.passwordIsMask"
  | "form.updateSourceInterfaceRequired"
  | "form.ipAddressInvalid"
  | "form.rangeInvalid"
  | `form.${NonNullable<ReturnType<typeof peerProblem>>}`
  | "form.unicastWithLabeled"
  | BgpPeerAfProblemKey;

/** What the save checks of both modals read from the device and the loaded config. */
export interface BgpPeerContext {
  ranges: BgpRanges | null | undefined;
  /** Words the device takes as a remote-as (`remoteAsWords`). */
  remoteAsWords: readonly string[];
  systemAs: string | null | undefined;
  /** `parameters deterministic-med` is set (addpath-tx-per-as needs it). */
  deterministicMed: boolean;
}

type PeerProblemResult<K extends string> = BgpSaveProblem<K, PeerLabelKey> | null;

/** The checks of the shared leaves that need no cross-peer context; `now` is normalized. */
function peerLeafProblem(
  stored: BgpNeighbor | BgpPeerGroup | null,
  now: BgpPeerDraft,
  rangeValues: Partial<Record<NeighborRangeField, string>>,
  rangeKeys: Record<string, Parameters<typeof bgpRange>[1]>,
  context: BgpPeerContext,
): PeerProblemResult<BgpPeerProblemKey> {
  if (remoteAsWordProblem(now.remote_as, context.remoteAsWords)) {
    return { key: "form.remoteAsInvalid", values: { ...bgpRange(context.ranges, "asn") }, lists: { words: [...context.remoteAsWords] } };
  }
  const passwordProblem = bgpPasswordProblem(now.password, stored?.password);
  if (passwordProblem) return passwordProblem;
  if (now.update_source_kind === "interface" && !now.update_source) return { key: "form.updateSourceInterfaceRequired" };
  if (now.update_source_kind === "address" && !isIPAddress(now.update_source)) {
    return { key: "form.ipAddressInvalid", fieldKey: "form.updateSource" };
  }
  const range = firstRangeProblem(rangeValues as Record<string, string>, bgpFieldRanges(context.ranges, rangeKeys));
  if (range) {
    return { key: "form.rangeInvalid", values: { ...range.range }, fieldKey: PEER_RANGE_LABEL_KEYS[range.field as NeighborRangeField] };
  }
  return null;
}

function peerAfsProblem(now: BgpPeerDraft, context: BgpPeerContext): PeerProblemResult<BgpPeerProblemKey> {
  const family = labeledUnicastConflict(Object.keys(now.address_families));
  if (family) return { key: "form.unicastWithLabeled", values: { family } };
  return bgpPeerAfProblem(now.address_families, { deterministicMed: context.deterministicMed, ranges: context.ranges });
}

const sharedRangeValues = (now: BgpPeerDraft): Record<PeerGroupRangeField, string> => ({
  ebgpMultihop: now.ebgp_multihop,
  ttlSecurityHops: now.ttl_security_hops,
  port: now.port,
  bfdHoldTime: now.bfd.strict_hold_time,
  localAs: now.local_as,
  remoteAs: remoteAsNumber(now.remote_as),
  treatAsWithdraw: now.treat_as_withdraw,
});

const usesRouteReflector = (now: BgpPeerDraft): boolean => Object.values(now.address_families).some((af) => af.route_reflector_client);

export type BgpNeighborProblemKey =
  | "neighborModal.addressRequired"
  | "neighborModal.interfaceRequired"
  | "neighborModal.addressInvalid"
  | "neighborModal.addressExists"
  | BgpPeerProblemKey
  | BgpNeighborInterfaceProblemKey;

export interface BgpNeighborContext extends BgpPeerContext {
  /** Addresses of the configured neighbors. */
  configuredAddresses: readonly string[];
  /** Remote-as each configured peer group sets, by name (null when it sets none). */
  peerGroupRemoteAs: Record<string, string | null>;
  /** Configured neighbors of each peer group, by peer-group name. */
  peerGroupMembers: Record<string, PeerGroupMember[]>;
}

/** First save problem of a neighbor form (`stored` null: a new neighbor). */
export function bgpNeighborProblem(
  stored: BgpNeighbor | null,
  draft: BgpNeighborDraft,
  context: BgpNeighborContext,
): PeerProblemResult<BgpNeighborProblemKey> {
  const now = normalNeighbor(draft);
  const address = stored?.address ?? now.address;
  if (!address) return { key: now.by_interface ? "neighborModal.interfaceRequired" : "neighborModal.addressRequired" };
  if (!stored && !now.by_interface && !isIPAddress(address)) return { key: "neighborModal.addressInvalid" };
  if (!stored && context.configuredAddresses.some((configured) => sameNeighborAddress(configured, address))) {
    return { key: "neighborModal.addressExists", values: { address } };
  }
  const leafProblem = peerLeafProblem(
    stored,
    now,
    {
      ...sharedRangeValues(now),
      advertisementInterval: now.advertisement_interval,
      connect: now.timers.connect,
      keepalive: now.timers.keepalive,
      holdtime: now.timers.holdtime,
    },
    NEIGHBOR_RANGE_KEYS,
    context,
  );
  if (leafProblem) return leafProblem;
  const others = (group: string) =>
    (context.peerGroupMembers[group] ?? []).filter((m) => !sameNeighborAddress(m.address, address)).map((m) => m.remoteAs);
  const problem = peerProblem({
    localAs: now.local_as,
    systemAs: context.systemAs,
    remoteAs: now.remote_as,
    ebgpMultihop: now.ebgp_multihop,
    ttlSecurityHops: now.ttl_security_hops,
    overrideCapability: now.override_capability,
    strictCapabilityMatch: now.strict_capability_match,
    password: now.password,
    routeReflectorClient: usesRouteReflector(now),
    neighbor: {
      address,
      peerGroup: now.peer_group,
      peerGroupRemoteAs: context.peerGroupRemoteAs[now.peer_group],
      memberRemoteAs: others(now.peer_group),
    },
  });
  if (problem) return { key: `form.${problem}` };
  if (now.by_interface) {
    const ifaceProblem = bgpNeighborInterfaceProblem(now.iface, {
      remoteAsWords: context.remoteAsWords,
      ranges: context.ranges,
      routeReflectorClient: usesRouteReflector(now),
      systemAs: context.systemAs,
      localAs: now.local_as,
      peerGroupRemoteAs: context.peerGroupRemoteAs,
      memberRemoteAs: others(text(now.iface.peerGroup)),
    });
    if (ifaceProblem) return ifaceProblem;
  }
  return peerAfsProblem(now, context);
}

export type BgpPeerGroupProblemKey = "peerGroupModal.nameRequired" | "peerGroupModal.nameExists" | BgpPeerProblemKey;

export interface BgpPeerGroupContext extends BgpPeerContext {
  configuredNames: readonly string[];
  /** Configured neighbors of this peer group (none for a new one). */
  members: PeerGroupMember[];
}

/** First save problem of a peer-group form (`stored` null: a new peer-group). */
export function bgpPeerGroupProblem(
  stored: BgpPeerGroup | null,
  draft: BgpPeerGroupDraft,
  context: BgpPeerGroupContext,
): PeerProblemResult<BgpPeerGroupProblemKey> {
  const now = normalPeer(draft);
  const name = stored?.name ?? text(now.name);
  if (!name) return { key: "peerGroupModal.nameRequired" };
  if (!stored && context.configuredNames.includes(name)) return { key: "peerGroupModal.nameExists", values: { name } };
  const leafProblem = peerLeafProblem(stored, now, sharedRangeValues(now), PEER_GROUP_RANGE_KEYS, context);
  if (leafProblem) return leafProblem;
  const problem = peerProblem({
    localAs: now.local_as,
    systemAs: context.systemAs,
    remoteAs: now.remote_as,
    ebgpMultihop: now.ebgp_multihop,
    ttlSecurityHops: now.ttl_security_hops,
    overrideCapability: now.override_capability,
    password: now.password,
    routeReflectorClient: usesRouteReflector(now),
    members: context.members,
  });
  if (problem) return { key: `form.${problem}` };
  return peerAfsProblem(now, context);
}

// ============================================================================
// Delete guards
// ============================================================================

/**
 * Neighbors and peer-groups that hold `path-attribute discard` values: deleting
 * one (or BGP as a whole) removes the values, which aborts bgpd (#1952).
 */
export function discardHolders(config: Pick<BgpConfig, "neighbors" | "peer_groups">): string[] {
  const holds = (peer: { path_attribute?: BgpPathAttribute }) => (peer.path_attribute?.discard ?? []).length > 0;
  return [
    ...config.neighbors.filter(holds).map((n) => n.address),
    ...config.peer_groups.filter(holds).map((g) => g.name),
  ];
}

/** Lab: a peer-group named by a listen range cannot be deleted; name the ranges. */
export function bgpPeerGroupDeleteProblem(
  config: Pick<BgpConfig, "listen">,
  name: string,
): BgpSaveProblem<"deletePeerGroup.listenRangeInUse"> | null {
  const ranges = (config.listen?.ranges ?? []).filter((range) => range.peer_group === name).map((range) => range.prefix);
  return ranges.length ? { key: "deletePeerGroup.listenRangeInUse", values: { name, count: ranges.length }, lists: { ranges } } : null;
}

// ============================================================================
// Instance-level guards
// ============================================================================

/**
 * Why `delete protocols bgp` would be refused: the router keeps the default
 * instance while a VRF has its own BGP ("Cannot delete default BGP instance,
 * dependent VRF instance(s): ..."). A VRF-scoped screen has no dependents.
 */
export function bgpDeleteProblem(
  dependentVrfs: readonly string[] | null | undefined,
  scoped: boolean,
): BgpSaveProblem<"content.deleteBgp.dependentVrfs"> | null {
  if (scoped || !dependentVrfs?.length) return null;
  return { key: "content.deleteBgp.dependentVrfs", lists: { vrfs: [...dependentVrfs] } };
}

/** Neighbors and peer-groups with addpath-tx-per-as in any address family. */
export function addpathPerAsUsers(config: Pick<BgpConfig, "neighbors" | "peer_groups">): string[] {
  const uses = (families: Record<string, BgpNeighborAddressFamilyConfig>) =>
    Object.values(families).some((family) => family.addpath_tx_per_as);
  return [
    ...config.neighbors.filter((n) => uses(n.address_families)).map((n) => n.address),
    ...config.peer_groups.filter((g) => uses(g.address_families)).map((g) => g.name),
  ];
}

/**
 * Turning `parameters deterministic-med` off while a neighbor or peer-group
 * uses addpath-tx-per-as is refused by the lab; name the users.
 */
export function deterministicMedOffProblem(
  config: Pick<BgpConfig, "neighbors" | "peer_groups">,
  before: boolean,
  after: boolean,
): BgpSaveProblem<"content.params.deterministicMedInUse"> | null {
  if (!before || after) return null;
  const users = addpathPerAsUsers(config);
  return users.length ? { key: "content.params.deterministicMedInUse", lists: { peers: users } } : null;
}
