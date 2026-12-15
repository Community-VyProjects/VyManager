/**
 * Batch ops and save checks for the PPPoE interface screen. The create and
 * edit dialogs share one form; a create diffs it against nothing, an edit
 * against the loaded interface. A changed leaf is set, a cleared leaf is
 * deleted, an untouched leaf emits nothing. A section the edit empties (`ip`,
 * `ipv6`, `ipv6 address`, `dhcpv6-options`, `dhcpv6-options pd`, `mirror`,
 * `authentication`) is deleted as one node. The save check and the emit read
 * every value through the same normalizer.
 *
 * The router binds the interface from the request. An op with one extra
 * argument sends it as `value`; the prefix-delegation ops pack theirs
 * colon-separated (`<instance>:<interface>:<value>`).
 */
import type { PppoeBatchOperation, PppoeCapabilities, PppoeInterface } from "./pppoe";
import { isIPv4Address } from "../validators/ipv4-address";
import { isInterfaceIdentifier } from "../validators/interface-identifier";
import { inRange, type NumberRange } from "../validators/number-range";

// ============================================================================
// Lab bounds (node.def validators and commit checks on 1.4 and 1.5)
// ============================================================================

/** The validator takes 68-1500, but the device rejects every MTU below the IPv6 minimum of 1280. */
export const MTU_RANGE: NumberRange = { min: 1280, max: 1500 };
export const MRU_RANGE: NumberRange = { min: 128, max: 16384 };
export const DEFAULT_ROUTE_DISTANCE_RANGE: NumberRange = { min: 1, max: 255 };
export const HOLDOFF_RANGE: NumberRange = { min: 0, max: 86400 };
export const IDLE_TIMEOUT_RANGE: NumberRange = { min: 0, max: 86400 };
export const ADJUST_MSS_RANGE: NumberRange = { min: 536, max: 65535 };
export const PD_LENGTH_RANGE: NumberRange = { min: 32, max: 64 };
export const SLA_ID_RANGE: NumberRange = { min: 0, max: 65535 };
export const DESCRIPTION_MAX = 255;
/** `host-uniq` is this many hex byte pairs at most. */
export const HOST_UNIQ_MAX_BYTES = 18;

/** The `adjust-mss` keyword beside a number. */
export const CLAMP_MSS_TO_PMTU = "clamp-mss-to-pmtu";

/** What the config response returns in place of a stored password. */
export const MASKED_SECRET = "***";

const INTERFACE_NAME_RE = /^pppoe[0-9]+$/;
const ACCESS_CONCENTRATOR_RE = /^[-_a-zA-Z0-9]+$/;
const SERVICE_NAME_RE = /^[a-zA-Z0-9]+$/;
const HOST_UNIQ_RE = new RegExp(`^([a-fA-F0-9]{2}){1,${HOST_UNIQ_MAX_BYTES}}$`);
const DUID_RE = /^([0-9A-Fa-f]{2}:){0,127}[0-9A-Fa-f]{2}$/;
const DIGITS_RE = /^[0-9]+$/;

// ============================================================================
// Capabilities
// ============================================================================

type Caps = PppoeCapabilities | null | undefined;

/** The leaves only 1.5 has. */
export type PppoeVersionedFeature =
  | "address_dhcpv6"
  | "dhcpv6_no_request_dns"
  | "dhcpv6_no_request_domain_name"
  | "ipv6_address_interface_identifier";

export function pppoeSupports(caps: Caps, flag: PppoeVersionedFeature): boolean {
  return caps?.features?.[flag]?.supported === true;
}

/** An enumerated leaf's values on this device (empty until capabilities load). */
export function pppoeValues(caps: Caps, leaf: keyof PppoeCapabilities["values"]): string[] {
  return caps?.values?.[leaf] || [];
}

/** The value the device uses while the leaf is unset (empty until capabilities load). */
export function pppoeDefault(caps: Caps, leaf: keyof PppoeCapabilities["defaults"]): string {
  return caps?.defaults?.[leaf] || "";
}

/** The longest value the leaf takes on this device (null until capabilities load). */
export function pppoeLimit(caps: Caps, leaf: keyof PppoeCapabilities["limits"]): number | null {
  return caps?.limits?.[leaf] ?? null;
}

/** The `address` value the stateful-DHCPv6 checkbox sets, or "" when the device has no `address` leaf. */
export function pppoeDhcpv6Address(caps: Caps): string {
  return pppoeSupports(caps, "address_dhcpv6") ? pppoeValues(caps, "address")[0] || "" : "";
}

