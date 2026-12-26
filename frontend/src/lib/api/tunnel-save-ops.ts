/**
 * Batch ops and save checks for the tunnel interface screen. The create and
 * edit dialogs share one form; a create diffs it against nothing, an edit
 * against the loaded tunnel. A changed leaf is set, a cleared leaf is deleted,
 * an untouched leaf emits nothing. `multi:` leaves (address, ipv6 address
 * eui64) are diffed by value. The save check and the emit read every value
 * through the same normalizer and the same encapsulation rule for hidden
 * leaves (`effectiveForm`).
 *
 * The router binds the interface from the request; every op takes at most one
 * extra argument, sent as `value`. There is no bare-create op: a tunnel
 * without an encapsulation and a source fails verify, so a create always sends
 * the encapsulation, a source and (except for gre) the remote in one batch.
 */
import type { TunnelBatchOperation, TunnelCapabilities, TunnelInterface } from "./tunnel";
import { ipv6NetworkBelowHostRoute, isInterfaceAddress } from "@/lib/validators/interface-address";
import { isEui64Prefix } from "@/lib/validators/eui64-prefix";
import { isIPv4Prefix } from "@/lib/validators/ipv4-prefix";
import { inRange, type NumberRange } from "@/lib/validators/number-range";
import { IPV6_MIN_MTU, mtuBelowIpv6Minimum } from "@/lib/validators/ipv6-min-mtu";
import { adjustMssProblem } from "@/lib/validators/adjust-mss";
import { utf8Length } from "@/lib/validators/utf8-length";
import { FLOWLABEL_INHERIT, isFlowlabel } from "@/lib/validators/flowlabel";
import { withPendingValue } from "../multi-value-pending";
import { DAD_TRANSMITS_RANGE } from "@/lib/validators/ipv6-dad";
import { canonicalPrefix, isIPAddress } from "@/lib/validators/ip-address";
import { isIPv6Prefix } from "@/lib/validators/ipv6-prefix";

// ============================================================================
// Lab bounds (node.def val_help on 1.4 and 1.5)
// ============================================================================

export const MTU_RANGE: NumberRange = { min: 68, max: 16000 };
export const ARP_CACHE_TIMEOUT_RANGE: NumberRange = { min: 1, max: 86400 };
export const BASE_REACHABLE_TIME_RANGE: NumberRange = { min: 1, max: 86400 };
export const TOS_RANGE: NumberRange = { min: 0, max: 99 };
export const TTL_RANGE: NumberRange = { min: 0, max: 255 };
export const KEY_RANGE: NumberRange = { min: 0, max: 4294967295 };
export const ENCAPLIMIT_RANGE: NumberRange = { min: 0, max: 255 };
export const HOPLIMIT_RANGE: NumberRange = { min: 0, max: 255 };
export const ERSPAN_INDEX_RANGE: NumberRange = { min: 0, max: 63 };
/** `val_help` says 0-1048575, but 64 and above fail at apply on both labs (`erspan_hwid`). */
export const ERSPAN_HW_ID_RANGE: NumberRange = { min: 0, max: 63 };
/** `description` is `.{0,255}`, counted in UTF-8 bytes. */
export const DESCRIPTION_MAX = 255;

/** The `parameters ipv6 encaplimit` keyword beside a number. */
export const ENCAPLIMIT_NONE = "none";
/** `no-pmtu-discovery` commits only with this TTL set explicitly. */
export const NO_PMTU_DISCOVERY_TTL = "0";

const INTERFACE_NAME_RE = /^tun[0-9]+$/;
/** The lab `parameters ipv6 tclass` regex (`inherit` and `0x100` are refused). */
const TCLASS_RE = /^(0x)?0?[0-9A-Fa-f]{1,2}$/;
/** The hex bounds the flow label and traffic class messages name. */
export const FLOWLABEL_BOUNDS = { min: "0x0", max: "0xfffff" };
export const TCLASS_BOUNDS = { min: "0x0", max: "0xff" };

// ============================================================================
// Encapsulation rules (lab-proven on 1.4 and 1.5)
// ============================================================================

/** Encapsulations whose source address and remote are IPv6; every other one takes IPv4. */
const IPV6_ENCAPSULATIONS = ["ipip6", "ip6ip6", "ip6gre", "ip6gretap", "ip6erspan"];
/** Encapsulations that commit without a remote. */
const REMOTE_OPTIONAL = ["gre"];
/** Encapsulations that reject `source-interface`. */
const NO_SOURCE_INTERFACE = ["sit", "gretap", "ip6gretap"];
/** Encapsulations that reject `parameters ip key`. */
const NO_KEY = ["ipip", "sit"];
/** Encapsulations that require `parameters ip key`. */
const ERSPAN_ENCAPSULATIONS = ["erspan", "ip6erspan"];
/** Encapsulations `parameters ip no-pmtu-discovery` commits on. */
const NO_PMTU_DISCOVERY = ["gre", "gretap", "erspan", "ipip", "sit"];
/** The one encapsulation `parameters ip ignore-df` commits on. */
const IGNORE_DF = ["gretap"];
/** The one encapsulation the 6rd prefixes act on. */
const SIXRD = ["sit"];
/** The GRE family: two of them collide at verify (see `tunnelCollision`). */
const GRE_FAMILY = ["gre", "gretap"];
/** The kernel link kind of each encapsulation outside the GRE family. */
const KERNEL_KIND: Record<string, string> = {
  ipip: "ipip",
  sit: "sit",
  ip6ip6: "ip6tnl",
  ipip6: "ip6tnl",
  ip6gre: "ip6gre",
  ip6gretap: "ip6gretap",
  erspan: "erspan",
  ip6erspan: "ip6erspan",
};

