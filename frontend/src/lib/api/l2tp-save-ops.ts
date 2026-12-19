/**
 * Batch ops for the L2TP remote-access screen. Every modal diffs its draft
 * against the loaded config: a changed leaf is set, a cleared leaf is deleted,
 * and an untouched leaf emits nothing. Each save is one batch. The save checks
 * and the emit read every value through the same normalizers.
 *
 * The batch item is the object's name (a username or a pool name) or the
 * `l2tp` placeholder for global ops. RADIUS server ops name the server inside
 * `value` instead: `<address>|<value>` for a set, `<address>` for a delete or
 * a flag.
 */
import type {
  BatchOperation,
  L2TPAuthentication,
  L2TPClientIPPool,
  L2TPClientIPv6Pool,
  L2TPConfigResponse,
  L2TPIPSecSettings,
  L2TPLocalUser,
  L2TPPPPOptions,
  L2TPRadiusServer,
  L2TPRadiusSettings,
} from "./l2tp";
import { decimalInRange, inRange, type NumberRange } from "../validators/number-range";
import { rangeIssue, saveIssue, type SaveIssue } from "../save-issue";
import { isIPv4Address } from "../validators/ipv4-address";
import { isIPv6Prefix } from "../validators/ipv6-prefix";
import { isIPAddress } from "../validators/ip-address";
import { utf8Length } from "../validators/utf8-length";
// The client-ip-pool range leaf has the same lab validator on PPPoE and L2TP (accel-ppp).
import { isPoolRange } from "./pppoe-server-save-ops";

/** Request item for global ops (and RADIUS server ops); the builder ignores it. */
export const GLOBAL_ITEM = "l2tp";

/** What the config response returns for a stored secret. */
export const MASKED_SECRET = "***";

// ============================================================================
// Lab ranges (val_help) the capabilities do not carry
// ============================================================================

export const L2TP_RANGES = {
  mtu: { min: 128, max: 16384 },
  maxConcurrentSessions: { min: 0, max: 65535 },
  threadCount: { min: 1, max: 512 },
  interfaceCache: { min: 1, max: 256000 },
  pppMinMtu: { min: 68, max: 65535 },
  pppMru: { min: 68, max: 65535 },
  shaperFwmark: { min: 1, max: 2147483647 },
  /** ipsec-settings ike-lifetime and lifetime. */
  ipsecLifetime: { min: 30, max: 86400 },
  ipv6PrefixMask: { min: 48, max: 128 },
  ipv6DelegationPrefix: { min: 32, max: 64 },
  radiusTimeout: { min: 1, max: 60 },
  radiusMaxTry: { min: 1, max: 20 },
  radiusAcctInterimInterval: { min: 1, max: 3600 },
  radiusAcctInterimJitter: { min: 1, max: 60 },
  radiusAcctTimeout: { min: 0, max: 60 },
  radiusRateLimitMultiplier: { min: 0.001, max: 1000 },
  port: { min: 1, max: 65535 },
  radiusFailTime: { min: 0, max: 600 },
  radiusPriority: { min: 1, max: 255 },
  /** authentication local-users username <u> rate-limit download / upload. */
  rateLimit: { min: 1, max: 10000000 },
  /** ppp-options ipv6-peer-interface-id-secret length (1.5). */
  peerInterfaceIdSecret: { min: 16, max: 128 },
} as const satisfies Record<string, NumberRange>;

/**
 * Lower bounds of leaves the lab validates as `numeric --positive` (no upper
 * bound): ppp-options lcp-echo-failure, lcp-echo-interval, lcp-echo-timeout.
 */
export const L2TP_MINIMUMS = {
  lcpEcho: 1,
} as const satisfies Record<string, number>;

/** limits connection-limit: lab regex `[0-9]+/(min|sec)`, matched whole. */
export const CONNECTION_LIMIT_PATTERN = /^[0-9]+\/(min|sec)$/;

/** The peer-interface-id keyword that needs the secret on 1.5. */
export const CALLING_SID = "calling-sid";

/** The two `ipsec-settings authentication mode` values the screen branches on. */
export const IPSEC_PSK = "pre-shared-secret";
export const IPSEC_X509 = "x509";

// ============================================================================
// Lab formats of the free-text leaves (the same on 1.4 and 1.5)
// ============================================================================

/** description: `.{0,255}`, counted in UTF-8 bytes. */
export const DESCRIPTION_MAX = 255;
/** client-ip-pool / client-ipv6-pool name: `[-_a-zA-Z0-9][\w\-.+]*`. */
const POOL_NAME = /^[-_a-zA-Z0-9][\w\-.+]*$/;
/** radius server key: `[[:ascii:]]{1,128}`. */
export const RADIUS_KEY_MAX = 128;
const RADIUS_KEY = /^[\x00-\x7f]{1,128}$/;
/** ppp-options ipv6-interface-id and ipv6-peer-interface-id: four colon-separated digit groups. */
const INTERFACE_ID = /^\d+(:\d+){3}$/;
/** lns host-name: `[A-Za-z0-9][-.A-Za-z0-9]*[A-Za-z0-9]`. */
const LNS_HOST_NAME = /^[A-Za-z0-9][-.A-Za-z0-9]*[A-Za-z0-9]$/;

// ============================================================================
// Normalizers and emit helpers
// ============================================================================

/** Text leaf as both the save checks and the emit read it. */
export function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/**
 * Secret as both the save checks and the emit read it: never trimmed, and a
 * blank one counts as not typed (the router rejects a blank value).
 */
function secret(value: string | null | undefined): string {
  const v = value ?? "";
  return v.trim() ? v : "";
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

/**
 * A filled value that is not a whole number of at least `min`, as a keyed issue. For the
 * `numeric --positive` leaves, which have no upper bound, so the shared `rangeIssue` does not fit.
 */
function minimumIssue<K extends string>(problem: K, value: string | null | undefined, min: number): SaveIssue<K> | null {
  const v = text(value);
  if (!v || (/^\d+$/.test(v) && Number(v) >= min)) return null;
  return saveIssue(problem, { min });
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
  ops.push(a ? { op: setOp, value: a } : { op: deleteOp });
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: BatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before === after) return;
  ops.push({ op: after ? setOp : deleteOp });
}

/**
 * `multi:` leaf: delete each removed value and set each added one. With
 * `deleteAllOp`, an emptied list deletes the node once instead.
 */
function multi(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string[] | null | undefined,
  after: string[],
  deleteAllOp?: string,
): void {
  const b = list(before);
  const a = list(after);
  if (deleteAllOp && a.length === 0 && b.length > 0) {
    ops.push({ op: deleteAllOp });
  } else {
    for (const v of b) {
      if (!a.includes(v)) ops.push({ op: deleteOp, value: v });
    }
  }
  for (const v of a) {
    if (!b.includes(v)) ops.push({ op: setOp, value: v });
  }
}

/**
 * A plain section whose bare node turns a module on (shaper, snmp, limits,
 * extended-scripts). `leaves` emits the child diffs; the section set is sent
 * only when it turns on with no child set in the same batch, and turning it
 * off deletes the section alone.
 */
