import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EMPTY_HTTPS_CONFIG,
  NO_DRAFTS,
  buildHttpsSaveOps,
  httpsConfigured,
  httpsCorsIndependent,
  httpsDefault,
  httpsForm,
  httpsFormConfig,
  httpsGraphqlAuthTypes,
  httpsKeysWithTyped,
  httpsNewKeyProblem,
  httpsProblem,
  httpsRanges,
  httpsRestContainer,
  httpsTlsDefaults,
  httpsTlsVersions,
  withDrafts,
  type HttpsForm,
  type HttpsRanges,
} from "./https-save-ops";
import { httpsService, type BatchOperation, type HTTPSConfig } from "./https";
import { caughtMessage } from "../api-error";
import { MASKED_SECRET } from "../save-ops";

const V15 = { capsReady: true, corsIndependent: false, restContainer: true };
const V14 = { capsReady: true, corsIndependent: true, restContainer: false };

function api(partial: Partial<HTTPSConfig["api"]> = {}): HTTPSConfig["api"] {
  return {
    keys: [],
    rest: { enabled: false, debug: false, strict: false },
    graphql: {
      enabled: false,
      introspection: false,
      authentication: {},
      cors_allow_origins: [],
    },
    ...partial,
  };
}

function config(overrides: Partial<HTTPSConfig> = {}): HTTPSConfig {
  return {
    listen_addresses: [],
    allow_client_addresses: [],
    tls_versions: [],
    enable_http_redirect: false,
    certificates: {},
    api: api(),
    ...overrides,
  };
}

function graphql(partial: Partial<HTTPSConfig["api"]["graphql"]>): HTTPSConfig["api"]["graphql"] {
  return {
    enabled: true,
    introspection: false,
    authentication: { auth_type: "key" },
    cors_allow_origins: [],
    ...partial,
  };
}

// The bounds both labs serve.
const RANGES: HttpsRanges = {
  port: { min: 1, max: 65535 },
  bodySize: { min: 1, max: 256 },
  expiration: { min: 60, max: 31536000 },
  secretLength: { min: 16, max: 65535 },
};

// What the lab returns: keys masked, graphql type key, REST on.
const LOADED = config({
  port: 8443,
  listen_addresses: ["192.0.2.1"],
  tls_versions: ["1.2", "1.3"],
  api: api({
    keys: [
      { id: "vym", key: MASKED_SECRET },
      { id: "ops", key: MASKED_SECRET },
    ],
    rest: { enabled: true, debug: false, strict: false },
    graphql: graphql({ introspection: true, cors_allow_origins: ["https://a.example"] }),
  }),
});

function edit(change: (draft: HTTPSConfig) => void): HTTPSConfig {
  const draft = structuredClone(LOADED);
  change(draft);
  return draft;
}

