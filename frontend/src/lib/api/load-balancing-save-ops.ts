import type {
  BatchOperation,
  LBBackend,
  LBBackendRule,
  LBCapabilities,
  LBHeaders,
  LBLogging,
  LBReverseProxy,
  LBServer,
  LBService,
  LBServiceRule,
} from "./load-balancing";
import { firstFreeName } from "../free-name";
import {
  addedValues,
  changedValue,
  flag,
  leaf,
  multi,
  op,
  rawLeaf,
  rawList,
  rawText,
  requiredLeaf,
  text,
  textList,
  whileShown,
  wholeLeaf,
  type Target,
} from "../save-ops";
import { changedNumberIssue, firstIssue, firstRangeIssue, saveIssue, type FieldRangeIssue, type SaveIssue } from "../save-issue";
import { hasWhitespaceOrControl, isAsciiText, quoteIn } from "../validators/config-value";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { canonicalAddress, isFqdn, isIPAddress, isIPAddressNotLinkLocal } from "../validators/ip-address";
import { isIPv6LinkLocal } from "../validators/ipv6-link-local";
import { isRuleNumberTaken } from "../rule-list";
import { wholeText, type NumberRange } from "../validators/number-range";
import { isPlainName } from "../validators/tag-name";

type Op = BatchOperation;

/** The batch route splits an op's value on this into the arguments after the item name. */
export const SEPARATOR = "|";

// ============================================================================
// Issues
// ============================================================================

/** The numeric fields a range issue names; the screen maps each to its label. */
export type HaproxyField =
  | "port"
  | "check_port"
  | "expect_status"
  | "max_connections"
  | "timeout_check"
  | "timeout_client"
  | "timeout_connect"
  | "timeout_server"
  | "timeout_tunnel"
  | "inspect_delay"
  | "rule_id";

/** Each is a key of `haproxy.issues`. */
export type HaproxyProblemKey =
  | "backendNameRequired"
  | "serviceNameRequired"
  | "nameInvalid"
  | "serverNameInvalid"
  | "notConfigured"
  | "backendInUse"
  | "backendModeInUse"
  | "backendModeMismatch"
  | "checkUriInvalid"
  | "checkUriBackslash"
  | "expectRequired"
  | "expectStringInvalid"
  | "expectStringBackslash"
  | "caRequired"
  | "serverRequired"
  | "serverNameRequired"
  | "serverInUse"
  | "addressRequired"
  | "addressInvalid"
  | "addressLinkLocal"
  | "portRequired"
  | "headerNameRequired"
  | "headerNameInvalid"
  | "headerValueRequired"
  | "headerValueInvalid"
  | "headerValuePercent"
  | "headerValueBackslash"
  | "facilityRequired"
  | "compressionIncomplete"
  | "mimeTypeInvalid"
  | "ruleNumberRequired"
  | "actionRequired"
  | "targetRequired"
  | "redirectRequired"
  | "conditionRequired"
  | "wildcardNeedsDomain"
  | "sslNeedsDomain"
  | "serverNeedsDomain"
  | "redirectNeedsPath"
  | "domainInvalid"
  | "urlPathInvalid";

/** The list row an issue is in: its name, or its position (from 1) while it has none. */
export interface HaproxyIssueRow {
  kind: "server" | "header" | "logging";
  n: number;
  name: string;
}

export type HaproxyIssue = (
  | SaveIssue<HaproxyProblemKey>
  | SaveIssue<DescriptionProblemKey | "alreadyConfigured" | "duplicateName">
  | FieldRangeIssue<HaproxyField>
) & {
  row?: HaproxyIssueRow;
  /** The objects the text lists as `{names}`; the screen joins them. */
  names?: string[];
};

function inRow(row: HaproxyIssueRow, issue: HaproxyIssue | null): HaproxyIssue | null {
  return issue && { ...issue, row };
}

/** The number of the first rule; later ones go past the highest. */
export const FIRST_LB_RULE = 10;

/** Why a new rule cannot have this number (as `wholeText` gives it): it would merge into the rule that has it. */
export function newRuleNumberIssue(
  number: string, rules: readonly { rule_id: string }[], range: NumberRange,
): SaveIssue<"ruleNumberRequired" | "alreadyConfigured"> | FieldRangeIssue<"rule_id"> | null {
  if (!number) return saveIssue("ruleNumberRequired");
  const outside = firstRangeIssue({ rule_id: number }, { rule_id: range });
  if (outside) return outside;
  return isRuleNumberTaken(number, rules.map((rule) => rule.rule_id)) ? saveIssue("alreadyConfigured", { name: number }) : null;
}

function nameIssue(name: string, required: HaproxyProblemKey, taken: readonly { name: string }[]): HaproxyIssue | null {
  if (!name) return saveIssue(required);
  if (!isPlainName(name)) return saveIssue("nameInvalid", { name });
  return taken.some((item) => item.name === name) ? saveIssue("alreadyConfigured", { name }) : null;
}

function changedDescriptionIssue(before: string, after: string): HaproxyIssue | null {
  return descriptionIssue(changedValue(before, after) ?? "");
}

// ============================================================================
// Shared: modes and leaves only some modes or versions have
// ============================================================================

/** Whether a backend or service runs in HTTP mode; an unset mode is the router's default. */
export function isHttpMode(mode: string | null, caps: LBCapabilities): boolean {
  return (text(mode) || caps.defaults.rp_mode) === "http";
}

/** Leaves whose only delete is the one of the node they share: losing one deletes it and sets the rest again. */
function sharedDeleteLeaves(
  ops: Op[], deleteOp: string, leaves: { set: string; before: string; after: string }[], target?: Target,
): void {
  const removed = leaves.some((item) => item.before && !item.after);
  if (removed) ops.push(op(deleteOp, target, SEPARATOR));
  for (const item of leaves) requiredLeaf(ops, item.set, removed ? "" : item.before, item.after, target, SEPARATOR);
}

// ============================================================================
// Shared: response headers and logging
// ============================================================================

export interface HaproxyHeaderDraft {
  name: string;
  value: string;
}

export interface HaproxyLoggingDraft {
  facility: string;
  /** Blank is the router's default level. */
  level: string;
}

/** The lab header value is at most this many ASCII characters. */
const HEADER_VALUE_MAX = 256;
const HEADER_NAME = /^[-a-zA-Z]+$/;

/**
 * HAProxy reads a header value as a log format and does not start with a `%` it cannot read: `%%` is the
 * character, `%[fetch]` a sample and `%ci` one of the served variables, the last two with an optional
 * `(name)` and `{flags}`.
 */
