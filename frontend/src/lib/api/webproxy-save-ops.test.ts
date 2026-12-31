import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  authenticationOps,
  cachePeerDraft,
  cachePeerFromDraft,
  cachePeerOps,
  cachePeerProblem,
  listenAddressDraft,
  listenAddressOps,
  listenAddressProblem,
  ruleOps,
  ruleProblem,
  settingsOps,
  sourceGroupOps,
  sourceGroupProblem,
  squidGuardDraft,
  squidGuardFromDraft,
  squidGuardGlobalOps,
  squidGuardProblem,
  timePeriodOps,
  timePeriodProblem,
  webProxyAuthDraft,
  webProxyAuthFromDraft,
  webProxyAuthProblem,
  webProxyAuthSecretProblem,
  webProxySettingsDraft,
  webProxySettingsFromDraft,
  webProxySettingsProblem,
  withTypedTimes,
} from "./webproxy-save-ops";
import { withDraftValue } from "../multi-value-drafts";
import { webProxyService } from "./webproxy";
import type {
  BatchOperation,
  SquidGuard,
  SquidGuardRule,
  SquidGuardSourceGroup,
  SquidGuardTimePeriod,
  VyOSResponse,
  WebProxyAuthentication,
  WebProxyConfig,
  WebProxyCapabilities,
  WebProxyRanges,
} from "./webproxy";
import { MASKED_SECRET } from "../save-ops";

/** As the backend serves them. */
const RANGES: WebProxyRanges = {
  auth_children: { min: 1, max: 500 },
  auth_credentials_ttl: { min: 1, max: 600 },
  ldap_port: { min: 1, max: 65535 },
  cache_peer_http_port: { min: 1025, max: 65535 },
  cache_peer_icp_port: { min: 1, max: 65535 },
  default_port: { min: 1025, max: 65535 },
  listen_port: { min: 1025, max: 65535 },
  cache_size: { min: 0, max: 4294967295 },
  mem_cache_size: { min: 1, max: 100000 },
  maximum_object_size: { min: 1, max: 1000000 },
  minimum_object_size: { min: 1, max: 100000 },
  reply_body_max_size: { min: 1, max: 100000 },
  safe_port: { min: 1, max: 1024 },
  ssl_safe_port: { min: 1, max: 65535 },
  auto_update_hour: { min: 0, max: 23 },
  rule_number: { min: 1, max: 1024 },
};
const CAPS: Pick<WebProxyCapabilities, "ranges" | "defaults"> = {
  ranges: RANGES,
  defaults: { safe_ports: [21, 70, 80, 210, 280, 443, 488, 591, 777, 873], ssl_safe_ports: [443] },
};

function squidguard(overrides: Partial<SquidGuard> = {}): SquidGuard {
  return {
    allow_categories: [],
    block_categories: [],
    log: [],
    local_block: [],
    local_block_keyword: [],
    local_block_url: [],
    local_ok: [],
    local_ok_url: [],
    allow_ipaddr_url: false,
    enable_safe_search: false,
    default_action: null,
    redirect_url: null,
    auto_update_hour: null,
    rules: [],
    source_groups: [],
    time_periods: [],
    ...overrides,
  };
}

function auth(overrides: Partial<WebProxyAuthentication["ldap"]> = {}): WebProxyAuthentication {
  return {
    children: null,
    credentials_ttl: null,
    method: "ldap",
    realm: null,
    ldap: {
      server: "ldap.example",
      persistent_connection: false,
      use_ssl: false,
      ...overrides,
    },
  };
}

function config(overrides: Partial<WebProxyConfig> = {}): WebProxyConfig {
  return {
    disable_access_log: false,
    domain_block: [],
    domain_noncache: [],
    reply_block_mime: [],
    safe_ports: [],
    ssl_safe_ports: [],
    authentication: auth(),
    cache_peers: [],
    listen_addresses: [],
    url_filtering: { disable: false, squidguard: squidguard() },
    ...overrides,
  };
}

function rule(overrides: Partial<SquidGuardRule> = {}): SquidGuardRule {
  return {
    number: "10",
    allow_categories: [],
    block_categories: [],
    log: [],
    local_block: [],
    local_block_keyword: [],
    local_block_url: [],
    local_ok: [],
    local_ok_url: [],
    allow_ipaddr_url: false,
    enable_safe_search: false,
    ...overrides,
  };
}

