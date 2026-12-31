import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EMPTY_HTTPS_CONFIG,
  NO_DRAFTS,
  buildHttpsSaveOps,
  httpsConfigured,
  httpsCorsIndependent,
  httpsCutOff,
  httpsDefault,
  httpsForm,
  httpsFormConfig,
  httpsGraphqlAuthTypes,
  httpsKeysWithDraft,
  httpsNewKeyProblem,
  httpsProblem,
  httpsRanges,
  httpsRestAuth,
  httpsRestContainer,
  httpsTlsDefaults,
  httpsTlsVersions,
  httpsVerifyClientModes,
  withDrafts,
  type HttpsForm,
  type HttpsRanges,
} from "./https-save-ops";
import { httpsService, type BatchOperation, type HTTPSConfig } from "./https";
import { caughtMessage } from "../api-error";
import { MASKED_SECRET } from "../save-ops";

const V15 = { capsReady: true, corsIndependent: false, restContainer: true };
const V14 = { capsReady: true, corsIndependent: true, restContainer: false };

function rest(partial: Partial<HTTPSConfig["api"]["rest"]> = {}): HTTPSConfig["api"]["rest"] {
  return { enabled: false, debug: false, strict: false, authentication: { oidc: {} }, ...partial };
}

function api(partial: Partial<HTTPSConfig["api"]> = {}): HTTPSConfig["api"] {
  return {
    keys: [],
    rest: rest({ enabled: false, debug: false, strict: false }),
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
  restExpiration: { min: 60, max: 31536000 },
  restSecretLength: { min: 16, max: 65535 },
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
    rest: rest({ enabled: true, debug: false, strict: false }),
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
      config({ api: api({ rest: rest({ enabled: false, debug: true, strict: false }) }) }),
      config({ api: api({ rest: rest({ enabled: false, debug: false, strict: true }) }) }),
      V14,
    );
    assert.deepEqual(ops, [{ op: "delete_api_debug" }, { op: "set_api_strict" }]);
  });

  it("adds and removes the 1.5 REST container", () => {
    const off = buildHttpsSaveOps(LOADED, edit((d) => {
      d.api.rest = rest();
    }), V15);
    assert.deepEqual(off, [{ op: "delete_api_rest" }]);

    const on = buildHttpsSaveOps(
      config({ api: api({ keys: [{ id: "vym", key: MASKED_SECRET }] }) }),
      config({
        api: api({
          keys: [{ id: "vym", key: MASKED_SECRET }],
          rest: rest({ enabled: true, debug: false, strict: true }),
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
        api_rest_auth: { supported: true },
        verify_client: { supported: true, modes: ["optional", "required"] },
        tls_version: { options: ["1.2", "1.3"], defaults: ["1.2", "1.3"] },
        api_graphql_auth: { auth_types: ["key", "token"] },
      },
      ranges: {
        port: { min: 1, max: 65535 },
        request_body_size_limit: { min: 1, max: 256 },
        token_expiration: { min: 60, max: 31536000 },
        secret_length: { min: 16, max: 65535 },
      },
      defaults: { port: 443, request_body_size_limit: 1, token_expiration: 3600, secret_length: 32 },
    };
    assert.equal(httpsCorsIndependent(caps), true);
    assert.equal(httpsRestContainer(caps), false);
    assert.deepEqual(httpsTlsVersions(caps), ["1.2", "1.3"]);
    assert.deepEqual(httpsGraphqlAuthTypes(caps), ["key", "token"]);
    assert.deepEqual(httpsTlsDefaults(caps), ["1.2", "1.3"]);
    assert.deepEqual(httpsRanges(caps), RANGES);
    assert.equal(httpsDefault(caps, "port"), 443);
    assert.equal(httpsDefault(caps, "bodySize"), 1);
    assert.equal(httpsRestAuth(caps), true);
    assert.equal(httpsRestAuth({ features: { api_rest_auth: { supported: false } } }), false);
    assert.equal(httpsRestAuth(null), false);
    assert.deepEqual(httpsVerifyClientModes(caps), ["optional", "required"]);
    assert.deepEqual(httpsVerifyClientModes({ features: { verify_client: { supported: false, modes: [] } } }), []);
    assert.deepEqual(httpsVerifyClientModes(null), []);
    assert.equal(httpsDefault(caps, "restExpiration"), 3600);
    assert.equal(httpsDefault(caps, "restSecretLength"), 32);
    assert.equal(httpsDefault(caps, "expiration"), 3600);
    assert.equal(httpsDefault(caps, "secretLength"), 32);
    assert.equal(httpsDefault(null, "port"), null);
    // No save before the bounds load.
    assert.equal(httpsRanges(null), null);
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
      assert.deepEqual(httpsProblem(form({ port: bad }), NO_DRAFTS, RANGES, LOADED), {
        problem: "rangeError",
        params: { min: 1, max: 65535 },
        field: "port",
      }, bad);
    }
    // The field and its served range, for the shared "whole number from {min} to {max}" message.
    assert.deepEqual(httpsProblem(form({ bodySize: "257" }), NO_DRAFTS, RANGES, LOADED), {
      problem: "rangeError",
      params: { min: 1, max: 256 },
      field: "bodySize",
    });
    assert.deepEqual(httpsProblem(form({ expiration: "59" }), NO_DRAFTS, RANGES, LOADED), {
      problem: "rangeError",
      params: { min: 60, max: 31536000 },
      field: "expiration",
    });
    assert.deepEqual(httpsProblem(form({ secretLength: "15x" }), NO_DRAFTS, RANGES, LOADED), {
      problem: "rangeError",
      params: { min: 16, max: 65535 },
      field: "secretLength",
    });
    assert.equal(httpsProblem(form({ port: "443", bodySize: "256", expiration: "60", secretLength: "16" }), NO_DRAFTS, RANGES, LOADED), null);
  });

  it("reads a blank number as unset and sends the number the check read", () => {
    const blank = form({ port: "  ", bodySize: "" });
    assert.equal(httpsProblem(blank, NO_DRAFTS, RANGES, LOADED), null);
    assert.deepEqual(buildHttpsSaveOps(LOADED, httpsFormConfig(blank), V15), [{ op: "delete_port" }]);

    const typed = form({ port: " 0443 ", bodySize: "16", expiration: "600", secretLength: "64" });
    assert.equal(httpsProblem(typed, NO_DRAFTS, RANGES, LOADED), null);
    assert.deepEqual(buildHttpsSaveOps(LOADED, httpsFormConfig(typed), V15), [
      { op: "set_port", value: "443" },
      { op: "set_request_body_size_limit", value: "16" },
      { op: "set_api_graphql_auth_expiration", value: "600" },
      { op: "set_api_graphql_auth_secret_length", value: "64" },
    ]);
  });

  it("neither checks nor sends the token leaves while GraphQL is off", () => {
    const off = form({ graphqlEnabled: false, graphqlAuthType: "token", expiration: "abc", secretLength: "1", corsOrigins: [] });
    assert.equal(httpsProblem(off, NO_DRAFTS, RANGES, LOADED), null);
    const saved = httpsFormConfig(off);
    assert.deepEqual(saved.api.graphql.authentication, { auth_type: null, expiration: null, secret_length: null });
    assert.deepEqual(buildHttpsSaveOps(LOADED, saved, V15), [{ op: "delete_api_graphql" }]);
    assert.deepEqual(httpsProblem(form({ expiration: "abc" }), NO_DRAFTS, RANGES, LOADED), {
      problem: "rangeError",
      params: RANGES.expiration,
      field: "expiration",
    });
  });

  it("refuses a listen address the lab validator would refuse, added or still typed", () => {
    const invalid = (address: string) => ({ problem: "listenAddressInvalid", params: { address } });
    for (const ok of ["192.0.2.1", "2001:db8::1", "fe80::1", "fe80::1%eth0", " 192.0.2.1 "]) {
      assert.equal(httpsProblem(form({ listenAddresses: [ok] }), NO_DRAFTS, RANGES, LOADED), null, ok);
    }
    for (const bad of ["abc", "192.0.2.1/24", "192.0.2.256", "010.0.0.1", "example.com"]) {
      assert.deepEqual(httpsProblem(form({ listenAddresses: ["192.0.2.1", bad] }), NO_DRAFTS, RANGES, LOADED), invalid(bad), bad);
    }
    assert.deepEqual(
      httpsProblem(form({ listenAddresses: [] }), { ...NO_DRAFTS, listenAddresses: " nope " }, RANGES, LOADED),
      invalid("nope"),
    );
  });

  it("refuses an allowed client that is neither an address nor an address with a prefix length", () => {
    const invalid = (address: string) => ({ problem: "allowClientInvalid", params: { address } });
    // The lab `ip-cidr` validator takes host bits (10.0.0.1/8 on 1.4 and 1.5).
    for (const ok of ["10.0.0.1", "10.0.0.0/8", "10.0.0.1/8", "2001:db8::1/32", "::/0", "0.0.0.0/0"]) {
      assert.equal(httpsProblem(form({ allowClientAddresses: [ok] }), NO_DRAFTS, RANGES, LOADED), null, ok);
    }
    for (const bad of ["abc", "10.0.0.0/33", "010.0.0.0/8", "10.0.0.0/08", "fe80::1%eth0", "10.0.0.0/8/1"]) {
      assert.deepEqual(httpsProblem(form({ allowClientAddresses: [bad] }), NO_DRAFTS, RANGES, LOADED), invalid(bad), bad);
    }
    assert.deepEqual(
      httpsProblem(form({ allowClientAddresses: [] }), { ...NO_DRAFTS, allowClientAddresses: "10.0.0.0/40" }, RANGES, LOADED),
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
      assert.equal(httpsKeysWithDraft(keys, id, secret), keys, `${id}/${secret}`);
    }
    assert.equal(httpsKeysWithDraft(keys, "", ""), keys);
  });

  it("refuses the save while the key boxes hold a key it cannot add", () => {
    const drafts = (keyId: string, keySecret: string) => ({ ...NO_DRAFTS, keyId, keySecret });
    assert.deepEqual(httpsProblem(form(), drafts("new", ""), RANGES, LOADED), { problem: "keyIncomplete", params: {} });
    assert.deepEqual(httpsProblem(form(), drafts("", "secret"), RANGES, LOADED), { problem: "keyIncomplete", params: {} });
    assert.deepEqual(httpsProblem(form(), drafts("ops", "secret"), RANGES, LOADED), { problem: "keyIdUnique", params: {} });
    assert.deepEqual(httpsProblem(form(), drafts("a,b", "secret"), RANGES, LOADED), { problem: "keyIdComma", params: {} });
    assert.deepEqual(httpsProblem(form(), drafts("new", MASKED_SECRET), RANGES, LOADED), { problem: "secretIsMask", params: {} });
    assert.equal(httpsProblem(form(), drafts("new", "fresh"), RANGES, LOADED), null);
  });

  it("refuses two rows with one id after trim", () => {
    const twice = form({ keys: [{ id: "vym", key: MASKED_SECRET }, { id: " vym ", key: "other" }] });
    assert.deepEqual(httpsProblem(twice, NO_DRAFTS, RANGES, LOADED), { problem: "keyIdUnique", params: {} });
  });

  it("replaces a stored key removed and typed again under its id", () => {
    const keys = [{ id: "vym", key: MASKED_SECRET }];
    const saved = withDrafts(form({ keys }), { ...NO_DRAFTS, keyId: "ops", keySecret: "rotated" });
    assert.deepEqual(buildHttpsSaveOps(LOADED, httpsFormConfig(saved), V15), [{ op: "set_api_key", value: "ops,rotated" }]);
  });
});

