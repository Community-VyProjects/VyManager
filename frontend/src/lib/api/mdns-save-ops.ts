import type { BatchOperation, MdnsCapabilities, MdnsConfig } from "./mdns";
import { flag, wholeLeaf, leaf } from "./pim-save-ops";
import { isFqdn } from "../validators/ip-address";
import { inRange, wholeText, type NumberRange } from "../validators/number-range";

/** A repeater that is not disabled fails the commit with fewer interfaces. */
export const MDNS_MIN_INTERFACES = 2;

/** The cache-entries bounds from capabilities, or null when they are missing. */
export function mdnsCacheEntriesRange(
  capabilities: Pick<MdnsCapabilities, "ranges"> | null | undefined,
): NumberRange | null {
  const range = capabilities?.ranges?.cache_entries;
  return typeof range?.min === "number" && typeof range?.max === "number"
    ? { min: range.min, max: range.max }
    : null;
}

/** The settings modal's raw field values. `cacheEntries` and `ipVersion` "" = unset. */
export interface MdnsDraft {
  disable: boolean;
  vrrpDisable: boolean;
  interfaces: string[];
  allowServices: string[];
  browseDomains: string[];
  cacheEntries: string;
  ipVersion: string;
}

export function draftFromConfig(config: MdnsConfig): MdnsDraft {
  return {
    disable: config.disable,
    vrrpDisable: config.vrrp_disable,
    interfaces: [...config.interfaces],
    allowServices: [...config.allow_services],
    browseDomains: [...config.browse_domains],
    cacheEntries: config.cache_entries ?? "",
    ipVersion: config.ip_version ?? "",
  };
}

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function texts(values: string[]): string[] {
  return values.map(text).filter(Boolean);
}

/** The one normalizer the save check and the emit both read. */
export function normalizeDraft(draft: MdnsDraft): MdnsDraft {
  return {
    disable: draft.disable,
    vrrpDisable: draft.vrrpDisable,
    interfaces: texts(draft.interfaces),
    allowServices: texts(draft.allowServices),
    browseDomains: texts(draft.browseDomains),
    cacheEntries: wholeText(draft.cacheEntries),
    ipVersion: text(draft.ipVersion),
  };
}

/** The lab regex of `allow-service`. */
const SERVICE_NAME = /^[-_.a-zA-Z0-9]+$/;

/** An `allow-service` value the lab takes. */
export function isMdnsServiceName(value: string): boolean {
  return SERVICE_NAME.test(value);
}

export type MdnsProblem =
  | { key: "interfacesMin"; values: { min: number } }
  | { key: "cacheEntriesRange"; values: NumberRange }
  | { key: "allowServiceInvalid"; values: { value: string } }
  | { key: "browseDomainInvalid"; values: { value: string } }
  | { key: "duplicate"; values: { value: string } };

function listProblem(
  values: string[],
  valid: (value: string) => boolean,
  invalidKey: "allowServiceInvalid" | "browseDomainInvalid",
): MdnsProblem | null {
  const seen = new Set<string>();
  for (const value of values) {
    if (!valid(value)) return { key: invalidKey, values: { value } };
    if (seen.has(value)) return { key: "duplicate", values: { value } };
    seen.add(value);
  }
  return null;
}

/** Blocks a save the lab would refuse at set or at commit. */
export function mdnsProblem(draft: MdnsDraft, range: NumberRange): MdnsProblem | null {
  const normalized = normalizeDraft(draft);
  if (!normalized.disable && new Set(normalized.interfaces).size < MDNS_MIN_INTERFACES) {
    return { key: "interfacesMin", values: { min: MDNS_MIN_INTERFACES } };
  }
  if (!inRange(normalized.cacheEntries, range)) {
    return { key: "cacheEntriesRange", values: { min: range.min, max: range.max } };
  }
  return (
    listProblem(normalized.allowServices, isMdnsServiceName, "allowServiceInvalid") ??
    listProblem(normalized.browseDomains, isFqdn, "browseDomainInvalid")
  );
}

/**
 * A multi leaf: emptying a stored list deletes the list; otherwise removed values are
 * deleted one by one, by their stored text, and new ones are set.
 */
function list(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  deleteAllOp: string,
  before: string[],
  after: string[],
): void {
  const stored = texts(before);
  const wanted = [...new Set(after)];
  if (wanted.length === 0) {
    if (stored.length > 0) ops.push({ op: deleteAllOp });
    return;
  }
  for (const value of stored) {
    if (!wanted.includes(value)) ops.push({ op: deleteOp, value });
  }
  for (const value of wanted) {
    if (!stored.includes(value)) ops.push({ op: setOp, value });
  }
}

/**
 * The ops that turn `original` into `draft`, in one batch. A set replaces a single value,
 * so a leaf is only deleted when it is cleared, and an unset leaf the user left alone is
 * never written (the device default applies).
 */
export function mdnsOps(original: MdnsConfig, draft: MdnsDraft): BatchOperation[] {
  const updated = normalizeDraft(draft);
  const ops: BatchOperation[] = [];
  flag(ops, "set_disable", "delete_disable", undefined, original.disable, updated.disable);
  flag(ops, "set_vrrp_disable", "delete_vrrp_disable", undefined, original.vrrp_disable, updated.vrrpDisable);
  list(ops, "set_interface", "delete_interface", "delete_interfaces", original.interfaces, updated.interfaces);
  list(
    ops,
    "set_allow_service",
    "delete_allow_service",
    "delete_allow_services",
    original.allow_services,
    updated.allowServices,
  );
  list(
    ops,
    "set_browse_domain",
    "delete_browse_domain",
    "delete_browse_domains",
    original.browse_domains,
    updated.browseDomains,
  );
  wholeLeaf(ops, "set_cache_entries", "delete_cache_entries", undefined, original.cache_entries, updated.cacheEntries);
  leaf(ops, "set_ip_version", "delete_ip_version", undefined, original.ip_version, updated.ipVersion);
  return ops;
}

/** `delete service mdns`. */
export function mdnsDeleteOps(): BatchOperation[] {
  return [{ op: "delete_mdns" }];
}
