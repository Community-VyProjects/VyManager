/**
 * Batch ops and save checks for the dummy interface screen. The create and
 * edit dialogs share one form; a create diffs it against nothing, an edit
 * against the loaded interface. A changed leaf is set, a cleared leaf is
 * deleted, an untouched leaf emits nothing. `multi:` leaves (address, ipv6
 * address eui64) are diffed by value. The save check and the emit read every
 * value through the same normalizer.
 *
 * The router binds the interface from the request; every op takes at most one
 * extra argument, sent as `value`.
 */
import type { DummyBatchOperation, DummyCapabilities, DummyInterface } from "./dummy";
import { isValidIPv4CIDR, isValidIPv6CIDR } from "../validators/firewall";

// ============================================================================
// Lab bounds and value lists (node.def on 1.4 and 1.5)
// ============================================================================

export const MTU_RANGE = { min: 68, max: 16000 };
export const DESCRIPTION_MAX = 255;

/** `ip source-validation` values. */
export const SOURCE_VALIDATION_VALUES = ["strict", "loose", "disable"];

const INTERFACE_NAME_RE = /^dum[0-9]+$/;
const MAC_RE = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/;
const CIDR_LENGTH_RE = /\/(0|[1-9]\d{0,2})$/;

// ============================================================================
// Form (what the dialog edits)
// ============================================================================

export interface DummyForm {
  name: string;
  description: string;
  addresses: string[];
  mtu: string;
  vrf: string;
  disable: boolean;
  ip_disable_forwarding: boolean;
  ip_source_validation: string;
  ipv6_disable_forwarding: boolean;
  ipv6_address_eui64: string[];
  ipv6_address_no_default_link_local: boolean;
  mirror_ingress: string;
  mirror_egress: string;
  redirect: string;
  mac: string;
  netns: string;
}

type Caps = DummyCapabilities | null | undefined;

/** Leaves only 1.5 has. */
export type DummyVersionedFeature = "mac" | "netns";

export function dummySupports(caps: Caps, flag: DummyVersionedFeature): boolean {
  return caps?.features?.[flag]?.supported === true;
}

/** First `dumN` that no configured interface uses. */
export function nextDummyName(existingNames: string[]): string {
  let n = 0;
  while (existingNames.includes(`dum${n}`)) n += 1;
  return `dum${n}`;
}

const s = (value: string | null | undefined): string => value ?? "";

/** The dialog's starting form: the loaded interface, or a new one. */
export function dummyForm(existing: DummyInterface | null, existingNames: string[] = []): DummyForm {
  return {
    name: existing ? existing.name : nextDummyName(existingNames),
    description: s(existing?.description),
    addresses: [...(existing?.addresses ?? [])],
    mtu: s(existing?.mtu),
    vrf: s(existing?.vrf),
    disable: existing?.disable ?? false,
    ip_disable_forwarding: existing?.ip_disable_forwarding ?? false,
    ip_source_validation: s(existing?.ip_source_validation),
    ipv6_disable_forwarding: existing?.ipv6_disable_forwarding ?? false,
    ipv6_address_eui64: [...(existing?.ipv6_address_eui64 ?? [])],
    ipv6_address_no_default_link_local: existing?.ipv6_address_no_default_link_local ?? false,
    mirror_ingress: s(existing?.mirror_ingress),
    mirror_egress: s(existing?.mirror_egress),
    redirect: s(existing?.redirect),
    mac: s(existing?.mac),
    netns: s(existing?.netns),
  };
}

/** Text typed into a list's add box but never added; merged into the list on save. */
export interface DummyDrafts {
  addresses: string;
  ipv6_address_eui64: string;
}

export const NO_DRAFTS: DummyDrafts = { addresses: "", ipv6_address_eui64: "" };

