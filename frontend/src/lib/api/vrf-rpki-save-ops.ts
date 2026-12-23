import type { VrfBatchOperation, VrfRpkiConfig } from "./vrf";
import { inRange, wholeText, type NumberRange } from "../validators/number-range";

/** Lab `val_help` ranges under `vrf name <vrf> protocols rpki` (1.5). */
export const RPKI_RANGES = {
  expire: { min: 600, max: 172800 },
  polling: { min: 1, max: 86400 },
  retry: { min: 1, max: 7200 },
  port: { min: 1, max: 65535 },
  preference: { min: 1, max: 255 },
} as const satisfies Record<string, NumberRange>;

export type RpkiRangeField = keyof typeof RPKI_RANGES;

export interface VrfRpkiCacheFields {
  address: string;
  port: string;
  preference: string;
  sourceAddress: string;
  sshUsername: string;
  sshKey: string;
}

export interface VrfRpkiFields {
  expire: string;
  polling: string;
  retry: string;
  caches: VrfRpkiCacheFields[];
}

export type VrfRpkiProblem =
  | { key: "cacheNameRequired" }
  | { key: "cacheNameDuplicate"; name: string }
  | { key: "cacheNameComma"; name: string }
  | { key: "portRequired"; name: string }
  | { key: "preferenceRequired"; name: string }
  | { key: "sshIncomplete"; name: string }
  | { key: "range"; field: RpkiRangeField; min: number; max: number; name?: string };

