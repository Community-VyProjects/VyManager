/**
 * Batch ops for one L2TP RADIUS server. The save diffs the draft against the
 * loaded server: a changed leaf is set, a cleared leaf is deleted, and an
 * untouched leaf emits nothing. The save checks and the emit read every value
 * through the same normalizers.
 *
 * L2TP ops name the server inside `value` (the batch item is a placeholder):
 * a set takes `<address>|<value>`, a delete or a flag takes `<address>`.
 */
import type { BatchOperation, L2TPRadiusServer } from "./l2tp";

/** What the config response returns for a stored key. */
export const MASKED_SECRET = "***";

/** A failed save check: a message key and the values its text names. */
export interface SaveIssue<K extends string> {
  problem: K;
  params: Record<string, string | number>;
}

export interface NumberRange {
  min: number;
  max: number;
}

/**
 * Lab ranges (node.def `val_help` and `numeric --range`, the same on 1.4 and
 * 1.5) of `authentication radius server <address>` leaves.
 */
export const L2TP_RADIUS_SERVER_RANGES = {
  port: { min: 1, max: 65535 },
  acctPort: { min: 1, max: 65535 },
  priority: { min: 1, max: 255 },
  failTime: { min: 0, max: 600 },
} as const satisfies Record<string, NumberRange>;

export interface L2TPRadiusServerDraft {
  address: string;
  /** Blank keeps the stored key; the lab requires one, so it has no delete. */
  key: string;
  port: string;
  acct_port: string;
  priority: string;
  fail_time: string;
  disabled: boolean;
  backup: boolean;
  disable_accounting: boolean;
}

export type L2TPRadiusServerProblem =
  | "addressRequired"
  | "addressHasPipe"
  | "addressExists"
  | "keyRequired"
  | "keyIsMask"
  | "portRange"
  | "acctPortRange"
  | "priorityRange"
  | "failTimeRange";

function issue<K extends string>(problem: K, params: Record<string, string | number> = {}): SaveIssue<K> {
  return { problem, params };
}

/** Text leaf as both the save checks and the emit read it. */
function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/**
 * Key as both the save checks and the emit read it: never trimmed. A blank
 * one counts as not typed (the L2TP router would pass it through), and the
 * mask is never a key to write.
 */
function secret(value: string | null | undefined): string {
  const v = value ?? "";
  if (v === MASKED_SECRET) return "";
  return v.trim() ? v : "";
}

/** A filled value that is not a whole number inside the range, as a keyed issue. */
function rangeIssue<K extends string>(
  problem: K,
  value: string | null | undefined,
  range: NumberRange,
): SaveIssue<K> | null {
  const v = text(value);
  if (!v) return null;
  if (/^\d+$/.test(v) && Number(v) >= range.min && Number(v) <= range.max) return null;
  return issue(problem, { min: range.min, max: range.max });
}

/**
 * A save the form must refuse, or null. `current` is the server being edited
 * (null when adding); `configured` lists the configured server addresses.
 */
export function radiusServerProblem(
  current: L2TPRadiusServer | null,
  draft: L2TPRadiusServerDraft,
  configured: string[],
): SaveIssue<L2TPRadiusServerProblem> | null {
  const address = text(draft.address);
  if (!address) return issue("addressRequired");
  if (!current) {
    // `|` separates the op's value parameters, so an address may not carry one.
    if (address.includes("|")) return issue("addressHasPipe");
    if (configured.includes(address)) return issue("addressExists", { address });
  }
  if (draft.key === MASKED_SECRET) return issue("keyIsMask");
  // Lab verify (accel_ppp_util): a RADIUS server needs a key.
  if (!current?.key && !secret(draft.key)) return issue("keyRequired");
  return rangeIssue("portRange", draft.port, L2TP_RADIUS_SERVER_RANGES.port)
    ?? rangeIssue("acctPortRange", draft.acct_port, L2TP_RADIUS_SERVER_RANGES.acctPort)
    ?? rangeIssue("priorityRange", draft.priority, L2TP_RADIUS_SERVER_RANGES.priority)
    ?? rangeIssue("failTimeRange", draft.fail_time, L2TP_RADIUS_SERVER_RANGES.failTime);
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(
  ops: BatchOperation[],
  address: string,
  setOp: string,
  deleteOp: string,
  before: string | null | undefined,
  after: string,
): void {
  const b = text(before);
  const a = text(after);
  if (a === b) return;
  ops.push(a ? { op: setOp, value: `${address}|${a}` } : { op: deleteOp, value: address });
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(
  ops: BatchOperation[],
  address: string,
  setOp: string,
  deleteOp: string,
  before: boolean,
  after: boolean,
): void {
  if (before === after) return;
  ops.push({ op: after ? setOp : deleteOp, value: address });
}

/**
 * Ops for one server; `current` null creates it. The address of a configured
 * server is its name and never changes.
 */
export function radiusServerOps(current: L2TPRadiusServer | null, draft: L2TPRadiusServerDraft): BatchOperation[] {
  const address = current ? current.address : text(draft.address);
  const ops: BatchOperation[] = [];
  if (!current) ops.push({ op: "create_radius_server", value: address });
  const key = secret(draft.key);
  if (key) ops.push({ op: "set_radius_server_key", value: `${address}|${key}` });
  leaf(ops, address, "set_radius_server_port", "delete_radius_server_port", current?.port, draft.port);
  leaf(ops, address, "set_radius_server_acct_port", "delete_radius_server_acct_port", current?.acct_port, draft.acct_port);
  leaf(ops, address, "set_radius_server_priority", "delete_radius_server_priority", current?.priority, draft.priority);
  leaf(ops, address, "set_radius_server_fail_time", "delete_radius_server_fail_time", current?.fail_time, draft.fail_time);
  flag(ops, address, "set_radius_server_disable", "delete_radius_server_disable", !!current?.disabled, draft.disabled);
  flag(ops, address, "set_radius_server_backup", "delete_radius_server_backup", !!current?.backup, draft.backup);
  flag(ops, address, "set_radius_server_disable_accounting", "delete_radius_server_disable_accounting",
    !!current?.disable_accounting, draft.disable_accounting);
  return ops;
}
