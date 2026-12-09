// Pure emits and save checks of the BGP screen controls that diff a loaded
// address family (distance, VPN), the interface part of a neighbor, or the
// address families of a neighbor or peer-group.
// Every check and its emit read the form through the same normalizers.

import type {
  BgpAddressFamily,
  BgpAddressFamilyVpn,
  BgpBatchOperation,
  BgpConfig,
  BgpNeighborAddressFamilyConfig,
  BgpNeighborInterface,
} from "./bgp";
import {
  afiFamily,
  ASN_RANGE,
  canonicalPrefix,
  DISTANCE_RANGE,
  isIPAddress,
  isNetworkPrefix,
  NEIGHBOR_AF_RANGES,
  remoteAsWords,
  type NeighborAfRangeField,
} from "./bgp-ranges";
import { inRange, type NumberRange } from "../validators/number-range";
import { isIPv4Address } from "../validators/ipv4-address";

/** A save check result: a `bgp` message key and its values. */
export interface BgpSaveProblem<K extends string> {
  key: K;
  values?: Record<string, string | number>;
}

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

/** Lab val_help of `label vpn export`: `auto` or this range. */
export const LABEL_VPN_RANGE: NumberRange = { min: 0, max: 1048575 };
/** Lab val_help of `sid vpn export`: `auto` or this range. */
export const SID_VPN_RANGE: NumberRange = { min: 1, max: 1048575 };

const text = (value: string | null | undefined): string => (value ?? "").trim();
/** A decimal integer in one spelling ("020" is "20"); any other text trimmed. */
const numberValue = (value: string | number | null | undefined): string => {
  const trimmed = String(value ?? "").trim();
  return /^\d+$/.test(trimmed) ? String(Number(trimmed)) : trimmed;
};
/** A space-separated route-target list in one spelling. */
const targetList = (value: string | null | undefined): string => text(value).split(/\s+/).filter(Boolean).join(" ");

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
    external: numberValue(af?.distance_external),
    internal: numberValue(af?.distance_internal),
    local: numberValue(af?.distance_local),
    prefixes: (af?.distance_prefixes ?? []).map((p) => ({ prefix: p.prefix, distance: numberValue(p.distance) })),
  };
}

/** Rows the user filled; a row left blank is dropped. */
function distanceRows(form: BgpAfDistanceForm): BgpDistancePrefixRow[] {
  return form.prefixes
    .map((row) => ({ prefix: text(row.prefix), distance: numberValue(row.distance) }))
    .filter((row) => row.prefix || row.distance);
}

const TRIO = ["external", "internal", "local"] as const;

export type BgpAfDistanceProblemKey =
  | "content.af.distanceRange"
  | "content.af.distanceIncomplete"
  | "content.af.distancePrefixRequired"
  | "content.af.distancePrefixInvalid"
  | "content.af.distancePrefixDuplicate"
  | "content.af.distancePrefixValueRange"
  | "content.af.distancePrefixNeedsTrio";

/**
 * The lab refuses a partial trio (external, internal and local are set together)
 * and a distance prefix without the trio. The prefix is ipv6net on ipv6-*
 * address families and ipv4net otherwise.
 */
export function bgpAfDistanceProblem(afi: string, form: BgpAfDistanceForm): BgpSaveProblem<BgpAfDistanceProblemKey> | null {
  const family = afiFamily(afi);
  const trio = TRIO.map((leaf) => numberValue(form[leaf]));
  if (trio.some((value) => !inRange(value, DISTANCE_RANGE))) {
    return { key: "content.af.distanceRange", values: { ...DISTANCE_RANGE } };
  }
  const setCount = trio.filter(Boolean).length;
  if (setCount > 0 && setCount < trio.length) return { key: "content.af.distanceIncomplete" };
  const seen = new Set<string>();
  const rows = distanceRows(form);
  for (const row of rows) {
    if (!row.prefix) return { key: "content.af.distancePrefixRequired" };
    if (!isNetworkPrefix(row.prefix, family)) {
      return { key: "content.af.distancePrefixInvalid", values: { prefix: row.prefix, family: family === "ipv6" ? "IPv6" : "IPv4" } };
    }
    const key = canonicalPrefix(row.prefix);
    if (seen.has(key)) return { key: "content.af.distancePrefixDuplicate", values: { prefix: row.prefix } };
    seen.add(key);
    if (!row.distance || !inRange(row.distance, DISTANCE_RANGE)) {
      return { key: "content.af.distancePrefixValueRange", values: { prefix: row.prefix, ...DISTANCE_RANGE } };
    }
  }
  if (rows.length > 0 && setCount === 0) return { key: "content.af.distancePrefixNeedsTrio" };
  return null;
}

