import type {
  AuthoritativeDomain,
  BatchOperation,
  DNSForwardingCapabilities,
  DNSForwardingConfig,
  DNSForwardingRangeKey,
  DomainForwarder,
  NameServerEntry,
  ZoneCache,
} from "./dns-forwarding";
import { inRange, wholeText, type NumberRange } from "../validators/number-range";
import { canonicalAddress, canonicalPrefix } from "../validators/ip-address";
import { withPendingValue } from "../multi-value-pending";

// ============================================================================
// Core helpers
// ============================================================================

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function numberText(value: number | null | undefined): string {
  return value == null ? "" : String(value);
}

let lastRowId = 0;

/** A stable React key for a draft row the user can add or remove from the middle of a list. */
function rowId(): number {
  lastRowId += 1;
  return lastRowId;
}

/** Whether any field but the row key is filled. */
function filled(row: object): boolean {
  return Object.entries(row).some(([key, value]) => key !== "id" && Boolean(value));
}

/** Batch values are comma-joined in parameter order; the last part keeps its commas. */
function push(ops: BatchOperation[], op: string, parts: string[]): void {
  ops.push(parts.length > 0 ? { op, value: parts.join(",") } : { op });
}

/** A single-value leaf: a set replaces the value, a delete only when it is cleared. */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  parts: string[],
  before: string,
  after: string,
): void {
  if (before === after) return;
  if (after) push(ops, setOp, [...parts, after]);
  else push(ops, deleteOp, parts);
}

/** A leaf the lab requires: it is only ever replaced, never deleted alone. */
function requiredLeaf(ops: BatchOperation[], setOp: string, parts: string[], before: string, after: string): void {
  if (after && after !== before) push(ops, setOp, [...parts, after]);
}

/** A valueless leaf: set when turned on, delete when turned off. */
function flag(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  parts: string[],
  before: boolean,
  after: boolean,
): void {
  if (before !== after) push(ops, after ? setOp : deleteOp, parts);
}

/**
 * A `multi:` leaf: removed values are deleted one by one and new ones set.
 * Emptying a list that has a bulk delete op sends that op instead.
 */
function multi(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  bulkDeleteOp: string | null,
  parts: string[],
  before: string[],
  after: string[],
  key: (value: string) => string,
): void {
  const stored = new Map(before.map((value) => [key(value), value]));
  const wanted = new Map(after.map((value) => [key(value), value]));
  if (bulkDeleteOp && wanted.size === 0 && stored.size > 0) {
    push(ops, bulkDeleteOp, parts);
    return;
  }
  for (const [k, value] of stored) if (!wanted.has(k)) push(ops, deleteOp, [...parts, value]);
  for (const [k, value] of wanted) if (!stored.has(k)) push(ops, setOp, [...parts, value]);
}

/** Trimmed, non-empty values; `pending` is add-box text typed but not added, compared by the list's `key`. */
function list(values: string[], pending = "", key: (value: string) => string = exactKey): string[] {
  return withPendingValue(values, pending, key).map(text).filter(Boolean);
}

/** One spelling per address or prefix (`canonicalPrefix`: IPv6 lowercased and expanded; a leading `!` kept). */
export function addressKey(value: string): string {
  const trimmed = text(value);
  return trimmed.startsWith("!") ? `!${canonicalPrefix(trimmed.slice(1))}` : canonicalPrefix(trimmed);
}

function exactKey(value: string): string {
  return value;
}

function hostKey(value: string): string {
  return value.toLowerCase();
}

/** The `{min}`/`{max}` bounds of a numeric field, from capabilities. */
type DNSForwardingRanges = DNSForwardingCapabilities["ranges"];

// ============================================================================
// Save checks
// ============================================================================

/** Field labels the save checks name (`labels.<key>` in the catalog). */
export type DNSForwardingLabel =
  | "listenAddresses"
  | "allowFrom"
  | "port"
  | "cacheSize"
  | "negativeTtl"
  | "timeout"
  | "serveStaleExtension"
  | "sourceAddresses"
  | "excludeThrottleAddresses"
  | "ecsAddFor"
  | "ecsIpv4Bits"
  | "ednsSubnetAllowList"
  | "minimumTtlOverride"
  | "recursionExcludeAddresses"
  | "ttlPercent"
  | "nameServers"
  | "ipAddress"
  | "domain"
  | "zone"
  | "hostname"
  | "addresses"
  | "values"
  | "targets"
  | "target"
  | "value"
  | "ttl"
  | "servers"
  | "server"
  | "priority"
  | "rules"
  | "rule"
  | "order"
  | "preference"
  | "service"
  | "replacement"
  | "entries"
  | "entry"
  | "weight"
  | "url"
  | "axfr"
  | "maxZoneSize"
  | "refreshInterval"
  | "retryInterval"
  | "zoneTimeout";

export type DNSForwardingProblemKey =
  | "listenRequired"
  | "allowFromRequired"
  | "range"
  | "rowRange"
  | "required"
  | "rowRequired"
  | "comma"
  | "rowComma"
  | "duplicate"
  | "rowDuplicate"
  | "exists"
  | "atLeastOne";

export interface DNSForwardingProblem {
  key: DNSForwardingProblemKey;
  label?: DNSForwardingLabel;
  values: Record<string, string | number>;
  /** The form tab holding the field. */
  tab?: string;
}

function problem(
  key: DNSForwardingProblemKey,
  label: DNSForwardingLabel | undefined,
  values: Record<string, string | number> = {},
  tab?: string,
): DNSForwardingProblem {
  return { key, label, values, tab };
}

/**
 * A numeric field: empty is fine (the caller checks required ones), anything else must be in range. A leaf
 * with no served range is absent on this version, so its field is not on the screen and is not checked.
 */
function numberProblem(
  value: string,
  range: NumberRange | undefined,
  label: DNSForwardingLabel,
  name: string | null,
  tab?: string,
): DNSForwardingProblem | null {
  if (!range || inRange(value, range)) return null;
  const bounds = { min: range.min, max: range.max };
  return name === null
    ? problem("range", label, bounds, tab)
    : problem("rowRange", label, { ...bounds, name }, tab);
}

function commaProblem(value: string, label: DNSForwardingLabel, name: string | null, tab?: string): DNSForwardingProblem | null {
  if (!value.includes(",")) return null;
  return name === null ? problem("comma", label, {}, tab) : problem("rowComma", label, { name }, tab);
}

function duplicateProblem(
  values: string[],
  key: (value: string) => string,
  label: DNSForwardingLabel,
  name: string | null,
  tab?: string,
): DNSForwardingProblem | null {
  const seen = new Set<string>();
  for (const value of values) {
    const k = key(value);
    if (seen.has(k)) {
      return name === null
        ? problem("duplicate", label, { value }, tab)
        : problem("rowDuplicate", label, { value, name }, tab);
    }
    seen.add(k);
  }
  return null;
}