/** Which encapsulation-dependent controls the screen shows: the ones that commit and act. */
export interface TunnelControls {
  sourceInterface: boolean;
  key: boolean;
  noPmtuDiscovery: boolean;
  ignoreDf: boolean;
  erspan: boolean;
  ipv6Parameters: boolean;
  sixrd: boolean;
}

/** The controls an encapsulation shows (none while it is unset). */
export function tunnelControls(encapsulation: string): TunnelControls {
  const e = encapsulation.trim();
  const on = (list: string[]) => e !== "" && list.includes(e);
  return {
    sourceInterface: e !== "" && !NO_SOURCE_INTERFACE.includes(e),
    key: e !== "" && !NO_KEY.includes(e),
    noPmtuDiscovery: on(NO_PMTU_DISCOVERY),
    ignoreDf: on(IGNORE_DF),
    erspan: on(ERSPAN_ENCAPSULATIONS),
    ipv6Parameters: on(IPV6_ENCAPSULATIONS),
    sixrd: on(SIXRD),
  };
}

/** True when the encapsulation's endpoints (source address, remote) are IPv6. */
export function tunnelIpv6Endpoints(encapsulation: string): boolean {
  return IPV6_ENCAPSULATIONS.includes(encapsulation.trim());
}

/** True when the encapsulation commits without a remote. */
export function tunnelRemoteOptional(encapsulation: string): boolean {
  return REMOTE_OPTIONAL.includes(encapsulation.trim());
}

// ============================================================================
// Capabilities
// ============================================================================

type Caps = TunnelCapabilities | null | undefined;

/** Whether `address` takes an IPv6 network address (all-zero host bits), which 1.4 refuses. */
export type TunnelVersionedFeature = "address_ipv6_network";

export function tunnelSupports(caps: Caps, flag: TunnelVersionedFeature): boolean {
  return caps?.features?.[flag]?.supported === true;
}

/** An enumerated leaf's values on this device (empty until capabilities load). */
export function tunnelValues(caps: Caps, leaf: keyof TunnelCapabilities["values"]): string[] {
  return caps?.values?.[leaf] || [];
}

/** The value the device uses while the leaf is unset (empty until capabilities load). */
export function tunnelDefault(caps: Caps, leaf: keyof TunnelCapabilities["defaults"]): string {
  return caps?.defaults?.[leaf] || "";
}

// ============================================================================
// Form (what the dialog edits)
// ============================================================================

export interface TunnelForm {
  name: string;
  encapsulation: string;
  source_address: string;
  source_interface: string;
  remote: string;
  description: string;
  mtu: string;
  vrf: string;
  disable: boolean;
  disable_link_detect: boolean;
  enable_multicast: boolean;
  addresses: string[];
  // Tunnel parameters
  parameters_ip_tos: string;
  parameters_ip_ttl: string;
  parameters_ip_key: string;
  parameters_ip_no_pmtu_discovery: boolean;
  parameters_ip_ignore_df: boolean;
  parameters_ipv6_encaplimit: string;
  parameters_ipv6_flowlabel: string;
  parameters_ipv6_hoplimit: string;
  parameters_ipv6_tclass: string;
  parameters_erspan_version: string;
  parameters_erspan_direction: string;
  parameters_erspan_hw_id: string;
  parameters_erspan_index: string;
  sixrd_prefix: string;
  sixrd_relay_prefix: string;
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
  // Mirror / redirect
  mirror_ingress: string;
  mirror_egress: string;
  redirect: string;
}

/** First `tunN` that no configured tunnel uses. */
export function nextTunnelName(existingNames: string[]): string {
  let n = 0;
  while (existingNames.includes(`tun${n}`)) n += 1;
  return `tun${n}`;
}

const s = (value: string | null | undefined): string => value ?? "";

