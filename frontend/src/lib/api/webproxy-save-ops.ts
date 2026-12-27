import { firstRangeProblem, inRange, parseWhole, type NumberRange } from "../validators/number-range";
import { isFqdn, isIPAddressOrFqdn } from "../validators/ip-address";
import { isIPv4Address, isIPv4Range } from "../validators/ipv4-address";
import { isIPv4Prefix } from "../validators/ipv4-prefix";
import { utf8Length } from "../validators/utf8-length";
import { PORT_RANGE } from "../validators/port-multi";
import type {
  BatchOperation,
  CachePeer,
  ListenAddress,
  SquidGuard,
  SquidGuardRule,
  SquidGuardSourceGroup,
  SquidGuardTimePeriod,
  TimePeriodDay,
  WebProxyAuthentication,
  WebProxyConfig,
} from "./webproxy";

/** GET /config returns a configured LDAP bind password as this mask. */
export const MASKED_SECRET = "***";

type Scalar = number | string | null | undefined;

/** Every non-secret value the save reads goes through this: trimmed, null and undefined become "". */
export function normalizeValue(value: Scalar): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

/** Trimmed, non-empty, first occurrence kept. */
export function normalizeList(values: readonly string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const value of values ?? []) {
    const v = normalizeValue(value);
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

/** The batch router splits value on "," into the builder arguments after the key. */
function keyed(key: string | undefined, ...rest: string[]): string | undefined {
  const parts = key === undefined ? rest : [key, ...rest];
  return parts.length === 0 ? undefined : parts.join(",");
}

function push(ops: BatchOperation[], op: string, value: string | undefined): void {
  ops.push(value === undefined ? { op } : { op, value });
}

/** A changed single-value leaf is set; a cleared one is deleted. */
function scalarOps(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: Scalar,
  after: Scalar,
  key?: string,
): void {
  const b = normalizeValue(before);
  const a = normalizeValue(after);
  if (a === b) return;
  if (a) push(ops, setOp, keyed(key, a));
  else push(ops, deleteOp, keyed(key));
}

function flagOps(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: boolean | undefined,
  after: boolean | undefined,
  key?: string,
): void {
  if (!!before === !!after) return;
  push(ops, after ? setOp : deleteOp, keyed(key));
}

/** A multi leaf deletes only the removed values; clearing every value deletes the leaf. */
function listOps(
  ops: BatchOperation[],
  addOp: string,
  deleteOp: string,
  deleteAllOp: string,
  before: readonly string[] | undefined,
  after: readonly string[] | undefined,
  key?: string,
): void {
  const b = normalizeList(before);
  const a = normalizeList(after);
  if (a.length === 0) {
    if (b.length > 0) push(ops, deleteAllOp, keyed(key));
    return;
  }
  for (const v of b) if (!a.includes(v)) push(ops, deleteOp, keyed(key, v));
  for (const v of a) if (!b.includes(v)) push(ops, addOp, keyed(key, v));
}

/**
 * Unchanged mask keeps the stored secret, a blank field deletes it, and any
 * other text is sent exactly as typed (a password may start or end with a space).
 */
function secretOps(ops: BatchOperation[], setOp: string, deleteOp: string, before: Scalar, after: Scalar): void {
  const raw = after === null || after === undefined ? "" : String(after);
  const a = raw.trim();
  if (a === MASKED_SECRET) return;
  if (!a) {
    if (normalizeValue(before)) push(ops, deleteOp, undefined);
    return;
  }
  if (raw !== String(before ?? "")) push(ops, setOp, raw);
}

// ----- Global settings ------------------------------------------------------

const SCALAR_SETTINGS = [
  "append_domain",
  "cache_size",
  "default_port",
  "maximum_object_size",
  "mem_cache_size",
  "minimum_object_size",
  "outgoing_address",
  "reply_body_max_size",
] as const;

const LIST_SETTINGS = [
  ["domain_block", "domain_block"],
  ["domain_noncache", "domain_noncache"],
  ["reply_block_mime", "reply_block_mime"],
  ["safe_ports", "safe_port"],
  ["ssl_safe_ports", "ssl_safe_port"],
] as const;

export function settingsOps(original: WebProxyConfig, updated: WebProxyConfig): BatchOperation[] {
  const ops: BatchOperation[] = [];
  for (const field of SCALAR_SETTINGS) {
    scalarOps(ops, `set_${field}`, `delete_${field}`, original[field], updated[field]);
  }
  flagOps(ops, "set_disable_access_log", "delete_disable_access_log", original.disable_access_log, updated.disable_access_log);
  for (const [field, op] of LIST_SETTINGS) {
    listOps(ops, `add_${op}`, `delete_${op}`, `delete_${op}_all`, original[field], updated[field]);
  }
  return ops;
}

// ----- Authentication -------------------------------------------------------

export function authenticationOps(original: WebProxyAuthentication, updated: WebProxyAuthentication): BatchOperation[] {
  const ops: BatchOperation[] = [];
  scalarOps(ops, "set_authentication_children", "delete_authentication_children", original.children, updated.children);
  scalarOps(ops, "set_authentication_credentials_ttl", "delete_authentication_credentials_ttl", original.credentials_ttl, updated.credentials_ttl);
  scalarOps(ops, "set_authentication_method", "delete_authentication_method", original.method, updated.method);
  scalarOps(ops, "set_authentication_realm", "delete_authentication_realm", original.realm, updated.realm);

  const b = original.ldap;
  const a = updated.ldap;
  scalarOps(ops, "set_ldap_server", "delete_ldap_server", b.server, a.server);
  scalarOps(ops, "set_ldap_base_dn", "delete_ldap_base_dn", b.base_dn, a.base_dn);
  scalarOps(ops, "set_ldap_bind_dn", "delete_ldap_bind_dn", b.bind_dn, a.bind_dn);
  scalarOps(ops, "set_ldap_filter_expression", "delete_ldap_filter_expression", b.filter_expression, a.filter_expression);
  secretOps(ops, "set_ldap_password", "delete_ldap_password", b.password, a.password);
  scalarOps(ops, "set_ldap_username_attribute", "delete_ldap_username_attribute", b.username_attribute, a.username_attribute);
  scalarOps(ops, "set_ldap_port", "delete_ldap_port", b.port, a.port);
  scalarOps(ops, "set_ldap_version", "delete_ldap_version", b.version, a.version);
  flagOps(ops, "set_ldap_persistent_connection", "delete_ldap_persistent_connection", b.persistent_connection, a.persistent_connection);
  flagOps(ops, "set_ldap_use_ssl", "delete_ldap_use_ssl", b.use_ssl, a.use_ssl);
  return ops;
}

// ----- Cache peers ----------------------------------------------------------

export function cachePeerOps(peer: CachePeer, original: CachePeer | null): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = normalizeValue(original?.name ?? peer.name);
  const before: Partial<CachePeer> = original ?? {};
  if (!original) push(ops, "set_cache_peer", name);
  scalarOps(ops, "set_cache_peer_address", "delete_cache_peer_address", before.address, peer.address, name);
  scalarOps(ops, "set_cache_peer_http_port", "delete_cache_peer_http_port", before.http_port, peer.http_port, name);
  scalarOps(ops, "set_cache_peer_icp_port", "delete_cache_peer_icp_port", before.icp_port, peer.icp_port, name);
  scalarOps(ops, "set_cache_peer_options", "delete_cache_peer_options", before.options, peer.options, name);
  scalarOps(ops, "set_cache_peer_type", "delete_cache_peer_type", before.type, peer.type, name);
  return ops;
}

