import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { apiClient } from "./client";
import {
  lbService,
  type BatchOperation,
  type LBBackend,
  type LBBackendRule,
  type LBCapabilities,
  type LBFeatureKey,
  type LBReverseProxy,
  type LBService,
  type LBServiceRule,
} from "./load-balancing";
import {
  acceptingAddresses,
  backendDeleteIssue,
  emptyServerDraft,
  haproxyBackendDraft,
  haproxyBackendIssue,
  haproxyBackendSaveOps,
  haproxyGlobalsDraft,
  haproxyGlobalsIssue,
  haproxyGlobalsSaveOps,
  haproxyQuickSetupDraft,
  haproxyQuickSetupIssue,
  haproxyQuickSetupOps,
  haproxyRuleDraft,
  haproxyRuleIssue,
  haproxyRuleSaveOps,
  haproxyServiceDraft,
  haproxyServiceIssue,
  haproxyServiceSaveOps,
  healthCheckNames,
  HTTP_CHECK,
  listenAddressChoices,
  ruleTargetNames,
  shownHealthCheck,
  usesSsl,
  withListenAddresses,
  type HaproxyBackendDraft,
  type HaproxyIssue,
  type HaproxyRule,
  type HaproxyRuleContext,
  type HaproxyRuleDraft,
  type HaproxyServerDraft,
  type HaproxyServiceDraft,
} from "./load-balancing-save-ops";

const V15_FEATURES: LBFeatureKey[] = [
  "http_compression", "server_check_port", "listen_address_accept_proxy", "backend_rule_wildcard_domain", "wan_rule_groups",
  "global_timeout", "service_timeout", "http_server_close", "backend_tunnel_timeout", "wan_only_default_route",
];
const port = { min: 1, max: 65535 };

/** What the backend serves, as far as the HAProxy screens read it. */
function capabilities(v15: boolean): LBCapabilities {
  const features = Object.fromEntries([
    ...["reverse_proxy", "wan"].map((key) => [key, { supported: true, description: "" }]),
    ...V15_FEATURES.map((key) => [key, { supported: v15, description: "" }]),
  ]);
  return {
    version: v15 ? "1.5" : "1.4",
    rp_key: v15 ? "haproxy" : "reverse-proxy",
    features,
    values: { health_checks: ["ldap", "mysql", "redis", "smtp"], log_format_variables: ["c", "ci", "cp", "o", "ST", "Tr"] },
    defaults: { rp_mode: "http", rp_log_level: "err" },
    ranges: {
      rp_max_connections: { min: 1, max: 2000000 }, rp_timeout: { min: 1, max: 3600 }, rp_server_port: port, rp_service_port: port,
      rp_expect_status: { min: 200, max: 399 }, rp_inspect_delay: port, rp_rule_id: { min: 1, max: 10000 },
      ...(v15 ? { rp_server_check_port: port, rp_timeout_tunnel: { min: 1, max: 86400 } } : {}),
    },
  } as unknown as LBCapabilities;
}
const V14 = capabilities(false);
const V15 = capabilities(true);

const BACKEND: LBBackend = {
  name: "web", description: "d", balance: "round-robin", mode: "http", health_check: null,
  http_check: { method: "get", uri: "/health", expect: { status: "0200", string: null } },
  http_response_headers: { "X-A": "a b" }, http_server_close: true, logging: { daemon: { level: "info" }, local0: { level: null } },
  ssl: { ca_certificate: "CA", no_verify: false }, timeout: { check: "010", connect: "5", server: "6", tunnel: "7" },
  servers: [
    { name: "s1", address: "192.0.2.1", port: "080", backup: true, check: true, check_port: "81", send_proxy: true, send_proxy_v2: false },
    { name: "s2", address: "192.0.2.2", port: "80", backup: false, check: false, check_port: null, send_proxy: false, send_proxy_v2: false },
  ],
  rules: [],
};
const SERVICE: LBService = {
  name: "fe", description: "d", mode: "http", port: "0443",
  listen_addresses: [{ address: "192.0.2.10", accept_proxy: true }, { address: "2001:db8::1", accept_proxy: false }],
  backends: ["web"], redirect_http_to_https: true, ssl: { certificates: ["c1", "c2"] },
  http_compression: { algorithm: "gzip", mime_types: ["text/html", "text/css"] }, http_response_headers: { "X-A": "a" },
  logging: { daemon: { level: "info" } }, tcp_request: { inspect_delay: "500" }, timeout: { client: "20" }, rules: [],
};
const NO_SETTINGS: LBReverseProxy = {
  configured: true, global_parameters: { max_connections: null, ssl_bind_ciphers: [], tls_version_min: null, logging: {} },
  timeout: { check: null, client: null, connect: null, server: null, tunnel: null }, vrf: null, backends: [], services: [],
};
const RULE: LBServiceRule = {
  rule_id: "010", domain_name: ["a.example"], wildcard_domain: true, ssl: "ssl-fc-sni",
  url_path: { begin: ["/a"], end: ["/b"], exact: ["/c"] }, set: { backend: "web", redirect_location: null },
};
const BACKEND_RULE: LBBackendRule = { ...RULE, set: { server: "s1", redirect_location: null } };

