import type {
  BatchOperation,
  MplsLdpConfig,
  MplsLdpFilter,
  MplsLdpInterface,
  MplsLdpNeighbor,
  MplsLdpParameters,
  MplsLdpTargetedNeighbor,
  MplsParameters,
  MplsRanges,
} from "./mpls";
import { inRange, wholeOrNull, type NumberRange } from "../validators/number-range";
import { flag, leaf } from "./pim-save-ops";
import { canonicalPrefix, isFamilyAddress } from "../validators/ip-address";
import { isIPv4Address } from "../validators/ipv4-address";
import { isIPv6Address } from "../validators/ipv6-address";
import { withPendingValue } from "../multi-value-pending";

/** What GET /config returns for a stored neighbor password. Never sent back. */
export const MASKED_SECRET = "***";

export const MPLS_FAMILIES = ["ipv4", "ipv6"] as const;
export type MplsFamily = (typeof MPLS_FAMILIES)[number];

/** The family name shown in messages (a protocol name, not translated). */
export const FAMILY_LABELS: Record<MplsFamily, string> = { ipv4: "IPv4", ipv6: "IPv6" };

type NoValues = Record<string, never>;

function text(value: string | number | null | undefined): string {
  return value == null ? "" : String(value).trim();
}

function orNull(value: string | number | null | undefined): string | null {
  const trimmed = text(value);
  return trimmed === "" ? null : trimmed;
}

/** Normalized number field outside its range (unset is never out of range). */
function badCount(value: string | null, range: NumberRange): boolean {
  return value !== null && !inRange(value, range);
}

function range(values: NumberRange): NumberRange {
  return { min: values.min, max: values.max };
}

