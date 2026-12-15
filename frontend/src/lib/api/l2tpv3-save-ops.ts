/**
 * Batch ops and save checks for the L2TPv3 interface screen. The create and
 * edit dialogs share one form; a create diffs it against nothing, an edit
 * against the loaded interface. A changed leaf is set, a cleared leaf is
 * deleted, an untouched leaf emits nothing. `multi:` leaves (address, ipv6
 * address eui64) are diffed by value. The save check and the emit read every
 * value through the same normalizer.
 *
 * The router binds the interface from the request; every op takes at most one
 * extra argument, sent as `value`.
 */
import type { L2TPv3BatchOperation, L2TPv3Capabilities, L2TPv3Interface } from "./l2tpv3";
import { isIPAddressLeaf } from "./ip-address-leaf";
import { ipv6Groups, ipv6Network, isInterfaceAddress } from "../validators/interface-address";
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

export const MTU_RANGE = { min: 68, max: 16000 } satisfies NumericRange;
/** Below this MTU the device rejects the interface unless IPv6 is off on it. */
export const IPV6_MIN_MTU = 1280;
/** tunnel-id, peer-tunnel-id, session-id and peer-session-id. */
export const ID_RANGE = { min: 1, max: 429496729 } satisfies NumericRange;
export const PORT_RANGE = { min: 1, max: 65535 } satisfies NumericRange;
export const ARP_CACHE_TIMEOUT_RANGE = { min: 1, max: 86400 } satisfies NumericRange;
export const ADJUST_MSS_RANGE = { min: 536, max: 65535 } satisfies NumericRange;
export const BASE_REACHABLE_TIME_RANGE = { min: 1, max: 86400 } satisfies NumericRange;
export const DAD_TRANSMITS_RANGE: NumericRange = { min: 0 };
export const DESCRIPTION_MAX = 255;

/** The `adjust-mss` keyword beside a number. */
export const CLAMP_MSS_TO_PMTU = "clamp-mss-to-pmtu";

/** The encapsulation that binds a UDP socket to the source address and port. */
const UDP_ENCAPSULATION = "udp";

const INTERFACE_NAME_RE = /^l2tpeth[0-9]+$/;
const INTERFACE_IDENTIFIER_RE = /^::[0-9A-Fa-f]{1,4}(:[0-9A-Fa-f]{1,4}){0,3}$/;

// ============================================================================
// Capabilities
// ============================================================================

type Caps = L2TPv3Capabilities | null | undefined;

/**
 * Version-dependent flags: a leaf only 1.5 has, and whether `address` takes an
 * IPv6 network address (all-zero host bits), which 1.4 refuses.
 */
export type L2TPv3VersionedFeature = "ipv6_address_interface_identifier" | "address_ipv6_network";

export function l2tpv3Supports(caps: Caps, flag: L2TPv3VersionedFeature): boolean {
  return caps?.features?.[flag]?.supported === true;
}

/** An enumerated leaf's values on this device (empty until capabilities load). */
export function l2tpv3Values(caps: Caps, leaf: keyof L2TPv3Capabilities["values"]): string[] {
  return caps?.values?.[leaf] || [];
}

/** The value the device uses while the leaf is unset (empty until capabilities load). */
export function l2tpv3Default(caps: Caps, leaf: keyof L2TPv3Capabilities["defaults"]): string {
  return caps?.defaults?.[leaf] || "";
}

// ============================================================================
// Form (what the dialog edits)
// ============================================================================

export interface L2TPv3Form {
  name: string;
  description: string;
  remote: string;
  source_address: string;
  tunnel_id: string;
  peer_tunnel_id: string;
  session_id: string;
  peer_session_id: string;
  encapsulation: string;
  destination_port: string;
  source_port: string;
  mtu: string;
  vrf: string;
  disable: boolean;
  addresses: string[];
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
  // Mirror
  mirror_ingress: string;
  mirror_egress: string;
}

/** First `l2tpethN` that no configured interface uses. */
export function nextL2tpv3Name(existingNames: string[]): string {
  let n = 0;
  while (existingNames.includes(`l2tpeth${n}`)) n += 1;
  return `l2tpeth${n}`;
}