// ----- Listen addresses -----------------------------------------------------

export function listenAddressOps(addr: ListenAddress, original: ListenAddress | null): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const address = normalizeValue(original?.address ?? addr.address);
  if (!original) push(ops, "set_listen_address", address);
  scalarOps(ops, "set_listen_address_port", "delete_listen_address_port", original?.port, addr.port, address);
  flagOps(
    ops,
    "set_listen_address_disable_transparent",
    "delete_listen_address_disable_transparent",
    original?.disable_transparent,
    addr.disable_transparent,
    address,
  );
  return ops;
}

// ----- squidGuard -----------------------------------------------------------

const SQUIDGUARD_LISTS = [
  ["allow_categories", "allow_category"],
  ["block_categories", "block_category"],
  ["log", "log"],
  ["local_block", "local_block"],
  ["local_block_keyword", "local_block_keyword"],
  ["local_block_url", "local_block_url"],
  ["local_ok", "local_ok"],
  ["local_ok_url", "local_ok_url"],
] as const;

export function squidGuardGlobalOps(original: SquidGuard, updated: SquidGuard): BatchOperation[] {
  const ops: BatchOperation[] = [];
  for (const [field, op] of SQUIDGUARD_LISTS) {
    listOps(
      ops,
      `add_squidguard_${op}`,
      `delete_squidguard_${op}`,
      `delete_squidguard_${op}_all`,
      original[field],
      updated[field],
    );
  }
  flagOps(ops, "set_squidguard_allow_ipaddr_url", "delete_squidguard_allow_ipaddr_url", original.allow_ipaddr_url, updated.allow_ipaddr_url);
  flagOps(ops, "set_squidguard_enable_safe_search", "delete_squidguard_enable_safe_search", original.enable_safe_search, updated.enable_safe_search);
  scalarOps(ops, "set_squidguard_default_action", "delete_squidguard_default_action", original.default_action, updated.default_action);
  scalarOps(ops, "set_squidguard_redirect_url", "delete_squidguard_redirect_url", original.redirect_url, updated.redirect_url);
  scalarOps(ops, "set_squidguard_auto_update_hour", "delete_squidguard_auto_update", original.auto_update_hour, updated.auto_update_hour);
  return ops;
}