/** Trimmed, blank-free values, de-duplicated by `key` (the first spelling wins). */
function uniqueValues(values: readonly string[], key: (value: string) => string = (value) => value): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = text(raw);
    if (!value || seen.has(key(value))) continue;
    seen.add(key(value));
    out.push(value);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Drafts (the forms' raw field values) and the one normalizer each
// ---------------------------------------------------------------------------

export interface MplsParametersDraft {
  maximum_ttl: string;
  no_propagate_ttl: boolean;
}

export interface MplsParametersSettings {
  maximum_ttl: string | null;
  no_propagate_ttl: boolean;
}

export function mplsParametersDraft(parameters: MplsParameters): MplsParametersDraft {
  return { maximum_ttl: text(parameters.maximum_ttl), no_propagate_ttl: parameters.no_propagate_ttl };
}

export function normalizeParametersDraft(draft: MplsParametersDraft): MplsParametersSettings {
  return { maximum_ttl: wholeOrNull(draft.maximum_ttl), no_propagate_ttl: draft.no_propagate_ttl };
}

export const DISCOVERY_TIMERS = [
  "hello_ipv4_holdtime",
  "hello_ipv4_interval",
  "hello_ipv6_holdtime",
  "hello_ipv6_interval",
  "session_ipv4_holdtime",
  "session_ipv6_holdtime",
] as const;
export type DiscoveryTimer = (typeof DISCOVERY_TIMERS)[number];

/** Which capability range bounds each discovery timer. */
export const DISCOVERY_TIMER_RANGES: Record<DiscoveryTimer, keyof MplsRanges> = {
  hello_ipv4_holdtime: "hello_timer",
  hello_ipv4_interval: "hello_timer",
  hello_ipv6_holdtime: "hello_timer",
  hello_ipv6_interval: "hello_timer",
  session_ipv4_holdtime: "session_holdtime",
  session_ipv6_holdtime: "session_holdtime",
};

export const LDP_PARAMETER_FLAGS = ["cisco_interop_tlv", "ordered_control", "transport_prefer_ipv4"] as const;

export interface MplsLdpGeneralDraft {
  router_id: string;
  timers: Record<DiscoveryTimer, string>;
  transport_ipv4_address: string;
  transport_ipv6_address: string;
  parameters: MplsLdpParameters;
}

export interface MplsLdpGeneralSettings {
  router_id: string | null;
  timers: Record<DiscoveryTimer, string | null>;
  transport_ipv4_address: string | null;
  transport_ipv6_address: string | null;
  parameters: MplsLdpParameters;
}

function mapTimers<T>(fn: (key: DiscoveryTimer) => T): Record<DiscoveryTimer, T> {
  return Object.fromEntries(DISCOVERY_TIMERS.map((key) => [key, fn(key)])) as Record<DiscoveryTimer, T>;
}

export function mplsLdpGeneralDraft(ldp: MplsLdpConfig): MplsLdpGeneralDraft {
  return {
    router_id: text(ldp.router_id),
    timers: mapTimers((key) => text(ldp.discovery[key])),
    transport_ipv4_address: text(ldp.discovery.transport_ipv4_address),
    transport_ipv6_address: text(ldp.discovery.transport_ipv6_address),
    parameters: { ...ldp.parameters },
  };
}

export function normalizeLdpGeneralDraft(draft: MplsLdpGeneralDraft): MplsLdpGeneralSettings {
  return {
    router_id: orNull(draft.router_id),
    timers: mapTimers((key) => wholeOrNull(draft.timers[key])),
    transport_ipv4_address: orNull(draft.transport_ipv4_address),
    transport_ipv6_address: orNull(draft.transport_ipv6_address),
    parameters: { ...draft.parameters },
  };
}

export interface MplsFilterDraft {
  filter_access_list: string;
  neighbor_access_list: string;
}

export interface MplsFilterSettings {
  filter_access_list: string | null;
  neighbor_access_list: string | null;
}

export interface MplsLdpFiltersDraft {
  allocation: Record<MplsFamily, string>;
  export: Record<MplsFamily, MplsFilterDraft & { explicit_null: boolean }>;
  import: Record<MplsFamily, MplsFilterDraft>;
}

export interface MplsLdpFiltersSettings {
  allocation: Record<MplsFamily, string | null>;
  export: Record<MplsFamily, MplsFilterSettings & { explicit_null: boolean }>;
  import: Record<MplsFamily, MplsFilterSettings>;
}

function filterDraft(filter: MplsLdpFilter): MplsFilterDraft {
  return { filter_access_list: text(filter.filter_access_list), neighbor_access_list: text(filter.neighbor_access_list) };
}

function normalizeFilter(filter: MplsFilterDraft): MplsFilterSettings {
  return { filter_access_list: wholeOrNull(filter.filter_access_list), neighbor_access_list: wholeOrNull(filter.neighbor_access_list) };
}

export function mplsLdpFiltersDraft(ldp: MplsLdpConfig): MplsLdpFiltersDraft {
  return {
    allocation: { ipv4: text(ldp.allocation.ipv4_access_list), ipv6: text(ldp.allocation.ipv6_access_list) },
    export: {
      ipv4: { explicit_null: ldp.export.ipv4_explicit_null, ...filterDraft(ldp.export.ipv4_export_filter) },
      ipv6: { explicit_null: ldp.export.ipv6_explicit_null, ...filterDraft(ldp.export.ipv6_export_filter) },
    },
    import: {
      ipv4: filterDraft(ldp.ldp_import.ipv4_import_filter),
      ipv6: filterDraft(ldp.ldp_import.ipv6_import_filter),
    },
  };
}

export function normalizeLdpFiltersDraft(draft: MplsLdpFiltersDraft): MplsLdpFiltersSettings {
  const exportFamily = (family: MplsFamily) => ({
    explicit_null: draft.export[family].explicit_null,
    ...normalizeFilter(draft.export[family]),
  });
  return {
    allocation: { ipv4: wholeOrNull(draft.allocation.ipv4), ipv6: wholeOrNull(draft.allocation.ipv6) },
    export: { ipv4: exportFamily("ipv4"), ipv6: exportFamily("ipv6") },
    import: { ipv4: normalizeFilter(draft.import.ipv4), ipv6: normalizeFilter(draft.import.ipv6) },
  };
}

export interface MplsTargetedDraft {
  enable: boolean;
  addresses: string[];
  hello_holdtime: string;
  hello_interval: string;
}

export interface MplsTargetedSettings {
  enable: boolean;
  addresses: string[];
  hello_holdtime: string | null;
  hello_interval: string | null;
}

export type MplsLdpTargetedDraft = Record<MplsFamily, MplsTargetedDraft>;
export type MplsLdpTargetedSettings = Record<MplsFamily, MplsTargetedSettings>;

function targetedOf(ldp: MplsLdpConfig, family: MplsFamily): MplsLdpTargetedNeighbor {
  return family === "ipv4" ? ldp.targeted_neighbor_ipv4 : ldp.targeted_neighbor_ipv6;
}

export function mplsLdpTargetedDraft(ldp: MplsLdpConfig): MplsLdpTargetedDraft {
  const family = (f: MplsFamily): MplsTargetedDraft => {
    const stored = targetedOf(ldp, f);
    return {
      enable: stored.enable,
      addresses: [...stored.addresses],
      hello_holdtime: text(stored.hello_holdtime),
      hello_interval: text(stored.hello_interval),
    };
  };
  return { ipv4: family("ipv4"), ipv6: family("ipv6") };
}

/** The text still in each family's address add box. */
export type MplsLdpTargetedTyped = Record<MplsFamily, string>;

export const NO_TARGETED_TYPED: MplsLdpTargetedTyped = { ipv4: "", ipv6: "" };

export function normalizeLdpTargetedDraft(draft: MplsLdpTargetedDraft): MplsLdpTargetedSettings {
  const family = (f: MplsFamily): MplsTargetedSettings => ({
    enable: draft[f].enable,
    addresses: uniqueValues(draft[f].addresses, canonicalPrefix),
    hello_holdtime: wholeOrNull(draft[f].hello_holdtime),
    hello_interval: wholeOrNull(draft[f].hello_interval),
  });
  return { ipv4: family("ipv4"), ipv6: family("ipv6") };
}

export interface MplsLdpNeighborDraft {
  address: string;
  /** Loads the mask when a password is stored; left as is, nothing is sent. */
  password: string;
  session_holdtime: string;
  ttl_security: string;
}

export interface MplsLdpNeighborSettings {
  address: string;
  password: string | null;
  session_holdtime: string | null;
  ttl_security: string | null;
}

export function mplsLdpNeighborDraft(entry: MplsLdpNeighbor | null): MplsLdpNeighborDraft {
  return {
    address: entry?.address ?? "",
    password: entry?.password ?? "",
    session_holdtime: text(entry?.session_holdtime),
    ttl_security: text(entry?.ttl_security),
  };
}

export function normalizeLdpNeighborDraft(draft: MplsLdpNeighborDraft): MplsLdpNeighborSettings {
  return {
    address: text(draft.address),
    // Kept as typed: a space at either end is part of the password (the check rejects it).
    password: draft.password.trim() === "" ? null : draft.password,
    session_holdtime: wholeOrNull(draft.session_holdtime),
    ttl_security: wholeOrNull(draft.ttl_security),
  };
}

export interface MplsLdpSetupDraft {
  router_id: string;
  interfaces: string[];
  transport_ipv4_address: string;
  transport_ipv6_address: string;
}

export interface MplsLdpSetupSettings {
  router_id: string | null;
  interfaces: string[];
  transport_ipv4_address: string | null;
  transport_ipv6_address: string | null;
}

export function mplsLdpSetupDraft(): MplsLdpSetupDraft {
  return { router_id: "", interfaces: [], transport_ipv4_address: "", transport_ipv6_address: "" };
}

export function normalizeLdpSetupDraft(draft: MplsLdpSetupDraft): MplsLdpSetupSettings {
  return {
    router_id: orNull(draft.router_id),
    interfaces: uniqueValues(draft.interfaces),
    transport_ipv4_address: orNull(draft.transport_ipv4_address),
    transport_ipv6_address: orNull(draft.transport_ipv6_address),
  };
}

// ---------------------------------------------------------------------------
// Save checks: the first reason the lab would reject the save, or null.
// An untouched form is never blocked (its Save stays disabled).
// ---------------------------------------------------------------------------

export type MplsParametersProblem = { key: "maximumTtlRange"; values: NumberRange };

export function mplsParametersProblem(
  original: MplsParameters,
  draft: MplsParametersDraft,
  ranges: MplsRanges,
): MplsParametersProblem | null {
  const updated = normalizeParametersDraft(draft);
  if (mplsParametersSaveOps(original, updated).length === 0) return null;
  if (badCount(updated.maximum_ttl, ranges.maximum_ttl)) return { key: "maximumTtlRange", values: range(ranges.maximum_ttl) };
  return null;
}

type RouterIdProblem = { key: "routerIdRequired"; values: NoValues } | { key: "routerIdInvalid"; values: NoValues };

type TransportProblem =
  | { key: "transportRequired"; values: NoValues }
  | { key: "transportIpv4Invalid"; values: NoValues }
  | { key: "transportIpv6Invalid"; values: NoValues };

/** Discovery timer keys in camel case (`helloIpv4HoldtimeRange`). */
type CamelTimer<S extends string> = S extends `${infer H}_${infer T}` ? `${H}${Capitalize<CamelTimer<T>>}` : S;
export type DiscoveryTimerProblemKey = `${CamelTimer<DiscoveryTimer>}Range`;

const TIMER_PROBLEM_KEYS: Record<DiscoveryTimer, DiscoveryTimerProblemKey> = {
  hello_ipv4_holdtime: "helloIpv4HoldtimeRange",
  hello_ipv4_interval: "helloIpv4IntervalRange",
  hello_ipv6_holdtime: "helloIpv6HoldtimeRange",
  hello_ipv6_interval: "helloIpv6IntervalRange",
  session_ipv4_holdtime: "sessionIpv4HoldtimeRange",
  session_ipv6_holdtime: "sessionIpv6HoldtimeRange",
};

export type MplsLdpGeneralProblem =
  | RouterIdProblem
  | TransportProblem
  | { key: DiscoveryTimerProblemKey; values: NumberRange };

function routerIdProblem(routerId: string | null): RouterIdProblem | null {
  if (routerId === null) return { key: "routerIdRequired", values: {} };
  if (!isIPv4Address(routerId)) return { key: "routerIdInvalid", values: {} };
  return null;
}

/** LDP verify needs at least one transport address; each is a plain address. */
function transportProblem(ipv4: string | null, ipv6: string | null): TransportProblem | null {
  if (ipv4 === null && ipv6 === null) return { key: "transportRequired", values: {} };
  if (ipv4 !== null && !isIPv4Address(ipv4)) return { key: "transportIpv4Invalid", values: {} };
  if (ipv6 !== null && !isIPv6Address(ipv6)) return { key: "transportIpv6Invalid", values: {} };
  return null;
}

export function mplsLdpGeneralProblem(
  original: MplsLdpConfig,
  draft: MplsLdpGeneralDraft,
  ranges: MplsRanges,
): MplsLdpGeneralProblem | null {
  const updated = normalizeLdpGeneralDraft(draft);
  // A cleared router id sends nothing (it is never deleted), so it counts as an edit here.
  const clearedRouterId = updated.router_id === null && original.router_id !== null;
  if (!clearedRouterId && mplsLdpGeneralSaveOps(original, updated).length === 0) return null;
  const routerId = routerIdProblem(updated.router_id);
  if (routerId) return routerId;
  for (const key of DISCOVERY_TIMERS) {
    const bounds = ranges[DISCOVERY_TIMER_RANGES[key]];
    if (badCount(updated.timers[key], bounds)) return { key: TIMER_PROBLEM_KEYS[key], values: range(bounds) };
  }
  return transportProblem(updated.transport_ipv4_address, updated.transport_ipv6_address);
}

export type FilterField =
  | "allocationIpv4"
  | "allocationIpv6"
  | "exportIpv4Filter"
  | "exportIpv4Neighbor"
  | "exportIpv6Filter"
  | "exportIpv6Neighbor"
  | "importIpv4Filter"
  | "importIpv4Neighbor"
  | "importIpv6Filter"
  | "importIpv6Neighbor";

export type MplsLdpFiltersProblem = { key: `${FilterField}Range`; values: NumberRange };

export function mplsLdpFiltersProblem(
  original: MplsLdpConfig,
  draft: MplsLdpFiltersDraft,
  ranges: MplsRanges,
): MplsLdpFiltersProblem | null {
  const updated = normalizeLdpFiltersDraft(draft);
  if (mplsLdpFiltersSaveOps(original, updated).length === 0) return null;
  const bounds = ranges.access_list;
  const fields: [FilterField, string | null][] = [
    ["allocationIpv4", updated.allocation.ipv4],
    ["allocationIpv6", updated.allocation.ipv6],
    ["exportIpv4Filter", updated.export.ipv4.filter_access_list],
    ["exportIpv4Neighbor", updated.export.ipv4.neighbor_access_list],
    ["exportIpv6Filter", updated.export.ipv6.filter_access_list],
    ["exportIpv6Neighbor", updated.export.ipv6.neighbor_access_list],
    ["importIpv4Filter", updated.import.ipv4.filter_access_list],
    ["importIpv4Neighbor", updated.import.ipv4.neighbor_access_list],
    ["importIpv6Filter", updated.import.ipv6.filter_access_list],
    ["importIpv6Neighbor", updated.import.ipv6.neighbor_access_list],
  ];
  for (const [field, value] of fields) {
    if (badCount(value, bounds)) return { key: `${field}Range`, values: range(bounds) };
  }
  return null;
}

export type MplsLdpTargetedProblem =
  | { key: "targetedAddressInvalid"; values: { family: string; address: string } }
  | { key: "targetedAddressDuplicate"; values: { family: string; address: string } }
  | { key: "targetedHoldtimeRange"; values: { family: string; min: number; max: number } }
  | { key: "targetedIntervalRange"; values: { family: string; min: number; max: number } };

/**
 * An address equal to its family's `unchecked` text (still being typed) counts as present, but
 * its own check waits.
 */
export function mplsLdpTargetedProblem(
  original: MplsLdpConfig,
  draft: MplsLdpTargetedDraft,
  ranges: MplsRanges,
  unchecked: Partial<MplsLdpTargetedTyped> = {},
): MplsLdpTargetedProblem | null {
  const updated = normalizeLdpTargetedDraft(draft);
  if (mplsLdpTargetedSaveOps(original, updated).length === 0) return null;
  const bounds = ranges.hello_timer;
  for (const family of MPLS_FAMILIES) {
    const label = FAMILY_LABELS[family];
    const seen = new Set<string>();
    for (const raw of draft[family].addresses) {
      const address = text(raw);
      if (!address || address === unchecked[family]) continue;
      if (!isFamilyAddress(address, family)) {
        return { key: "targetedAddressInvalid", values: { family: label, address } };
      }
      if (seen.has(canonicalPrefix(address))) return { key: "targetedAddressDuplicate", values: { family: label, address } };
      seen.add(canonicalPrefix(address));
    }
    const values = updated[family];
    if (badCount(values.hello_holdtime, bounds)) {
      return { key: "targetedHoldtimeRange", values: { family: label, ...range(bounds) } };
    }
    if (badCount(values.hello_interval, bounds)) {
      return { key: "targetedIntervalRange", values: { family: label, ...range(bounds) } };
    }
  }
  return null;
}

/** The modal's check with the text still in each family's address add box (`typed`), which is saved too. */
export interface MplsLdpTargetedTypedCheck {
  /** The draft with each typed address joined, as Save sends it. */
  submitted: MplsLdpTargetedDraft;
  /** What Save refuses. */
  onSave: MplsLdpTargetedProblem | null;
  /** What the dialog shows while editing: an error caused only by an unfinished typed address waits for Save. */
  shown: MplsLdpTargetedProblem | null;
}

export function mplsLdpTargetedTypedCheck(
  original: MplsLdpConfig,
  draft: MplsLdpTargetedDraft,
  typed: MplsLdpTargetedTyped,
  ranges: MplsRanges,
): MplsLdpTargetedTypedCheck {
  // Typed text is merged by the key the check and the emit compare an address by.
  const family = (f: MplsFamily): MplsTargetedDraft => ({
    ...draft[f],
    addresses: withPendingValue(draft[f].addresses, typed[f], canonicalPrefix),
  });
  const submitted: MplsLdpTargetedDraft = { ipv4: family("ipv4"), ipv6: family("ipv6") };
  // Text the merge did not add (blank, or a listed address in any spelling) is no unfinished
  // address: the listed one is checked as usual.
  const unfinished = (f: MplsFamily) => (submitted[f].addresses === draft[f].addresses ? "" : typed[f].trim());
  return {
    submitted,
    onSave: mplsLdpTargetedProblem(original, submitted, ranges),
    shown: mplsLdpTargetedProblem(original, submitted, ranges, { ipv4: unfinished("ipv4"), ipv6: unfinished("ipv6") }),
  };
}

export type MplsLdpNeighborProblem =
  | { key: "neighborAddressRequired"; values: NoValues }
  | { key: "neighborAddressInvalid"; values: { address: string } }
  | { key: "neighborExists"; values: { address: string } }
  | { key: "neighborPasswordWhitespace"; values: { address: string } }
  | { key: "neighborPasswordMasked"; values: { address: string } }
  | { key: "neighborHoldtimeRange"; values: { address: string; min: number; max: number } }
  | { key: "neighborTtlSecurityRange"; values: { address: string; min: number; max: number } };

/** `existing` are the configured neighbor addresses (Add rejects a taken one). */
export function mplsLdpNeighborProblem(
  original: MplsLdpNeighbor | null,
  draft: MplsLdpNeighborDraft,
  existing: readonly string[],
  ranges: MplsRanges,
): MplsLdpNeighborProblem | null {
  const updated = normalizeLdpNeighborDraft(draft);
  // A typed mask sends nothing (the mask is never sent), so it counts as an edit here.
  const typedMask = updated.password === MASKED_SECRET && original?.password !== MASKED_SECRET;
  if (original === null) {
    const blank = normalizeLdpNeighborDraft(mplsLdpNeighborDraft(null));
    if (JSON.stringify(updated) === JSON.stringify(blank)) return null;
  } else if (!typedMask && mplsLdpNeighborSaveOps(original, updated).length === 0) {
    return null;
  }
  const address = original?.address ?? updated.address;
  if (!address) return { key: "neighborAddressRequired", values: {} };
  if (!isIPv4Address(address)) return { key: "neighborAddressInvalid", values: { address } };
  if (original === null && existing.includes(address)) return { key: "neighborExists", values: { address } };
  const password = updated.password;
  if (password !== null) {
    // FRR renders `neighbor X password a b`, which fails at apply on both labs;
    // a space at either end is rejected too rather than trimmed away.
    if (/\s/.test(password)) return { key: "neighborPasswordWhitespace", values: { address } };
    if (typedMask) return { key: "neighborPasswordMasked", values: { address } };
  }
  if (badCount(updated.session_holdtime, ranges.session_holdtime)) {
    return { key: "neighborHoldtimeRange", values: { address, ...range(ranges.session_holdtime) } };
  }
  if (badCount(updated.ttl_security, ranges.ttl_security_hops)) {
    return { key: "neighborTtlSecurityRange", values: { address, ...range(ranges.ttl_security_hops) } };
  }
  return null;
}

export type MplsLdpInterfaceDeleteProblem = { key: "ldpInterfaceLast"; values: { name: string } };

/** LDP verify needs one interface: the last one goes only with Remove LDP. */
export function mplsLdpInterfaceDeleteProblem(
  name: string,
  ldp: MplsLdpConfig,
): MplsLdpInterfaceDeleteProblem | null {
  return ldp.interfaces.every((iface) => iface.name === name) ? { key: "ldpInterfaceLast", values: { name } } : null;
}

export type MplsLdpSetupProblem =
  | RouterIdProblem
  | TransportProblem
  | { key: "setupInterfaceRequired"; values: NoValues };

export function mplsLdpSetupProblem(draft: MplsLdpSetupDraft): MplsLdpSetupProblem | null {
  const updated = normalizeLdpSetupDraft(draft);
  if (JSON.stringify(updated) === JSON.stringify(normalizeLdpSetupDraft(mplsLdpSetupDraft()))) return null;
  const routerId = routerIdProblem(updated.router_id);
  if (routerId) return routerId;
  if (updated.interfaces.length === 0) return { key: "setupInterfaceRequired", values: {} };
  return transportProblem(updated.transport_ipv4_address, updated.transport_ipv6_address);
}

// ---------------------------------------------------------------------------
// Emits. A save deletes the highest container it leaves empty (when the
// original had something there) instead of the leaves under it; otherwise it
// sets changed leaves and deletes cleared ones.
// ---------------------------------------------------------------------------

function filled(values: readonly (string | number | boolean | null)[]): boolean {
  return values.some((value) => value !== null && value !== false);
}

/** Deletes the container when the save empties it, else runs the per-leaf emit. */
function section(ops: BatchOperation[], deleteOp: string, had: boolean, has: boolean, leaves: () => void): void {
  if (had && !has) ops.push({ op: deleteOp });
  else leaves();
}

export function mplsInterfaceAddOps(name: string): BatchOperation[] {
  return [{ op: "set_interface", value: name }];
}

export function mplsDeleteInterfaceOps(name: string): BatchOperation[] {
  return [{ op: "delete_interface", value: name }];
}

export function mplsParametersSaveOps(original: MplsParameters, updated: MplsParametersSettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const had = filled([original.maximum_ttl, original.no_propagate_ttl]);
  const has = filled([updated.maximum_ttl, updated.no_propagate_ttl]);
  section(ops, "delete_parameters", had, has, () => {
    leaf(ops, "set_parameters_maximum_ttl", "delete_parameters_maximum_ttl", undefined, original.maximum_ttl, updated.maximum_ttl);
    flag(
      ops,
      "set_parameters_no_propagate_ttl",
      "delete_parameters_no_propagate_ttl",
      undefined,
      original.no_propagate_ttl,
      updated.no_propagate_ttl,
    );
  });
  return ops;
}

/** Router id, every interface and the transport addresses in one batch. */
export function mplsLdpSetupOps(settings: MplsLdpSetupSettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (settings.router_id !== null) ops.push({ op: "set_ldp_router_id", value: settings.router_id });
  for (const name of settings.interfaces) ops.push({ op: "set_ldp_interface", value: name });
  if (settings.transport_ipv4_address !== null) {
    ops.push({ op: "set_ldp_discovery_transport_ipv4_address", value: settings.transport_ipv4_address });
  }
  if (settings.transport_ipv6_address !== null) {
    ops.push({ op: "set_ldp_discovery_transport_ipv6_address", value: settings.transport_ipv6_address });
  }
  return ops;
}

/**
 * Router id, discovery and LDP parameters. The router id is required by LDP
 * verify, so a set replaces it and it is never deleted; `discovery` always
 * keeps a transport address, so it is never deleted as a whole.
 */
export function mplsLdpGeneralSaveOps(original: MplsLdpConfig, updated: MplsLdpGeneralSettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (updated.router_id !== null && updated.router_id !== original.router_id) {
    ops.push({ op: "set_ldp_router_id", value: updated.router_id });
  }
  for (const key of DISCOVERY_TIMERS) {
    leaf(ops, `set_ldp_discovery_${key}`, `delete_ldp_discovery_${key}`, undefined, original.discovery[key], updated.timers[key]);
  }
  for (const family of MPLS_FAMILIES) {
    const key = `transport_${family}_address` as const;
    leaf(ops, `set_ldp_discovery_${key}`, `delete_ldp_discovery_${key}`, undefined, original.discovery[key], updated[key]);
  }
  const had = filled(LDP_PARAMETER_FLAGS.map((key) => original.parameters[key]));
  const has = filled(LDP_PARAMETER_FLAGS.map((key) => updated.parameters[key]));
  section(ops, "delete_ldp_parameters", had, has, () => {
    for (const key of LDP_PARAMETER_FLAGS) {
      flag(ops, `set_ldp_parameters_${key}`, `delete_ldp_parameters_${key}`, undefined, original.parameters[key], updated.parameters[key]);
    }
  });
  return ops;
}

/** The stored filters in the settings shape the emit compares against. */
function storedFilters(ldp: MplsLdpConfig): MplsLdpFiltersSettings {
  return normalizeLdpFiltersDraft(mplsLdpFiltersDraft(ldp));
}

function filterFilled(filter: MplsFilterSettings): boolean {
  return filled([filter.filter_access_list, filter.neighbor_access_list]);
}

/**
 * Allocation, export and import. `allocation ipv4|ipv6` holds only its access
 * list, so the family delete is the leaf delete. Clearing one export/import
 * list deletes only that list (#1048).
 */
export function mplsLdpFiltersSaveOps(original: MplsLdpConfig, updated: MplsLdpFiltersSettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const before = storedFilters(original);

  section(ops, "delete_ldp_allocation", filled(MPLS_FAMILIES.map((f) => before.allocation[f])),
    filled(MPLS_FAMILIES.map((f) => updated.allocation[f])), () => {
      for (const family of MPLS_FAMILIES) {
        leaf(
          ops,
          `set_ldp_allocation_${family}_access_list`,
          `delete_ldp_allocation_${family}`,
          undefined,
          before.allocation[family],
          updated.allocation[family],
        );
      }
    });

  const exportFilled = (entry: MplsLdpFiltersSettings["export"][MplsFamily]) => entry.explicit_null || filterFilled(entry);
  section(ops, "delete_ldp_export", MPLS_FAMILIES.some((f) => exportFilled(before.export[f])),
    MPLS_FAMILIES.some((f) => exportFilled(updated.export[f])), () => {
      for (const family of MPLS_FAMILIES) {
        const b = before.export[family];
        const a = updated.export[family];
        const prefix = `ldp_export_${family}`;
        section(ops, `delete_${prefix}`, exportFilled(b), exportFilled(a), () => {
          flag(ops, `set_${prefix}_explicit_null`, `delete_${prefix}_explicit_null`, undefined, b.explicit_null, a.explicit_null);
          section(ops, `delete_${prefix}_filter`, filterFilled(b), filterFilled(a), () => {
            for (const list of ["filter_access_list", "neighbor_access_list"] as const) {
              leaf(ops, `set_${prefix}_${list}`, `delete_${prefix}_${list}`, undefined, b[list], a[list]);
            }
          });
        });
      }
    });

  section(ops, "delete_ldp_import", MPLS_FAMILIES.some((f) => filterFilled(before.import[f])),
    MPLS_FAMILIES.some((f) => filterFilled(updated.import[f])), () => {
      for (const family of MPLS_FAMILIES) {
        const b = before.import[family];
        const a = updated.import[family];
        const prefix = `ldp_import_${family}`;
        section(ops, `delete_${prefix}`, filterFilled(b), filterFilled(a), () => {
          for (const list of ["filter_access_list", "neighbor_access_list"] as const) {
            leaf(ops, `set_${prefix}_${list}`, `delete_${prefix}_${list}`, undefined, b[list], a[list]);
          }
        });
      }
    });

  return ops;
}

function targetedFilled(entry: MplsLdpTargetedNeighbor | MplsTargetedSettings): boolean {
  return entry.enable || entry.addresses.length > 0 || filled([entry.hello_holdtime, entry.hello_interval]);
}

/** Both targeted-neighbor families. Addresses are `multi:`: removed ones deleted (stored text), added ones set. */
export function mplsLdpTargetedSaveOps(original: MplsLdpConfig, updated: MplsLdpTargetedSettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  section(ops, "delete_ldp_targeted_neighbor", MPLS_FAMILIES.some((f) => targetedFilled(targetedOf(original, f))),
    MPLS_FAMILIES.some((f) => targetedFilled(updated[f])), () => {
      for (const family of MPLS_FAMILIES) {
        const b = targetedOf(original, family);
        const a = updated[family];
        const prefix = `ldp_targeted_neighbor_${family}`;
        section(ops, `delete_${prefix}`, targetedFilled(b), targetedFilled(a), () => {
          flag(ops, `set_${prefix}_enable`, `delete_${prefix}_enable`, undefined, b.enable, a.enable);
          const kept = new Set(a.addresses.map(canonicalPrefix));
          const had = new Set(b.addresses.map(canonicalPrefix));
          for (const address of b.addresses) {
            if (!kept.has(canonicalPrefix(address))) ops.push({ op: `delete_${prefix}_address`, value: address });
          }
          for (const address of a.addresses) {
            if (!had.has(canonicalPrefix(address))) ops.push({ op: `set_${prefix}_address`, value: address });
          }
          leaf(ops, `set_${prefix}_hello_holdtime`, `delete_${prefix}_hello_holdtime`, undefined, b.hello_holdtime, a.hello_holdtime);
          leaf(ops, `set_${prefix}_hello_interval`, `delete_${prefix}_hello_interval`, undefined, b.hello_interval, a.hello_interval);
        });
      }
    });
  return ops;
}

/** `ldp interface <if>`: a new one is created, an edit only toggles its flag. */
export function mplsLdpInterfaceSaveOps(original: MplsLdpInterface | null, updated: MplsLdpInterface): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = text(updated.name);
  if (!name) return ops;
  if (original === null) ops.push({ op: "set_ldp_interface", value: name });
  flag(
    ops,
    "set_ldp_interface_disable_hello",
    "delete_ldp_interface_disable_hello",
    name,
    original?.disable_establish_hello,
    updated.disable_establish_hello,
  );
  return ops;
}