// ============================================================================
// Form (what the dialog edits)
// ============================================================================

export interface PppoePdInterfaceForm {
  name: string;
  address: string;
  sla_id: string;
}

export interface PppoePdInstanceForm {
  instance: string;
  length: string;
  interfaces: PppoePdInterfaceForm[];
}

export interface PppoeForm {
  name: string;
  description: string;
  disabled: boolean;
  source_interface: string;
  access_concentrator: string;
  service_name: string;
  vrf: string;
  redirect: string;
  // PPP
  username: string;
  /** MASKED_SECRET while the stored password is kept. */
  password: string;
  mtu: string;
  mru: string;
  local_address: string;
  remote_address: string;
  holdoff: string;
  idle_timeout: string;
  host_uniq: string;
  // Routing
  connect_on_demand: boolean;
  no_default_route: boolean;
  default_route_distance: string;
  no_peer_dns: boolean;
  // IP
  /** A number, or CLAMP_MSS_TO_PMTU. */
  ip_adjust_mss: string;
  ip_disable_forwarding: boolean;
  ip_source_validation: string;
  // IPv6
  /** The `address` multi leaf (1.5 only). */
  addresses: string[];
  ipv6_address_autoconf: boolean;
  /** A number, or CLAMP_MSS_TO_PMTU. */
  ipv6_adjust_mss: string;
  ipv6_disable_forwarding: boolean;
  ipv6_address_interface_identifier: string;
  // DHCPv6
  dhcpv6_duid: string;
  dhcpv6_no_release: boolean;
  dhcpv6_no_request_dns: boolean;
  dhcpv6_no_request_domain_name: boolean;
  dhcpv6_parameters_only: boolean;
  dhcpv6_rapid_commit: boolean;
  dhcpv6_temporary: boolean;
  pd: PppoePdInstanceForm[];
  // Mirror
  mirror_ingress: string;
  mirror_egress: string;
}

/** First `pppoeN` that no configured interface uses. */
export function nextPppoeName(existingNames: string[]): string {
  let n = 0;
  while (existingNames.includes(`pppoe${n}`)) n += 1;
  return `pppoe${n}`;
}

const s = (value: string | null | undefined): string => value ?? "";

/** The dialog's starting form: the loaded interface, or a new one. */
export function pppoeForm(existing: PppoeInterface | null, existingNames: string[] = []): PppoeForm {
  const dhcpv6 = existing?.dhcpv6_options;
  return {
    name: existing ? existing.name : nextPppoeName(existingNames),
    description: s(existing?.description),
    disabled: existing?.disabled ?? false,
    source_interface: s(existing?.source_interface),
    access_concentrator: s(existing?.access_concentrator),
    service_name: s(existing?.service_name),
    vrf: s(existing?.vrf),
    redirect: s(existing?.redirect),
    username: s(existing?.authentication?.username),
    password: s(existing?.authentication?.password),
    mtu: s(existing?.mtu),
    mru: s(existing?.mru),
    local_address: s(existing?.local_address),
    remote_address: s(existing?.remote_address),
    holdoff: s(existing?.holdoff),
    idle_timeout: s(existing?.idle_timeout),
    host_uniq: s(existing?.host_uniq),
    connect_on_demand: existing?.connect_on_demand ?? false,
    no_default_route: existing?.no_default_route ?? false,
    default_route_distance: s(existing?.default_route_distance),
    no_peer_dns: existing?.no_peer_dns ?? false,
    ip_adjust_mss: s(existing?.ip?.adjust_mss),
    ip_disable_forwarding: existing?.ip?.disable_forwarding ?? false,
    ip_source_validation: s(existing?.ip?.source_validation),
    addresses: [...(existing?.addresses ?? [])],
    ipv6_address_autoconf: existing?.ipv6?.address_autoconf ?? false,
    ipv6_adjust_mss: s(existing?.ipv6?.adjust_mss),
    ipv6_disable_forwarding: existing?.ipv6?.disable_forwarding ?? false,
    ipv6_address_interface_identifier: s(existing?.ipv6?.address_interface_identifier),
    dhcpv6_duid: s(dhcpv6?.duid),
    dhcpv6_no_release: dhcpv6?.no_release ?? false,
    dhcpv6_no_request_dns: dhcpv6?.no_request_dns ?? false,
    dhcpv6_no_request_domain_name: dhcpv6?.no_request_domain_name ?? false,
    dhcpv6_parameters_only: dhcpv6?.parameters_only ?? false,
    dhcpv6_rapid_commit: dhcpv6?.rapid_commit ?? false,
    dhcpv6_temporary: dhcpv6?.temporary ?? false,
    pd: (dhcpv6?.pd ?? []).map((pd) => ({
      instance: pd.instance,
      length: s(pd.length),
      interfaces: (pd.interfaces ?? []).map((i) => ({ name: i.name, address: s(i.address), sla_id: s(i.sla_id) })),
    })),
    mirror_ingress: s(existing?.mirror_ingress),
    mirror_egress: s(existing?.mirror_egress),
  };
}