describe("settingsOps", () => {
  it("sets changed leaves, deletes cleared ones, and diffs lists by value", () => {
    const before = config({ default_port: 3128, cache_size: 100, domain_block: ["a.example", "b.example"], safe_ports: ["8080"] });
    const after = config({
      default_port: 3129,
      cache_size: null,
      append_domain: " .example.com ",
      domain_block: [" b.example", "c.example", "c.example", ""],
      safe_ports: [],
      disable_access_log: true,
    });
    assert.deepEqual(settingsOps(before, after), [
      { op: "set_append_domain", value: ".example.com" },
      { op: "delete_cache_size" },
      { op: "set_default_port", value: "3129" },
      { op: "set_disable_access_log" },
      { op: "delete_domain_block", value: "a.example" },
      { op: "add_domain_block", value: "c.example" },
      { op: "delete_safe_port_all" },
    ]);
  });

  it("emits nothing for an untouched save", () => {
    const c = config({ default_port: 3128, domain_block: ["a.example"] });
    assert.deepEqual(settingsOps(c, { ...c, domain_block: ["a.example "] }), []);
  });
});

describe("authenticationOps", () => {
  it("keeps a masked password and never deletes the subtree", () => {
    const before = auth({ password: MASKED_SECRET, port: 389 });
    const after = auth({ password: MASKED_SECRET, port: 636, use_ssl: true });
    assert.deepEqual(authenticationOps(before, after), [
      { op: "set_ldap_port", value: "636" },
      { op: "set_ldap_use_ssl" },
    ]);
  });

  it("deletes a cleared password and sets new text", () => {
    assert.deepEqual(authenticationOps(auth({ password: MASKED_SECRET }), auth({ password: "  " })), [
      { op: "delete_ldap_password" },
    ]);
    assert.deepEqual(authenticationOps(auth({ password: MASKED_SECRET }), auth({ password: "n3w" })), [
      { op: "set_ldap_password", value: "n3w" },
    ]);
    assert.deepEqual(authenticationOps(auth({ password: MASKED_SECRET }), auth({ password: " p w " })), [
      { op: "set_ldap_password", value: " p w " },
    ]);
    assert.deepEqual(authenticationOps(auth(), auth({ password: null })), []);
  });
});