function section(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: boolean,
  after: boolean,
  leaves: () => BatchOperation[],
): void {
  if (!after) {
    if (before) ops.push({ op: deleteOp });
    return;
  }
  const children = leaves();
  if (!before && !children.some((op) => op.op.startsWith("set_"))) ops.push({ op: setOp });
  ops.push(...children);
}

/** Whether an optional secret loaded as the mask is still there after the save. */
function keepsSecret(stored: string | null | undefined, draft: string): boolean {
  return (!!stored && draft === MASKED_SECRET) || !!secret(draft);
}

/**
 * Optional secret loaded as the mask: the untouched mask skips, a cleared
 * field deletes, and new text sets.
 */
function optionalSecret(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  stored: string | null | undefined,
  draft: string,
): void {
  if (stored && draft === MASKED_SECRET) return;
  const typed = secret(draft);
  if (typed) ops.push({ op: setOp, value: typed });
  else if (stored) ops.push({ op: deleteOp });
}

/** A typed secret equal to the mask while nothing is stored would never be sent. */
function typedMask(stored: string | null | undefined, draft: string): boolean {
  return !stored && draft === MASKED_SECRET;
}

/**
 * A leaf value the save adds or changes. Format checks read only these: a stored value a newer
 * check would refuse must not block an unrelated edit.
 */
function changedValue(before: string | null | undefined, after: string | null | undefined): string | null {
  const a = text(after);
  return a && a !== text(before) ? a : null;
}

/** The trimmed entries of a `multi:` leaf the save adds (not stored before). */
function addedValues(before: string[] | null | undefined, after: string[]): string[] {
  const stored = list(before);
  return list(after).filter((value) => !stored.includes(value));
}

/** First trimmed value that appears twice, or null. */
function firstDuplicate(values: string[]): string | null {
  return values.find((value, index) => values.indexOf(value) !== index) ?? null;
}

// ============================================================================
// General settings
// ============================================================================

export interface L2TPGeneralDraft {
  description: string;
  outside_address: string;
  gateway_address: string;
  name_servers: string[];
  wins_servers: string[];
  mtu: string;
  max_concurrent_sessions: string;
  thread_count: string;
  default_pool: string;
  default_ipv6_pool: string;
}

export type L2TPGeneralProblem =
  | "descriptionTooLong"
  | "outsideAddressInvalid"
  | "outsideAddressRequired"
  | "gatewayAddressInvalid"
  | "nameServerInvalid"
  | "winsServerInvalid"
  | "mtuRange"
  | "maxSessionsRange"
  | "threadCountInvalid"
  | "tooManyIpv4NameServers"
  | "tooManyIpv6NameServers"
  | "tooManyWinsServers";

/** Lab verify: at most two IPv4 and three IPv6 name-servers, and two wins-servers. */
export const NAME_SERVER_LIMITS = { ipv4: 2, ipv6: 3, wins: 2 } as const;

/** Joins the served keywords a save-check message lists. */
const KEYWORD_SEPARATOR = ", ";

/** max-concurrent-sessions (`numeric --allow-range`): a number or a `start-end` pair inside the range. */
export function isSessionLimit(value: string): boolean {
  const parts = text(value).split("-");
  return parts.length <= 2 && parts.every((part) => part !== "" && inRange(part, L2TP_RANGES.maxConcurrentSessions));
}

/** Format checks read only the values the save adds or changes (see `changedValue`). */
export function generalProblem(
  current: L2TPConfigResponse,
  draft: L2TPGeneralDraft,
  threadCountKeywords: string[],
): SaveIssue<L2TPGeneralProblem> | null {
  const description = changedValue(current.description, draft.description);
  if (description && utf8Length(description) > DESCRIPTION_MAX) {
    return saveIssue("descriptionTooLong", { max: DESCRIPTION_MAX });
  }
  const outside = changedValue(current.outside_address, draft.outside_address);
  if (outside && !isIPv4Address(outside)) return saveIssue("outsideAddressInvalid", { value: outside });
  // Lab verify (the vpn ipsec dependent): IPsec settings need the outside address.
  if (current.ipsec_settings.configured && !text(draft.outside_address)) return saveIssue("outsideAddressRequired");
  const gateway = changedValue(current.gateway_address, draft.gateway_address);
  if (gateway && !isIPv4Address(gateway)) return saveIssue("gatewayAddressInvalid", { value: gateway });
  const nameServer = addedValues(current.name_servers, draft.name_servers).find((server) => !isIPAddress(server));
  if (nameServer) return saveIssue("nameServerInvalid", { value: nameServer });
  const winsServer = addedValues(current.wins_servers, draft.wins_servers).find((server) => !isIPv4Address(server));
  if (winsServer) return saveIssue("winsServerInvalid", { value: winsServer });
  const mtu = rangeIssue("mtuRange", changedValue(current.mtu, draft.mtu), L2TP_RANGES.mtu);
  if (mtu) return mtu;
  // The lab leaf also takes a `start-end` range (`numeric --allow-range`); a stored value is not rechecked.
  const sessions = changedValue(current.max_concurrent_sessions, draft.max_concurrent_sessions);
  if (sessions && !isSessionLimit(sessions)) {
    return saveIssue("maxSessionsRange", { ...L2TP_RANGES.maxConcurrentSessions });
  }
  const threads = changedValue(current.thread_count, draft.thread_count);
  if (threads && !threadCountKeywords.includes(threads) && !inRange(threads, L2TP_RANGES.threadCount)) {
    return saveIssue("threadCountInvalid", {
      keywords: threadCountKeywords.join(KEYWORD_SEPARATOR),
      ...L2TP_RANGES.threadCount,
    });
  }
  const servers = list(draft.name_servers);
  if (servers.filter((s) => !s.includes(":")).length > NAME_SERVER_LIMITS.ipv4) {
    return saveIssue("tooManyIpv4NameServers", { max: NAME_SERVER_LIMITS.ipv4 });
  }
  if (servers.filter((s) => s.includes(":")).length > NAME_SERVER_LIMITS.ipv6) {
    return saveIssue("tooManyIpv6NameServers", { max: NAME_SERVER_LIMITS.ipv6 });
  }
  if (list(draft.wins_servers).length > NAME_SERVER_LIMITS.wins) {
    return saveIssue("tooManyWinsServers", { max: NAME_SERVER_LIMITS.wins });
  }
  return null;
}

export function generalOps(current: L2TPConfigResponse, draft: L2TPGeneralDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_description", "delete_description", current.description, draft.description);
  leaf(ops, "set_outside_address", "delete_outside_address", current.outside_address, draft.outside_address);
  leaf(ops, "set_gateway_address", "delete_gateway_address", current.gateway_address, draft.gateway_address);
  multi(ops, "set_name_server", "delete_name_server", current.name_servers, draft.name_servers);
  multi(ops, "set_wins_server", "delete_wins_server", current.wins_servers, draft.wins_servers);
  leaf(ops, "set_mtu", "delete_mtu", current.mtu, draft.mtu);
  leaf(ops, "set_max_concurrent_sessions", "delete_max_concurrent_sessions",
    current.max_concurrent_sessions, draft.max_concurrent_sessions);
  leaf(ops, "set_thread_count", "delete_thread_count", current.thread_count, draft.thread_count);
  leaf(ops, "set_default_pool", "delete_default_pool", current.default_pool, draft.default_pool);
  leaf(ops, "set_default_ipv6_pool", "delete_default_ipv6_pool", current.default_ipv6_pool, draft.default_ipv6_pool);
  return ops;
}