/**
 * The id of a new prefix-delegation row: the lowest number that neither a
 * current row nor a loaded instance uses. A loaded instance the edit removed
 * keeps its id reserved, or the diff would treat the new row as that instance
 * and leave its stored children on it.
 */
export function nextPdInstance(rows: PppoePdInstanceForm[], loaded: PppoePdInstanceForm[] = []): string {
  const used = new Set<number>();
  for (const row of [...rows, ...loaded]) {
    const id = row.instance.trim();
    if (DIGITS_RE.test(id)) used.add(Number(id));
  }
  let n = 0;
  while (used.has(n)) n += 1;
  return String(n);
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

/**
 * Trimmed prefix-delegation rows. A row left entirely blank is dropped; a row
 * that holds data keeps its blank id, so the save check can refuse it.
 */
function pdRows(rows: PppoePdInstanceForm[]): PppoePdInstanceForm[] {
  return rows
    .map((row) => ({
      instance: text(row.instance),
      length: text(row.length),
      interfaces: row.interfaces
        .map((i) => ({ name: text(i.name), address: text(i.address), sla_id: text(i.sla_id) }))
        .filter((i) => i.name || i.address || i.sla_id),
    }))
    .filter((row) => row.instance || row.length || row.interfaces.length > 0);
}

/**
 * Every text value trimmed. The password is kept as typed: MASKED_SECRET means
 * the stored password stays. A 1.5-only leaf the device (or a missing
 * capabilities object) hides keeps its `stored` value, so it is never sent and
 * a section that still holds it is not deleted as empty.
 */
function normalize(f: PppoeForm, caps: Caps, stored: PppoeForm): PppoeForm {
  return {
    ...f,
    name: text(f.name),
    description: text(f.description),
    source_interface: text(f.source_interface),
    access_concentrator: text(f.access_concentrator),
    service_name: text(f.service_name),
    vrf: text(f.vrf),
    redirect: text(f.redirect),
    username: text(f.username),
    mtu: text(f.mtu),
    mru: text(f.mru),
    local_address: text(f.local_address),
    remote_address: text(f.remote_address),
    holdoff: text(f.holdoff),
    idle_timeout: text(f.idle_timeout),
    host_uniq: text(f.host_uniq),
    default_route_distance: text(f.default_route_distance),
    ip_adjust_mss: text(f.ip_adjust_mss),
    ip_source_validation: text(f.ip_source_validation),
    addresses: list(pppoeDhcpv6Address(caps) ? f.addresses : stored.addresses),
    ipv6_adjust_mss: text(f.ipv6_adjust_mss),
    ipv6_address_interface_identifier: text(
      pppoeSupports(caps, "ipv6_address_interface_identifier")
        ? f.ipv6_address_interface_identifier
        : stored.ipv6_address_interface_identifier,
    ),
    dhcpv6_duid: text(f.dhcpv6_duid),
    dhcpv6_no_request_dns: pppoeSupports(caps, "dhcpv6_no_request_dns")
      ? f.dhcpv6_no_request_dns
      : stored.dhcpv6_no_request_dns,
    dhcpv6_no_request_domain_name: pppoeSupports(caps, "dhcpv6_no_request_domain_name")
      ? f.dhcpv6_no_request_domain_name
      : stored.dhcpv6_no_request_domain_name,
    pd: pdRows(f.pd),
    mirror_ingress: text(f.mirror_ingress),
    mirror_egress: text(f.mirror_egress),
  };
}

/** The normalized loaded interface (an empty form on create) and the normalized form. */
function sides(original: PppoeInterface | null, form: PppoeForm, caps: Caps): { before: PppoeForm; after: PppoeForm } {
  const stored = pppoeForm(original);
  return { before: normalize(stored, caps, stored), after: normalize(form, caps, stored) };
}

// ============================================================================
// Emit helpers
// ============================================================================

/** One op; `value` carries the extra arguments (none for a name-only op). */
function op(name: string, value?: string): PppoeBatchOperation {
  return value === undefined ? { op: name } : { op: name, value };
}

/** Single-value leaf: set when changed, delete when cleared. `scope` is the packed parent (`<instance>:<interface>`). */
function leaf(
  ops: PppoeBatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string,
  after: string,
  scope?: string,
): void {
  if (before === after) return;
  if (after) ops.push(op(setOp, scope === undefined ? after : `${scope}:${after}`));
  else ops.push(op(deleteOp, scope));
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: PppoeBatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before !== after) ops.push(op(after ? setOp : deleteOp));
}

