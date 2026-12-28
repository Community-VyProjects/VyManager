import type {
  RipNgBatchOperation,
  RipNgCapabilities,
  RipNgConfig,
  RipNgDistributeListGlobal,
  RipNgDistributeListInterface,
  RipNgInterface,
  RipNgRangeKey,
  RipNgRedistribute,
} from "./ripng";
import { isIPv6Prefix } from "../validators/ipv6-prefix";
import { canonicalPrefix, keyed } from "../validators/ip-address";
import { inRange, type NumberRange } from "../validators/number-range";
import { flag, leaf, text, textOrNull } from "../save-ops";

type Op = RipNgBatchOperation;
type Scalar = string | number | null | undefined;

// ============================================================================
// Normalizers. The save checks and the emit read values through these.
// ============================================================================

// ============================================================================
// Save checks. Bounds come from the builder RANGES served in capabilities.
// ============================================================================

export type RipNgProblemKey =
  | "metricRange"
  | "timerRange"
  | "prefixInvalid"
  | "prefixExists"
  | "selectInterface"
  | "interfaceExists"
  | "selectProtocol"
  | "selectList";

/** A keyed error under ``validation``; min and max fill a range message. */
export interface RipNgProblem {
  key: RipNgProblemKey;
  min?: number;
  max?: number;
}

/** Values for a ``validation.*`` message; a range key always has min and max. */
export function ripngProblemArgs(problem: RipNgProblem): { min: string; max: string } {
  return { min: String(problem.min ?? ""), max: String(problem.max ?? "") };
}

type Caps = Pick<RipNgCapabilities, "ranges"> | null | undefined;

export function ripngRange(caps: Caps, key: RipNgRangeKey): NumberRange | null {
  const range = caps?.ranges?.[key];
  return range && typeof range.min === "number" && typeof range.max === "number" ? range : null;
}

/** A blank value passes; otherwise a plain decimal inside the served range. Without capabilities the builder's own check answers. */
function rangeProblem(caps: Caps, key: RipNgRangeKey, problem: RipNgProblemKey, value: Scalar): RipNgProblem | null {
  const trimmed = textOrNull(value);
  const range = ripngRange(caps, key);
  if (trimmed === null || !range || inRange(trimmed, range)) return null;
  return { key: problem, min: range.min, max: range.max };
}

function first(...problems: (RipNgProblem | null)[]): RipNgProblem | null {
  return problems.find((p) => p !== null) ?? null;
}

// ============================================================================
// Global settings and timers (one commit)
// ============================================================================

/** Timer fields as the overview form holds them (strings) or as GET /config returns them. */
export interface RipNgTimersDraft {
  update?: Scalar;
  timeout?: Scalar;
  garbage_collection?: Scalar;
}

export interface RipNgSettingsDraft {
  default_metric: Scalar;
  route_map: Scalar;
  default_information_originate: boolean;
  timers: RipNgTimersDraft;
}

export function ripngSettingsProblem(draft: RipNgSettingsDraft, caps: Caps): RipNgProblem | null {
  return first(
    rangeProblem(caps, "metric", "metricRange", draft.default_metric),
    rangeProblem(caps, "timer", "timerRange", draft.timers.update),
    rangeProblem(caps, "timer", "timerRange", draft.timers.timeout),
    rangeProblem(caps, "timer", "timerRange", draft.timers.garbage_collection),
  );
}

export function ripngTimersOps(original: RipNgTimersDraft, updated: RipNgTimersDraft): Op[] {
  const ops: Op[] = [];
  const before = [original.update, original.timeout, original.garbage_collection].map(textOrNull);
  const after = [updated.update, updated.timeout, updated.garbage_collection].map(textOrNull);
  // Clearing every timer drops the ``timers`` node instead of leaving it bare.
  if (after.every((v) => v === null)) {
    if (before.some((v) => v !== null)) ops.push({ op: "delete_timers" });
    return ops;
  }
  leaf(ops, "set_timers_update", "delete_timers_update", original.update, updated.update);
  leaf(ops, "set_timers_timeout", "delete_timers_timeout", original.timeout, updated.timeout);
  leaf(ops, "set_timers_garbage_collection", "delete_timers_garbage_collection",
    original.garbage_collection, updated.garbage_collection);
  return ops;
}

export function ripngSettingsOps(original: RipNgConfig, updated: RipNgSettingsDraft): Op[] {
  const ops: Op[] = [];
  leaf(ops, "set_default_metric", "delete_default_metric", original.default_metric, updated.default_metric);
  leaf(ops, "set_route_map", "delete_route_map", original.route_map, updated.route_map);
  flag(ops, "set_default_information_originate", "delete_default_information_originate",
    original.default_information_originate, updated.default_information_originate);
  ops.push(...ripngTimersOps(original.timers, updated.timers));
  return ops;
}

