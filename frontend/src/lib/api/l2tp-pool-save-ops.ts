/**
 * Batch ops for the L2TP client pool modals. A save diffs the draft against
 * the loaded pool: a changed leaf is set, a cleared leaf is deleted, and an
 * untouched leaf emits nothing, so one edit is one batch. The save checks and
 * the emit read every value through the same normalizers.
 */
import type { BatchOperation, L2TPClientIPPool, L2TPClientIPv6Pool } from "./l2tp";

/** Text leaf as both the save checks and the emit read it. */
export function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** Trimmed, non-empty, de-duplicated list in input order. */
function list(values: (string | null | undefined)[] | null | undefined): string[] {
  const out: string[] = [];
  for (const value of values ?? []) {
    const v = text(value);
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string | null | undefined,
  after: string | null | undefined,
): void {
  const b = text(before);
  const a = text(after);
  if (a === b) return;
  if (a) ops.push({ op: setOp, value: a });
  else ops.push({ op: deleteOp });
}

/** `multi:` leaf: delete each removed value and set each added one. */
function multi(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string[] | null | undefined,
  after: string[],
): void {
  const b = list(before);
  const a = list(after);
  for (const v of b) {
    if (!a.includes(v)) ops.push({ op: deleteOp, value: v });
  }
  for (const v of a) {
    if (!b.includes(v)) ops.push({ op: setOp, value: v });
  }
}

// ============================================================================
// Client IPv4 pools
// ============================================================================

export interface L2TPIPPoolDraft {
  name: string;
  ranges: string[];
  next_pool: string;
}

export type L2TPIPPoolProblem = "poolNameRequired" | "poolExists" | "nextPoolSelf" | "nextPoolWithoutRange";

export function ipPoolProblem(
  current: L2TPClientIPPool | null,
  draft: L2TPIPPoolDraft,
  configured: string[],
): L2TPIPPoolProblem | null {
  const name = text(draft.name);
  if (!name) return "poolNameRequired";
  if (!current && configured.includes(name)) return "poolExists";
  // Lab verify: a pool that names itself is a circular reference.
  if (text(draft.next_pool) === name) return "nextPoolSelf";
  // Lab verify: a pool with next-pool must contain a range.
  if (text(draft.next_pool) && list(draft.ranges).length === 0) return "nextPoolWithoutRange";
  return null;
}

/** Ops for one pool; `current` null creates it. The item is the pool name. */
export function ipPoolOps(current: L2TPClientIPPool | null, draft: L2TPIPPoolDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!current) ops.push({ op: "create_client_ip_pool" });
  multi(ops, "set_client_ip_pool_range", "delete_client_ip_pool_range_value", current?.ranges, draft.ranges);
  leaf(ops, "set_client_ip_pool_next_pool", "delete_client_ip_pool_next_pool", current?.next_pool, draft.next_pool);
  return ops;
}

// ============================================================================
// Client IPv6 pools
// ============================================================================

export interface L2TPIPv6PrefixRow {
  prefix: string;
  mask: string;
}

export interface L2TPIPv6DelegateRow {
  prefix: string;
  delegation_prefix: string;
}

export interface L2TPIPv6PoolDraft {
  name: string;
  prefixes: L2TPIPv6PrefixRow[];
  delegates: L2TPIPv6DelegateRow[];
}

export type L2TPIPv6PoolProblem =
  | "poolNameRequired"
  | "poolExists"
  | "prefixRequired"
  | "duplicatePrefix"
  | "delegateWithoutPrefix"
  | "delegatePrefixRequired"
  | "duplicateDelegate";

/** A row the user added and never filled is dropped; any other row counts. */
function filled(a: string, b: string): boolean {
  return !!text(a) || !!text(b);
}

/** First value that appears twice, or null. */
function firstDuplicate(values: string[]): string | null {
  return values.find((value, index) => values.indexOf(value) !== index) ?? null;
}

/** A failed check and the prefix of the row it names ("" when none). */
export interface L2TPIPv6PoolIssue {
  problem: L2TPIPv6PoolProblem;
  prefix: string;
}

