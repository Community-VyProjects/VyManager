import type { RpkiBatchOperation, RpkiCacheServer, RpkiCapabilities, RpkiConfig } from "./rpki";
import { isIPv4Address } from "../validators/ipv4-address";
import { inRange, wholeText, type NumberRange } from "../validators/number-range";
import { canonicalAddress, isIPAddressOrFqdn } from "../validators/ip-address";

// ============================================================================
// Form fields. Every value the save check and the emit read goes through
// rpkiText (a number through wholeText, which drops leading zeros), so a padded
// value is checked and sent the same way.
// ============================================================================

export type RpkiRangeKey = "expire_interval" | "polling_period" | "retry_interval" | "port" | "preference";
export type RpkiTimerKey = "expire_interval" | "polling_period" | "retry_interval";

export const RPKI_TIMER_KEYS: readonly RpkiTimerKey[] = ["expire_interval", "polling_period", "retry_interval"];

export interface RpkiCacheFields {
  address: string;
  port: string;
  preference: string;
  sourceAddress: string;
  sshEnabled: boolean;
  sshKey: string;
  sshUsername: string;
}

export type RpkiTimerFields = Record<RpkiTimerKey, string>;

type Caps = Pick<RpkiCapabilities, "ranges" | "features"> | null | undefined;

export type RpkiProblem =
  | { key: "addressRequired" }
  | { key: "addressInvalid" }
  | { key: "addressExists"; name: string }
  | { key: "portRequired" }
  | { key: "preferenceRequired" }
  | { key: "preferenceTaken"; name: string }
  | { key: "sourceAddressInvalid" }
  | { key: "sshIncomplete" }
  | { key: "usernameInvalid" }
  | { key: "numberInvalid"; field: RpkiRangeKey }
  | { key: "range"; field: RpkiRangeKey; min: number; max: number };