function first(...problems: (DNSForwardingProblem | null)[]): DNSForwardingProblem | null {
  return problems.find((p) => p !== null) ?? null;
}

/** A new tag name: required, no comma (it is not the last op part), not already configured. */
function nameProblem(
  name: string,
  label: DNSForwardingLabel,
  existing: string[],
): DNSForwardingProblem | null {
  if (!name) return problem("required", label);
  if (name.includes(",")) return problem("comma", label);
  if (existing.map(text).includes(name)) return problem("exists", label, { value: name });
  return null;
}

// ============================================================================
// Service
// ============================================================================

/** `delete service dns forwarding` (the page's Remove control). */
export function removeForwardingOps(): BatchOperation[] {
  return [{ op: "delete_forwarding" }];
}

// ============================================================================
// Global settings
// ============================================================================

/** The settings modal's raw field values; numbers are text, "" = unset. */
export interface SettingsDraft {
  listenAddresses: string[];
  allowFrom: string[];
  port: string;
  cacheSize: string;
  dnssec: string;
  system: boolean;
  negativeTtl: string;
  timeout: string;
  dhcpInterfaces: string[];
  ignoreHostsFile: boolean;
  noServeRfc1918: boolean;
  sourceAddresses: string[];
  serveStaleExtension: string;
  dns64Prefix: string;
  excludeThrottleAddresses: string[];
  ecsAddFor: string[];
  ecsIpv4Bits: string;
  ednsSubnetAllowList: string[];
  minimumTtlOverride: string;
  nothingBelowNxdomain: string;
  recursionExcludeAddresses: string[];
  ttlPercent: string;
}

/** The `multi:` chip lists of the settings modal. */
export type SettingsListKey =
  | "listenAddresses"
  | "allowFrom"
  | "sourceAddresses"
  | "excludeThrottleAddresses"
  | "ecsAddFor"
  | "ednsSubnetAllowList"
  | "recursionExcludeAddresses";

const SETTINGS_LISTS: SettingsListKey[] = [
  "listenAddresses",
  "allowFrom",
  "sourceAddresses",
  "excludeThrottleAddresses",
  "ecsAddFor",
  "ednsSubnetAllowList",
  "recursionExcludeAddresses",
];

/** The settings tab each field sits on, so a failed save check can switch to it. */
const SETTINGS_TABS: Record<string, string> = {
  listenAddresses: "listener",
  allowFrom: "listener",
  port: "listener",
  cacheSize: "resolver",
  negativeTtl: "resolver",
  timeout: "resolver",
  serveStaleExtension: "resolver",
  minimumTtlOverride: "resolver",
  ttlPercent: "resolver",
  sourceAddresses: "routing",
  excludeThrottleAddresses: "routing",
  recursionExcludeAddresses: "routing",
  ecsAddFor: "ecs",
  ecsIpv4Bits: "ecs",
  ednsSubnetAllowList: "ecs",
};

export function settingsDraftFromConfig(config: DNSForwardingConfig): SettingsDraft {
  return {
    listenAddresses: [...config.listen_addresses],
    allowFrom: [...config.allow_from],
    port: numberText(config.port),
    cacheSize: numberText(config.cache_size),
    dnssec: config.dnssec ?? "",
    system: config.system,
    negativeTtl: numberText(config.negative_ttl),
    timeout: numberText(config.timeout),
    dhcpInterfaces: [...config.dhcp_interfaces],
    ignoreHostsFile: config.ignore_hosts_file,
    noServeRfc1918: config.no_serve_rfc1918,
    sourceAddresses: [...config.source_addresses],
    serveStaleExtension: numberText(config.serve_stale_extension),
    dns64Prefix: config.dns64_prefix ?? "",
    excludeThrottleAddresses: [...config.exclude_throttle_addresses],
    ecsAddFor: [...config.ecs_options.ecs_add_for],
    ecsIpv4Bits: numberText(config.ecs_options.ecs_ipv4_bits),
    ednsSubnetAllowList: [...config.ecs_options.edns_subnet_allow_list],
    minimumTtlOverride: numberText(config.minimum_ttl_override),
    nothingBelowNxdomain: config.nothing_below_nxdomain ?? "",
    recursionExcludeAddresses: [...config.recursion_exclude_addresses],
    ttlPercent: numberText(config.ttl_percent),
  };
}

/**
 * The one normalizer the save check and the emit both read: lists trimmed
 * (pending add-box text merged in), numbers in one spelling.
 */
function normalizeSettings(
  draft: SettingsDraft,
  pending: Partial<Record<SettingsListKey, string>> = {},
): SettingsDraft {
  const lists = Object.fromEntries(
    SETTINGS_LISTS.map((key) => [key, list(draft[key], pending[key], addressKey)]),
  ) as Record<SettingsListKey, string[]>;
  return {
    ...draft,
    ...lists,
    port: wholeText(draft.port),
    cacheSize: wholeText(draft.cacheSize),
    dnssec: text(draft.dnssec),
    negativeTtl: wholeText(draft.negativeTtl),
    timeout: wholeText(draft.timeout),
    dhcpInterfaces: list(draft.dhcpInterfaces),
    serveStaleExtension: wholeText(draft.serveStaleExtension),
    dns64Prefix: text(draft.dns64Prefix),
    ecsIpv4Bits: wholeText(draft.ecsIpv4Bits),
    minimumTtlOverride: wholeText(draft.minimumTtlOverride),
    nothingBelowNxdomain: text(draft.nothingBelowNxdomain),
    ttlPercent: wholeText(draft.ttlPercent),
  };
}

type Features = DNSForwardingCapabilities["features"];

function supported(features: Features, key: keyof Features): boolean {
  return features[key]?.supported === true;
}

/**
 * Blocks a settings save the lab would reject. Any commit needs at least one
 * listen-address and one allow-from, so both are required whenever the
 * service exists or this save would create it.
 */