/** The dialog's starting form: the loaded tunnel, or a new one. */
export function tunnelForm(existing: TunnelInterface | null, existingNames: string[] = []): TunnelForm {
  return {
    name: existing ? existing.name : nextTunnelName(existingNames),
    encapsulation: s(existing?.encapsulation),
    source_address: s(existing?.source_address),
    source_interface: s(existing?.source_interface),
    remote: s(existing?.remote),
    description: s(existing?.description),
    mtu: s(existing?.mtu),
    vrf: s(existing?.vrf),
    disable: existing?.disable ?? false,
    disable_link_detect: existing?.disable_link_detect ?? false,
    enable_multicast: existing?.enable_multicast ?? false,
    addresses: [...(existing?.addresses ?? [])],
    parameters_ip_tos: s(existing?.parameters_ip_tos),
    parameters_ip_ttl: s(existing?.parameters_ip_ttl),
    parameters_ip_key: s(existing?.parameters_ip_key),
    parameters_ip_no_pmtu_discovery: existing?.parameters_ip_no_pmtu_discovery ?? false,
    parameters_ip_ignore_df: existing?.parameters_ip_ignore_df ?? false,
    parameters_ipv6_encaplimit: s(existing?.parameters_ipv6_encaplimit),
    parameters_ipv6_flowlabel: s(existing?.parameters_ipv6_flowlabel),
    parameters_ipv6_hoplimit: s(existing?.parameters_ipv6_hoplimit),
    parameters_ipv6_tclass: s(existing?.parameters_ipv6_tclass),
    parameters_erspan_version: s(existing?.parameters_erspan_version),
    parameters_erspan_direction: s(existing?.parameters_erspan_direction),
    parameters_erspan_hw_id: s(existing?.parameters_erspan_hw_id),
    parameters_erspan_index: s(existing?.parameters_erspan_index),
    sixrd_prefix: s(existing?.sixrd_prefix),
    sixrd_relay_prefix: s(existing?.sixrd_relay_prefix),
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
    mirror_ingress: s(existing?.mirror_ingress),
    mirror_egress: s(existing?.mirror_egress),
    redirect: s(existing?.redirect),
  };
}

/** Text typed into a list's add box but never added; merged into the list on save. */
export interface TunnelDrafts {
  addresses: string;
  ipv6_address_eui64: string;
}

export const NO_DRAFTS: TunnelDrafts = { addresses: "", ipv6_address_eui64: "" };

/** The form with each pending add-box text merged into its list. */
export function withDrafts(form: TunnelForm, drafts: TunnelDrafts): TunnelForm {
  return {
    ...form,
    addresses: withPendingValue(form.addresses, drafts.addresses, valueKey),
    ipv6_address_eui64: withPendingValue(form.ipv6_address_eui64, drafts.ipv6_address_eui64, valueKey),
  };
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/**
 * Compare key of an address or prefix: IPv6 lowercased and expanded, so
 * `2001:DB8::1/64` and `2001:db8:0::1/64` are one value. Ops carry the typed
 * or the loaded text, so a delete names the node as the device stored it.
 */
export const valueKey = (value: string): string => canonicalPrefix(value);

/** Trimmed, non-empty list, de-duplicated by `valueKey` (the first spelling wins), in input order. */
function list(values: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const v = text(value);
    if (!v || seen.has(valueKey(v))) continue;
    seen.add(valueKey(v));
    out.push(v);
  }
  return out;
}

/** Every string field trimmed, every list trimmed and de-duplicated. */
function normalize(f: TunnelForm): TunnelForm {
  const out = { ...f } as Record<keyof TunnelForm, unknown>;
  for (const field of Object.keys(f) as (keyof TunnelForm)[]) {
    const value = f[field];
    if (typeof value === "string") out[field] = text(value);
    else if (Array.isArray(value)) out[field] = list(value);
  }
  return out as unknown as TunnelForm;
}

/** The leaves behind each encapsulation-dependent control. */
const CONTROL_FIELDS: [keyof TunnelControls, (keyof TunnelForm)[]][] = [
  ["sourceInterface", ["source_interface"]],
  ["key", ["parameters_ip_key"]],
  ["noPmtuDiscovery", ["parameters_ip_no_pmtu_discovery"]],
  ["ignoreDf", ["parameters_ip_ignore_df"]],
  [
    "erspan",
    ["parameters_erspan_version", "parameters_erspan_direction", "parameters_erspan_hw_id", "parameters_erspan_index"],
  ],
  [
    "ipv6Parameters",
    ["parameters_ipv6_encaplimit", "parameters_ipv6_flowlabel", "parameters_ipv6_hoplimit", "parameters_ipv6_tclass"],
  ],
  ["sixrd", ["sixrd_prefix", "sixrd_relay_prefix"]],
];

/**
 * The normalized form a save sends, after the hidden-leaf rule: a leaf whose
 * control the encapsulation hides (it rejects the leaf, or commits and ignores
 * it) is cleared on a create and when the save switches the encapsulation, so
 * the switch deletes it in the same batch; while the encapsulation stays, a
 * hidden leaf keeps its stored value and emits nothing.
 */
