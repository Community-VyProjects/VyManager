/**
 * Batch ops and save checks for the VTI interface screen. The create and edit
 * dialogs share one form; a create diffs it against nothing, an edit against
 * the loaded interface. A changed leaf is set, a cleared leaf is deleted, an
 * untouched leaf emits nothing. `multi:` leaves (address, ipv6 address eui64)
 * are diffed by value. The save check and the emit read every value through
 * the same normalizer.
 *
 * The router binds the interface from the request; every op takes at most one
 * extra argument, sent as `value`.
 */
import type { VtiBatchOperation, VtiCapabilities, VtiInterface } from "./vti";
import { canonicalPrefix } from "./bgp-ranges";
import { ipv6Network, isInterfaceAddress } from "../validators/interface-address";
import { isEui64Prefix } from "../validators/eui64-prefix";
import { inRange, type NumberRange } from "../validators/number-range";
import { IPV6_MIN_MTU, mtuBelowIpv6Minimum } from "../validators/ipv6-min-mtu";
import { adjustMssProblem } from "../validators/adjust-mss";
import { utf8Length } from "../validators/utf8-length";
import { withPendingValue } from "../multi-value-pending";
import { DAD_TRANSMITS_RANGE } from "@/lib/validators/ipv6-dad";

// ============================================================================
// Lab bounds (node.def val_help on 1.4 and 1.5)
// ============================================================================

export const MTU_RANGE: NumberRange = { min: 68, max: 16000 };
export const ARP_CACHE_TIMEOUT_RANGE: NumberRange = { min: 1, max: 86400 };
export const BASE_REACHABLE_TIME_RANGE: NumberRange = { min: 1, max: 86400 };
/** `description` is `.{0,255}`, counted in UTF-8 bytes. */
export const DESCRIPTION_MAX = 255;

const INTERFACE_NAME_RE = /^vti[0-9]+$/;

// ============================================================================
// Capabilities
// ============================================================================

type Caps = VtiCapabilities | null | undefined;

/** Whether `address` takes an IPv6 network address (all-zero host bits), which 1.4 refuses. */
export type VtiVersionedFeature = "address_ipv6_network";

export function vtiSupports(caps: Caps, flag: VtiVersionedFeature): boolean {
  return caps?.features?.[flag]?.supported === true;
}

/** An enumerated leaf's values on this device (empty until capabilities load). */
export function vtiValues(caps: Caps, leaf: keyof VtiCapabilities["values"]): string[] {
  return caps?.values?.[leaf] || [];
}

/** The value the device uses while the leaf is unset (empty until capabilities load). */
export function vtiDefault(caps: Caps, leaf: keyof VtiCapabilities["defaults"]): string {
  return caps?.defaults?.[leaf] || "";
}

// ============================================================================
// Form (what the dialog edits)
// ============================================================================

export interface VtiForm {
  name: string;
  description: string;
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
  // Mirror / redirect
  mirror_ingress: string;
  mirror_egress: string;
  redirect: string;
}

/** First `vtiN` that no configured interface uses. */
export function nextVtiName(existingNames: string[]): string {
  let n = 0;
  while (existingNames.includes(`vti${n}`)) n += 1;
  return `vti${n}`;
}

const s = (value: string | null | undefined): string => value ?? "";

/** The dialog's starting form: the loaded interface, or a new one. */
export function vtiForm(existing: VtiInterface | null, existingNames: string[] = []): VtiForm {
  return {
    name: existing ? existing.name : nextVtiName(existingNames),
    description: s(existing?.description),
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
    mirror_ingress: s(existing?.mirror_ingress),
    mirror_egress: s(existing?.mirror_egress),
    redirect: s(existing?.redirect),
  };
}

/** Text typed into a list's add box but never added; merged into the list on save. */
export interface VtiDrafts {
  addresses: string;
  ipv6_address_eui64: string;
}

export const NO_DRAFTS: VtiDrafts = { addresses: "", ipv6_address_eui64: "" };