/**
 * `source-interface` is required: deleting it fails the commit, so it is only
 * ever set (the save check keeps it filled) and its delete op is never sent.
 */
function required(ops: PppoeBatchOperation[], setOp: string, before: string, after: string): void {
  if (after && before !== after) ops.push(op(setOp, after));
}

/**
 * The device needs both `username` and `password` or neither, and rejects a
 * bare `authentication` node, so clearing both removes the node and the two
 * leaf deletes are never sent. A password left as the mask is not sent.
 */
function authenticationOps(ops: PppoeBatchOperation[], b: PppoeForm, a: PppoeForm): void {
  if (!a.username && !a.password) {
    if (b.username || b.password) ops.push(op("delete_authentication"));
    return;
  }
  required(ops, "set_authentication_username", b.username, a.username);
  if (a.password && a.password !== MASKED_SECRET) ops.push(op("set_authentication_password", a.password));
}

/** The `address` multi leaf: the last value removed deletes the node. */
function addressOps(ops: PppoeBatchOperation[], before: string[], after: string[]): void {
  if (before.length > 0 && after.length === 0) {
    ops.push(op("delete_addresses"));
    return;
  }
  for (const v of before) if (!after.includes(v)) ops.push(op("delete_address", v));
  for (const v of after) if (!before.includes(v)) ops.push(op("set_address", v));
}

const ipEmpty = (f: PppoeForm) => !f.ip_adjust_mss && !f.ip_disable_forwarding && !f.ip_source_validation;

function ipOps(ops: PppoeBatchOperation[], b: PppoeForm, a: PppoeForm): void {
  // Deleting the last leaf leaves a bare `ip {}`, so an emptied section goes as one node.
  if (!ipEmpty(b) && ipEmpty(a)) {
    ops.push(op("delete_ip_settings"));
    return;
  }
  leaf(ops, "set_ip_adjust_mss", "delete_ip_adjust_mss", b.ip_adjust_mss, a.ip_adjust_mss);
  flag(ops, "set_ip_disable_forwarding", "delete_ip_disable_forwarding", b.ip_disable_forwarding, a.ip_disable_forwarding);
  leaf(ops, "set_ip_source_validation", "delete_ip_source_validation", b.ip_source_validation, a.ip_source_validation);
}

const ipv6AddressEmpty = (f: PppoeForm) => !f.ipv6_address_autoconf && !f.ipv6_address_interface_identifier;
const ipv6Empty = (f: PppoeForm) => !f.ipv6_adjust_mss && !f.ipv6_disable_forwarding && ipv6AddressEmpty(f);

function ipv6Ops(ops: PppoeBatchOperation[], b: PppoeForm, a: PppoeForm): void {
  // The highest emptied container is deleted: `ipv6`, else `ipv6 address`.
  if (!ipv6Empty(b) && ipv6Empty(a)) {
    ops.push(op("delete_ipv6_settings"));
    return;
  }
  leaf(ops, "set_ipv6_adjust_mss", "delete_ipv6_adjust_mss", b.ipv6_adjust_mss, a.ipv6_adjust_mss);
  flag(ops, "set_ipv6_disable_forwarding", "delete_ipv6_disable_forwarding",
    b.ipv6_disable_forwarding, a.ipv6_disable_forwarding);
  if (!ipv6AddressEmpty(b) && ipv6AddressEmpty(a)) {
    ops.push(op("delete_ipv6_address"));
    return;
  }
  flag(ops, "set_ipv6_address_autoconf", "delete_ipv6_address_autoconf", b.ipv6_address_autoconf, a.ipv6_address_autoconf);
  leaf(ops, "set_ipv6_address_interface_identifier", "delete_ipv6_address_interface_identifier",
    b.ipv6_address_interface_identifier, a.ipv6_address_interface_identifier);
}