function effectiveForm(stored: TunnelForm | null, form: TunnelForm): TunnelForm {
  const n = normalize(form);
  const shown = tunnelControls(n.encapsulation);
  const switched = !stored || stored.encapsulation !== n.encapsulation;
  const blank = tunnelForm(null);
  const out = { ...n } as Record<keyof TunnelForm, unknown>;
  for (const [control, fields] of CONTROL_FIELDS) {
    if (shown[control]) continue;
    for (const field of fields) out[field] = switched || !stored ? blank[field] : stored[field];
  }
  return out as unknown as TunnelForm;
}

// ============================================================================
// Emit helpers
// ============================================================================

/** One op; `value` is the one extra argument (none for a name-only op). */
function op(name: string, value?: string): TunnelBatchOperation {
  return value === undefined ? { op: name } : { op: name, value };
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(ops: TunnelBatchOperation[], setOp: string, deleteOp: string, before: string, after: string): void {
  if (before === after) return;
  ops.push(after ? op(setOp, after) : op(deleteOp));
}

/** An address or prefix leaf: another spelling of the stored value is the same value. */
function addressLeaf(ops: TunnelBatchOperation[], setOp: string, deleteOp: string, before: string, after: string): void {
  if (valueKey(before) === valueKey(after)) return;
  leaf(ops, setOp, deleteOp, before, after);
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: TunnelBatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before !== after) ops.push(op(after ? setOp : deleteOp));
}

/**
 * `multi:` leaf diffed by compare key: removed values deleted, added ones set.
 * A list the user empties is removed with its node delete (`clearOp`).
 */
function multi(
  ops: TunnelBatchOperation[],
  setOp: string,
  deleteOp: string,
  clearOp: string,
  before: string[],
  after: string[],
): void {
  if (before.length > 0 && after.length === 0) {
    ops.push(op(clearOp));
    return;
  }
  const beforeKeys = new Set(before.map(valueKey));
  const afterKeys = new Set(after.map(valueKey));
  for (const v of before) if (!afterKeys.has(valueKey(v))) ops.push(op(deleteOp, v));
  for (const v of after) if (!beforeKeys.has(valueKey(v))) ops.push(op(setOp, v));
}

/** Diff the mirror leaves; `mirrorNode` is true when the device holds a `mirror` node (maybe bare). */
function mirrorOps(ops: TunnelBatchOperation[], before: TunnelForm, after: TunnelForm, mirrorNode: boolean): void {
  const leavesBefore = Boolean(before.mirror_ingress || before.mirror_egress);
  const leavesAfter = Boolean(after.mirror_ingress || after.mirror_egress);
  // Deleting both leaves leaves a bare `mirror {}` that still blocks redirect,
  // so a mirror that ends empty is removed as one node (before a redirect set).
  if (mirrorNode && !leavesAfter && (leavesBefore || after.redirect)) {
    ops.push(op("delete_mirror"));
    return;
  }
  leaf(ops, "set_mirror_ingress", "delete_mirror_ingress", before.mirror_ingress, after.mirror_ingress);
  leaf(ops, "set_mirror_egress", "delete_mirror_egress", before.mirror_egress, after.mirror_egress);
}

/**
 * The tunnel's own leaves. `encapsulation` is required: it is changed with a
 * set and never deleted (its delete cannot commit).
 */
function tunnelOps(ops: TunnelBatchOperation[], b: TunnelForm, a: TunnelForm): void {
  if (a.encapsulation && a.encapsulation !== b.encapsulation) ops.push(op("set_encapsulation", a.encapsulation));
  addressLeaf(ops, "set_source_address", "delete_source_address", b.source_address, a.source_address);
  leaf(ops, "set_source_interface", "delete_source_interface", b.source_interface, a.source_interface);
  addressLeaf(ops, "set_remote", "delete_remote", b.remote, a.remote);
}

