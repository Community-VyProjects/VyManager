import type { BatchOperation, HTTPSApiKey, HTTPSCapabilities, HTTPSConfig, HTTPSRangeKey, HTTPSRestOidc } from "./https";
import { withDraftValue } from "../multi-value-drafts";
import { firstRangeIssue, saveIssue, type FieldRangeIssue, type SaveIssue } from "../save-issue";
import { canonicalPrefix, isIPAddressOrCidr, isIPAddressOrLinkLocal } from "../validators/ip-address";
import { hasWhitespaceOrControl, quoteIn } from "../validators/config-value";
import { parseWhole, type NumberRange } from "../validators/number-range";
import { isWebUrl } from "../validators/web-url";
import {
  changedValue,
  firstDuplicate,
  flag,
  leaf,
  multi,
  requiredSecretLeaf,
  secretMaskProblem,
  type SecretMaskProblem,
  secretText,
  text,
  textList,
  textOrNull,
} from "../save-ops";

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

export function httpsRestAuth(capabilities: Capabilities): boolean {
  return feature(capabilities, "api_rest_auth")?.supported === true;
}

/** The values of `certificates verify-client`; empty on a version without the leaf. */
export function httpsVerifyClientModes(capabilities: Capabilities): string[] {
  return stringList(feature(capabilities, "verify_client")?.modes);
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
export type HttpsNumberField =
  | "port" | "bodySize" | "restExpiration" | "restSecretLength" | "expiration" | "secretLength";

/** The served key of each numeric leaf; the REST and GraphQL token leaves have the same bounds. */
const NUMBER_LEAVES = {
  port: "port",
  bodySize: "request_body_size_limit",
  restExpiration: "token_expiration",
  restSecretLength: "secret_length",
  expiration: "token_expiration",
  secretLength: "secret_length",
} as const satisfies Record<HttpsNumberField, HTTPSRangeKey>;

export type HttpsRanges = Record<HttpsNumberField, NumberRange>;

/** The served bounds by form field; null until capabilities load (no save without them). */
export function httpsRanges(capabilities: Pick<HTTPSCapabilities, "ranges"> | null): HttpsRanges | null {
  if (!capabilities) return null;
  const { ranges } = capabilities;
  return {
    port: ranges[NUMBER_LEAVES.port],
    bodySize: ranges[NUMBER_LEAVES.bodySize],
    restExpiration: ranges[NUMBER_LEAVES.restExpiration],
    restSecretLength: ranges[NUMBER_LEAVES.restSecretLength],
    expiration: ranges[NUMBER_LEAVES.expiration],
    secretLength: ranges[NUMBER_LEAVES.secretLength],
  };
}

/** The value the device uses while a numeric leaf is unset. */
export function httpsDefault(capabilities: Pick<HTTPSCapabilities, "defaults"> | null, field: HttpsNumberField): number | null {
  return capabilities ? capabilities.defaults[NUMBER_LEAVES[field]] : null;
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
    rest: { enabled: false, debug: false, strict: false, authentication: { oidc: {} } },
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
  verifyClient: string;
  keys: HTTPSApiKey[];
  restEnabled: boolean;
  restDebug: boolean;
  restStrict: boolean;
  restExpiration: string;
  restSecretLength: string;
  oidcIssuer: string;
  oidcAudience: string;
  oidcJwksUrl: string;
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
    port: text(config.port),
    bodySize: text(config.request_body_size_limit),
    httpRedirect: config.enable_http_redirect,
    tlsVersions: [...config.tls_versions],
    vrf: config.vrf ?? "",
    certificate: config.certificates.certificate ?? "",
    caCertificate: config.certificates.ca_certificate ?? "",
    dhParams: config.certificates.dh_params ?? "",
    verifyClient: config.certificates.verify_client ?? "",
    keys: config.api.keys.map((key) => ({ ...key })),
    restEnabled: rest.enabled,
    restDebug: rest.debug,
    restStrict: rest.strict,
    restExpiration: text(rest.authentication.expiration),
    restSecretLength: text(rest.authentication.secret_length),
    oidcIssuer: rest.authentication.oidc.issuer ?? "",
    oidcAudience: rest.authentication.oidc.audience ?? "",
    oidcJwksUrl: rest.authentication.oidc.jwks_url ?? "",
    graphqlEnabled: graphql.enabled,
    graphqlIntrospection: graphql.introspection,
    graphqlAuthType: graphql.authentication.auth_type ?? "",
    expiration: text(graphql.authentication.expiration),
    secretLength: text(graphql.authentication.secret_length),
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

export type HttpsKeyProblem = "keyIncomplete" | "keyIdUnique" | "keyIdComma" | "keyQuote" | SecretMaskProblem;

/**
 * Why the key in the add boxes cannot join the list; two blank boxes are no key. The batch joins
 * `id,secret`, so the id takes no comma, and the save skips the mask, so a typed mask would never be set.
 */
export function httpsNewKeyProblem(keys: HTTPSApiKey[], id: string, secret: string): HttpsKeyProblem | null {
  const newId = id.trim();
  const newSecret = secretText(secret);
  if (!newId && !newSecret) return null;
  if (!newId || !newSecret) return "keyIncomplete";
  if (keys.some((key) => key.id.trim() === newId)) return "keyIdUnique";
  if (newId.includes(",")) return "keyIdComma";
  if (quoteIn(newId) || quoteIn(newSecret)) return "keyQuote";
  return secretMaskProblem(null, newSecret);
}

/** The keys with the one in the add boxes; unchanged while the boxes are blank or `httpsNewKeyProblem` refuses it. */
export function httpsKeysWithDraft(keys: HTTPSApiKey[], idDraft: string, secretDraft: string): HTTPSApiKey[] {
  if (!idDraft.trim() || httpsNewKeyProblem(keys, idDraft, secretDraft)) return keys;
  return [...keys, { id: idDraft.trim(), key: secretDraft }];
}

/** The form with each add-box text appended to its list. */
export function withDrafts(form: HttpsForm, drafts: HttpsDrafts): HttpsForm {
  return {
    ...form,
    listenAddresses: withDraftValue(form.listenAddresses, drafts.listenAddresses, canonicalPrefix),
    allowClientAddresses: withDraftValue(form.allowClientAddresses, drafts.allowClientAddresses, canonicalPrefix),
    corsOrigins: withDraftValue(form.corsOrigins, drafts.corsOrigins),
    keys: httpsKeysWithDraft(form.keys, drafts.keyId, drafts.keySecret),
  };
}

/** The numeric leaves as the save reads them: the token leaves are unset while their API is off. */
function httpsNumbers(form: HttpsForm): Record<HttpsNumberField, string> {
  return {
    port: form.port,
    bodySize: form.bodySize,
    restExpiration: form.restEnabled ? form.restExpiration : "",
    restSecretLength: form.restEnabled ? form.restSecretLength : "",
    expiration: form.graphqlEnabled ? form.expiration : "",
    secretLength: form.graphqlEnabled ? form.secretLength : "",
  };
}

export type HttpsAddressProblem = "listenAddressInvalid" | "allowClientInvalid";

export type HttpsAuthProblem =
  | "verifyClientNeedsCa" | "jwksNeedsIssuer" | "oidcIssuerInvalid" | "oidcAudienceQuote" | "oidcJwksUrlInvalid"
  | "corsOriginQuote";

/** The OpenID Connect leaves as the save reads them: unset while the REST API is off. */
function httpsOidc(form: HttpsForm): HTTPSRestOidc {
  if (!form.restEnabled) return { issuer: null, audience: null, jwks_url: null };
  return {
    issuer: textOrNull(form.oidcIssuer),
    audience: textOrNull(form.oidcAudience),
    jwks_url: textOrNull(form.oidcJwksUrl),
  };
}

/** The URL an edit gives an OIDC leaf when it is not a web URL, which the router itself does not check; else null. */
function badOidcUrl(before: string | null | undefined, after: string | null | undefined): string | null {
  const url = changedValue(before, after);
  return url && (!isWebUrl(url) || quoteIn(url) || hasWhitespaceOrControl(url)) ? url : null;
}

/** What the API access leaves cannot hold: the two rules the 1.5 commit checks, a changed URL that is none, a quote. */
function httpsAuthProblem(form: HttpsForm, original: HTTPSConfig): SaveIssue<HttpsAuthProblem> | null {
  if (form.verifyClient && !form.caCertificate) return saveIssue("verifyClientNeedsCa");
  const stored = original.api.rest.authentication.oidc;
  const typed = httpsOidc(form);
  if (typed.jwks_url && !typed.issuer) return saveIssue("jwksNeedsIssuer");
  const issuer = badOidcUrl(stored.issuer, typed.issuer);
  if (issuer) return saveIssue("oidcIssuerInvalid", { value: issuer });
  if (typed.audience && quoteIn(typed.audience)) return saveIssue("oidcAudienceQuote");
  const jwksUrl = badOidcUrl(stored.jwks_url, typed.jwks_url);
  if (jwksUrl) return saveIssue("oidcJwksUrlInvalid", { value: jwksUrl });
  const origin = firstRefused(form.corsOrigins, (value) => quoteIn(value) === null);
  return origin === undefined ? null : saveIssue("corsOriginQuote", { value: origin });
}

/** The first filled value of a list the lab validator of its leaf refuses. */
function firstRefused(values: string[], valid: (value: string) => boolean): string | undefined {
  return textList(values).find((value) => !valid(value));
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
  original: HTTPSConfig,
): FieldRangeIssue<HttpsNumberField> | SaveIssue<HttpsKeyProblem | HttpsAddressProblem | HttpsAuthProblem> | null {
  const bad = firstRangeIssue(httpsNumbers(form), ranges);
  if (bad) return bad;
  const typed = withDrafts(form, drafts);
  const listen = firstRefused(typed.listenAddresses, isIPAddressOrLinkLocal);
  if (listen !== undefined) return saveIssue("listenAddressInvalid", { address: listen });
  const client = firstRefused(typed.allowClientAddresses, isIPAddressOrCidr);
  if (client !== undefined) return saveIssue("allowClientInvalid", { address: client });
  const auth = httpsAuthProblem(typed, original);
  if (auth) return auth;
  // The save diffs the keys through a map by id.
  const ids = form.keys.map((key) => key.id);
  if (firstDuplicate(ids) !== null) return saveIssue("keyIdUnique");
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
      verify_client: form.verifyClient || null,
    },
    api: {
      keys: form.keys,
      rest: {
        enabled: form.restEnabled,
        debug: form.restDebug,
        strict: form.restStrict,
        authentication: {
          expiration: parseWhole(numbers.restExpiration),
          secret_length: parseWhole(numbers.restSecretLength),
          oidc: httpsOidc(form),
        },
      },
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

export type HttpsCutOff = "clientCertificate" | "restOff" | "noApiKey";

/**
 * Why no request of VyManager gets through once the edit is committed; null when nothing in it says so.
 * VyManager sends no client certificate (a router that requires one answers 400), talks to the REST
 * API, which 1.5 only runs with an `api rest` node, and signs in with an API key.
 */
export function httpsCutOff(original: HTTPSConfig, updated: HTTPSConfig, restContainer: boolean): HttpsCutOff | null {
  if (changedValue(original.certificates.verify_client, updated.certificates.verify_client) === "required") {
    return "clientCertificate";
  }
  if (restContainer && original.api.rest.enabled && !updated.api.rest.enabled) return "restOff";
  return original.api.keys.length > 0 && updated.api.keys.length === 0 ? "noApiKey" : null;
}

/** Trim every field the save diffs, so the loaded and edited configs compare. */
function normalizeHttpsConfig(config: HTTPSConfig): HTTPSConfig {
  const { rest, graphql } = config.api;
  const { oidc } = rest.authentication;
  return {
    listen_addresses: textList(config.listen_addresses),
    allow_client_addresses: textList(config.allow_client_addresses),
    port: config.port ?? null,
    request_body_size_limit: config.request_body_size_limit ?? null,
    tls_versions: textList(config.tls_versions),
    vrf: textOrNull(config.vrf),
    enable_http_redirect: config.enable_http_redirect,
    certificates: {
      certificate: textOrNull(config.certificates.certificate),
      ca_certificate: textOrNull(config.certificates.ca_certificate),
      dh_params: textOrNull(config.certificates.dh_params),
      verify_client: textOrNull(config.certificates.verify_client),
    },
    api: {
      keys: config.api.keys.map((key) => ({ id: key.id.trim(), key: secretText(key.key) })),
      rest: {
        enabled: rest.enabled,
        debug: rest.debug,
        strict: rest.strict,
        authentication: {
          expiration: rest.authentication.expiration ?? null,
          secret_length: rest.authentication.secret_length ?? null,
          oidc: {
            issuer: textOrNull(oidc.issuer),
            audience: textOrNull(oidc.audience),
            jwks_url: textOrNull(oidc.jwks_url),
          },
        },
      },
      graphql: {
        enabled: graphql.enabled,
        introspection: graphql.introspection,
        authentication: {
          auth_type: textOrNull(graphql.authentication.auth_type),
          expiration: graphql.authentication.expiration ?? null,
          secret_length: graphql.authentication.secret_length ?? null,
        },
        cors_allow_origins: textList(graphql.cors_allow_origins),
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
    !!config.certificates.verify_client ||
    apiConfigured(config)
  );
}

function diffKeys(ops: BatchOperation[], before: HTTPSConfig, after: HTTPSConfig): void {
  const stored = new Set(before.api.keys.map((key) => key.id));
  const edited = new Map(after.api.keys.map((key) => [key.id, key.key]));
  if (edited.size === 0 && stored.size > 0) {
    ops.push({ op: "delete_api_keys" });
    return;
  }
  for (const id of stored) {
    if (!edited.has(id)) ops.push({ op: "delete_api_key", value: id });
  }
  for (const [id, key] of edited) requiredSecretLeaf(ops, "set_api_key", key, id);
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
  flag(ops, "set_api_debug", "delete_api_debug", was.debug, now.debug);
  flag(ops, "set_api_strict", "delete_api_strict", was.strict, now.strict);
  const wasAuth = was.authentication;
  const nowAuth = now.authentication;
  leaf(ops, "set_api_rest_auth_expiration", "delete_api_rest_auth_expiration", wasAuth.expiration, nowAuth.expiration);
  leaf(ops, "set_api_rest_auth_secret_length", "delete_api_rest_auth_secret_length",
    wasAuth.secret_length, nowAuth.secret_length);
  leaf(ops, "set_api_rest_auth_oidc_issuer", "delete_api_rest_auth_oidc_issuer", wasAuth.oidc.issuer, nowAuth.oidc.issuer);
  leaf(ops, "set_api_rest_auth_oidc_audience", "delete_api_rest_auth_oidc_audience",
    wasAuth.oidc.audience, nowAuth.oidc.audience);
  leaf(ops, "set_api_rest_auth_oidc_jwks_url", "delete_api_rest_auth_oidc_jwks_url",
    wasAuth.oidc.jwks_url, nowAuth.oidc.jwks_url);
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
    leaf(ops, "set_api_graphql_auth_type", "delete_api_graphql_auth_type",
      wasAuth.auth_type, now.authentication.auth_type);
    flag(ops, "set_api_graphql_introspection", "delete_api_graphql_introspection",
      was.enabled && was.introspection, now.introspection);
    leaf(ops, "set_api_graphql_auth_expiration", "delete_api_graphql_auth_expiration",
      wasAuth.expiration, now.authentication.expiration);
    leaf(ops, "set_api_graphql_auth_secret_length", "delete_api_graphql_auth_secret_length",
      wasAuth.secret_length, now.authentication.secret_length);
  }

  // 1.4 CORS is an api child. 1.5 CORS lives under graphql, so it goes with
  // the graphql node and is only emitted while GraphQL is on.
  if (!corsIndependent && !now.enabled) return;
  const wasCors = corsIndependent || was.enabled ? was.cors_allow_origins : [];
  multi(ops, "set_api_cors_allow_origin", "delete_api_cors_allow_origin",
    wasCors, now.cors_allow_origins, { clearOp: "delete_api_cors_allow_origins" });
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
  multi(ops, "set_listen_address", "delete_listen_address",
    before.listen_addresses, after.listen_addresses, { clearOp: "delete_listen_addresses", key: canonicalPrefix });
  multi(
    ops,
    "set_allow_client_address",
    "delete_allow_client_address",
    before.allow_client_addresses,
    after.allow_client_addresses,
    { clearOp: "delete_allow_client_addresses", key: canonicalPrefix },
  );
  leaf(ops, "set_port", "delete_port", before.port, after.port);
  leaf(ops, "set_request_body_size_limit", "delete_request_body_size_limit",
    before.request_body_size_limit, after.request_body_size_limit);
  multi(ops, "set_tls_version", "delete_tls_version",
    before.tls_versions, after.tls_versions, { clearOp: "delete_tls_versions" });
  leaf(ops, "set_vrf", "delete_vrf", before.vrf, after.vrf);
  flag(ops, "set_enable_http_redirect", "delete_enable_http_redirect",
    before.enable_http_redirect, after.enable_http_redirect);
  leaf(ops, "set_certificates_certificate", "delete_certificates_certificate",
    before.certificates.certificate, after.certificates.certificate);
  leaf(ops, "set_certificates_ca_certificate", "delete_certificates_ca_certificate",
    before.certificates.ca_certificate, after.certificates.ca_certificate);
  leaf(ops, "set_certificates_dh_params", "delete_certificates_dh_params",
    before.certificates.dh_params, after.certificates.dh_params);
  leaf(ops, "set_certificates_verify_client", "delete_certificates_verify_client",
    before.certificates.verify_client, after.certificates.verify_client);

  if (!apiConfigured(after)) {
    if (apiConfigured(before)) ops.push({ op: "delete_api" });
    return ops;
  }
  diffKeys(ops, before, after);
  diffRest(ops, before, after, options.restContainer === true);
  diffGraphql(ops, before, after, options.corsIndependent === true);
  return ops;
}