export function settingsProblem(
  original: DNSForwardingConfig,
  draft: SettingsDraft,
  capabilities: DNSForwardingCapabilities,
  pending: Partial<Record<SettingsListKey, string>> = {},
): DNSForwardingProblem | null {
  const updated = normalizeSettings(draft, pending);
  const { ranges, features } = capabilities;
  const numbers: [string, DNSForwardingRangeKey, DNSForwardingLabel, boolean][] = [
    [updated.port, "port", "port", true],
    [updated.cacheSize, "cache_size", "cacheSize", true],
    [updated.negativeTtl, "negative_ttl", "negativeTtl", true],
    [updated.timeout, "timeout", "timeout", true],
    [updated.serveStaleExtension, "serve_stale_extension", "serveStaleExtension", true],
    [updated.ecsIpv4Bits, "ecs_ipv4_bits", "ecsIpv4Bits", true],
    [updated.minimumTtlOverride, "minimum_ttl_override", "minimumTtlOverride", supported(features, "minimum_ttl_override")],
    [updated.ttlPercent, "ttl_percent", "ttlPercent", supported(features, "ttl_percent")],
  ];
  for (const [value, rangeKey, label, active] of numbers) {
    if (!active) continue;
    const p = numberProblem(value, ranges[rangeKey], label, null, SETTINGS_TABS[label]);
    if (p) return p;
  }
  for (const key of SETTINGS_LISTS) {
    const p = duplicateProblem(updated[key], addressKey, key, null, SETTINGS_TABS[key]);
    if (p) return p;
  }
  const creates = original.configured || settingsOps(original, draft, capabilities, pending).length > 0;
  if (creates && updated.listenAddresses.length === 0) {
    return problem("listenRequired", "listenAddresses", {}, "listener");
  }
  if (creates && updated.allowFrom.length === 0) {
    return problem("allowFromRequired", "allowFrom", {}, "listener");
  }
  return null;
}

/** The ops that turn the stored global settings into `draft`. */
export function settingsOps(
  original: DNSForwardingConfig,
  draft: SettingsDraft,
  capabilities: DNSForwardingCapabilities,
  pending: Partial<Record<SettingsListKey, string>> = {},
): BatchOperation[] {
  const updated = normalizeSettings(draft, pending);
  const features = capabilities.features;
  const ops: BatchOperation[] = [];

  multi(ops, "set_listen_address", "delete_listen_address", "delete_listen_addresses", [],
    original.listen_addresses, updated.listenAddresses, addressKey);
  multi(ops, "set_allow_from", "delete_allow_from", "delete_allow_from_all", [],
    original.allow_from, updated.allowFrom, addressKey);
  leaf(ops, "set_port", "delete_port", [], numberText(original.port), updated.port);
  leaf(ops, "set_cache_size", "delete_cache_size", [], numberText(original.cache_size), updated.cacheSize);
  leaf(ops, "set_dnssec", "delete_dnssec", [], original.dnssec ?? "", updated.dnssec);
  flag(ops, "set_system", "delete_system", [], original.system, updated.system);
  leaf(ops, "set_negative_ttl", "delete_negative_ttl", [], numberText(original.negative_ttl), updated.negativeTtl);
  leaf(ops, "set_timeout", "delete_timeout", [], numberText(original.timeout), updated.timeout);
  multi(ops, "set_dhcp_interface", "delete_dhcp_interface", "delete_dhcp_interfaces", [],
    original.dhcp_interfaces, updated.dhcpInterfaces, exactKey);
  flag(ops, "set_ignore_hosts_file", "delete_ignore_hosts_file", [], original.ignore_hosts_file, updated.ignoreHostsFile);
  flag(ops, "set_no_serve_rfc1918", "delete_no_serve_rfc1918", [], original.no_serve_rfc1918, updated.noServeRfc1918);
  multi(ops, "set_source_address", "delete_source_address", "delete_source_addresses", [],
    original.source_addresses, updated.sourceAddresses, addressKey);
  leaf(ops, "set_serve_stale_extension", "delete_serve_stale_extension", [],
    numberText(original.serve_stale_extension), updated.serveStaleExtension);
  leaf(ops, "set_dns64_prefix", "delete_dns64_prefix", [], original.dns64_prefix ?? "", updated.dns64Prefix);
  multi(ops, "set_exclude_throttle_address", "delete_exclude_throttle_address", "delete_exclude_throttle_addresses", [],
    original.exclude_throttle_addresses, updated.excludeThrottleAddresses, addressKey);

  const ecs = original.ecs_options;
  const hadOptions = ecs.ecs_add_for.length > 0 || ecs.ecs_ipv4_bits != null || ecs.edns_subnet_allow_list.length > 0;
  const keepsOptions = updated.ecsAddFor.length > 0 || updated.ecsIpv4Bits !== "" || updated.ednsSubnetAllowList.length > 0;
  if (hadOptions && !keepsOptions) {
    // Deleting the last leaf leaves a bare `options {}` on the device.
    ops.push({ op: "delete_options" });
  } else {
    multi(ops, "set_options_ecs_add_for", "delete_options_ecs_add_for", "delete_options_ecs_add_for_all", [],
      ecs.ecs_add_for, updated.ecsAddFor, addressKey);
    leaf(ops, "set_options_ecs_ipv4_bits", "delete_options_ecs_ipv4_bits", [],
      numberText(ecs.ecs_ipv4_bits), updated.ecsIpv4Bits);
    multi(ops, "set_options_edns_subnet_allow_list", "delete_options_edns_subnet_allow_list",
      "delete_options_edns_subnet_allow_list_all", [],
      ecs.edns_subnet_allow_list, updated.ednsSubnetAllowList, addressKey);
  }

  if (supported(features, "minimum_ttl_override")) {
    leaf(ops, "set_minimum_ttl_override", "delete_minimum_ttl_override", [],
      numberText(original.minimum_ttl_override), updated.minimumTtlOverride);
  }
  if (supported(features, "nothing_below_nxdomain")) {
    leaf(ops, "set_nothing_below_nxdomain", "delete_nothing_below_nxdomain", [],
      original.nothing_below_nxdomain ?? "", updated.nothingBelowNxdomain);
  }
  if (supported(features, "recursion_exclude_address")) {
    multi(ops, "set_recursion_exclude_address", "delete_recursion_exclude_address",
      "delete_recursion_exclude_addresses", [],
      original.recursion_exclude_addresses, updated.recursionExcludeAddresses, addressKey);
  }
  if (supported(features, "ttl_percent")) {
    leaf(ops, "set_ttl_percent", "delete_ttl_percent", [], numberText(original.ttl_percent), updated.ttlPercent);
  }
  return ops;
}

// ============================================================================
// Upstream name servers (global and per domain)
// ============================================================================

export interface NameServerDraft {
  ip: string;
  port: string;
}

export function nameServerDraftFromConfig(entry: NameServerEntry | null): NameServerDraft {
  return { ip: entry?.ip ?? "", port: numberText(entry?.port) };
}

function normalizeNameServer(draft: NameServerDraft): NameServerDraft {
  return { ip: text(draft.ip), port: wholeText(draft.port) };
}

/** A global name server: the IP is the tag id (read-only on edit), the port a leaf. */
export function nameServerProblem(
  original: NameServerEntry | null,
  draft: NameServerDraft,
  config: DNSForwardingConfig,
  ranges: DNSForwardingRanges,
): DNSForwardingProblem | null {
  const updated = normalizeNameServer(draft);
  if (!original) {
    if (!updated.ip) return problem("required", "ipAddress");
    if (updated.ip.includes(",")) return problem("comma", "ipAddress");
    const key = canonicalAddress(updated.ip);
    if (config.name_servers.some((ns) => canonicalAddress(ns.ip) === key)) {
      return problem("exists", "ipAddress", { value: updated.ip });
    }
  }
  return numberProblem(updated.port, ranges.name_server_port, "port", null);
}