const names = (ops: BatchOperation[]) => ops.map((item) => item.op);
const problem = (issue: HaproxyIssue | null) => issue?.problem ?? null;

const backendOps = (over: Partial<HaproxyBackendDraft>, original: LBBackend | null = BACKEND, caps = V15) =>
  haproxyBackendSaveOps(original, { ...haproxyBackendDraft(original), ...over }, caps);
const backendIssue = (over: Partial<HaproxyBackendDraft>, original: LBBackend | null = BACKEND, services: LBService[] = [], caps = V15) =>
  haproxyBackendIssue(original, { ...haproxyBackendDraft(original), ...over }, { backends: [BACKEND], services }, caps);
const server = (over: Partial<HaproxyServerDraft> = {}): HaproxyServerDraft => ({ ...emptyServerDraft(), name: "n1", address: "192.0.2.9", port: "80", ...over });
const newBackend = (over: Partial<HaproxyBackendDraft> = {}) => ({ name: "new", servers: [server()], ...over });

const serviceOps = (over: Partial<HaproxyServiceDraft>, original: LBService | null = SERVICE, caps = V15) =>
  haproxyServiceSaveOps(original, { ...haproxyServiceDraft(original), ...over }, caps);
const TCP_BACKEND = { ...BACKEND, name: "tcp", mode: "tcp" };
const serviceIssue = (over: Partial<HaproxyServiceDraft>, original: LBService | null = SERVICE, caps = V15) =>
  haproxyServiceIssue(original, { ...haproxyServiceDraft(original), ...over }, [BACKEND, TCP_BACKEND], [SERVICE], caps);

let posts: { item_name: string; operations: BatchOperation[] }[] = [];
mock.method(apiClient, "post", async (_url: string, body: { item_name: string; operations: BatchOperation[] }) => {
  posts.push(body);
  return { success: true };
});
beforeEach(() => {
  posts = [];
});

