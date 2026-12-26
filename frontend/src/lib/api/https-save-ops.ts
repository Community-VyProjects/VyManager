import type { BatchOperation, HTTPSApiKey, HTTPSCapabilities, HTTPSConfig } from "./https";
import { withPendingValue } from "../multi-value-pending";
import { saveIssue, type SaveIssue } from "../save-issue";
import { canonicalPrefix } from "../validators/ip-address";
import { firstRangeProblem, parseWhole, type NumberRange, type RangeProblem } from "../validators/number-range";
import { isAllowClient } from "./ntp-save-ops";
import { isListenAddress } from "./ssh-save-ops";

/** API keys load from GET /config as this mask; the save never sends it. */
export const MASKED_SECRET = "***";

type Capabilities = Pick<HTTPSCapabilities, "features"> | null | undefined;

function feature(capabilities: Capabilities, name: string): Record<string, unknown> | null {
  const value = capabilities?.features?.[name];
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function httpsCorsIndependent(capabilities: Capabilities): boolean {
  return feature(capabilities, "api_cors")?.cors_scope === "api";
}

export function httpsRestContainer(capabilities: Capabilities): boolean {
  return feature(capabilities, "api_rest")?.supported === true;
}

export function httpsTlsVersions(capabilities: Capabilities): string[] {
  return stringList(feature(capabilities, "tls_version")?.options);
}

export function httpsGraphqlAuthTypes(capabilities: Capabilities): string[] {
  return stringList(feature(capabilities, "api_graphql_auth")?.auth_types);
}

export function httpsTlsDefaults(capabilities: Capabilities): string[] {
  return stringList(feature(capabilities, "tls_version")?.defaults);
}

/** The numeric leaves of the form. */
export type HttpsNumberField = "port" | "bodySize" | "expiration" | "secretLength";

type Bound = "min" | "max" | "default";

/** Where capabilities serve each numeric leaf: the feature and the prefix of its bound keys. */
const NUMBER_LEAVES: Record<HttpsNumberField, { feature: string; prefix: string }> = {
  port: { feature: "port", prefix: "" },
  bodySize: { feature: "request_body_size_limit", prefix: "" },
  expiration: { feature: "api_graphql_auth", prefix: "token_expiration_" },
  secretLength: { feature: "api_graphql_auth", prefix: "secret_length_" },
};

const NUMBER_FIELDS = Object.keys(NUMBER_LEAVES) as HttpsNumberField[];

export type HttpsRanges = Record<HttpsNumberField, NumberRange>;

function served(capabilities: Capabilities, field: HttpsNumberField, bound: Bound): number | null {
  const leaf = NUMBER_LEAVES[field];
  const value = feature(capabilities, leaf.feature)?.[`${leaf.prefix}${bound}`];
  return typeof value === "number" ? value : null;
}

/** The served bounds of every numeric leaf; null until capabilities serve them all (no save without them). */
export function httpsRanges(capabilities: Capabilities): HttpsRanges | null {
  const ranges: Partial<HttpsRanges> = {};
  for (const field of NUMBER_FIELDS) {
    const min = served(capabilities, field, "min");
    const max = served(capabilities, field, "max");
    if (min === null || max === null) return null;
    ranges[field] = { min, max };
  }
  return ranges as HttpsRanges;
}

/** The value the device uses while a numeric leaf is unset. */
export function httpsDefault(capabilities: Capabilities, field: HttpsNumberField): number | null {
  return served(capabilities, field, "default");
}

export interface HttpsSaveOptions {
  capsReady?: boolean;
  corsIndependent?: boolean;
  restContainer?: boolean;
}

export const EMPTY_HTTPS_CONFIG: HTTPSConfig = {
  listen_addresses: [],
  allow_client_addresses: [],
  port: null,
  request_body_size_limit: null,
  tls_versions: [],
  vrf: null,
  enable_http_redirect: false,
  certificates: {},
  api: {
    keys: [],
    graphql: { enabled: false, introspection: false, authentication: {}, cors_allow_origins: [] },
    rest: { enabled: false, debug: false, strict: false },
  },
};

/** The config as the dialog edits it: numeric leaves are the typed text. */
export interface HttpsForm {
  listenAddresses: string[];
  allowClientAddresses: string[];
  port: string;
  bodySize: string;
  httpRedirect: boolean;
  tlsVersions: string[];
  vrf: string;
  certificate: string;
  caCertificate: string;
  dhParams: string;
  keys: HTTPSApiKey[];
  restEnabled: boolean;
  restDebug: boolean;
  restStrict: boolean;
  graphqlEnabled: boolean;
  graphqlIntrospection: boolean;
  graphqlAuthType: string;
  expiration: string;
  secretLength: string;
  corsOrigins: string[];
}

export function httpsForm(config: HTTPSConfig): HttpsForm {
  const { rest, graphql } = config.api;
  return {
    listenAddresses: [...config.listen_addresses],
    allowClientAddresses: [...config.allow_client_addresses],
    port: num(config.port),
    bodySize: num(config.request_body_size_limit),
    httpRedirect: config.enable_http_redirect,
    tlsVersions: [...config.tls_versions],
    vrf: config.vrf ?? "",
    certificate: config.certificates.certificate ?? "",
    caCertificate: config.certificates.ca_certificate ?? "",
    dhParams: config.certificates.dh_params ?? "",
    keys: config.api.keys.map((key) => ({ ...key })),
    restEnabled: rest.enabled,
    restDebug: rest.debug,
    restStrict: rest.strict,
    graphqlEnabled: graphql.enabled,
    graphqlIntrospection: graphql.introspection,
    graphqlAuthType: graphql.authentication.auth_type ?? "",
    expiration: num(graphql.authentication.expiration),
    secretLength: num(graphql.authentication.secret_length),
    corsOrigins: [...graphql.cors_allow_origins],
  };
}

/** Text typed into an add box but never added; merged into the form on save. */
export interface HttpsDrafts {
  listenAddresses: string;
  allowClientAddresses: string;
  corsOrigins: string;
  keyId: string;
  keySecret: string;
}

export const NO_DRAFTS: HttpsDrafts = {
  listenAddresses: "",
  allowClientAddresses: "",
  corsOrigins: "",
  keyId: "",
  keySecret: "",
};

export type HttpsKeyProblem = "keyIncomplete" | "keyIdUnique" | "keyIdComma" | "keySecretMasked";

/**
 * Why the key in the add boxes cannot join the list; two blank boxes are no key. The batch joins
 * `id,secret`, so the id takes no comma, and the save skips the mask, so a typed mask would never be set.
 */
export function httpsNewKeyProblem(keys: HTTPSApiKey[], id: string, secret: string): HttpsKeyProblem | null {
  const newId = id.trim();
  const newSecret = secret.trim();
  if (!newId && !newSecret) return null;
  if (!newId || !newSecret) return "keyIncomplete";
  if (keys.some((key) => key.id.trim() === newId)) return "keyIdUnique";
  if (newId.includes(",")) return "keyIdComma";
  return newSecret === MASKED_SECRET ? "keySecretMasked" : null;
}

/** The keys with the one in the add boxes; unchanged while the boxes are blank or `httpsNewKeyProblem` refuses it. */
export function httpsKeysWithTyped(keys: HTTPSApiKey[], id: string, secret: string): HTTPSApiKey[] {
  if (!id.trim() || httpsNewKeyProblem(keys, id, secret)) return keys;
  return [...keys, { id: id.trim(), key: secret.trim() }];
}

/** The form with each pending add-box text appended to its list. */
export function withDrafts(form: HttpsForm, drafts: HttpsDrafts): HttpsForm {
  return {
    ...form,
    listenAddresses: withPendingValue(form.listenAddresses, drafts.listenAddresses),
    allowClientAddresses: withPendingValue(form.allowClientAddresses, drafts.allowClientAddresses),
    corsOrigins: withPendingValue(form.corsOrigins, drafts.corsOrigins),
    keys: httpsKeysWithTyped(form.keys, drafts.keyId, drafts.keySecret),
  };
}

/** The numeric leaves as the save reads them: the token leaves are unset while GraphQL is off. */
function httpsNumbers(form: HttpsForm): Record<HttpsNumberField, string> {
  return {
    port: form.port,
    bodySize: form.bodySize,
    expiration: form.graphqlEnabled ? form.expiration : "",
    secretLength: form.graphqlEnabled ? form.secretLength : "",
  };
}

export type HttpsAddressProblem = "listenAddressInvalid" | "allowClientInvalid";

/** The first filled value of a list the lab validator of its leaf refuses. */
function firstRefused(values: string[], valid: (value: string) => boolean): string | undefined {
  return cleanList(values).find((value) => !valid(value));
}

/**
 * Why the form with its add-box text cannot be saved: a numeric field outside its bounds, or a
 * message key with the values it names. Both labs take a `listen-address` as `ip-address` or
 * `ipv6-link-local`, and an `allow-client address` as `ip-address` or `ip-cidr` (host bits allowed).
 */
export function httpsProblem(
  form: HttpsForm,
  drafts: HttpsDrafts,
  ranges: HttpsRanges,
): RangeProblem<HttpsNumberField> | SaveIssue<HttpsKeyProblem | HttpsAddressProblem> {
  const bad = firstRangeProblem(httpsNumbers(form), ranges);
  if (bad) return bad;
  const typed = withDrafts(form, drafts);
  const listen = firstRefused(typed.listenAddresses, isListenAddress);
  if (listen !== undefined) return saveIssue("listenAddressInvalid", { address: listen });
  const client = firstRefused(typed.allowClientAddresses, isAllowClient);
  if (client !== undefined) return saveIssue("allowClientInvalid", { address: client });
  // The save diffs the keys through a map by id.
  const ids = form.keys.map((key) => key.id.trim());
  if (new Set(ids).size !== ids.length) return saveIssue("keyIdUnique");
  const key = httpsNewKeyProblem(form.keys, drafts.keyId, drafts.keySecret);
  return key && saveIssue(key);
}

/** The config a checked form saves. Blank numeric text is an unset leaf. */
export function httpsFormConfig(form: HttpsForm): HTTPSConfig {
  const numbers = httpsNumbers(form);
  return {
    listen_addresses: form.listenAddresses,
    allow_client_addresses: form.allowClientAddresses,
    port: parseWhole(numbers.port),
    request_body_size_limit: parseWhole(numbers.bodySize),
    tls_versions: form.tlsVersions,
    vrf: form.vrf || null,
    enable_http_redirect: form.httpRedirect,
    certificates: {
      certificate: form.certificate || null,
      ca_certificate: form.caCertificate || null,
      dh_params: form.dhParams || null,
    },
    api: {
      keys: form.keys,
      rest: { enabled: form.restEnabled, debug: form.restDebug, strict: form.restStrict },
      graphql: {
        enabled: form.graphqlEnabled,
        introspection: form.graphqlIntrospection,
        authentication: {
          auth_type: form.graphqlEnabled ? form.graphqlAuthType || null : null,
          expiration: parseWhole(numbers.expiration),
          secret_length: parseWhole(numbers.secretLength),
        },
        cors_allow_origins: form.corsOrigins,
      },
    },
  };
}

function cleanList(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function num(value: number | null | undefined): string {
  return value == null ? "" : String(value);
}

/** Trim every field the save diffs, so the loaded and edited configs compare. */
function normalizeHttpsConfig(config: HTTPSConfig): HTTPSConfig {
  const graphql = config.api.graphql;
  return {
    listen_addresses: cleanList(config.listen_addresses),
    allow_client_addresses: cleanList(config.allow_client_addresses),
    port: config.port ?? null,
    request_body_size_limit: config.request_body_size_limit ?? null,
    tls_versions: cleanList(config.tls_versions),
    vrf: text(config.vrf) || null,
    enable_http_redirect: config.enable_http_redirect,
    certificates: {
      certificate: text(config.certificates.certificate) || null,
      ca_certificate: text(config.certificates.ca_certificate) || null,
      dh_params: text(config.certificates.dh_params) || null,
    },
    api: {
      keys: config.api.keys.map((key) => ({ id: key.id.trim(), key: key.key.trim() })),
      rest: { ...config.api.rest },
      graphql: {
        enabled: graphql.enabled,
        introspection: graphql.introspection,
        authentication: {
          auth_type: text(graphql.authentication.auth_type) || null,
          expiration: graphql.authentication.expiration ?? null,
          secret_length: graphql.authentication.secret_length ?? null,
        },
        cors_allow_origins: cleanList(graphql.cors_allow_origins),
      },
    },
  };
}

function apiConfigured(config: HTTPSConfig): boolean {
  return (
    config.api.keys.length > 0 ||
    config.api.rest.enabled ||
    config.api.rest.debug ||
    config.api.rest.strict ||
    config.api.graphql.enabled ||
    config.api.graphql.cors_allow_origins.length > 0
  );
}

export function httpsConfigured(config: HTTPSConfig): boolean {
  return (
    config.listen_addresses.length > 0 ||
    config.allow_client_addresses.length > 0 ||
    config.port != null ||
    config.request_body_size_limit != null ||
    config.tls_versions.length > 0 ||
    !!config.vrf ||
    config.enable_http_redirect ||
    !!config.certificates.certificate ||
    !!config.certificates.ca_certificate ||
    !!config.certificates.dh_params ||
    apiConfigured(config)
  );
}

/** Each value under its compare key; the first spelling of a key is the one kept. */
function byKey(values: string[], key: (value: string) => string): Map<string, string> {
  const map = new Map<string, string>();
  for (const value of values) {
    if (!map.has(key(value))) map.set(key(value), value);
  }
  return map;
}

/**
 * A multi leaf: deletes for the stored values that left, sets for the new ones, and the node delete
 * when the list was emptied. Values are compared by `key` (an address by its canonical form, so
 * `2001:DB8::1` is the stored `2001:db8::1`); a delete names the stored spelling.
 */
function diffList(
  ops: BatchOperation[],
  before: string[],
  after: string[],
  setOp: string,
  deleteOp: string,
  deleteAllOp: string,
  key: (value: string) => string = (value) => value,
): void {
  if (after.length === 0 && before.length > 0) {
    ops.push({ op: deleteAllOp });
    return;
  }
  const stored = byKey(before, key);
  const wanted = byKey(after, key);
  for (const [k, value] of stored) {
    if (!wanted.has(k)) ops.push({ op: deleteOp, value });
  }
  for (const [k, value] of wanted) {
    if (!stored.has(k)) ops.push({ op: setOp, value });
  }
}

function diffValue(
  ops: BatchOperation[],
  before: string,
  after: string,
  setOp: string,
  deleteOp: string,
): void {
  if (before === after) return;
  ops.push(after ? { op: setOp, value: after } : { op: deleteOp });
}

function diffFlag(
  ops: BatchOperation[],
  before: boolean,
  after: boolean,
  setOp: string,
  deleteOp: string,
): void {
  if (before !== after) ops.push({ op: after ? setOp : deleteOp });
}

function diffKeys(ops: BatchOperation[], before: HTTPSConfig, after: HTTPSConfig): void {
  const stored = new Map(before.api.keys.map((key) => [key.id, key.key]));
  const edited = new Map(after.api.keys.map((key) => [key.id, key.key]));
  if (edited.size === 0 && stored.size > 0) {
    ops.push({ op: "delete_api_keys" });
    return;
  }
  for (const id of stored.keys()) {
    if (!edited.has(id)) ops.push({ op: "delete_api_key", value: id });
  }
  for (const [id, key] of edited) {
    // A masked key is the stored one, unchanged.
    if (key === MASKED_SECRET || !key || stored.get(id) === key) continue;
    ops.push({ op: "set_api_key", value: `${id},${key}` });
  }
}

function diffRest(
  ops: BatchOperation[],
  before: HTTPSConfig,
  after: HTTPSConfig,
  restContainer: boolean,
): void {
  const was = before.api.rest;
  const now = after.api.rest;
  if (restContainer) {
    if (was.enabled && !now.enabled) {
      ops.push({ op: "delete_api_rest" });
      return;
    }
    if (!now.enabled) return;
    if (!was.enabled) ops.push({ op: "set_api_rest" });
  }
  diffFlag(ops, was.debug, now.debug, "set_api_debug", "delete_api_debug");
  diffFlag(ops, was.strict, now.strict, "set_api_strict", "delete_api_strict");
}

function diffGraphql(
  ops: BatchOperation[],
  before: HTTPSConfig,
  after: HTTPSConfig,
  corsIndependent: boolean,
): void {
  const was = before.api.graphql;
  const now = after.api.graphql;
  if (was.enabled && !now.enabled) {
    ops.push({ op: "delete_api_graphql" });
  } else if (now.enabled) {
    if (!was.enabled) ops.push({ op: "set_api_graphql" });
    const wasAuth = was.enabled ? was.authentication : {};
    diffValue(
      ops,
      text(wasAuth.auth_type),
      text(now.authentication.auth_type),
      "set_api_graphql_auth_type",
      "delete_api_graphql_auth_type",
    );
    diffFlag(
      ops,
      was.enabled && was.introspection,
      now.introspection,
      "set_api_graphql_introspection",
      "delete_api_graphql_introspection",
    );
    diffValue(
      ops,
      num(wasAuth.expiration),
      num(now.authentication.expiration),
      "set_api_graphql_auth_expiration",
      "delete_api_graphql_auth_expiration",
    );
    diffValue(
      ops,
      num(wasAuth.secret_length),
      num(now.authentication.secret_length),
      "set_api_graphql_auth_secret_length",
      "delete_api_graphql_auth_secret_length",
    );
  }

  // 1.4 CORS is an api child. 1.5 CORS lives under graphql, so it goes with
  // the graphql node and is only emitted while GraphQL is on.
  if (!corsIndependent && !now.enabled) return;
  const wasCors = corsIndependent || was.enabled ? was.cors_allow_origins : [];
  diffList(
    ops,
    wasCors,
    now.cors_allow_origins,
    "set_api_cors_allow_origin",
    "delete_api_cors_allow_origin",
    "delete_api_cors_allow_origins",
  );
}

/**
 * Ops that turn the loaded config into the edited one. Only changed leaves
 * are sent, so a masked API key and leaves the screen does not show survive.
 */
export function buildHttpsSaveOps(
  original: HTTPSConfig,
  updated: HTTPSConfig,
  options: HttpsSaveOptions = {},
): BatchOperation[] {
  if (options.capsReady !== true) {
    throw new Error("HTTPS capabilities are required before save");
  }
  const before = normalizeHttpsConfig(original);
  const after = normalizeHttpsConfig(updated);

  if (!httpsConfigured(after)) {
    return httpsConfigured(before) ? [{ op: "delete_https" }] : [];
  }

  const ops: BatchOperation[] = [];
  diffList(ops, before.listen_addresses, after.listen_addresses,
    "set_listen_address", "delete_listen_address", "delete_listen_addresses", canonicalPrefix);
  diffList(ops, before.allow_client_addresses, after.allow_client_addresses,
    "set_allow_client_address", "delete_allow_client_address", "delete_allow_client_addresses", canonicalPrefix);
  diffValue(ops, num(before.port), num(after.port), "set_port", "delete_port");
  diffValue(ops, num(before.request_body_size_limit), num(after.request_body_size_limit),
    "set_request_body_size_limit", "delete_request_body_size_limit");
  diffList(ops, before.tls_versions, after.tls_versions,
    "set_tls_version", "delete_tls_version", "delete_tls_versions");
  diffValue(ops, text(before.vrf), text(after.vrf), "set_vrf", "delete_vrf");
  diffFlag(ops, before.enable_http_redirect, after.enable_http_redirect,
    "set_enable_http_redirect", "delete_enable_http_redirect");
  diffValue(ops, text(before.certificates.certificate), text(after.certificates.certificate),
    "set_certificates_certificate", "delete_certificates_certificate");
  diffValue(ops, text(before.certificates.ca_certificate), text(after.certificates.ca_certificate),
    "set_certificates_ca_certificate", "delete_certificates_ca_certificate");
  diffValue(ops, text(before.certificates.dh_params), text(after.certificates.dh_params),
    "set_certificates_dh_params", "delete_certificates_dh_params");

  if (!apiConfigured(after)) {
    if (apiConfigured(before)) ops.push({ op: "delete_api" });
    return ops;
  }
  diffKeys(ops, before, after);
  diffRest(ops, before, after, options.restContainer === true);
  diffGraphql(ops, before, after, options.corsIndependent === true);
  return ops;
}