export function nameServerOps(original: NameServerEntry | null, draft: NameServerDraft): BatchOperation[] {
  const updated = normalizeNameServer(draft);
  const ops: BatchOperation[] = [];
  const ip = original ? original.ip : updated.ip;
  if (!original) push(ops, "set_name_server", [ip]);
  leaf(ops, "set_name_server_port", "delete_name_server_port", [ip], numberText(original?.port), updated.port);
  return ops;
}

/** Deleting the last name server deletes the `name-server` node. */
export function deleteNameServerOps(config: DNSForwardingConfig, ip: string): BatchOperation[] {
  const others = config.name_servers.filter((ns) => ns.ip !== ip);
  return others.length === 0 ? [{ op: "delete_name_servers" }] : [{ op: "delete_name_server", value: ip }];
}

// ============================================================================
// Domain forwarders
// ============================================================================

/** A name-server row of a forwarder; `id` is the row's React key, never sent. */
export interface NameServerRowDraft extends NameServerDraft {
  id: number;
}

export interface DomainDraft {
  domain: string;
  nameServers: NameServerRowDraft[];
  addnta: boolean;
  recursionDesired: boolean;
}

export function emptyNameServerRow(): NameServerRowDraft {
  return { id: rowId(), ip: "", port: "" };
}

export function domainDraftFromConfig(domain: DomainForwarder | null): DomainDraft {
  return {
    domain: domain?.domain ?? "",
    nameServers: (domain?.name_servers ?? []).map((ns) => ({ id: rowId(), ...nameServerDraftFromConfig(ns) })),
    addnta: domain?.addnta ?? false,
    recursionDesired: domain?.recursion_desired ?? false,
  };
}

function normalizeDomain(draft: DomainDraft): DomainDraft {
  return {
    ...draft,
    domain: text(draft.domain),
    // A row the user added and never filled is dropped.
    nameServers: draft.nameServers
      .map((ns) => ({ ...ns, ...normalizeNameServer(ns) }))
      .filter((ns) => ns.ip || ns.port),
  };
}

/** A domain forwarder needs at least one name server (lab). */
export function domainProblem(
  original: DomainForwarder | null,
  draft: DomainDraft,
  existing: string[],
  ranges: DNSForwardingRanges,
): DNSForwardingProblem | null {
  const updated = normalizeDomain(draft);
  const name = original ? original.domain : updated.domain;
  if (!original) {
    const p = nameProblem(updated.domain, "domain", existing);
    if (p) return p;
  }
  for (const ns of updated.nameServers) {
    if (!ns.ip) return problem("rowRequired", "ipAddress", { name });
    const p = first(
      commaProblem(ns.ip, "ipAddress", name),
      numberProblem(ns.port, ranges.name_server_port, "port", `${name} ${ns.ip}`),
    );
    if (p) return p;
  }
  const dup = duplicateProblem(updated.nameServers.map((ns) => ns.ip), canonicalAddress, "nameServers", name);
  if (dup) return dup;
  if (updated.nameServers.length === 0) return problem("atLeastOne", "nameServers", { name });
  return null;
}

export function domainOps(original: DomainForwarder | null, draft: DomainDraft): BatchOperation[] {
  const updated = normalizeDomain(draft);
  const domain = original ? original.domain : updated.domain;
  const ops: BatchOperation[] = [];
  const stored = new Map((original?.name_servers ?? []).map((ns) => [canonicalAddress(ns.ip), ns]));
  const wanted = new Map(updated.nameServers.map((ns) => [canonicalAddress(ns.ip), ns]));
  for (const [key, ns] of stored) {
    if (!wanted.has(key)) push(ops, "delete_domain_name_server", [domain, ns.ip]);
  }
  for (const [key, ns] of wanted) {
    const before = stored.get(key);
    const ip = before ? before.ip : ns.ip;
    if (!before) push(ops, "set_domain_name_server", [domain, ip]);
    leaf(ops, "set_domain_name_server_port", "delete_domain_name_server_port", [domain, ip],
      numberText(before?.port), ns.port);
  }
  flag(ops, "set_domain_addnta", "delete_domain_addnta", [domain], original?.addnta ?? false, updated.addnta);
  flag(ops, "set_domain_recursion_desired", "delete_domain_recursion_desired", [domain],
    original?.recursion_desired ?? false, updated.recursionDesired);
  return ops;
}

/** Deleting the last domain forwarder deletes the `domain` node. */
export function deleteDomainOps(config: DNSForwardingConfig, domain: string): BatchOperation[] {
  const others = config.domain_forwarders.filter((d) => d.domain !== domain);
  return others.length === 0 ? [{ op: "delete_domains" }] : [{ op: "delete_domain", value: domain }];
}

// ============================================================================
// Authoritative domains
// ============================================================================

/** Record types whose value is a `multi:` list (address, value, target). */
export type MultiRecordType = "a" | "aaaa" | "txt" | "ns";
/** Record types with one required value (target, value). */
export type SingleRecordType = "cname" | "ptr" | "spf";
export type RecordType = MultiRecordType | SingleRecordType | "mx" | "naptr" | "srv";

export const RECORD_TYPES: RecordType[] = ["a", "aaaa", "cname", "mx", "txt", "ns", "ptr", "naptr", "spf", "srv"];

/** `id` on every draft row is its React key (rows are removable from the middle); it is never sent. */
interface RecordBase {
  id: number;
  hostname: string;
  ttl: string;
  disabled: boolean;
}

export interface MultiRecordDraft extends RecordBase {
  values: string[];
  /** Add-box text typed but not added. */
  pending: string;
}

export interface SingleRecordDraft extends RecordBase {
  value: string;
}

export interface MXServerDraft {
  id: number;
  server: string;
  priority: string;
}

export interface MXRecordDraft extends RecordBase {
  servers: MXServerDraft[];
}

export interface NAPTRRuleDraft {
  id: number;
  rule: string;
  order: string;
  preference: string;
  service: string;
  replacement: string;
  regexp: string;
  lookupA: boolean;
  lookupSrv: boolean;
  protocolSpecific: boolean;
  resolveUri: boolean;
}

export interface NAPTRRecordDraft extends RecordBase {
  rules: NAPTRRuleDraft[];
}

export interface SRVEntryDraft {
  id: number;
  entry: string;
  hostname: string;
  port: string;
  priority: string;
  weight: string;
}

export interface SRVRecordDraft extends RecordBase {
  entries: SRVEntryDraft[];
}