/** A value as the check and the emit read it: trimmed, "" when unset. */
export function rpkiText(value: string | number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

export function rpkiCacheFields(server: RpkiCacheServer | null | undefined): RpkiCacheFields {
  return {
    address: rpkiText(server?.address),
    port: rpkiText(server?.port),
    preference: rpkiText(server?.preference),
    sourceAddress: rpkiText(server?.source_address),
    sshEnabled: server?.ssh != null,
    sshKey: rpkiText(server?.ssh?.key),
    sshUsername: rpkiText(server?.ssh?.username),
  };
}

function normalizeCache(fields: RpkiCacheFields): RpkiCacheFields {
  return {
    address: rpkiText(fields.address),
    port: wholeText(fields.port),
    preference: wholeText(fields.preference),
    sourceAddress: rpkiText(fields.sourceAddress),
    sshEnabled: fields.sshEnabled,
    sshKey: rpkiText(fields.sshKey),
    sshUsername: rpkiText(fields.sshUsername),
  };
}

export function rpkiTimerFields(config: RpkiConfig | null | undefined): RpkiTimerFields {
  return {
    expire_interval: rpkiText(config?.expire_interval),
    polling_period: rpkiText(config?.polling_period),
    retry_interval: rpkiText(config?.retry_interval),
  };
}

// ============================================================================
// Save checks: what the lab commit would reject (proven on 1.4 and 1.5)
// ============================================================================

export function rpkiRange(caps: Caps, key: RpkiRangeKey): NumberRange | null {
  const range = caps?.ranges?.[key];
  return range && typeof range.min === "number" && typeof range.max === "number" ? range : null;
}

function rangeProblem(caps: Caps, field: RpkiRangeKey, value: string): RpkiProblem | null {
  if (!value) return null;
  if (!/^\d{1,10}$/.test(value)) return { key: "numberInvalid", field };
  const range = rpkiRange(caps, field);
  return !range || inRange(value, range) ? null : { key: "range", field, min: range.min, max: range.max };
}

/**
 * A cache save the lab would reject: the address is an `ip-address` or `fqdn` (no zone index, no
 * dotted IPv6 tail) not used by another cache, port and preference are required on every cache,
 * no two caches share a preference, SSH needs both a key and a username, and source-address is an
 * IPv4 address. A comma would split the address from its value in the batch, which the address
 * check rules out.
 */
export function rpkiCacheProblem(
  fields: RpkiCacheFields,
  original: RpkiCacheServer | null,
  servers: RpkiCacheServer[],
  caps: Caps,
): RpkiProblem | null {
  const cache = normalizeCache(fields);
  if (!cache.address) return { key: "addressRequired" };
  if (!isIPAddressOrFqdn(cache.address)) return { key: "addressInvalid" };
  if (!original) {
    const key = canonicalAddress(cache.address);
    const taken = servers.find((s) => canonicalAddress(s.address) === key);
    if (taken) return { key: "addressExists", name: taken.address };
  }
  if (!cache.port) return { key: "portRequired" };
  const port = rangeProblem(caps, "port", cache.port);
  if (port) return port;
  if (!cache.preference) return { key: "preferenceRequired" };
  const preference = rangeProblem(caps, "preference", cache.preference);
  if (preference) return preference;
  const self = original?.address ?? cache.address;
  const taken = servers.find((s) => s.address !== self && s.preference != null && wholeText(s.preference) === cache.preference);
  if (taken) return { key: "preferenceTaken", name: taken.address };
  if (caps?.features.cache_source_address.supported && cache.sourceAddress && !isIPv4Address(cache.sourceAddress)) {
    return { key: "sourceAddressInvalid" };
  }
  if (cache.sshEnabled) {
    if (!cache.sshKey || !cache.sshUsername) return { key: "sshIncomplete" };
    if (!/^[\x00-\x7f]{1,128}$/.test(cache.sshUsername)) return { key: "usernameInvalid" };
  }
  return null;
}

export function rpkiTimerProblem(fields: RpkiTimerFields, caps: Caps): RpkiProblem | null {
  for (const key of RPKI_TIMER_KEYS) {
    const problem = rangeProblem(caps, key, wholeText(fields[key]));
    if (problem) return problem;
  }
  return null;
}

// ============================================================================
// Emit
// ============================================================================

/** Optional value leaf: a set replaces it, a cleared field deletes it. */
function leaf(
  ops: RpkiBatchOperation[],
  op: string,
  name: string | null,
  before: string,
  after: string,
): void {
  if (after === before) return;
  if (after) ops.push({ op: `set_${op}`, value: name === null ? after : `${name},${after}` });
  else ops.push(name === null ? { op: `delete_${op}` } : { op: `delete_${op}`, value: name });
}

/** Leaf the lab requires on its parent: only replaced by a set; it goes with the parent delete. */
function requiredLeaf(ops: RpkiBatchOperation[], op: string, name: string, before: string, after: string): void {
  if (after && after !== before) ops.push({ op: `set_${op}`, value: `${name},${after}` });
}

/**
 * Ops that turn the loaded cache (null on create) into the edited one, in
 * one batch. Port, preference and the SSH key and username are never
 * deleted alone (the lab refuses each); turning SSH off deletes `ssh`.
 */
export function rpkiCacheOps(
  original: RpkiCacheServer | null,
  fields: RpkiCacheFields,
  caps: Caps,
): RpkiBatchOperation[] {
  const cache = normalizeCache(fields);
  const before = rpkiCacheFields(original);
  const name = original ? before.address : cache.address;
  const ops: RpkiBatchOperation[] = [];
  if (!original) ops.push({ op: "set_cache", value: name });
  requiredLeaf(ops, "cache_port", name, before.port, cache.port);
  requiredLeaf(ops, "cache_preference", name, before.preference, cache.preference);
  if (caps?.features.cache_source_address.supported) {
    leaf(ops, "cache_source_address", name, before.sourceAddress, cache.sourceAddress);
  }
  if (!cache.sshEnabled) {
    if (before.sshEnabled) ops.push({ op: "delete_cache_ssh", value: name });
  } else {
    requiredLeaf(ops, "cache_ssh_key", name, before.sshKey, cache.sshKey);
    requiredLeaf(ops, "cache_ssh_username", name, before.sshUsername, cache.sshUsername);
  }
  return ops;
}

export function rpkiTimerOps(config: RpkiConfig, fields: RpkiTimerFields): RpkiBatchOperation[] {
  const before = rpkiTimerFields(config);
  const ops: RpkiBatchOperation[] = [];
  for (const key of RPKI_TIMER_KEYS) {
    leaf(ops, key, null, before[key], wholeText(fields[key]));
  }
  return ops;
}

export const rpkiDeleteOps = {
  cache: (address: string): RpkiBatchOperation[] => [{ op: "delete_cache", value: address }],
  all: (): RpkiBatchOperation[] => [{ op: "delete_rpki" }],
};

// ============================================================================
// Page deletes
// ============================================================================

/** One cache server, or the whole `protocols rpki` tree. */
export type RpkiDeleteKind = "cache" | "all";

/** What a page delete removes; `name` is the cache address, empty for the whole-tree delete. */
export interface RpkiDeleteSubject {
  kind: RpkiDeleteKind;
  name: string;
}

/** True while the loaded config still holds the subject, so its confirm may stay open. */
export function rpkiDeleteSubjectPresent(config: RpkiConfig, subject: RpkiDeleteSubject): boolean {
  switch (subject.kind) {
    case "cache": return config.cache_servers.some((server) => server.address === subject.name);
    case "all": return config.configured;
  }
}