// ============================================================================
// Multi-value lists: network, aggregate-address, route, passive-interface
// ============================================================================

export type RipNgListKind = "network" | "aggregateAddress" | "route" | "passiveInterface";

const LIST_OP: Record<RipNgListKind, string> = {
  network: "network",
  aggregateAddress: "aggregate_address",
  route: "route",
  passiveInterface: "passive_interface",
};

/** `validation.*` key for a value the list would reject, or null. */
export function ripngListProblem(kind: RipNgListKind, items: string[], value: string): RipNgProblem | null {
  const trimmed = text(value);
  const stored = items.map(text);
  if (kind === "passiveInterface") {
    if (!trimmed) return { key: "selectInterface" };
    return stored.includes(trimmed) ? { key: "interfaceExists" } : null;
  }
  if (!isIPv6Prefix(trimmed)) return { key: "prefixInvalid" };
  const key = canonicalPrefix(trimmed);
  return stored.some((item) => canonicalPrefix(item) === key) ? { key: "prefixExists" } : null;
}

/**
 * Fold a typed-but-not-added value into the list. A blank draft leaves the
 * list as is; a bad or duplicate value returns the keyed problem instead.
 */
export function ripngListWithDraft(
  kind: RipNgListKind,
  items: string[],
  draft: string,
): { items: string[]; problem: RipNgProblem | null } {
  const trimmed = text(draft);
  if (!trimmed) return { items, problem: null };
  const problem = ripngListProblem(kind, items, trimmed);
  return problem ? { items, problem } : { items: [...items, trimmed], problem: null };
}

/**
 * Delete the values that left the list and set the new ones; kept values send nothing. Prefixes
 * compare on `canonicalPrefix`, interface names as typed; ops carry the loaded or typed text.
 */
export function ripngListOps(kind: RipNgListKind, original: string[], updated: string[]): Op[] {
  const ops: Op[] = [];
  const index = (values: string[]) =>
    kind === "passiveInterface"
      ? new Map(values.map(text).filter(Boolean).map((value) => [value, value] as const))
      : keyed(values.map(text));
  const before = index(original);
  const after = index(updated);
  for (const [k, value] of before) {
    if (!after.has(k)) ops.push({ op: `delete_${LIST_OP[kind]}`, value });
  }
  for (const [k, value] of after) {
    if (!before.has(k)) ops.push({ op: `set_${LIST_OP[kind]}`, value });
  }
  return ops;
}

// ============================================================================
// Interfaces (split-horizon)
// ============================================================================

const SPLIT_HORIZON_SET: Record<string, string> = {
  disable: "set_interface_split_horizon_disable",
  "poison-reverse": "set_interface_split_horizon_poison_reverse",
};

export function ripngInterfaceProblem(
  original: RipNgInterface | null,
  updated: RipNgInterface,
  configured: string[] = [],
): RipNgProblem | null {
  const name = text(updated.name);
  if (!name) return { key: "selectInterface" };
  if (original === null && configured.map(text).includes(name)) return { key: "interfaceExists" };
  return null;
}

/** Ops for one interface; ``original`` is null on create. The interface node itself is never re-created. */
export function ripngInterfaceOps(original: RipNgInterface | null, updated: RipNgInterface): Op[] {
  const ops: Op[] = [];
  const name = text(original?.name ?? updated.name);
  if (original === null) ops.push({ op: "set_interface", value: name });
  // disable and poison-reverse cannot both be set, so a switch deletes the old one in the same commit.
  const beforeSplit = text(original?.split_horizon);
  const afterSplit = text(updated.split_horizon);
  if (beforeSplit !== afterSplit) {
    if (beforeSplit) ops.push({ op: "delete_interface_split_horizon", value: name });
    if (afterSplit && SPLIT_HORIZON_SET[afterSplit]) ops.push({ op: SPLIT_HORIZON_SET[afterSplit], value: name });
  }
  return ops;
}

// ============================================================================
// Redistribute
// ============================================================================

export function ripngRedistributeProblem(updated: RipNgRedistribute, caps: Caps): RipNgProblem | null {
  if (!text(updated.protocol)) return { key: "selectProtocol" };
  return rangeProblem(caps, "metric", "metricRange", updated.metric);
}