function parameterOps(ops: TunnelBatchOperation[], b: TunnelForm, a: TunnelForm): void {
  leaf(ops, "set_parameters_ip_tos", "delete_parameters_ip_tos", b.parameters_ip_tos, a.parameters_ip_tos);
  leaf(ops, "set_parameters_ip_ttl", "delete_parameters_ip_ttl", b.parameters_ip_ttl, a.parameters_ip_ttl);
  leaf(ops, "set_parameters_ip_key", "delete_parameters_ip_key", b.parameters_ip_key, a.parameters_ip_key);
  flag(ops, "set_parameters_ip_no_pmtu_discovery", "delete_parameters_ip_no_pmtu_discovery",
    b.parameters_ip_no_pmtu_discovery, a.parameters_ip_no_pmtu_discovery);
  flag(ops, "set_parameters_ip_ignore_df", "delete_parameters_ip_ignore_df",
    b.parameters_ip_ignore_df, a.parameters_ip_ignore_df);
  leaf(ops, "set_parameters_ipv6_encaplimit", "delete_parameters_ipv6_encaplimit",
    b.parameters_ipv6_encaplimit, a.parameters_ipv6_encaplimit);
  leaf(ops, "set_parameters_ipv6_flowlabel", "delete_parameters_ipv6_flowlabel",
    b.parameters_ipv6_flowlabel, a.parameters_ipv6_flowlabel);
  leaf(ops, "set_parameters_ipv6_hoplimit", "delete_parameters_ipv6_hoplimit",
    b.parameters_ipv6_hoplimit, a.parameters_ipv6_hoplimit);
  leaf(ops, "set_parameters_ipv6_tclass", "delete_parameters_ipv6_tclass",
    b.parameters_ipv6_tclass, a.parameters_ipv6_tclass);
  leaf(ops, "set_parameters_erspan_version", "delete_parameters_erspan_version",
    b.parameters_erspan_version, a.parameters_erspan_version);
  leaf(ops, "set_parameters_erspan_direction", "delete_parameters_erspan_direction",
    b.parameters_erspan_direction, a.parameters_erspan_direction);
  leaf(ops, "set_parameters_erspan_hw_id", "delete_parameters_erspan_hw_id",
    b.parameters_erspan_hw_id, a.parameters_erspan_hw_id);
  leaf(ops, "set_parameters_erspan_index", "delete_parameters_erspan_index",
    b.parameters_erspan_index, a.parameters_erspan_index);
  addressLeaf(ops, "set_6rd_prefix", "delete_6rd_prefix", b.sixrd_prefix, a.sixrd_prefix);
  addressLeaf(ops, "set_6rd_relay_prefix", "delete_6rd_relay_prefix", b.sixrd_relay_prefix, a.sixrd_relay_prefix);
}