export interface AuthRecordsDraft {
  a: MultiRecordDraft[];
  aaaa: MultiRecordDraft[];
  txt: MultiRecordDraft[];
  ns: MultiRecordDraft[];
  cname: SingleRecordDraft[];
  ptr: SingleRecordDraft[];
  spf: SingleRecordDraft[];
  mx: MXRecordDraft[];
  naptr: NAPTRRecordDraft[];
  srv: SRVRecordDraft[];
}

export interface AuthDomainDraft {
  domain: string;
  disabled: boolean;
  records: AuthRecordsDraft;
}

/**
 * The draft with row `index` of a record type patched, from the draft as it is when the edit lands:
 * a chip editor sends a row's values and its cleared add box in one event, and neither may undo the other.
 */
export function authDomainRowPatched<T extends RecordType>(
  draft: AuthDomainDraft,
  type: T,
  index: number,
  patch: Partial<AuthRecordsDraft[T][number]>,
): AuthDomainDraft {
  const rows = (draft.records[type] as AuthRecordsDraft[T][number][]).map((row, i) => (i === index ? { ...row, ...patch } : row));
  return { ...draft, records: { ...draft.records, [type]: rows } };
}

/** The multi-value records' list op, label and duplicate key. */
const MULTI_RECORDS: Record<MultiRecordType, { leaf: string; label: DNSForwardingLabel; key: (v: string) => string }> = {
  a: { leaf: "address", label: "addresses", key: addressKey },
  aaaa: { leaf: "address", label: "addresses", key: addressKey },
  txt: { leaf: "value", label: "values", key: exactKey },
  ns: { leaf: "target", label: "targets", key: hostKey },
};

const SINGLE_RECORDS: Record<SingleRecordType, { leaf: string; label: DNSForwardingLabel }> = {
  cname: { leaf: "target", label: "target" },
  ptr: { leaf: "target", label: "target" },
  spf: { leaf: "value", label: "value" },
};

/** The compare key of a multi-value record's values. */
export function multiRecordKey(type: MultiRecordType): (value: string) => string {
  return MULTI_RECORDS[type].key;
}

const MULTI_TYPES = Object.keys(MULTI_RECORDS) as MultiRecordType[];
const SINGLE_TYPES = Object.keys(SINGLE_RECORDS) as SingleRecordType[];

function base(record: { hostname: string; ttl?: number | null; disabled: boolean }): RecordBase {
  return { id: rowId(), hostname: record.hostname, ttl: numberText(record.ttl), disabled: record.disabled };
}

export function emptyMxServer(): MXServerDraft {
  return { id: rowId(), server: "", priority: "" };
}

export function emptyNaptrRule(): NAPTRRuleDraft {
  return {
    id: rowId(), rule: "", order: "", preference: "", service: "", replacement: "", regexp: "",
    lookupA: false, lookupSrv: false, protocolSpecific: false, resolveUri: false,
  };
}

export function emptySrvEntry(): SRVEntryDraft {
  return { id: rowId(), entry: "", hostname: "", port: "", priority: "", weight: "" };
}

/** A blank record of `type`, for the modal's Add button. */
export function emptyRecord<T extends RecordType>(type: T): AuthRecordsDraft[T][number] {
  const common: RecordBase = { id: rowId(), hostname: "", ttl: "", disabled: false };
  if ((MULTI_TYPES as RecordType[]).includes(type)) return { ...common, values: [], pending: "" } as unknown as AuthRecordsDraft[T][number];
  if ((SINGLE_TYPES as RecordType[]).includes(type)) return { ...common, value: "" } as unknown as AuthRecordsDraft[T][number];
  if (type === "mx") return { ...common, servers: [emptyMxServer()] } as unknown as AuthRecordsDraft[T][number];
  if (type === "naptr") return { ...common, rules: [emptyNaptrRule()] } as unknown as AuthRecordsDraft[T][number];
  return { ...common, entries: [emptySrvEntry()] } as unknown as AuthRecordsDraft[T][number];
}

export function authDomainDraftFromConfig(domain: AuthoritativeDomain | null): AuthDomainDraft {
  const r = domain?.records;
  return {
    domain: domain?.domain ?? "",
    disabled: domain?.disabled ?? false,
    records: {
      a: (r?.a ?? []).map((x) => ({ ...base(x), values: [...x.addresses], pending: "" })),
      aaaa: (r?.aaaa ?? []).map((x) => ({ ...base(x), values: [...x.addresses], pending: "" })),
      txt: (r?.txt ?? []).map((x) => ({ ...base(x), values: [...x.values], pending: "" })),
      ns: (r?.ns ?? []).map((x) => ({ ...base(x), values: [...x.targets], pending: "" })),
      cname: (r?.cname ?? []).map((x) => ({ ...base(x), value: x.target ?? "" })),
      ptr: (r?.ptr ?? []).map((x) => ({ ...base(x), value: x.target ?? "" })),
      spf: (r?.spf ?? []).map((x) => ({ ...base(x), value: x.value ?? "" })),
      mx: (r?.mx ?? []).map((x) => ({
        ...base(x),
        servers: x.servers.map((s) => ({ id: rowId(), server: s.server, priority: numberText(s.priority) })),
      })),
      naptr: (r?.naptr ?? []).map((x) => ({
        ...base(x),
        rules: x.rules.map((rule) => ({
          id: rowId(),
          rule: rule.rule,
          order: numberText(rule.order),
          preference: numberText(rule.preference),
          service: rule.service ?? "",
          replacement: rule.replacement ?? "",
          regexp: rule.regexp ?? "",
          lookupA: rule.lookup_a,
          lookupSrv: rule.lookup_srv,
          protocolSpecific: rule.protocol_specific,
          resolveUri: rule.resolve_uri,
        })),
      })),
      srv: (r?.srv ?? []).map((x) => ({
        ...base(x),
        entries: x.entries.map((e) => ({
          id: rowId(),
          entry: e.entry,
          hostname: e.hostname ?? "",
          port: numberText(e.port),
          priority: numberText(e.priority),
          weight: numberText(e.weight),
        })),
      })),
    },
  };
}

function normalizeBase<T extends RecordBase>(record: T): T {
  return { ...record, hostname: text(record.hostname), ttl: wholeText(record.ttl) };
}

function blankBase(record: RecordBase): boolean {
  return !record.hostname && !record.ttl && !record.disabled;
}