function isLogFormat(value: string, caps: LBCapabilities): boolean {
  const variables = caps.values.log_format_variables.join("|");
  return new RegExp(`^(?:[^%]|%%|%(?:\\([^)]*\\))?(?:\\{[^}]*\\})?(?:\\[[^\\]]+\\]|(?:${variables})(?![A-Za-z0-9])))*$`).test(value);
}

/** An odd number of backslashes at the end escapes what follows the value in the HAProxy config. */
function endsInEscape(value: string): boolean {
  return /(?:^|[^\\])(?:\\\\)*\\$/.test(value);
}

function headerDrafts(headers: LBHeaders | undefined): HaproxyHeaderDraft[] {
  return Object.entries(headers ?? {}).map(([name, value]) => ({ name, value: rawText(value) }));
}

function loggingDrafts(logging: LBLogging | undefined): HaproxyLoggingDraft[] {
  return Object.entries(logging ?? {}).map(([facility, { level }]) => ({ facility, level: rawText(level) }));
}

/** Header name to value as typed: VyOS writes it in quotes, so its outer spaces count. */
function headerMap(rows: readonly HaproxyHeaderDraft[]): Map<string, string> {
  return new Map(rows.filter((row) => text(row.name)).map((row) => [text(row.name), row.value]));
}

function loggingMap(rows: readonly HaproxyLoggingDraft[]): Map<string, string> {
  return new Map(rows.filter((row) => text(row.facility)).map((row) => [text(row.facility), text(row.level)]));
}

function headersIssue(stored: Map<string, string>, rows: readonly HaproxyHeaderDraft[], caps: LBCapabilities): HaproxyIssue | null {
  const seen = new Set<string>();
  for (const [index, { name: typed, value }] of rows.entries()) {
    const name = text(typed);
    if (!name && !text(value)) continue;
    const row: HaproxyIssueRow = { kind: "header", n: index + 1, name };
    if (!name) return inRow(row, saveIssue("headerNameRequired"));
    if (seen.has(name)) return saveIssue("duplicateName", { name });
    seen.add(name);
    if (stored.get(name) === value) continue;
    if (!stored.has(name) && !HEADER_NAME.test(name)) return inRow(row, saveIssue("headerNameInvalid"));
    if (!text(value)) return inRow(row, saveIssue("headerValueRequired"));
    if (!isAsciiText(value, HEADER_VALUE_MAX) || quoteIn(value) || /\p{Cc}/u.test(value)) {
      return inRow(row, saveIssue("headerValueInvalid", { max: HEADER_VALUE_MAX }));
    }
    if (!isLogFormat(value, caps)) return inRow(row, saveIssue("headerValuePercent"));
    if (endsInEscape(value)) return inRow(row, saveIssue("headerValueBackslash"));
  }
  return null;
}

function loggingIssue(rows: readonly HaproxyLoggingDraft[]): HaproxyIssue | null {
  const seen = new Set<string>();
  for (const [index, { facility, level }] of rows.entries()) {
    const name = text(facility);
    if (!name && !text(level)) continue;
    if (!name) return inRow({ kind: "logging", n: index + 1, name }, saveIssue("facilityRequired"));
    if (seen.has(name)) return saveIssue("duplicateName", { name });
    seen.add(name);
  }
  return null;
}

function headerOps(ops: Op[], scope: "backend" | "service", before: Map<string, string>, after: Map<string, string>): void {
  const set = `set_rp_${scope}_http_response_header`;
  const remove = `delete_rp_${scope}_http_response_header`;
  for (const name of before.keys()) if (!after.has(name)) ops.push(op(remove, name));
  for (const [name, value] of after) rawLeaf(ops, set, remove, before.get(name), value, name, SEPARATOR);
}

/**
 * The commit fails on a `logging` node with no facility left, so the last one goes with the node. The
 * level has no delete and a facility no bare set: a blank level is the router's default, sent as such.
 */
function loggingOps(
  ops: Op[], scope: "global" | "backend" | "service", before: Map<string, string>, after: Map<string, string>, caps: LBCapabilities,
): void {
  if (before.size > 0 && after.size === 0) {
    ops.push(op(`delete_rp_${scope}_logging`));
    return;
  }
  for (const name of before.keys()) if (!after.has(name)) ops.push(op(`delete_rp_${scope}_logging_facility`, name));
  for (const [name, level] of after) {
    const was = before.get(name);
    const wanted = level || caps.defaults.rp_log_level;
    if (was !== undefined && (was || caps.defaults.rp_log_level) === wanted) continue;
    ops.push(op(`set_rp_${scope}_logging_facility_level`, [name, wanted], SEPARATOR));
  }
}

// ============================================================================
// Backend
// ============================================================================

/** The health check pick that is the HTTP check; every other one is a `health-check` protocol. */
export const HTTP_CHECK = "http-check";

export type HaproxyProxyVersion = "" | "v1" | "v2";
export type HaproxyExpect = "" | "status" | "string";
export type HaproxyBackendSsl = "" | "no-verify" | "ca-certificate";

export interface HaproxyServerDraft {
  /** Loaded from the router: its name is its identity and stays. */
  stored: boolean;
  name: string;
  address: string;
  port: string;
  backup: boolean;
  check: boolean;
  check_port: string;
  proxy: HaproxyProxyVersion;
}

/** The timeouts a backend has of its own; `tunnel` only on some versions. */
export const HAPROXY_BACKEND_TIMEOUTS = ["check", "connect", "server", "tunnel"] as const;

export interface HaproxyBackendDraft {
  name: string;
  description: string;
  mode: string;
  balance: string;
  /** `HTTP_CHECK`, a protocol, or "" for none. VyOS takes one of the two kinds. */
  health_check: string;
  check_method: string;
  check_uri: string;
  expect: HaproxyExpect;
  expect_status: string;
  expect_string: string;
  headers: HaproxyHeaderDraft[];
  http_server_close: boolean;
  logging: HaproxyLoggingDraft[];
  ssl: HaproxyBackendSsl;
  ca_certificate: string;
  timeout_check: string;
  timeout_connect: string;
  timeout_server: string;
  timeout_tunnel: string;
  servers: HaproxyServerDraft[];
}

export const emptyServerDraft = (): HaproxyServerDraft => ({
  stored: false, name: "", address: "", port: "", backup: false, check: false, check_port: "", proxy: "",
});

function serverDraft(server: LBServer): HaproxyServerDraft {
  return {
    stored: true,
    name: server.name,
    address: rawText(server.address),
    port: rawText(server.port),
    backup: server.backup,
    check: server.check,
    check_port: rawText(server.check_port),
    proxy: server.send_proxy_v2 ? "v2" : server.send_proxy ? "v1" : "",
  };
}