describe("HAProxy backend save", () => {
  it("sends nothing for an untouched form, padded numbers included", async () => {
    for (const caps of [V14, V15]) assert.deepEqual(backendOps({}, BACKEND, caps), []);
    assert.deepEqual(backendOps({ timeout_check: "10", expect_status: "200", description: " d " }), []);
    await lbService.saveBackend(BACKEND, haproxyBackendDraft(BACKEND), V15);
    assert.deepEqual(posts, []);
  });

  it("creates every leaf of a full form", () => {
    const ops = haproxyBackendSaveOps(null, haproxyBackendDraft(BACKEND), V15);
    assert.deepEqual(ops, [
      { op: "create_rp_backend" },
      { op: "set_rp_backend_description", value: "d" },
      { op: "set_rp_backend_mode", value: "http" },
      { op: "set_rp_backend_balance", value: "round-robin" },
      { op: "set_rp_backend_http_check" },
      { op: "set_rp_backend_http_check_method", value: "get" },
      { op: "set_rp_backend_http_check_uri", value: "/health" },
      { op: "set_rp_backend_http_check_expect_status", value: "200" },
      { op: "set_rp_backend_http_response_header", value: "X-A|a b" },
      { op: "set_rp_backend_http_server_close" },
      { op: "set_rp_backend_logging_facility_level", value: "daemon|info" },
      { op: "set_rp_backend_logging_facility_level", value: "local0|err" },
      { op: "set_rp_backend_ssl_ca_certificate", value: "CA" },
      { op: "set_rp_backend_timeout_check", value: "10" },
      { op: "set_rp_backend_timeout_connect", value: "5" },
      { op: "set_rp_backend_timeout_server", value: "6" },
      { op: "set_rp_backend_timeout_tunnel", value: "7" },
      { op: "create_rp_backend_server", value: "s1" },
      { op: "set_rp_backend_server_address", value: "s1|192.0.2.1" },
      { op: "set_rp_backend_server_port", value: "s1|80" },
      { op: "set_rp_backend_server_backup", value: "s1" },
      { op: "set_rp_backend_server_check", value: "s1" },
      { op: "set_rp_backend_server_check_port", value: "s1|81" },
      { op: "set_rp_backend_server_send_proxy", value: "s1" },
      { op: "create_rp_backend_server", value: "s2" },
      { op: "set_rp_backend_server_address", value: "s2|192.0.2.2" },
      { op: "set_rp_backend_server_port", value: "s2|80" },
    ]);
  });

  it("deletes what an emptied form cleared, and only the server that was removed", () => {
    const [first] = haproxyBackendDraft(BACKEND).servers;
    const ops = backendOps({
      ...haproxyBackendDraft(null), name: "web", servers: [{ ...first, backup: false, check_port: " ", proxy: "" }],
    });
    assert.deepEqual(ops, [
      { op: "delete_rp_backend_description" },
      { op: "delete_rp_backend_mode" },
      { op: "delete_rp_backend_balance" },
      { op: "delete_rp_backend_http_check" },
      { op: "delete_rp_backend_http_response_header", value: "X-A" },
      { op: "delete_rp_backend_http_server_close" },
      { op: "delete_rp_backend_logging" },
      { op: "delete_rp_backend_ssl" },
      { op: "delete_rp_backend_timeout_check" },
      { op: "delete_rp_backend_timeout_connect" },
      { op: "delete_rp_backend_timeout_server" },
      { op: "delete_rp_backend_timeout_tunnel" },
      { op: "delete_rp_backend_server", value: "s2" },
      { op: "delete_rp_backend_server_backup", value: "s1" },
      { op: "delete_rp_backend_server_check_port", value: "s1" },
      { op: "delete_rp_backend_server_send_proxy", value: "s1" },
    ]);
  });

  it("edits a server in place, and its check takes the check port along", () => {
    const [first, second] = haproxyBackendDraft(BACKEND).servers;
    assert.deepEqual(backendOps({ servers: [{ ...first, address: "192.0.2.7", check: false, proxy: "v2" }, second] }), [
      { op: "set_rp_backend_server_address", value: "s1|192.0.2.7" },
      { op: "delete_rp_backend_server_check", value: "s1" },
      { op: "delete_rp_backend_server_send_proxy", value: "s1" },
      { op: "set_rp_backend_server_send_proxy_v2", value: "s1" },
    ]);
  });

  it("keeps one of the leaves VyOS refuses together", () => {
    assert.deepEqual(backendOps({ expect: "string", expect_string: "OK" }), [
      { op: "delete_rp_backend_http_check_expect" },
      { op: "set_rp_backend_http_check_expect_string", value: "OK" },
    ]);
    assert.deepEqual(backendOps({ ssl: "no-verify" }), [
      { op: "delete_rp_backend_ssl_ca_certificate" },
      { op: "set_rp_backend_ssl_no_verify" },
    ]);
    const unverified = { ...BACKEND, ssl: { ca_certificate: null, no_verify: true } };
    assert.deepEqual(backendOps({ ssl: "ca-certificate", ca_certificate: "CA" }, unverified), [
      { op: "set_rp_backend_ssl_ca_certificate", value: "CA" },
      { op: "delete_rp_backend_ssl_no_verify" },
    ]);
    const tcp = { ...BACKEND, mode: "tcp", http_response_headers: {}, http_server_close: false };
    assert.deepEqual(backendOps({ health_check: "redis" }, tcp), [
      { op: "set_rp_backend_health_check", value: "redis" },
      { op: "delete_rp_backend_http_check" },
    ]);
  });

  it("deletes what the new mode refuses", () => {
    assert.deepEqual(names(backendOps({ mode: "tcp" })), [
      "set_rp_backend_mode", "delete_rp_backend_http_response_header", "delete_rp_backend_http_server_close",
    ]);
    const redis = { ...BACKEND, mode: "tcp", health_check: "redis", http_check: null, http_response_headers: {}, http_server_close: false };
    const turned = { ...haproxyBackendDraft(redis), mode: "" };
    assert.equal(shownHealthCheck(redis, turned, V15), "");
    assert.deepEqual(names(haproxyBackendSaveOps(redis, turned, V15)), ["delete_rp_backend_mode", "delete_rp_backend_health_check"]);
    assert.deepEqual(healthCheckNames("", V15), [HTTP_CHECK]);
    assert.ok(healthCheckNames("tcp", V15).includes("redis"));
  });

  it("neither changes nor drops a leaf this device or the mode does not show", () => {
    const tcp = { ...BACKEND, mode: "tcp" };
    assert.deepEqual(backendOps({ headers: [], http_server_close: false }, tcp), []);
    const [first, second] = haproxyBackendDraft(BACKEND).servers;
    assert.deepEqual(backendOps({ timeout_tunnel: "", http_server_close: false, servers: [{ ...first, check_port: "9" }, second] }, BACKEND, V14), []);
  });

  it("logs a facility at the default level when its level is cleared, and drops one facility alone", () => {
    assert.deepEqual(backendOps({ logging: [{ facility: "daemon", level: "" }] }), [
      { op: "delete_rp_backend_logging_facility", value: "local0" },
      { op: "set_rp_backend_logging_facility_level", value: "daemon|err" },
    ]);
    // The stored level is the default already.
    const logged = { ...BACKEND, logging: { daemon: { level: "err" } } };
    assert.deepEqual(backendOps({ logging: [{ facility: "daemon", level: "" }] }, logged), []);
  });
});

describe("SSL of a backend and a service", () => {
  it("is not the bare node", () => {
    for (const ssl of [null, { ca_certificate: null, no_verify: false }, { certificates: [] }]) assert.equal(usesSsl(ssl), false, JSON.stringify(ssl));
    for (const ssl of [{ ca_certificate: "CA", no_verify: false }, { ca_certificate: null, no_verify: true }, { certificates: ["c1"] }]) {
      assert.equal(usesSsl(ssl), true, JSON.stringify(ssl));
    }
  });
});