/** The one normalizer the auth-domain check and emit both read; untouched blank rows drop out. */
function normalizeAuthDomain(draft: AuthDomainDraft): AuthDomainDraft {
  const r = draft.records;
  const multiRecords = (type: MultiRecordType, rows: MultiRecordDraft[]) =>
    rows
      .map((x) => ({ ...normalizeBase(x), values: list(x.values, x.pending, multiRecordKey(type)), pending: "" }))
      .filter((x) => !(blankBase(x) && x.values.length === 0));
  const singleRecords = (rows: SingleRecordDraft[]) =>
    rows.map((x) => ({ ...normalizeBase(x), value: text(x.value) })).filter((x) => !(blankBase(x) && !x.value));
  return {
    domain: text(draft.domain),
    disabled: draft.disabled,
    records: {
      a: multiRecords("a", r.a),
      aaaa: multiRecords("aaaa", r.aaaa),
      txt: multiRecords("txt", r.txt),
      ns: multiRecords("ns", r.ns),
      cname: singleRecords(r.cname),
      ptr: singleRecords(r.ptr),
      spf: singleRecords(r.spf),
      mx: r.mx
        .map((x) => ({
          ...normalizeBase(x),
          servers: x.servers
            .map((s) => ({ ...s, server: text(s.server), priority: wholeText(s.priority) }))
            .filter(filled),
        }))
        .filter((x) => !(blankBase(x) && x.servers.length === 0)),
      naptr: r.naptr
        .map((x) => ({
          ...normalizeBase(x),
          rules: x.rules
            .map((rule) => ({
              ...rule,
              rule: wholeText(rule.rule),
              order: wholeText(rule.order),
              preference: wholeText(rule.preference),
              service: text(rule.service),
              replacement: text(rule.replacement),
              regexp: text(rule.regexp),
            }))
            .filter(filled),
        }))
        .filter((x) => !(blankBase(x) && x.rules.length === 0)),
      srv: r.srv
        .map((x) => ({
          ...normalizeBase(x),
          entries: x.entries
            .map((e) => ({
              ...e,
              entry: wholeText(e.entry),
              hostname: text(e.hostname),
              port: wholeText(e.port),
              priority: wholeText(e.priority),
              weight: wholeText(e.weight),
            }))
            .filter(filled),
        }))
        .filter((x) => !(blankBase(x) && x.entries.length === 0)),
    },
  };
}

/** The row name a record's problem shows: `A www`. */
function recordName(type: RecordType, hostname: string): string {
  return hostname ? `${type.toUpperCase()} ${hostname}` : type.toUpperCase();
}

function recordBaseProblem(type: RecordType, record: RecordBase, ranges: DNSForwardingRanges): DNSForwardingProblem | null {
  const name = recordName(type, record.hostname);
  if (!record.hostname) return problem("rowRequired", "hostname", { name }, type);
  return first(
    commaProblem(record.hostname, "hostname", name, type),
    numberProblem(record.ttl, ranges.record_ttl, "ttl", name, type),
  );
}

function recordsProblem(records: AuthRecordsDraft, ranges: DNSForwardingRanges): DNSForwardingProblem | null {
  for (const type of RECORD_TYPES) {
    const rows: RecordBase[] = records[type];
    for (const record of rows) {
      const p = recordBaseProblem(type, record, ranges);
      if (p) return p;
    }
    const dup = duplicateProblem(rows.map((x) => x.hostname), exactKey, "hostname", type.toUpperCase(), type);
    if (dup) return dup;
  }
  for (const type of MULTI_TYPES) {
    const { label, key } = MULTI_RECORDS[type];
    for (const record of records[type]) {
      const name = recordName(type, record.hostname);
      // A record needs at least one value; delete the record to remove the last one.
      if (record.values.length === 0) return problem("atLeastOne", label, { name }, type);
      const dup = duplicateProblem(record.values, key, label, name, type);
      if (dup) return dup;
    }
  }
  for (const type of SINGLE_TYPES) {
    for (const record of records[type]) {
      if (!record.value) {
        return problem("rowRequired", SINGLE_RECORDS[type].label, { name: recordName(type, record.hostname) }, type);
      }
    }
  }
  for (const record of records.mx) {
    const name = recordName("mx", record.hostname);
    for (const s of record.servers) {
      if (!s.server) return problem("rowRequired", "server", { name }, "mx");
      const p = first(
        commaProblem(s.server, "server", name, "mx"),
        numberProblem(s.priority, ranges.mx_priority, "priority", `${name} ${s.server}`, "mx"),
      );
      if (p) return p;
    }
    const dup = duplicateProblem(record.servers.map((s) => s.server), hostKey, "servers", name, "mx");
    if (dup) return dup;
    if (record.servers.length === 0) return problem("atLeastOne", "servers", { name }, "mx");
  }
  for (const record of records.naptr) {
    const name = recordName("naptr", record.hostname);
    for (const rule of record.rules) {
      if (!rule.rule) return problem("rowRequired", "rule", { name }, "naptr");
      const ruleName = `${name}/${rule.rule}`;
      const p = first(
        numberProblem(rule.rule, ranges.naptr_rule, "rule", name, "naptr"),
        numberProblem(rule.order, ranges.naptr_order, "order", ruleName, "naptr"),
        numberProblem(rule.preference, ranges.naptr_preference, "preference", ruleName, "naptr"),
        // VyOS fails the commit (KeyError) on a rule without service or replacement.
        rule.service ? null : problem("rowRequired", "service", { name: ruleName }, "naptr"),
        rule.replacement ? null : problem("rowRequired", "replacement", { name: ruleName }, "naptr"),
      );
      if (p) return p;
    }
    const dup = duplicateProblem(record.rules.map((rule) => rule.rule), exactKey, "rules", name, "naptr");
    if (dup) return dup;
    if (record.rules.length === 0) return problem("atLeastOne", "rules", { name }, "naptr");
  }
  for (const record of records.srv) {
    const name = recordName("srv", record.hostname);
    for (const e of record.entries) {
      if (!e.entry) return problem("rowRequired", "entry", { name }, "srv");
      const entryName = `${name}/${e.entry}`;
      const p = first(
        numberProblem(e.entry, ranges.srv_entry, "entry", name, "srv"),
        // VyOS rejects an entry without hostname or port.
        e.hostname ? null : problem("rowRequired", "hostname", { name: entryName }, "srv"),
        e.port ? null : problem("rowRequired", "port", { name: entryName }, "srv"),
        numberProblem(e.port, ranges.srv_port, "port", entryName, "srv"),
        numberProblem(e.priority, ranges.srv_priority, "priority", entryName, "srv"),
        numberProblem(e.weight, ranges.srv_weight, "weight", entryName, "srv"),
      );
      if (p) return p;
    }
    const dup = duplicateProblem(record.entries.map((e) => e.entry), exactKey, "entries", name, "srv");
    if (dup) return dup;
    if (record.entries.length === 0) return problem("atLeastOne", "entries", { name }, "srv");
  }
  return null;
}

/** Blocks an authoritative-domain save the lab would reject. An empty domain is allowed. */
export function authDomainProblem(
  original: AuthoritativeDomain | null,
  draft: AuthDomainDraft,
  existing: string[],
  ranges: DNSForwardingRanges,
): DNSForwardingProblem | null {
  const updated = normalizeAuthDomain(draft);
  if (!original) {
    const p = nameProblem(updated.domain, "zone", existing);
    if (p) return p;
  }
  return recordsProblem(updated.records, ranges);
}