export function mplsDeleteLdpInterfaceOps(name: string): BatchOperation[] {
  return [{ op: "delete_ldp_interface", value: name }];
}

/**
 * `ldp neighbor <ipv4>`: a new one is created, an edit sets changed leaves and
 * deletes cleared ones (a neighbor with every leaf cleared stays). The mask is
 * never sent: left as loaded it sends nothing.
 */
export function mplsLdpNeighborSaveOps(
  original: MplsLdpNeighbor | null,
  updated: MplsLdpNeighborSettings,
): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const address = original?.address ?? updated.address;
  if (!address) return ops;
  if (original === null) ops.push({ op: "set_ldp_neighbor", value: address });
  // Not through leaf(): that trims, and the password is sent exactly as typed.
  const password = updated.password;
  const stored = original?.password ?? null;
  if (password !== MASKED_SECRET && password !== stored) {
    if (password === null) ops.push({ op: "delete_ldp_neighbor_password", value: address });
    else ops.push({ op: "set_ldp_neighbor_password", value: `${address},${password}` });
  }
  leaf(
    ops,
    "set_ldp_neighbor_session_holdtime",
    "delete_ldp_neighbor_session_holdtime",
    address,
    original?.session_holdtime,
    updated.session_holdtime,
  );
  leaf(
    ops,
    "set_ldp_neighbor_ttl_security",
    "delete_ldp_neighbor_ttl_security",
    address,
    original?.ttl_security,
    updated.ttl_security,
  );
  return ops;
}

export function mplsDeleteLdpNeighborOps(address: string): BatchOperation[] {
  return [{ op: "delete_ldp_neighbor", value: address }];
}

/** `delete protocols mpls ldp`. */
export function mplsDeleteLdpOps(): BatchOperation[] {
  return [{ op: "delete_ldp" }];
}

/** `delete protocols mpls`, bare node included. */
export function mplsDeleteOps(): BatchOperation[] {
  return [{ op: "delete_mpls" }];
}