describe("client certificate check and REST authentication", () => {
  const SECURED = edit((d) => {
    d.certificates = { ca_certificate: "ca", verify_client: "optional" };
    d.api.rest.authentication = {
      expiration: 600,
      secret_length: 64,
      oidc: { issuer: "https://idp.example/realms/vyos", audience: "vyos-api", jwks_url: "https://idp.example/certs" },
    };
  });
  const secured = (patch: Partial<HttpsForm> = {}): HttpsForm => ({ ...httpsForm(SECURED), ...patch });
  const ops = (original: HTTPSConfig, form: HttpsForm) => buildHttpsSaveOps(original, httpsFormConfig(form), V15);

  it("loads every leaf and saves it back unchanged", () => {
    const form = secured();
    assert.deepEqual(
      [form.verifyClient, form.restExpiration, form.restSecretLength, form.oidcIssuer, form.oidcAudience, form.oidcJwksUrl],
      ["optional", "600", "64", "https://idp.example/realms/vyos", "vyos-api", "https://idp.example/certs"],
    );
    assert.equal(httpsProblem(form, NO_DRAFTS, RANGES, SECURED), null);
    assert.deepEqual(ops(SECURED, form), []);
  });

  it("sets every leaf, trimmed", () => {
    const form: HttpsForm = {
      ...httpsForm(LOADED),
      caCertificate: "ca",
      verifyClient: "optional",
      restExpiration: " 0600 ",
      restSecretLength: "64",
      oidcIssuer: " https://idp.example/realms/vyos ",
      oidcAudience: " vyos-api ",
      oidcJwksUrl: " https://idp.example/certs ",
    };
    assert.equal(httpsProblem(form, NO_DRAFTS, RANGES, LOADED), null);
    assert.deepEqual(ops(LOADED, form), [
      { op: "set_certificates_ca_certificate", value: "ca" },
      { op: "set_certificates_verify_client", value: "optional" },
      { op: "set_api_rest_auth_expiration", value: "600" },
      { op: "set_api_rest_auth_secret_length", value: "64" },
      { op: "set_api_rest_auth_oidc_issuer", value: "https://idp.example/realms/vyos" },
      { op: "set_api_rest_auth_oidc_audience", value: "vyos-api" },
      { op: "set_api_rest_auth_oidc_jwks_url", value: "https://idp.example/certs" },
    ]);
  });

  it("deletes every cleared leaf", () => {
    const cleared = secured({
      caCertificate: "", verifyClient: "", restExpiration: " ", restSecretLength: "",
      oidcIssuer: " ", oidcAudience: "", oidcJwksUrl: "",
    });
    assert.equal(httpsProblem(cleared, NO_DRAFTS, RANGES, SECURED), null);
    assert.deepEqual(ops(SECURED, cleared), [
      { op: "delete_certificates_ca_certificate" },
      { op: "delete_certificates_verify_client" },
      { op: "delete_api_rest_auth_expiration" },
      { op: "delete_api_rest_auth_secret_length" },
      { op: "delete_api_rest_auth_oidc_issuer" },
      { op: "delete_api_rest_auth_oidc_audience" },
      { op: "delete_api_rest_auth_oidc_jwks_url" },
    ]);
  });

  it("neither checks nor sends the authentication leaves while REST is off", () => {
    const off = secured({ restEnabled: false, restExpiration: "abc", restSecretLength: "1", oidcIssuer: "", oidcJwksUrl: "nope" });
    assert.equal(httpsProblem(off, NO_DRAFTS, RANGES, SECURED), null);
    assert.deepEqual(ops(SECURED, off), [{ op: "delete_api_rest" }]);
  });

  it("names the REST number outside its bounds", () => {
    assert.deepEqual(httpsProblem(secured({ restExpiration: "59" }), NO_DRAFTS, RANGES, SECURED), {
      problem: "rangeError", params: { min: 60, max: 31536000 }, field: "restExpiration",
    });
    assert.deepEqual(httpsProblem(secured({ restSecretLength: "65536" }), NO_DRAFTS, RANGES, SECURED), {
      problem: "rangeError", params: { min: 16, max: 65535 }, field: "restSecretLength",
    });
  });

  it("refuses what the commit refuses: a check with no CA, a JWKS URL with no issuer", () => {
    assert.deepEqual(httpsProblem(secured({ caCertificate: "" }), NO_DRAFTS, RANGES, SECURED), {
      problem: "verifyClientNeedsCa", params: {},
    });
    assert.deepEqual(httpsProblem(secured({ oidcIssuer: "  " }), NO_DRAFTS, RANGES, SECURED), {
      problem: "jwksNeedsIssuer", params: {},
    });
    assert.equal(httpsProblem(secured({ oidcJwksUrl: "" }), NO_DRAFTS, RANGES, SECURED), null);
  });

  it("refuses a typed URL that is none, and leaves a stored one alone", () => {
    for (const bad of ["idp.example", "ftp://idp.example", "https://idp.example/a b", "https://idp.example/'x'"]) {
      assert.deepEqual(httpsProblem(secured({ oidcIssuer: bad }), NO_DRAFTS, RANGES, SECURED), {
        problem: "oidcIssuerInvalid", params: { value: bad },
      });
      assert.deepEqual(httpsProblem(secured({ oidcJwksUrl: bad }), NO_DRAFTS, RANGES, SECURED), {
        problem: "oidcJwksUrlInvalid", params: { value: bad },
      });
    }
    const odd = structuredClone(SECURED);
    odd.api.rest.authentication.oidc = { issuer: "idp", jwks_url: "keys" };
    assert.equal(httpsProblem({ ...httpsForm(odd), port: "443" }, NO_DRAFTS, RANGES, odd), null);
  });

  it("knows the edits that cut VyManager off", () => {
    const cutOff = (original: HTTPSConfig, form: HttpsForm, restContainer = true) =>
      httpsCutOff(original, httpsFormConfig(form), restContainer);
    const required = httpsFormConfig(secured({ verifyClient: "required" }));
    assert.equal(cutOff(SECURED, secured({ verifyClient: "required" })), "clientCertificate");
    assert.equal(cutOff(LOADED, secured({ verifyClient: "required" })), "clientCertificate");
    assert.equal(cutOff(SECURED, secured({ restEnabled: false })), "restOff");
    assert.equal(cutOff(SECURED, secured({ keys: [] })), "noApiKey");
    assert.equal(cutOff(SECURED, httpsForm(EMPTY_HTTPS_CONFIG)), "restOff");
    // 1.4 has no REST node to turn off.
    assert.equal(cutOff(config({ api: api({ keys: LOADED.api.keys }) }), httpsForm(EMPTY_HTTPS_CONFIG), false), "noApiKey");

    assert.equal(cutOff(SECURED, secured()), null);
    assert.equal(cutOff(SECURED, secured({ keys: LOADED.api.keys.slice(0, 1), port: "443" })), null);
    assert.equal(cutOff(LOADED, secured()), null);
    // Already required, already without REST and already without keys are no new cut-off.
    assert.equal(cutOff(required, httpsForm(required)), null);
    assert.equal(cutOff(required, httpsForm(LOADED)), null);
    assert.equal(cutOff(config({ port: 443 }), httpsForm(EMPTY_HTTPS_CONFIG)), null);
  });

  it("refuses a quote character, which no config value can hold", () => {
    const problem = (form: HttpsForm, drafts = NO_DRAFTS) => httpsProblem(form, drafts, RANGES, SECURED);
    for (const quote of ["'", '"']) {
      assert.deepEqual(problem(secured({ oidcAudience: `a${quote}b` })), { problem: "oidcAudienceQuote", params: {} });
      const value = `https://a.example/${quote}`;
      assert.deepEqual(problem(secured({ corsOrigins: [value] })), { problem: "corsOriginQuote", params: { value } });
      assert.deepEqual(problem(secured(), { ...NO_DRAFTS, corsOrigins: value }), { problem: "corsOriginQuote", params: { value } });
      assert.equal(httpsNewKeyProblem(LOADED.api.keys, `n${quote}`, "secret"), "keyQuote");
      assert.equal(httpsNewKeyProblem(LOADED.api.keys, "new", `se${quote}cret`), "keyQuote");
    }
  });

  it("counts a client certificate check as configured", () => {
    assert.equal(httpsConfigured(config({ certificates: { verify_client: "optional" } })), true);
  });
});