function expectKind(backend: LBBackend | null): HaproxyExpect {
  if (backend?.http_check?.expect.status) return "status";
  return backend?.http_check?.expect.string ? "string" : "";
}

function sslKind(backend: LBBackend | null): HaproxyBackendSsl {
  if (backend?.ssl?.ca_certificate) return "ca-certificate";
  return backend?.ssl?.no_verify ? "no-verify" : "";
}

/** Whether a backend talks SSL to its servers, or a service to its clients: the bare `ssl` node does neither. */
export function usesSsl(ssl: LBBackend["ssl"] | LBService["ssl"]): boolean {
  if (!ssl) return false;
  return "certificates" in ssl ? ssl.certificates.length > 0 : ssl.no_verify || !!ssl.ca_certificate;
}

/** The dialog's draft of a backend; null is a new one, with one blank server row. */
export function haproxyBackendDraft(backend: LBBackend | null): HaproxyBackendDraft {
  return {
    name: rawText(backend?.name),
    description: rawText(backend?.description),
    mode: rawText(backend?.mode),
    balance: rawText(backend?.balance),
    health_check: backend?.http_check ? HTTP_CHECK : rawText(backend?.health_check),
    check_method: rawText(backend?.http_check?.method),
    check_uri: rawText(backend?.http_check?.uri),
    expect: expectKind(backend),
    expect_status: rawText(backend?.http_check?.expect.status),
    expect_string: rawText(backend?.http_check?.expect.string),
    headers: headerDrafts(backend?.http_response_headers),
    http_server_close: backend?.http_server_close ?? false,
    logging: loggingDrafts(backend?.logging),
    ssl: sslKind(backend),
    ca_certificate: rawText(backend?.ssl?.ca_certificate),
    timeout_check: rawText(backend?.timeout.check),
    timeout_connect: rawText(backend?.timeout.connect),
    timeout_server: rawText(backend?.timeout.server),
    timeout_tunnel: rawText(backend?.timeout.tunnel),
    servers: backend?.servers.length ? backend.servers.map(serverDraft) : [emptyServerDraft()],
  };
}

function readServer(server: HaproxyServerDraft) {
  return { ...server, name: text(server.name), address: text(server.address), port: wholeText(server.port), check_port: wholeText(server.check_port) };
}

type ServerValues = ReturnType<typeof readServer>;

function serverMap(servers: readonly HaproxyServerDraft[]): Map<string, ServerValues> {
  return new Map(servers.map(readServer).filter((server) => server.name).map((server) => [server.name, server]));
}

/** The values of a draft as the checks and the emit read them; the leaves of a check, an expectation or an SSL kind not picked are unset. */
function readBackend(draft: HaproxyBackendDraft) {
  const httpCheck = draft.health_check === HTTP_CHECK;
  return {
    description: text(draft.description),
    mode: text(draft.mode),
    balance: text(draft.balance),
    health_check: text(draft.health_check),
    check_method: httpCheck ? text(draft.check_method) : "",
    check_uri: httpCheck ? text(draft.check_uri) : "",
    expect_status: httpCheck && draft.expect === "status" ? wholeText(draft.expect_status) : "",
    expect_string: httpCheck && draft.expect === "string" ? text(draft.expect_string) : "",
    headers: headerMap(draft.headers),
    http_server_close: draft.http_server_close,
    logging: loggingMap(draft.logging),
    no_verify: draft.ssl === "no-verify",
    ca_certificate: draft.ssl === "ca-certificate" ? text(draft.ca_certificate) : "",
    timeout_check: wholeText(draft.timeout_check),
    timeout_connect: wholeText(draft.timeout_connect),
    timeout_server: wholeText(draft.timeout_server),
    timeout_tunnel: wholeText(draft.timeout_tunnel),
    servers: serverMap(draft.servers),
  };
}

/** The stored and the wanted values of a backend. A leaf this device or the mode does not take is not the draft's to change. */
function backendChange(original: LBBackend | null, draft: HaproxyBackendDraft, caps: LBCapabilities) {
  const before = readBackend(haproxyBackendDraft(original));
  const after = readBackend(draft);
  const http = isHttpMode(after.mode, caps);
  const wasHttp = isHttpMode(before.mode, caps);
  after.headers = whileShown(http, wasHttp, after.headers, before.headers, new Map());
  after.http_server_close = caps.features.http_server_close.supported
    ? whileShown(http, wasHttp, after.http_server_close, before.http_server_close, false)
    : before.http_server_close;
  // HTTP mode takes no protocol check: only one that was stored in that mode already is left alone.
  const untouched = wasHttp && after.health_check === before.health_check;
  if (http && after.health_check !== HTTP_CHECK && !untouched) after.health_check = "";
  if (!caps.features.backend_tunnel_timeout.supported) after.timeout_tunnel = before.timeout_tunnel;
  for (const server of after.servers.values()) {
    if (!caps.features.server_check_port.supported) server.check_port = before.servers.get(server.name)?.check_port ?? "";
    else if (!server.check) server.check_port = "";
  }
  return { before, after, http, wasHttp };
}

/** The check a save would leave on the backend: a protocol check goes when the backend turns to HTTP mode. */
export function shownHealthCheck(original: LBBackend | null, draft: HaproxyBackendDraft, caps: LBCapabilities): string {
  return backendChange(original, draft, caps).after.health_check;
}

/** The checks a backend in this mode takes: VyOS allows the protocol ones in TCP mode only. */
export function healthCheckNames(mode: string, caps: LBCapabilities): string[] {
  return isHttpMode(mode, caps) ? [HTTP_CHECK] : [HTTP_CHECK, ...caps.values.health_checks];
}

/** The services that send traffic to a backend, from their own backends or from a rule. */
export function servicesUsingBackend(services: readonly LBService[], backend: string): LBService[] {
  return services.filter((service) => service.backends.includes(backend) || service.rules.some((rule) => rule.set.backend === backend));
}

/** Why a backend cannot be deleted: HAProxy does not start while a service names a missing one. */
export function backendDeleteIssue(services: readonly LBService[], backend: string): HaproxyIssue | null {
  const names = servicesUsingBackend(services, backend).map((service) => service.name);
  return names.length > 0 ? { ...saveIssue("backendInUse", { name: backend }), names } : null;
}

