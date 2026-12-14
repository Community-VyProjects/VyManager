/**
 * Batch ops and save checks for the GENEVE interface screen. The create and
 * edit dialogs share one form; a create diffs it against nothing, an edit
 * against the loaded interface. A changed leaf is set, a cleared leaf is
 * deleted, an untouched leaf emits nothing. `multi:` leaves (address, ipv6
 * address eui64) are diffed by value. The save check and the emit read every
 * value through the same normalizer.
 *
 * The router binds the interface from the request; every op takes at most one
 * extra argument, sent as `value`.
 */
import type { GeneveBatchOperation, GeneveCapabilities, GeneveInterface } from "./geneve";
import { isIPAddressLeaf } from "./ip-address-leaf";
import { ipv6Groups, isInterfaceAddress } from "../validators/interface-address";
import { isEui64Prefix } from "../validators/eui64-prefix";
import { inRange as inBoundedRange } from "../validators/number-range";

// ============================================================================
// Lab bounds (node.def val_help on 1.4 and 1.5)
// ============================================================================

export interface NumericRange {
  min: number;
  /** Absent when the leaf has no upper bound. */
  max?: number;
}

export const MTU_RANGE = { min: 1200, max: 16000 } satisfies NumericRange;
/** Below this MTU the device rejects the interface unless IPv6 is off on it. */
export const IPV6_MIN_MTU = 1280;
export const VNI_RANGE = { min: 0, max: 16777214 } satisfies NumericRange;
export const PORT_RANGE = { min: 1, max: 65535 } satisfies NumericRange;
/** The UDP port the device uses when `port` is unset. */
export const DEFAULT_PORT = "6081";
export const TOS_RANGE = { min: 0, max: 99 } satisfies NumericRange;
export const TTL_RANGE = { min: 0, max: 255 } satisfies NumericRange;
export const ARP_CACHE_TIMEOUT_RANGE = { min: 1, max: 86400 } satisfies NumericRange;
export const ADJUST_MSS_RANGE = { min: 536, max: 65535 } satisfies NumericRange;
export const BASE_REACHABLE_TIME_RANGE = { min: 1, max: 86400 } satisfies NumericRange;
export const DAD_TRANSMITS_RANGE: NumericRange = { min: 0 };
export const DESCRIPTION_MAX = 255;
/** Largest `parameters ipv6 flowlabel` (20 bits). */
export const FLOWLABEL_MAX = 0xfffff;

/** The `adjust-mss` keyword beside a number. */
export const CLAMP_MSS_TO_PMTU = "clamp-mss-to-pmtu";

const INTERFACE_NAME_RE = /^gnv[0-9]+$/;
const MAC_RE = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/;
const INTERFACE_IDENTIFIER_RE = /^::[0-9A-Fa-f]{1,4}(:[0-9A-Fa-f]{1,4}){0,3}$/;
/** The lab `flowlabel` regex (`inherit` aside: the device rejects it at apply). */
const FLOWLABEL_RE = /^(0x)?0?[0-9A-Fa-f]{1,5}$/;

// ============================================================================
// Capabilities
// ============================================================================

type Caps = GeneveCapabilities | null | undefined;

/**
 * Version-dependent flags: a leaf only 1.5 has, and whether `address` takes an
 * IPv6 network address (all-zero host bits), which 1.4 refuses.
 */
export type GeneveVersionedFeature = "ipv6_address_interface_identifier" | "address_ipv6_network";

export function geneveSupports(caps: Caps, flag: GeneveVersionedFeature): boolean {
  return caps?.features?.[flag]?.supported === true;
}

/** An enumerated leaf's values on this device (empty until capabilities load). */
export function geneveValues(caps: Caps, leaf: keyof GeneveCapabilities["values"]): string[] {
  return caps?.values?.[leaf] || [];
}

// ============================================================================
// Form (what the dialog edits)
// ============================================================================