// ============================================================================
// Authentication mode and protocols
// ============================================================================

export interface L2TPAuthDraft {
  /** Empty deletes the leaf, so the lab default (local) applies. */
  mode: string;
  protocols: string[];
}

export type L2TPAuthProblem = "localModeNeedsUser" | "localModeNeedsPool" | "radiusModeNeedsServer";

/**
 * Lab verify: local mode needs a local user, radius mode a server, and local or noauth mode a
 * client IPv4 or IPv6 pool. An unset mode is local. `poolCount` counts both pool kinds.
 */
export function authProblem(
  current: L2TPAuthentication,
  draft: L2TPAuthDraft,
  poolCount: number,
): SaveIssue<L2TPAuthProblem> | null {
  const mode = text(draft.mode) || "local";
  if (mode === "local" && current.local_users.length === 0) return saveIssue("localModeNeedsUser");
  if ((mode === "local" || mode === "noauth") && poolCount === 0) return saveIssue("localModeNeedsPool");
  if (mode === "radius" && current.radius.servers.length === 0) return saveIssue("radiusModeNeedsServer");
  return null;
}

export function authOps(current: L2TPAuthentication, draft: L2TPAuthDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_auth_mode", "delete_auth_mode", current.mode, draft.mode);
  multi(ops, "set_auth_protocols", "delete_auth_protocols", current.protocols, draft.protocols);
  return ops;
}

/** A page-level delete the lab verify would refuse, checked before the confirm sends it. */
export type L2TPDeleteSubject =
  | { kind: "localUser"; username: string }
  | { kind: "radiusServer"; address: string }
  | { kind: "ipPool"; name: string }
  | { kind: "ipv6Pool"; name: string };

export type L2TPDeleteProblem =
  | "localModeNeedsUser"
  | "radiusModeNeedsServer"
  | "localModeNeedsPool"
  | "poolIsDefault"
  | "poolIsNextPool";

/**
 * Lab verify (both labs): local mode (also unset) keeps at least one local user, radius mode one
 * server, local and noauth modes one IPv4 or IPv6 pool; an IPv4 pool named by `default-pool` or by
 * another pool's `next-pool` cannot go ("Pool ... not defined"). A default IPv6 pool may go.
 */
export function deleteProblem(
  config: L2TPConfigResponse,
  subject: L2TPDeleteSubject,
): SaveIssue<L2TPDeleteProblem> | null {
  const auth = config.authentication;
  const mode = text(auth.mode) || "local";
  const pools = config.client_ip_pools.length + config.client_ipv6_pools.length;
  switch (subject.kind) {
    case "localUser":
      return mode === "local" && auth.local_users.length <= 1 ? saveIssue("localModeNeedsUser") : null;
    case "radiusServer":
      return mode === "radius" && auth.radius.servers.length <= 1 ? saveIssue("radiusModeNeedsServer") : null;
    case "ipPool": {
      if (text(config.default_pool) === subject.name) return saveIssue("poolIsDefault", { name: subject.name });
      const parent = config.client_ip_pools.find(
        (pool) => pool.name !== subject.name && text(pool.next_pool) === subject.name,
      );
      if (parent) return saveIssue("poolIsNextPool", { name: subject.name, pool: parent.name });
      break;
    }
    case "ipv6Pool":
      break;
  }
  return (mode === "local" || mode === "noauth") && pools <= 1 ? saveIssue("localModeNeedsPool") : null;
}

// ============================================================================
// Local users
// ============================================================================

export interface L2TPLocalUserDraft {
  username: string;
  /** Blank keeps the stored password; the lab requires one, so it has no delete. */
  password: string;
  static_ip: string;
  rate_download: string;
  rate_upload: string;
  disabled: boolean;
}

export type L2TPLocalUserProblem =
  | "usernameRequired"
  | "userExists"
  | "passwordRequired"
  | "passwordIsMask"
  | "staticIpInvalid"
  | "rateDownloadRange"
  | "rateUploadRange"
  | "rateLimitBothDirections";

export function localUserProblem(
  current: L2TPLocalUser | null,
  draft: L2TPLocalUserDraft,
  configured: string[],
): SaveIssue<L2TPLocalUserProblem> | null {
  const username = text(draft.username);
  if (!username) return saveIssue("usernameRequired");
  if (!current && configured.includes(username)) return saveIssue("userExists", { username });
  if (typedMask(null, draft.password)) return saveIssue("passwordIsMask");
  if (!current?.password && !secret(draft.password)) return saveIssue("passwordRequired");
  const staticIp = changedValue(current?.static_ip, draft.static_ip);
  if (staticIp && !isIPv4Address(staticIp)) return saveIssue("staticIpInvalid", { value: staticIp });
  const rate = rangeIssue("rateDownloadRange", changedValue(current?.rate_limit.download, draft.rate_download),
    L2TP_RANGES.rateLimit)
    ?? rangeIssue("rateUploadRange", changedValue(current?.rate_limit.upload, draft.rate_upload), L2TP_RANGES.rateLimit);
  if (rate) return rate;
  // Lab verify: a rate limit needs both directions ("rate-limit configured for only one direction").
  if (!text(draft.rate_download) !== !text(draft.rate_upload)) return saveIssue("rateLimitBothDirections");
  return null;
}

/** Ops for one user; `current` null creates it. The item is the username. */
export function localUserOps(current: L2TPLocalUser | null, draft: L2TPLocalUserDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!current) ops.push({ op: "create_local_user" });
  const password = secret(draft.password);
  if (password) ops.push({ op: "set_local_user_password", value: password });
  leaf(ops, "set_local_user_static_ip", "delete_local_user_static_ip", current?.static_ip, draft.static_ip);
  const download = text(draft.rate_download);
  const upload = text(draft.rate_upload);
  const hadRate = !!text(current?.rate_limit.download) || !!text(current?.rate_limit.upload);
  if (!download && !upload) {
    // A rate limit with one direction fails verify, so both directions go at once.
    if (hadRate) ops.push({ op: "delete_local_user_rate_limit" });
  } else {
    // Both directions are set here (the save check refuses one alone): a changed one is set.
    if (download !== text(current?.rate_limit.download)) {
      ops.push({ op: "set_local_user_rate_limit_download", value: download });
    }
    if (upload !== text(current?.rate_limit.upload)) {
      ops.push({ op: "set_local_user_rate_limit_upload", value: upload });
    }
  }
  flag(ops, "set_local_user_disable", "delete_local_user_disable", !!current?.disabled, draft.disabled);
  return ops;
}

// ============================================================================
// RADIUS servers
// ============================================================================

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
  | "addressExists"
  | "addressInvalid"
  | "keyRequired"
  | "keyIsMask"
  | "keyInvalid"
  | "portRange"
  | "acctPortRange"
  | "priorityRange"
  | "failTimeRange";