/** Ops from the loaded address family to the form; run bgpAfDistanceProblem first. */
export function bgpAfDistanceOps(afi: string, af: BgpAddressFamily | undefined, form: BgpAfDistanceForm): BgpBatchOperation[] {
  const before = bgpAfDistanceForm(af);
  const rows = distanceRows(form);
  const trio = TRIO.map((leaf) => [leaf, numberValue(before[leaf]), numberValue(form[leaf])] as const);
  const configured = trio.some(([, was]) => was) || before.prefixes.length > 0;
  // The last leaf delete leaves an empty distance node: clear the node instead.
  if (trio.every(([, , now]) => !now) && rows.length === 0) {
    return configured ? [{ op: "delete_af_distance", value: afi }] : [];
  }
  const ops: BgpBatchOperation[] = [];
  const kept = new Set(rows.map((row) => canonicalPrefix(row.prefix)));
  for (const stored of before.prefixes) {
    if (!kept.has(canonicalPrefix(stored.prefix))) ops.push({ op: "delete_af_distance_prefix", value: `${afi},${stored.prefix}` });
  }
  for (const [leaf, was, now] of trio) {
    if (was === now) continue;
    ops.push(now ? { op: `set_af_distance_${leaf}`, value: `${afi},${now}` } : { op: `delete_af_distance_${leaf}`, value: afi });
  }
  const stored = new Map(before.prefixes.map((p) => [canonicalPrefix(p.prefix), p]));
  for (const row of rows) {
    const was = stored.get(canonicalPrefix(row.prefix));
    if (was && was.distance === row.distance) continue;
    // An edited distance keeps the stored spelling of its prefix (one tag node).
    ops.push({ op: "set_af_distance_prefix", value: `${afi},${was?.prefix ?? row.prefix},${row.distance}` });
  }
  return ops;
}

// ============================================================================
// Address-family VPN export / import
// ============================================================================

export interface BgpAfVpnForm {
  export_vpn: boolean;
  import_vpn: boolean;
  import_vrfs: string[];
  label_vpn_export: string;
  label_vpn_per_nexthop: boolean;
  nexthop_vpn_export: string;
  rd_vpn_export: string;
  route_target_vpn_both: string;
  route_target_vpn_import: string;
  route_target_vpn_export: string;
  route_map_vpn_import: string;
  route_map_vpn_export: string;
  route_map_vrf_import: string;
  sid_vpn_export: string;
}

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
  };
}

/** The form with every value in the spelling the emit compares. */
function normalVpn(form: BgpAfVpnForm): BgpAfVpnForm {
  return {
    ...form,
    import_vrfs: [...new Set(form.import_vrfs.map(text).filter(Boolean))],
    label_vpn_export: numberValue(form.label_vpn_export),
    nexthop_vpn_export: text(form.nexthop_vpn_export),
    rd_vpn_export: text(form.rd_vpn_export),
    route_target_vpn_both: targetList(form.route_target_vpn_both),
    route_target_vpn_import: targetList(form.route_target_vpn_import),
    route_target_vpn_export: targetList(form.route_target_vpn_export),
    route_map_vpn_import: text(form.route_map_vpn_import),
    route_map_vpn_export: text(form.route_map_vpn_export),
    route_map_vrf_import: text(form.route_map_vrf_import),
    sid_vpn_export: numberValue(form.sid_vpn_export),
  };
}

const U16 = 65535;
const U32 = 4294967295;

function u32(value: string, max: number): boolean {
  return /^\d{1,10}$/.test(value) && Number(value) <= max;
}

/**
 * A route distinguisher or one route target as the lab's bgp-rd-rt validator
 * reads it: `A.B.C.D:MN` (MN 0-65535), `EF:OPQR` (2-byte AS, 4-byte number)
 * or `GHJK:MN` (4-byte AS, 2-byte number).
 */
export function isRdOrRouteTarget(value: string): boolean {
  const match = /^(.+):(\d{1,10})$/.exec(value.trim());
  if (!match) return false;
  const [, head, tail] = match;
  if (head.includes(".")) return isIPv4Address(head) && u32(tail, U16);
  if (!u32(head, U32)) return false;
  return Number(head) <= U16 ? u32(tail, U32) : u32(tail, U16);
}