/** One delegated interface under a kept or new instance. */
function pdInterfaceOps(
  ops: PppoeBatchOperation[],
  instance: string,
  before: PppoePdInterfaceForm | undefined,
  after: PppoePdInterfaceForm,
): void {
  const scope = `${instance}:${after.name}`;
  // A new interface with nothing under it is set as a bare node; a leaf set creates it otherwise.
  if (!before && !after.address && !after.sla_id) {
    ops.push(op("set_dhcpv6_pd_interface", scope));
    return;
  }
  leaf(ops, "set_dhcpv6_pd_interface_address", "delete_dhcpv6_pd_interface_address",
    before?.address ?? "", after.address, scope);
  leaf(ops, "set_dhcpv6_pd_interface_sla_id", "delete_dhcpv6_pd_interface_sla_id",
    before?.sla_id ?? "", after.sla_id, scope);
}

/** One instance: only its changed leaves and interfaces; a kept instance is never deleted and re-created. */
function pdInstanceOps(
  ops: PppoeBatchOperation[],
  before: PppoePdInstanceForm | undefined,
  after: PppoePdInstanceForm,
): void {
  const id = after.instance;
  if (!before && !after.length && after.interfaces.length === 0) {
    ops.push(op("set_dhcpv6_pd_instance", id));
    return;
  }
  leaf(ops, "set_dhcpv6_pd_length", "delete_dhcpv6_pd_length", before?.length ?? "", after.length, id);
  const stored = new Map((before?.interfaces ?? []).map((i) => [i.name, i]));
  const kept = new Set(after.interfaces.map((i) => i.name));
  for (const name of stored.keys()) if (!kept.has(name)) ops.push(op("delete_dhcpv6_pd_interface", `${id}:${name}`));
  for (const row of after.interfaces) pdInterfaceOps(ops, id, stored.get(row.name), row);
}

function pdOps(ops: PppoeBatchOperation[], before: PppoePdInstanceForm[], after: PppoePdInstanceForm[]): void {
  if (before.length > 0 && after.length === 0) {
    ops.push(op("delete_dhcpv6_pd"));
    return;
  }
  const stored = new Map(before.map((row) => [row.instance, row]));
  const kept = new Set(after.map((row) => row.instance));
  for (const id of stored.keys()) if (!kept.has(id)) ops.push(op("delete_dhcpv6_pd_instance", id));
  for (const row of after) pdInstanceOps(ops, stored.get(row.instance), row);
}

const dhcpv6Empty = (f: PppoeForm) =>
  !f.dhcpv6_duid &&
  !f.dhcpv6_no_release &&
  !f.dhcpv6_no_request_dns &&
  !f.dhcpv6_no_request_domain_name &&
  !f.dhcpv6_parameters_only &&
  !f.dhcpv6_rapid_commit &&
  !f.dhcpv6_temporary &&
  f.pd.length === 0;

function dhcpv6Ops(ops: PppoeBatchOperation[], b: PppoeForm, a: PppoeForm): void {
  // Deleting the last leaf leaves a bare `dhcpv6-options {}`, so an emptied section goes as one node.
  if (!dhcpv6Empty(b) && dhcpv6Empty(a)) {
    ops.push(op("delete_dhcpv6_options"));
    return;
  }
  leaf(ops, "set_dhcpv6_duid", "delete_dhcpv6_duid", b.dhcpv6_duid, a.dhcpv6_duid);
  flag(ops, "set_dhcpv6_no_release", "delete_dhcpv6_no_release", b.dhcpv6_no_release, a.dhcpv6_no_release);
  flag(ops, "set_dhcpv6_no_request_dns", "delete_dhcpv6_no_request_dns", b.dhcpv6_no_request_dns, a.dhcpv6_no_request_dns);
  flag(ops, "set_dhcpv6_no_request_domain_name", "delete_dhcpv6_no_request_domain_name",
    b.dhcpv6_no_request_domain_name, a.dhcpv6_no_request_domain_name);
  flag(ops, "set_dhcpv6_parameters_only", "delete_dhcpv6_parameters_only",
    b.dhcpv6_parameters_only, a.dhcpv6_parameters_only);
  flag(ops, "set_dhcpv6_rapid_commit", "delete_dhcpv6_rapid_commit", b.dhcpv6_rapid_commit, a.dhcpv6_rapid_commit);
  flag(ops, "set_dhcpv6_temporary", "delete_dhcpv6_temporary", b.dhcpv6_temporary, a.dhcpv6_temporary);
  pdOps(ops, b.pd, a.pd);
}