describe("tag object edits", () => {
  it("creates a cache peer and edits only the changed leaves", () => {
    assert.deepEqual(cachePeerOps({ name: "up", address: "192.0.2.1", type: "parent" }, null), [
      { op: "set_cache_peer", value: "up" },
      { op: "set_cache_peer_address", value: "up,192.0.2.1" },
      { op: "set_cache_peer_type", value: "up,parent" },
    ]);
    const original = { name: "up", address: "192.0.2.1", http_port: 3128, options: "no-query", type: "parent" };
    assert.deepEqual(cachePeerOps({ ...original, http_port: null, type: "sibling" }, original), [
      { op: "delete_cache_peer_http_port", value: "up" },
      { op: "set_cache_peer_type", value: "up,sibling" },
    ]);
  });

  it("edits a listen address without deleting it", () => {
    const original = { address: "192.0.2.1", port: 3128, disable_transparent: true };
    assert.deepEqual(listenAddressOps({ ...original, port: null, disable_transparent: false }, original), [
      { op: "delete_listen_address_port", value: "192.0.2.1" },
      { op: "delete_listen_address_disable_transparent", value: "192.0.2.1" },
    ]);
  });

  it("diffs rule lists by value and clears leaves", () => {
    const original = rule({ block_categories: ["ads", "malware"], local_ok: ["192.0.2.8"], source_group: "staff" });
    const updated = rule({ block_categories: ["malware", "porn"], local_ok: [], source_group: null, enable_safe_search: true });
    assert.deepEqual(ruleOps(updated, original), [
      { op: "delete_squidguard_rule_block_category", value: "10,ads" },
      { op: "add_squidguard_rule_block_category", value: "10,porn" },
      { op: "delete_squidguard_rule_local_ok_all", value: "10" },
      { op: "set_squidguard_rule_enable_safe_search", value: "10" },
      { op: "delete_squidguard_rule_source_group", value: "10" },
    ]);
    assert.deepEqual(ruleOps(rule({ default_action: "block" }), null), [
      { op: "set_squidguard_rule", value: "10" },
      { op: "set_squidguard_rule_default_action", value: "10,block" },
    ]);
  });

  it("edits a source group in place", () => {
    const original = { name: "lan", address: ["10.0.0.0/24"], domain: [], ldap_ip_search: [], ldap_user_search: [], description: "LAN", user: null };
    assert.deepEqual(sourceGroupOps({ ...original, address: ["10.0.0.0/24", "10.1.0.0/24"], description: "" }, original), [
      { op: "add_squidguard_source_group_address", value: "lan,10.1.0.0/24" },
      { op: "delete_squidguard_source_group_description", value: "lan" },
    ]);
  });

  it("diffs time period days", () => {
    const original = {
      name: "work",
      description: null,
      days: [
        { day: "Mon", time: "09:00-17:00" },
        { day: "Tue", time: "09:00-17:00" },
        { day: "Sun", time: null },
      ],
    };
    const updated = {
      name: "work",
      description: null,
      days: [
        { day: "Mon", time: "08:00-16:00" },
        { day: "Tue", time: null },
        { day: "Sat", time: null },
      ],
    };
    assert.deepEqual(timePeriodOps(updated, original), [
      { op: "delete_squidguard_time_period_day", value: "work,Sun" },
      { op: "set_squidguard_time_period_day_time", value: "work,Mon,08:00-16:00" },
      { op: "delete_squidguard_time_period_day_time", value: "work,Tue" },
      { op: "set_squidguard_time_period_day", value: "work,Sat" },
    ]);
  });

  it("diffs the squidGuard globals", () => {
    const before = squidguard({ log: ["all"], default_action: "allow", auto_update_hour: 3 });
    const after = squidguard({ log: ["all", "ads"], default_action: "block", auto_update_hour: null });
    assert.deepEqual(squidGuardGlobalOps(before, after), [
      { op: "add_squidguard_log", value: "ads" },
      { op: "set_squidguard_default_action", value: "block" },
      { op: "delete_squidguard_auto_update" },
    ]);
  });
});

describe("webProxyService", () => {
  it("sends the diffed batch and skips an empty one", async () => {
    const sent: BatchOperation[][] = [];
    const service = Object.create(webProxyService) as typeof webProxyService;
    Object.defineProperty(service, "batch", {
      value: async (operations: BatchOperation[]): Promise<VyOSResponse> => {
        sent.push(operations);
        return { success: true };
      },
    });
    const before = auth({ password: MASKED_SECRET });
    await service.saveAuthentication(before, auth({ password: ` ${MASKED_SECRET} ` }));
    assert.deepEqual(sent, []);
    await service.saveAuthentication(before, auth({ password: "", server: " ldap2.example " }));
    assert.deepEqual(sent, [[
      { op: "set_ldap_server", value: "ldap2.example" },
      { op: "delete_ldap_password" },
    ]]);
  });
});