describe("buildHttpsSaveOps", () => {
  it("sends nothing for an untouched save", () => {
    assert.deepEqual(buildHttpsSaveOps(LOADED, structuredClone(LOADED), V15), []);
  });

  it("never sends a masked key and keeps it when other leaves change", () => {
    const ops = buildHttpsSaveOps(LOADED, edit((d) => { d.port = 443; }), V15);
    assert.deepEqual(ops, [{ op: "set_port", value: "443" }]);
    assert.equal(JSON.stringify(ops).includes(MASKED_SECRET), false);
  });

  it("sets only new or replaced keys and deletes removed ids", () => {
    const ops = buildHttpsSaveOps(LOADED, edit((d) => {
      d.api.keys = [
        { id: "vym", key: MASKED_SECRET },
        { id: "ops", key: "rotated" },
        { id: "new", key: "fresh" },
      ];
    }), V15);
    assert.deepEqual(ops, [
      { op: "set_api_key", value: "ops,rotated" },
      { op: "set_api_key", value: "new,fresh" },
    ]);

    const removed = buildHttpsSaveOps(LOADED, edit((d) => {
      d.api.keys = [{ id: "ops", key: MASKED_SECRET }];
    }), V15);
    assert.deepEqual(removed, [{ op: "delete_api_key", value: "vym" }]);
  });

  it("deletes the key list when every key is removed", () => {
    const ops = buildHttpsSaveOps(LOADED, edit((d) => { d.api.keys = []; }), V15);
    assert.deepEqual(ops, [{ op: "delete_api_keys" }]);
  });

  it("diffs multi-value leaves value by value", () => {
    const ops = buildHttpsSaveOps(LOADED, edit((d) => {
      d.listen_addresses = ["192.0.2.2"];
      d.tls_versions = ["1.3"];
      d.allow_client_addresses = ["10.0.0.0/8"];
    }), V15);
    assert.deepEqual(ops, [
      { op: "delete_listen_address", value: "192.0.2.1" },
      { op: "set_listen_address", value: "192.0.2.2" },
      { op: "set_allow_client_address", value: "10.0.0.0/8" },
      { op: "delete_tls_version", value: "1.2" },
    ]);

    const cleared = buildHttpsSaveOps(LOADED, edit((d) => {
      d.listen_addresses = [];
      d.tls_versions = [];
    }), V15);
    assert.deepEqual(cleared, [{ op: "delete_listen_addresses" }, { op: "delete_tls_versions" }]);
  });

  it("deletes a cleared single value and sets a changed one", () => {
    const ops = buildHttpsSaveOps(
      config({ port: 8443, vrf: "mgmt", certificates: { certificate: "srv" } }),
      config({ vrf: "blue", certificates: { ca_certificate: "ca" }, enable_http_redirect: true }),
      V15,
    );
    assert.deepEqual(ops, [
      { op: "delete_port" },
      { op: "set_vrf", value: "blue" },
      { op: "set_enable_http_redirect" },
      { op: "delete_certificates_certificate" },
      { op: "set_certificates_ca_certificate", value: "ca" },
    ]);
  });

  it("drops the whole graphql node when GraphQL is turned off on 1.5", () => {
    const ops = buildHttpsSaveOps(LOADED, edit((d) => {
      d.api.graphql = { enabled: false, introspection: false, authentication: {}, cors_allow_origins: [] };
    }), V15);
    assert.deepEqual(ops, [{ op: "delete_api_graphql" }]);
  });

  it("creates graphql with its type before the other graphql leaves", () => {
    const ops = buildHttpsSaveOps(
      config({ api: api({ keys: [{ id: "vym", key: MASKED_SECRET }] }) }),
      config({
        api: api({
          keys: [{ id: "vym", key: MASKED_SECRET }],
          graphql: graphql({
            authentication: { auth_type: "token", expiration: 600 },
            cors_allow_origins: ["https://x.example"],
          }),
        }),
      }),
      V15,
    );
    assert.deepEqual(ops, [
      { op: "set_api_graphql" },
      { op: "set_api_graphql_auth_type", value: "token" },
      { op: "set_api_graphql_auth_expiration", value: "600" },
      { op: "set_api_cors_allow_origin", value: "https://x.example" },
    ]);
  });

  it("enables GraphQL with no type as a bare graphql node", () => {
    const ops = buildHttpsSaveOps(
      config({ port: 8443 }),
      config({ port: 8443, api: api({ graphql: graphql({ authentication: {} }) }) }),
      V15,
    );
    assert.deepEqual(ops, [{ op: "set_api_graphql" }]);
  });

  it("keeps an unset auth type unset and deletes the type when reset to default", () => {
    const loaded = config({ api: api({ graphql: graphql({ authentication: {} }) }) });
    assert.deepEqual(buildHttpsSaveOps(loaded, structuredClone(loaded), V15), []);
    const reset = buildHttpsSaveOps(LOADED, edit((d) => {
      d.api.graphql.authentication = { auth_type: null };
    }), V15);
    assert.deepEqual(reset, [{ op: "delete_api_graphql_auth_type" }]);
  });

  it("keeps expiration and secret-length under type key on an unrelated save", () => {
    const loaded = config({
      port: 8443,
      api: api({ graphql: graphql({ authentication: { auth_type: "key", expiration: 600, secret_length: 64 } }) }),
    });
    const updated = structuredClone(loaded);
    updated.port = 443;
    assert.deepEqual(buildHttpsSaveOps(loaded, updated, V15), [{ op: "set_port", value: "443" }]);
  });

  it("keeps 1.4 api CORS when GraphQL is turned off", () => {
    const loaded = config({
      api: api({ graphql: graphql({ cors_allow_origins: ["https://a.example"] }) }),
    });
    const updated = config({
      api: api({ graphql: { ...api().graphql, cors_allow_origins: ["https://a.example"] } }),
    });
    assert.deepEqual(buildHttpsSaveOps(loaded, updated, V14), [{ op: "delete_api_graphql" }]);
  });

  it("deletes cleared token leaves when switching back to key", () => {
    const loaded = config({
      api: api({ graphql: graphql({ authentication: { auth_type: "token", expiration: 600, secret_length: 64 } }) }),
    });
    const updated = config({ api: api({ graphql: graphql({ authentication: { auth_type: "key" } }) }) });
    assert.deepEqual(buildHttpsSaveOps(loaded, updated, V15), [
      { op: "set_api_graphql_auth_type", value: "key" },
      { op: "delete_api_graphql_auth_expiration" },
      { op: "delete_api_graphql_auth_secret_length" },
    ]);
  });

  it("diffs 1.4 api CORS without GraphQL", () => {
    const loaded = config({
      api: api({ graphql: { ...api().graphql, cors_allow_origins: ["https://a.example"] } }),
    });
    const updated = config({
      api: api({ graphql: { ...api().graphql, cors_allow_origins: ["https://b.example"] } }),
    });
    assert.deepEqual(buildHttpsSaveOps(loaded, updated, V14), [
      { op: "delete_api_cors_allow_origin", value: "https://a.example" },
      { op: "set_api_cors_allow_origin", value: "https://b.example" },
    ]);
  });

  it("toggles 1.4 debug and strict directly", () => {
    const ops = buildHttpsSaveOps(
      config({ api: api({ rest: { enabled: false, debug: true, strict: false } }) }),
      config({ api: api({ rest: { enabled: false, debug: false, strict: true } }) }),
      V14,
    );
    assert.deepEqual(ops, [{ op: "delete_api_debug" }, { op: "set_api_strict" }]);
  });

  it("adds and removes the 1.5 REST container", () => {
    const off = buildHttpsSaveOps(LOADED, edit((d) => {
      d.api.rest = { enabled: false, debug: false, strict: false };
    }), V15);
    assert.deepEqual(off, [{ op: "delete_api_rest" }]);

    const on = buildHttpsSaveOps(
      config({ api: api({ keys: [{ id: "vym", key: MASKED_SECRET }] }) }),
      config({
        api: api({
          keys: [{ id: "vym", key: MASKED_SECRET }],
          rest: { enabled: true, debug: false, strict: true },
        }),
      }),
      V15,
    );
    assert.deepEqual(on, [{ op: "set_api_rest" }, { op: "set_api_strict" }]);
  });

  it("deletes the api node when nothing under it is left", () => {
    const ops = buildHttpsSaveOps(LOADED, edit((d) => { d.api = api(); }), V15);
    assert.deepEqual(ops, [{ op: "delete_api" }]);
  });

  it("deletes the service when every field is cleared", () => {
    assert.deepEqual(buildHttpsSaveOps(LOADED, config(), V15), [{ op: "delete_https" }]);
    assert.deepEqual(buildHttpsSaveOps(config(), config(), V15), []);
  });

  it("refuses to build a save when capabilities were not loaded", () => {
    assert.throws(() => buildHttpsSaveOps(config(), config()), /capabilities are required/);
  });
});