export function ruleOps(rule: SquidGuardRule, original: SquidGuardRule | null): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const n = normalizeValue(original?.number ?? rule.number);
  const before: Partial<SquidGuardRule> = original ?? {};
  if (!original) push(ops, "set_squidguard_rule", n);
  for (const [field, op] of SQUIDGUARD_LISTS) {
    listOps(
      ops,
      `add_squidguard_rule_${op}`,
      `delete_squidguard_rule_${op}`,
      `delete_squidguard_rule_${op}_all`,
      before[field],
      rule[field],
      n,
    );
  }
  flagOps(ops, "set_squidguard_rule_allow_ipaddr_url", "delete_squidguard_rule_allow_ipaddr_url", before.allow_ipaddr_url, rule.allow_ipaddr_url, n);
  flagOps(ops, "set_squidguard_rule_enable_safe_search", "delete_squidguard_rule_enable_safe_search", before.enable_safe_search, rule.enable_safe_search, n);
  scalarOps(ops, "set_squidguard_rule_default_action", "delete_squidguard_rule_default_action", before.default_action, rule.default_action, n);
  scalarOps(ops, "set_squidguard_rule_redirect_url", "delete_squidguard_rule_redirect_url", before.redirect_url, rule.redirect_url, n);
  scalarOps(ops, "set_squidguard_rule_source_group", "delete_squidguard_rule_source_group", before.source_group, rule.source_group, n);
  scalarOps(ops, "set_squidguard_rule_time_period", "delete_squidguard_rule_time_period", before.time_period, rule.time_period, n);
  return ops;
}

const SOURCE_GROUP_LISTS = ["address", "domain", "ldap_ip_search", "ldap_user_search"] as const;

export function sourceGroupOps(group: SquidGuardSourceGroup, original: SquidGuardSourceGroup | null): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = normalizeValue(original?.name ?? group.name);
  const before: Partial<SquidGuardSourceGroup> = original ?? {};
  if (!original) push(ops, "set_squidguard_source_group", name);
  for (const field of SOURCE_GROUP_LISTS) {
    listOps(
      ops,
      `add_squidguard_source_group_${field}`,
      `delete_squidguard_source_group_${field}`,
      `delete_squidguard_source_group_${field}_all`,
      before[field],
      group[field],
      name,
    );
  }
  scalarOps(ops, "set_squidguard_source_group_description", "delete_squidguard_source_group_description", before.description, group.description, name);
  scalarOps(ops, "set_squidguard_source_group_user", "delete_squidguard_source_group_user", before.user, group.user, name);
  return ops;
}

function dayMap(period: SquidGuardTimePeriod | null): Map<string, string> {
  const days = new Map<string, string>();
  for (const d of period?.days ?? []) {
    const day = normalizeValue(d.day);
    if (day) days.set(day, normalizeValue(d.time));
  }
  return days;
}

export function timePeriodOps(period: SquidGuardTimePeriod, original: SquidGuardTimePeriod | null): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = normalizeValue(original?.name ?? period.name);
  if (!original) push(ops, "set_squidguard_time_period", name);
  scalarOps(
    ops,
    "set_squidguard_time_period_description",
    "delete_squidguard_time_period_description",
    original?.description,
    period.description,
    name,
  );

  const before = dayMap(original);
  const after = dayMap(period);
  for (const day of before.keys()) {
    if (!after.has(day)) push(ops, "delete_squidguard_time_period_day", keyed(name, day));
  }
  for (const [day, time] of after) {
    const had = before.get(day);
    if (time) {
      if (time !== had) push(ops, "set_squidguard_time_period_day_time", keyed(name, day, time));
    } else if (had === undefined) {
      push(ops, "set_squidguard_time_period_day", keyed(name, day));
    } else if (had) {
      push(ops, "delete_squidguard_time_period_day_time", keyed(name, day));
    }
  }
  return ops;
}