describe("HAProxy backend check", () => {
  it("passes a new backend and an untouched stored one, whatever is stored", () => {
    assert.equal(backendIssue(newBackend(), null), null);
    const odd: LBBackend = {
      ...BACKEND, description: "x".repeat(300), http_response_headers: { "X-1": null }, timeout: { ...BACKEND.timeout, check: "99999" },
      http_check: { method: null, uri: "bad", expect: { status: null, string: "a b" } }, logging: { authpriv: { level: "all" } },
      servers: [{ ...BACKEND.servers[0], name: "a b", address: null, port: null }],
    };
    assert.equal(backendIssue({}, odd), null);
    assert.equal(backendIssue({ balance: "" }, odd), null);
  });

  it("refuses the values HAProxy or VyOS refuses", () => {
    const cases: [Partial<HaproxyBackendDraft>, string][] = [
      [{ name: " " }, "backendNameRequired"],
      [{ name: "a b" }, "nameInvalid"],
      [{ name: "web " }, "alreadyConfigured"],
      [{ description: "it's" }, "descriptionQuote"],
      [{ servers: [] }, "serverRequired"],
      [{ servers: [emptyServerDraft()] }, "serverRequired"],
      [{ servers: [server({ name: " " })] }, "serverNameRequired"],
      [{ servers: [server({ name: "s 1" })] }, "serverNameInvalid"],
      [{ servers: [server({ name: "a+b" })] }, "serverNameInvalid"],
      [{ servers: [server(), server()] }, "duplicateName"],
      [{ servers: [server({ address: "" })] }, "addressRequired"],
      [{ servers: [server({ address: "web.example" })] }, "addressInvalid"],
      [{ servers: [server({ port: "" })] }, "portRequired"],
      [{ servers: [server({ port: "64e" })] }, "rangeError"],
      [{ servers: [server({ check: true, check_port: "0" })] }, "rangeError"],
      [{ health_check: HTTP_CHECK, check_uri: "health" }, "checkUriInvalid"],
      [{ health_check: HTTP_CHECK, check_uri: "/a\\" }, "checkUriBackslash"],
      [{ health_check: HTTP_CHECK, expect: "string", expect_string: " " }, "expectRequired"],
      [{ health_check: HTTP_CHECK, expect: "string", expect_string: "a b" }, "expectStringInvalid"],
      [{ health_check: HTTP_CHECK, expect: "string", expect_string: "a#b" }, "expectStringInvalid"],
      [{ health_check: HTTP_CHECK, expect: "string", expect_string: "a\\\\\\" }, "expectStringBackslash"],
      [{ health_check: HTTP_CHECK, expect: "status", expect_status: "400" }, "rangeError"],
      [{ ssl: "ca-certificate" }, "caRequired"],
      [{ timeout_check: "3601" }, "rangeError"],
      [{ headers: [{ name: "", value: "x" }] }, "headerNameRequired"],
      [{ headers: [{ name: "X-1", value: "x" }] }, "headerNameInvalid"],
      [{ headers: [{ name: "X-A", value: " " }] }, "headerValueRequired"],
      [{ headers: [{ name: "X-A", value: "x".repeat(257) }] }, "headerValueInvalid"],
      [{ headers: [{ name: "X-A", value: "é" }] }, "headerValueInvalid"],
      [{ headers: [{ name: "X-A", value: "50%" }] }, "headerValuePercent"],
      [{ headers: [{ name: "X-A", value: "a" }, { name: "X-A", value: "b" }] }, "duplicateName"],
      [{ logging: [{ facility: "", level: "info" }] }, "facilityRequired"],
    ];
    for (const [over, expected] of cases) assert.equal(problem(backendIssue(newBackend(over), null)), expected, JSON.stringify(over));
    assert.equal(backendIssue(newBackend({ servers: [server({ name: "web.1" }), server({ name: "a:b" })] }), null), null);
  });

  it("takes a header value HAProxy can read as a log format", () => {
    const issue = (value: string) => problem(backendIssue(newBackend({ headers: [{ name: "X-A", value }] }), null));
    for (const value of ["50%%", "50%% off", "%[src]", "%[int(1),add(2)]", "%{+Q}o", "%ci", "%ci:%cp", "%ci-x", "%(n)ci", "%(n){+X}Tr", "a\\b", "a\\\\"]) {
      assert.equal(issue(value), null, value);
    }
    for (const value of ["50%", "50%off", "50% off", "%C3%A9", "%[src", "%[]", "%cix", "%{+Q", "%%%"]) assert.equal(issue(value), "headerValuePercent", value);
    for (const value of ["a\\", "\\", "a\\\\\\"]) assert.equal(issue(value), "headerValueBackslash", value);
  });

  it("names the row and the field", () => {
    const issue = backendIssue(newBackend({ servers: [server(), server({ name: "n2", port: "65536" })] }), null);
    assert.deepEqual(issue, { problem: "rangeError", params: port, field: "port", row: { kind: "server", n: 2, name: "n2" } });
  });

  it("checks no field that is hidden", () => {
    const hidden = { servers: [server({ check: false, check_port: "0" })], check_uri: "bad", expect: "string" as const, mode: "tcp", headers: [{ name: "1", value: "" }] };
    assert.equal(backendIssue(newBackend(hidden), null), null);
  });

  it("refuses TCP mode while a service in HTTP mode uses the backend, from its backends or a rule", () => {
    const routed = { ...SERVICE, name: "routed", mode: null, backends: [], rules: [RULE] };
    const tcp = { ...SERVICE, name: "tcp", mode: "tcp" };
    assert.deepEqual(backendIssue({ mode: "tcp" }, BACKEND, [SERVICE, routed, tcp])?.names, ["fe", "routed"]);
    assert.equal(backendIssue({ mode: "tcp" }, BACKEND, [tcp]), null);
    assert.equal(backendIssue({ balance: "" }, { ...BACKEND, mode: "tcp" }, [SERVICE]), null);
  });

  it("refuses to remove a server a rule names, or a backend a service names", () => {
    const ruled = { ...BACKEND, rules: [BACKEND_RULE] };
    const [first, second] = haproxyBackendDraft(ruled).servers;
    assert.deepEqual(backendIssue({ servers: [second] }, ruled), { problem: "serverInUse", params: { name: "s1" }, names: ["010"] });
    assert.equal(backendIssue({ servers: [first] }, ruled), null);
    assert.deepEqual(backendDeleteIssue([SERVICE], "web")?.names, ["fe"]);
    assert.equal(backendDeleteIssue([SERVICE], "other"), null);
  });
});