describe("httpsService.saveConfig", () => {
  function stubbed(): { service: typeof httpsService; sent: BatchOperation[][] } {
    const sent: BatchOperation[][] = [];
    const service = Object.create(httpsService) as typeof httpsService;
    service.batchConfigure = async (operations: BatchOperation[]) => {
      sent.push(operations);
      return { success: true };
    };
    return { service, sent };
  }

  it("normalizes padded, blank, and masked values before the diff", async () => {
    const { service, sent } = stubbed();
    const updated = edit((d) => {
      d.listen_addresses = [" 192.0.2.1 ", " "];
      d.vrf = "  ";
      d.api.keys = [
        { id: " vym ", key: MASKED_SECRET },
        { id: "ops ", key: ` ${MASKED_SECRET} ` },
        { id: " new ", key: " fresh " },
      ];
      d.api.graphql.cors_allow_origins = [" https://a.example "];
    });
    const result = await service.saveConfig(LOADED, updated, V15);
    assert.deepEqual(result, { success: true });
    assert.deepEqual(sent, [[{ op: "set_api_key", value: "new, fresh " }]]);
  });

  it("throws the device text of a rejected commit", async () => {
    const service = Object.create(httpsService) as typeof httpsService;
    service.batchConfigure = async () => ({ success: false, error: "Port 80 is in use" });
    await assert.rejects(
      service.saveConfig(LOADED, edit((d) => { d.port = 80; }), V15),
      (err: unknown) => caughtMessage(err, "fallback") === "Port 80 is in use",
    );
  });

  it("skips the request when nothing changed", async () => {
    const { service, sent } = stubbed();
    assert.deepEqual(await service.saveConfig(LOADED, structuredClone(LOADED), V15), { success: true });
    assert.deepEqual(sent, []);
  });
});