describe("save checks", () => {
  it("refuses a comma in every tag name the batch router splits on", () => {
    // `name,<value>` reaches the builder as two arguments.
    assert.deepEqual(cachePeerProblem({ ...cachePeerDraft(null), name: "up,stream", address: "192.0.2.1" }, RANGES, [], false), { problem: "comma", params: { value: "up,stream" }, field: "name" });
    assert.deepEqual(listenAddressProblem({ ...listenAddressDraft(null), address: "192.0.2.1,3128" }, RANGES, [], false)?.problem, "comma");
    assert.deepEqual(sourceGroupProblem({ name: "lan,wan", address: [], domain: [], ldap_ip_search: [], ldap_user_search: [] }, [], false)?.problem, "comma");
    assert.deepEqual(timePeriodProblem({ name: "work,hours", days: [] }, [], false)?.problem, "comma");
    assert.equal(timePeriodProblem({ name: "work-hours", days: [] }, [], false), null);
  });

  it("refuses a blank or taken name after trim, but not the edited object's own", () => {
    assert.deepEqual(cachePeerProblem({ ...cachePeerDraft(null), name: "  ", address: "192.0.2.1" }, RANGES, [], false)?.problem, "required");
    assert.deepEqual(cachePeerProblem({ ...cachePeerDraft(null), name: " up ", address: "192.0.2.1" }, RANGES, ["up"], false), { problem: "exists", params: { value: "up" }, field: "name" });
    const stored = { name: "up", address: "192.0.2.1" };
    assert.equal(cachePeerProblem(cachePeerDraft(stored), RANGES, ["up"], true), null);
    assert.deepEqual(cachePeerProblem({ ...cachePeerDraft(stored), address: " " }, RANGES, ["up"], true)?.field, "address");
    assert.deepEqual(sourceGroupProblem({ name: "lan ", address: [], domain: [], ldap_ip_search: [], ldap_user_search: [] }, ["lan"], false)?.problem, "exists");
    assert.deepEqual(timePeriodProblem({ name: " ", days: [] }, [], false)?.problem, "required");
    assert.deepEqual(listenAddressProblem({ ...listenAddressDraft(null), address: "192.0.2.1" }, RANGES, ["192.0.2.1"], false)?.problem, "exists");
  });

  it("refuses an LDAP password that is the mask with none stored, or text typed around the loaded one", () => {
    const bare = auth();
    const none = { ...bare, ldap: { ...bare.ldap, password: null } };
    const stored = { ...bare, ldap: { ...bare.ldap, password: MASKED_SECRET } };
    const check = (from: typeof none | typeof stored, password: string) =>
      webProxyAuthSecretProblem(from, { ...webProxyAuthDraft(from), password });
    assert.equal(check(none, MASKED_SECRET), "secretIsMask");
    assert.equal(check(none, "a***b"), null);
    for (const typed of ["***new", ` ${MASKED_SECRET} `]) assert.equal(check(stored, typed), "secretContainsMask", typed);
    for (const typed of [MASKED_SECRET, "new", ""]) assert.equal(check(stored, typed), null, typed);
  });

  it("refuses number text that is not a plain whole number", () => {
    for (const bad of ["1.5", "1e3", "-1", "0x10", "12a"]) {
      assert.deepEqual(cachePeerProblem({ ...cachePeerDraft(null), name: "up", address: "a", httpPort: bad }, RANGES, [], false), { problem: "range", params: { ...RANGES.cache_peer_http_port }, field: "httpPort" });
      assert.deepEqual(webProxyAuthProblem({ ...webProxyAuthDraft(auth()), port: bad }, RANGES)?.field, "port");
      assert.deepEqual(webProxySettingsProblem({ ...webProxySettingsDraft(config()), cacheSize: bad }, CAPS)?.field, "cacheSize");
    }
    assert.equal(cachePeerProblem({ ...cachePeerDraft(null), name: "up", address: "a", httpPort: " 3128 ", icpPort: "" }, RANGES, [], false), null);
    assert.deepEqual(cachePeerFromDraft({ ...cachePeerDraft(null), name: " up ", address: " a ", httpPort: "08", icpPort: "" }), {
      name: "up",
      address: "a",
      type: null,
      http_port: 8,
      icp_port: null,
      options: null,
    });
    assert.deepEqual(webProxyAuthFromDraft({ ...webProxyAuthDraft(auth()), children: "7" }).children, 7);
  });

  it("checks a safe port typed into the add box but not added", () => {
    const draft = webProxySettingsDraft(config({ safe_ports: ["81"] }));
    const typed = { ...draft, safePorts: withDraftValue(draft.safePorts, " 80x ") };
    assert.deepEqual(webProxySettingsProblem(typed, CAPS), { problem: "listRange", params: { value: "80x", ...RANGES.safe_port }, field: "safePorts" });
    const good = { ...draft, sslSafePorts: withDraftValue(draft.sslSafePorts, " 8443 ") };
    assert.equal(webProxySettingsProblem(good, CAPS), null);
    assert.deepEqual(settingsOps(config({ safe_ports: ["81"] }), webProxySettingsFromDraft(config({ safe_ports: ["81"] }), good)), [
      { op: "add_ssl_safe_port", value: "8443" },
    ]);
  });

  it("keeps an untouched settings save empty and a loaded MIME type outside the list", () => {
    const loaded = config({ default_port: 3128, reply_block_mime: ["text/x-custom"] });
    assert.deepEqual(settingsOps(loaded, webProxySettingsFromDraft(loaded, webProxySettingsDraft(loaded))), []);
    const cleared = { ...webProxySettingsDraft(loaded), replyBlockMime: [] };
    assert.deepEqual(settingsOps(loaded, webProxySettingsFromDraft(loaded, cleared)), [{ op: "delete_reply_block_mime_all" }]);
  });

  it("bounds the rule number and the update hour", () => {
    assert.deepEqual(ruleProblem(rule({ number: " " }), RANGES, [], false)?.problem, "required");
    assert.deepEqual(ruleProblem(rule({ number: "0" }), RANGES, [], false), { problem: "range", params: { ...RANGES.rule_number }, field: "number" });
    assert.equal(ruleProblem(rule({ number: "1" }), RANGES, [], false), null);
    assert.equal(ruleProblem(rule({ number: "1024" }), RANGES, [], false), null);
    assert.equal(ruleProblem(rule({ number: "1025" }), RANGES, [], false)?.problem, "range");
    assert.deepEqual(ruleProblem(rule({ number: "1.5" }), RANGES, [], false)?.problem, "range");
    assert.deepEqual(ruleProblem(rule({ number: "10" }), RANGES, ["10"], false), { problem: "exists", params: { value: "10" }, field: "number" });
    assert.equal(ruleProblem(rule({ number: "10" }), RANGES, ["010"], false)?.problem, "exists");
    assert.equal(ruleProblem(rule({ number: "10" }), RANGES, ["10"], true), null);
    const sg = squidGuardDraft(squidguard({ auto_update_hour: 3 }));
    assert.equal(sg.autoUpdateHour, "3");
    assert.equal(squidGuardProblem(sg, RANGES), null);
    assert.deepEqual(squidGuardProblem({ ...sg, autoUpdateHour: "24" }, RANGES), { problem: "range", params: { ...RANGES.auto_update_hour }, field: "autoUpdateHour" });
    assert.equal(squidGuardProblem({ ...sg, autoUpdateHour: "0" }, RANGES), null);
    assert.equal(squidGuardProblem({ ...sg, autoUpdateHour: "23" }, RANGES), null);
    assert.deepEqual(squidGuardGlobalOps(squidguard({ auto_update_hour: 3 }), squidGuardFromDraft({ ...sg, autoUpdateHour: "" })), [
      { op: "delete_squidguard_auto_update" },
    ]);
  });
});