describe("HAProxy service save", () => {
  it("sends nothing for an untouched form", () => {
    for (const caps of [V14, V15]) assert.deepEqual(serviceOps({}, SERVICE, caps), []);
    assert.deepEqual(serviceOps({ port: "443", listen_addresses: ["192.0.2.10", "2001:DB8:0::1"] }), []);
  });

  it("creates every leaf of a full form", () => {
    assert.deepEqual(haproxyServiceSaveOps(null, haproxyServiceDraft(SERVICE), V15), [
      { op: "create_rp_service" },
      { op: "set_rp_service_description", value: "d" },
      { op: "set_rp_service_mode", value: "http" },
      { op: "set_rp_service_port", value: "443" },
      { op: "set_rp_service_listen_address", value: "192.0.2.10" },
      { op: "set_rp_service_listen_address", value: "2001:db8::1" },
      { op: "set_rp_service_listen_address_accept_proxy", value: "192.0.2.10" },
      { op: "set_rp_service_backend", value: "web" },
      { op: "set_rp_service_redirect_http_to_https" },
      { op: "set_rp_service_ssl_certificate", value: "c1" },
      { op: "set_rp_service_ssl_certificate", value: "c2" },
      { op: "set_rp_service_http_compression_algorithm", value: "gzip" },
      { op: "set_rp_service_http_compression_mime_type", value: "text/html" },
      { op: "set_rp_service_http_compression_mime_type", value: "text/css" },
      { op: "set_rp_service_http_response_header", value: "X-A|a" },
      { op: "set_rp_service_logging_facility_level", value: "daemon|info" },
      { op: "set_rp_service_tcp_request_inspect_delay", value: "500" },
      { op: "set_rp_service_timeout_client", value: "20" },
    ]);
  });

  it("deletes what an emptied form cleared; the port stays", () => {
    assert.deepEqual(serviceOps({ ...haproxyServiceDraft(null), name: "fe" }), [
      { op: "delete_rp_service_description" },
      { op: "delete_rp_service_mode" },
      { op: "delete_rp_service_listen_address", value: "192.0.2.10" },
      { op: "delete_rp_service_listen_address", value: "2001:db8::1" },
      { op: "delete_rp_service_backend", value: "web" },
      { op: "delete_rp_service_redirect_http_to_https" },
      { op: "delete_rp_service_ssl" },
      { op: "delete_rp_service_http_compression" },
      { op: "delete_rp_service_http_response_header", value: "X-A" },
      { op: "delete_rp_service_logging" },
      { op: "delete_rp_service_tcp_request" },
      { op: "delete_rp_service_timeout" },
    ]);
  });

  it("changes accept-proxy without touching its address, under the stored spelling", () => {
    assert.deepEqual(serviceOps({ listen_addresses: ["192.0.2.10", "2001:DB8::1"], accept_proxy: ["2001:DB8::1"] }), [
      { op: "delete_rp_service_listen_address_accept_proxy", value: "192.0.2.10" },
      { op: "set_rp_service_listen_address_accept_proxy", value: "2001:db8::1" },
    ]);
    assert.deepEqual(serviceOps({ accept_proxy: [], timeout_client: "", http_compression_algorithm: "" }, SERVICE, V14), []);
  });

  it("saves the accept-proxy ticks it shows when an address is typed again in another spelling", () => {
    const ticked = { ...SERVICE, listen_addresses: [{ address: "2001:db8::1", accept_proxy: true }] };
    const removed = withListenAddresses(haproxyServiceDraft(ticked), []);
    assert.deepEqual(removed.accept_proxy, []);
    const typed = withListenAddresses(removed, ["2001:DB8::1"]);
    assert.deepEqual(acceptingAddresses(typed), []);
    assert.deepEqual(haproxyServiceSaveOps(ticked, typed, V15), [{ op: "delete_rp_service_listen_address_accept_proxy", value: "2001:db8::1" }]);
    // Ticked again, it is what is stored.
    const again = { ...typed, accept_proxy: ["2001:DB8::1"] };
    assert.deepEqual(acceptingAddresses(again), ["2001:DB8::1"]);
    assert.deepEqual(haproxyServiceSaveOps(ticked, again, V15), []);
    // A change to another address keeps the tick.
    assert.deepEqual(withListenAddresses(again, ["2001:db8::1", "192.0.2.1"]).accept_proxy, ["2001:DB8::1"]);
  });

  it("suggests the router's own addresses HAProxy can listen on", () => {
    assert.deepEqual(listenAddressChoices(["192.0.2.1", "fe80::1", "2001:db8::1"], ["2001:DB8::1"]), ["192.0.2.1"]);
  });

  it("diffs lists per value, and drops headers and compression with HTTP mode", () => {
    assert.deepEqual(serviceOps({ ssl_certificates: ["c2"], http_compression_mime_types: ["text/html"] }), [
      { op: "delete_rp_service_ssl_certificate", value: "c1" },
      { op: "delete_rp_service_http_compression_mime_type", value: "text/css" },
    ]);
    assert.deepEqual(names(serviceOps({ mode: "tcp" })), [
      "set_rp_service_mode", "delete_rp_service_http_compression", "delete_rp_service_http_response_header",
    ]);
  });
});