const s = (value: string | null | undefined): string => value ?? "";

/** The dialog's starting form: the loaded interface, or a new one. */
export function l2tpv3Form(existing: L2TPv3Interface | null, existingNames: string[] = []): L2TPv3Form {
  return {
    name: existing ? existing.name : nextL2tpv3Name(existingNames),
    description: s(existing?.description),
    remote: s(existing?.remote),
    source_address: s(existing?.source_address),
    tunnel_id: s(existing?.tunnel_id),
    peer_tunnel_id: s(existing?.peer_tunnel_id),
    session_id: s(existing?.session_id),
    peer_session_id: s(existing?.peer_session_id),
    encapsulation: s(existing?.encapsulation),
    destination_port: s(existing?.destination_port),
    source_port: s(existing?.source_port),
    mtu: s(existing?.mtu),
    vrf: s(existing?.vrf),
    disable: existing?.disable ?? false,
    addresses: [...(existing?.addresses ?? [])],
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
  };
}

/** Text typed into a list's add box but never added; merged into the list on save. */
export interface L2TPv3Drafts {
  addresses: string;
  ipv6_address_eui64: string;
}

export const NO_DRAFTS: L2TPv3Drafts = { addresses: "", ipv6_address_eui64: "" };

/** The form with each pending add-box text appended to its list. */
export function withDrafts(form: L2TPv3Form, drafts: L2TPv3Drafts): L2TPv3Form {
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

function normalize(f: L2TPv3Form, caps: Caps): L2TPv3Form {
  return {
    ...f,
    name: text(f.name),
    description: text(f.description),
    remote: text(f.remote),
    source_address: text(f.source_address),
    tunnel_id: text(f.tunnel_id),
    peer_tunnel_id: text(f.peer_tunnel_id),
    session_id: text(f.session_id),
    peer_session_id: text(f.peer_session_id),
    encapsulation: text(f.encapsulation),
    destination_port: text(f.destination_port),
    source_port: text(f.source_port),
    mtu: text(f.mtu),
    vrf: text(f.vrf),
    addresses: list(f.addresses),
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
    ipv6_address_interface_identifier: l2tpv3Supports(caps, "ipv6_address_interface_identifier")
      ? text(f.ipv6_address_interface_identifier)
      : "",
    mirror_ingress: text(f.mirror_ingress),
    mirror_egress: text(f.mirror_egress),
  };
}

// ============================================================================
// Emit helpers
// ============================================================================

/** One op; `value` is the one extra argument (none for a name-only op). */
function op(name: string, value?: string): L2TPv3BatchOperation {
  return value === undefined ? { op: name } : { op: name, value };
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(ops: L2TPv3BatchOperation[], setOp: string, deleteOp: string, before: string, after: string): void {
  if (before === after) return;
  ops.push(after ? op(setOp, after) : op(deleteOp));
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: L2TPv3BatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before !== after) ops.push(op(after ? setOp : deleteOp));
}

/**
 * `multi:` leaf diffed by value: removed values deleted, added ones set. The
 * builder has no bulk delete, so an emptied list deletes each value.
 */
function multi(ops: L2TPv3BatchOperation[], setOp: string, deleteOp: string, before: string[], after: string[]): void {
  for (const v of before) if (!after.includes(v)) ops.push(op(deleteOp, v));
  for (const v of after) if (!before.includes(v)) ops.push(op(setOp, v));
}

/**
 * The six tunnel leaves are required: deleting any of them fails the commit,
 * so they are only ever set (the save check keeps them filled) and their
 * delete ops are never sent.
 */
function required(ops: L2TPv3BatchOperation[], setOp: string, before: string, after: string): void {
  if (after && before !== after) ops.push(op(setOp, after));
}

/** Diff the mirror leaves. */
function mirrorOps(ops: L2TPv3BatchOperation[], before: L2TPv3Form, after: L2TPv3Form): void {
  const leavesBefore = Boolean(before.mirror_ingress || before.mirror_egress);
  const leavesAfter = Boolean(after.mirror_ingress || after.mirror_egress);
  // Deleting both leaves leaves a bare `mirror {}` behind, so a mirror that
  // ends empty is removed as one node.
  if (leavesBefore && !leavesAfter) {
    ops.push(op("delete_mirror"));
    return;
  }
  leaf(ops, "set_mirror_ingress", "delete_mirror_ingress", before.mirror_ingress, after.mirror_ingress);
  leaf(ops, "set_mirror_egress", "delete_mirror_egress", before.mirror_egress, after.mirror_egress);
}

/**
 * The tunnel leaves. The device cannot change `tunnel-id` or `session-id` of
 * an existing interface (the apply fails), so those two are sent on create only.
 */
function tunnelOps(ops: L2TPv3BatchOperation[], b: L2TPv3Form, a: L2TPv3Form, create: boolean): void {
  required(ops, "set_source_address", b.source_address, a.source_address);
  required(ops, "set_remote", b.remote, a.remote);
  if (create) required(ops, "set_tunnel_id", b.tunnel_id, a.tunnel_id);
  required(ops, "set_peer_tunnel_id", b.peer_tunnel_id, a.peer_tunnel_id);
  if (create) required(ops, "set_session_id", b.session_id, a.session_id);
  required(ops, "set_peer_session_id", b.peer_session_id, a.peer_session_id);
  leaf(ops, "set_encapsulation", "delete_encapsulation", b.encapsulation, a.encapsulation);
  leaf(ops, "set_destination_port", "delete_destination_port", b.destination_port, a.destination_port);
  leaf(ops, "set_source_port", "delete_source_port", b.source_port, a.source_port);
}

function ipOps(ops: L2TPv3BatchOperation[], b: L2TPv3Form, a: L2TPv3Form): void {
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

function ipv6Ops(ops: L2TPv3BatchOperation[], b: L2TPv3Form, a: L2TPv3Form): void {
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

function diffOps(before: L2TPv3Form, after: L2TPv3Form, create: boolean): L2TPv3BatchOperation[] {
  const ops: L2TPv3BatchOperation[] = [];
  tunnelOps(ops, before, after, create);
  leaf(ops, "set_interface_description", "delete_interface_description", before.description, after.description);
  multi(ops, "set_interface_address", "delete_interface_address", before.addresses, after.addresses);
  leaf(ops, "set_interface_mtu", "delete_interface_mtu", before.mtu, after.mtu);
  leaf(ops, "set_interface_vrf", "delete_interface_vrf", before.vrf, after.vrf);
  flag(ops, "set_interface_disable", "delete_interface_disable", before.disable, after.disable);
  ipOps(ops, before, after);
  ipv6Ops(ops, before, after);
  mirrorOps(ops, before, after);
  return ops;
}

/** Ops that create the interface from the form. Run `l2tpv3Problem` first. */
export function l2tpv3CreateOps(form: L2TPv3Form, caps: Caps): L2TPv3BatchOperation[] {
  return diffOps(normalize(l2tpv3Form(null), caps), normalize(form, caps), true);
}

/** Ops that turn the loaded interface into the form. Run `l2tpv3Problem` first. */
export function l2tpv3UpdateOps(original: L2TPv3Interface, form: L2TPv3Form, caps: Caps): L2TPv3BatchOperation[] {
  return diffOps(normalize(l2tpv3Form(original), caps), normalize(form, caps), false);
}

export function l2tpv3DeleteOps(): L2TPv3BatchOperation[] {
  return [op("delete_interface")];
}

// ============================================================================
// Save checks
// ============================================================================

export type L2TPv3ProblemKey =
  | "nameRequired"
  | "namePattern"
  | "nameExists"
  | "descriptionTooLong"
  | "remoteRequired"
  | "remoteInvalid"
  | "sourceAddressRequired"
  | "sourceAddressInvalid"
  | "addressFamilyMixed"
  | "tunnelIdRequired"
  | "tunnelIdRange"
  | "tunnelIdInUse"
  | "peerTunnelIdRequired"
  | "peerTunnelIdRange"
  | "sessionIdRequired"
  | "sessionIdRange"
  | "peerSessionIdRequired"
  | "peerSessionIdRange"
  | "destinationPortRange"
  | "sourcePortRange"
  | "sourceEndpointInUse"
  | "mtuRange"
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
  | "mirrorSelf";

export interface L2TPv3Problem {
  key: L2TPv3ProblemKey;
  values?: Record<string, string | number>;
}

function problem(key: L2TPv3ProblemKey, values?: Record<string, string | number>): L2TPv3Problem {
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
function rangeProblem(value: string, range: NumericRange, key: L2TPv3ProblemKey): L2TPv3Problem | null {
  return value && !inRange(value, range) ? problem(key, bounds(range)) : null;
}

/** A required id leaf: filled and in ID_RANGE. */
function idProblem(value: string, requiredKey: L2TPv3ProblemKey, rangeKey: L2TPv3ProblemKey): L2TPv3Problem | null {
  return value ? rangeProblem(value, ID_RANGE, rangeKey) : problem(requiredKey);
}

function adjustMssProblem(value: string, key: L2TPv3ProblemKey): L2TPv3Problem | null {
  if (value === CLAMP_MSS_TO_PMTU) return null;
  return rangeProblem(value, ADJUST_MSS_RANGE, key);
}

function first(...checks: (L2TPv3Problem | null)[]): L2TPv3Problem | null {
  return checks.find((c) => c !== null) ?? null;
}

/**
 * An IPv6 network address (all-zero host bits) below /127, which 1.4 refuses.
 * An all-zero-host /127 commits on both versions.
 */
function isIpv6Network(value: string): boolean {
  const net = ipv6Network(value);
  return net !== null && net.prefix < 127;
}

/** One spelling per address, so `2001:DB8::1` and `2001:db8:0::1` compare equal. */
function addressKey(address: string): string {
  if (!address.includes(":") || !isIPAddressLeaf(address)) return address.toLowerCase();
  return ipv6Groups(address).map((g) => g.toString(16)).join(":");
}

/** The leaves that decide which local UDP socket an interface binds. */
interface SourceEndpoint {
  source_address: string | null;
  source_port: string | null;
  encapsulation: string | null;
}

/**
 * The local UDP socket the interface binds (source address and effective
 * source port), or null when it binds none: `encapsulation ip`, or the device
 * defaults are not loaded yet.
 */
function udpEndpoint(i: SourceEndpoint, caps: Caps): string | null {
  const encapsulation = text(i.encapsulation) || l2tpv3Default(caps, "encapsulation");
  const address = text(i.source_address);
  if (encapsulation !== UDP_ENCAPSULATION || !address) return null;
  const port = text(i.source_port) || l2tpv3Default(caps, "source_port");
  if (!port) return null;
  return `${addressKey(address)} ${Number(port)}`;
}

/** The device state a save is checked against, beyond the interface itself. */
export interface L2TPv3SaveContext {
  /** The other configured L2TPv3 interfaces (all of them on create). */
  others?: L2TPv3Interface[];
  /** True when the interface is a member of a bridge (false on create). */
  bridgeMember?: boolean;
}

/**
 * An MTU below the IPv6 minimum commits only with IPv6 off: no default
 * link-local, and no IPv6 address, EUI-64 prefix, SLAAC or interface identifier.
 */
function mtuIpv6Problem(n: L2TPv3Form): L2TPv3Problem | null {
  if (!n.mtu || Number(n.mtu) >= IPV6_MIN_MTU) return null;
  const ipv6On =
    !n.ipv6_address_no_default_link_local ||
    n.addresses.some((a) => a.includes(":")) ||
    n.ipv6_address_eui64.length > 0 ||
    n.ipv6_address_autoconf ||
    Boolean(n.ipv6_address_interface_identifier);
  return ipv6On ? problem("mtuNeedsIpv6Off", { min: IPV6_MIN_MTU }) : null;
}

/** The tunnel endpoints and ids: all six are required. */
function tunnelProblem(
  n: L2TPv3Form,
  stored: L2TPv3Form | null,
  caps: Caps,
  others: L2TPv3Interface[],
): L2TPv3Problem | null {
  if (!n.remote) return problem("remoteRequired");
  if (!isIPAddressLeaf(n.remote)) return problem("remoteInvalid", { value: n.remote });
  if (!n.source_address) return problem("sourceAddressRequired");
  if (!isIPAddressLeaf(n.source_address)) return problem("sourceAddressInvalid", { value: n.source_address });
  // The tunnel is one family: an IPv4 source with an IPv6 remote fails at apply.
  if (n.source_address.includes(":") !== n.remote.includes(":")) return problem("addressFamilyMixed");
  // tunnel-id and session-id cannot change after create, so an edit neither checks nor sends them.
  if (!stored) {
    const ids = first(
      idProblem(n.tunnel_id, "tunnelIdRequired", "tunnelIdRange"),
      idProblem(n.session_id, "sessionIdRequired", "sessionIdRange"),
    );
    if (ids) return ids;
    // A second interface on the same tunnel-id shares the first one's kernel
    // tunnel, and deleting either tears down the other.
    const sameTunnel = others.find((o) => text(o.tunnel_id) && Number(o.tunnel_id) === Number(n.tunnel_id));
    if (sameTunnel) return problem("tunnelIdInUse", { id: n.tunnel_id, name: sameTunnel.name });
  }
  const rest = first(
    idProblem(n.peer_tunnel_id, "peerTunnelIdRequired", "peerTunnelIdRange"),
    idProblem(n.peer_session_id, "peerSessionIdRequired", "peerSessionIdRange"),
    rangeProblem(n.destination_port, PORT_RANGE, "destinationPortRange"),
    rangeProblem(n.source_port, PORT_RANGE, "sourcePortRange"),
  );
  if (rest) return rest;
  // Two UDP interfaces cannot bind the same source address and port. A clash
  // already stored does not block an edit that leaves the endpoint alone.
  const endpoint = udpEndpoint(n, caps);
  if (endpoint !== null && !(stored && udpEndpoint(stored, caps) === endpoint)) {
    const clash = others.find((o) => udpEndpoint(o, caps) === endpoint);
    if (clash) {
      return problem("sourceEndpointInUse", {
        address: n.source_address,
        port: n.source_port || l2tpv3Default(caps, "source_port"),
        name: clash.name,
      });
    }
  }
  return null;
}

/** The first reason the lab would reject this save, or null. */
export function l2tpv3Problem(
  original: L2TPv3Interface | null,
  form: L2TPv3Form,
  caps: Caps,
  ctx: L2TPv3SaveContext = {},
): L2TPv3Problem | null {
  const n = normalize(form, caps);
  // A value already stored was committed on this device; only added values
  // get the checks one version's validator is stricter about.
  const stored = original ? normalize(l2tpv3Form(original), caps) : null;
  const added = (value: string, before: string[] | undefined) => !before?.includes(value);
  const ownName = original ? original.name : n.name;
  const others = ctx.others ?? [];

  // General
  if (!original) {
    if (!n.name) return problem("nameRequired");
    if (!INTERFACE_NAME_RE.test(n.name)) return problem("namePattern");
    if (others.some((o) => o.name === n.name)) return problem("nameExists", { name: n.name });
  }
  if (n.description.length > DESCRIPTION_MAX) return problem("descriptionTooLong", { max: DESCRIPTION_MAX });
  const general = first(tunnelProblem(n, stored, caps, others), rangeProblem(n.mtu, MTU_RANGE, "mtuRange"));
  if (general) return general;
  if (ctx.bridgeMember && n.vrf) return problem("bridgeMemberVrf");

  // Addresses
  const refusesIpv6Network = !l2tpv3Supports(caps, "address_ipv6_network");
  for (const value of n.addresses) {
    if (!added(value, stored?.addresses)) continue;
    if (!isInterfaceAddress(value) || (refusesIpv6Network && isIpv6Network(value))) {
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

  // Advanced: mirror
  if (n.mirror_ingress === ownName || n.mirror_egress === ownName) return problem("mirrorSelf");
  return null;
}
