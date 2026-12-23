import type {
  BatchOperation,
  QoSCapabilities,
  QoSClass,
  QoSConfig,
  QoSInterface,
  QoSLeafTable,
  QoSMatchRule,
  QoSPolicy,
  QoSPrecedence,
  QoSTrafficMatchGroup,
} from "./qos";
import { inRange, wholeText, type NumberRange } from "../validators/number-range";

// ============================================================================
// Lab facts the capabilities do not carry
// ============================================================================

/** Policy name syntax on both labs: `[[:alnum:]][-_[:alnum:]]*` (full match). */
const QOS_POLICY_NAME = /^[A-Za-z0-9][-_A-Za-z0-9]*$/;

/** random-detect verify counts an unset `maximum-threshold` as 18. */
export const QOS_RED_DEFAULT_MAXIMUM_THRESHOLD = 18;

/** Binding directions; which policy types each takes is in values.ingress/egress_policy_types. */
const QOS_DIRECTIONS = ["ingress", "egress"] as const;

// ============================================================================
// Drafts: the forms' raw values. Leaves are keyed by the "/"-joined lab leaf
// name the batch ops take (`ip/destination/port`, `linkshare/m1`).
// ============================================================================

export type QoSLeafValues = Record<string, string>;

export interface QoSMatchDraft {
  name: string;
  values: QoSLeafValues;
  /** Valueless leaves (`ip/tcp/ack`). */
  flags: string[];
}

export interface QoSClassDraft {
  /** Class id, or "default" for the default class. */
  id: string;
  values: QoSLeafValues;
  matchGroups: string[];
  matches: QoSMatchDraft[];
}

export interface QoSPrecedenceDraft {
  id: string;
  values: QoSLeafValues;
}

export interface QoSPolicyDraft {
  type: string;
  name: string;
  values: QoSLeafValues;
  /** Valueless policy leaves (`ack-filter`, `ack-filter/aggressive`, `no-split-gso`). */
  flags: string[];
  /** cake flow-isolation modes (1.5: zero or one; 1.4 may load several). */
  flowIsolationModes: string[];
  flowIsolationNat: boolean;
  classes: QoSClassDraft[];
  /** null when the default class is not configured. */
  default: QoSClassDraft | null;
  precedences: QoSPrecedenceDraft[];
}

export interface QoSTmgDraft {
  name: string;
  description: string;
  matchGroups: string[];
  matches: QoSMatchDraft[];
}

export interface QoSBindingDraft {
  name: string;
  ingress: string;
  egress: string;
}

// ============================================================================
// Normalizers. The save checks and the emits read every value through these.
// ============================================================================

function text(value: string | null | undefined): string {
  return value == null ? "" : String(value).trim();
}

function setValue(values: QoSLeafValues, leaf: string, value: string | null | undefined): void {
  const trimmed = text(value);
  if (trimmed) values[leaf] = trimmed;
}

/** True for a leaf the table gives a range: a whole number, or a name-or-number leaf. */
function ranged(table: QoSLeafTable | undefined, leaf: string): boolean {
  return !!table && Object.prototype.hasOwnProperty.call(table, leaf) && table[leaf] !== null;
}

/**
 * A ranged leaf of `table` is read as a whole number: `007` is `7`. A name (`EF`, `tcp`) and every
 * leaf the table gives no range (text, enum, rate, address) stay as typed.
 */
function normalizeValues(values: QoSLeafValues, table?: QoSLeafTable): QoSLeafValues {
  const out: QoSLeafValues = {};
  for (const [leaf, value] of Object.entries(values)) setValue(out, leaf, ranged(table, leaf) ? wholeText(value) : value);
  return out;
}