export function radiusServerProblem(
  current: L2TPRadiusServer | null,
  draft: L2TPRadiusServerDraft,
  configured: string[],
): SaveIssue<L2TPRadiusServerProblem> | null {
  const address = text(draft.address);
  if (!address) return saveIssue("addressRequired");
  if (!current && configured.includes(address)) return saveIssue("addressExists", { address });
  // The address names an existing server and is not editable, so only Add checks its format
  // (an IPv4 address carries no `|`, which separates the op's value parameters).
  if (!current && !isIPv4Address(address)) return saveIssue("addressInvalid", { address });
  if (typedMask(null, draft.key)) return saveIssue("keyIsMask");
  if (!current?.key && !secret(draft.key)) return saveIssue("keyRequired");
  const key = secret(draft.key);
  if (key && !RADIUS_KEY.test(key)) return saveIssue("keyInvalid", { max: RADIUS_KEY_MAX });
  return rangeIssue("portRange", draft.port, L2TP_RANGES.port)
    ?? rangeIssue("acctPortRange", draft.acct_port, L2TP_RANGES.port)
    ?? rangeIssue("priorityRange", draft.priority, L2TP_RANGES.radiusPriority)
    ?? rangeIssue("failTimeRange", draft.fail_time, L2TP_RANGES.radiusFailTime);
}

/**
 * Ops for one server; `current` null creates it. The item is the `l2tp`
 * placeholder: each op names the server first in its value.
 */
export function radiusServerOps(current: L2TPRadiusServer | null, draft: L2TPRadiusServerDraft): BatchOperation[] {
  const address = current ? current.address : text(draft.address);
  const inner: BatchOperation[] = [];
  const key = secret(draft.key);
  if (key) inner.push({ op: "set_radius_server_key", value: key });
  leaf(inner, "set_radius_server_port", "delete_radius_server_port", current?.port, draft.port);
  leaf(inner, "set_radius_server_acct_port", "delete_radius_server_acct_port", current?.acct_port, draft.acct_port);
  leaf(inner, "set_radius_server_priority", "delete_radius_server_priority", current?.priority, draft.priority);
  leaf(inner, "set_radius_server_fail_time", "delete_radius_server_fail_time", current?.fail_time, draft.fail_time);
  flag(inner, "set_radius_server_disable", "delete_radius_server_disable", !!current?.disabled, draft.disabled);
  flag(inner, "set_radius_server_backup", "delete_radius_server_backup", !!current?.backup, draft.backup);
  flag(inner, "set_radius_server_disable_accounting", "delete_radius_server_disable_accounting",
    !!current?.disable_accounting, draft.disable_accounting);
  const ops: BatchOperation[] = current ? [] : [{ op: "create_radius_server", value: address }];
  for (const { op, value } of inner) {
    ops.push({ op, value: value ? `${address}|${value}` : address });
  }
  return ops;
}

// ============================================================================
// RADIUS global settings
// ============================================================================

export interface L2TPRadiusSettingsDraft {
  source_address: string;
  timeout: string;
  max_try: string;
  nas_identifier: string;
  nas_ip_address: string;
  preallocate_vif: boolean;
  accounting_interim_interval: string;
  acct_interim_jitter: string;
  acct_timeout: string;
  dae_server: string;
  dae_port: string;
  /** Loaded as the mask when stored: the mask keeps it, new text sets it. */
  dae_key: string;
  rate_limit_enable: boolean;
  rate_limit_attribute: string;
  rate_limit_vendor: string;
  rate_limit_multiplier: string;
}

export type L2TPRadiusSettingsProblem =
  | "sourceAddressInvalid"
  | "nasIpAddressInvalid"
  | "daeServerInvalid"
  | "timeoutRange"
  | "maxTryRange"
  | "interimIntervalRange"
  | "interimJitterRange"
  | "acctTimeoutRange"
  | "daePortRange"
  | "daeNeedsServer"
  | "keyIsMask"
  | "daeKeyRequired"
  | "multiplierRange";

export function radiusSettingsProblem(
  current: L2TPRadiusSettings,
  draft: L2TPRadiusSettingsDraft,
): SaveIssue<L2TPRadiusSettingsProblem> | null {
  const source = changedValue(current.source_address, draft.source_address);
  if (source && !isIPv4Address(source)) return saveIssue("sourceAddressInvalid", { value: source });
  const nasIp = changedValue(current.nas_ip_address, draft.nas_ip_address);
  if (nasIp && !isIPv4Address(nasIp)) return saveIssue("nasIpAddressInvalid", { value: nasIp });
  const ranged = rangeIssue("timeoutRange", draft.timeout, L2TP_RANGES.radiusTimeout)
    ?? rangeIssue("maxTryRange", draft.max_try, L2TP_RANGES.radiusMaxTry)
    ?? rangeIssue("interimIntervalRange", draft.accounting_interim_interval, L2TP_RANGES.radiusAcctInterimInterval)
    ?? rangeIssue("interimJitterRange", draft.acct_interim_jitter, L2TP_RANGES.radiusAcctInterimJitter)
    ?? rangeIssue("acctTimeoutRange", draft.acct_timeout, L2TP_RANGES.radiusAcctTimeout);
  if (ranged) return ranged;
  const dae = current.dynamic_author;
  if (text(draft.dae_server)) {
    const daeServer = changedValue(dae.server, draft.dae_server);
    if (daeServer && !isIPv4Address(daeServer)) return saveIssue("daeServerInvalid", { value: daeServer });
    const port = rangeIssue("daePortRange", draft.dae_port, L2TP_RANGES.port);
    if (port) return port;
    if (typedMask(dae.key, draft.dae_key)) return saveIssue("keyIsMask");
    // Lab verify: a DAE server needs a key, so a cleared key beside a server is refused.
    if (!secret(draft.dae_key)) return saveIssue("daeKeyRequired");
  } else if (!text(dae.server)) {
    // A port or key stored without a server can only be kept or cleared here. (Clearing a stored
    // server deletes the whole dynamic-author node, so what is typed beside it is not sent.)
    const portChanged = !!changedValue(dae.port, draft.dae_port);
    const keyTyped = !!secret(draft.dae_key) && !(dae.key && draft.dae_key === MASKED_SECRET);
    if (portChanged || keyTyped) return saveIssue("daeNeedsServer");
  }
  const multiplier = text(draft.rate_limit_multiplier);
  if (multiplier && !decimalInRange(multiplier, L2TP_RANGES.radiusRateLimitMultiplier)) {
    return saveIssue("multiplierRange", { ...L2TP_RANGES.radiusRateLimitMultiplier });
  }
  return null;
}