/** Diff the mirror leaves; `mirrorNode` is true when the device holds a `mirror` node (maybe bare). */
function mirrorOps(ops: PppoeBatchOperation[], before: PppoeForm, after: PppoeForm, mirrorNode: boolean): void {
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

function diffOps(b: PppoeForm, a: PppoeForm, mirrorNode: boolean): PppoeBatchOperation[] {
  const ops: PppoeBatchOperation[] = [];
  required(ops, "set_source_interface", b.source_interface, a.source_interface);
  leaf(ops, "set_interface_description", "delete_interface_description", b.description, a.description);
  flag(ops, "set_interface_disable", "delete_interface_disable", b.disabled, a.disabled);
  leaf(ops, "set_access_concentrator", "delete_access_concentrator", b.access_concentrator, a.access_concentrator);
  leaf(ops, "set_service_name", "delete_service_name", b.service_name, a.service_name);
  leaf(ops, "set_vrf", "delete_vrf", b.vrf, a.vrf);
  authenticationOps(ops, b, a);
  leaf(ops, "set_mtu", "delete_mtu", b.mtu, a.mtu);
  leaf(ops, "set_mru", "delete_mru", b.mru, a.mru);
  leaf(ops, "set_local_address", "delete_local_address", b.local_address, a.local_address);
  leaf(ops, "set_remote_address", "delete_remote_address", b.remote_address, a.remote_address);
  leaf(ops, "set_holdoff", "delete_holdoff", b.holdoff, a.holdoff);
  leaf(ops, "set_idle_timeout", "delete_idle_timeout", b.idle_timeout, a.idle_timeout);
  leaf(ops, "set_host_uniq", "delete_host_uniq", b.host_uniq, a.host_uniq);
  flag(ops, "set_connect_on_demand", "delete_connect_on_demand", b.connect_on_demand, a.connect_on_demand);
  flag(ops, "set_no_default_route", "delete_no_default_route", b.no_default_route, a.no_default_route);
  leaf(ops, "set_default_route_distance", "delete_default_route_distance",
    b.default_route_distance, a.default_route_distance);
  flag(ops, "set_no_peer_dns", "delete_no_peer_dns", b.no_peer_dns, a.no_peer_dns);
  ipOps(ops, b, a);
  addressOps(ops, b.addresses, a.addresses);
  ipv6Ops(ops, b, a);
  dhcpv6Ops(ops, b, a);
  mirrorOps(ops, b, a, mirrorNode);
  leaf(ops, "set_redirect", "delete_redirect", b.redirect, a.redirect);
  return ops;
}

/** Ops that create the interface from the form. Run `pppoeProblem` first. */
export function pppoeCreateOps(form: PppoeForm, caps: Caps): PppoeBatchOperation[] {
  const { before, after } = sides(null, form, caps);
  return diffOps(before, after, false);
}

/** Ops that turn the loaded interface into the form. Run `pppoeProblem` first. */
export function pppoeUpdateOps(original: PppoeInterface, form: PppoeForm, caps: Caps): PppoeBatchOperation[] {
  const { before, after } = sides(original, form, caps);
  return diffOps(before, after, original.mirror_configured);
}

export function pppoeDeleteOps(): PppoeBatchOperation[] {
  return [op("delete_interface")];
}

// ============================================================================
// Save checks
// ============================================================================

export type PppoeProblemKey =
  | "nameRequired"
  | "namePattern"
  | "nameExists"
  | "descriptionTooLong"
  | "sourceInterfaceRequired"
  | "accessConcentratorInvalid"
  | "serviceNameInvalid"
  | "redirectSelf"
  | "authenticationIncomplete"
  | "usernameNotAscii"
  | "usernameTooLong"
  | "passwordMask"
  | "passwordContainsMask"
  | "passwordNotAscii"
  | "passwordTooLong"
  | "mtuRange"
  | "mruRange"
  | "mruAboveMtu"
  | "localAddressInvalid"
  | "remoteAddressInvalid"
  | "holdoffRange"
  | "idleTimeoutRange"
  | "hostUniqInvalid"
  | "onDemandWithVrf"
  | "defaultRouteDistanceRange"
  | "ipAdjustMssRange"
  | "ipv6AdjustMssRange"
  | "interfaceIdentifierInvalid"
  | "duidInvalid"
  | "pdInstanceRequired"
  | "pdInstanceInvalid"
  | "pdInstanceDuplicate"
  | "pdLengthRange"
  | "pdInterfaceRequired"
  | "pdInterfaceDuplicate"
  | "pdAddressInvalid"
  | "pdSlaIdRange"
  | "mirrorSelf"
  | "mirrorWithRedirect";

export interface PppoeProblem {
  key: PppoeProblemKey;
  values?: Record<string, string | number>;
}

function problem(key: PppoeProblemKey, values?: Record<string, string | number>): PppoeProblem {
  return values ? { key, values } : { key };
}

/** An optional numeric leaf: blank passes, anything else must be digits inside the range. */
function rangeProblem(
  value: string,
  range: NumberRange,
  key: PppoeProblemKey,
  values: Record<string, string> = {},
): PppoeProblem | null {
  return inRange(value, range) ? null : problem(key, { ...values, min: range.min, max: range.max });
}

function adjustMssProblem(value: string, key: PppoeProblemKey): PppoeProblem | null {
  if (value === CLAMP_MSS_TO_PMTU) return null;
  return rangeProblem(value, ADJUST_MSS_RANGE, key);
}

function first(...checks: (PppoeProblem | null)[]): PppoeProblem | null {
  return checks.find((c) => c !== null) ?? null;
}

/** The lab `[[:ascii:]]` class: every character below 128. */
function isAscii(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) if (value.charCodeAt(i) > 127) return false;
  return true;
}