function ipOps(ops: TunnelBatchOperation[], b: TunnelForm, a: TunnelForm): void {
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

function ipv6Ops(ops: TunnelBatchOperation[], b: TunnelForm, a: TunnelForm): void {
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
  multi(ops, "set_ipv6_address_eui64", "delete_ipv6_address_eui64", "delete_ipv6_address_eui64_all",
    b.ipv6_address_eui64, a.ipv6_address_eui64);
  flag(ops, "set_ipv6_address_no_default_link_local", "delete_ipv6_address_no_default_link_local",
    b.ipv6_address_no_default_link_local, a.ipv6_address_no_default_link_local);
}

function diffOps(before: TunnelForm, after: TunnelForm, mirrorNode: boolean): TunnelBatchOperation[] {
  const ops: TunnelBatchOperation[] = [];
  tunnelOps(ops, before, after);
  leaf(ops, "set_interface_description", "delete_interface_description", before.description, after.description);
  multi(ops, "set_interface_address", "delete_interface_address", "delete_interface_addresses", before.addresses, after.addresses);
  leaf(ops, "set_interface_mtu", "delete_interface_mtu", before.mtu, after.mtu);
  leaf(ops, "set_interface_vrf", "delete_interface_vrf", before.vrf, after.vrf);
  flag(ops, "set_interface_disable", "delete_interface_disable", before.disable, after.disable);
  flag(ops, "set_disable_link_detect", "delete_disable_link_detect", before.disable_link_detect, after.disable_link_detect);
  flag(ops, "set_enable_multicast", "delete_enable_multicast", before.enable_multicast, after.enable_multicast);
  parameterOps(ops, before, after);
  ipOps(ops, before, after);
  ipv6Ops(ops, before, after);
  mirrorOps(ops, before, after, mirrorNode);
  leaf(ops, "set_redirect", "delete_redirect", before.redirect, after.redirect);
  return ops;
}

/** Ops that create the tunnel from the form, in one batch. Run `tunnelProblem` first. */
export function tunnelCreateOps(form: TunnelForm): TunnelBatchOperation[] {
  return diffOps(normalize(tunnelForm(null)), effectiveForm(null, form), false);
}

/** Ops that turn the loaded tunnel into the form. Run `tunnelProblem` first. */
export function tunnelUpdateOps(original: TunnelInterface, form: TunnelForm): TunnelBatchOperation[] {
  const stored = normalize(tunnelForm(original));
  return diffOps(stored, effectiveForm(stored, form), original.mirror_configured);
}

export function tunnelDeleteOps(): TunnelBatchOperation[] {
  return [op("delete_interface")];
}

// ============================================================================
// Two tunnels on the same endpoints
// ============================================================================

/** The fields that tell two tunnels apart on the device. */
type Endpoints = Pick<TunnelForm, "encapsulation" | "source_address" | "source_interface" | "remote" | "parameters_ip_key">;

function endpoints(f: TunnelForm): Endpoints {
  return {
    encapsulation: f.encapsulation,
    source_address: valueKey(f.source_address),
    source_interface: f.source_interface,
    remote: valueKey(f.remote),
    parameters_ip_key: f.parameters_ip_key,
  };
}

/**
 * True when the lab refuses a tunnel `ours` beside `theirs` (unset equals unset):
 * - GRE family, at verify: gre and gretap only compare with gre and gretap. With
 *   our key set, the same source address and the same key collide. Without
 *   one, the same remote collides when our source address is set and equal, or
 *   when our source interface and source address both equal theirs.
 * - Every other encapsulation, at apply: the same kernel link kind and the
 *   same source address, source interface, remote and key.
 * Pairs outside these proven cases are left to the device.
 */
function collides(ours: Endpoints, theirs: Endpoints): boolean {
  if (GRE_FAMILY.includes(ours.encapsulation)) {
    if (!GRE_FAMILY.includes(theirs.encapsulation)) return false;
    if (ours.parameters_ip_key) {
      return ours.source_address === theirs.source_address && ours.parameters_ip_key === theirs.parameters_ip_key;
    }
    if (ours.remote !== theirs.remote) return false;
    return (
      (ours.source_address !== "" && ours.source_address === theirs.source_address) ||
      (ours.source_interface === theirs.source_interface && ours.source_address === theirs.source_address)
    );
  }
  const kind = KERNEL_KIND[ours.encapsulation];
  return (
    kind !== undefined &&
    kind === KERNEL_KIND[theirs.encapsulation] &&
    ours.source_address === theirs.source_address &&
    ours.source_interface === theirs.source_interface &&
    ours.remote === theirs.remote &&
    ours.parameters_ip_key === theirs.parameters_ip_key
  );
}

/** The name of another tunnel this one would collide with, or null. */
function collision(n: TunnelForm, others: TunnelInterface[]): string | null {
  const ours = endpoints(n);
  const hit = others.find((o) => collides(ours, endpoints(normalize(tunnelForm(o)))));
  return hit ? hit.name : null;
}

// ============================================================================
// Save checks
// ============================================================================

export type TunnelProblemKey =
  | "nameRequired"
  | "namePattern"
  | "nameExists"
  | "encapsulationRequired"
  | "sourceRequired"
  | "sourceAddressRequired"
  | "sourceAddressInvalid"
  | "remoteRequired"
  | "remoteInvalid"
  | "endpointsInUse"
  | "descriptionTooLong"
  | "mtuRange"
  | "addressInvalid"
  | "eui64Invalid"
  | "mtuNeedsIpv6Off"
  | "tosRange"
  | "ttlRange"
  | "keyRange"
  | "keyRequired"
  | "anySourceNeedsKey"
  | "noPmtuDiscoveryNeedsTtl"
  | "ignoreDfNeedsNoPmtuDiscovery"
  | "encaplimitInvalid"
  | "hoplimitRange"
  | "flowlabelInvalid"
  | "tclassInvalid"
  | "erspanIndexRange"
  | "erspanHwIdRange"
  | "erspanVersion1Fields"
  | "erspanVersion2NeedsDirection"
  | "sixrdPrefixInvalid"
  | "sixrdRelayPrefixInvalid"
  | "ipAdjustMssRange"
  | "arpCacheTimeoutRange"
  | "ipv6AdjustMssRange"
  | "baseReachableTimeRange"
  | "dadTransmitsRange"
  | "mirrorSelf"
  | "mirrorWithRedirect";

export interface TunnelProblem {
  key: TunnelProblemKey;
  values?: Record<string, string | number>;
}

function problem(key: TunnelProblemKey, values?: Record<string, string | number>): TunnelProblem {
  return values ? { key, values } : { key };
}

/** An optional numeric leaf: blank passes, anything else must be digits inside the range. */
function rangeProblem(value: string, range: NumberRange, key: TunnelProblemKey): TunnelProblem | null {
  return inRange(value, range) ? null : problem(key, { min: range.min, max: range.max });
}

/** 1.4 (`ip-host`) refuses an IPv6 network address below /127; 1.5 takes it. */
function ipv6NetworkRefused(value: string, caps: Caps): boolean {
  return !tunnelSupports(caps, "address_ipv6_network") && ipv6NetworkBelowHostRoute(value);
}

/** One IP address of the family the encapsulation's endpoints take. */
function endpointValid(value: string, ipv6: boolean): boolean {
  return isIPAddress(value) && value.includes(":") === ipv6;
}

/** The single-value leaves that hold an address or a prefix. */
const ADDRESS_FIELDS: (keyof TunnelForm)[] = ["source_address", "remote", "sixrd_prefix", "sixrd_relay_prefix"];

/** Equal for the save check: lists compare as sets of compare keys, address leaves by compare key. */
function same(field: keyof TunnelForm, a: TunnelForm[keyof TunnelForm], b: TunnelForm[keyof TunnelForm]): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    const key = (values: string[]) => values.map(valueKey).sort().join("\n");
    return key(a) === key(b);
  }
  if (typeof a === "string" && typeof b === "string" && ADDRESS_FIELDS.includes(field)) return valueKey(a) === valueKey(b);
  return a === b;
}