describe("lab bounds", () => {
  const peer = (patch: Partial<ReturnType<typeof cachePeerDraft>>) =>
    cachePeerProblem({ ...cachePeerDraft(null), name: "up", address: "192.0.2.1", ...patch }, RANGES, [], false);
  const listen = (port: string) => listenAddressProblem({ ...listenAddressDraft(null), address: "192.0.2.1", port }, RANGES, [], false);
  const authAt = (patch: Partial<ReturnType<typeof webProxyAuthDraft>>) => webProxyAuthProblem({ ...webProxyAuthDraft(auth()), ...patch }, RANGES);
  const settings = (patch: Partial<ReturnType<typeof webProxySettingsDraft>>) =>
    webProxySettingsProblem({ ...webProxySettingsDraft(config()), ...patch }, CAPS);

  it("takes each numeric leaf at its lab bounds and refuses one past either end", () => {
    const leaves: [string, (value: string) => { problem: string; field: string; params: object } | null, { min: number; max: number }][] = [
      ["authChildren", (children) => authAt({ children }), RANGES.auth_children],
      ["authCredentialsTtl", (credentialsTtl) => authAt({ credentialsTtl }), RANGES.auth_credentials_ttl],
      ["ldapPort", (port) => authAt({ port }), RANGES.ldap_port],
      ["cachePeerHttpPort", (httpPort) => peer({ httpPort }), RANGES.cache_peer_http_port],
      ["cachePeerIcpPort", (icpPort) => peer({ icpPort }), RANGES.cache_peer_icp_port],
      ["listenPort", listen, RANGES.listen_port],
      ["defaultPort", (defaultPort) => settings({ defaultPort }), RANGES.default_port],
      ["cacheSize", (cacheSize) => settings({ cacheSize }), RANGES.cache_size],
      ["memCacheSize", (memCacheSize) => settings({ memCacheSize }), RANGES.mem_cache_size],
      ["maxObjectSize", (maxObjectSize) => settings({ maxObjectSize }), RANGES.maximum_object_size],
      ["minObjectSize", (minObjectSize) => settings({ minObjectSize }), RANGES.minimum_object_size],
      ["replyBodyMaxSize", (replyBodyMaxSize) => settings({ replyBodyMaxSize }), RANGES.reply_body_max_size],
    ];
    for (const [leaf, check, range] of leaves) {
      assert.equal(check(String(range.min)), null, `${leaf} min`);
      assert.equal(check(String(range.max)), null, `${leaf} max`);
      assert.equal(check(""), null, `${leaf} blank`);
      assert.deepEqual(check(String(range.max + 1))?.params, { ...range }, `${leaf} max + 1`);
      assert.equal(check(String(range.max + 1))?.problem, "range", `${leaf} max + 1`);
      if (range.min > 0) assert.equal(check(String(range.min - 1))?.problem, "range", `${leaf} min - 1`);
    }
  });

  it("takes a cache size of 0, which turns the disk cache off, up to the u32 top", () => {
    assert.equal(settings({ cacheSize: "0" }), null);
    assert.equal(settings({ cacheSize: "4294967296" })?.problem, "range");
  });

  it("refuses safe ports outside 1-1024 and the ports squid allows by default", () => {
    for (const port of CAPS.defaults.safe_ports) {
      assert.deepEqual(settings({ safePorts: [String(port)] }), { problem: "portDefault", params: { value: String(port) }, field: "safePorts" });
    }
    for (const port of ["1", "20", "22", "69", "71", "79", "81", "209", "211", "279", "281", "442", "444", "487", "489", "590", "592", "776", "778", "872", "874", "1024"]) {
      assert.equal(settings({ safePorts: [port] }), null, port);
    }
    for (const port of ["0", "1025", "8080"]) {
      assert.deepEqual(settings({ safePorts: [port] }), { problem: "listRange", params: { value: port, ...RANGES.safe_port }, field: "safePorts" });
    }
  });

  it("takes the refused ports from the capabilities", () => {
    const served = { ranges: RANGES, defaults: { safe_ports: [22], ssl_safe_ports: [444] } };
    const check = (patch: Partial<ReturnType<typeof webProxySettingsDraft>>) =>
      webProxySettingsProblem({ ...webProxySettingsDraft(config()), ...patch }, served)?.problem;
    assert.equal(check({ safePorts: ["22"] }), "portDefault");
    assert.equal(check({ safePorts: ["21"] }), undefined);
    assert.equal(check({ sslSafePorts: ["444"] }), "portDefault");
    assert.equal(check({ sslSafePorts: ["443"] }), undefined);
  });

  it("refuses SSL safe port 443, which squid allows by default, and ports outside 1-65535", () => {
    assert.deepEqual(settings({ sslSafePorts: ["443"] }), { problem: "portDefault", params: { value: "443" }, field: "sslSafePorts" });
    for (const port of ["1", "442", "444", "65535"]) assert.equal(settings({ sslSafePorts: [port] }), null, port);
    assert.equal(settings({ sslSafePorts: ["0"] })?.problem, "listRange");
    assert.equal(settings({ sslSafePorts: ["65536"] })?.problem, "listRange");
    // A typed safe port is checked as merged, the same as a listed one.
    assert.equal(settings({ sslSafePorts: withDraftValue([], " 443 ") })?.problem, "portDefault");
  });

  it("takes a source-group name only in the lab pattern on Add", () => {
    const group = (name: string, isEdit = false) =>
      sourceGroupProblem({ name, address: [], domain: [], ldap_ip_search: [], ldap_user_search: [] }, [], isEdit);
    for (const name of ["lan", "lan-users", "_a1", "xA9.b_c-d", " lan "]) assert.equal(group(name), null, name);
    for (const name of ["1an", "la", "l1n", "a-b", "lan users", "la!n"]) {
      assert.deepEqual(group(name), { problem: "namePattern", params: { value: name }, field: "name" }, name);
    }
    // An existing group keeps its name.
    assert.equal(group("la", true), null);
  });
});

