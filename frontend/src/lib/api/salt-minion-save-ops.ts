import type {
  BatchOperation,
  SaltMinionCapabilities,
  SaltMinionConfig,
} from "./salt-minion";
import { canonicalAddress, isIPAddress } from "./bgp-ranges";

export interface SaltMinionIntervalRange {
  min: number;
  max: number;
}

/** The interval bounds from capabilities, or null when they are missing. */
export function saltMinionIntervalRange(
  capabilities: Pick<SaltMinionCapabilities, "features"> | null | undefined,
): SaltMinionIntervalRange | null {
  const range = capabilities?.features?.interval?.range;
  return typeof range?.min === "number" && typeof range?.max === "number"
    ? { min: range.min, max: range.max }
    : null;
}

/** The settings modal's raw field values. `hash` and `sourceInterface` "" = unset. */
export interface SaltMinionDraft {
  masters: string[];
  id: string;
  interval: string;
  hash: string;
  masterKey: string;
  sourceInterface: string;
}

export function draftFromConfig(config: SaltMinionConfig): SaltMinionDraft {
  return {
    masters: [...config.masters],
    id: config.id ?? "",
    interval: config.interval !== null ? String(config.interval) : "",
    hash: config.hash ?? "",
    masterKey: config.master_key ?? "",
    sourceInterface: config.source_interface ?? "",
  };
}

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** The one normalizer the save check and the emit both read. */
export function normalizeDraft(draft: SaltMinionDraft): SaltMinionDraft {
  return {
    masters: draft.masters.map(text).filter(Boolean),
    id: text(draft.id),
    interval: text(draft.interval),
    hash: text(draft.hash),
    masterKey: text(draft.masterKey),
    sourceInterface: text(draft.sourceInterface),
  };
}

/** Lab `fqdn` validator: a letter or digit, then letters, digits, `-` and `.`. */
const FQDN = /^[A-Za-z0-9][-.A-Za-z0-9]*$/;

/** A `master` value the lab ip-address or fqdn validator takes. */
export function isSaltMasterAddress(value: string): boolean {
  const master = text(value);
  // ipaddrcheck rejects an IPv6 address with a dotted IPv4 tail (::ffff:192.0.2.1).
  const dottedIPv6 = master.includes(":") && master.includes(".");
  return (isIPAddress(master) && !dottedIPv6) || FQDN.test(master);
}

export type SaltMinionProblem =
  | { key: "masterInvalid"; values: { master: string } }
  | { key: "masterDuplicate"; values: { master: string } }
  | { key: "intervalRange"; values: { min: number; max: number } };

/** Blocks a save the lab validators would reject. */
export function saltMinionProblem(
  draft: SaltMinionDraft,
  range: SaltMinionIntervalRange,
): SaltMinionProblem | null {
  const normalized = normalizeDraft(draft);
  const seen = new Set<string>();
  for (const master of normalized.masters) {
    if (!isSaltMasterAddress(master)) return { key: "masterInvalid", values: { master } };
    const key = isIPAddress(master) ? canonicalAddress(master) : master.toLowerCase();
    if (seen.has(key)) return { key: "masterDuplicate", values: { master } };
    seen.add(key);
  }
  if (normalized.interval) {
    const interval = /^\d{1,9}$/.test(normalized.interval) ? Number(normalized.interval) : null;
    if (interval === null || interval < range.min || interval > range.max) {
      return { key: "intervalRange", values: { min: range.min, max: range.max } };
    }
  }
  return null;
}

/** A single-value leaf: set when changed to a value, delete when cleared. */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string | null,
  after: string,
): void {
  const stored = text(before);
  if (after === stored) return;
  if (after) ops.push({ op: setOp, value: after });
  else ops.push({ op: deleteOp });
}

/**
 * The ops that turn `original` into `draft`. A set replaces a single value, so
 * a leaf is only deleted when it is cleared. `master` is multi: removed values
 * are deleted one by one and new ones appended; emptying the list deletes it.
 */
export function saltMinionOps(original: SaltMinionConfig, draft: SaltMinionDraft): BatchOperation[] {
  const updated = normalizeDraft(draft);
  const ops: BatchOperation[] = [];

  const stored = original.masters.map(text);
  const wanted = [...new Set(updated.masters)];
  if (wanted.length === 0 && stored.length > 0) {
    ops.push({ op: "delete_all_masters" });
  } else {
    for (const master of stored) {
      if (!wanted.includes(master)) ops.push({ op: "delete_master", value: master });
    }
    for (const master of wanted) {
      if (!stored.includes(master)) ops.push({ op: "set_master", value: master });
    }
  }

  leaf(ops, "set_id", "delete_id", original.id, updated.id);
  leaf(
    ops,
    "set_interval",
    "delete_interval",
    original.interval !== null ? String(original.interval) : null,
    updated.interval,
  );
  leaf(ops, "set_hash", "delete_hash", original.hash, updated.hash);
  leaf(ops, "set_master_key", "delete_master_key", original.master_key, updated.masterKey);
  leaf(
    ops,
    "set_source_interface",
    "delete_source_interface",
    original.source_interface,
    updated.sourceInterface,
  );
  return ops;
}

/** `delete service salt-minion`. */
export function saltMinionDeleteOps(): BatchOperation[] {
  return [{ op: "delete_salt_minion" }];
}