// ----- Drafts and save checks ----------------------------------------------

/**
 * Why a save is refused: `field` names the field (the modal shows its label) and `values` the rest
 * of the text. `range` is shown with the shared `common.rangeError`; every other key is a
 * `webproxy.errors.<key>` message.
 */
type ProblemKey =
  | "required"
  | "comma"
  | "namePattern"
  | "exists"
  | "range"
  | "listRange"
  | "portDefault"
  | "timeFormat"
  | "tooLong"
  | "domainSuffix"
  | "ipOrFqdn"
  | "listIpv4OrFqdn"
  | "listIpv4Source"
  | "ipv4";

/** The keys `nameProblem` returns. */
type NameProblemKey = "required" | "comma" | "exists";

interface WebProxyProblem<F extends string, K extends ProblemKey = ProblemKey> {
  key: K;
  field: F;
  values: Record<string, string | number>;
}

function problem<F extends string, K extends ProblemKey>(
  key: K,
  field: F,
  values: Record<string, string | number> = {},
): WebProxyProblem<F, K> {
  return { key, field, values };
}

/**
 * The lab `val_help`/validator bounds of the web-proxy numeric leaves (identical on VyOS 1.4 and
 * 1.5). The backend capabilities serve none of them, so the save checks and the inputs read them here.
 */
export const WEBPROXY_RANGES = {
  /** `authentication children`. */
  authChildren: { min: 1, max: 500 },
  /** `authentication credentials-ttl` (minutes). */
  authCredentialsTtl: { min: 1, max: 600 },
  /** `authentication ldap port`. */
  ldapPort: PORT_RANGE,
  /** `cache-peer <name> http-port`. */
  cachePeerHttpPort: { min: 1025, max: 65535 },
  /** `cache-peer <name> icp-port`. */
  cachePeerIcpPort: PORT_RANGE,
  /** `default-port`. */
  defaultPort: { min: 1025, max: 65535 },
  /** `listen-address <address> port`. */
  listenPort: { min: 1025, max: 65535 },
  /** `cache-size` (MB): a u32 with no validator, 0 disables the disk cache. */
  cacheSize: { min: 0, max: 4_294_967_295 },
  /** `mem-cache-size` (MB). */
  memCacheSize: { min: 1, max: 100_000 },
  /** `maximum-object-size` (KB). */
  maxObjectSize: { min: 1, max: 1_000_000 },
  /** `minimum-object-size` (KB). */
  minObjectSize: { min: 1, max: 100_000 },
  /** `reply-body-max-size` (KB). */
  replyBodyMaxSize: { min: 1, max: 100_000 },
  /** `safe-ports`: the validator also refuses the ports in `SAFE_PORT_DEFAULTS`. */
  safePort: { min: 1, max: 1024 },
  /** `ssl-safe-ports`: the validator also refuses the ports in `SSL_SAFE_PORT_DEFAULTS`. */
  sslSafePort: PORT_RANGE,
  /** `url-filtering squidguard auto-update update-hour`. */
  autoUpdateHour: { min: 0, max: 23 },
  /** `url-filtering squidguard rule <number>`. */
  ruleNumber: { min: 1, max: 1024 },
} as const satisfies Record<string, NumberRange>;

/** Ports squid allows by default; the `safe-ports` validator refuses them. */
export const SAFE_PORT_DEFAULTS: readonly number[] = [21, 70, 80, 210, 280, 443, 488, 591, 777, 873];

/** The port squid allows for CONNECT by default; the `ssl-safe-ports` validator refuses it. */
const SSL_SAFE_PORT_DEFAULTS: readonly number[] = [443];

/** `time-period <name> days <day> time`: the lab regex, matched whole (no spaces). */
const TIME_PERIOD_TIME = /^(\d\d:\d\d)-(\d\d:\d\d)$/;

/** `append-domain`: the lab regex, matched whole. */
const APPEND_DOMAIN = /^[.][A-Za-z0-9][-.A-Za-z0-9]*$/;

/** `description` of a source group or time period: `.{0,255}`, which counts UTF-8 bytes. */
export const DESCRIPTION_MAX_BYTES = 255;

/** A description over the lab byte limit (blank is unset). */
function descriptionProblem(description: string | null | undefined): WebProxyProblem<"description", "tooLong"> | null {
  const value = (description ?? "").trim();
  return utf8Length(value) > DESCRIPTION_MAX_BYTES ? problem("tooLong", "description", { max: DESCRIPTION_MAX_BYTES }) : null;
}