export type BgpAfVpnProblemKey =
  | "content.af.vpn.labelInvalid"
  | "content.af.vpn.nexthopInvalid"
  | "content.af.vpn.rdInvalid"
  | "content.af.vpn.routeTargetInvalid"
  | "content.af.vpn.routeTargetBothConflict"
  | "content.af.vpn.sidInvalid"
  | "content.af.vpn.importVrfWithVpn";

export function bgpAfVpnProblem(form: BgpAfVpnForm): BgpSaveProblem<BgpAfVpnProblemKey> | null {
  const vpn = normalVpn(form);
  if (vpn.label_vpn_export && vpn.label_vpn_export !== "auto" && !inRange(vpn.label_vpn_export, LABEL_VPN_RANGE)) {
    return { key: "content.af.vpn.labelInvalid", values: { ...LABEL_VPN_RANGE } };
  }
  if (vpn.sid_vpn_export && vpn.sid_vpn_export !== "auto" && !inRange(vpn.sid_vpn_export, SID_VPN_RANGE)) {
    return { key: "content.af.vpn.sidInvalid", values: { ...SID_VPN_RANGE } };
  }
  if (vpn.nexthop_vpn_export && !isIPAddress(vpn.nexthop_vpn_export)) return { key: "content.af.vpn.nexthopInvalid" };
  if (vpn.rd_vpn_export && !isRdOrRouteTarget(vpn.rd_vpn_export)) return { key: "content.af.vpn.rdInvalid" };
  for (const list of [vpn.route_target_vpn_both, vpn.route_target_vpn_import, vpn.route_target_vpn_export]) {
    const bad = list.split(" ").filter(Boolean).find((target) => !isRdOrRouteTarget(target));
    if (bad) return { key: "content.af.vpn.routeTargetInvalid", values: { value: bad } };
  }
  // Lab: "conflicts with route-target vpn both".
  if (vpn.route_target_vpn_both && (vpn.route_target_vpn_import || vpn.route_target_vpn_export)) {
    return { key: "content.af.vpn.routeTargetBothConflict" };
  }
  // Lab: `import vrf` / `route-map vrf import` and the VPN leaking leaves of
  // the same address family refuse each other.
  const vrfLeak = vpn.import_vrfs.length > 0 || vpn.route_map_vrf_import;
  const vpnLeak = vpn.import_vpn || vpn.export_vpn || vpn.rd_vpn_export
    || vpn.route_target_vpn_both || vpn.route_target_vpn_import || vpn.route_target_vpn_export
    || vpn.route_map_vpn_import || vpn.route_map_vpn_export;
  if (vrfLeak && vpnLeak) return { key: "content.af.vpn.importVrfWithVpn" };
  return null;
}

type VpnTextLeaf =
  | "sid_vpn_export"
  | "nexthop_vpn_export"
  | "rd_vpn_export"
  | "route_map_vpn_import"
  | "route_map_vpn_export"
  | "route_map_vrf_import";

const VPN_TEXT_LEAVES: VpnTextLeaf[] = [
  "sid_vpn_export",
  "nexthop_vpn_export",
  "rd_vpn_export",
  "route_map_vpn_import",
  "route_map_vpn_export",
  "route_map_vrf_import",
];

const ROUTE_TARGETS = ["both", "import", "export"] as const;