/**
 * The stored text of a record's numeric tag ids (NAPTR rule, SRV entry). Rows are matched by
 * `wholeText`; an op on a loaded row names it as stored, a new row by its normalized id.
 */
function storedTags<T extends { hostname: string }>(
  records: T[] | undefined,
  ids: (record: T) => string[],
): (hostname: string, id: string) => string {
  const byHost = new Map(
    (records ?? []).map((x) => [text(x.hostname), new Map(ids(x).map((id) => [wholeText(id), id]))]),
  );
  return (hostname, id) => byHost.get(hostname)?.get(id) ?? id;
}

function byHostname<T extends RecordBase>(rows: T[]): Map<string, T> {
  return new Map(rows.map((row) => [row.hostname, row]));
}

/** The ttl and disable leaves every record type has. */
function recordBaseOps(ops: BatchOperation[], type: RecordType, parts: string[], before: RecordBase | null, after: RecordBase): void {
  leaf(ops, `set_auth_${type}_ttl`, `delete_auth_${type}_ttl`, parts, before?.ttl ?? "", after.ttl);
  flag(ops, `set_auth_${type}_disable`, `delete_auth_${type}_disable`, parts, before?.disabled ?? false, after.disabled);
}

/**
 * Per record type, keyed by hostname: removed records are deleted, new ones
 * created leaf by leaf, kept ones diffed leaf by leaf. A renamed hostname is a
 * new record plus the delete of the old one.
 */
function recordOps<T extends RecordBase>(
  ops: BatchOperation[],
  domain: string,
  type: RecordType,
  before: T[],
  after: T[],
  body: (parts: string[], before: T | null, after: T) => void,
): void {
  const stored = byHostname(before);
  const wanted = byHostname(after);
  for (const hostname of stored.keys()) {
    if (!wanted.has(hostname)) push(ops, `delete_auth_${type}`, [domain, hostname]);
  }
  for (const [hostname, record] of wanted) {
    const old = stored.get(hostname) ?? null;
    const parts = [domain, hostname];
    body(parts, old, record);
    recordBaseOps(ops, type, parts, old, record);
  }
}

export function authDomainOps(original: AuthoritativeDomain | null, draft: AuthDomainDraft): BatchOperation[] {
  const updated = normalizeAuthDomain(draft);
  const stored = normalizeAuthDomain(authDomainDraftFromConfig(original));
  const domain = original ? original.domain : updated.domain;
  const ops: BatchOperation[] = [];
  // The domain node itself, so a domain with no records can be created.
  if (!original) push(ops, "set_authoritative_domain", [domain]);
  flag(ops, "set_authoritative_domain_disable", "delete_authoritative_domain_disable", [domain],
    stored.disabled, updated.disabled);

  const s = stored.records;
  const u = updated.records;
  for (const type of MULTI_TYPES) {
    const { leaf: leafName, key } = MULTI_RECORDS[type];
    recordOps(ops, domain, type, s[type], u[type], (parts, before, after) => {
      multi(ops, `set_auth_${type}_${leafName}`, `delete_auth_${type}_${leafName}`, null, parts,
        before?.values ?? [], after.values, key);
    });
  }
  for (const type of SINGLE_TYPES) {
    const leafName = SINGLE_RECORDS[type].leaf;
    recordOps(ops, domain, type, s[type], u[type], (parts, before, after) => {
      requiredLeaf(ops, `set_auth_${type}_${leafName}`, parts, before?.value ?? "", after.value);
    });
  }
  recordOps(ops, domain, "mx", s.mx, u.mx, (parts, before, after) => {
    const old = new Map((before?.servers ?? []).map((x) => [hostKey(x.server), x]));
    const now = new Map(after.servers.map((x) => [hostKey(x.server), x]));
    for (const [key, x] of old) if (!now.has(key)) push(ops, "delete_auth_mx_server", [...parts, x.server]);
    for (const [key, x] of now) {
      const prev = old.get(key);
      const server = prev ? prev.server : x.server;
      if (!prev && !x.priority) push(ops, "set_auth_mx_server", [...parts, server]);
      else leaf(ops, "set_auth_mx_server_priority", "delete_auth_mx_server_priority", [...parts, server],
        prev?.priority ?? "", x.priority);
    }
  });
  const naptrRule = storedTags(original?.records.naptr, (x) => x.rules.map((rule) => rule.rule));
  recordOps(ops, domain, "naptr", s.naptr, u.naptr, (parts, before, after) => {
    const old = new Map((before?.rules ?? []).map((x) => [x.rule, x]));
    const now = new Map(after.rules.map((x) => [x.rule, x]));
    for (const rule of old.keys()) {
      if (!now.has(rule)) push(ops, "delete_auth_naptr_rule", [...parts, naptrRule(after.hostname, rule)]);
    }
    for (const [rule, x] of now) {
      const prev = old.get(rule) ?? null;
      const p = [...parts, naptrRule(after.hostname, rule)];
      if (!prev) push(ops, "set_auth_naptr_rule", p);
      leaf(ops, "set_auth_naptr_rule_order", "delete_auth_naptr_rule_order", p, prev?.order ?? "", x.order);
      leaf(ops, "set_auth_naptr_rule_preference", "delete_auth_naptr_rule_preference", p, prev?.preference ?? "", x.preference);
      leaf(ops, "set_auth_naptr_rule_regexp", "delete_auth_naptr_rule_regexp", p, prev?.regexp ?? "", x.regexp);
      // service and replacement are required together with the rule: replaced, never deleted alone.
      requiredLeaf(ops, "set_auth_naptr_rule_service", p, prev?.service ?? "", x.service);
      requiredLeaf(ops, "set_auth_naptr_rule_replacement", p, prev?.replacement ?? "", x.replacement);
      flag(ops, "set_auth_naptr_rule_lookup_a", "delete_auth_naptr_rule_lookup_a", p, prev?.lookupA ?? false, x.lookupA);
      flag(ops, "set_auth_naptr_rule_lookup_srv", "delete_auth_naptr_rule_lookup_srv", p, prev?.lookupSrv ?? false, x.lookupSrv);
      flag(ops, "set_auth_naptr_rule_protocol_specific", "delete_auth_naptr_rule_protocol_specific", p,
        prev?.protocolSpecific ?? false, x.protocolSpecific);
      flag(ops, "set_auth_naptr_rule_resolve_uri", "delete_auth_naptr_rule_resolve_uri", p, prev?.resolveUri ?? false, x.resolveUri);
    }
  });
  const srvEntry = storedTags(original?.records.srv, (x) => x.entries.map((e) => e.entry));
  recordOps(ops, domain, "srv", s.srv, u.srv, (parts, before, after) => {
    const old = new Map((before?.entries ?? []).map((x) => [x.entry, x]));
    const now = new Map(after.entries.map((x) => [x.entry, x]));
    for (const entry of old.keys()) {
      if (!now.has(entry)) push(ops, "delete_auth_srv_entry", [...parts, srvEntry(after.hostname, entry)]);
    }
    for (const [entry, x] of now) {
      const prev = old.get(entry) ?? null;
      const p = [...parts, srvEntry(after.hostname, entry)];
      if (!prev) push(ops, "set_auth_srv_entry", p);
      // hostname and port are required on an entry: replaced, never deleted alone.
      requiredLeaf(ops, "set_auth_srv_entry_hostname", p, prev?.hostname ?? "", x.hostname);
      requiredLeaf(ops, "set_auth_srv_entry_port", p, prev?.port ?? "", x.port);
      leaf(ops, "set_auth_srv_entry_priority", "delete_auth_srv_entry_priority", p, prev?.priority ?? "", x.priority);
      leaf(ops, "set_auth_srv_entry_weight", "delete_auth_srv_entry_weight", p, prev?.weight ?? "", x.weight);
    }
  });
  return ops;
}