/** `local-block` / `local-ok`: an IPv4 address or FQDN. */
function isLocalSite(value: string): boolean {
  return isIPv4Address(value) || isFqdn(value);
}

/** `source-group address`: an IPv4 address, prefix (no host bits) or range. */
function isSourceAddress(value: string): boolean {
  return isIPv4Address(value) || isIPv4Prefix(value) || isIPv4Range(value);
}

/** The first listed value the lab validator refuses, as a keyed problem naming it. */
function listValueProblem<F extends string, K extends ProblemKey>(
  key: K,
  field: F,
  values: readonly string[],
  ok: (value: string) => boolean,
): WebProxyProblem<F, K> | null {
  const bad = normalizeList([...values]).find((value) => !ok(value));
  return bad === undefined ? null : problem(key, field, { value: bad });
}

/** `source-group <name>`: the lab regex, matched whole. */
const SOURCE_GROUP_NAME = /^[^0-9][a-zA-Z_][a-zA-Z0-9][\w.-]*$/;

function numberText(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

/** The shared range check as a keyed problem: the first field outside its lab range (blank passes). */
function rangeProblem<F extends string>(
  values: Record<F, string>,
  ranges: Record<F, NumberRange>,
): WebProxyProblem<F, "range"> | null {
  const out = firstRangeProblem(values, ranges);
  return out && problem("range", out.field, { ...out.range });
}

/** The first listed port outside its range or one of the ports the validator refuses as a default. */
function portListProblem<F extends string>(
  field: F,
  ports: readonly string[],
  range: NumberRange,
  defaults: readonly number[],
): WebProxyProblem<F> | null {
  for (const port of normalizeList([...ports])) {
    if (!inRange(port, range)) return problem("listRange", field, { value: port, ...range });
    if (defaults.includes(Number(port))) return problem("portDefault", field, { value: port });
  }
  return null;
}

/**
 * A tag name the batch router splits on: `name,<value>` reaches the builder as two arguments, so a
 * comma in the name would set a different object (#1521).
 */
function nameProblem<F extends string>(
  field: F,
  name: string,
  existing: readonly string[],
  isEdit: boolean,
): WebProxyProblem<F, NameProblemKey> | null {
  if (!name) return problem("required", field);
  if (name.includes(",")) return problem("comma", field, { value: name });
  if (!isEdit && existing.some((other) => normalizeValue(other) === name)) return problem("exists", field, { value: name });
  return null;
}

// Global settings

export interface WebProxySettingsDraft {
  appendDomain: string;
  defaultPort: string;
  cacheSize: string;
  memCacheSize: string;
  maxObjectSize: string;
  minObjectSize: string;
  replyBodyMaxSize: string;
  outgoingAddress: string;
  disableAccessLog: boolean;
  domainBlock: string[];
  domainNoncache: string[];
  replyBlockMime: string[];
  safePorts: string[];
  sslSafePorts: string[];
}

type WebProxySettingsNumberField =
  | "defaultPort"
  | "cacheSize"
  | "memCacheSize"
  | "maxObjectSize"
  | "minObjectSize"
  | "replyBodyMaxSize";

export type WebProxySettingsField =
  | WebProxySettingsNumberField
  | "safePorts"
  | "sslSafePorts"
  | "appendDomain"
  | "outgoingAddress";

export function webProxySettingsDraft(config: WebProxyConfig): WebProxySettingsDraft {
  return {
    appendDomain: config.append_domain ?? "",
    defaultPort: numberText(config.default_port),
    cacheSize: numberText(config.cache_size),
    memCacheSize: numberText(config.mem_cache_size),
    maxObjectSize: numberText(config.maximum_object_size),
    minObjectSize: numberText(config.minimum_object_size),
    replyBodyMaxSize: numberText(config.reply_body_max_size),
    outgoingAddress: config.outgoing_address ?? "",
    disableAccessLog: config.disable_access_log,
    domainBlock: [...config.domain_block],
    domainNoncache: [...config.domain_noncache],
    replyBlockMime: [...config.reply_block_mime],
    safePorts: [...config.safe_ports],
    sslSafePorts: [...config.ssl_safe_ports],
  };
}

/**
 * `storedOutgoing` is the loaded `outgoing-address`: the leaf has no lab validator, so only a
 * value this save changes must be IPv4, and a stored one does not block the other settings.
 */
export function webProxySettingsProblem(
  draft: WebProxySettingsDraft,
  storedOutgoing = "",
): WebProxyProblem<WebProxySettingsField> | null {
  const outgoing = draft.outgoingAddress.trim();
  return (
    rangeProblem<WebProxySettingsNumberField>(draft, {
      defaultPort: WEBPROXY_RANGES.defaultPort,
      cacheSize: WEBPROXY_RANGES.cacheSize,
      memCacheSize: WEBPROXY_RANGES.memCacheSize,
      maxObjectSize: WEBPROXY_RANGES.maxObjectSize,
      minObjectSize: WEBPROXY_RANGES.minObjectSize,
      replyBodyMaxSize: WEBPROXY_RANGES.replyBodyMaxSize,
    }) ??
    portListProblem<WebProxySettingsField>("safePorts", draft.safePorts, WEBPROXY_RANGES.safePort, SAFE_PORT_DEFAULTS) ??
    portListProblem<WebProxySettingsField>("sslSafePorts", draft.sslSafePorts, WEBPROXY_RANGES.sslSafePort, SSL_SAFE_PORT_DEFAULTS) ??
    appendDomainProblem(draft.appendDomain.trim()) ??
    (outgoing === storedOutgoing.trim() ? null : ipv4Problem("outgoingAddress", outgoing))
  );
}

/** `outgoing-address` and `listen-address`: squid needs an IPv4 address (blank is unset). */
function ipv4Problem<F extends string>(field: F, value: string): WebProxyProblem<F, "ipv4"> | null {
  return value && !isIPv4Address(value) ? problem("ipv4", field, { value }) : null;
}

function appendDomainProblem(value: string): WebProxyProblem<"appendDomain"> | null {
  return value && !APPEND_DOMAIN.test(value) ? problem("domainSuffix", "appendDomain", { value }) : null;
}

/** The config the settings save diffs against the loaded one. */
export function webProxySettingsFromDraft(config: WebProxyConfig, draft: WebProxySettingsDraft): WebProxyConfig {
  return {
    ...config,
    append_domain: draft.appendDomain.trim() || null,
    default_port: parseWhole(draft.defaultPort),
    cache_size: parseWhole(draft.cacheSize),
    mem_cache_size: parseWhole(draft.memCacheSize),
    maximum_object_size: parseWhole(draft.maxObjectSize),
    minimum_object_size: parseWhole(draft.minObjectSize),
    reply_body_max_size: parseWhole(draft.replyBodyMaxSize),
    outgoing_address: draft.outgoingAddress.trim() || null,
    disable_access_log: draft.disableAccessLog,
    domain_block: draft.domainBlock,
    domain_noncache: draft.domainNoncache,
    reply_block_mime: draft.replyBlockMime,
    safe_ports: draft.safePorts,
    ssl_safe_ports: draft.sslSafePorts,
  };
}

// Authentication

export interface WebProxyAuthDraft {
  method: string;
  realm: string;
  children: string;
  credentialsTtl: string;
  server: string;
  port: string;
  version: string;
  baseDn: string;
  bindDn: string;
  password: string;
  filterExpression: string;
  usernameAttribute: string;
  persistentConnection: boolean;
  useSsl: boolean;
}

export type WebProxyAuthNumberField = "children" | "credentialsTtl" | "port";

export function webProxyAuthDraft(auth: WebProxyAuthentication): WebProxyAuthDraft {
  return {
    method: auth.method ?? "",
    realm: auth.realm ?? "",
    children: numberText(auth.children),
    credentialsTtl: numberText(auth.credentials_ttl),
    server: auth.ldap.server ?? "",
    port: numberText(auth.ldap.port),
    version: auth.ldap.version ?? "",
    baseDn: auth.ldap.base_dn ?? "",
    bindDn: auth.ldap.bind_dn ?? "",
    password: auth.ldap.password ?? "",
    filterExpression: auth.ldap.filter_expression ?? "",
    usernameAttribute: auth.ldap.username_attribute ?? "",
    persistentConnection: auth.ldap.persistent_connection,
    useSsl: auth.ldap.use_ssl,
  };
}

export function webProxyAuthProblem(draft: WebProxyAuthDraft): WebProxyProblem<WebProxyAuthNumberField, "range"> | null {
  return rangeProblem<WebProxyAuthNumberField>(draft, {
    children: WEBPROXY_RANGES.authChildren,
    credentialsTtl: WEBPROXY_RANGES.authCredentialsTtl,
    port: WEBPROXY_RANGES.ldapPort,
  });
}

export function webProxyAuthFromDraft(draft: WebProxyAuthDraft): WebProxyAuthentication {
  return {
    method: draft.method || null,
    realm: draft.realm.trim() || null,
    children: parseWhole(draft.children),
    credentials_ttl: parseWhole(draft.credentialsTtl),
    ldap: {
      server: draft.server.trim() || null,
      port: parseWhole(draft.port),
      version: draft.version || null,
      base_dn: draft.baseDn.trim() || null,
      bind_dn: draft.bindDn.trim() || null,
      password: draft.password || null,
      filter_expression: draft.filterExpression.trim() || null,
      username_attribute: draft.usernameAttribute.trim() || null,
      persistent_connection: draft.persistentConnection,
      use_ssl: draft.useSsl,
    },
  };
}

// Cache peers

export interface CachePeerDraft {
  name: string;
  address: string;
  type: string;
  httpPort: string;
  icpPort: string;
  options: string;
}

export type CachePeerField = "name" | "address" | "httpPort" | "icpPort";

export function cachePeerDraft(peer: CachePeer | null): CachePeerDraft {
  return {
    name: peer?.name ?? "",
    address: peer?.address ?? "",
    type: peer?.type ?? "",
    httpPort: numberText(peer?.http_port),
    icpPort: numberText(peer?.icp_port),
    options: peer?.options ?? "",
  };
}

/** `existing` are the configured peer names (Add refuses a taken one). */
export function cachePeerProblem(
  draft: CachePeerDraft,
  existing: readonly string[],
  isEdit: boolean,
): WebProxyProblem<CachePeerField> | null {
  const name = nameProblem<CachePeerField>("name", draft.name.trim(), existing, isEdit);
  if (name) return name;
  const address = draft.address.trim();
  if (!address) return problem("required", "address");
  if (!isIPAddressOrFqdn(address)) return problem("ipOrFqdn", "address", { value: address });
  return rangeProblem<"httpPort" | "icpPort">(draft, {
    httpPort: WEBPROXY_RANGES.cachePeerHttpPort,
    icpPort: WEBPROXY_RANGES.cachePeerIcpPort,
  });
}

export function cachePeerFromDraft(draft: CachePeerDraft): CachePeer {
  return {
    name: draft.name.trim(),
    address: draft.address.trim(),
    type: draft.type || null,
    http_port: parseWhole(draft.httpPort),
    icp_port: parseWhole(draft.icpPort),
    options: draft.options.trim() || null,
  };
}

// Listen addresses

export interface ListenAddressDraft {
  address: string;
  port: string;
  disableTransparent: boolean;
}

export type ListenAddressField = "address" | "port";

export function listenAddressDraft(addr: ListenAddress | null): ListenAddressDraft {
  return {
    address: addr?.address ?? "",
    port: numberText(addr?.port),
    disableTransparent: addr?.disable_transparent ?? false,
  };
}

/** `existing` are the configured listen addresses (Add refuses a taken one). */
export function listenAddressProblem(
  draft: ListenAddressDraft,
  existing: readonly string[],
  isEdit: boolean,
): WebProxyProblem<ListenAddressField> | null {
  const address = nameProblem<ListenAddressField>("address", draft.address.trim(), existing, isEdit);
  if (address) return address;
  // The tag has no lab validator: only an address this save adds must be IPv4; a stored one stays editable.
  const ipv4 = isEdit ? null : ipv4Problem<ListenAddressField>("address", draft.address.trim());
  if (ipv4) return ipv4;
  return rangeProblem<"port">(draft, { port: WEBPROXY_RANGES.listenPort });
}

export function listenAddressFromDraft(draft: ListenAddressDraft): ListenAddress {
  return {
    address: draft.address.trim(),
    port: parseWhole(draft.port),
    disable_transparent: draft.disableTransparent,
  };
}

// squidGuard globals

/** The globals modal edits every SquidGuard field but the rule, source-group and time-period lists. */
export type SquidGuardDraft = Omit<SquidGuard, "auto_update_hour"> & { autoUpdateHour: string };

export function squidGuardDraft(sg: SquidGuard): SquidGuardDraft {
  const { auto_update_hour, ...rest } = sg;
  return {
    ...rest,
    allow_categories: [...sg.allow_categories],
    block_categories: [...sg.block_categories],
    log: [...sg.log],
    local_block: [...sg.local_block],
    local_block_keyword: [...sg.local_block_keyword],
    local_block_url: [...sg.local_block_url],
    local_ok: [...sg.local_ok],
    local_ok_url: [...sg.local_ok_url],
    autoUpdateHour: numberText(auto_update_hour),
  };
}

/** The local site lists of the globals and of a rule; the lab takes an IPv4 address or FQDN in each. */
export type LocalSiteField = "local_block" | "local_ok";

/** Pass the lists with the add-box text merged, as the save sends them. */
function localSitesProblem(lists: Pick<SquidGuard, LocalSiteField>): WebProxyProblem<LocalSiteField, "listIpv4OrFqdn"> | null {
  return (
    listValueProblem("listIpv4OrFqdn", "local_block" as LocalSiteField, lists.local_block, isLocalSite) ??
    listValueProblem("listIpv4OrFqdn", "local_ok" as LocalSiteField, lists.local_ok, isLocalSite)
  );
}

/** `draft` is the one the save sends (add-box text merged). */
export function squidGuardProblem(
  draft: SquidGuardDraft,
): WebProxyProblem<"autoUpdateHour", "range"> | WebProxyProblem<LocalSiteField, "listIpv4OrFqdn"> | null {
  return rangeProblem<"autoUpdateHour">(draft, { autoUpdateHour: WEBPROXY_RANGES.autoUpdateHour }) ?? localSitesProblem(draft);
}

export function squidGuardFromDraft(draft: SquidGuardDraft): SquidGuard {
  const { autoUpdateHour, ...rest } = draft;
  return {
    ...rest,
    default_action: draft.default_action || null,
    redirect_url: draft.redirect_url?.trim() || null,
    auto_update_hour: parseWhole(autoUpdateHour),
  };
}

// squidGuard rules, source groups and time periods

/** `existing` are the configured rule numbers (Add refuses a taken one); `rule` has the add-box text merged. */
export function ruleProblem(
  rule: SquidGuardRule,
  existing: readonly string[],
  isEdit: boolean,
): WebProxyProblem<"number" | LocalSiteField> | null {
  const number = rule.number.trim();
  if (!number) return problem("required", "number");
  if (!inRange(number, WEBPROXY_RANGES.ruleNumber)) return problem("range", "number", { ...WEBPROXY_RANGES.ruleNumber });
  if (!isEdit && existing.some((other) => normalizeValue(other) === number)) {
    return problem("exists", "number", { value: number });
  }
  return localSitesProblem(rule);
}

export type SourceGroupField = "name" | "description" | "address";

/** `existing` are the configured source-group names (Add refuses a taken one); `group` has the add-box text merged. */
export function sourceGroupProblem(
  group: SquidGuardSourceGroup,
  existing: readonly string[],
  isEdit: boolean,
): WebProxyProblem<SourceGroupField, NameProblemKey | "namePattern" | "tooLong" | "listIpv4Source"> | null {
  const name = group.name.trim();
  const taken = nameProblem<SourceGroupField>("name", name, existing, isEdit);
  if (taken) return taken;
  // An existing group keeps its name, whatever the lab accepted when it was made.
  if (!isEdit && !SOURCE_GROUP_NAME.test(name)) return problem("namePattern", "name", { value: name });
  return (
    descriptionProblem(group.description) ??
    listValueProblem("listIpv4Source", "address" as SourceGroupField, group.address, isSourceAddress)
  );
}

export type TimePeriodField = "name" | "description" | "time";

/**
 * `existing` are the configured time-period names (Add refuses a taken one). `period` is the one the
 * save sends (`withTypedTimes`), so each day's time is checked as merged.
 */
export function timePeriodProblem(
  period: SquidGuardTimePeriod,
  existing: readonly string[],
  isEdit: boolean,
): WebProxyProblem<TimePeriodField, NameProblemKey | "timeFormat" | "tooLong"> | null {
  const name = nameProblem<TimePeriodField>("name", period.name.trim(), existing, isEdit);
  if (name) return name;
  const description = descriptionProblem(period.description);
  if (description) return description;
  for (const { day, time } of period.days) {
    if (time && !TIME_PERIOD_TIME.test(time)) return problem("timeFormat", "time", { day, value: time });
  }
  return null;
}

/**
 * The days with the time typed into each day row: the typed text, keyed by day, replaces the
 * day's time (trimmed; blank is all day), and a day with no typed text keeps its own. The record
 * is read with `Object.hasOwn`, so a day token such as `__proto__` reads nothing.
 */
export function withTypedTimes(days: readonly TimePeriodDay[], typed: Readonly<Record<string, string>>): TimePeriodDay[] {
  return days.map((d) => (Object.hasOwn(typed, d.day) ? { day: d.day, time: typed[d.day].trim() || null } : { ...d }));
}