export function radiusSettingsOps(current: L2TPRadiusSettings, draft: L2TPRadiusSettingsDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_radius_source_address", "delete_radius_source_address", current.source_address, draft.source_address);
  leaf(ops, "set_radius_timeout", "delete_radius_timeout", current.timeout, draft.timeout);
  leaf(ops, "set_radius_max_try", "delete_radius_max_try", current.max_try, draft.max_try);
  leaf(ops, "set_radius_nas_identifier", "delete_radius_nas_identifier", current.nas_identifier, draft.nas_identifier);
  leaf(ops, "set_radius_nas_ip_address", "delete_radius_nas_ip_address", current.nas_ip_address, draft.nas_ip_address);
  flag(ops, "set_radius_preallocate_vif", "delete_radius_preallocate_vif", current.preallocate_vif, draft.preallocate_vif);
  leaf(ops, "set_radius_accounting_interim_interval", "delete_radius_accounting_interim_interval",
    current.accounting_interim_interval, draft.accounting_interim_interval);
  leaf(ops, "set_radius_acct_interim_jitter", "delete_radius_acct_interim_jitter",
    current.acct_interim_jitter, draft.acct_interim_jitter);
  leaf(ops, "set_radius_acct_timeout", "delete_radius_acct_timeout", current.acct_timeout, draft.acct_timeout);

  // Lab: deleting the dynamic-author leaves leaves a bare `dynamic-author {}`, so the node goes
  // whole when the server is cleared or nothing is left; the server and key never go alone.
  const dae = current.dynamic_author;
  if (text(draft.dae_server)) {
    if (text(draft.dae_server) !== text(dae.server)) {
      ops.push({ op: "set_radius_dae_server", value: text(draft.dae_server) });
    }
    leaf(ops, "set_radius_dae_port", "delete_radius_dae_port", dae.port, draft.dae_port);
    // The key is required beside a server (see the save check): the mask keeps it, new text sets it.
    const key = secret(draft.dae_key);
    if (key && !(dae.key && draft.dae_key === MASKED_SECRET)) ops.push({ op: "set_radius_dae_key", value: key });
  } else if (text(dae.server)) {
    ops.push({ op: "delete_radius_dae" });
  } else if (text(dae.port) || dae.key) {
    // A port or key stored without a server keeps its field enabled: an untouched one is left
    // alone, a cleared one is deleted.
    const keepPort = !!text(dae.port) && !!text(draft.dae_port);
    const keepKey = keepsSecret(dae.key, draft.dae_key);
    if (!keepPort && !keepKey) {
      ops.push({ op: "delete_radius_dae" });
    } else if (dae.key && !keepKey) {
      // The key has no delete of its own here: drop the node and put the kept port back.
      ops.push({ op: "delete_radius_dae" }, { op: "set_radius_dae_port", value: text(dae.port) });
    } else if (text(dae.port) && !keepPort) {
      ops.push({ op: "delete_radius_dae_port" });
    }
  }

  const rl = current.rate_limit;
  const rlBefore = rl.enable || !!text(rl.attribute) || !!text(rl.vendor) || !!text(rl.multiplier);
  const rlAfter = draft.rate_limit_enable || !!text(draft.rate_limit_attribute)
    || !!text(draft.rate_limit_vendor) || !!text(draft.rate_limit_multiplier);
  if (rlBefore && !rlAfter) {
    // Everything cleared: drop the node instead of leaving `rate-limit {}`.
    ops.push({ op: "delete_radius_rate_limit" });
  } else {
    flag(ops, "set_radius_rate_limit_enable", "delete_radius_rate_limit_enable", rl.enable, draft.rate_limit_enable);
    leaf(ops, "set_radius_rate_limit_attribute", "delete_radius_rate_limit_attribute", rl.attribute, draft.rate_limit_attribute);
    leaf(ops, "set_radius_rate_limit_vendor", "delete_radius_rate_limit_vendor", rl.vendor, draft.rate_limit_vendor);
    leaf(ops, "set_radius_rate_limit_multiplier", "delete_radius_rate_limit_multiplier",
      rl.multiplier, draft.rate_limit_multiplier);
  }
  return ops;
}

// ============================================================================
// IPsec settings
// ============================================================================

export interface L2TPIPSecDraft {
  /** Required while any other IPsec leaf is set; a draft with nothing set removes the section. */
  mode: string;
  /** Required in PSK mode: loads blank, and blank keeps a stored one. */
  psk: string;
  ca_certificates: string[];
  certificate: string;
  /** Optional, loaded as the mask when stored. */
  passphrase: string;
  ike_group: string;
  esp_group: string;
  ike_lifetime: string;
  lifetime: string;
}

export type L2TPIPSecProblem =
  | "modeRequired"
  | "outsideAddressRequired"
  | "pskRequired"
  | "secretIsMask"
  | "caRequired"
  | "certificateRequired"
  | "passphraseIsMask"
  | "ikeLifetimeRange"
  | "lifetimeRange";

/**
 * Whether the draft leaves any `ipsec-settings` leaf set (the section then exists). The
 * authentication fields count only under their own mode, where the dialog shows them.
 */
function ipsecDraftSet(draft: L2TPIPSecDraft): boolean {
  return !!text(draft.mode)
    || [draft.ike_group, draft.esp_group, draft.ike_lifetime, draft.lifetime].some((v) => !!text(v));
}

/**
 * Lab verify (the `vpn ipsec` dependent): any IPsec leaf needs the mode and the
 * outside address; PSK mode needs the secret; x509 needs a certificate and a CA.
 */
export function ipsecProblem(
  current: L2TPIPSecSettings,
  draft: L2TPIPSecDraft,
  outsideAddress: string | null | undefined,
): SaveIssue<L2TPIPSecProblem> | null {
  if (!ipsecDraftSet(draft)) return null;
  const mode = text(draft.mode);
  if (!mode) return saveIssue("modeRequired");
  if (!text(outsideAddress)) return saveIssue("outsideAddressRequired");
  const auth = current.authentication;
  if (mode === IPSEC_PSK) {
    if (typedMask(null, draft.psk)) return saveIssue("secretIsMask");
    if (!auth.pre_shared_secret && !secret(draft.psk)) return saveIssue("pskRequired");
  } else if (mode === IPSEC_X509) {
    if (list(draft.ca_certificates).length === 0) return saveIssue("caRequired");
    if (!text(draft.certificate)) return saveIssue("certificateRequired");
    if (typedMask(auth.x509.passphrase, draft.passphrase)) return saveIssue("passphraseIsMask");
  }
  return rangeIssue("ikeLifetimeRange", draft.ike_lifetime, L2TP_RANGES.ipsecLifetime)
    ?? rangeIssue("lifetimeRange", draft.lifetime, L2TP_RANGES.ipsecLifetime);
}

/**
 * One IPsec save. A mode switch drops the other mode's leaves in the same batch
 * (x509 to PSK deletes the x509 node, PSK to x509 the secret), so the mode, the
 * certificate and the CA node are never deleted alone. A draft with nothing
 * left removes the section.
 */