describe("HAProxy service check", () => {
  it("refuses the values HAProxy or VyOS refuses", () => {
    const cases: [Partial<HaproxyServiceDraft>, string][] = [
      [{ name: "" }, "serviceNameRequired"],
      [{ name: "fe" }, "alreadyConfigured"],
      [{ port: " " }, "portRequired"],
      [{ port: "1e3" }, "rangeError"],
      [{ inspect_delay: "0" }, "rangeError"],
      [{ timeout_client: "3601" }, "rangeError"],
      [{ listen_addresses: ["fe80::1%eth0"] }, "addressLinkLocal"],
      [{ listen_addresses: ["FEBF::1"] }, "addressLinkLocal"],
      [{ listen_addresses: ["192.0.2.1%eth0"] }, "addressInvalid"],
      [{ listen_addresses: ["web.example"] }, "addressInvalid"],
      [{ backends: ["gone"] }, "notConfigured"],
      [{ backends: ["tcp"] }, "backendModeMismatch"],
      [{ http_compression_algorithm: "gzip" }, "compressionIncomplete"],
      [{ http_compression_mime_types: ["text/html"] }, "compressionIncomplete"],
      [{ http_compression_algorithm: "gzip", http_compression_mime_types: ["html"] }, "mimeTypeInvalid"],
    ];
    for (const [over, expected] of cases) assert.equal(problem(serviceIssue({ name: "new", port: "80", ...over }, null)), expected, JSON.stringify(over));
    assert.equal(serviceIssue({ name: "new", port: "80", mode: "tcp", backends: ["tcp", "web"] }, null), null);
  });

  it("checks every backend, those of the rules too, when a service turns to HTTP mode", () => {
    const tcp = { ...SERVICE, mode: "tcp", backends: ["web"], rules: [{ ...RULE, set: { backend: "tcp", redirect_location: null } }] };
    assert.deepEqual(serviceIssue({ mode: "" }, tcp)?.names, ["tcp"]);
    // A mismatch or a missing backend that is stored does not block another edit.
    assert.equal(serviceIssue({ description: "x" }, { ...SERVICE, backends: ["tcp", "gone"] }), null);
  });
});

