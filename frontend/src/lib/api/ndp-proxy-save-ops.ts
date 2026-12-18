import type {
  BatchOperation,
  NdpProxyBatchGroup,
  NdpProxyInterface,
  NdpProxyPrefix,
  NumericRange,
} from "./ndp-proxy";
import { isIPv6Address } from "../validators/ipv6-address";
import { isIPv6Prefix } from "../validators/ipv6-prefix";
import { canonicalPrefix } from "../validators/ip-address";

/** `prefix <p> mode` allowed: on both labs; static is the lab default. */
export const PREFIX_MODES = ["static", "auto", "interface"] as const;
export type PrefixMode = (typeof PREFIX_MODES)[number];

function isPrefixMode(value: string | null): value is PrefixMode {
  return (PREFIX_MODES as readonly string[]).includes(value ?? "");
}

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** A typed whole number: blank is null, anything that is not digits is NaN. */
export function parseWhole(value: string): number | null {
  const trimmed = text(value);
  if (!trimmed) return null;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
}

/** A typed whole number outside the range (blank is unset and never out of range). */
export function outOfRange(value: string, range: NumericRange): boolean {
  const n = parseWhole(value);
  return n !== null && (Number.isNaN(n) || n < range.min || n > range.max);
}

// ---------------------------------------------------------------------------
// Drafts (the modals' raw field values) and the one normalizer
// ---------------------------------------------------------------------------

export interface PrefixDraft {
  prefix: string;
  disabled: boolean;
  mode: PrefixMode;
  interface: string;
}

export interface InterfaceDraft {
  name: string;
  disabled: boolean;
  enableRouterBit: boolean;
  timeout: string;
  ttl: string;
  prefixes: PrefixDraft[];
}

export function prefixDraft(prefix: NdpProxyPrefix | null): PrefixDraft {
  return {
    prefix: prefix?.prefix ?? "",
    disabled: prefix?.disabled ?? false,
    // An unset mode is the lab default.
    mode: isPrefixMode(prefix?.mode ?? null) ? (prefix?.mode as PrefixMode) : "static",
    interface: prefix?.interface ?? "",
  };
}

export function interfaceDraft(iface: NdpProxyInterface | null): InterfaceDraft {
  return {
    name: iface?.name ?? "",
    disabled: iface?.disabled ?? false,
    enableRouterBit: iface?.enable_router_bit ?? false,
    timeout: iface?.timeout != null ? String(iface.timeout) : "",
    ttl: iface?.ttl != null ? String(iface.ttl) : "",
    prefixes: (iface?.prefixes ?? []).map(prefixDraft),
  };
}

/** Trimmed prefix; static (the default) is stored as unset. The forwarding interface is kept as loaded: `withPrefixMode` clears it when the user leaves interface mode. */
export function normalizePrefixDraft(draft: PrefixDraft): NdpProxyPrefix {
  return {
    prefix: text(draft.prefix),
    disabled: draft.disabled,
    mode: draft.mode === "static" ? null : draft.mode,
    interface: text(draft.interface) || null,
  };
}

/** The row after the user picks `mode`: leaving interface mode drops the forwarding interface; any other change keeps it. */
export function withPrefixMode(draft: PrefixDraft, mode: PrefixMode): PrefixDraft {
  const leavingInterface = draft.mode === "interface" && mode !== "interface";
  return { ...draft, mode, interface: leavingInterface ? "" : draft.interface };
}

/** What the save check and the emit both read: trimmed names and whole numbers (blank is unset). */
export function normalizeInterfaceDraft(draft: InterfaceDraft): NdpProxyInterface {
  return {
    name: text(draft.name),
    disabled: draft.disabled,
    enable_router_bit: draft.enableRouterBit,
    timeout: parseWhole(draft.timeout),
    ttl: parseWhole(draft.ttl),
    prefixes: draft.prefixes.map(normalizePrefixDraft),
  };
}

// ---------------------------------------------------------------------------
// Save checks
// ---------------------------------------------------------------------------

export type RouteRefreshProblem = { key: "outOfRange"; values: NumericRange };

/** Why the typed route-refresh cannot be saved, or null (blank means the default). */
export function routeRefreshProblem(value: string, range: NumericRange): RouteRefreshProblem | null {
  return outOfRange(value, range) ? { key: "outOfRange", values: range } : null;
}

export type PrefixProblem =
  | { key: "prefixRequired"; values: Record<string, never> }
  | { key: "prefixInvalid"; values: Record<string, never> }
  | { key: "prefixDuplicate"; values: { prefix: string } }
  | { key: "fwdInterfaceRequired"; values: { prefix: string } };

/**
 * Why a prefix row cannot join the interface, or null. `otherPrefixes` are the
 * interface's other rows. The lab tag takes an IPv6 address or prefix.
 */
export function prefixProblem(draft: PrefixDraft, otherPrefixes: readonly string[]): PrefixProblem | null {
  const prefix = normalizePrefixDraft(draft);
  if (!prefix.prefix) return { key: "prefixRequired", values: {} };
  const valid = prefix.prefix.includes("/") ? isIPv6Prefix(prefix.prefix) : isIPv6Address(prefix.prefix);
  if (!valid) return { key: "prefixInvalid", values: {} };
  if (otherPrefixes.some((other) => canonicalPrefix(text(other)) === canonicalPrefix(prefix.prefix))) {
    return { key: "prefixDuplicate", values: { prefix: prefix.prefix } };
  }
  if (draft.mode === "interface" && !prefix.interface) {
    return { key: "fwdInterfaceRequired", values: { prefix: prefix.prefix } };
  }
  return null;
}