export interface GeneveForm {
  name: string;
  description: string;
  remote: string;
  vni: string;
  port: string;
  mtu: string;
  mac: string;
  vrf: string;
  disable: boolean;
  addresses: string[];
  // Parameters
  parameters_ip_df: string;
  parameters_ip_tos: string;
  parameters_ip_ttl: string;
  parameters_ip_innerproto: boolean;
  parameters_ipv6_flowlabel: string;
  // IP
  ip_adjust_mss: string;
  ip_arp_cache_timeout: string;
  ip_disable_arp_filter: boolean;
  ip_disable_forwarding: boolean;
  ip_enable_arp_accept: boolean;
  ip_enable_arp_announce: boolean;
  ip_enable_arp_ignore: boolean;
  ip_enable_directed_broadcast: boolean;
  ip_enable_proxy_arp: boolean;
  ip_proxy_arp_pvlan: boolean;
  ip_source_validation: string;
  // IPv6
  ipv6_accept_dad: string;
  ipv6_adjust_mss: string;
  ipv6_base_reachable_time: string;
  ipv6_disable_forwarding: boolean;
  ipv6_dup_addr_detect_transmits: string;
  ipv6_source_validation: string;
  ipv6_address_autoconf: boolean;
  ipv6_address_eui64: string[];
  ipv6_address_no_default_link_local: boolean;
  ipv6_address_interface_identifier: string;
  // Mirror / redirect
  mirror_ingress: string;
  mirror_egress: string;
  redirect: string;
}

/** First `gnvN` that no configured interface uses. */
export function nextGeneveName(existingNames: string[]): string {
  let n = 0;
  while (existingNames.includes(`gnv${n}`)) n += 1;
  return `gnv${n}`;
}

const s = (value: string | null | undefined): string => value ?? "";

/** The dialog's starting form: the loaded interface, or a new one. */
export function geneveForm(existing: GeneveInterface | null, existingNames: string[] = []): GeneveForm {
  return {
    name: existing ? existing.name : nextGeneveName(existingNames),
    description: s(existing?.description),
    remote: s(existing?.remote),
    vni: s(existing?.vni),
    port: s(existing?.port),
    mtu: s(existing?.mtu),
    mac: s(existing?.mac),
    vrf: s(existing?.vrf),
    disable: existing?.disable ?? false,
    addresses: [...(existing?.addresses ?? [])],
    parameters_ip_df: s(existing?.parameters_ip_df),
    parameters_ip_tos: s(existing?.parameters_ip_tos),
    parameters_ip_ttl: s(existing?.parameters_ip_ttl),
    parameters_ip_innerproto: existing?.parameters_ip_innerproto ?? false,
    parameters_ipv6_flowlabel: s(existing?.parameters_ipv6_flowlabel),
    ip_adjust_mss: s(existing?.ip_adjust_mss),
    ip_arp_cache_timeout: s(existing?.ip_arp_cache_timeout),
    ip_disable_arp_filter: existing?.ip_disable_arp_filter ?? false,
    ip_disable_forwarding: existing?.ip_disable_forwarding ?? false,
    ip_enable_arp_accept: existing?.ip_enable_arp_accept ?? false,
    ip_enable_arp_announce: existing?.ip_enable_arp_announce ?? false,
    ip_enable_arp_ignore: existing?.ip_enable_arp_ignore ?? false,
    ip_enable_directed_broadcast: existing?.ip_enable_directed_broadcast ?? false,
    ip_enable_proxy_arp: existing?.ip_enable_proxy_arp ?? false,
    ip_proxy_arp_pvlan: existing?.ip_proxy_arp_pvlan ?? false,
    ip_source_validation: s(existing?.ip_source_validation),
    ipv6_accept_dad: s(existing?.ipv6_accept_dad),
    ipv6_adjust_mss: s(existing?.ipv6_adjust_mss),
    ipv6_base_reachable_time: s(existing?.ipv6_base_reachable_time),
    ipv6_disable_forwarding: existing?.ipv6_disable_forwarding ?? false,
    ipv6_dup_addr_detect_transmits: s(existing?.ipv6_dup_addr_detect_transmits),
    ipv6_source_validation: s(existing?.ipv6_source_validation),
    ipv6_address_autoconf: existing?.ipv6_address_autoconf ?? false,
    ipv6_address_eui64: [...(existing?.ipv6_address_eui64 ?? [])],
    ipv6_address_no_default_link_local: existing?.ipv6_address_no_default_link_local ?? false,
    ipv6_address_interface_identifier: s(existing?.ipv6_address_interface_identifier),
    mirror_ingress: s(existing?.mirror_ingress),
    mirror_egress: s(existing?.mirror_egress),
    redirect: s(existing?.redirect),
  };
}