/** The form with each pending add-box text appended to its list. */
export function withDrafts(form: DummyForm, drafts: DummyDrafts): DummyForm {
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

function normalize(f: DummyForm, caps: Caps): DummyForm {
  return {
    ...f,
    name: text(f.name),
    description: text(f.description),
    addresses: list(f.addresses),
    mtu: text(f.mtu),
    vrf: text(f.vrf),
    ip_source_validation: text(f.ip_source_validation),
    ipv6_address_eui64: list(f.ipv6_address_eui64),
    mirror_ingress: text(f.mirror_ingress),
    mirror_egress: text(f.mirror_egress),
    redirect: text(f.redirect),
    // A 1.5-only leaf the device lacks is never read or sent.
    mac: dummySupports(caps, "mac") ? text(f.mac) : "",
    netns: dummySupports(caps, "netns") ? text(f.netns) : "",
  };
}

// ============================================================================
// Emit helpers
// ============================================================================

/** One op; `value` is the one extra argument (none for a name-only op). */
function op(name: string, value?: string): DummyBatchOperation {
  return value === undefined ? { op: name } : { op: name, value };
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(ops: DummyBatchOperation[], setOp: string, deleteOp: string, before: string, after: string): void {
  if (before === after) return;
  ops.push(after ? op(setOp, after) : op(deleteOp));
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: DummyBatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before !== after) ops.push(op(after ? setOp : deleteOp));
}

/**
 * `multi:` leaf diffed by value: removed values deleted, added ones set. The
 * builder has no bulk delete, so an emptied list deletes each value.
 */
function multi(ops: DummyBatchOperation[], setOp: string, deleteOp: string, before: string[], after: string[]): void {
  for (const v of before) if (!after.includes(v)) ops.push(op(deleteOp, v));
  for (const v of after) if (!before.includes(v)) ops.push(op(setOp, v));
}

/** Diff the mirror leaves; `mirrorNode` is true when the device holds a `mirror` node (maybe bare). */
function mirrorOps(ops: DummyBatchOperation[], before: DummyForm, after: DummyForm, mirrorNode: boolean): void {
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

function diffOps(before: DummyForm, after: DummyForm, mirrorNode: boolean): DummyBatchOperation[] {
  const ops: DummyBatchOperation[] = [];
  leaf(ops, "set_interface_description", "delete_interface_description", before.description, after.description);
  multi(ops, "set_interface_address", "delete_interface_address", before.addresses, after.addresses);
  leaf(ops, "set_interface_mtu", "delete_interface_mtu", before.mtu, after.mtu);
  leaf(ops, "set_interface_vrf", "delete_interface_vrf", before.vrf, after.vrf);
  flag(ops, "set_interface_disable", "delete_interface_disable", before.disable, after.disable);
  flag(ops, "set_ip_disable_forwarding", "delete_ip_disable_forwarding",
    before.ip_disable_forwarding, after.ip_disable_forwarding);
  leaf(ops, "set_ip_source_validation", "delete_ip_source_validation",
    before.ip_source_validation, after.ip_source_validation);
  flag(ops, "set_ipv6_disable_forwarding", "delete_ipv6_disable_forwarding",
    before.ipv6_disable_forwarding, after.ipv6_disable_forwarding);
  multi(ops, "set_ipv6_address_eui64", "delete_ipv6_address_eui64", before.ipv6_address_eui64, after.ipv6_address_eui64);
  flag(ops, "set_ipv6_address_no_default_link_local", "delete_ipv6_address_no_default_link_local",
    before.ipv6_address_no_default_link_local, after.ipv6_address_no_default_link_local);
  mirrorOps(ops, before, after, mirrorNode);
  leaf(ops, "set_redirect", "delete_redirect", before.redirect, after.redirect);
  leaf(ops, "set_mac", "delete_mac", before.mac, after.mac);
  leaf(ops, "set_netns", "delete_netns", before.netns, after.netns);
  return ops;
}

/** Ops that create the interface from the form. Run `dummyProblem` first. */
export function dummyCreateOps(form: DummyForm, caps: Caps): DummyBatchOperation[] {
  return [op("set_interface"), ...diffOps(normalize(dummyForm(null), caps), normalize(form, caps), false)];
}

/** Ops that turn the loaded interface into the form. Run `dummyProblem` first. */
export function dummyUpdateOps(original: DummyInterface, form: DummyForm, caps: Caps): DummyBatchOperation[] {
  return diffOps(normalize(dummyForm(original), caps), normalize(form, caps), original.mirror_configured);
}

export function dummyDeleteOps(): DummyBatchOperation[] {
  return [op("delete_interface")];
}

// ============================================================================
// Save checks
// ============================================================================

export type DummyProblemKey =
  | "nameRequired"
  | "namePattern"
  | "nameExists"
  | "descriptionTooLong"
  | "addressInvalid"
  | "mtuRange"
  | "eui64Invalid"
  | "macInvalid"
  | "mirrorWithRedirect"
  | "bridgeMemberVrf"
  | "bridgeMemberAddress";

export interface DummyProblem {
  key: DummyProblemKey;
  values?: Record<string, string | number>;
}

function problem(key: DummyProblemKey, values?: Record<string, string | number>): DummyProblem {
  return values ? { key, values } : { key };
}

/** Digits only (no `1.5`, `1e1`), inside the range. */
function inRange(value: string, range: { min: number; max: number }): boolean {
  if (!/^\d+$/.test(value)) return false;
  const n = Number(value);
  return n >= range.min && n <= range.max;
}

/** Dotted IPv4 to its 32-bit value. */
function ipv4Number(ip: string): number {
  return ip.split(".").reduce((acc, octet) => acc * 256 + Number(octet), 0);
}

/**
 * An interface address with prefix length (format only). Whether the host
 * part is a usable host is `isHostAddress`, checked for added values only.
 */
function isAddress(value: string): boolean {
  if (!CIDR_LENGTH_RE.test(value)) return false;
  return value.includes(":") ? isValidIPv6CIDR(value) : isValidIPv4CIDR(value);
}

/**
 * An added address's host part. Below /31 an IPv4 network address (host bits
 * all zero) is rejected by both labs, and a broadcast address (all one) by the
 * 1.5 interface-address validator; 1.4 accepts a broadcast address, so a
 * stored one is not re-checked. IPv6 network addresses are left to the device.
 */
export function isHostAddress(value: string): boolean {
  if (value.includes(":")) return true;
  const [ip, length] = value.split("/");
  const prefix = Number(length);
  if (prefix >= 31) return true;
  const hostBits = 2 ** (32 - prefix);
  const host = ipv4Number(ip) % hostBits;
  return host !== 0 && host !== hostBits - 1;
}

/** The eight 16-bit groups of an IPv6 address, or null (no dotted tail). */
function ipv6Groups(ip: string): number[] | null {
  if (ip.includes(".")) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const part = (s: string) => (s ? s.split(":").map((g) => parseInt(g, 16)) : []);
  const head = part(halves[0]);
  const tail = halves.length === 2 ? part(halves[1]) : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const groups = [...head, ...Array<number>(Math.max(fill, 0)).fill(0), ...tail];
  return groups.length === 8 && groups.every((g) => Number.isInteger(g)) ? groups : null;
}

/** An IPv6 prefix of length /64 (format only). */
function isEui64Format(value: string): boolean {
  return value.endsWith("/64") && isValidIPv6CIDR(value);
}

/**
 * An added EUI-64 prefix has interface-id bits all zero: 1.5 rejects one
 * with host bits at set, 1.4 accepts it, so a stored one is not re-checked.
 */
function isEui64Network(value: string): boolean {
  const groups = ipv6Groups(value.slice(0, -3));
  return groups !== null && groups.slice(4).every((g) => g === 0);
}

/** The device state a save is checked against, beyond the interface itself. */
export interface DummySaveContext {
  /** The other configured dummy interfaces (all of them on create). */
  others?: DummyInterface[];
  /** True when the interface is a member of a bridge (false on create). */
  bridgeMember?: boolean;
}

/** The first reason the lab would reject this save, or null. */
export function dummyProblem(
  original: DummyInterface | null,
  form: DummyForm,
  caps: Caps,
  ctx: DummySaveContext = {},
): DummyProblem | null {
  const n = normalize(form, caps);
  // A value already stored was committed on this device; only added values
  // get the checks one version's validator is stricter about.
  const stored = original ? normalize(dummyForm(original), caps) : null;
  const added = (value: string, before: string[] | undefined) => !before?.includes(value);
  if (!original) {
    if (!n.name) return problem("nameRequired");
    if (!INTERFACE_NAME_RE.test(n.name)) return problem("namePattern");
    if ((ctx.others ?? []).some((o) => o.name === n.name)) return problem("nameExists", { name: n.name });
  }
  if (n.description.length > DESCRIPTION_MAX) return problem("descriptionTooLong", { max: DESCRIPTION_MAX });
  for (const value of n.addresses) {
    if (!isAddress(value)) return problem("addressInvalid", { value });
    if (added(value, stored?.addresses) && !isHostAddress(value)) return problem("addressInvalid", { value });
  }
  if (n.mtu && !inRange(n.mtu, MTU_RANGE)) return problem("mtuRange", { ...MTU_RANGE });
  for (const value of n.ipv6_address_eui64) {
    if (!isEui64Format(value)) return problem("eui64Invalid", { value });
    if (added(value, stored?.ipv6_address_eui64) && !isEui64Network(value)) {
      return problem("eui64Invalid", { value });
    }
  }
  if (n.mac && !MAC_RE.test(n.mac)) return problem("macInvalid");
  if ((n.mirror_ingress || n.mirror_egress) && n.redirect) return problem("mirrorWithRedirect");
  if (ctx.bridgeMember) {
    if (n.vrf) return problem("bridgeMemberVrf");
    if (n.addresses.length > 0) return problem("bridgeMemberAddress");
  }
  return null;
}