/** Deleting the last authoritative domain deletes the `authoritative-domain` node. */
export function deleteAuthDomainOps(config: DNSForwardingConfig, domain: string): BatchOperation[] {
  const others = config.authoritative_domains.filter((d) => d.domain !== domain);
  return others.length === 0
    ? [{ op: "delete_authoritative_domains" }]
    : [{ op: "delete_authoritative_domain", value: domain }];
}

// ============================================================================
// Zone cache (1.5)
// ============================================================================

export type ZoneCacheSource = "url" | "axfr";

export interface ZoneCacheDraft {
  zone: string;
  /** Exactly one source (lab verify): url XOR axfr. */
  source: ZoneCacheSource;
  url: string;
  axfr: string;
  dnssec: string;
  maxZoneSize: string;
  refreshInterval: string;
  refreshOnReload: boolean;
  retryInterval: string;
  timeout: string;
  zonemd: string;
}

export function zoneCacheDraftFromConfig(zone: ZoneCache | null): ZoneCacheDraft {
  const o = zone?.options;
  return {
    zone: zone?.zone ?? "",
    source: zone?.source_axfr && !zone.source_url ? "axfr" : "url",
    url: zone?.source_url ?? "",
    axfr: zone?.source_axfr ?? "",
    dnssec: o?.dnssec ?? "",
    maxZoneSize: numberText(o?.max_zone_size),
    refreshInterval: numberText(o?.refresh_interval),
    refreshOnReload: o?.refresh_on_reload ?? false,
    retryInterval: numberText(o?.retry_interval),
    timeout: numberText(o?.timeout),
    zonemd: o?.zonemd ?? "",
  };
}

function normalizeZoneCache(draft: ZoneCacheDraft): ZoneCacheDraft {
  return {
    ...draft,
    zone: text(draft.zone),
    url: text(draft.url),
    axfr: text(draft.axfr),
    dnssec: text(draft.dnssec),
    maxZoneSize: wholeText(draft.maxZoneSize),
    refreshInterval: wholeText(draft.refreshInterval),
    retryInterval: wholeText(draft.retryInterval),
    timeout: wholeText(draft.timeout),
    zonemd: text(draft.zonemd),
  };
}

export function zoneCacheProblem(
  original: ZoneCache | null,
  draft: ZoneCacheDraft,
  existing: string[],
  ranges: DNSForwardingRanges,
): DNSForwardingProblem | null {
  const updated = normalizeZoneCache(draft);
  if (!original) {
    const p = nameProblem(updated.zone, "zone", existing);
    if (p) return p;
  }
  const source = updated.source === "url" ? updated.url : updated.axfr;
  if (!source) return problem("required", updated.source);
  return first(
    numberProblem(updated.maxZoneSize, ranges.zone_cache_max_zone_size, "maxZoneSize", null),
    numberProblem(updated.refreshInterval, ranges.zone_cache_refresh_interval, "refreshInterval", null),
    numberProblem(updated.retryInterval, ranges.zone_cache_retry_interval, "retryInterval", null),
    numberProblem(updated.timeout, ranges.zone_cache_timeout, "zoneTimeout", null),
  );
}

export function zoneCacheOps(original: ZoneCache | null, draft: ZoneCacheDraft): BatchOperation[] {
  const updated = normalizeZoneCache(draft);
  const zone = original ? original.zone : updated.zone;
  const o = original?.options;
  const ops: BatchOperation[] = [];
  const storedUrl = original?.source_url ?? "";
  const storedAxfr = original?.source_axfr ?? "";
  // One source: switching deletes the old one and sets the new one in the same commit.
  if (updated.source === "url") {
    if (storedAxfr) push(ops, "delete_zone_cache_axfr", [zone]);
    requiredLeaf(ops, "set_zone_cache_url", [zone], storedUrl, updated.url);
  } else {
    if (storedUrl) push(ops, "delete_zone_cache_url", [zone]);
    requiredLeaf(ops, "set_zone_cache_axfr", [zone], storedAxfr, updated.axfr);
  }
  leaf(ops, "set_zone_cache_dnssec", "delete_zone_cache_dnssec", [zone], o?.dnssec ?? "", updated.dnssec);
  leaf(ops, "set_zone_cache_max_zone_size", "delete_zone_cache_max_zone_size", [zone],
    numberText(o?.max_zone_size), updated.maxZoneSize);
  leaf(ops, "set_zone_cache_refresh_interval", "delete_zone_cache_refresh_interval", [zone],
    numberText(o?.refresh_interval), updated.refreshInterval);
  flag(ops, "set_zone_cache_refresh_on_reload", "delete_zone_cache_refresh_on_reload", [zone],
    o?.refresh_on_reload ?? false, updated.refreshOnReload);
  leaf(ops, "set_zone_cache_retry_interval", "delete_zone_cache_retry_interval", [zone],
    numberText(o?.retry_interval), updated.retryInterval);
  leaf(ops, "set_zone_cache_timeout", "delete_zone_cache_timeout", [zone], numberText(o?.timeout), updated.timeout);
  leaf(ops, "set_zone_cache_zonemd", "delete_zone_cache_zonemd", [zone], o?.zonemd ?? "", updated.zonemd);
  return ops;
}

/** Deleting the last zone cache deletes the `zone-cache` node. */
export function deleteZoneCacheOps(config: DNSForwardingConfig, zone: string): BatchOperation[] {
  const others = config.zone_caches.filter((z) => z.zone !== zone);
  return others.length === 0 ? [{ op: "delete_zone_caches" }] : [{ op: "delete_zone_cache", value: zone }];
}