export function ipsecOps(current: L2TPIPSecSettings, draft: L2TPIPSecDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!ipsecDraftSet(draft)) {
    if (current.configured) ops.push({ op: "delete_ipsec_settings" });
    return ops;
  }
  const auth = current.authentication;
  const before = text(auth.mode);
  const mode = text(draft.mode);
  if (mode !== before) ops.push({ op: "set_ipsec_auth_mode", value: mode });
  // The other mode's leaves go whatever mode was stored: the dialog shows only the target mode's
  // fields, so a leaf left from a third state (no mode, or both) could never be cleared.
  if (mode === IPSEC_PSK) {
    const psk = secret(draft.psk);
    if (psk) ops.push({ op: "set_ipsec_psk", value: psk });
    const x509 = auth.x509;
    const storedX509 = x509.ca_certificates.length > 0 || !!text(x509.certificate) || !!x509.passphrase;
    if (storedX509) ops.push({ op: "delete_ipsec_x509" });
  } else if (mode === IPSEC_X509) {
    if (auth.pre_shared_secret) ops.push({ op: "delete_ipsec_psk" });
    multi(ops, "set_ipsec_x509_ca_certificate", "delete_ipsec_x509_ca_certificate_value",
      auth.x509.ca_certificates, draft.ca_certificates);
    if (text(draft.certificate) !== text(auth.x509.certificate)) {
      ops.push({ op: "set_ipsec_x509_certificate", value: text(draft.certificate) });
    }
    optionalSecret(ops, "set_ipsec_x509_passphrase", "delete_ipsec_x509_passphrase",
      auth.x509.passphrase, draft.passphrase);
  }
  leaf(ops, "set_ipsec_ike_group", "delete_ipsec_ike_group", current.ike_group, draft.ike_group);
  leaf(ops, "set_ipsec_esp_group", "delete_ipsec_esp_group", current.esp_group, draft.esp_group);
  leaf(ops, "set_ipsec_ike_lifetime", "delete_ipsec_ike_lifetime", current.ike_lifetime, draft.ike_lifetime);
  leaf(ops, "set_ipsec_lifetime", "delete_ipsec_lifetime", current.lifetime, draft.lifetime);
  return ops;
}

// ============================================================================
// Client IPv4 pools
// ============================================================================

export interface L2TPIPPoolDraft {
  name: string;
  ranges: string[];
  next_pool: string;
}

export type L2TPIPPoolProblem =
  | "poolNameRequired"
  | "poolExists"
  | "poolNameInvalid"
  | "rangeInvalid"
  | "nextPoolLoop"
  | "nextPoolWithoutRange";

/** Separates the pool names of a next-pool loop in its message. */
const POOL_CHAIN_SEPARATOR = " → ";

/**
 * The next-pool chain from `start` that comes back to `name`, as the pool names in order
 * (`name`, `start`, ..., `name`), or null. A loop among the other pools that never reaches `name`
 * is not this pool's to report.
 */
function nextPoolLoop(name: string, start: string, pools: L2TPClientIPPool[]): string[] | null {
  const next = new Map(pools.map((pool) => [pool.name, text(pool.next_pool)]));
  const chain = [name];
  let at = start;
  while (at) {
    chain.push(at);
    if (at === name) return chain;
    if (chain.indexOf(at) !== chain.length - 1) return null;
    at = next.get(at) ?? "";
  }
  return null;
}

/** `pools` is every configured IPv4 pool (the edited one included): Add rejects their names. */
export function ipPoolProblem(
  current: L2TPClientIPPool | null,
  draft: L2TPIPPoolDraft,
  pools: L2TPClientIPPool[],
): SaveIssue<L2TPIPPoolProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("poolNameRequired");
  if (!current && pools.some((pool) => pool.name === name)) return saveIssue("poolExists", { name });
  if (!current && !POOL_NAME.test(name)) return saveIssue("poolNameInvalid", { name });
  const range = addedValues(current?.ranges, draft.ranges).find((value) => !isPoolRange(value));
  if (range) return saveIssue("rangeInvalid", { value: range });
  // Lab verify: a next-pool chain that comes back to this pool (itself included) is a circular reference.
  const loop = nextPoolLoop(name, text(draft.next_pool), pools);
  if (loop) return saveIssue("nextPoolLoop", { pools: loop.join(POOL_CHAIN_SEPARATOR) });
  // Lab verify: a pool with next-pool must contain a range.
  if (text(draft.next_pool) && list(draft.ranges).length === 0) return saveIssue("nextPoolWithoutRange");
  return null;
}

/** Ops for one pool; `current` null creates it. The item is the pool name. */
export function ipPoolOps(current: L2TPClientIPPool | null, draft: L2TPIPPoolDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!current) ops.push({ op: "create_client_ip_pool" });
  multi(ops, "set_client_ip_pool_range", "delete_client_ip_pool_range_value", current?.ranges, draft.ranges,
    "delete_client_ip_pool_range");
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
  | "poolNameInvalid"
  | "prefixRequired"
  | "prefixInvalid"
  | "duplicatePrefix"
  | "maskRange"
  | "delegateWithoutPrefix"
  | "delegatePrefixRequired"
  | "delegatePrefixInvalid"
  | "delegationPrefixRange"
  | "duplicateDelegate";

/** A row the user added and never filled is dropped; any other row counts. */
function filled(a: string, b: string): boolean {
  return !!text(a) || !!text(b);
}

export function ipv6PoolProblem(
  current: L2TPClientIPv6Pool | null,
  draft: L2TPIPv6PoolDraft,
  configured: string[],
): SaveIssue<L2TPIPv6PoolProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("poolNameRequired");
  if (!current && configured.includes(name)) return saveIssue("poolExists", { name });
  if (!current && !POOL_NAME.test(name)) return saveIssue("poolNameInvalid", { name });
  const prefixes = draft.prefixes.filter((row) => filled(row.prefix, row.mask));
  if (prefixes.some((row) => !text(row.prefix))) return saveIssue("prefixRequired");
  // `isIPv6Prefix` also refuses the `|` that separates the op's value parameters; a kept stored
  // prefix passed the lab, so it carries none either.
  const storedPrefixes = (current?.prefixes ?? []).map((row) => text(row.prefix));
  const badPrefix = prefixes.map((row) => text(row.prefix))
    .find((prefix) => !storedPrefixes.includes(prefix) && !isIPv6Prefix(prefix));
  if (badPrefix) return saveIssue("prefixInvalid", { prefix: badPrefix });
  const duplicatePrefix = firstDuplicate(prefixes.map((row) => text(row.prefix)));
  if (duplicatePrefix) return saveIssue("duplicatePrefix", { prefix: duplicatePrefix });
  for (const row of prefixes) {
    const bad = rangeIssue("maskRange", row.mask, L2TP_RANGES.ipv6PrefixMask, { prefix: text(row.prefix) });
    if (bad) return bad;
  }
  const delegates = draft.delegates.filter((row) => filled(row.prefix, row.delegation_prefix));
  // Lab verify: a delegate needs at least one prefix in the same pool.
  if (delegates.length > 0 && prefixes.length === 0) return saveIssue("delegateWithoutPrefix");
  if (delegates.some((row) => !text(row.prefix))) return saveIssue("delegatePrefixRequired");
  const storedDelegates = (current?.delegates ?? []).map((row) => text(row.prefix));
  const badDelegate = delegates.map((row) => text(row.prefix))
    .find((prefix) => !storedDelegates.includes(prefix) && !isIPv6Prefix(prefix));
  if (badDelegate) return saveIssue("delegatePrefixInvalid", { prefix: badDelegate });
  for (const row of delegates) {
    const bad = rangeIssue("delegationPrefixRange", row.delegation_prefix, L2TP_RANGES.ipv6DelegationPrefix,
      { prefix: text(row.prefix) });
    if (bad) return bad;
  }
  const duplicateDelegate = firstDuplicate(delegates.map((row) => text(row.prefix)));
  if (duplicateDelegate) return saveIssue("duplicateDelegate", { prefix: duplicateDelegate });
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