/** Ops for one source; ``original`` is null on create. A cleared leaf is deleted, the source is kept. */
export function ripngRedistributeOps(original: RipNgRedistribute | null, updated: RipNgRedistribute): Op[] {
  const ops: Op[] = [];
  const proto = text(original?.protocol ?? updated.protocol);
  if (original === null) ops.push({ op: "set_redistribute", value: proto });
  leaf(ops, "set_redistribute_metric", "delete_redistribute_metric", original?.metric, updated.metric, proto);
  leaf(ops, "set_redistribute_route_map", "delete_redistribute_route_map", original?.route_map, updated.route_map, proto);
  return ops;
}

// ============================================================================
// Distribute lists
// ============================================================================

const LIST_FIELDS = ["access_list_in", "access_list_out", "prefix_list_in", "prefix_list_out"] as const;

export function ripngDistributeListGlobalOps(
  original: RipNgDistributeListGlobal,
  updated: RipNgDistributeListGlobal,
): Op[] {
  const ops: Op[] = [];
  for (const field of LIST_FIELDS) {
    leaf(ops, `set_distribute_list_${field}`, `delete_distribute_list_${field}`, original[field], updated[field]);
  }
  return ops;
}

/** True when the per-interface filter names no list, so a save would emit nothing. */
export function ripngDistributeListInterfaceEmpty(entry: RipNgDistributeListInterface): boolean {
  return LIST_FIELDS.every((field) => textOrNull(entry[field]) === null);
}

export function ripngDistributeListInterfaceProblem(
  original: RipNgDistributeListInterface | null,
  updated: RipNgDistributeListInterface,
  configured: string[] = [],
): RipNgProblem | null {
  const iface = text(updated.interface);
  if (!iface) return { key: "selectInterface" };
  if (original !== null) return null;
  if (configured.map(text).includes(iface)) return { key: "interfaceExists" };
  // An edit may clear every list (that deletes the entry); a new entry must name one.
  if (ripngDistributeListInterfaceEmpty(updated)) return { key: "selectList" };
  return null;
}

/**
 * Ops for one interface filter; ``original`` is null on create. The interface
 * tag is never re-created. An edit that clears all four lists deletes the
 * ``distribute-list interface <if>`` node, which VyOS would otherwise leave bare.
 */
export function ripngDistributeListInterfaceOps(
  original: RipNgDistributeListInterface | null,
  updated: RipNgDistributeListInterface,
): Op[] {
  const ops: Op[] = [];
  const iface = text(original?.interface ?? updated.interface);
  if (original !== null && ripngDistributeListInterfaceEmpty(updated)) {
    return ripngDeleteOps.interfaceFilter(iface);
  }
  for (const field of LIST_FIELDS) {
    leaf(ops, `set_distribute_list_interface_${field}`, `delete_distribute_list_interface_${field}`,
      original?.[field], updated[field], iface);
  }
  return ops;
}

// ============================================================================
// Whole-object deletes
// ============================================================================

export const ripngDeleteOps = {
  listItem: (kind: RipNgListKind, value: string): Op[] => [{ op: `delete_${LIST_OP[kind]}`, value: text(value) }],
  interface: (name: string): Op[] => [{ op: "delete_interface", value: name }],
  redistribute: (protocol: string): Op[] => [{ op: "delete_redistribute", value: protocol }],
  interfaceFilter: (iface: string): Op[] => [{ op: "delete_distribute_list_interface", value: iface }],
  all: (): Op[] => [{ op: "delete_ripng" }],
};

// ============================================================================
// Page deletes
// ============================================================================

export type RipNgDeleteKind = RipNgListKind | "interface" | "redistribution" | "interfaceFilter" | "ripng";

/** What a page delete removes; `name` is empty for the whole-protocol delete. */
export interface RipNgDeleteSubject {
  kind: RipNgDeleteKind;
  name: string;
}

const LIST_ITEMS: Record<RipNgListKind, (config: RipNgConfig) => string[]> = {
  network: (config) => config.networks,
  aggregateAddress: (config) => config.aggregate_addresses,
  route: (config) => config.routes,
  passiveInterface: (config) => config.passive_interfaces,
};

/** True while the loaded config still holds the subject, so its confirm may stay open. */
export function ripngDeleteSubjectPresent(config: RipNgConfig, subject: RipNgDeleteSubject): boolean {
  const { name } = subject;
  switch (subject.kind) {
    case "interface": return config.interfaces.some((iface) => iface.name === name);
    case "redistribution": return config.redistribute.some((entry) => entry.protocol === name);
    case "interfaceFilter": return config.distribute_list.interface_filters.some((entry) => entry.interface === name);
    case "ripng": return config.configured;
    default: return LIST_ITEMS[subject.kind](config).includes(name);
  }
}
