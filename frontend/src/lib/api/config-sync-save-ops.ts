import type { BatchOperation, ConfigSyncCapabilities, ConfigSyncConfig } from "./config-sync";

/** What the config response returns for a stored secondary key. */
export const MASKED_SECRET = "***";

export type ConfigSyncRange = {
  min: number;
  max: number;
};

export interface ConfigSyncRanges {
  port: ConfigSyncRange;
  timeout: ConfigSyncRange;
}

function range(value: { min?: unknown; max?: unknown } | undefined): ConfigSyncRange | null {
  return typeof value?.min === "number" && typeof value?.max === "number"
    ? { min: value.min, max: value.max }
    : null;
}

/** The secondary port and timeout bounds from capabilities, or null when they are missing. */
export function configSyncRanges(
  capabilities: Pick<ConfigSyncCapabilities, "features"> | null | undefined,
): ConfigSyncRanges | null {
  const port = range(capabilities?.features?.secondary?.port?.range);
  const timeout = range(capabilities?.features?.secondary?.timeout?.range);
  return port && timeout ? { port, timeout } : null;
}

/**
 * The modal's raw field values. `key` "" keeps the stored key; the response
 * never returns it. `sections` maps a section to the children that narrow it;
 * an empty list syncs the whole section.
 */
export interface ConfigSyncDraft {
  mode: string;
  address: string;
  key: string;
  port: string;
  timeout: string;
  sections: Record<string, string[]>;
}

export function draftFromConfig(config: ConfigSyncConfig): ConfigSyncDraft {
  return {
    mode: config.mode ?? "",
    address: config.secondary.address ?? "",
    key: "",
    port: config.secondary.port !== null ? String(config.secondary.port) : "",
    timeout: config.secondary.timeout !== null ? String(config.secondary.timeout) : "",
    sections: Object.fromEntries(
      Object.entries(config.sections).map(([name, children]) => [name, [...children]]),
    ),
  };
}

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** The one normalizer the save check and the emit both read. */
export function normalizeDraft(draft: ConfigSyncDraft): ConfigSyncDraft {
  return {
    mode: text(draft.mode),
    address: text(draft.address),
    key: text(draft.key),
    port: text(draft.port),
    timeout: text(draft.timeout),
    sections: Object.fromEntries(
      Object.entries(draft.sections).map(([name, children]) => [name, [...new Set(children)].sort()]),
    ),
  };
}

export type ConfigSyncProblem =
  | { key: "modeRequired" }
  | { key: "addressRequired" }
  | { key: "keyRequired" }
  | { key: "keyIsMask" }
  | { key: "portRange"; values: ConfigSyncRange }
  | { key: "timeoutRange"; values: ConfigSyncRange }
  | { key: "sectionRequired" };

function inRange(value: string, bounds: ConfigSyncRange): boolean {
  if (!/^\d{1,9}$/.test(value)) return false;
  const number = Number(value);
  return number >= bounds.min && number <= bounds.max;
}

/**
 * Blocks a save the lab would reject: mode, secondary address and key are
 * mandatory, and a service with no section is refused when it is created.
 */
export function configSyncProblem(
  original: ConfigSyncConfig,
  draft: ConfigSyncDraft,
  ranges: ConfigSyncRanges,
): ConfigSyncProblem | null {
  const updated = normalizeDraft(draft);
  if (!updated.mode) return { key: "modeRequired" };
  if (!updated.address) return { key: "addressRequired" };
  if (updated.key === MASKED_SECRET) return { key: "keyIsMask" };
  if (!updated.key && original.secondary.key === null) return { key: "keyRequired" };
  if (updated.port && !inRange(updated.port, ranges.port)) {
    return { key: "portRange", values: ranges.port };
  }
  if (updated.timeout && !inRange(updated.timeout, ranges.timeout)) {
    return { key: "timeoutRange", values: ranges.timeout };
  }
  if (Object.keys(updated.sections).length === 0) return { key: "sectionRequired" };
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

/** `system login` is the 1.5-only node with its own ops; every other child goes through section_sub. */
function childOp(action: "set" | "delete", section: string, child: string): BatchOperation {
  if (section === "system" && child === "login") {
    return { op: action === "set" ? "set_section_system_login" : "delete_section_system_login" };
  }
  return { op: action === "set" ? "set_section_sub" : "delete_section_sub", value: `${section},${child}` };
}

/**
 * The ops that turn `original` into `draft`, in one batch. A typed key is set;
 * a blank key keeps the stored one. A section the user removed is deleted
 * with its children. Dropping every child of a kept section leaves the bare
 * section node, which syncs all of it.
 */
export function configSyncOps(original: ConfigSyncConfig, draft: ConfigSyncDraft): BatchOperation[] {
  const updated = normalizeDraft(draft);
  const ops: BatchOperation[] = [];

  leaf(ops, "set_mode", "delete_mode", original.mode, updated.mode);
  leaf(ops, "set_secondary_address", "delete_secondary_address", original.secondary.address, updated.address);
  if (updated.key) ops.push({ op: "set_secondary_key", value: updated.key });
  leaf(
    ops,
    "set_secondary_port",
    "delete_secondary_port",
    original.secondary.port !== null ? String(original.secondary.port) : null,
    updated.port,
  );
  leaf(
    ops,
    "set_secondary_timeout",
    "delete_secondary_timeout",
    original.secondary.timeout !== null ? String(original.secondary.timeout) : null,
    updated.timeout,
  );

  const names = [...new Set([...Object.keys(original.sections), ...Object.keys(updated.sections)])].sort();
  for (const name of names) {
    const stored = original.sections[name];
    const wanted = updated.sections[name];
    if (wanted === undefined) {
      ops.push({ op: "delete_section", value: name });
      continue;
    }
    if (stored === undefined) {
      if (wanted.length === 0) ops.push({ op: "set_section", value: name });
      for (const child of wanted) ops.push(childOp("set", name, child));
      continue;
    }
    for (const child of stored) {
      if (!wanted.includes(child)) ops.push(childOp("delete", name, child));
    }
    for (const child of wanted) {
      if (!stored.includes(child)) ops.push(childOp("set", name, child));
    }
  }
  return ops;
}

/** `delete service config-sync`. */
export function configSyncDeleteOps(): BatchOperation[] {
  return [{ op: "delete_config_sync" }];
}