const CHECK_URI = /^\/[^?#\s]*(?:\?[^#\s]*)?$/;

function healthCheckIssue(draft: HaproxyBackendDraft, { before, after }: ReturnType<typeof backendChange>, caps: LBCapabilities): HaproxyIssue | null {
  if (after.health_check !== HTTP_CHECK) return null;
  const uri = changedValue(before.check_uri, after.check_uri);
  if (uri && (!CHECK_URI.test(uri) || quoteIn(uri))) return saveIssue("checkUriInvalid");
  if (uri && endsInEscape(uri)) return saveIssue("checkUriBackslash");
  if (draft.expect && !after.expect_status && !after.expect_string) return saveIssue("expectRequired");
  const expected = changedValue(before.expect_string, after.expect_string);
  if (expected && (hasWhitespaceOrControl(expected) || expected.includes("#") || quoteIn(expected))) return saveIssue("expectStringInvalid");
  if (expected && endsInEscape(expected)) return saveIssue("expectStringBackslash");
  return changedNumberIssue(before, after, { expect_status: caps.ranges.rp_expect_status });
}

/** HAProxy takes more in a server name than VyOS does in the name a rule routes to (`isPlainName`). */
const SERVER_NAME = /^[-_.:a-zA-Z0-9]+$/;

function serverIssue(before: ServerValues | undefined, after: ServerValues, caps: LBCapabilities): HaproxyIssue | null {
  if (!before && !SERVER_NAME.test(after.name)) return saveIssue("serverNameInvalid", { name: after.name });
  if (!after.address && (!before || before.address)) return saveIssue("addressRequired");
  const address = changedValue(before?.address, after.address);
  if (address && !isIPAddress(address)) return saveIssue("addressInvalid", { value: address });
  if (!after.port && (!before || before.port)) return saveIssue("portRequired");
  return changedNumberIssue(before ?? readServer(emptyServerDraft()), after, {
    port: caps.ranges.rp_server_port, check_port: caps.ranges.rp_server_check_port,
  });
}

function serversIssue(
  original: LBBackend | null, draft: HaproxyBackendDraft, { before, after }: ReturnType<typeof backendChange>, caps: LBCapabilities,
): HaproxyIssue | null {
  const seen = new Set<string>();
  for (const [index, server] of draft.servers.map(readServer).entries()) {
    const { name, address, port, backup, check, proxy } = server;
    const row: HaproxyIssueRow = { kind: "server", n: index + 1, name };
    if (!name) {
      // The check port shows only while `check` is on, which marks the row by itself.
      if (address || port || backup || check || proxy) return inRow(row, saveIssue("serverNameRequired"));
      continue;
    }
    if (seen.has(name)) return saveIssue("duplicateName", { name });
    seen.add(name);
    const issue = serverIssue(before.servers.get(name), after.servers.get(name) ?? server, caps);
    if (issue) return inRow(row, issue);
  }
  if (after.servers.size === 0 && (!original || before.servers.size > 0)) return saveIssue("serverRequired");
  for (const name of before.servers.keys()) {
    if (after.servers.has(name)) continue;
    const rules = (original?.rules ?? []).filter((rule) => rule.set.server === name).map((rule) => rule.rule_id);
    if (rules.length > 0) return { ...saveIssue("serverInUse", { name }), names: rules };
  }
  return null;
}

/** The first reason a backend cannot be saved. Only what the draft adds or changes is checked. */
export function haproxyBackendIssue(
  original: LBBackend | null, draft: HaproxyBackendDraft, proxy: Pick<LBReverseProxy, "backends" | "services">, caps: LBCapabilities,
): HaproxyIssue | null {
  const change = backendChange(original, draft, caps);
  const { before, after, http, wasHttp } = change;
  const name = original?.name ?? text(draft.name);
  return firstIssue<HaproxyIssue>(
    () => (original ? null : nameIssue(name, "backendNameRequired", proxy.backends)),
    () => changedDescriptionIssue(before.description, after.description),
    () => {
      if (http || (original && !wasHttp)) return null;
      const names = servicesUsingBackend(proxy.services, name).filter((service) => isHttpMode(service.mode, caps)).map((service) => service.name);
      return names.length > 0 ? { ...saveIssue("backendModeInUse"), names } : null;
    },
    () => serversIssue(original, draft, change, caps),
    () => healthCheckIssue(draft, change, caps),
    () => (draft.ssl === "ca-certificate" && !after.ca_certificate ? saveIssue("caRequired") : null),
    () => changedNumberIssue(before, after, {
      timeout_check: caps.ranges.rp_timeout,
      timeout_connect: caps.ranges.rp_timeout,
      timeout_server: caps.ranges.rp_timeout,
      timeout_tunnel: caps.ranges.rp_timeout_tunnel,
    }),
    () => (http ? headersIssue(before.headers, draft.headers, caps) : null),
    () => loggingIssue(draft.logging),
  );
}

function serverOps(ops: Op[], before: Map<string, ServerValues>, after: Map<string, ServerValues>): void {
  for (const name of before.keys()) if (!after.has(name)) ops.push(op("delete_rp_backend_server", name));
  for (const [name, server] of after) {
    const was = before.get(name);
    if (!was) ops.push(op("create_rp_backend_server", name));
    // Address and port are required on a server: each is replaced, never deleted.
    requiredLeaf(ops, "set_rp_backend_server_address", was?.address, server.address, name, SEPARATOR);
    requiredLeaf(ops, "set_rp_backend_server_port", was?.port, server.port, name, SEPARATOR);
    flag(ops, "set_rp_backend_server_backup", "delete_rp_backend_server_backup", was?.backup, server.backup, name);
    flag(ops, "set_rp_backend_server_check", "delete_rp_backend_server_check", was?.check, server.check, name);
    // The check's delete takes its port along.
    if (server.check) {
      wholeLeaf(ops, "set_rp_backend_server_check_port", "delete_rp_backend_server_check_port", was?.check_port, server.check_port, name, SEPARATOR);
    }
    flag(ops, "set_rp_backend_server_send_proxy", "delete_rp_backend_server_send_proxy", was?.proxy === "v1", server.proxy === "v1", name);
    flag(ops, "set_rp_backend_server_send_proxy_v2", "delete_rp_backend_server_send_proxy_v2", was?.proxy === "v2", server.proxy === "v2", name);
  }
}

/** The ops of a backend save, under its name as the batch item. Its rules are saved by their own dialog. */
export function haproxyBackendSaveOps(original: LBBackend | null, draft: HaproxyBackendDraft, caps: LBCapabilities): Op[] {
  const { before, after } = backendChange(original, draft, caps);
  const ops: Op[] = [];
  if (!original) ops.push(op("create_rp_backend"));
  leaf(ops, "set_rp_backend_description", "delete_rp_backend_description", before.description, after.description);
  leaf(ops, "set_rp_backend_mode", "delete_rp_backend_mode", before.mode, after.mode);
  leaf(ops, "set_rp_backend_balance", "delete_rp_backend_balance", before.balance, after.balance);

  const protocol = (check: string) => (check === HTTP_CHECK ? "" : check);
  const httpCheck = after.health_check === HTTP_CHECK;
  leaf(ops, "set_rp_backend_health_check", "delete_rp_backend_health_check", protocol(before.health_check), protocol(after.health_check));
  flag(ops, "set_rp_backend_http_check", "delete_rp_backend_http_check", before.health_check === HTTP_CHECK, httpCheck);
  if (httpCheck) {
    leaf(ops, "set_rp_backend_http_check_method", "delete_rp_backend_http_check_method", before.check_method, after.check_method);
    leaf(ops, "set_rp_backend_http_check_uri", "delete_rp_backend_http_check_uri", before.check_uri, after.check_uri);
    sharedDeleteLeaves(ops, "delete_rp_backend_http_check_expect", [
      { set: "set_rp_backend_http_check_expect_status", before: before.expect_status, after: after.expect_status },
      { set: "set_rp_backend_http_check_expect_string", before: before.expect_string, after: after.expect_string },
    ]);
  }

  headerOps(ops, "backend", before.headers, after.headers);
  flag(ops, "set_rp_backend_http_server_close", "delete_rp_backend_http_server_close", before.http_server_close, after.http_server_close);
  loggingOps(ops, "backend", before.logging, after.logging, caps);

  if ((before.ca_certificate || before.no_verify) && !after.ca_certificate && !after.no_verify) {
    ops.push(op("delete_rp_backend_ssl"));
  } else {
    leaf(ops, "set_rp_backend_ssl_ca_certificate", "delete_rp_backend_ssl_ca_certificate", before.ca_certificate, after.ca_certificate);
    flag(ops, "set_rp_backend_ssl_no_verify", "delete_rp_backend_ssl_no_verify", before.no_verify, after.no_verify);
  }

  for (const key of HAPROXY_BACKEND_TIMEOUTS) {
    wholeLeaf(ops, `set_rp_backend_timeout_${key}`, `delete_rp_backend_timeout_${key}`, before[`timeout_${key}`], after[`timeout_${key}`]);
  }
  serverOps(ops, before.servers, after.servers);
  return ops;
}

// ============================================================================
// Service
// ============================================================================

export interface HaproxyServiceDraft {
  name: string;
  description: string;
  mode: string;
  port: string;
  listen_addresses: string[];
  /** Those of the listen addresses that accept the PROXY protocol. */
  accept_proxy: string[];
  backends: string[];
  redirect_http_to_https: boolean;
  ssl_certificates: string[];
  http_compression_algorithm: string;
  http_compression_mime_types: string[];
  headers: HaproxyHeaderDraft[];
  logging: HaproxyLoggingDraft[];
  inspect_delay: string;
  timeout_client: string;
}

/** The dialog's draft of a service; null is a new one. */
export function haproxyServiceDraft(service: LBService | null): HaproxyServiceDraft {
  const listen = service?.listen_addresses ?? [];
  return {
    name: rawText(service?.name),
    description: rawText(service?.description),
    mode: rawText(service?.mode),
    port: rawText(service?.port),
    listen_addresses: listen.map((item) => item.address),
    accept_proxy: listen.filter((item) => item.accept_proxy).map((item) => item.address),
    backends: rawList(service?.backends),
    redirect_http_to_https: service?.redirect_http_to_https ?? false,
    ssl_certificates: rawList(service?.ssl?.certificates),
    http_compression_algorithm: rawText(service?.http_compression?.algorithm),
    http_compression_mime_types: rawList(service?.http_compression?.mime_types),
    headers: headerDrafts(service?.http_response_headers),
    logging: loggingDrafts(service?.logging),
    inspect_delay: rawText(service?.tcp_request?.inspect_delay),
    timeout_client: rawText(service?.timeout.client),
  };
}

/** Those of the router's own addresses HAProxy can listen on (not an IPv6 link-local one), without the ones the service has already. */
export function listenAddressChoices(local: readonly string[], listed: readonly string[]): string[] {
  return addedValues(listed, local, canonicalAddress).filter(isIPAddressNotLinkLocal);
}

/** The draft with other listen addresses: an address that is gone takes its accept-proxy tick along. */
export function withListenAddresses(draft: HaproxyServiceDraft, addresses: string[]): HaproxyServiceDraft {
  const listed = new Set(addresses.map(canonicalAddress));
  return { ...draft, listen_addresses: addresses, accept_proxy: draft.accept_proxy.filter((address) => listed.has(canonicalAddress(address))) };
}

/** The listen addresses that accept the PROXY protocol, as the list spells them and the save compares them. */
export function acceptingAddresses(draft: HaproxyServiceDraft): string[] {
  const accepting = new Set(draft.accept_proxy.map(canonicalAddress));
  return draft.listen_addresses.filter((address) => accepting.has(canonicalAddress(address)));
}

function readService(draft: HaproxyServiceDraft) {
  return {
    description: text(draft.description),
    mode: text(draft.mode),
    port: wholeText(draft.port),
    listen_addresses: textList(draft.listen_addresses),
    accept_proxy: new Set(textList(draft.accept_proxy).map(canonicalAddress)),
    backends: textList(draft.backends),
    redirect_http_to_https: draft.redirect_http_to_https,
    ssl_certificates: textList(draft.ssl_certificates),
    algorithm: text(draft.http_compression_algorithm),
    mime_types: textList(draft.http_compression_mime_types),
    headers: headerMap(draft.headers),
    logging: loggingMap(draft.logging),
    inspect_delay: wholeText(draft.inspect_delay),
    timeout_client: wholeText(draft.timeout_client),
  };
}

function serviceChange(original: LBService | null, draft: HaproxyServiceDraft, caps: LBCapabilities) {
  const before = readService(haproxyServiceDraft(original));
  const after = readService(draft);
  const http = isHttpMode(after.mode, caps);
  const wasHttp = isHttpMode(before.mode, caps);
  const { features } = caps;
  after.headers = whileShown(http, wasHttp, after.headers, before.headers, new Map());
  const compression = features.http_compression.supported;
  after.algorithm = compression ? whileShown(http, wasHttp, after.algorithm, before.algorithm, "") : before.algorithm;
  after.mime_types = compression ? whileShown(http, wasHttp, after.mime_types, before.mime_types, []) : before.mime_types;
  if (!features.listen_address_accept_proxy.supported) after.accept_proxy = before.accept_proxy;
  if (!features.service_timeout.supported) after.timeout_client = before.timeout_client;
  return { before, after, http, wasHttp };
}

const MIME_TYPE = /^\w+\/[-+.\w]+$/;

/** The first reason a service cannot be saved. `backends` are the configured ones, and quick setup's own new one. */
export function haproxyServiceIssue(
  original: LBService | null,
  draft: HaproxyServiceDraft,
  backends: readonly Pick<LBBackend, "name" | "mode">[],
  services: readonly LBService[],
  caps: LBCapabilities,
): HaproxyIssue | null {
  const { before, after, http, wasHttp } = serviceChange(original, draft, caps);
  const added = addedValues(before.backends, after.backends);
  return firstIssue<HaproxyIssue>(
    () => (original ? null : nameIssue(text(draft.name), "serviceNameRequired", services)),
    () => changedDescriptionIssue(before.description, after.description),
    () => (!after.port && (!original || before.port) ? saveIssue("portRequired") : null),
    () => changedNumberIssue(before, after, {
      port: caps.ranges.rp_service_port,
      inspect_delay: caps.ranges.rp_inspect_delay,
      timeout_client: caps.ranges.rp_timeout,
    }),
    () => {
      const value = addedValues(before.listen_addresses, after.listen_addresses, canonicalAddress).find((address) => !isIPAddressNotLinkLocal(address));
      return value ? saveIssue(isIPv6LinkLocal(value) ? "addressLinkLocal" : "addressInvalid", { value }) : null;
    },
    () => {
      const name = added.find((backend) => !backends.some((item) => item.name === backend));
      return name ? saveIssue("notConfigured", { name }) : null;
    },
    () => {
      if (!http) return null;
      const turned = original !== null && !wasHttp;
      const routed = turned ? original.rules.map((rule) => rule.set.backend) : [];
      const checked = turned ? textList([...after.backends, ...routed]) : added;
      const names = checked.filter((name) => backends.some((item) => item.name === name && !isHttpMode(item.mode, caps)));
      return names.length > 0 ? { ...saveIssue("backendModeMismatch"), names } : null;
    },
    () => {
      const half = (values: typeof after) => !values.algorithm !== (values.mime_types.length === 0);
      return half(after) && !half(before) ? saveIssue("compressionIncomplete") : null;
    },
    () => {
      const value = addedValues(before.mime_types, after.mime_types).find((type) => !MIME_TYPE.test(type));
      return value ? saveIssue("mimeTypeInvalid", { value }) : null;
    },
    () => (http ? headersIssue(before.headers, draft.headers, caps) : null),
    () => loggingIssue(draft.logging),
  );
}

/** The ops of a service save, under its name as the batch item. Its rules are saved by their own dialog. */
export function haproxyServiceSaveOps(original: LBService | null, draft: HaproxyServiceDraft, caps: LBCapabilities): Op[] {
  const { before, after } = serviceChange(original, draft, caps);
  const ops: Op[] = [];
  if (!original) ops.push(op("create_rp_service"));
  leaf(ops, "set_rp_service_description", "delete_rp_service_description", before.description, after.description);
  leaf(ops, "set_rp_service_mode", "delete_rp_service_mode", before.mode, after.mode);
  // The commit fails on a service with no port, so it is replaced, never deleted.
  requiredLeaf(ops, "set_rp_service_port", before.port, after.port);

  multi(
    ops, "set_rp_service_listen_address", "delete_rp_service_listen_address", before.listen_addresses, after.listen_addresses,
    { key: canonicalAddress },
  );
  const spelled = new Map(before.listen_addresses.map((address) => [canonicalAddress(address), address]));
  for (const address of textList(after.listen_addresses, canonicalAddress)) {
    const key = canonicalAddress(address);
    flag(
      ops, "set_rp_service_listen_address_accept_proxy", "delete_rp_service_listen_address_accept_proxy",
      before.accept_proxy.has(key), after.accept_proxy.has(key), spelled.get(key) ?? address,
    );
  }

  multi(ops, "set_rp_service_backend", "delete_rp_service_backend", before.backends, after.backends);
  flag(
    ops, "set_rp_service_redirect_http_to_https", "delete_rp_service_redirect_http_to_https",
    before.redirect_http_to_https, after.redirect_http_to_https,
  );
  multi(
    ops, "set_rp_service_ssl_certificate", "delete_rp_service_ssl_certificate", before.ssl_certificates, after.ssl_certificates,
    { clearOp: "delete_rp_service_ssl" },
  );

  const compressed = (values: typeof after) => values.algorithm !== "" || values.mime_types.length > 0;
  if (compressed(before) && !compressed(after)) {
    ops.push(op("delete_rp_service_http_compression"));
  } else {
    leaf(
      ops, "set_rp_service_http_compression_algorithm", "delete_rp_service_http_compression_algorithm",
      before.algorithm, after.algorithm,
    );
    multi(
      ops, "set_rp_service_http_compression_mime_type", "delete_rp_service_http_compression_mime_type",
      before.mime_types, after.mime_types,
    );
  }

  headerOps(ops, "service", before.headers, after.headers);
  loggingOps(ops, "service", before.logging, after.logging, caps);
  wholeLeaf(ops, "set_rp_service_tcp_request_inspect_delay", "delete_rp_service_tcp_request", before.inspect_delay, after.inspect_delay);
  wholeLeaf(ops, "set_rp_service_timeout_client", "delete_rp_service_timeout", before.timeout_client, after.timeout_client);
  return ops;
}

// ============================================================================
// Rules of a service (route to a backend) and of a backend (route to a server)
// ============================================================================

export type HaproxyRuleKind = "service" | "backend";
export type HaproxyRule = LBServiceRule | LBBackendRule;
export type HaproxyRuleAction = "" | "target" | "redirect";

export interface HaproxyRuleDraft {
  rule_id: string;
  domain_names: string[];
  wildcard_domain: boolean;
  ssl: string;
  url_path_begin: string[];
  url_path_end: string[];
  url_path_exact: string[];
  action: HaproxyRuleAction;
  /** The backend a service rule routes to, or the server a backend rule does. */
  target: string;
  redirect_location: string;
}

/** The backend or the server a rule routes to. */
export function ruleTarget(rule: HaproxyRule): string {
  return rawText("backend" in rule.set ? rule.set.backend : rule.set.server);
}

/** The dialog's draft of a rule; null is a new one numbered `id`. */
export function haproxyRuleDraft(rule: HaproxyRule | null, id = ""): HaproxyRuleDraft {
  const target = rule ? ruleTarget(rule) : "";
  const redirect = rawText(rule?.set.redirect_location);
  return {
    rule_id: rule?.rule_id ?? id,
    domain_names: rawList(rule?.domain_name),
    wildcard_domain: rule?.wildcard_domain ?? false,
    ssl: rawText(rule?.ssl),
    url_path_begin: rawList(rule?.url_path.begin),
    url_path_end: rawList(rule?.url_path.end),
    url_path_exact: rawList(rule?.url_path.exact),
    action: target ? "target" : redirect ? "redirect" : "",
    target,
    redirect_location: redirect,
  };
}

const URL_PATHS = ["begin", "end", "exact"] as const;

function readRule(draft: HaproxyRuleDraft) {
  return {
    rule_id: wholeText(draft.rule_id),
    domains: textList(draft.domain_names),
    wildcard: draft.wildcard_domain,
    ssl: text(draft.ssl),
    begin: textList(draft.url_path_begin),
    end: textList(draft.url_path_end),
    exact: textList(draft.url_path_exact),
    target: text(draft.target),
    redirect: text(draft.redirect_location),
  };
}

type RuleValues = ReturnType<typeof readRule>;

function ruleChange(original: HaproxyRule | null, draft: HaproxyRuleDraft, caps: LBCapabilities) {
  const stored = haproxyRuleDraft(original);
  const before = readRule(stored);
  const after = readRule(draft);
  // VyOS takes both actions on one rule and the dialog shows one: the other goes only when the user picks another action.
  const kept = draft.action === stored.action;
  if (draft.action !== "target") after.target = kept ? before.target : "";
  if (draft.action !== "redirect") after.redirect = kept ? before.redirect : "";
  if (!caps.features.backend_rule_wildcard_domain.supported) after.wildcard = before.wildcard;
  return { before, after };
}

/** `/` and at least one more character; the bare `/` is taken only by the exact match of a backend rule. */
const URL_PATH = /^\/[\w\-./]+$/;

export interface HaproxyRuleContext {
  kind: HaproxyRuleKind;
  /** The configured rules beside this one. */
  rules: readonly HaproxyRule[];
  /** The backends a service rule can route to, or the servers of the backend. */
  targets: readonly { name: string; mode?: string | null }[];
  /** The service's mode; HAProxy refuses a TCP backend under an HTTP service. */
  mode: string | null;
}

/** The names a rule can route to: `set server` takes fewer characters than a server name does. */
export function ruleTargetNames({ kind, targets }: HaproxyRuleContext): string[] {
  const names = targets.map((target) => target.name);
  return kind === "backend" ? names.filter(isPlainName) : names;
}

/** The first reason a rule cannot be saved. */
export function haproxyRuleIssue(
  original: HaproxyRule | null, draft: HaproxyRuleDraft, { kind, rules, targets, mode }: HaproxyRuleContext, caps: LBCapabilities,
): HaproxyIssue | null {
  const { before, after } = ruleChange(original, draft, caps);
  /** A fault the edit brings: one the stored rule has already does not block another change. */
  const brings = (fault: (rule: RuleValues) => boolean) => fault(after) && !(original && fault(before));
  const hasPath = (rule: RuleValues) => URL_PATHS.some((key) => rule[key].length > 0);
  const hasDomain = (rule: RuleValues) => rule.domains.length > 0;
  return firstIssue<HaproxyIssue>(
    () => (original ? null : newRuleNumberIssue(after.rule_id, rules, caps.ranges.rp_rule_id)),
    () => {
      const value = addedValues(before.domains, after.domains).find((domain) => !isFqdn(domain));
      return value ? saveIssue("domainInvalid", { value }) : null;
    },
    () => {
      for (const key of URL_PATHS) {
        const root = kind === "backend" && key === "exact";
        const value = addedValues(before[key], after[key]).find((path) => !URL_PATH.test(path) && !(root && path === "/"));
        if (value) return saveIssue("urlPathInvalid", { value });
      }
      return null;
    },
    () => (brings((rule) => rule.wildcard && !hasDomain(rule)) ? saveIssue("wildcardNeedsDomain") : null),
    () => (brings((rule) => rule.ssl !== "" && !hasDomain(rule)) ? saveIssue("sslNeedsDomain") : null),
    () => (draft.action === "target" && !after.target ? saveIssue("targetRequired") : null),
    () => (draft.action === "redirect" && !after.redirect ? saveIssue("redirectRequired") : null),
    () => (brings((rule) => !rule.target && !rule.redirect) ? saveIssue("actionRequired") : null),
    () => {
      const value = changedValue(before.redirect, after.redirect);
      return value && !URL_PATH.test(value) ? saveIssue("urlPathInvalid", { value }) : null;
    },
    () => {
      const name = changedValue(before.target, after.target);
      if (!name) return null;
      const target = targets.find((item) => item.name === name);
      if (!target) return saveIssue("notConfigured", { name });
      const mismatch = kind === "service" && isHttpMode(mode, caps) && !isHttpMode(target.mode ?? null, caps);
      return mismatch ? { ...saveIssue("backendModeMismatch"), names: [name] } : null;
    },
    () => {
      if (kind === "service") return brings((rule) => !hasDomain(rule) && !hasPath(rule)) ? saveIssue("conditionRequired") : null;
      // VyOS writes a server rule only with a domain name and a redirect only with a path; it says nothing about the rest.
      if (brings((rule) => rule.target !== "" && !hasDomain(rule))) return saveIssue("serverNeedsDomain");
      return brings((rule) => rule.redirect !== "" && !hasPath(rule)) ? saveIssue("redirectNeedsPath") : null;
    },
  );
}

/** The ops of a rule save, under the name of its service or backend as the batch item. */
export function haproxyRuleSaveOps(kind: HaproxyRuleKind, original: HaproxyRule | null, draft: HaproxyRuleDraft, caps: LBCapabilities): Op[] {
  const { before, after } = ruleChange(original, draft, caps);
  const rule = original?.rule_id ?? after.rule_id;
  const inRule = { target: rule, separator: SEPARATOR };
  const ops: Op[] = [];
  if (!original) ops.push(op(`create_rp_${kind}_rule`, rule));
  multi(ops, `set_rp_${kind}_rule_domain_name`, `delete_rp_${kind}_rule_domain_name`, before.domains, after.domains, inRule);
  flag(ops, `set_rp_${kind}_rule_wildcard_domain`, `delete_rp_${kind}_rule_wildcard_domain`, before.wildcard, after.wildcard, rule);
  leaf(ops, `set_rp_${kind}_rule_ssl`, `delete_rp_${kind}_rule_ssl`, before.ssl, after.ssl, rule, SEPARATOR);

  const matched = (values: RuleValues) => URL_PATHS.some((key) => values[key].length > 0);
  if (matched(before) && !matched(after)) {
    ops.push(op(`delete_rp_${kind}_rule_url_path`, rule));
  } else {
    for (const key of URL_PATHS) {
      multi(ops, `set_rp_${kind}_rule_url_path_${key}`, `delete_rp_${kind}_rule_url_path_${key}`, before[key], after[key], inRule);
    }
  }

  const setTarget = kind === "service" ? "set_rp_service_rule_set_backend" : "set_rp_backend_rule_set_server";
  sharedDeleteLeaves(ops, `delete_rp_${kind}_rule_set`, [
    { set: setTarget, before: before.target, after: after.target },
    { set: `set_rp_${kind}_rule_set_redirect_location`, before: before.redirect, after: after.redirect },
  ], rule);
  return ops;
}

// ============================================================================
// Global settings
// ============================================================================

export const HAPROXY_TIMEOUTS = ["check", "client", "connect", "server", "tunnel"] as const;

export interface HaproxyGlobalsDraft {
  max_connections: string;
  tls_version_min: string;
  ssl_bind_ciphers: string[];
  logging: HaproxyLoggingDraft[];
  vrf: string;
  timeout_check: string;
  timeout_client: string;
  timeout_connect: string;
  timeout_server: string;
  timeout_tunnel: string;
}

export function haproxyGlobalsDraft(proxy: LBReverseProxy): HaproxyGlobalsDraft {
  const { global_parameters: params, timeout } = proxy;
  return {
    max_connections: rawText(params.max_connections),
    tls_version_min: rawText(params.tls_version_min),
    ssl_bind_ciphers: rawList(params.ssl_bind_ciphers),
    logging: loggingDrafts(params.logging),
    vrf: rawText(proxy.vrf),
    timeout_check: rawText(timeout.check),
    timeout_client: rawText(timeout.client),
    timeout_connect: rawText(timeout.connect),
    timeout_server: rawText(timeout.server),
    timeout_tunnel: rawText(timeout.tunnel),
  };
}

function readGlobals(draft: HaproxyGlobalsDraft) {
  return {
    max_connections: wholeText(draft.max_connections),
    tls_version_min: text(draft.tls_version_min),
    ssl_bind_ciphers: textList(draft.ssl_bind_ciphers),
    logging: loggingMap(draft.logging),
    vrf: text(draft.vrf),
    timeout_check: wholeText(draft.timeout_check),
    timeout_client: wholeText(draft.timeout_client),
    timeout_connect: wholeText(draft.timeout_connect),
    timeout_server: wholeText(draft.timeout_server),
    timeout_tunnel: wholeText(draft.timeout_tunnel),
  };
}

export function haproxyGlobalsIssue(proxy: LBReverseProxy, draft: HaproxyGlobalsDraft, caps: LBCapabilities): HaproxyIssue | null {
  const { ranges } = caps;
  const timeouts = caps.features.global_timeout.supported && {
    timeout_check: ranges.rp_timeout,
    timeout_client: ranges.rp_timeout,
    timeout_connect: ranges.rp_timeout,
    timeout_server: ranges.rp_timeout,
    timeout_tunnel: ranges.rp_timeout_tunnel,
  };
  return changedNumberIssue(readGlobals(haproxyGlobalsDraft(proxy)), readGlobals(draft), { max_connections: ranges.rp_max_connections, ...timeouts })
    ?? loggingIssue(draft.logging);
}

/** The ops of the global settings; none of them takes a batch item. */
export function haproxyGlobalsSaveOps(proxy: LBReverseProxy, draft: HaproxyGlobalsDraft, caps: LBCapabilities): Op[] {
  const before = readGlobals(haproxyGlobalsDraft(proxy));
  const after = readGlobals(draft);
  const ops: Op[] = [];
  wholeLeaf(ops, "set_rp_global_max_connections", "delete_rp_global_max_connections", before.max_connections, after.max_connections);
  leaf(ops, "set_rp_global_tls_version_min", "delete_rp_global_tls_version_min", before.tls_version_min, after.tls_version_min);
  multi(
    ops, "set_rp_global_ssl_bind_cipher", "delete_rp_global_ssl_bind_cipher", before.ssl_bind_ciphers, after.ssl_bind_ciphers,
    { clearOp: "delete_rp_global_ssl_bind_ciphers" },
  );
  loggingOps(ops, "global", before.logging, after.logging, caps);
  leaf(ops, "set_rp_vrf", "delete_rp_vrf", before.vrf, after.vrf);
  if (caps.features.global_timeout.supported) {
    for (const key of HAPROXY_TIMEOUTS) {
      wholeLeaf(ops, `set_rp_timeout_${key}`, `delete_rp_timeout_${key}`, before[`timeout_${key}`], after[`timeout_${key}`]);
    }
  }
  return ops;
}

// ============================================================================
// Quick setup: one backend and the service that routes to it
// ============================================================================

export interface HaproxyQuickSetupDraft {
  backend: HaproxyBackendDraft;
  service: HaproxyServiceDraft;
}

export function haproxyQuickSetupDraft(proxy: Pick<LBReverseProxy, "backends" | "services">): HaproxyQuickSetupDraft {
  return {
    backend: { ...haproxyBackendDraft(null), name: firstFreeName("backend", proxy.backends.map((item) => item.name), 1) },
    service: { ...haproxyServiceDraft(null), name: firstFreeName("frontend", proxy.services.map((item) => item.name), 1), port: "80" },
  };
}

function quickSetupService({ backend, service }: HaproxyQuickSetupDraft): HaproxyServiceDraft {
  return { ...service, backends: [text(backend.name)] };
}

export function haproxyQuickSetupIssue(
  draft: HaproxyQuickSetupDraft, proxy: Pick<LBReverseProxy, "backends" | "services">, caps: LBCapabilities,
): HaproxyIssue | null {
  const backends = [...proxy.backends, { name: text(draft.backend.name), mode: draft.backend.mode }];
  return haproxyBackendIssue(null, draft.backend, proxy, caps)
    ?? haproxyServiceIssue(null, quickSetupService(draft), backends, proxy.services, caps);
}

/** Both objects in one commit: VyOS refuses either one without the other. */
export function haproxyQuickSetupOps(draft: HaproxyQuickSetupDraft, caps: LBCapabilities): Op[] {
  const named = (name: string, ops: Op[]): Op[] => ops.map((item) => ({ ...item, item_name: text(name) }));
  return [
    ...named(draft.backend.name, haproxyBackendSaveOps(null, draft.backend, caps)),
    ...named(draft.service.name, haproxyServiceSaveOps(null, quickSetupService(draft), caps)),
  ];
}