describe("HAProxy rules", () => {
  const context = (over: Partial<HaproxyRuleContext> = {}): HaproxyRuleContext =>
    ({ kind: "service", rules: [RULE], targets: [BACKEND, TCP_BACKEND], mode: null, ...over });
  const inBackend = context({ kind: "backend", targets: BACKEND.servers });
  const issue = (original: HaproxyRule | null, over: Partial<HaproxyRuleDraft>, ctx = context(), caps = V15) =>
    problem(haproxyRuleIssue(original, { ...haproxyRuleDraft(original, "20"), ...over }, ctx, caps));
  const ops = (original: HaproxyRule | null, over: Partial<HaproxyRuleDraft>, kind: "service" | "backend" = "service", caps = V15) =>
    haproxyRuleSaveOps(kind, original, { ...haproxyRuleDraft(original, "20"), ...over }, caps);

  it("offers only the server names a rule takes, and every backend", () => {
    const targets = [{ name: "web.1" }, { name: "s1" }];
    assert.deepEqual(ruleTargetNames(context({ kind: "backend", targets })), ["s1"]);
    assert.deepEqual(ruleTargetNames(context()), ["web", "tcp"]);
  });

  it("sends nothing for an untouched rule, and a full new one under its plain number", () => {
    assert.deepEqual(ops(RULE, {}), []);
    for (const [kind, rule, setTarget] of [["service", RULE, "set_backend|web"], ["backend", BACKEND_RULE, "set_server|s1"]] as const) {
      const [leaf, target] = setTarget.split("|");
      assert.deepEqual(haproxyRuleSaveOps(kind, null, haproxyRuleDraft(rule), V15), [
        { op: `create_rp_${kind}_rule`, value: "10" },
        { op: `set_rp_${kind}_rule_domain_name`, value: "10|a.example" },
        { op: `set_rp_${kind}_rule_wildcard_domain`, value: "10" },
        { op: `set_rp_${kind}_rule_ssl`, value: "10|ssl-fc-sni" },
        { op: `set_rp_${kind}_rule_url_path_begin`, value: "10|/a" },
        { op: `set_rp_${kind}_rule_url_path_end`, value: "10|/b" },
        { op: `set_rp_${kind}_rule_url_path_exact`, value: "10|/c" },
        { op: `set_rp_${kind}_rule_${leaf}`, value: `10|${target}` },
      ]);
    }
  });

  it("deletes cleared leaves under the stored number, and never the rule", () => {
    assert.deepEqual(ops(RULE, { domain_names: [], wildcard_domain: false, ssl: "", url_path_begin: [] }), [
      { op: "delete_rp_service_rule_domain_name", value: "010|a.example" },
      { op: "delete_rp_service_rule_wildcard_domain", value: "010" },
      { op: "delete_rp_service_rule_ssl", value: "010" },
      { op: "delete_rp_service_rule_url_path_begin", value: "010|/a" },
    ]);
    assert.deepEqual(ops(RULE, { url_path_begin: [], url_path_end: [], url_path_exact: [] }), [{ op: "delete_rp_service_rule_url_path", value: "010" }]);
    assert.deepEqual(ops(RULE, { wildcard_domain: false }, "service", V14), []);
  });

  it("switches the action, and keeps a stored second action the dialog does not show", () => {
    assert.deepEqual(ops(RULE, { action: "redirect", redirect_location: "/new" }), [
      { op: "delete_rp_service_rule_set", value: "010" },
      { op: "set_rp_service_rule_set_redirect_location", value: "010|/new" },
    ]);
    const both = { ...RULE, set: { backend: "web", redirect_location: "/r" } };
    assert.deepEqual(ops(both, { target: "other" }), [{ op: "set_rp_service_rule_set_backend", value: "010|other" }]);
  });

  it("refuses a taken number, in any padding, and one outside the served range", () => {
    assert.equal(issue(null, { rule_id: "0010" }), "alreadyConfigured");
    assert.equal(issue(null, { rule_id: "10001" }), "rangeError");
    assert.equal(issue(null, { rule_id: "" }), "ruleNumberRequired");
  });

  it("refuses the rules HAProxy refuses and those VyOS leaves out", () => {
    const routed = { action: "target" as const, target: "web" };
    const redirect = { action: "redirect" as const, redirect_location: "/new" };
    const domain = { domain_names: ["a.example"] };
    const path = { url_path_begin: ["/a"] };
    const cases: [Partial<HaproxyRuleDraft>, string | null, HaproxyRuleContext?][] = [
      [domain, "actionRequired"],
      [{ ...domain, action: "target" }, "targetRequired"],
      [{ ...domain, action: "redirect" }, "redirectRequired"],
      [routed, "conditionRequired"],
      [{ ...routed, ssl: "ssl-fc-sni" }, "sslNeedsDomain"],
      [{ ...routed, ...path, wildcard_domain: true }, "wildcardNeedsDomain"],
      [{ ...routed, domain_names: ["*.example"] }, "domainInvalid"],
      [{ ...routed, url_path_end: [".php"] }, "urlPathInvalid"],
      [{ ...routed, url_path_exact: ["/"] }, "urlPathInvalid"],
      [{ ...path, action: "redirect", redirect_location: "https://x.example" }, "urlPathInvalid"],
      [{ ...domain, action: "target", target: "gone" }, "notConfigured"],
      [{ ...domain, action: "target", target: "tcp" }, "backendModeMismatch"],
      [{ ...domain, action: "target", target: "tcp" }, null, context({ mode: "tcp" })],
      [{ ...routed, ...domain }, null],
      [{ ...redirect, ...domain }, null],
      [{ ...path, action: "target", target: "s1" }, "serverNeedsDomain", inBackend],
      [{ ...domain, ...redirect }, "redirectNeedsPath", inBackend],
      [{ ...redirect, url_path_exact: ["/"] }, null, inBackend],
      [{ ...domain, action: "target", target: "s1" }, null, inBackend],
    ];
    for (const [over, expected, ctx] of cases) assert.equal(issue(null, over, ctx), expected, JSON.stringify(over));
  });

  it("lets a stored fault stay while another leaf changes", () => {
    const bare = { ...RULE, domain_name: [], wildcard_domain: false, ssl: "ssl-fc-sni", url_path: { begin: [], end: [], exact: [] }, set: { backend: null, redirect_location: null } };
    assert.equal(issue(bare, { ssl: "req-ssl-sni" }), null);
    assert.equal(issue(RULE, { action: "" }), "actionRequired");
  });

  it("deletes one rule and leaves the numbers of the others", async () => {
    await lbService.deleteProxyRule("service", "fe", "010");
    assert.deepEqual(posts, [{ item_name: "fe", operations: [{ op: "delete_rp_service_rule", value: "010" }] }]);
  });
});