describe("https capability readers", () => {
  it("reads the mapper lists and flags, not a version field", () => {
    const caps = {
      features: {
        api_cors: { cors_scope: "api" },
        api_rest: { supported: false },
        tls_version: { options: ["1.2", "1.3"], defaults: ["1.2", "1.3"] },
        port: { min: 1, max: 65535, default: 443 },
        request_body_size_limit: { min: 1, max: 256, default: 1 },
        api_graphql_auth: {
          auth_types: ["key", "token"],
          token_expiration_default: 3600,
          token_expiration_min: 60,
          token_expiration_max: 31536000,
          secret_length_default: 32,
          secret_length_min: 16,
          secret_length_max: 65535,
        },
      },
    };
    assert.equal(httpsCorsIndependent(caps), true);
    assert.equal(httpsRestContainer(caps), false);
    assert.deepEqual(httpsTlsVersions(caps), ["1.2", "1.3"]);
    assert.deepEqual(httpsGraphqlAuthTypes(caps), ["key", "token"]);
    assert.deepEqual(httpsTlsDefaults(caps), ["1.2", "1.3"]);
    assert.deepEqual(httpsRanges(caps), RANGES);
    assert.equal(httpsDefault(caps, "port"), 443);
    assert.equal(httpsDefault(caps, "bodySize"), 1);
    assert.equal(httpsDefault(caps, "expiration"), 3600);
    assert.equal(httpsDefault(caps, "secretLength"), 32);
    assert.equal(httpsDefault(null, "port"), null);
    // No save without every bound: a leaf with a bound missing is never left unchecked.
    assert.equal(httpsRanges(null), null);
    assert.equal(httpsRanges({ features: { ...caps.features, port: { min: 1 } } }), null);
    assert.equal(httpsCorsIndependent({ features: { api_cors: { cors_scope: "graphql" } } }), false);
    assert.equal(httpsRestContainer({ features: { api_rest: { supported: true } } }), true);
    assert.equal(httpsCorsIndependent(null), false);
    assert.equal(httpsRestContainer(null), false);
    assert.deepEqual(httpsTlsVersions(null), []);
    assert.deepEqual(httpsGraphqlAuthTypes(undefined), []);
  });

  it("counts a config with only API keys as configured", () => {
    assert.equal(httpsConfigured(config()), false);
    assert.equal(httpsConfigured(config({ api: api({ keys: [{ id: "k", key: MASKED_SECRET }] }) })), true);
  });
});