describe("lab text validators", () => {
  const group = (patch: Partial<SquidGuardSourceGroup>) =>
    sourceGroupProblem({ name: "lan", address: [], domain: [], ldap_ip_search: [], ldap_user_search: [], ...patch }, [], false);
  const period = (patch: Partial<SquidGuardTimePeriod>) => timePeriodProblem({ name: "work", days: [], ...patch }, [], false);
  const settings = (appendDomain: string) => webProxySettingsProblem({ ...webProxySettingsDraft(config()), appendDomain }, CAPS);
  const peer = (address: string) => cachePeerProblem({ ...cachePeerDraft(null), name: "up", address }, RANGES, [], false);

  it("takes a source-group or time-period description of at most 255 UTF-8 bytes", () => {
    for (const check of [(description: string) => group({ description }), (description: string) => period({ description })]) {
      assert.equal(check("d".repeat(255)), null);
      assert.equal(check("描".repeat(85)), null);
      assert.deepEqual(check("d".repeat(256)), { problem: "descriptionTooLong", params: { max: 255 }, field: "description" });
      assert.deepEqual(check("描".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 }, field: "description" });
      assert.deepEqual(check("it's"), { problem: "descriptionQuote", params: { character: "'" }, field: "description" });
      assert.deepEqual(check("a\nb"), { problem: "descriptionMultiline", params: {}, field: "description" });
    }
  });

  it("takes an append-domain only as a dot and a domain name", () => {
    for (const ok of [".example.com", ".a", ".lan-1.example", " .example.com ", ""]) assert.equal(settings(ok), null, ok);
    for (const bad of ["example.com", "..example.com", ".-example.com", ". example.com", ".exa_mple.com"]) {
      assert.deepEqual(settings(bad), { problem: "domainSuffix", params: { value: bad }, field: "appendDomain" }, bad);
    }
  });

  it("takes an IP address or FQDN as the cache-peer address", () => {
    for (const ok of ["192.0.2.1", "2001:db8::1", "parent.example.com", " proxy "]) assert.equal(peer(ok), null, ok);
    for (const bad of ["-proxy.example", "proxy_1.example", "http://proxy.example", "192.0.2.1:3128"]) {
      assert.deepEqual(peer(bad), { problem: "ipOrFqdn", params: { value: bad }, field: "address" }, bad);
    }
  });

  it("takes an IPv4 address or FQDN in every local-block and local-ok list, with the add-box text merged", () => {
    const sg = squidGuardDraft(squidguard());
    const sgCheck = (local_block: string[], local_ok: string[] = []) => squidGuardProblem({ ...sg, local_block, local_ok }, RANGES);
    const ruleCheck = (local_block: string[], local_ok: string[] = []) =>
      ruleProblem(rule({ number: "10", local_block, local_ok }), RANGES, [], false);
    for (const check of [sgCheck, ruleCheck]) {
      assert.equal(check(["192.0.2.1", "ads.example.com"], ["intranet"]), null);
      assert.deepEqual(check(["ads.example.com", withDraftValue([], " 2001:db8::1 ")[0]]), { problem: "listIpv4OrFqdn", params: { value: "2001:db8::1" }, field: "local_block" });
      assert.deepEqual(check([], withDraftValue(["ok.example"], "192.0.2.0/24")), { problem: "listIpv4OrFqdn", params: { value: "192.0.2.0/24" }, field: "local_ok" });
      assert.equal(check(["*.ads"])?.problem, "listIpv4OrFqdn");
    }
    // The URL and keyword lists have no validator on the lab.
    assert.equal(squidGuardProblem({ ...sg, local_block_url: ["http://x/a b"], local_block_keyword: ["a b"] }, RANGES), null);
  });

  it("takes an IPv4 address, prefix or range as a source-group address, with the add-box text merged", () => {
    for (const ok of ["192.0.2.1", "192.0.2.0/24", "0.0.0.0/0", "192.0.2.10-192.0.2.20", "192.0.2.5-192.0.2.5"]) {
      assert.equal(group({ address: withDraftValue([], ` ${ok} `) }), null, ok);
    }
    for (const bad of ["192.0.2.1/24", "192.0.2.20-192.0.2.10", "2001:db8::1", "192.0.2.0/33", "lan.example", "192.0.2.1 - 192.0.2.9"]) {
      assert.deepEqual(group({ address: ["192.0.2.1", bad] }), { problem: "listIpv4Source", params: { value: bad }, field: "address" }, bad);
    }
  });
});