export function ipv6PoolProblem(
  current: L2TPClientIPv6Pool | null,
  draft: L2TPIPv6PoolDraft,
  configured: string[],
): L2TPIPv6PoolIssue | null {
  const name = text(draft.name);
  if (!name) return { problem: "poolNameRequired", prefix: "" };
  if (!current && configured.includes(name)) return { problem: "poolExists", prefix: "" };
  const prefixes = draft.prefixes.filter((row) => filled(row.prefix, row.mask));
  if (prefixes.some((row) => !text(row.prefix))) return { problem: "prefixRequired", prefix: "" };
  const duplicatePrefix = firstDuplicate(prefixes.map((row) => text(row.prefix)));
  if (duplicatePrefix) return { problem: "duplicatePrefix", prefix: duplicatePrefix };
  const delegates = draft.delegates.filter((row) => filled(row.prefix, row.delegation_prefix));
  // Lab verify: a delegate needs at least one prefix in the same pool.
  if (delegates.length > 0 && prefixes.length === 0) return { problem: "delegateWithoutPrefix", prefix: "" };
  if (delegates.some((row) => !text(row.prefix))) return { problem: "delegatePrefixRequired", prefix: "" };
  const duplicateDelegate = firstDuplicate(delegates.map((row) => text(row.prefix)));
  if (duplicateDelegate) return { problem: "duplicateDelegate", prefix: duplicateDelegate };
  return null;
}

/** The four ops of one tag list (prefix or delegate) and its optional child leaf. */
interface TagOps {
  set: string;
  remove: string;
  setChild: string;
  removeChild: string;
}

const PREFIX_OPS: TagOps = {
  set: "set_client_ipv6_pool_prefix",
  remove: "delete_client_ipv6_pool_prefix",
  setChild: "set_client_ipv6_pool_prefix_mask",
  removeChild: "delete_client_ipv6_pool_prefix_mask",
};

const DELEGATE_OPS: TagOps = {
  set: "set_client_ipv6_pool_delegate",
  remove: "delete_client_ipv6_pool_delegate",
  setChild: "set_client_ipv6_pool_delegate_prefix",
  removeChild: "delete_client_ipv6_pool_delegate_prefix",
};

/**
 * One tag list keyed by its trimmed prefix: a removed entry is deleted, a new
 * or changed one is set. The child leaf (mask or delegation length) is
 * optional on the lab: its set replaces the single value and creates the
 * entry, and a cleared one is deleted alone.
 */
function tagRows(ops: BatchOperation[], names: TagOps, before: Map<string, string>, after: Map<string, string>): void {
  for (const prefix of before.keys()) {
    if (!after.has(prefix)) ops.push({ op: names.remove, value: prefix });
  }
  for (const [prefix, value] of after) {
    const was = before.get(prefix);
    if (was === value) continue;
    if (value) ops.push({ op: names.setChild, value: `${prefix}|${value}` });
    else if (was === undefined) ops.push({ op: names.set, value: prefix });
    else ops.push({ op: names.removeChild, value: prefix });
  }
}

/** Ops for one IPv6 pool; `current` null creates it. The item is the pool name. */
export function ipv6PoolOps(current: L2TPClientIPv6Pool | null, draft: L2TPIPv6PoolDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!current) ops.push({ op: "create_client_ipv6_pool" });
  tagRows(
    ops,
    PREFIX_OPS,
    new Map<string, string>((current?.prefixes ?? []).map((p) => [text(p.prefix), text(p.mask)])),
    new Map<string, string>(draft.prefixes.filter((row) => text(row.prefix)).map((row) => [text(row.prefix), text(row.mask)])),
  );
  tagRows(
    ops,
    DELEGATE_OPS,
    new Map<string, string>((current?.delegates ?? []).map((d) => [text(d.prefix), text(d.delegation_prefix)])),
    new Map<string, string>(
      draft.delegates.filter((row) => text(row.prefix)).map((row) => [text(row.prefix), text(row.delegation_prefix)]),
    ),
  );
  return ops;
}