function unique(values: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of values) {
    const value = text(raw);
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

function normalizeMatchDraft(draft: QoSMatchDraft, table?: QoSLeafTable): QoSMatchDraft {
  return { name: text(draft.name), values: normalizeValues(draft.values, table), flags: unique(draft.flags) };
}

function blankMatch(match: QoSMatchDraft): boolean {
  return !match.name && Object.keys(match.values).length === 0 && match.flags.length === 0;
}

/** A row the user added and never filled is dropped; a cleared name with data stays for the check to reject. */
function normalizeMatches(matches: readonly QoSMatchDraft[], table?: QoSLeafTable): QoSMatchDraft[] {
  return matches.map((match) => normalizeMatchDraft(match, table)).filter((match) => !blankMatch(match));
}

/** The class id is a whole number (`02` is class `2`); `default` stays as it is. */
function normalizeClassDraft(draft: QoSClassDraft, table?: QoSLeafTable, matchTable?: QoSLeafTable): QoSClassDraft {
  return {
    id: wholeText(draft.id),
    values: normalizeValues(draft.values, table),
    matchGroups: unique(draft.matchGroups),
    matches: normalizeMatches(draft.matches, matchTable),
  };
}

function blankClass(cls: QoSClassDraft): boolean {
  return !cls.id && Object.keys(cls.values).length === 0 && cls.matchGroups.length === 0 && cls.matches.length === 0;
}

/**
 * Class and precedence ids are always read as whole numbers. The leaves are too when `caps` is
 * given: the ranged leaves of the policy type's tables (`type` is the stored type on an edit).
 */
export function normalizePolicyDraft(draft: QoSPolicyDraft, caps?: QoSCapabilities, type = text(draft.type)): QoSPolicyDraft {
  const leaves = caps?.leaves;
  return {
    type: text(draft.type),
    name: text(draft.name),
    values: normalizeValues(draft.values, leaves?.policy[type]),
    flags: unique(draft.flags),
    flowIsolationModes: unique(draft.flowIsolationModes),
    flowIsolationNat: draft.flowIsolationNat,
    classes: draft.classes
      .map((cls) => normalizeClassDraft(cls, leaves?.class[type], leaves?.match))
      .filter((cls) => !blankClass(cls)),
    default: draft.default
      ? normalizeClassDraft({ ...draft.default, id: "default" }, leaves?.default[type], leaves?.match)
      : null,
    precedences: draft.precedences
      .map((p) => ({ id: wholeText(p.id), values: normalizeValues(p.values, leaves?.precedence) }))
      .filter((p) => p.id || Object.keys(p.values).length > 0),
  };
}

/** `table` is the match leaf table of traffic-match-groups; its ranged leaves are read as whole numbers. */
function normalizeTmgDraft(draft: QoSTmgDraft, table?: QoSLeafTable): QoSTmgDraft {
  return {
    name: text(draft.name),
    description: text(draft.description),
    matchGroups: unique(draft.matchGroups),
    matches: normalizeMatches(draft.matches, table),
  };
}

function normalizeBindingDraft(draft: QoSBindingDraft): QoSBindingDraft {
  return { name: text(draft.name), ingress: text(draft.ingress), egress: text(draft.egress) };
}

// ============================================================================
// Config -> draft
// ============================================================================

export function qosMatchDraft(match: QoSMatchRule | null): QoSMatchDraft {
  const values: QoSLeafValues = {};
  const flags: string[] = [];
  if (match) {
    setValue(values, "description", match.description);
    setValue(values, "interface", match.interface);
    setValue(values, "mark", match.mark);
    setValue(values, "vif", match.vif);
    if (match.ether) {
      setValue(values, "ether/destination", match.ether.destination);
      setValue(values, "ether/source", match.ether.source);
      setValue(values, "ether/protocol", match.ether.protocol);
    }
    for (const proto of ["ip", "ipv6"] as const) {
      const addr = match[proto];
      if (!addr) continue;
      setValue(values, `${proto}/destination/address`, addr.destination_address);
      setValue(values, `${proto}/destination/port`, addr.destination_port);
      setValue(values, `${proto}/source/address`, addr.source_address);
      setValue(values, `${proto}/source/port`, addr.source_port);
      setValue(values, `${proto}/dscp`, addr.dscp);
      setValue(values, `${proto}/max-length`, addr.max_length);
      setValue(values, `${proto}/protocol`, addr.protocol);
      if (addr.tcp_ack) flags.push(`${proto}/tcp/ack`);
      if (addr.tcp_syn) flags.push(`${proto}/tcp/syn`);
    }
  }
  return { name: match?.name ?? "", values, flags };
}

const CLASS_SCALARS: [keyof QoSClass, string][] = [
  ["description", "description"],
  ["average_packet", "average-packet"],
  ["bandwidth", "bandwidth"],
  ["burst", "burst"],
  ["ceiling", "ceiling"],
  ["codel_quantum", "codel-quantum"],
  ["exceed", "exceed"],
  ["flows", "flows"],
  ["interval", "interval"],
  ["mark_probability", "mark-probability"],
  ["maximum_threshold", "maximum-threshold"],
  ["minimum_threshold", "minimum-threshold"],
  ["mtu", "mtu"],
  ["not_exceed", "not-exceed"],
  ["priority", "priority"],
  ["quantum", "quantum"],
  ["queue_limit", "queue-limit"],
  ["queue_type", "queue-type"],
  ["set_dscp", "set-dscp"],
  ["target", "target"],
];

const QOS_CURVES = ["linkshare", "realtime", "upperlimit"] as const;

export function qosClassDraft(cls: QoSClass | null, id = ""): QoSClassDraft {
  const values: QoSLeafValues = {};
  if (cls) {
    for (const [field, leaf] of CLASS_SCALARS) setValue(values, leaf, cls[field] as string | null);
    for (const curve of QOS_CURVES) {
      const sc = cls[curve];
      if (!sc) continue;
      setValue(values, `${curve}/d`, sc.d);
      setValue(values, `${curve}/m1`, sc.m1);
      setValue(values, `${curve}/m2`, sc.m2);
    }
  }
  return {
    id: cls?.class_id ?? id,
    values,
    matchGroups: [...(cls?.match_groups ?? [])],
    matches: (cls?.matches ?? []).map(qosMatchDraft),
  };
}

const POLICY_SCALARS: [keyof QoSPolicy, string][] = [
  ["description", "description"],
  ["bandwidth", "bandwidth"],
  ["rtt", "rtt"],
  ["queue_limit", "queue-limit"],
  ["hash_interval", "hash-interval"],
  ["codel_quantum", "codel-quantum"],
  ["flows", "flows"],
  ["interval", "interval"],
  ["target", "target"],
  ["corruption", "corruption"],
  ["delay", "delay"],
  ["duplicate", "duplicate"],
  ["loss", "loss"],
  ["reordering", "reordering"],
  ["burst", "burst"],
  ["latency", "latency"],
];

const PRECEDENCE_SCALARS: [keyof QoSPrecedence, string][] = [
  ["average_packet", "average-packet"],
  ["mark_probability", "mark-probability"],
  ["maximum_threshold", "maximum-threshold"],
  ["minimum_threshold", "minimum-threshold"],
  ["queue_limit", "queue-limit"],
];

/** `type` is used for a new policy (original null). */
export function qosPolicyDraft(policy: QoSPolicy | null, type = ""): QoSPolicyDraft {
  const values: QoSLeafValues = {};
  const flags: string[] = [];
  if (policy) {
    for (const [field, leaf] of POLICY_SCALARS) setValue(values, leaf, policy[field] as string | null);
    if (policy.ack_filter === "aggressive") flags.push("ack-filter/aggressive");
    else if (policy.ack_filter) flags.push("ack-filter");
    if (policy.no_split_gso) flags.push("no-split-gso");
  }
  return {
    type: policy?.type ?? type,
    name: policy?.name ?? "",
    values,
    flags,
    flowIsolationModes: [...(policy?.flow_isolation_modes ?? [])],
    flowIsolationNat: policy?.flow_isolation_nat ?? false,
    classes: (policy?.classes ?? []).map((cls) => qosClassDraft(cls)),
    default: policy?.default ? qosClassDraft(policy.default, "default") : null,
    precedences: (policy?.precedences ?? []).map((p) => {
      const v: QoSLeafValues = {};
      for (const [field, leaf] of PRECEDENCE_SCALARS) setValue(v, leaf, p[field]);
      return { id: p.precedence, values: v };
    }),
  };
}

export function qosTmgDraft(group: QoSTrafficMatchGroup | null): QoSTmgDraft {
  return {
    name: group?.name ?? "",
    description: group?.description ?? "",
    matchGroups: [...(group?.match_groups ?? [])],
    matches: (group?.matches ?? []).map(qosMatchDraft),
  };
}

export function qosBindingDraft(binding: QoSInterface | null): QoSBindingDraft {
  return { name: binding?.name ?? "", ingress: binding?.ingress ?? "", egress: binding?.egress ?? "" };
}

/** The next id in `range` used by neither a draft row nor a stored entry; a padded `02` takes 2. */
export function qosNextId(range: NumberRange, used: readonly string[]): string {
  const taken = used.map(wholeText);
  for (let id = range.min; id <= range.max; id += 1) {
    if (!taken.includes(String(id))) return String(id);
  }
  return "";
}

// ============================================================================
// Emit helpers
// ============================================================================

type Op = BatchOperation;

function push(ops: Op[], op: string, ...args: string[]): void {
  ops.push(args.length === 0 ? { op } : { op, value: args.join(",") });
}

/** Deletes run before sets in the one batch. */
function deletesFirst(ops: Op[]): Op[] {
  return [...ops.filter((op) => op.op.startsWith("delete_")), ...ops.filter((op) => !op.op.startsWith("delete_"))];
}

/** Every plain container above a leaf (`ip/tcp/ack` -> `ip`, `ip/tcp`), shallowest first. */
function containersOf(names: readonly string[]): string[] {
  const found = new Set<string>();
  for (const name of names) {
    const parts = name.split("/");
    for (let i = 1; i < parts.length; i += 1) found.add(parts.slice(0, i).join("/"));
  }
  return [...found].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
}

function under(leaf: string, containers: readonly string[]): boolean {
  return containers.some((c) => leaf.startsWith(`${c}/`));
}

interface LeafEmit {
  set: (leaf: string, value: string) => void;
  del: (leaf: string) => void;
  setFlag?: (leaf: string) => void;
  delFlag?: (leaf: string) => void;
}

/**
 * Sets changed leaves and deletes cleared ones, only for leaves in `table`
 * (and `flagNames`). A plain container the original had something under and
 * the update empties is deleted whole instead of the leaves under it.
 */
function diffLeaves(
  before: QoSLeafValues,
  after: QoSLeafValues,
  beforeFlags: readonly string[],
  afterFlags: readonly string[],
  table: QoSLeafTable,
  flagNames: readonly string[],
  emit: LeafEmit,
): void {
  const leaves = Object.keys(table);
  const had = [...leaves.filter((l) => before[l] !== undefined), ...flagNames.filter((f) => beforeFlags.includes(f))];
  const has = [...leaves.filter((l) => after[l] !== undefined), ...flagNames.filter((f) => afterFlags.includes(f))];
  const emptied: string[] = [];
  for (const container of containersOf([...leaves, ...flagNames])) {
    if (under(container, emptied)) continue;
    const prefix = `${container}/`;
    if (had.some((l) => l.startsWith(prefix)) && !has.some((l) => l.startsWith(prefix))) emptied.push(container);
  }
  for (const container of emptied) emit.del(container);
  for (const leaf of leaves) {
    if (under(leaf, emptied)) continue;
    const b = before[leaf];
    const a = after[leaf];
    if (a === b) continue;
    if (a === undefined) emit.del(leaf);
    else emit.set(leaf, a);
  }
  for (const flag of flagNames) {
    if (under(flag, emptied)) continue;
    const b = beforeFlags.includes(flag);
    const a = afterFlags.includes(flag);
    if (a && !b) emit.setFlag?.(flag);
    if (b && !a) emit.delFlag?.(flag);
  }
}

/**
 * Valueless leaves that can nest (`ack-filter` above `ack-filter/aggressive`):
 * a child implies its parent; delete only the highest removed leaf and set
 * only the deepest added one.
 */
function diffFlagTree(
  before: readonly string[],
  after: readonly string[],
  allowed: readonly string[],
  set: (flag: string) => void,
  del: (flag: string) => void,
): void {
  const closure = (flags: readonly string[]) => {
    const out = new Set<string>();
    for (const flag of flags) {
      if (!allowed.includes(flag)) continue;
      out.add(flag);
      for (const parent of containersOf([flag])) if (allowed.includes(parent)) out.add(parent);
    }
    return out;
  };
  const b = closure(before);
  const a = closure(after);
  const removed = allowed.filter((f) => b.has(f) && !a.has(f));
  const added = allowed.filter((f) => a.has(f) && !b.has(f));
  for (const flag of removed) if (!under(flag, removed)) del(flag);
  for (const flag of added) if (!added.some((other) => other.startsWith(`${flag}/`))) set(flag);
}

function diffNames(before: readonly string[], after: readonly string[], set: (n: string) => void, del: (n: string) => void) {
  for (const name of before) if (!after.includes(name)) del(name);
  for (const name of after) if (!before.includes(name)) set(name);
}

interface MatchEmit {
  add: (rule: string) => void;
  remove: (rule: string) => void;
  set: (rule: string, leaf: string, value: string) => void;
  del: (rule: string, leaf: string) => void;
  setFlag: (rule: string, leaf: string) => void;
  delFlag: (rule: string, leaf: string) => void;
}

function diffMatches(
  before: readonly QoSMatchDraft[],
  after: readonly QoSMatchDraft[],
  table: QoSLeafTable,
  flagNames: readonly string[],
  emit: MatchEmit,
): void {
  const stored = new Map(before.map((m) => [m.name, m]));
  const kept = new Set(after.map((m) => m.name));
  for (const m of before) if (!kept.has(m.name)) emit.remove(m.name);
  for (const m of after) {
    const old = stored.get(m.name);
    if (!old) emit.add(m.name);
    diffLeaves(old?.values ?? {}, m.values, old?.flags ?? [], m.flags, table, flagNames, {
      set: (leaf, value) => emit.set(m.name, leaf, value),
      del: (leaf) => emit.del(m.name, leaf),
      setFlag: (leaf) => emit.setFlag(m.name, leaf),
      delFlag: (leaf) => emit.delFlag(m.name, leaf),
    });
  }
}

// ============================================================================
// Policy
// ============================================================================

function flowIsolationOps(
  ops: Op[],
  name: string,
  before: QoSPolicyDraft | null,
  after: QoSPolicyDraft,
  single: boolean,
): void {
  const bModes = before?.flowIsolationModes ?? [];
  const bNat = before?.flowIsolationNat ?? false;
  const aModes = after.flowIsolationModes;
  const aNat = after.flowIsolationNat;
  if (single) {
    // 1.5: one value (a set replaces it); NAT is the sibling flag.
    const b = bModes[0] ?? "";
    const a = aModes[0] ?? "";
    if (a !== b) {
      if (a) push(ops, "set_cake_flow_isolation", name, a);
      else push(ops, "delete_cake_flow_isolation", name);
    }
  } else {
    // 1.4: each mode and nat are valueless children of flow-isolation.
    const had = bModes.length > 0 || bNat;
    if (had && aModes.length === 0 && !aNat) {
      push(ops, "delete_cake_flow_isolation", name);
      return;
    }
    for (const mode of bModes) if (!aModes.includes(mode)) push(ops, "delete_cake_flow_isolation_mode", name, mode);
    for (const mode of aModes) if (!bModes.includes(mode)) push(ops, "set_cake_flow_isolation", name, mode);
  }
  if (aNat && !bNat) push(ops, "set_cake_flow_isolation_nat", name);
  if (bNat && !aNat) push(ops, "delete_cake_flow_isolation_nat", name);
}

function classOps(
  ops: Op[],
  type: string,
  name: string,
  before: QoSClassDraft | null,
  after: QoSClassDraft | null,
  cls: string,
  table: QoSLeafTable,
  caps: QoSCapabilities,
): void {
  if (before && !after) {
    push(ops, "delete_class", type, name, cls);
    return;
  }
  if (!after) return;
  if (!before) push(ops, "set_class", type, name, cls);
  diffLeaves(before?.values ?? {}, after.values, [], [], table, [], {
    set: (leaf, value) => push(ops, "set_class_field", type, name, cls, leaf, value),
    del: (leaf) => push(ops, "delete_class_field", type, name, cls, leaf),
  });
  if (cls === "default") return;
  if (caps.features.class_match_group) {
    diffNames(
      before?.matchGroups ?? [],
      after.matchGroups,
      (group) => push(ops, "set_class_match_group", type, name, cls, group),
      (group) => push(ops, "delete_class_match_group", type, name, cls, group),
    );
  }
  diffMatches(before?.matches ?? [], after.matches, caps.leaves.match, caps.leaves.match_flags, {
    add: (rule) => push(ops, "set_class_match", type, name, cls, rule),
    remove: (rule) => push(ops, "delete_class_match", type, name, cls, rule),
    set: (rule, leaf, value) => push(ops, "set_class_match_field", type, name, cls, rule, leaf, value),
    del: (rule, leaf) => push(ops, "delete_class_match_field", type, name, cls, rule, leaf),
    setFlag: (rule, leaf) => push(ops, "set_class_match_flag", type, name, cls, rule, leaf),
    delFlag: (rule, leaf) => push(ops, "delete_class_match_flag", type, name, cls, rule, leaf),
  });
}

export const QOS_CAKE = "cake";
export const QOS_RANDOM_DETECT = "random-detect";

/**
 * `original` is null for a new policy: the bare `set_policy` goes first so a
 * policy with no leaves still commits. An edit never deletes and re-sets the
 * policy, a class, a match or a precedence.
 */
export function qosPolicySaveOps(original: QoSPolicy | null, updated: QoSPolicyDraft, caps: QoSCapabilities): Op[] {
  const type = original?.type ?? text(updated.type);
  const before = original ? normalizePolicyDraft(qosPolicyDraft(original), caps, type) : null;
  const after = normalizePolicyDraft(updated, caps, type);
  const name = original?.name ?? after.name;
  // A stored class or precedence keeps its spelling in the ops that name it (a stored `010` stays `010`).
  const spelled = (rows: readonly { id: string }[]) => new Map(rows.map((row) => [wholeText(row.id), text(row.id)]));
  const precedenceIds = spelled(original ? qosPolicyDraft(original).precedences : []);
  const classIds = spelled(original ? qosPolicyDraft(original).classes : []);
  const ops: Op[] = [];
  if (!before) push(ops, "set_policy", type, name);

  diffLeaves(before?.values ?? {}, after.values, [], [], caps.leaves.policy[type] ?? {}, [], {
    set: (leaf, value) => push(ops, "set_policy_field", type, name, leaf, value),
    del: (leaf) => push(ops, "delete_policy_field", type, name, leaf),
  });
  diffFlagTree(
    before?.flags ?? [],
    after.flags,
    caps.leaves.policy_flags[type] ?? [],
    (flag) => push(ops, "set_policy_flag", type, name, flag),
    (flag) => push(ops, "delete_policy_flag", type, name, flag),
  );

  if (type === QOS_CAKE) flowIsolationOps(ops, name, before, after, caps.features.cake_flow_isolation_single);

  if (type === QOS_RANDOM_DETECT) {
    const stored = new Map((before?.precedences ?? []).map((p) => [p.id, p]));
    const kept = new Set(after.precedences.map((p) => p.id));
    for (const p of before?.precedences ?? []) {
      if (!kept.has(p.id)) push(ops, "delete_precedence", name, precedenceIds.get(p.id) ?? p.id);
    }
    for (const p of after.precedences) {
      const old = stored.get(p.id);
      const id = precedenceIds.get(p.id) ?? p.id;
      if (!old) push(ops, "set_precedence", name, id);
      diffLeaves(old?.values ?? {}, p.values, [], [], caps.leaves.precedence, [], {
        set: (leaf, value) => push(ops, "set_precedence_field", name, id, leaf, value),
        del: (leaf) => push(ops, "delete_precedence_field", name, id, leaf),
      });
    }
  }

  const classTable = caps.leaves.class[type];
  if (classTable) {
    const stored = new Map((before?.classes ?? []).map((c) => [c.id, c]));
    const kept = new Set(after.classes.map((c) => c.id));
    for (const c of before?.classes ?? []) {
      if (!kept.has(c.id)) classOps(ops, type, name, c, null, classIds.get(c.id) ?? c.id, classTable, caps);
    }
    for (const c of after.classes) {
      classOps(ops, type, name, stored.get(c.id) ?? null, c, classIds.get(c.id) ?? c.id, classTable, caps);
    }
  }
  const defaultTable = caps.leaves.default[type];
  if (defaultTable) classOps(ops, type, name, before?.default ?? null, after.default, "default", defaultTable, caps);

  return deletesFirst(ops);
}

/** What a page-level QoS delete removes. */
export type QoSDeleteSubject =
  | { kind: "policy"; type: string; name: string }
  | { kind: "binding"; name: string }
  | { kind: "tmg"; name: string }
  | { kind: "qos" };

/** Whether the loaded config still holds what the delete names. */
export function qosDeleteSubjectPresent(config: QoSConfig, subject: QoSDeleteSubject): boolean {
  switch (subject.kind) {
    case "policy":
      return config.policies.some((p) => p.type === subject.type && p.name === subject.name);
    case "binding":
      return config.interfaces.some((i) => i.name === subject.name);
    case "tmg":
      return config.traffic_match_groups.some((g) => g.name === subject.name);
    case "qos":
      return config.configured;
  }
}

/** Interfaces whose ingress or egress names the policy. */
export function qosPolicyBindings(policyName: string, interfaces: readonly QoSInterface[]): QoSInterface[] {
  return interfaces.filter((i) => i.ingress === policyName || i.egress === policyName);
}

/**
 * The device refuses to delete a bound policy, so the bindings that name it
 * go in the same batch: the direction, or the whole interface node when that
 * direction is its only binding.
 */
export function qosDeletePolicyOps(
  policy: Pick<QoSPolicy, "type" | "name">,
  interfaces: readonly QoSInterface[],
): Op[] {
  const ops: Op[] = [];
  for (const iface of qosPolicyBindings(policy.name, interfaces)) {
    const keepIngress = !!iface.ingress && iface.ingress !== policy.name;
    const keepEgress = !!iface.egress && iface.egress !== policy.name;
    if (!keepIngress && !keepEgress) push(ops, "delete_interface", iface.name);
    else if (!keepIngress) push(ops, "delete_interface_ingress", iface.name);
    else push(ops, "delete_interface_egress", iface.name);
  }
  push(ops, "delete_policy", policy.type, policy.name);
  return ops;
}

// ============================================================================
// Interface bindings
// ============================================================================

/** Clearing both directions of a stored binding deletes the interface node. */
export function qosBindingSaveOps(original: QoSInterface | null, updated: QoSBindingDraft): Op[] {
  const before = normalizeBindingDraft(qosBindingDraft(original));
  const after = normalizeBindingDraft(updated);
  const ifname = original?.name ?? after.name;
  const ops: Op[] = [];
  if ((before.ingress || before.egress) && !after.ingress && !after.egress) {
    push(ops, "delete_interface", ifname);
    return ops;
  }
  for (const direction of QOS_DIRECTIONS) {
    const b = before[direction];
    const a = after[direction];
    if (a === b) continue;
    if (a) push(ops, `set_interface_${direction}`, ifname, a);
    else push(ops, `delete_interface_${direction}`, ifname);
  }
  return deletesFirst(ops);
}

export function qosDeleteBindingOps(name: string): Op[] {
  return [{ op: "delete_interface", value: name }];
}

// ============================================================================
// Traffic match groups (1.5)
// ============================================================================

export function qosTmgSaveOps(original: QoSTrafficMatchGroup | null, updated: QoSTmgDraft, caps: QoSCapabilities): Op[] {
  const before = original ? normalizeTmgDraft(qosTmgDraft(original), caps.leaves.tmg_match) : null;
  const after = normalizeTmgDraft(updated, caps.leaves.tmg_match);
  const group = original?.name ?? after.name;
  const ops: Op[] = [];
  if (!before) push(ops, "set_tmg", group);
  const bDesc = before?.description ?? "";
  if (after.description !== bDesc) {
    if (after.description) push(ops, "set_tmg_description", group, after.description);
    else push(ops, "delete_tmg_description", group);
  }
  diffNames(
    before?.matchGroups ?? [],
    after.matchGroups,
    (ref) => push(ops, "set_tmg_match_group", group, ref),
    (ref) => push(ops, "delete_tmg_match_group", group, ref),
  );
  diffMatches(before?.matches ?? [], after.matches, caps.leaves.tmg_match, caps.leaves.tmg_match_flags, {
    add: (rule) => push(ops, "set_tmg_match", group, rule),
    remove: (rule) => push(ops, "delete_tmg_match", group, rule),
    set: (rule, leaf, value) => push(ops, "set_tmg_match_field", group, rule, leaf, value),
    del: (rule, leaf) => push(ops, "delete_tmg_match_field", group, rule, leaf),
    setFlag: (rule, leaf) => push(ops, "set_tmg_match_flag", group, rule, leaf),
    delFlag: (rule, leaf) => push(ops, "delete_tmg_match_flag", group, rule, leaf),
  });
  return deletesFirst(ops);
}

export function qosDeleteTmgOps(name: string): Op[] {
  return [{ op: "delete_tmg", value: name }];
}

/** `delete qos`. */
export function qosDeleteOps(): Op[] {
  return [{ op: "delete_qos" }];
}

// ============================================================================
// Save checks. Ranges and value lists come from capabilities.
// ============================================================================

/** The name list a name-or-number leaf also accepts, or null for other leaves. */
export function qosNameList(leaf: string, caps: QoSCapabilities): string[] | null {
  if (leaf === "set-dscp" || leaf === "dscp" || leaf.endsWith("/dscp")) return caps.values.dscp_names;
  if (leaf === "ether/protocol") return caps.values.ether_protocols;
  if (leaf === "ip/protocol" || leaf === "ipv6/protocol") return caps.values.ip_protocols;
  return null;
}

/** The value list of a pick-one leaf, or null. */
export function qosValueList(leaf: string, caps: QoSCapabilities): string[] | null {
  if (leaf === "exceed" || leaf === "not-exceed") return caps.values.exceed_actions;
  if (leaf === "queue-type") return caps.values.queue_types;
  return null;
}

export type QoSWhere =
  | { kind: "policy" | "group" | "match"; name: string }
  | { kind: "class" | "precedence"; id: string }
  | { kind: "defaultClass" };

export type QoSProblemKey =
  | "nameRequired"
  | "policyNameInvalid"
  | "policyExists"
  | "groupNameInvalid"
  | "groupExists"
  | "groupSelfReference"
  | "classIdRequired"
  | "classIdInvalid"
  | "classIdDuplicate"
  | "matchNameRequired"
  | "matchNameInvalid"
  | "matchNameDuplicate"
  | "matchIpAndIpv6"
  | "precedenceRequired"
  | "precedenceInvalid"
  | "precedenceDuplicate"
  | "leafRange"
  | "leafNameOrNumber"
  | "thresholdOrder"
  | "queueLimitBelowMax"
  | "interfaceRequired"
  | "bindingPolicyRequired";

export interface QoSProblem {
  key: QoSProblemKey;
  /** The rows the problem is in, outermost first (rendered as a prefix). */
  where: QoSWhere[];
  /** The leaf the problem is about (rendered with its label). */
  field?: string;
  values: Record<string, string | number>;
}

function problem(
  key: QoSProblemKey,
  where: QoSWhere[],
  values: Record<string, string | number> = {},
  field?: string,
): QoSProblem {
  return field === undefined ? { key, where, values } : { key, where, field, values };
}

/** Changed (or new) leaf values outside their range or name list. */
function leafProblem(
  before: QoSLeafValues,
  after: QoSLeafValues,
  table: QoSLeafTable,
  where: QoSWhere[],
  caps: QoSCapabilities,
): QoSProblem | null {
  for (const [leaf, range] of Object.entries(table)) {
    const value = after[leaf];
    if (value === undefined || value === before[leaf] || range === null) continue;
    const names = qosNameList(leaf, caps);
    if (names) {
      if (!names.includes(value) && !inRange(value, range)) {
        return problem("leafNameOrNumber", where, { min: range.min, max: range.max }, leaf);
      }
    } else if (!inRange(value, range)) {
      return problem("leafRange", where, { min: range.min, max: range.max }, leaf);
    }
  }
  return null;
}

/** Match rule and traffic-match-group names: no leading `-`, and no comma (the batch value separator). */
function qosRuleNameValid(name: string): boolean {
  return !name.startsWith("-") && !name.includes(",");
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function matchesProblem(
  before: readonly QoSMatchDraft[],
  after: readonly QoSMatchDraft[],
  table: QoSLeafTable,
  where: QoSWhere[],
  caps: QoSCapabilities,
): QoSProblem | null {
  const seen = new Set<string>();
  for (const m of after) {
    if (!m.name) return problem("matchNameRequired", where);
    if (seen.has(m.name)) return problem("matchNameDuplicate", where, { name: m.name });
    seen.add(m.name);
  }
  const stored = new Map(before.map((m) => [m.name, m]));
  for (const m of after) {
    const old = stored.get(m.name);
    // An unchanged stored match emits nothing, so a CLI-made name (`a,b`) does not block other saves.
    if (old && sameJson(old, m)) continue;
    // New or changed: the ops carry the rule mid-value, where a comma would split it.
    if (!qosRuleNameValid(m.name)) return problem("matchNameInvalid", where, { name: m.name });
    const at: QoSWhere[] = [...where, { kind: "match", name: m.name }];
    const present = [...Object.keys(m.values), ...m.flags];
    if (present.some((l) => l.startsWith("ip/")) && present.some((l) => l.startsWith("ipv6/"))) {
      return problem("matchIpAndIpv6", at);
    }
    const leaf = leafProblem(old?.values ?? {}, m.values, table, at, caps);
    if (leaf) return leaf;
  }
  return null;
}

function classProblem(
  before: QoSClassDraft | null,
  after: QoSClassDraft,
  table: QoSLeafTable,
  where: QoSWhere[],
  caps: QoSCapabilities,
): QoSProblem | null {
  if (before && sameJson(before, after)) return null;
  return (
    leafProblem(before?.values ?? {}, after.values, table, where, caps) ??
    matchesProblem(before?.matches ?? [], after.matches, caps.leaves.match, where, caps)
  );
}

function precedenceProblem(
  before: QoSPrecedenceDraft | undefined,
  after: QoSPrecedenceDraft,
  caps: QoSCapabilities,
): QoSProblem | null {
  if (before && sameJson(before, after)) return null;
  const where: QoSWhere[] = [{ kind: "precedence", id: after.id }];
  const leaf = leafProblem(before?.values ?? {}, after.values, caps.leaves.precedence, where, caps);
  if (leaf) return leaf;
  const max = Number(after.values["maximum-threshold"] ?? QOS_RED_DEFAULT_MAXIMUM_THRESHOLD);
  const min = after.values["minimum-threshold"];
  if (min !== undefined && Number(min) >= max) return problem("thresholdOrder", where, { max });
  const limit = after.values["queue-limit"];
  if (limit !== undefined && Number(limit) < max) return problem("queueLimitBelowMax", where, { max });
  return null;
}

function qosBlankPolicy(draft: QoSPolicyDraft): boolean {
  return sameJson(normalizePolicyDraft(draft), normalizePolicyDraft(qosPolicyDraft(null, draft.type)));
}

/**
 * The first reason the save would be refused, or null. `policies` are every
 * configured policy (names are unique across all types).
 */
export function qosPolicyProblem(
  original: QoSPolicy | null,
  draft: QoSPolicyDraft,
  caps: QoSCapabilities,
  policies: readonly QoSPolicy[],
): QoSProblem | null {
  const after = normalizePolicyDraft(draft, caps);
  const before = original ? normalizePolicyDraft(qosPolicyDraft(original), caps, after.type) : null;
  if (!original) {
    if (qosBlankPolicy(draft)) return null;
    if (!after.name) return problem("nameRequired", []);
    if (!QOS_POLICY_NAME.test(after.name)) return problem("policyNameInvalid", [], { name: after.name });
    if (policies.some((p) => p.name === after.name)) return problem("policyExists", [], { name: after.name });
  } else if (qosPolicySaveOps(original, draft, caps).length === 0) {
    return null;
  }
  const type = after.type;
  const name = original?.name ?? after.name;
  const top = leafProblem(before?.values ?? {}, after.values, caps.leaves.policy[type] ?? {}, [{ kind: "policy", name }], caps);
  if (top) return top;

  if (type === QOS_RANDOM_DETECT) {
    const range = caps.leaves.precedence_id;
    const seen = new Set<string>();
    for (const p of after.precedences) {
      if (!p.id) return problem("precedenceRequired", []);
      if (!inRange(p.id, range)) return problem("precedenceInvalid", [], { id: p.id, min: range.min, max: range.max });
      if (seen.has(p.id)) return problem("precedenceDuplicate", [], { id: p.id });
      seen.add(p.id);
    }
    const stored = new Map((before?.precedences ?? []).map((p) => [p.id, p]));
    for (const p of after.precedences) {
      const found = precedenceProblem(stored.get(p.id), p, caps);
      if (found) return found;
    }
  }

  const classTable = caps.leaves.class[type];
  if (classTable) {
    const range = caps.leaves.class_id[type];
    const seen = new Set<string>();
    for (const c of after.classes) {
      if (!c.id) return problem("classIdRequired", []);
      if (!range || !inRange(c.id, range)) {
        return problem("classIdInvalid", [], { id: c.id, min: range?.min ?? 0, max: range?.max ?? 0 });
      }
      if (seen.has(c.id)) return problem("classIdDuplicate", [], { id: c.id });
      seen.add(c.id);
    }
    const stored = new Map((before?.classes ?? []).map((c) => [c.id, c]));
    for (const c of after.classes) {
      const found = classProblem(stored.get(c.id) ?? null, c, classTable, [{ kind: "class", id: c.id }], caps);
      if (found) return found;
    }
  }
  const defaultTable = caps.leaves.default[type];
  if (defaultTable && after.default) {
    const found = classProblem(before?.default ?? null, after.default, defaultTable, [{ kind: "defaultClass" }], caps);
    if (found) return found;
  }
  return null;
}

export function qosPolicyHasChanges(original: QoSPolicy | null, draft: QoSPolicyDraft, caps: QoSCapabilities): boolean {
  if (!original) return !qosBlankPolicy(draft);
  return qosPolicySaveOps(original, draft, caps).length > 0;
}

function blankTmg(draft: QoSTmgDraft): boolean {
  return sameJson(normalizeTmgDraft(draft), normalizeTmgDraft(qosTmgDraft(null)));
}

/** `groups` are every configured traffic-match-group. */
export function qosTmgProblem(
  original: QoSTrafficMatchGroup | null,
  draft: QoSTmgDraft,
  caps: QoSCapabilities,
  groups: readonly QoSTrafficMatchGroup[],
): QoSProblem | null {
  const after = normalizeTmgDraft(draft, caps.leaves.tmg_match);
  const before = original ? normalizeTmgDraft(qosTmgDraft(original), caps.leaves.tmg_match) : null;
  if (!original) {
    if (blankTmg(draft)) return null;
    if (!after.name) return problem("nameRequired", []);
    if (!qosRuleNameValid(after.name)) return problem("groupNameInvalid", [], { name: after.name });
    if (groups.some((g) => g.name === after.name)) return problem("groupExists", [], { name: after.name });
  } else {
    const ops = qosTmgSaveOps(original, draft, caps);
    if (ops.length === 0) return null;
    // Every edit op but the description delete carries the group first, where a comma (`a,b`, which
    // the lab accepts) would split it and write under another group. Deleting the group still works.
    if (!qosRuleNameValid(original.name) && ops.some((o) => o.op !== "delete_tmg_description")) {
      return problem("groupNameInvalid", [], { name: original.name });
    }
  }
  const name = original?.name ?? after.name;
  if (after.matchGroups.includes(name)) return problem("groupSelfReference", [], { name });
  return matchesProblem(before?.matches ?? [], after.matches, caps.leaves.tmg_match, [{ kind: "group", name }], caps);
}

export function qosTmgHasChanges(original: QoSTrafficMatchGroup | null, draft: QoSTmgDraft, caps: QoSCapabilities): boolean {
  if (!original) return !blankTmg(draft);
  return qosTmgSaveOps(original, draft, caps).length > 0;
}

export function qosBindingProblem(original: QoSInterface | null, draft: QoSBindingDraft): QoSProblem | null {
  if (original) return null;
  const after = normalizeBindingDraft(draft);
  if (!after.name && !after.ingress && !after.egress) return null;
  if (!after.name) return problem("interfaceRequired", []);
  if (!after.ingress && !after.egress) return problem("bindingPolicyRequired", []);
  return null;
}

export function qosBindingHasChanges(original: QoSInterface | null, draft: QoSBindingDraft): boolean {
  if (!original) {
    const after = normalizeBindingDraft(draft);
    return !!(after.name || after.ingress || after.egress);
  }
  return qosBindingSaveOps(original, draft).length > 0;
}