// ============================================================================
// PPP options
// ============================================================================

export interface L2TPPppOptionsDraft {
  ipv4: string;
  ipv6: string;
  mppe: string;
  disable_ccp: boolean;
  interface_cache: string;
  min_mtu: string;
  mru: string;
  lcp_echo_failure: string;
  lcp_echo_interval: string;
  lcp_echo_timeout: string;
  ipv6_interface_id: string;
  ipv6_peer_interface_id: string;
  /** 1.5 only. Loaded as the mask when stored. */
  ipv6_peer_interface_id_secret: string;
  ipv6_accept_peer_interface_id: boolean;
}

export type L2TPPppOptionsProblem =
  | "minMtuRange"
  | "mruRange"
  | "interfaceCacheRange"
  | "lcpEchoFailureMin"
  | "lcpEchoIntervalMin"
  | "lcpEchoTimeoutMin"
  | "interfaceIdInvalid"
  | "peerInterfaceIdInvalid"
  | "peerSecretRequired"
  | "secretIsMask"
  | "peerSecretInvalid";

/** An interface id: one of the leaf's keywords or four colon-separated digit groups. */
function isInterfaceId(value: string, keywords: readonly string[]): boolean {
  return keywords.includes(value) || INTERFACE_ID.test(value);
}

/** 16-128 printable ASCII characters without whitespace (lab `[!-~]{16,128}`). */
function validPeerSecret(value: string): boolean {
  const { min, max } = L2TP_RANGES.peerInterfaceIdSecret;
  return value.length >= min && value.length <= max && /^[\x21-\x7e]+$/.test(value);
}

/** The keywords the two interface-id leaves take besides the digit groups (served capabilities). */
export interface L2TPInterfaceIdKeywords {
  interfaceId: string[];
  peerInterfaceId: string[];
}

export function pppOptionsProblem(
  current: L2TPPPPOptions,
  draft: L2TPPppOptionsDraft,
  secretSupported: boolean,
  keywords: L2TPInterfaceIdKeywords,
): SaveIssue<L2TPPppOptionsProblem> | null {
  const bounded = rangeIssue("minMtuRange", draft.min_mtu, L2TP_RANGES.pppMinMtu)
    ?? rangeIssue("mruRange", draft.mru, L2TP_RANGES.pppMru)
    ?? rangeIssue("interfaceCacheRange", draft.interface_cache, L2TP_RANGES.interfaceCache)
    ?? minimumIssue("lcpEchoFailureMin", draft.lcp_echo_failure, L2TP_MINIMUMS.lcpEcho)
    ?? minimumIssue("lcpEchoIntervalMin", draft.lcp_echo_interval, L2TP_MINIMUMS.lcpEcho)
    ?? minimumIssue("lcpEchoTimeoutMin", draft.lcp_echo_timeout, L2TP_MINIMUMS.lcpEcho);
  if (bounded) return bounded;
  const interfaceId = changedValue(current.ipv6_interface_id, draft.ipv6_interface_id);
  if (interfaceId && !isInterfaceId(interfaceId, keywords.interfaceId)) {
    return saveIssue("interfaceIdInvalid", { value: interfaceId, keywords: keywords.interfaceId.join(KEYWORD_SEPARATOR) });
  }
  const peerId = changedValue(current.ipv6_peer_interface_id, draft.ipv6_peer_interface_id);
  if (peerId && !isInterfaceId(peerId, keywords.peerInterfaceId)) {
    return saveIssue("peerInterfaceIdInvalid", {
      value: peerId,
      keywords: keywords.peerInterfaceId.join(KEYWORD_SEPARATOR),
    });
  }
  if (!secretSupported || text(draft.ipv6_peer_interface_id) !== CALLING_SID) return null;
  const stored = current.ipv6_peer_interface_id_secret;
  const value = draft.ipv6_peer_interface_id_secret;
  if (typedMask(stored, value)) return saveIssue("secretIsMask");
  if (stored && value === MASKED_SECRET) return null;
  // Lab verify (1.5): calling-sid needs the secret.
  if (!value) return saveIssue("peerSecretRequired");
  if (!validPeerSecret(value)) return saveIssue("peerSecretInvalid", { ...L2TP_RANGES.peerInterfaceIdSecret });
  return null;
}

/** Whether any leaf the screen manages is set (the node then exists). */
function pppOptionsSet(o: {
  ipv4?: string | null; ipv6?: string | null; mppe?: string | null; disable_ccp: boolean;
  interface_cache?: string | null; min_mtu?: string | null; mru?: string | null;
  lcp_echo_failure?: string | null; lcp_echo_interval?: string | null; lcp_echo_timeout?: string | null;
  ipv6_interface_id?: string | null; ipv6_peer_interface_id?: string | null;
  ipv6_peer_interface_id_secret?: string | null; ipv6_accept_peer_interface_id: boolean;
}): boolean {
  return o.disable_ccp || o.ipv6_accept_peer_interface_id || [
    o.ipv4, o.ipv6, o.mppe, o.interface_cache, o.min_mtu, o.mru, o.lcp_echo_failure, o.lcp_echo_interval,
    o.lcp_echo_timeout, o.ipv6_interface_id, o.ipv6_peer_interface_id, o.ipv6_peer_interface_id_secret,
  ].some((v) => !!text(v));
}