/** Every value as both the save check and the emit read it. */
function text(value: string | number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

/** A whole-number leaf as the range check, the compare and the emit read it: `007` is `7`. */
function whole(value: string | number | null | undefined): string {
  return wholeText(text(value));
}

/** The three interval leaves, normalized once for the save check and the emit. */
function intervals(fields: VrfRpkiFields): Record<"expire" | "polling" | "retry", string> {
  return { expire: whole(fields.expire), polling: whole(fields.polling), retry: whole(fields.retry) };
}

export function emptyVrfRpkiCache(): VrfRpkiCacheFields {
  return { address: "", port: "", preference: "", sourceAddress: "", sshUsername: "", sshKey: "" };
}

/** Form fields for the RPKI tree the config response returned (null when absent). */
export function vrfRpkiFields(rpki: VrfRpkiConfig | null | undefined): VrfRpkiFields {
  return {
    expire: text(rpki?.expire_interval),
    polling: text(rpki?.polling_period),
    retry: text(rpki?.retry_interval),
    caches: (rpki?.cache_servers ?? []).map((cache) => ({
      address: cache.address,
      port: text(cache.port),
      preference: text(cache.preference),
      sourceAddress: text(cache.source_address),
      sshUsername: text(cache.ssh?.username),
      sshKey: text(cache.ssh?.key),
    })),
  };
}

function normalizeCache(cache: VrfRpkiCacheFields): VrfRpkiCacheFields {
  return {
    address: text(cache.address),
    port: whole(cache.port),
    preference: whole(cache.preference),
    sourceAddress: text(cache.sourceAddress),
    sshUsername: text(cache.sshUsername),
    sshKey: text(cache.sshKey),
  };
}

function hasData(cache: VrfRpkiCacheFields): boolean {
  return Boolean(
    cache.port || cache.preference || cache.sourceAddress || cache.sshUsername || cache.sshKey,
  );
}

/** Rows the emit keeps: trimmed, with a never-filled blank row dropped. */
function cacheRows(fields: VrfRpkiFields): VrfRpkiCacheFields[] {
  return fields.caches.map(normalizeCache).filter((cache) => cache.address || hasData(cache));
}

/** A blank value passes here; the required cache leaves are checked before this. */
function rangeProblem(value: string, field: RpkiRangeField, name?: string): VrfRpkiProblem | null {
  if (inRange(value, RPKI_RANGES[field])) return null;
  const { min, max } = RPKI_RANGES[field];
  return name ? { key: "range", field, min, max, name } : { key: "range", field, min, max };
}

/**
 * A save the lab commit would reject, or the batch split could not carry:
 * every cache needs `port` and `preference`, SSH needs both `key` and
 * `username`, and a comma would split the cache name from its value.
 */
export function vrfRpkiProblem(fields: VrfRpkiFields): VrfRpkiProblem | null {
  const globals = intervals(fields);
  for (const field of ["expire", "polling", "retry"] as const) {
    const problem = rangeProblem(globals[field], field);
    if (problem) return problem;
  }
  const seen = new Set<string>();
  for (const cache of cacheRows(fields)) {
    const name = cache.address;
    if (!name) return { key: "cacheNameRequired" };
    if (name.includes(",")) return { key: "cacheNameComma", name };
    if (seen.has(name)) return { key: "cacheNameDuplicate", name };
    seen.add(name);
    if (!cache.port) return { key: "portRequired", name };
    if (!cache.preference) return { key: "preferenceRequired", name };
    const problem = rangeProblem(cache.port, "port", name) || rangeProblem(cache.preference, "preference", name);
    if (problem) return problem;
    if (Boolean(cache.sshUsername) !== Boolean(cache.sshKey)) {
      return { key: "sshIncomplete", name };
    }
  }
  return null;
}

/** Optional value leaf: a set replaces it, a cleared field deletes it. */
function leaf(
  ops: VrfBatchOperation[],
  op: string,
  setValue: string,
  deleteValue: string,
  before: string,
  after: string,
): void {
  if (after === before) return;
  ops.push(after ? { op: `set_${op}`, value: `${setValue},${after}` } : { op: `delete_${op}`, value: deleteValue });
}

/** Leaf the lab requires on its parent: only replaced; it goes with the parent delete. */
function requiredLeaf(
  ops: VrfBatchOperation[],
  op: string,
  setValue: string,
  before: string,
  after: string,
): void {
  if (after && after !== before) ops.push({ op: `set_${op}`, value: `${setValue},${after}` });
}

/** Ops that turn the loaded RPKI tree into the edited one, all in one batch. */
export function buildVrfRpkiSaveOps(
  vrfName: string,
  original: VrfRpkiFields,
  updated: VrfRpkiFields,
): VrfBatchOperation[] {
  const ops: VrfBatchOperation[] = [];
  const globals: [string, keyof Omit<VrfRpkiFields, "caches">][] = [
    ["vrf_rpki_expire_interval", "expire"],
    ["vrf_rpki_polling_period", "polling"],
    ["vrf_rpki_retry_interval", "retry"],
  ];
  const globalsBefore = intervals(original);
  const globalsAfter = intervals(updated);
  for (const [op, key] of globals) {
    leaf(ops, op, vrfName, vrfName, globalsBefore[key], globalsAfter[key]);
  }

  const before = new Map(cacheRows(original).map((cache) => [cache.address, cache]));
  const after = new Map(cacheRows(updated).map((cache) => [cache.address, cache]));
  for (const name of before.keys()) {
    if (!after.has(name)) ops.push({ op: "delete_vrf_rpki_cache", value: `${vrfName},${name}` });
  }
  for (const [name, cache] of after) {
    const old = before.get(name);
    if (!old) ops.push({ op: "set_vrf_rpki_cache", value: `${vrfName},${name}` });
    const prev = old ?? emptyVrfRpkiCache();
    const key = `${vrfName},${name}`;
    requiredLeaf(ops, "vrf_rpki_cache_port", key, prev.port, cache.port);
    requiredLeaf(ops, "vrf_rpki_cache_preference", key, prev.preference, cache.preference);
    leaf(ops, "vrf_rpki_cache_source_address", key, key, prev.sourceAddress, cache.sourceAddress);
    // The lab requires SSH username and key together: each is replaced by a
    // set, and clearing SSH deletes the `ssh` parent.
    if (!cache.sshUsername && !cache.sshKey) {
      if (prev.sshUsername || prev.sshKey) ops.push({ op: "delete_vrf_rpki_cache_ssh", value: key });
    } else {
      requiredLeaf(ops, "vrf_rpki_cache_ssh_username", key, prev.sshUsername, cache.sshUsername);
      requiredLeaf(ops, "vrf_rpki_cache_ssh_key", key, prev.sshKey, cache.sshKey);
    }
  }
  return ops;
}

export function enableVrfRpkiOps(vrfName: string): VrfBatchOperation[] {
  return [{ op: "set_vrf_rpki", value: vrfName }];
}

export function deleteVrfRpkiOps(vrfName: string): VrfBatchOperation[] {
  return [{ op: "delete_vrf_rpki", value: vrfName }];
}