describe("IPv4 address leaves", () => {
  it("takes only an IPv4 address as the listen address and the outgoing address", () => {
    const listen = (address: string) => listenAddressProblem({ ...listenAddressDraft(null), address }, RANGES, [], false);
    const outgoing = (outgoingAddress: string) => webProxySettingsProblem({ ...webProxySettingsDraft(config()), outgoingAddress }, CAPS);
    assert.equal(listen("192.0.2.1"), null);
    assert.equal(outgoing(" 192.0.2.1 "), null);
    assert.equal(outgoing(""), null);
    for (const bad of ["2001:db8::1", "host.example", "192.0.2.1/24"]) {
      assert.deepEqual(listen(bad), { problem: "ipv4", params: { value: bad }, field: "address" }, bad);
      assert.deepEqual(outgoing(bad), { problem: "ipv4", params: { value: bad }, field: "outgoingAddress" }, bad);
    }
  });

  it("leaves a stored non-IPv4 value editable (the leaves have no lab validator)", () => {
    const stored = { ...listenAddressDraft(null), address: "host.example", port: "3128" };
    assert.equal(listenAddressProblem(stored, RANGES, ["host.example"], true), null);
    const draft = { ...webProxySettingsDraft(config()), outgoingAddress: "host.example" };
    assert.equal(webProxySettingsProblem(draft, CAPS, "host.example"), null);
    assert.deepEqual(webProxySettingsProblem({ ...draft, outgoingAddress: "other.example" }, CAPS, "host.example")?.problem, "ipv4");
  });
});