/** The device state a save is checked against, beyond the tunnel itself. */
export interface TunnelSaveContext {
  /** The other configured tunnels (all of them on create). */
  others?: TunnelInterface[];
}

/**
 * The first reason the lab would reject this save, or null. On an edit each
 * rule runs only when the save changes a field it reads (and an address rule
 * only for added values), so a stored state the device already holds does not
 * block an unrelated edit.
 */
export function tunnelProblem(
  original: TunnelInterface | null,
  form: TunnelForm,
  caps: Caps,
  ctx: TunnelSaveContext = {},
): TunnelProblem | null {
  const stored = original ? normalize(tunnelForm(original)) : null;
  const n = effectiveForm(stored, form);
  const touched = (...fields: (keyof TunnelForm)[]) => !stored || fields.some((f) => !same(f, stored[f], n[f]));
  const added = (value: string, before: string[] | undefined) =>
    !before?.some((b) => valueKey(b) === valueKey(value));
  const first = (...checks: (TunnelProblem | null)[]) => checks.find((c) => c !== null) ?? null;
  const ownName = original ? original.name : n.name;
  const shown = tunnelControls(n.encapsulation);
  const ipv6 = tunnelIpv6Endpoints(n.encapsulation);
  const family = ipv6 ? "IPv6" : "IPv4";

  // General: name, encapsulation and endpoints
  if (!original) {
    if (!n.name) return problem("nameRequired");
    if (!INTERFACE_NAME_RE.test(n.name)) return problem("namePattern");
    if ((ctx.others ?? []).some((o) => o.name === n.name)) return problem("nameExists", { name: n.name });
  }
  if (!n.encapsulation) return problem("encapsulationRequired");
  if (touched("encapsulation", "source_address", "source_interface") && !n.source_address && !n.source_interface) {
    // sit, gretap and ip6gretap take no source interface, so only the address is offered.
    return problem(shown.sourceInterface ? "sourceRequired" : "sourceAddressRequired");
  }
  if (touched("encapsulation", "source_address") && n.source_address && !endpointValid(n.source_address, ipv6)) {
    return problem("sourceAddressInvalid", { encapsulation: n.encapsulation, family });
  }
  if (touched("encapsulation", "remote")) {
    if (!n.remote && !tunnelRemoteOptional(n.encapsulation)) {
      return problem("remoteRequired", { encapsulation: n.encapsulation });
    }
    if (n.remote && !endpointValid(n.remote, ipv6)) {
      return problem("remoteInvalid", { encapsulation: n.encapsulation, family });
    }
  }
  if (touched("description") && utf8Length(n.description) > DESCRIPTION_MAX) {
    return problem("descriptionTooLong", { max: DESCRIPTION_MAX });
  }
  if (touched("mtu")) {
    const mtu = rangeProblem(n.mtu, MTU_RANGE, "mtuRange");
    if (mtu) return mtu;
  }

  // Addresses
  for (const value of n.addresses) {
    if (added(value, stored?.addresses) && (!isInterfaceAddress(value) || ipv6NetworkRefused(value, caps))) {
      return problem("addressInvalid", { value });
    }
  }
  for (const value of n.ipv6_address_eui64) {
    if (added(value, stored?.ipv6_address_eui64) && !isEui64Prefix(value)) return problem("eui64Invalid", { value });
  }
  // An MTU below the IPv6 minimum commits only with IPv6 off: no default
  // link-local, and no IPv6 address, EUI-64 prefix or SLAAC.
  if (
    touched("mtu", "addresses", "ipv6_address_eui64", "ipv6_address_autoconf", "ipv6_address_no_default_link_local") &&
    mtuBelowIpv6Minimum({
      mtu: n.mtu,
      addresses: n.addresses,
      eui64: n.ipv6_address_eui64,
      autoconf: n.ipv6_address_autoconf,
      noDefaultLinkLocal: n.ipv6_address_no_default_link_local,
    })
  ) {
    return problem("mtuNeedsIpv6Off", { min: IPV6_MIN_MTU });
  }

  // Parameters: values
  const values = first(
    touched("parameters_ip_tos") ? rangeProblem(n.parameters_ip_tos, TOS_RANGE, "tosRange") : null,
    touched("parameters_ip_ttl") ? rangeProblem(n.parameters_ip_ttl, TTL_RANGE, "ttlRange") : null,
    touched("parameters_ip_key") ? rangeProblem(n.parameters_ip_key, KEY_RANGE, "keyRange") : null,
    touched("parameters_ipv6_encaplimit") &&
      n.parameters_ipv6_encaplimit !== ENCAPLIMIT_NONE &&
      !inRange(n.parameters_ipv6_encaplimit, ENCAPLIMIT_RANGE)
      ? problem("encaplimitInvalid", { min: ENCAPLIMIT_RANGE.min, max: ENCAPLIMIT_RANGE.max, keyword: ENCAPLIMIT_NONE })
      : null,
    touched("parameters_ipv6_hoplimit") ? rangeProblem(n.parameters_ipv6_hoplimit, HOPLIMIT_RANGE, "hoplimitRange") : null,
    touched("parameters_ipv6_flowlabel") && n.parameters_ipv6_flowlabel && !isFlowlabel(n.parameters_ipv6_flowlabel)
      ? problem("flowlabelInvalid", { ...FLOWLABEL_BOUNDS, keyword: FLOWLABEL_INHERIT })
      : null,
    touched("parameters_ipv6_tclass") && n.parameters_ipv6_tclass && !TCLASS_RE.test(n.parameters_ipv6_tclass)
      ? problem("tclassInvalid", TCLASS_BOUNDS)
      : null,
    touched("parameters_erspan_index")
      ? rangeProblem(n.parameters_erspan_index, ERSPAN_INDEX_RANGE, "erspanIndexRange")
      : null,
    touched("parameters_erspan_hw_id")
      ? rangeProblem(n.parameters_erspan_hw_id, ERSPAN_HW_ID_RANGE, "erspanHwIdRange")
      : null,
    touched("sixrd_prefix") && n.sixrd_prefix && !isIPv6Prefix(n.sixrd_prefix) ? problem("sixrdPrefixInvalid") : null,
    touched("sixrd_relay_prefix") && n.sixrd_relay_prefix && !isIPv4Prefix(n.sixrd_relay_prefix)
      ? problem("sixrdRelayPrefixInvalid")
      : null,
  );
  if (values) return values;

  // Parameters: rules between leaves
  if (shown.erspan && touched("encapsulation", "parameters_ip_key") && !n.parameters_ip_key) {
    return problem("keyRequired", { encapsulation: n.encapsulation });
  }
  if (
    n.encapsulation === "gre" &&
    touched("encapsulation", "source_address", "parameters_ip_key") &&
    n.source_address === "0.0.0.0" &&
    !n.parameters_ip_key
  ) {
    return problem("anySourceNeedsKey");
  }
  if (
    touched("encapsulation", "parameters_ip_no_pmtu_discovery", "parameters_ip_ttl") &&
    n.parameters_ip_no_pmtu_discovery &&
    n.parameters_ip_ttl !== NO_PMTU_DISCOVERY_TTL
  ) {
    return problem("noPmtuDiscoveryNeedsTtl", { ttl: NO_PMTU_DISCOVERY_TTL });
  }
  if (
    touched("encapsulation", "parameters_ip_ignore_df", "parameters_ip_no_pmtu_discovery") &&
    n.parameters_ip_ignore_df &&
    !n.parameters_ip_no_pmtu_discovery
  ) {
    return problem("ignoreDfNeedsNoPmtuDiscovery");
  }
  if (
    shown.erspan &&
    touched("encapsulation", "parameters_erspan_version", "parameters_erspan_direction", "parameters_erspan_hw_id")
  ) {
    const version = n.parameters_erspan_version || tunnelDefault(caps, "parameters_erspan_version");
    if (version === "1" && (n.parameters_erspan_direction || n.parameters_erspan_hw_id)) {
      return problem("erspanVersion1Fields");
    }
    if (version === "2" && !n.parameters_erspan_direction) return problem("erspanVersion2NeedsDirection");
  }

  // Another tunnel on the same endpoints
  if (touched("encapsulation", "source_address", "source_interface", "remote", "parameters_ip_key")) {
    const other = collision(n, (ctx.others ?? []).filter((o) => o.name !== ownName));
    if (other) return problem("endpointsInUse", { name: other });
  }

  // IP / IPv6
  const ip = first(
    touched("ip_adjust_mss") ? adjustMssProblem(n.ip_adjust_mss, "ipAdjustMssRange") : null,
    touched("ip_arp_cache_timeout")
      ? rangeProblem(n.ip_arp_cache_timeout, ARP_CACHE_TIMEOUT_RANGE, "arpCacheTimeoutRange")
      : null,
    touched("ipv6_adjust_mss") ? adjustMssProblem(n.ipv6_adjust_mss, "ipv6AdjustMssRange") : null,
    touched("ipv6_base_reachable_time")
      ? rangeProblem(n.ipv6_base_reachable_time, BASE_REACHABLE_TIME_RANGE, "baseReachableTimeRange")
      : null,
    touched("ipv6_dup_addr_detect_transmits")
      ? rangeProblem(n.ipv6_dup_addr_detect_transmits, DAD_TRANSMITS_RANGE, "dadTransmitsRange")
      : null,
  );
  if (ip) return ip;

  // Advanced: mirror / redirect
  if (touched("mirror_ingress", "mirror_egress") && (n.mirror_ingress === ownName || n.mirror_egress === ownName)) {
    return problem("mirrorSelf");
  }
  if (touched("mirror_ingress", "mirror_egress", "redirect") && (n.mirror_ingress || n.mirror_egress) && n.redirect) {
    return problem("mirrorWithRedirect");
  }
  return null;
}