/** ASCII only and at most `max` characters; `max` is null until capabilities load. */
function asciiProblem(
  value: string,
  max: number | null,
  asciiKey: PppoeProblemKey,
  lengthKey: PppoeProblemKey,
): PppoeProblem | null {
  if (!isAscii(value)) return problem(asciiKey);
  return max !== null && value.length > max ? problem(lengthKey, { max }) : null;
}

/** Username and password: both or neither, and the mask is never a new password. */
function authenticationProblem(n: PppoeForm, stored: PppoeForm, caps: Caps): PppoeProblem | null {
  const storedPassword = stored.password === MASKED_SECRET;
  if (n.password === MASKED_SECRET && !storedPassword) return problem("passwordMask", { mask: MASKED_SECRET });
  // Typed around the mask: refused, never stripped, and before the length check.
  if (storedPassword && n.password !== MASKED_SECRET && n.password.includes(MASKED_SECRET)) {
    return problem("passwordContainsMask", { mask: MASKED_SECRET });
  }
  if (Boolean(n.username) !== Boolean(n.password)) return problem("authenticationIncomplete");
  return first(
    asciiProblem(n.username, pppoeLimit(caps, "authentication_username"), "usernameNotAscii", "usernameTooLong"),
    n.password === MASKED_SECRET
      ? null
      : asciiProblem(n.password, pppoeLimit(caps, "authentication_password"), "passwordNotAscii", "passwordTooLong"),
  );
}

/**
 * MTU and MRU. A stored MTU below the range must not block an unrelated edit,
 * so the range applies to a changed MTU only. An MRU above the effective MTU
 * (the field, or the device default while unset) fails the commit.
 */
function mtuProblem(n: PppoeForm, stored: PppoeForm, caps: Caps): PppoeProblem | null {
  const mtuChanged = n.mtu !== stored.mtu;
  const ranges = first(
    mtuChanged ? rangeProblem(n.mtu, MTU_RANGE, "mtuRange") : null,
    rangeProblem(n.mru, MRU_RANGE, "mruRange"),
  );
  if (ranges) return ranges;
  if (!n.mru || (!mtuChanged && n.mru === stored.mru)) return null;
  const effective = n.mtu || pppoeDefault(caps, "mtu");
  if (!DIGITS_RE.test(effective)) return null;
  return Number(n.mru) > Number(effective) ? problem("mruAboveMtu", { mtu: effective }) : null;
}