describe("time-period day times", () => {
  const days = [
    { day: "Mon", time: "08:00-17:00" },
    { day: "Tue", time: null },
    { day: "Wed", time: "09:00-12:00" },
  ];

  it("saves the time typed into each day row without an Add", () => {
    const merged = withTypedTimes(days, { Tue: " 10:00-11:00 ", Wed: "  " });
    assert.deepEqual(merged, [
      { day: "Mon", time: "08:00-17:00" },
      { day: "Tue", time: "10:00-11:00" },
      { day: "Wed", time: null },
    ]);
    const original = { name: "work", description: null, days };
    assert.deepEqual(timePeriodOps({ ...original, days: merged }, original), [
      { op: "set_squidguard_time_period_day_time", value: "work,Tue,10:00-11:00" },
      { op: "delete_squidguard_time_period_day_time", value: "work,Wed" },
    ]);
    // Typed text for a day no longer listed is ignored, and the record is read with Object.hasOwn.
    assert.deepEqual(withTypedTimes(days, { Sun: "01:00-02:00" }), days);
    assert.deepEqual(withTypedTimes([{ day: "__proto__", time: null }], {}), [{ day: "__proto__", time: null }]);
  });

  it("checks each merged time against the lab pattern", () => {
    const check = (time: string) =>
      timePeriodProblem({ name: "work", days: withTypedTimes(days, { Tue: time }) }, [], false);
    for (const good of ["10:00-11:00", "00:00-23:59", " 08:00-17:00 ", ""]) assert.equal(check(good), null, good);
    for (const bad of ["10:00 - 11:00", "8:00-17:00", "08:00", "08:00-17:00x", "08:00-17:00,Mon"]) {
      assert.deepEqual(check(bad), { problem: "timeFormat", params: { day: "Tue", value: bad.trim() }, field: "time" }, bad);
    }
  });
});

describe("webProxyService errors", () => {
  it("rejects a refused commit with the device's text as the shared ApiError", async () => {
    const { apiClient } = await import("./client");
    const original = apiClient.post;
    (apiClient as { post: unknown }).post = async () => ({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(webProxyService.deleteCachePeer("up"), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      (apiClient as { post: unknown }).post = original;
    }
  });
});