export function pppOptionsOps(
  current: L2TPPPPOptions,
  draft: L2TPPppOptionsDraft,
  secretSupported: boolean,
): BatchOperation[] {
  const ops: BatchOperation[] = [];
  // Lab verify (1.5) needs the secret only for calling-sid and does not forbid it otherwise. The
  // screen edits it only on calling-sid: leaving calling-sid deletes it; any other stored secret
  // is left alone, so it stays in the node after the save.
  const storedSecret = current.ipv6_peer_interface_id_secret;
  const onCallingSid = secretSupported && text(draft.ipv6_peer_interface_id) === CALLING_SID;
  const leavesCallingSid = secretSupported && !onCallingSid && text(current.ipv6_peer_interface_id) === CALLING_SID;
  const secretAfter = onCallingSid ? draft.ipv6_peer_interface_id_secret : leavesCallingSid ? "" : storedSecret;
  // The secret is hidden off calling-sid: a save that clears every leaf the screen shows would
  // leave a node only the secret holds, which the screen cannot clear, so the node goes too.
  const shownBefore = pppOptionsSet({ ...current, ipv6_peer_interface_id_secret: "" });
  const shownAfter = pppOptionsSet({ ...draft, ipv6_peer_interface_id_secret: onCallingSid ? secretAfter : "" });
  const clearsShown = shownBefore && !shownAfter;
  if (clearsShown || (pppOptionsSet(current) && !pppOptionsSet({ ...draft, ipv6_peer_interface_id_secret: secretAfter }))) {
    // Everything cleared: drop the node instead of leaving a bare `ppp-options`.
    ops.push({ op: "delete_ppp_options" });
    return ops;
  }
  leaf(ops, "set_ppp_ipv4", "delete_ppp_ipv4", current.ipv4, draft.ipv4);
  leaf(ops, "set_ppp_ipv6", "delete_ppp_ipv6", current.ipv6, draft.ipv6);
  leaf(ops, "set_ppp_mppe", "delete_ppp_mppe", current.mppe, draft.mppe);
  flag(ops, "set_ppp_disable_ccp", "delete_ppp_disable_ccp", current.disable_ccp, draft.disable_ccp);
  leaf(ops, "set_ppp_interface_cache", "delete_ppp_interface_cache", current.interface_cache, draft.interface_cache);
  leaf(ops, "set_ppp_min_mtu", "delete_ppp_min_mtu", current.min_mtu, draft.min_mtu);
  leaf(ops, "set_ppp_mru", "delete_ppp_mru", current.mru, draft.mru);
  leaf(ops, "set_ppp_lcp_echo_failure", "delete_ppp_lcp_echo_failure", current.lcp_echo_failure, draft.lcp_echo_failure);
  leaf(ops, "set_ppp_lcp_echo_interval", "delete_ppp_lcp_echo_interval",
    current.lcp_echo_interval, draft.lcp_echo_interval);
  leaf(ops, "set_ppp_lcp_echo_timeout", "delete_ppp_lcp_echo_timeout", current.lcp_echo_timeout, draft.lcp_echo_timeout);
  leaf(ops, "set_ppp_ipv6_interface_id", "delete_ppp_ipv6_interface_id",
    current.ipv6_interface_id, draft.ipv6_interface_id);
  leaf(ops, "set_ppp_ipv6_peer_interface_id", "delete_ppp_ipv6_peer_interface_id",
    current.ipv6_peer_interface_id, draft.ipv6_peer_interface_id);
  if (onCallingSid) {
    optionalSecret(ops, "set_ppp_ipv6_peer_interface_id_secret", "delete_ppp_ipv6_peer_interface_id_secret",
      storedSecret, draft.ipv6_peer_interface_id_secret);
  } else if (leavesCallingSid && storedSecret) {
    ops.push({ op: "delete_ppp_ipv6_peer_interface_id_secret" });
  }
  flag(ops, "set_ppp_ipv6_accept_peer_interface_id", "delete_ppp_ipv6_accept_peer_interface_id",
    current.ipv6_accept_peer_interface_id, draft.ipv6_accept_peer_interface_id);
  return ops;
}

// ============================================================================
// Advanced settings (LNS, log, limits, shaper, snmp, extended-scripts)
// ============================================================================

export interface L2TPAdvancedDraft {
  lns_host_name: string;
  /** Optional, loaded as the mask when stored. */
  lns_shared_secret: string;
  log_level: string;
  limits_enabled: boolean;
  limits_burst: string;
  limits_connection_limit: string;
  limits_timeout: string;
  shaper_enabled: boolean;
  shaper_fwmark: string;
  snmp_enabled: boolean;
  snmp_master_agent: boolean;
  scripts_enabled: boolean;
  scripts_on_change: string;
  scripts_on_down: string;
  scripts_on_pre_up: string;
  scripts_on_up: string;
}

export type L2TPAdvancedProblem =
  | "hostNameInvalid"
  | "secretIsMask"
  | "connectionLimitFormat"
  | "fwmarkRange";

export function advancedProblem(
  current: L2TPConfigResponse,
  draft: L2TPAdvancedDraft,
): SaveIssue<L2TPAdvancedProblem> | null {
  const hostName = changedValue(current.lns.host_name, draft.lns_host_name);
  if (hostName && !LNS_HOST_NAME.test(hostName)) return saveIssue("hostNameInvalid", { value: hostName });
  if (typedMask(current.lns.shared_secret, draft.lns_shared_secret)) return saveIssue("secretIsMask");
  // Burst and timeout have no lab validator; the connection limit is a rate.
  const connectionLimit = changedValue(current.limits.connection_limit, draft.limits_connection_limit);
  if (draft.limits_enabled && connectionLimit && !CONNECTION_LIMIT_PATTERN.test(connectionLimit)) {
    return saveIssue("connectionLimitFormat", { value: connectionLimit });
  }
  if (draft.shaper_enabled) {
    const fwmark = rangeIssue("fwmarkRange", draft.shaper_fwmark, L2TP_RANGES.shaperFwmark);
    if (fwmark) return fwmark;
  }
  return null;
}

export function advancedOps(current: L2TPConfigResponse, draft: L2TPAdvancedDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];

  const lns = current.lns;
  const lnsBefore = !!text(lns.host_name) || !!lns.shared_secret;
  const lnsAfter = !!text(draft.lns_host_name) || keepsSecret(lns.shared_secret, draft.lns_shared_secret);
  if (lnsBefore && !lnsAfter) {
    // Both cleared: drop the node instead of leaving `lns {}`.
    ops.push({ op: "delete_lns" });
  } else {
    leaf(ops, "set_lns_host_name", "delete_lns_host_name", lns.host_name, draft.lns_host_name);
    optionalSecret(ops, "set_lns_shared_secret", "delete_lns_shared_secret", lns.shared_secret, draft.lns_shared_secret);
  }

  // `log` holds only the level, so a cleared level deletes `log` (delete_log_level).
  leaf(ops, "set_log_level", "delete_log_level", current.log.level, draft.log_level);

  const limits = current.limits;
  section(ops, "set_limits", "delete_limits", limits.enabled, draft.limits_enabled, () => {
    const children: BatchOperation[] = [];
    leaf(children, "set_limits_burst", "delete_limits_burst", limits.burst, draft.limits_burst);
    leaf(children, "set_limits_connection_limit", "delete_limits_connection_limit",
      limits.connection_limit, draft.limits_connection_limit);
    leaf(children, "set_limits_timeout", "delete_limits_timeout", limits.timeout, draft.limits_timeout);
    return children;
  });

  const shaper = current.shaper;
  section(ops, "set_shaper", "delete_shaper", shaper.enabled, draft.shaper_enabled, () => {
    const children: BatchOperation[] = [];
    leaf(children, "set_shaper_fwmark", "delete_shaper_fwmark", shaper.fwmark, draft.shaper_fwmark);
    return children;
  });

  const snmp = current.snmp;
  section(ops, "set_snmp", "delete_snmp", snmp.enabled, draft.snmp_enabled, () => {
    const children: BatchOperation[] = [];
    flag(children, "set_snmp_master_agent", "delete_snmp_master_agent", snmp.master_agent, draft.snmp_master_agent);
    return children;
  });

  const scripts = current.extended_scripts;
  section(ops, "set_extended_scripts", "delete_extended_scripts", scripts.enabled, draft.scripts_enabled, () => {
    const children: BatchOperation[] = [];
    leaf(children, "set_extended_scripts_on_change", "delete_extended_scripts_on_change",
      scripts.on_change, draft.scripts_on_change);
    leaf(children, "set_extended_scripts_on_down", "delete_extended_scripts_on_down", scripts.on_down, draft.scripts_on_down);
    leaf(children, "set_extended_scripts_on_pre_up", "delete_extended_scripts_on_pre_up",
      scripts.on_pre_up, draft.scripts_on_pre_up);
    leaf(children, "set_extended_scripts_on_up", "delete_extended_scripts_on_up", scripts.on_up, draft.scripts_on_up);
    return children;
  });
  return ops;
}