describe("the dialog form", () => {
  function form(patch: Partial<HttpsForm> = {}): HttpsForm {
    return { ...httpsForm(LOADED), ...patch };
  }

  it("loads a config and saves it back unchanged", () => {
    assert.deepEqual(buildHttpsSaveOps(LOADED, httpsFormConfig(httpsForm(LOADED)), V15), []);
    assert.deepEqual(buildHttpsSaveOps(EMPTY_HTTPS_CONFIG, httpsFormConfig(httpsForm(EMPTY_HTTPS_CONFIG)), V15), []);
    assert.equal(httpsForm(LOADED).port, "8443");
    assert.equal(httpsForm(EMPTY_HTTPS_CONFIG).port, "");
  });

  it("refuses text that is not a whole number inside the served range", () => {
    for (const bad of ["12abc", "1e3", "2.5", "-1", "+443", "0", "65536", "4 43"]) {
      assert.deepEqual(httpsProblem(form({ port: bad }), NO_DRAFTS, RANGES), {
        problem: "rangeError",
        params: { min: 1, max: 65535 },
        field: "port",
      }, bad);
    }
    // The field and its served range, for the shared "whole number from {min} to {max}" message.
    assert.deepEqual(httpsProblem(form({ bodySize: "257" }), NO_DRAFTS, RANGES), {
      problem: "rangeError",
      params: { min: 1, max: 256 },
      field: "bodySize",
    });
    assert.deepEqual(httpsProblem(form({ expiration: "59" }), NO_DRAFTS, RANGES), {
      problem: "rangeError",
      params: { min: 60, max: 31536000 },
      field: "expiration",
    });
    assert.deepEqual(httpsProblem(form({ secretLength: "15x" }), NO_DRAFTS, RANGES), {
      problem: "rangeError",
      params: { min: 16, max: 65535 },
      field: "secretLength",
    });
    assert.equal(httpsProblem(form({ port: "443", bodySize: "256", expiration: "60", secretLength: "16" }), NO_DRAFTS, RANGES), null);
  });

  it("reads a blank number as unset and sends the number the check read", () => {
    const blank = form({ port: "  ", bodySize: "" });
    assert.equal(httpsProblem(blank, NO_DRAFTS, RANGES), null);
    assert.deepEqual(buildHttpsSaveOps(LOADED, httpsFormConfig(blank), V15), [{ op: "delete_port" }]);

    const typed = form({ port: " 0443 ", bodySize: "16", expiration: "600", secretLength: "64" });
    assert.equal(httpsProblem(typed, NO_DRAFTS, RANGES), null);
    assert.deepEqual(buildHttpsSaveOps(LOADED, httpsFormConfig(typed), V15), [
      { op: "set_port", value: "443" },
      { op: "set_request_body_size_limit", value: "16" },
      { op: "set_api_graphql_auth_expiration", value: "600" },
      { op: "set_api_graphql_auth_secret_length", value: "64" },
    ]);
  });

  it("neither checks nor sends the token leaves while GraphQL is off", () => {
    const off = form({ graphqlEnabled: false, graphqlAuthType: "token", expiration: "abc", secretLength: "1", corsOrigins: [] });
    assert.equal(httpsProblem(off, NO_DRAFTS, RANGES), null);
    const saved = httpsFormConfig(off);
    assert.deepEqual(saved.api.graphql.authentication, { auth_type: null, expiration: null, secret_length: null });
    assert.deepEqual(buildHttpsSaveOps(LOADED, saved, V15), [{ op: "delete_api_graphql" }]);
    assert.deepEqual(httpsProblem(form({ expiration: "abc" }), NO_DRAFTS, RANGES), {
      problem: "rangeError",
      params: RANGES.expiration,
      field: "expiration",
    });
  });

  it("refuses a listen address the lab validator would refuse, added or still typed", () => {
    const invalid = (address: string) => ({ problem: "listenAddressInvalid", params: { address } });
    for (const ok of ["192.0.2.1", "2001:db8::1", "fe80::1", "fe80::1%eth0", " 192.0.2.1 "]) {
      assert.equal(httpsProblem(form({ listenAddresses: [ok] }), NO_DRAFTS, RANGES), null, ok);
    }
    for (const bad of ["abc", "192.0.2.1/24", "192.0.2.256", "010.0.0.1", "example.com"]) {
      assert.deepEqual(httpsProblem(form({ listenAddresses: ["192.0.2.1", bad] }), NO_DRAFTS, RANGES), invalid(bad), bad);
    }
    assert.deepEqual(
      httpsProblem(form({ listenAddresses: [] }), { ...NO_DRAFTS, listenAddresses: " nope " }, RANGES),
      invalid("nope"),
    );
  });

  it("refuses an allowed client that is neither an address nor an address with a prefix length", () => {
    const invalid = (address: string) => ({ problem: "allowClientInvalid", params: { address } });
    // The lab `ip-cidr` validator takes host bits (10.0.0.1/8 on 1.4 and 1.5).
    for (const ok of ["10.0.0.1", "10.0.0.0/8", "10.0.0.1/8", "2001:db8::1/32", "::/0", "0.0.0.0/0"]) {
      assert.equal(httpsProblem(form({ allowClientAddresses: [ok] }), NO_DRAFTS, RANGES), null, ok);
    }
    for (const bad of ["abc", "10.0.0.0/33", "010.0.0.0/8", "10.0.0.0/08", "fe80::1%eth0", "10.0.0.0/8/1"]) {
      assert.deepEqual(httpsProblem(form({ allowClientAddresses: [bad] }), NO_DRAFTS, RANGES), invalid(bad), bad);
    }
    assert.deepEqual(
      httpsProblem(form({ allowClientAddresses: [] }), { ...NO_DRAFTS, allowClientAddresses: "10.0.0.0/40" }, RANGES),
      invalid("10.0.0.0/40"),
    );
  });

  it("reads an address typed in another spelling as the stored one, and deletes by the stored spelling", () => {
    const stored = { ...LOADED, listen_addresses: ["2001:db8::1"], allow_client_addresses: ["2001:db8::/32", "10.0.0.0/8"] };
    const same = httpsFormConfig({
      ...httpsForm(stored),
      listenAddresses: ["2001:DB8:0::1"],
      allowClientAddresses: ["2001:DB8::/32", "10.0.0.0/8"],
    });
    assert.deepEqual(buildHttpsSaveOps(stored, same, V15), []);
    const changed = httpsFormConfig({ ...httpsForm(stored), allowClientAddresses: ["2001:DB8::/32", "192.0.2.0/24"] });
    assert.deepEqual(buildHttpsSaveOps(stored, changed, V15), [
      { op: "delete_allow_client_address", value: "10.0.0.0/8" },
      { op: "set_allow_client_address", value: "192.0.2.0/24" },
    ]);
  });

  it("does not add a typed address that is already listed in another spelling", () => {
    const listed = form({ listenAddresses: ["2001:db8::1"], allowClientAddresses: ["2001:db8::/32"] });
    const merged = withDrafts(listed, { ...NO_DRAFTS, listenAddresses: "2001:DB8::1", allowClientAddresses: "2001:DB8::/32" });
    assert.deepEqual(merged.listenAddresses, ["2001:db8::1"]);
    assert.deepEqual(merged.allowClientAddresses, ["2001:db8::/32"]);
  });

  it("saves text typed into an add box but never added", () => {
    const saved = withDrafts(form(), {
      listenAddresses: " 192.0.2.2 ",
      allowClientAddresses: "10.0.0.0/8",
      corsOrigins: "https://a.example",
      keyId: " new ",
      keySecret: " fresh ",
    });
    assert.deepEqual(saved.listenAddresses, ["192.0.2.1", "192.0.2.2"]);
    assert.deepEqual(saved.allowClientAddresses, ["10.0.0.0/8"]);
    // Already listed: not added twice.
    assert.deepEqual(saved.corsOrigins, ["https://a.example"]);
    assert.deepEqual(saved.keys.at(-1), { id: "new", key: " fresh " });
    assert.deepEqual(buildHttpsSaveOps(LOADED, httpsFormConfig(saved), V15), [
      { op: "set_listen_address", value: "192.0.2.2" },
      { op: "set_allow_client_address", value: "10.0.0.0/8" },
      { op: "set_api_key", value: "new, fresh " },
    ]);
    assert.deepEqual(withDrafts(form(), NO_DRAFTS), form());
  });

  it("refuses a key the batch could not set", () => {
    const keys = LOADED.api.keys;
    assert.equal(httpsNewKeyProblem(keys, "", "  "), null);
    assert.equal(httpsNewKeyProblem(keys, "new", ""), "keyIncomplete");
    assert.equal(httpsNewKeyProblem(keys, " ", "secret"), "keyIncomplete");
    assert.equal(httpsNewKeyProblem(keys, " vym ", "secret"), "keyIdUnique");
    assert.equal(httpsNewKeyProblem(keys, "a,b", "secret"), "keyIdComma");
    assert.equal(httpsNewKeyProblem(keys, "new", ` ${MASKED_SECRET} `), "secretIsMask");
    assert.equal(httpsNewKeyProblem(keys, "new", "se,cret"), null);

    for (const [id, secret] of [["new", ""], ["", "secret"], ["vym", "secret"], ["a,b", "secret"], ["new", MASKED_SECRET]]) {
      assert.equal(httpsKeysWithTyped(keys, id, secret), keys, `${id}/${secret}`);
    }
    assert.equal(httpsKeysWithTyped(keys, "", ""), keys);
  });

  it("refuses the save while the key boxes hold a key it cannot add", () => {
    const drafts = (keyId: string, keySecret: string) => ({ ...NO_DRAFTS, keyId, keySecret });
    assert.deepEqual(httpsProblem(form(), drafts("new", ""), RANGES), { problem: "keyIncomplete", params: {} });
    assert.deepEqual(httpsProblem(form(), drafts("", "secret"), RANGES), { problem: "keyIncomplete", params: {} });
    assert.deepEqual(httpsProblem(form(), drafts("ops", "secret"), RANGES), { problem: "keyIdUnique", params: {} });
    assert.deepEqual(httpsProblem(form(), drafts("a,b", "secret"), RANGES), { problem: "keyIdComma", params: {} });
    assert.deepEqual(httpsProblem(form(), drafts("new", MASKED_SECRET), RANGES), { problem: "secretIsMask", params: {} });
    assert.equal(httpsProblem(form(), drafts("new", "fresh"), RANGES), null);
  });

  it("refuses two rows with one id after trim", () => {
    const twice = form({ keys: [{ id: "vym", key: MASKED_SECRET }, { id: " vym ", key: "other" }] });
    assert.deepEqual(httpsProblem(twice, NO_DRAFTS, RANGES), { problem: "keyIdUnique", params: {} });
  });

  it("replaces a stored key removed and typed again under its id", () => {
    const keys = [{ id: "vym", key: MASKED_SECRET }];
    const saved = withDrafts(form({ keys }), { ...NO_DRAFTS, keyId: "ops", keySecret: "rotated" });
    assert.deepEqual(buildHttpsSaveOps(LOADED, httpsFormConfig(saved), V15), [{ op: "set_api_key", value: "ops,rotated" }]);
  });
});