describe("HAProxy global settings", () => {
  const FULL: LBReverseProxy = {
    ...NO_SETTINGS, vrf: "red",
    global_parameters: { max_connections: "0100", ssl_bind_ciphers: ["a", "b"], tls_version_min: "1.2", logging: { daemon: { level: "info" } } },
    timeout: { check: "1", client: "2", connect: "3", server: "4", tunnel: "5" },
  };
  const timeouts = ["check", "client", "connect", "server", "tunnel"];

  it("diffs both ways", () => {
    assert.deepEqual(haproxyGlobalsSaveOps(FULL, haproxyGlobalsDraft(FULL), V15), []);
    assert.deepEqual(names(haproxyGlobalsSaveOps(NO_SETTINGS, haproxyGlobalsDraft(FULL), V15)), [
      "set_rp_global_max_connections", "set_rp_global_tls_version_min", "set_rp_global_ssl_bind_cipher", "set_rp_global_ssl_bind_cipher",
      "set_rp_global_logging_facility_level", "set_rp_vrf", ...timeouts.map((key) => `set_rp_timeout_${key}`),
    ]);
    assert.deepEqual(names(haproxyGlobalsSaveOps(FULL, haproxyGlobalsDraft(NO_SETTINGS), V15)), [
      "delete_rp_global_max_connections", "delete_rp_global_tls_version_min", "delete_rp_global_ssl_bind_ciphers",
      "delete_rp_global_logging", "delete_rp_vrf", ...timeouts.map((key) => `delete_rp_timeout_${key}`),
    ]);
    assert.deepEqual(haproxyGlobalsSaveOps(FULL, { ...haproxyGlobalsDraft(FULL), ssl_bind_ciphers: ["b"] }, V15), [
      { op: "delete_rp_global_ssl_bind_cipher", value: "a" },
    ]);
  });

  it("sends and checks no timeout where the device has none", () => {
    const draft = { ...haproxyGlobalsDraft(NO_SETTINGS), timeout_tunnel: "86401" };
    assert.deepEqual(haproxyGlobalsSaveOps(NO_SETTINGS, draft, V14), []);
    assert.equal(haproxyGlobalsIssue(NO_SETTINGS, draft, V14), null);
    assert.equal(problem(haproxyGlobalsIssue(NO_SETTINGS, draft, V15)), "rangeError");
  });
});

describe("HAProxy quick setup", () => {
  it("creates a backend and the service that routes to it in one batch", async () => {
    const draft = haproxyQuickSetupDraft({ backends: [{ ...BACKEND, name: "backend1" }], services: [] });
    assert.deepEqual([draft.backend.name, draft.service.name], ["backend2", "frontend1"]);
    draft.backend.servers = [server(), emptyServerDraft()];
    draft.service.listen_addresses = [" "];
    assert.equal(haproxyQuickSetupIssue(draft, NO_SETTINGS, V15), null);
    await lbService.quickSetup(draft, V15);
    assert.deepEqual(posts, [{ item_name: "", operations: haproxyQuickSetupOps(draft, V15) }]);
    assert.deepEqual(posts[0].operations, [
      { op: "create_rp_backend", item_name: "backend2" },
      { op: "create_rp_backend_server", value: "n1", item_name: "backend2" },
      { op: "set_rp_backend_server_address", value: "n1|192.0.2.9", item_name: "backend2" },
      { op: "set_rp_backend_server_port", value: "n1|80", item_name: "backend2" },
      { op: "create_rp_service", item_name: "frontend1" },
      { op: "set_rp_service_port", value: "80", item_name: "frontend1" },
      { op: "set_rp_service_backend", value: "backend2", item_name: "frontend1" },
    ]);
  });

  it("refuses an HTTP service over its own TCP backend", () => {
    const draft = haproxyQuickSetupDraft(NO_SETTINGS);
    draft.backend = { ...draft.backend, mode: "tcp", servers: [server()] };
    assert.equal(problem(haproxyQuickSetupIssue(draft, NO_SETTINGS, V15)), "backendModeMismatch");
    draft.service.mode = "tcp";
    assert.equal(haproxyQuickSetupIssue(draft, NO_SETTINGS, V15), null);
  });
});