/** The form with each pending add-box text appended to its list. */
export function withDrafts(form: VtiForm, drafts: VtiDrafts): VtiForm {
  return {
    ...form,
    addresses: withPendingValue(form.addresses, drafts.addresses),
    ipv6_address_eui64: withPendingValue(form.ipv6_address_eui64, drafts.ipv6_address_eui64),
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
const valueKey = (value: string): string => canonicalPrefix(value);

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

function normalize(f: VtiForm): VtiForm {
  return {
    ...f,
    name: text(f.name),
    description: text(f.description),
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
    mirror_ingress: text(f.mirror_ingress),
    mirror_egress: text(f.mirror_egress),
    redirect: text(f.redirect),
  };
}

// ============================================================================
// Emit helpers
// ============================================================================

/** One op; `value` is the one extra argument (none for a name-only op). */
function op(name: string, value?: string): VtiBatchOperation {
  return value === undefined ? { op: name } : { op: name, value };
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(ops: VtiBatchOperation[], setOp: string, deleteOp: string, before: string, after: string): void {
  if (before === after) return;
  ops.push(after ? op(setOp, after) : op(deleteOp));
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: VtiBatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before !== after) ops.push(op(after ? setOp : deleteOp));
}

/**
 * `multi:` leaf diffed by compare key: removed values deleted, added ones set.
 * An emptied list deletes each stored value (deleting the last one leaves the
 * bare interface, which commits).
 */
/**
 * Diff a `multi:` leaf by value. A list the user empties is removed with its
 * node delete (`clearOp`), one op instead of one per stored value.
 */
function multi(
  ops: VtiBatchOperation[],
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
function mirrorOps(ops: VtiBatchOperation[], before: VtiForm, after: VtiForm, mirrorNode: boolean): void {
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

function ipOps(ops: VtiBatchOperation[], b: VtiForm, a: VtiForm): void {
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

function ipv6Ops(ops: VtiBatchOperation[], b: VtiForm, a: VtiForm): void {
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
  multi(ops, "set_ipv6_address_eui64", "delete_ipv6_address_eui64", "delete_ipv6_address_eui64_all", b.ipv6_address_eui64, a.ipv6_address_eui64);
  flag(ops, "set_ipv6_address_no_default_link_local", "delete_ipv6_address_no_default_link_local",
    b.ipv6_address_no_default_link_local, a.ipv6_address_no_default_link_local);
}

function diffOps(before: VtiForm, after: VtiForm, mirrorNode: boolean): VtiBatchOperation[] {
  const ops: VtiBatchOperation[] = [];
  leaf(ops, "set_interface_description", "delete_interface_description", before.description, after.description);
  multi(ops, "set_interface_address", "delete_interface_address", "delete_interface_addresses", before.addresses, after.addresses);
  leaf(ops, "set_interface_mtu", "delete_interface_mtu", before.mtu, after.mtu);
  leaf(ops, "set_interface_vrf", "delete_interface_vrf", before.vrf, after.vrf);
  flag(ops, "set_interface_disable", "delete_interface_disable", before.disable, after.disable);
  ipOps(ops, before, after);
  ipv6Ops(ops, before, after);
  mirrorOps(ops, before, after, mirrorNode);
  leaf(ops, "set_redirect", "delete_redirect", before.redirect, after.redirect);
  return ops;
}

/**
 * Ops that create the interface from the form. A form with nothing but the
 * name creates the bare interface. Run `vtiProblem` first.
 */
export function vtiCreateOps(form: VtiForm): VtiBatchOperation[] {
  const ops = diffOps(normalize(vtiForm(null)), normalize(form), false);
  return ops.length > 0 ? ops : [op("set_interface")];
}

/** Ops that turn the loaded interface into the form. Run `vtiProblem` first. */
export function vtiUpdateOps(original: VtiInterface, form: VtiForm): VtiBatchOperation[] {
  return diffOps(normalize(vtiForm(original)), normalize(form), original.mirror_configured);
}

export function vtiDeleteOps(): VtiBatchOperation[] {
  return [op("delete_interface")];
}

// ============================================================================
// Save checks
// ============================================================================

export type VtiProblemKey =
  | "capabilitiesUnavailable"
  | "nameRequired"
  | "namePattern"
  | "nameExists"
  | "descriptionTooLong"
  | "mtuRange"
  | "addressInvalid"
  | "eui64Invalid"
  | "mtuNeedsIpv6Off"
  | "ipAdjustMssRange"
  | "arpCacheTimeoutRange"
  | "ipv6AdjustMssRange"
  | "baseReachableTimeRange"
  | "dadTransmitsRange"
  | "mirrorSelf"
  | "mirrorWithRedirect";

export interface VtiProblem {
  key: VtiProblemKey;
  values?: Record<string, string | number>;
}

function problem(key: VtiProblemKey, values?: Record<string, string | number>): VtiProblem {
  return values ? { key, values } : { key };
}

/** An optional numeric leaf: blank passes, anything else must be digits inside the range. */
function rangeProblem(value: string, range: NumberRange, key: VtiProblemKey): VtiProblem | null {
  return inRange(value, range) ? null : problem(key, { min: range.min, max: range.max });
}

/** 1.4 (`ip-host`) refuses an IPv6 network address below /127; 1.5 takes it. */
function ipv6NetworkRefused(value: string, caps: Caps): boolean {
  const net = ipv6Network(value);
  return net !== null && !vtiSupports(caps, "address_ipv6_network") && net.prefix < 127;
}

/** Equal for the save check: lists compare as sets of compare keys. */
function same(a: VtiForm[keyof VtiForm], b: VtiForm[keyof VtiForm]): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    const key = (values: string[]) => values.map(valueKey).sort().join("\n");
    return key(a) === key(b);
  }
  return a === b;
}

/** The device state a save is checked against, beyond the interface itself. */
export interface VtiSaveContext {
  /** The other configured VTI interfaces (all of them on create). */
  others?: VtiInterface[];
}

/**
 * The first reason the lab would reject this save, or null. On an edit each
 * rule runs only when the save changes a field it reads (and an address rule
 * only for added values), so a stored state the device already holds does not
 * block an unrelated edit.
 */
export function vtiProblem(
  original: VtiInterface | null,
  form: VtiForm,
  caps: Caps,
  ctx: VtiSaveContext = {},
): VtiProblem | null {
  if (!caps) return problem("capabilitiesUnavailable");
  const n = normalize(form);
  const stored = original ? normalize(vtiForm(original)) : null;
  const touched = (...fields: (keyof VtiForm)[]) => !stored || fields.some((f) => !same(stored[f], n[f]));
  const added = (value: string, before: string[] | undefined) =>
    !before?.some((b) => valueKey(b) === valueKey(value));
  const first = (...checks: (VtiProblem | null)[]) => checks.find((c) => c !== null) ?? null;
  const ownName = original ? original.name : n.name;

  // General
  if (!original) {
    if (!n.name) return problem("nameRequired");
    if (!INTERFACE_NAME_RE.test(n.name)) return problem("namePattern");
    if ((ctx.others ?? []).some((o) => o.name === n.name)) return problem("nameExists", { name: n.name });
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