export type InterfaceProblem =
  | { key: "interfaceRequired"; values: Record<string, never> }
  | { key: "interfaceExists"; values: { name: string } }
  | { key: "timeoutRange"; values: NumericRange }
  | { key: "ttlRange"; values: NumericRange };

export interface InterfaceRanges {
  timeout: NumericRange;
  ttl: NumericRange;
}

/**
 * The first reason the interface cannot be saved, or null. `existingNames` are
 * the configured interfaces on create; null on edit, where the name is fixed.
 * Prefix rows are checked by `prefixProblem` when they are added or edited.
 */
export function interfaceProblem(
  draft: InterfaceDraft,
  existingNames: readonly string[] | null,
  ranges: InterfaceRanges
): InterfaceProblem | null {
  const name = text(draft.name);
  if (!name) return { key: "interfaceRequired", values: {} };
  if (existingNames !== null && existingNames.includes(name)) {
    return { key: "interfaceExists", values: { name } };
  }
  if (outOfRange(draft.timeout, ranges.timeout)) return { key: "timeoutRange", values: ranges.timeout };
  if (outOfRange(draft.ttl, ranges.ttl)) return { key: "ttlRange", values: ranges.ttl };
  return null;
}

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

function flag(ops: BatchOperation[], set: string, del: string, before: boolean, after: boolean) {
  if (after && !before) ops.push({ op: set });
  else if (!after && before) ops.push({ op: del });
}

function leaf(
  ops: BatchOperation[],
  set: string,
  del: string,
  before: string | null,
  after: string | null
) {
  if (after === before) return;
  if (after !== null) ops.push({ op: set, value: after });
  else ops.push({ op: del });
}

function numberText(value: number | null): string | null {
  return value === null ? null : String(value);
}

/** The global route-refresh change (a set replaces the value; clearing deletes it). */
export function routeRefreshGroups(before: number | null, after: number | null): NdpProxyBatchGroup[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_route_refresh", "delete_route_refresh", numberText(before), numberText(after));
  return ops.length ? [{ interface: null, prefix: null, operations: ops }] : [];
}

function prefixOps(before: NdpProxyPrefix | null, after: NdpProxyPrefix): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!before) ops.push({ op: "set_prefix" });
  flag(ops, "set_prefix_disable", "delete_prefix_disable", before?.disabled ?? false, after.disabled);
  // A loaded explicit `static` and an unset mode are the same lab default.
  const beforeMode = before?.mode && before.mode !== "static" ? before.mode : null;
  leaf(ops, "set_prefix_mode", "delete_prefix_mode", beforeMode, after.mode);
  leaf(ops, "set_prefix_interface", "delete_prefix_interface", before?.interface ?? null, after.interface);
  return ops;
}

/**
 * Every group for creating (`original` null) or editing one interface: only the
 * changed leaves, removed prefixes deleted by id, new prefixes created. Nothing
 * is deleted and re-set, so children the screen does not show stay.
 */
export function interfaceSaveGroups(
  original: NdpProxyInterface | null,
  updated: NdpProxyInterface
): NdpProxyBatchGroup[] {
  const name = updated.name;
  const groups: NdpProxyBatchGroup[] = [];
  const ifaceOps: BatchOperation[] = [];
  if (!original) ifaceOps.push({ op: "set_interface" });
  flag(ifaceOps, "set_interface_disable", "delete_interface_disable", original?.disabled ?? false, updated.disabled);
  flag(
    ifaceOps,
    "set_interface_enable_router_bit",
    "delete_interface_enable_router_bit",
    original?.enable_router_bit ?? false,
    updated.enable_router_bit
  );
  leaf(ifaceOps, "set_interface_timeout", "delete_interface_timeout", numberText(original?.timeout ?? null), numberText(updated.timeout));
  leaf(ifaceOps, "set_interface_ttl", "delete_interface_ttl", numberText(original?.ttl ?? null), numberText(updated.ttl));
  if (ifaceOps.length) groups.push({ interface: name, prefix: null, operations: ifaceOps });

  const before = new Map((original?.prefixes ?? []).map((p) => [p.prefix, p]));
  const after = new Map(updated.prefixes.map((p) => [p.prefix, p]));
  for (const prefix of before.keys()) {
    if (!after.has(prefix)) groups.push({ interface: name, prefix, operations: [{ op: "delete_prefix" }] });
  }
  for (const [prefix, row] of after) {
    const ops = prefixOps(before.get(prefix) ?? null, row);
    if (ops.length) groups.push({ interface: name, prefix, operations: ops });
  }
  return groups;
}

export function interfaceDeleteGroups(name: string): NdpProxyBatchGroup[] {
  return [{ interface: name, prefix: null, operations: [{ op: "delete_interface" }] }];
}

/** `delete service ndp-proxy`, bare node included. */
export function ndpProxyDeleteGroups(): NdpProxyBatchGroup[] {
  return [{ interface: null, prefix: null, operations: [{ op: "delete_ndp_proxy" }] }];
}