/** Text typed into a list's add box but never added; merged into the list on save. */
export interface GeneveDrafts {
  addresses: string;
  ipv6_address_eui64: string;
}

export const NO_DRAFTS: GeneveDrafts = { addresses: "", ipv6_address_eui64: "" };

/** The form with each pending add-box text appended to its list. */
export function withDrafts(form: GeneveForm, drafts: GeneveDrafts): GeneveForm {
  const add = (values: string[], draft: string) => (draft.trim() ? [...values, draft] : values);
  return {
    ...form,
    addresses: add(form.addresses, drafts.addresses),
    ipv6_address_eui64: add(form.ipv6_address_eui64, drafts.ipv6_address_eui64),
  };
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** Trimmed, non-empty, de-duplicated list in input order. */
function list(values: string[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    const v = text(value);
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

function normalize(f: GeneveForm, caps: Caps): GeneveForm {
  return {
    ...f,
    name: text(f.name),
    description: text(f.description),
    remote: text(f.remote),
    vni: text(f.vni),
    port: text(f.port),
    mtu: text(f.mtu),
    mac: text(f.mac),
    vrf: text(f.vrf),
    addresses: list(f.addresses),
    parameters_ip_df: text(f.parameters_ip_df),
    parameters_ip_tos: text(f.parameters_ip_tos),
    parameters_ip_ttl: text(f.parameters_ip_ttl),
    parameters_ipv6_flowlabel: text(f.parameters_ipv6_flowlabel),
    ip_adjust_mss: text(f.ip_adjust_mss),
    ip_arp_cache_timeout: text(f.ip_arp_cache_timeout),
    ip_source_validation: text(f.ip_source_validation),
    ipv6_accept_dad: text(f.ipv6_accept_dad),
    ipv6_adjust_mss: text(f.ipv6_adjust_mss),
    ipv6_base_reachable_time: text(f.ipv6_base_reachable_time),
    ipv6_dup_addr_detect_transmits: text(f.ipv6_dup_addr_detect_transmits),
    ipv6_source_validation: text(f.ipv6_source_validation),
    ipv6_address_eui64: list(f.ipv6_address_eui64),
    // A 1.5-only leaf the device lacks is never read or sent.
    ipv6_address_interface_identifier: geneveSupports(caps, "ipv6_address_interface_identifier")
      ? text(f.ipv6_address_interface_identifier)
      : "",
    mirror_ingress: text(f.mirror_ingress),
    mirror_egress: text(f.mirror_egress),
    redirect: text(f.redirect),
  };
}

// ============================================================================
// Emit helpers
// ============================================================================

/** One op; `value` is the one extra argument (none for a name-only op). */
function op(name: string, value?: string): GeneveBatchOperation {
  return value === undefined ? { op: name } : { op: name, value };
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(ops: GeneveBatchOperation[], setOp: string, deleteOp: string, before: string, after: string): void {
  if (before === after) return;
  ops.push(after ? op(setOp, after) : op(deleteOp));
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: GeneveBatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before !== after) ops.push(op(after ? setOp : deleteOp));
}

/**
 * `multi:` leaf diffed by value: removed values deleted, added ones set. The
 * builder has no bulk delete, so an emptied list deletes each value.
 */
function multi(ops: GeneveBatchOperation[], setOp: string, deleteOp: string, before: string[], after: string[]): void {
  for (const v of before) if (!after.includes(v)) ops.push(op(deleteOp, v));
  for (const v of after) if (!before.includes(v)) ops.push(op(setOp, v));
}

/**
 * `remote` and `vni` are required: deleting either fails the commit, so they
 * are only ever set (the save check keeps them filled) and their delete ops
 * are never sent.
 */
function required(ops: GeneveBatchOperation[], setOp: string, before: string, after: string): void {
  if (after && before !== after) ops.push(op(setOp, after));
}

/** Diff the mirror leaves; `mirrorNode` is true when the device holds a `mirror` node (maybe bare). */
function mirrorOps(ops: GeneveBatchOperation[], before: GeneveForm, after: GeneveForm, mirrorNode: boolean): void {
  const leavesBefore = Boolean(before.mirror_ingress || before.mirror_egress);
  const leavesAfter = Boolean(after.mirror_ingress || after.mirror_egress);
  // Deleting both leaves leaves a bare `mirror {}` that still blocks redirect,
  // so a mirror that ends empty is removed as one node.
  if (mirrorNode && !leavesAfter && (leavesBefore || after.redirect)) {
    ops.push(op("delete_mirror"));
    return;
  }
  leaf(ops, "set_mirror_ingress", "delete_mirror_ingress", before.mirror_ingress, after.mirror_ingress);
  leaf(ops, "set_mirror_egress", "delete_mirror_egress", before.mirror_egress, after.mirror_egress);
}

function parameterOps(ops: GeneveBatchOperation[], b: GeneveForm, a: GeneveForm): void {
  leaf(ops, "set_parameters_ip_df", "delete_parameters_ip_df", b.parameters_ip_df, a.parameters_ip_df);
  leaf(ops, "set_parameters_ip_tos", "delete_parameters_ip_tos", b.parameters_ip_tos, a.parameters_ip_tos);
  leaf(ops, "set_parameters_ip_ttl", "delete_parameters_ip_ttl", b.parameters_ip_ttl, a.parameters_ip_ttl);
  flag(ops, "set_parameters_ip_innerproto", "delete_parameters_ip_innerproto",
    b.parameters_ip_innerproto, a.parameters_ip_innerproto);
  leaf(ops, "set_parameters_ipv6_flowlabel", "delete_parameters_ipv6_flowlabel",
    b.parameters_ipv6_flowlabel, a.parameters_ipv6_flowlabel);
}

function ipOps(ops: GeneveBatchOperation[], b: GeneveForm, a: GeneveForm): void {
  leaf(ops, "set_ip_adjust_mss", "delete_ip_adjust_mss", b.ip_adjust_mss, a.ip_adjust_mss);
  leaf(ops, "set_ip_arp_cache_timeout", "delete_ip_arp_cache_timeout", b.ip_arp_cache_timeout, a.ip_arp_cache_timeout);
  flag(ops, "set_ip_disable_arp_filter", "delete_ip_disable_arp_filter", b.ip_disable_arp_filter, a.ip_disable_arp_filter);
  flag(ops, "set_ip_disable_forwarding", "delete_ip_disable_forwarding", b.ip_disable_forwarding, a.ip_disable_forwarding);
  flag(ops, "set_ip_enable_arp_accept", "delete_ip_enable_arp_accept", b.ip_enable_arp_accept, a.ip_enable_arp_accept);
  flag(ops, "set_ip_enable_arp_announce", "delete_ip_enable_arp_announce",
    b.ip_enable_arp_announce, a.ip_enable_arp_announce);
  flag(ops, "set_ip_enable_arp_ignore", "delete_ip_enable_arp_ignore", b.ip_enable_arp_ignore, a.ip_enable_arp_ignore);
  flag(ops, "set_ip_enable_directed_broadcast", "delete_ip_enable_directed_broadcast",
    b.ip_enable_directed_broadcast, a.ip_enable_directed_broadcast);
  flag(ops, "set_ip_enable_proxy_arp", "delete_ip_enable_proxy_arp", b.ip_enable_proxy_arp, a.ip_enable_proxy_arp);
  flag(ops, "set_ip_proxy_arp_pvlan", "delete_ip_proxy_arp_pvlan", b.ip_proxy_arp_pvlan, a.ip_proxy_arp_pvlan);
  leaf(ops, "set_ip_source_validation", "delete_ip_source_validation", b.ip_source_validation, a.ip_source_validation);
}

function ipv6Ops(ops: GeneveBatchOperation[], b: GeneveForm, a: GeneveForm): void {
  leaf(ops, "set_ipv6_accept_dad", "delete_ipv6_accept_dad", b.ipv6_accept_dad, a.ipv6_accept_dad);
  leaf(ops, "set_ipv6_adjust_mss", "delete_ipv6_adjust_mss", b.ipv6_adjust_mss, a.ipv6_adjust_mss);
  leaf(ops, "set_ipv6_base_reachable_time", "delete_ipv6_base_reachable_time",
    b.ipv6_base_reachable_time, a.ipv6_base_reachable_time);
  flag(ops, "set_ipv6_disable_forwarding", "delete_ipv6_disable_forwarding",
    b.ipv6_disable_forwarding, a.ipv6_disable_forwarding);
  leaf(ops, "set_ipv6_dup_addr_detect_transmits", "delete_ipv6_dup_addr_detect_transmits",
    b.ipv6_dup_addr_detect_transmits, a.ipv6_dup_addr_detect_transmits);
  leaf(ops, "set_ipv6_source_validation", "delete_ipv6_source_validation",
    b.ipv6_source_validation, a.ipv6_source_validation);
  flag(ops, "set_ipv6_address_autoconf", "delete_ipv6_address_autoconf", b.ipv6_address_autoconf, a.ipv6_address_autoconf);
  multi(ops, "set_ipv6_address_eui64", "delete_ipv6_address_eui64", b.ipv6_address_eui64, a.ipv6_address_eui64);
  flag(ops, "set_ipv6_address_no_default_link_local", "delete_ipv6_address_no_default_link_local",
    b.ipv6_address_no_default_link_local, a.ipv6_address_no_default_link_local);
  leaf(ops, "set_ipv6_address_interface_identifier", "delete_ipv6_address_interface_identifier",
    b.ipv6_address_interface_identifier, a.ipv6_address_interface_identifier);
}

function diffOps(before: GeneveForm, after: GeneveForm, mirrorNode: boolean): GeneveBatchOperation[] {
  const ops: GeneveBatchOperation[] = [];
  required(ops, "set_remote", before.remote, after.remote);
  required(ops, "set_vni", before.vni, after.vni);
  leaf(ops, "set_port", "delete_port", before.port, after.port);
  leaf(ops, "set_interface_description", "delete_interface_description", before.description, after.description);
  multi(ops, "set_interface_address", "delete_interface_address", before.addresses, after.addresses);
  leaf(ops, "set_interface_mtu", "delete_interface_mtu", before.mtu, after.mtu);
  leaf(ops, "set_interface_vrf", "delete_interface_vrf", before.vrf, after.vrf);
  leaf(ops, "set_mac", "delete_mac", before.mac, after.mac);
  flag(ops, "set_interface_disable", "delete_interface_disable", before.disable, after.disable);
  parameterOps(ops, before, after);
  ipOps(ops, before, after);
  ipv6Ops(ops, before, after);
  mirrorOps(ops, before, after, mirrorNode);
  leaf(ops, "set_redirect", "delete_redirect", before.redirect, after.redirect);
  return ops;
}

/** Ops that create the interface from the form. Run `geneveProblem` first. */
export function geneveCreateOps(form: GeneveForm, caps: Caps): GeneveBatchOperation[] {
  return diffOps(normalize(geneveForm(null), caps), normalize(form, caps), false);
}

/** Ops that turn the loaded interface into the form. Run `geneveProblem` first. */
export function geneveUpdateOps(original: GeneveInterface, form: GeneveForm, caps: Caps): GeneveBatchOperation[] {
  return diffOps(normalize(geneveForm(original), caps), normalize(form, caps), original.mirror_configured);
}

export function geneveDeleteOps(): GeneveBatchOperation[] {
  return [op("delete_interface")];
}

// ============================================================================
// Save checks
// ============================================================================

export type GeneveProblemKey =
  | "nameRequired"
  | "namePattern"
  | "nameExists"
  | "descriptionTooLong"
  | "remoteRequired"
  | "remoteInvalid"
  | "vniRequired"
  | "vniRange"
  | "portRange"
  | "mtuRange"
  | "macInvalid"
  | "bridgeMemberVrf"
  | "addressInvalid"
  | "bridgeMemberAddress"
  | "eui64Invalid"
  | "interfaceIdentifierInvalid"
  | "mtuNeedsIpv6Off"
  | "ipAdjustMssRange"
  | "arpCacheTimeoutRange"
  | "ipv6AdjustMssRange"
  | "baseReachableTimeRange"
  | "dadTransmitsRange"
  | "tosRange"
  | "ttlRange"
  | "flowlabelInvalid"
  | "flowlabelNeedsIpv6Remote"
  | "innerprotoWithNoLinkLocal"
  | "mirrorSelf"
  | "mirrorWithRedirect";

export interface GeneveProblem {
  key: GeneveProblemKey;
  values?: Record<string, string | number>;
}

function problem(key: GeneveProblemKey, values?: Record<string, string | number>): GeneveProblem {
  return values ? { key, values } : { key };
}

/** Digits only (no `1.5`, `1e1`), inside the range. */
function inRange(value: string, range: NumericRange): boolean {
  if (range.max !== undefined) return inBoundedRange(value, { min: range.min, max: range.max });
  return /^\d{1,10}$/.test(value) && Number(value) >= range.min;
}

function bounds(range: NumericRange): Record<string, number> {
  return range.max === undefined ? { min: range.min } : { min: range.min, max: range.max };
}

/** An optional numeric leaf: blank passes, anything else must be in range. */
function rangeProblem(value: string, range: NumericRange, key: GeneveProblemKey): GeneveProblem | null {
  return value && !inRange(value, range) ? problem(key, bounds(range)) : null;
}

function adjustMssProblem(value: string, key: GeneveProblemKey): GeneveProblem | null {
  if (value === CLAMP_MSS_TO_PMTU) return null;
  return rangeProblem(value, ADJUST_MSS_RANGE, key);
}

function first(...checks: (GeneveProblem | null)[]): GeneveProblem | null {
  return checks.find((c) => c !== null) ?? null;
}

/**
 * A flow label the lab regex takes and iproute2 parses (base 0): `0x` + hex,
 * `0` + octal digits, or decimal with no leading 0. Unprefixed hex (`fffff`)
 * and a leading 0 before a non-octal digit (`089`) pass the regex but fail at
 * apply.
 */
function flowlabelValid(value: string): boolean {
  if (!FLOWLABEL_RE.test(value)) return false;
  let n: number;
  if (value.startsWith("0x")) n = parseInt(value.slice(2), 16);
  else if (/^0[0-7]*$/.test(value)) n = parseInt(value, 8);
  else if (/^[1-9][0-9]*$/.test(value)) n = parseInt(value, 10);
  else return false;
  return n <= FLOWLABEL_MAX;
}

/** An IPv6 `address/prefix` whose host bits are all zero (a network address). */
function ipv6Network(value: string): { prefix: number } | null {
  const slash = value.lastIndexOf("/");
  const ip = value.slice(0, slash);
  if (slash < 0 || !ip.includes(":")) return null;
  const prefix = Number(value.slice(slash + 1));
  const groups = ipv6Groups(ip);
  for (let bit = prefix; bit < 128; bit += 1) {
    if ((groups[Math.floor(bit / 16)] >> (15 - (bit % 16))) & 1) return null;
  }
  return { prefix };
}

/**
 * The IPv6 network addresses each version refuses: 1.4 (`ip-host`) any below
 * /127; 1.5 takes those but fails at apply on a /127 network.
 */
function ipv6NetworkRefused(value: string, caps: Caps): boolean {
  const net = ipv6Network(value);
  if (!net) return false;
  return geneveSupports(caps, "address_ipv6_network") ? net.prefix === 127 : net.prefix < 127;
}

/** The device state a save is checked against, beyond the interface itself. */
export interface GeneveSaveContext {
  /** The other configured GENEVE interfaces (all of them on create). */
  others?: GeneveInterface[];
  /** True when the interface is a member of a bridge (false on create). */
  bridgeMember?: boolean;
}

/**
 * An MTU below the IPv6 minimum commits only with IPv6 off: no default
 * link-local, and no IPv6 address, EUI-64 prefix or SLAAC.
 */
function mtuIpv6Problem(n: GeneveForm): GeneveProblem | null {
  if (!n.mtu || Number(n.mtu) >= IPV6_MIN_MTU) return null;
  const ipv6On =
    !n.ipv6_address_no_default_link_local ||
    n.addresses.some((a) => a.includes(":")) ||
    n.ipv6_address_eui64.length > 0 ||
    n.ipv6_address_autoconf;
  return ipv6On ? problem("mtuNeedsIpv6Off", { min: IPV6_MIN_MTU }) : null;
}

/** The first reason the lab would reject this save, or null. */
export function geneveProblem(
  original: GeneveInterface | null,
  form: GeneveForm,
  caps: Caps,
  ctx: GeneveSaveContext = {},
): GeneveProblem | null {
  const n = normalize(form, caps);
  // A value already stored was committed on this device; only added values
  // get the checks one version's validator is stricter about.
  const stored = original ? normalize(geneveForm(original), caps) : null;
  const added = (value: string, before: string[] | undefined) => !before?.includes(value);
  const ownName = original ? original.name : n.name;

  // General
  if (!original) {
    if (!n.name) return problem("nameRequired");
    if (!INTERFACE_NAME_RE.test(n.name)) return problem("namePattern");
    if ((ctx.others ?? []).some((o) => o.name === n.name)) return problem("nameExists", { name: n.name });
  }
  if (n.description.length > DESCRIPTION_MAX) return problem("descriptionTooLong", { max: DESCRIPTION_MAX });
  if (!n.remote) return problem("remoteRequired");
  if (!isIPAddressLeaf(n.remote)) return problem("remoteInvalid", { value: n.remote });
  if (!n.vni) return problem("vniRequired");
  const general = first(
    rangeProblem(n.vni, VNI_RANGE, "vniRange"),
    rangeProblem(n.port, PORT_RANGE, "portRange"),
    rangeProblem(n.mtu, MTU_RANGE, "mtuRange"),
  );
  if (general) return general;
  if (n.mac && !MAC_RE.test(n.mac)) return problem("macInvalid");
  if (ctx.bridgeMember && n.vrf) return problem("bridgeMemberVrf");

  // Addresses
  for (const value of n.addresses) {
    if (added(value, stored?.addresses) && (!isInterfaceAddress(value) || ipv6NetworkRefused(value, caps))) {
      return problem("addressInvalid", { value });
    }
  }
  if (ctx.bridgeMember && n.addresses.length > 0) return problem("bridgeMemberAddress");
  for (const value of n.ipv6_address_eui64) {
    if (added(value, stored?.ipv6_address_eui64) && !isEui64Prefix(value)) return problem("eui64Invalid", { value });
  }
  if (n.ipv6_address_interface_identifier && !INTERFACE_IDENTIFIER_RE.test(n.ipv6_address_interface_identifier)) {
    return problem("interfaceIdentifierInvalid");
  }
  const mtu = mtuIpv6Problem(n);
  if (mtu) return mtu;

  // IP / IPv6
  const ip = first(
    adjustMssProblem(n.ip_adjust_mss, "ipAdjustMssRange"),
    rangeProblem(n.ip_arp_cache_timeout, ARP_CACHE_TIMEOUT_RANGE, "arpCacheTimeoutRange"),
    adjustMssProblem(n.ipv6_adjust_mss, "ipv6AdjustMssRange"),
    rangeProblem(n.ipv6_base_reachable_time, BASE_REACHABLE_TIME_RANGE, "baseReachableTimeRange"),
    rangeProblem(n.ipv6_dup_addr_detect_transmits, DAD_TRANSMITS_RANGE, "dadTransmitsRange"),
  );
  if (ip) return ip;

  // Advanced: tunnel parameters
  const params = first(
    rangeProblem(n.parameters_ip_tos, TOS_RANGE, "tosRange"),
    rangeProblem(n.parameters_ip_ttl, TTL_RANGE, "ttlRange"),
  );
  if (params) return params;
  if (n.parameters_ipv6_flowlabel) {
    if (!flowlabelValid(n.parameters_ipv6_flowlabel)) {
      return problem("flowlabelInvalid", { max: `0x${FLOWLABEL_MAX.toString(16)}` });
    }
    if (!n.remote.includes(":")) return problem("flowlabelNeedsIpv6Remote");
  }
  if (n.parameters_ip_innerproto && n.ipv6_address_no_default_link_local) return problem("innerprotoWithNoLinkLocal");

  // Advanced: mirror / redirect
  if (n.mirror_ingress === ownName || n.mirror_egress === ownName) return problem("mirrorSelf");
  if ((n.mirror_ingress || n.mirror_egress) && n.redirect) return problem("mirrorWithRedirect");
  return null;
}