/** Ops from the loaded VPN leaves to the form; run bgpAfVpnProblem first. */
export function bgpAfVpnOps(afi: string, original: BgpAddressFamilyVpn | undefined, form: BgpAfVpnForm): BgpBatchOperation[] {
  const was = normalVpn(bgpAfVpnForm(original));
  const now = normalVpn(form);
  const deletes: BgpBatchOperation[] = [];
  const sets: BgpBatchOperation[] = [];
  const flag = (before: boolean, after: boolean, setOp: string, deleteOp: string) => {
    if (before !== after) (after ? sets : deletes).push({ op: after ? setOp : deleteOp, value: afi });
  };
  const leaf = (before: string, after: string, setOp: string, deleteOp: string) => {
    if (before === after) return;
    if (after) sets.push({ op: setOp, value: `${afi},${after}` });
    else deletes.push({ op: deleteOp, value: afi });
  };

  flag(was.export_vpn, now.export_vpn, "set_af_export_vpn", "delete_af_export_vpn");

  // `import vpn` and `import vrf` share the import node: the last one out clears it.
  if (!now.import_vpn && now.import_vrfs.length === 0) {
    if (was.import_vpn || was.import_vrfs.length > 0) deletes.push({ op: "delete_af_import", value: afi });
  } else {
    flag(was.import_vpn, now.import_vpn, "set_af_import_vpn", "delete_af_import_vpn");
    for (const vrf of was.import_vrfs) {
      if (!now.import_vrfs.includes(vrf)) deletes.push({ op: "delete_af_import_vrf", value: `${afi},${vrf}` });
    }
    for (const vrf of now.import_vrfs) {
      if (!was.import_vrfs.includes(vrf)) sets.push({ op: "set_af_import_vrf", value: `${afi},${vrf}` });
    }
  }

  // `label vpn export` and `label vpn allocation-mode` share the label vpn node.
  if (!now.label_vpn_export && !now.label_vpn_per_nexthop) {
    if (was.label_vpn_export || was.label_vpn_per_nexthop) deletes.push({ op: "delete_af_label_vpn", value: afi });
  } else {
    leaf(was.label_vpn_export, now.label_vpn_export, "set_af_label_vpn_export", "delete_af_label_vpn_export");
    flag(
      was.label_vpn_per_nexthop,
      now.label_vpn_per_nexthop,
      "set_af_label_vpn_allocation_mode_per_nexthop",
      "delete_af_label_vpn_allocation_mode",
    );
  }

  for (const name of VPN_TEXT_LEAVES) leaf(was[name], now[name], `set_af_${name}`, `delete_af_${name}`);

  // both / import / export share the route-target vpn node.
  if (ROUTE_TARGETS.every((rt) => !now[`route_target_vpn_${rt}`])) {
    if (ROUTE_TARGETS.some((rt) => was[`route_target_vpn_${rt}`])) deletes.push({ op: "delete_af_route_target_vpn", value: afi });
  } else {
    for (const rt of ROUTE_TARGETS) {
      const key = `route_target_vpn_${rt}` as const;
      leaf(was[key], now[key], `set_af_${key}`, `delete_af_${key}`);
    }
  }
  return [...deletes, ...sets];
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
  const remoteAs = text(form.remoteAs) || null;
  const peerGroup = text(form.peerGroup) || null;
  return form.mode === "v6only"
    ? { remote_as: null, peer_group: null, v6only: true, v6only_remote_as: remoteAs, v6only_peer_group: peerGroup }
    : { remote_as: remoteAs, peer_group: peerGroup, v6only: false, v6only_remote_as: null, v6only_peer_group: null };
}

export type BgpNeighborInterfaceProblemKey =
  | "neighborModal.interfaceSessionRequired"
  | "neighborModal.interfaceRemoteAsInvalid"
  | "neighborModal.interfaceRemoteAsInvalidNoAuto"
  | "form.routeReflectorNeedsIbgp"
  | "form.localAsIsSystemAs"
  | "form.localAsIsRemoteAs"
  | "form.localAsNeedsEbgp"
  | "form.remoteAsRequired"
  | "form.remoteAsOverridesPeerGroup"
  | "form.peerGroupMixed";