/** The prefix-delegation rows: ids, lengths and delegated interfaces. */
function pdProblem(rows: PppoePdInstanceForm[]): PppoeProblem | null {
  const seen = new Set<string>();
  for (const row of rows) {
    const instance = row.instance;
    // A row whose id was cleared still holds data: refuse it rather than drop it.
    if (!instance) return problem("pdInstanceRequired");
    if (!DIGITS_RE.test(instance)) return problem("pdInstanceInvalid", { instance });
    if (seen.has(instance)) return problem("pdInstanceDuplicate", { instance });
    seen.add(instance);
    const length = rangeProblem(row.length, PD_LENGTH_RANGE, "pdLengthRange", { instance });
    if (length) return length;
    const names = new Set<string>();
    for (const iface of row.interfaces) {
      const name = iface.name;
      if (!name) return problem("pdInterfaceRequired", { instance });
      if (names.has(name)) return problem("pdInterfaceDuplicate", { instance, name });
      names.add(name);
      if (iface.address && !DIGITS_RE.test(iface.address)) return problem("pdAddressInvalid", { instance, name });
      const sla = rangeProblem(iface.sla_id, SLA_ID_RANGE, "pdSlaIdRange", { instance, name });
      if (sla) return sla;
    }
  }
  return null;
}

/** The device state a save is checked against, beyond the interface itself. */
export interface PppoeSaveContext {
  /** Names of the configured PPPoE interfaces, for the Add-mode duplicate check. */
  existingNames?: string[];
}

/** The first reason the lab would reject this save, or null. */
export function pppoeProblem(
  original: PppoeInterface | null,
  form: PppoeForm,
  caps: Caps,
  ctx: PppoeSaveContext = {},
): PppoeProblem | null {
  const { before: stored, after: n } = sides(original, form, caps);
  const ownName = original ? original.name : n.name;

  // Basic
  if (!original) {
    if (!n.name) return problem("nameRequired");
    if (!INTERFACE_NAME_RE.test(n.name)) return problem("namePattern");
    if ((ctx.existingNames ?? []).includes(n.name)) return problem("nameExists", { name: n.name });
  }
  if (n.description.length > DESCRIPTION_MAX) return problem("descriptionTooLong", { max: DESCRIPTION_MAX });
  if (!n.source_interface) return problem("sourceInterfaceRequired");
  if (n.access_concentrator && !ACCESS_CONCENTRATOR_RE.test(n.access_concentrator)) {
    return problem("accessConcentratorInvalid");
  }
  if (n.service_name && !SERVICE_NAME_RE.test(n.service_name)) return problem("serviceNameInvalid");
  if (n.redirect === ownName) return problem("redirectSelf");

  // PPP
  const ppp = first(authenticationProblem(n, stored, caps), mtuProblem(n, stored, caps));
  if (ppp) return ppp;
  if (n.local_address && !isIPv4Address(n.local_address)) return problem("localAddressInvalid", { value: n.local_address });
  if (n.remote_address && !isIPv4Address(n.remote_address)) {
    return problem("remoteAddressInvalid", { value: n.remote_address });
  }
  const timers = first(
    rangeProblem(n.holdoff, HOLDOFF_RANGE, "holdoffRange"),
    rangeProblem(n.idle_timeout, IDLE_TIMEOUT_RANGE, "idleTimeoutRange"),
  );
  if (timers) return timers;
  if (n.host_uniq && !HOST_UNIQ_RE.test(n.host_uniq)) return problem("hostUniqInvalid", { max: HOST_UNIQ_MAX_BYTES });

  // Routing
  if (n.connect_on_demand && n.vrf) return problem("onDemandWithVrf");
  const distance = rangeProblem(n.default_route_distance, DEFAULT_ROUTE_DISTANCE_RANGE, "defaultRouteDistanceRange");
  if (distance) return distance;

  // IP / IPv6
  const ip = first(
    adjustMssProblem(n.ip_adjust_mss, "ipAdjustMssRange"),
    adjustMssProblem(n.ipv6_adjust_mss, "ipv6AdjustMssRange"),
  );
  if (ip) return ip;
  if (n.ipv6_address_interface_identifier && !isInterfaceIdentifier(n.ipv6_address_interface_identifier)) {
    return problem("interfaceIdentifierInvalid");
  }

  // DHCPv6
  if (n.dhcpv6_duid && !DUID_RE.test(n.dhcpv6_duid)) return problem("duidInvalid");
  const pd = pdProblem(n.pd);
  if (pd) return pd;

  // Mirror / redirect
  if (n.mirror_ingress === ownName || n.mirror_egress === ownName) return problem("mirrorSelf");
  if ((n.mirror_ingress || n.mirror_egress) && n.redirect) return problem("mirrorWithRedirect");
  return null;
}