export interface BgpNeighborInterfaceContext {
  /** The device takes `auto` as the interface remote-as. */
  remoteAsAuto: boolean;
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
  const remoteAs = text(form.remoteAs);
  if (!remoteAs && !text(form.peerGroup)) return { key: "neighborModal.interfaceSessionRequired" };
  if (
    remoteAs
    && !remoteAsWords(context.remoteAsAuto).includes(remoteAs)
    && !(/^\d+$/.test(remoteAs) && inRange(remoteAs, ASN_RANGE))
  ) {
    return {
      key: context.remoteAsAuto ? "neighborModal.interfaceRemoteAsInvalid" : "neighborModal.interfaceRemoteAsInvalidNoAuto",
      values: { ...ASN_RANGE },
    };
  }
  // The session against its peer group and the local-as / route-reflector
  // rules, as peerProblem reads an address neighbor: the effective remote-as
  // is the session's own, else its peer group's.
  const peerGroup = text(form.peerGroup);
  const inherited = peerGroup ? text(context.peerGroupRemoteAs?.[peerGroup]) : "";
  if (!remoteAs && !inherited) return { key: "form.remoteAsRequired" };
  // Lab: 'Peer-group member "<if>" cannot override remote-as of peer-group "<pg>"!'
  if (remoteAs && inherited) return { key: "form.remoteAsOverridesPeerGroup" };
  const systemAs = numberValue(context.systemAs);
  const localAs = numberValue(context.localAs);
  const effective = remoteAs || inherited;
  const isNumber = (asn: string) => /^\d+$/.test(asn);
  const isIbgp = (asn: string) => asn === "internal" || (isNumber(asn) && numberValue(asn) === systemAs);
  // Lab: members must be all internal or all external; `auto` counts as external.
  if (peerGroup && (context.memberRemoteAs ?? []).some((asn) => asn && isIbgp(asn) !== isIbgp(effective))) {
    return { key: "form.peerGroupMixed" };
  }
  if (localAs && localAs === systemAs) return { key: "form.localAsIsSystemAs" };
  if (localAs && isNumber(effective) && numberValue(effective) === localAs) return { key: "form.localAsIsRemoteAs" };
  // Lab: local-as is refused only against a numeric remote-as equal to the
  // system AS; `internal` (own or inherited) commits.
  if (localAs && isNumber(effective) && numberValue(effective) === systemAs) return { key: "form.localAsNeedsEbgp" };
  // Route-reflector-client needs iBGP (`internal` is); `auto` is not known.
  if (context.routeReflectorClient && effective !== "auto" && !isIbgp(effective)) return { key: "form.routeReflectorNeedsIbgp" };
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
  const was: BgpNeighborInterface = original ?? {
    remote_as: null, peer_group: null, v6only: false, v6only_remote_as: null, v6only_peer_group: null,
  };
  const deletes: BgpBatchOperation[] = [];
  const sets: BgpBatchOperation[] = [];
  const leaf = (before: string | null, after: string | null, name: string) => {
    if ((before ?? "") === (after ?? "")) return;
    if (after) sets.push({ op: `set_neighbor_interface_${name}`, value: `${address},${after}` });
    else deletes.push({ op: `delete_neighbor_interface_${name}`, value: address });
  };
  leaf(was.remote_as, updated.remote_as, "remote_as");
  leaf(was.peer_group, updated.peer_group, "peer_group");
  if (was.v6only && !updated.v6only) {
    deletes.push({ op: "delete_neighbor_interface_v6only", value: address });
  } else {
    leaf(was.v6only_remote_as, updated.v6only_remote_as, "v6only_remote_as");
    leaf(was.v6only_peer_group, updated.v6only_peer_group, "v6only_peer_group");
  }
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

export const blankPeerAf = (): BgpNeighborAddressFamilyConfig => ({ ...BLANK_PEER_AF });

type GroupField =
  | `${"route_map" | "prefix_list" | "filter_list" | "distribute_list"}_${"import" | "export"}`
  | "attribute_unchanged_as_path" | "attribute_unchanged_med" | "attribute_unchanged_next_hop"
  | "disable_send_community_extended" | "disable_send_community_standard"
  | "capability_orf_prefix_list_send" | "capability_orf_prefix_list_receive";

/**
 * Ops of one address family of a neighbor or peer-group (`kind`), from the
 * loaded leaves to the edited ones. A leaf with a sub-option (nexthop-self
 * force, default-originate route-map, remove-private-as all) is removed with
 * its parent. A group (route-map, prefix-list, filter-list, distribute-list,
 * attribute-unchanged, disable-send-community, ORF, conditional
 * advertisement) drops its node when every leaf goes, and per leaf otherwise.
 */
export function bgpPeerAfOps(
  kind: BgpPeerKind,
  owner: string,
  afi: string,
  original: BgpNeighborAddressFamilyConfig,
  updated: BgpNeighborAddressFamilyConfig,
): BgpBatchOperation[] {
  const ops: BgpBatchOperation[] = [];
  const v = `${owner},${afi}`;
  const op = (verb: "set" | "delete", leaf: string) => `${verb}_${kind}_af_${leaf}`;
  const flag = (before: boolean, after: boolean, leaf: string) => {
    if (Boolean(before) !== Boolean(after)) ops.push({ op: op(after ? "set" : "delete", leaf), value: v });
  };
  const value = (before: string | number | null, after: string | number | null, setLeaf: string, deleteLeaf = setLeaf) => {
    const was = before == null ? "" : String(before).trim();
    const now = after == null ? "" : String(after).trim();
    if (was === now) return;
    ops.push(now ? { op: op("set", setLeaf), value: `${v},${now}` } : { op: op("delete", deleteLeaf), value: v });
  };
  // Lab: deleting the last leaf of a group leaves the bare parent node, so
  // the last one out deletes the parent instead.
  const filled = (af: BgpNeighborAddressFamilyConfig, field: GroupField) => {
    const raw = af[field];
    return typeof raw === "boolean" ? raw : raw != null && String(raw).trim() !== "";
  };
  const group = (parent: string, fields: readonly GroupField[], each: () => void) => {
    const was = fields.some((field) => filled(original, field));
    const now = fields.some((field) => filled(updated, field));
    if (was && !now) ops.push({ op: op("delete", parent), value: v });
    else each();
  };
  for (const parent of ["route_map", "prefix_list", "filter_list", "distribute_list"] as const) {
    const fields = [`${parent}_import`, `${parent}_export`] as const;
    group(parent, fields, () => {
      for (const field of fields) value(original[field], updated[field], field);
    });
  }
  flag(original.soft_reconfiguration_inbound, updated.soft_reconfiguration_inbound, "soft_reconfiguration_inbound");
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
  value(original.allowas_in_number, updated.allowas_in_number, "allowas_in_number", "allowas_in");
  flag(original.as_override, updated.as_override, "as_override");
  const unchanged = ["attribute_unchanged_as_path", "attribute_unchanged_med", "attribute_unchanged_next_hop"] as const;
  group("attribute_unchanged", unchanged, () => {
    for (const field of unchanged) flag(original[field], updated[field], field);
  });
  if (!updated.default_originate && original.default_originate) {
    ops.push({ op: op("delete", "default_originate"), value: v });
  } else if (updated.default_originate) {
    flag(original.default_originate, true, "default_originate");
    value(original.default_originate_route_map, updated.default_originate_route_map, "default_originate_route_map");
  }
  value(original.maximum_prefix, updated.maximum_prefix, "maximum_prefix");
  value(original.maximum_prefix_out, updated.maximum_prefix_out, "maximum_prefix_out");
  if (!updated.remove_private_as && original.remove_private_as) {
    ops.push({ op: op("delete", "remove_private_as"), value: v });
  } else if (updated.remove_private_as) {
    flag(original.remove_private_as, true, "remove_private_as");
    flag(original.remove_private_as_all, updated.remove_private_as_all, "remove_private_as_all");
  }
  const community = ["disable_send_community_extended", "disable_send_community_standard"] as const;
  group("disable_send_community", community, () => {
    for (const field of community) flag(original[field], updated[field], field);
  });
  value(original.weight, updated.weight, "weight");
  value(original.unsuppress_map, updated.unsuppress_map, "unsuppress_map");
  flag(original.nexthop_local_unchanged, updated.nexthop_local_unchanged, "nexthop_local_unchanged");
  // ORF: the node goes when both directions go.
  const orf = ["capability_orf_prefix_list_send", "capability_orf_prefix_list_receive"] as const;
  group("capability_orf", orf, () => {
    for (const field of orf) flag(original[field], updated[field], field);
  });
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

export interface BgpPeerAfProblem extends BgpSaveProblem<BgpPeerAfProblemKey> {
  values: Record<string, string | number>;
  /** Message key of the field label, for `form.afRangeInvalid`. */
  fieldKey?: (typeof AF_RANGE_LABEL_KEYS)[NeighborAfRangeField];
}

/**
 * First save problem of the enabled address families of a neighbor or
 * peer-group. Lab rules: conditional advertisement takes an advertise-map
 * and exactly one of exist-map / non-exist-map; a prefix-list and a
 * distribute-list cannot share a direction; addpath-tx-per-as needs
 * `parameters deterministic-med`.
 */
export function bgpPeerAfProblem(
  families: Record<string, BgpNeighborAddressFamilyConfig>,
  context: { deterministicMed: boolean },
): BgpPeerAfProblem | null {
  for (const [afi, af] of Object.entries(families)) {
    const ranges: Record<NeighborAfRangeField, string | number | null> = {
      maximumPrefix: af.maximum_prefix,
      maximumPrefixOut: af.maximum_prefix_out,
      allowasIn: af.allowas_in_number,
      weight: af.weight,
    };
    for (const field of Object.keys(NEIGHBOR_AF_RANGES) as NeighborAfRangeField[]) {
      const raw = ranges[field] == null ? "" : String(ranges[field]).trim();
      const range = NEIGHBOR_AF_RANGES[field];
      if (raw && !(/^\d+$/.test(raw) && inRange(raw, range))) {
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
  return { key: "content.deleteBgp.dependentVrfs", values: { vrfs: dependentVrfs.join(", ") } };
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
  return users.length ? { key: "content.params.deterministicMedInUse", values: { peers: users.join(", ") } } : null;
}
