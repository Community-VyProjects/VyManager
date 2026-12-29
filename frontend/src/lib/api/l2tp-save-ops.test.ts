import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  advancedOps,
  advancedProblem,
  authOps,
  authProblem,
  CALLING_SID,
  deleteProblem,
  generalOps,
  generalProblem,
  GLOBAL_ITEM,
  ipPoolOps,
  ipPoolProblem,
  ipsecOps,
  ipsecProblem,
  ipv6PoolOps,
  ipv6PoolProblem,
  isSessionLimit,
  localUserOps,
  localUserProblem,
  pppOptionsOps,
  pppOptionsProblem,
  radiusServerOps,
  radiusServerProblem,
  radiusSettingsOps,
  radiusSettingsProblem,
  type L2TPAdvancedDraft,
  type L2TPGeneralDraft,
  type L2TPIPSecDraft,
  type L2TPLocalUserDraft,
  type L2TPPppOptionsDraft,
  type L2TPRadiusServerDraft,
  type L2TPRadiusSettingsDraft,
} from "./l2tp-save-ops";
import {
  l2tpService,
  type BatchOperation,
  type L2TPConfigResponse,
  type L2TPIPSecSettings,
  type L2TPLocalUser,
  type L2TPPPPOptions,
  type L2TPRadiusServer,
  type L2TPRadiusSettings,
  type L2TPRanges,
} from "./l2tp";
import { apiClient } from "./client";
import { MASKED_SECRET } from "../save-ops";

/** As the backend serves them on 1.5. */
const RANGES: L2TPRanges = {
  mtu: { min: 128, max: 16384 },
  max_concurrent_sessions: { min: 0, max: 65535 },
  thread_count: { min: 1, max: 512 },
  interface_cache: { min: 1, max: 256000 },
  ppp_min_mtu: { min: 68, max: 65535 },
  ppp_mru: { min: 68, max: 65535 },
  shaper_fwmark: { min: 1, max: 2147483647 },
  ipsec_lifetime: { min: 30, max: 86400 },
  ipv6_prefix_mask: { min: 48, max: 128 },
  ipv6_delegation_prefix: { min: 32, max: 64 },
  radius_timeout: { min: 1, max: 60 },
  radius_max_try: { min: 1, max: 20 },
  radius_acct_interim_interval: { min: 1, max: 3600 },
  radius_acct_interim_jitter: { min: 1, max: 60 },
  radius_acct_timeout: { min: 0, max: 60 },
  radius_rate_limit_multiplier: { min: 0.001, max: 1000 },
  port: { min: 1, max: 65535 },
  radius_fail_time: { min: 0, max: 600 },
  radius_priority: { min: 1, max: 255 },
  rate_limit: { min: 1, max: 10000000 },
  lcp_echo: { min: 1, max: 9999999999 },
};

const ops = (...names: string[]) => names;
const names = (list: BatchOperation[]) => list.map((op) => op.op);

// ============================================================================
// Fixtures
// ============================================================================

function emptyRadius(): L2TPRadiusSettings {
  return {
    servers: [],
    preallocate_vif: false,
    dynamic_author: {},
    rate_limit: { enable: false },
  };
}

function emptyIpsec(): L2TPIPSecSettings {
  return { configured: false, authentication: { x509: { ca_certificates: [] } } };
}

function emptyPpp(): L2TPPPPOptions {
  return { disable_ccp: false, ipv6_accept_peer_interface_id: false };
}

function emptyConfig(): L2TPConfigResponse {
  return {
    configured: true,
    name_servers: [],
    wins_servers: [],
    authentication: { protocols: [], local_users: [], radius: emptyRadius() },
    ipsec_settings: emptyIpsec(),
    client_ip_pools: [],
    client_ipv6_pools: [],
    ppp_options: emptyPpp(),
    lns: {},
    limits: { enabled: false },
    log: {},
    extended_scripts: { enabled: false },
    shaper: { enabled: false },
    snmp: { enabled: false, master_agent: false },
    totals: { local_users: 0, radius_servers: 0, client_ip_pools: 0, client_ipv6_pools: 0 },
  };
}

function generalDraft(over: Partial<L2TPGeneralDraft> = {}): L2TPGeneralDraft {
  return {
    description: "",
    outside_address: "",
    gateway_address: "",
    name_servers: [],
    wins_servers: [],
    mtu: "",
    max_concurrent_sessions: "",
    thread_count: "",
    default_pool: "",
    default_ipv6_pool: "",
    ...over,
  };
}

function userDraft(over: Partial<L2TPLocalUserDraft> = {}): L2TPLocalUserDraft {
  return { username: "alice", password: "", static_ip: "", rate_download: "", rate_upload: "", disabled: false, ...over };
}

function serverDraft(over: Partial<L2TPRadiusServerDraft> = {}): L2TPRadiusServerDraft {
  return {
    address: "10.0.0.1",
    key: "",
    port: "",
    acct_port: "",
    priority: "",
    fail_time: "",
    disabled: false,
    backup: false,
    disable_accounting: false,
    ...over,
  };
}

function radiusDraft(over: Partial<L2TPRadiusSettingsDraft> = {}): L2TPRadiusSettingsDraft {
  return {
    source_address: "",
    timeout: "",
    max_try: "",
    nas_identifier: "",
    nas_ip_address: "",
    preallocate_vif: false,
    accounting_interim_interval: "",
    acct_interim_jitter: "",
    acct_timeout: "",
    dae_server: "",
    dae_port: "",
    dae_key: "",
    rate_limit_enable: false,
    rate_limit_attribute: "",
    rate_limit_vendor: "",
    rate_limit_multiplier: "",
    ...over,
  };
}

function ipsecDraft(over: Partial<L2TPIPSecDraft> = {}): L2TPIPSecDraft {
  return {
    mode: "",
    psk: "",
    ca_certificates: [],
    certificate: "",
    passphrase: "",
    ike_group: "",
    esp_group: "",
    ike_lifetime: "",
    lifetime: "",
    ...over,
  };
}

function pppDraft(over: Partial<L2TPPppOptionsDraft> = {}): L2TPPppOptionsDraft {
  return {
    ipv4: "",
    ipv6: "",
    mppe: "",
    disable_ccp: false,
    interface_cache: "",
    min_mtu: "",
    mru: "",
    lcp_echo_failure: "",
    lcp_echo_interval: "",
    lcp_echo_timeout: "",
    ipv6_interface_id: "",
    ipv6_peer_interface_id: "",
    ipv6_peer_interface_id_secret: "",
    ipv6_accept_peer_interface_id: false,
    ...over,
  };
}

function advancedDraft(over: Partial<L2TPAdvancedDraft> = {}): L2TPAdvancedDraft {
  return {
    lns_host_name: "",
    lns_shared_secret: "",
    log_level: "",
    limits_enabled: false,
    limits_burst: "",
    limits_connection_limit: "",
    limits_timeout: "",
    shaper_enabled: false,
    shaper_fwmark: "",
    snmp_enabled: false,
    snmp_master_agent: false,
    scripts_enabled: false,
    scripts_on_change: "",
    scripts_on_down: "",
    scripts_on_pre_up: "",
    scripts_on_up: "",
    ...over,
  };
}

const KEYWORDS = { interfaceId: ["random"], peerInterfaceId: ["random", CALLING_SID, "ipv4-addr"] };

// ============================================================================
// General
// ============================================================================

describe("general settings", () => {
  it("sets changed leaves, deletes cleared ones and diffs the server lists", () => {
    const current = { ...emptyConfig(), mtu: "1400", name_servers: ["1.1.1.1", "8.8.8.8"], default_pool: "old" };
    const result = generalOps(current, generalDraft({
      outside_address: "203.0.113.1",
      name_servers: ["8.8.8.8", "9.9.9.9"],
      wins_servers: ["10.0.0.10"],
      thread_count: "half",
    }));
    assert.deepEqual(result, [
      { op: "set_outside_address", value: "203.0.113.1" },
      { op: "delete_name_server", value: "1.1.1.1" },
      { op: "set_name_server", value: "9.9.9.9" },
      { op: "set_wins_server", value: "10.0.0.10" },
      { op: "delete_mtu" },
      { op: "set_thread_count", value: "half" },
      { op: "delete_default_pool" },
    ]);
    assert.deepEqual(generalOps(current, generalDraft({ mtu: "1400", name_servers: current.name_servers, default_pool: "old" })), []);
  });

  it("checks thread-count keywords from capabilities and the number range", () => {
    const current = emptyConfig();
    assert.equal(generalProblem(current, generalDraft({ thread_count: "all" }), RANGES, ["all", "half"]), null);
    assert.equal(generalProblem(current, generalDraft({ thread_count: "512" }), RANGES, ["all", "half"]), null);
    for (const bad of ["0", "513", "most"]) {
      assert.equal(generalProblem(current, generalDraft({ thread_count: bad }), RANGES, ["all", "half"])?.problem, "threadCountInvalid", bad);
    }
    // Without the capability the keyword is not taken.
    assert.equal(generalProblem(current, generalDraft({ thread_count: "all" }), RANGES, [])?.problem, "threadCountInvalid");
    // The message lists the served keywords.
    assert.deepEqual(generalProblem(current, generalDraft({ thread_count: "most" }), RANGES, ["all", "half"]), {
      problem: "threadCountInvalid", params: { keywords: "all, half", min: 1, max: 512 },
    });
  });

  it("does not recheck a stored thread count or MTU on an unrelated edit", () => {
    const current = { ...emptyConfig(), thread_count: "0", mtu: "100" };
    assert.equal(generalProblem(current, generalDraft({ thread_count: "0", mtu: "100", description: "x" }), RANGES, ["all"]), null);
    assert.equal(generalProblem(current, generalDraft({ thread_count: "600", mtu: "100" }), RANGES, ["all"])?.problem, "threadCountInvalid");
    assert.equal(generalProblem(current, generalDraft({ thread_count: "0", mtu: "99" }), RANGES, ["all"])?.problem, "mtuRange");
  });

  it("takes a max-sessions range and checks only a changed value", () => {
    assert.ok(isSessionLimit("100-200", RANGES.max_concurrent_sessions));
    assert.ok(!isSessionLimit("100-", RANGES.max_concurrent_sessions));
    assert.ok(!isSessionLimit("70000", RANGES.max_concurrent_sessions));
    const current = { ...emptyConfig(), max_concurrent_sessions: "99999" };
    assert.equal(generalProblem(current, generalDraft({ max_concurrent_sessions: "99999", mtu: "1400" }), RANGES, []), null);
    assert.equal(generalProblem(current, generalDraft({ max_concurrent_sessions: "5-10" }), RANGES, []), null);
    assert.equal(generalProblem(current, generalDraft({ max_concurrent_sessions: "70000" }), RANGES, [])?.problem, "maxSessionsRange");
  });

  it("refuses bad addresses only when added, and too many IPv4 name or WINS servers", () => {
    const current = { ...emptyConfig(), name_servers: ["bogus"] };
    assert.equal(generalProblem(current, generalDraft({ name_servers: ["bogus"] }), RANGES, []), null);
    assert.deepEqual(generalProblem(current, generalDraft({ name_servers: ["bogus", "nope"] }), RANGES, []), {
      problem: "nameServerInvalid", params: { value: "nope" },
    });
    assert.equal(generalProblem(emptyConfig(), generalDraft({ outside_address: "1.2.3" }), RANGES, [])?.problem, "outsideAddressInvalid");
    assert.equal(generalProblem(emptyConfig(), generalDraft({ wins_servers: ["2001:db8::1"] }), RANGES, [])?.problem, "winsServerInvalid");
    assert.equal(
      generalProblem(emptyConfig(), generalDraft({ name_servers: ["1.1.1.1", "2.2.2.2", "3.3.3.3"] }), RANGES, [])?.problem,
      "tooManyIpv4NameServers",
    );
    assert.equal(
      generalProblem(emptyConfig(), generalDraft({ name_servers: ["1.1.1.1", "2.2.2.2", "2001:db8::1"] }), RANGES, []),
      null,
    );
    assert.equal(
      generalProblem(emptyConfig(), generalDraft({ wins_servers: ["1.1.1.1", "2.2.2.2", "3.3.3.3"] }), RANGES, [])?.problem,
      "tooManyWinsServers",
    );
    // Lab: three IPv6 name servers commit, a fourth fails.
    const v6 = ["2001:db8::1", "2001:db8::2", "2001:db8::3"];
    assert.equal(generalProblem(emptyConfig(), generalDraft({ name_servers: [...v6, "1.1.1.1", "2.2.2.2"] }), RANGES, []), null);
    assert.deepEqual(generalProblem(emptyConfig(), generalDraft({ name_servers: [...v6, "2001:db8::4"] }), RANGES, []), {
      problem: "tooManyIpv6NameServers", params: { max: 3 },
    });
    assert.equal(generalProblem(emptyConfig(), generalDraft({ mtu: "127" }), RANGES, [])?.problem, "mtuRange");
    assert.equal(generalProblem(emptyConfig(), generalDraft({ description: "é".repeat(128) }), RANGES, [])?.problem, "descriptionTooLong");
  });

  it("checks a changed description as the lab does: UTF-8 bytes, one line, no quote", () => {
    const check = (description: string) => generalProblem(emptyConfig(), generalDraft({ description }), RANGES, []);
    assert.equal(check("测".repeat(85)), null);
    assert.deepEqual(check("测".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(check("it's"), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(check("a\nb"), { problem: "descriptionMultiline", params: {} });
    const stored = { ...emptyConfig(), description: "it's" };
    assert.equal(generalProblem(stored, generalDraft({ description: "it's" }), RANGES, []), null);
  });

  it("keeps the outside address while IPsec settings exist", () => {
    const current = { ...emptyConfig(), outside_address: "203.0.113.1", ipsec_settings: { ...emptyIpsec(), configured: true } };
    assert.equal(generalProblem(current, generalDraft(), RANGES, [])?.problem, "outsideAddressRequired");
    assert.equal(generalProblem(current, generalDraft({ outside_address: "203.0.113.1" }), RANGES, []), null);
  });
});

// ============================================================================
// Authentication
// ============================================================================

describe("authentication", () => {
  it("diffs the mode and the protocols", () => {
    const current = { protocols: ["pap", "chap"], local_users: [], radius: emptyRadius(), mode: "radius" };
    assert.deepEqual(authOps(current, { mode: "", protocols: ["chap", "mschap-v2"] }), [
      { op: "delete_auth_mode" },
      { op: "delete_auth_protocols", value: "pap" },
      { op: "set_auth_protocols", value: "mschap-v2" },
    ]);
  });

  it("needs a user for local mode (also unset) and a server for radius mode", () => {
    const current = { protocols: [], local_users: [], radius: emptyRadius() };
    assert.equal(authProblem(current, { mode: "", protocols: [] }, 1)?.problem, "localModeNeedsUser");
    assert.equal(authProblem(current, { mode: "radius", protocols: [] }, 0)?.problem, "radiusModeNeedsServer");
    assert.equal(authProblem(current, { mode: "noauth", protocols: [] }, 1), null);
  });

  it("needs a client IPv4 or IPv6 pool for local (also unset) and noauth mode", () => {
    const withUser = {
      protocols: [],
      local_users: [{ username: "u", password: MASKED_SECRET, disabled: false, rate_limit: {} }],
      radius: emptyRadius(),
    };
    assert.equal(authProblem(withUser, { mode: "local", protocols: [] }, 0)?.problem, "localModeNeedsPool");
    assert.equal(authProblem(withUser, { mode: "", protocols: [] }, 0)?.problem, "localModeNeedsPool");
    assert.equal(authProblem(withUser, { mode: "noauth", protocols: [] }, 0)?.problem, "localModeNeedsPool");
    // One IPv6 pool alone is enough (the page passes both pool counts together).
    const config = { ...emptyConfig(), client_ipv6_pools: [{ name: "v6", prefixes: [], delegates: [] }] };
    const pools = config.client_ip_pools.length + config.client_ipv6_pools.length;
    assert.equal(authProblem(withUser, { mode: "local", protocols: [] }, pools), null);
    assert.equal(authProblem(withUser, { mode: "noauth", protocols: [] }, pools), null);
    // RADIUS mode does not need a pool.
    const server = { address: "10.0.0.1", disabled: false, backup: false, disable_accounting: false };
    const withServer = { ...withUser, radius: { ...emptyRadius(), servers: [server] } };
    assert.equal(authProblem(withServer, { mode: "radius", protocols: [] }, 0), null);
  });
});

describe("page deletes the lab verify refuses", () => {
  const user = (username: string): L2TPLocalUser => ({ username, password: MASKED_SECRET, disabled: false, rate_limit: {} });
  const server = (address: string): L2TPRadiusServer => ({ address, key: MASKED_SECRET, disabled: false, backup: false, disable_accounting: false });
  const withAuth = (mode: string | null, users: string[], servers: string[]): L2TPConfigResponse => {
    const config = emptyConfig();
    config.authentication = { ...config.authentication, mode, local_users: users.map(user) };
    config.authentication.radius = { ...config.authentication.radius, servers: servers.map(server) };
    config.client_ip_pools = [{ name: "P", ranges: ["10.0.0.0/24"] }, { name: "Q", ranges: ["10.0.1.0/24"] }];
    return config;
  };

  it("keeps the last local user of local mode (also unset) and the last server of radius mode", () => {
    assert.equal(deleteProblem(withAuth(null, ["u"], []), { kind: "localUser", username: "u" })?.problem, "localModeNeedsUser");
    assert.equal(deleteProblem(withAuth("local", ["u"], []), { kind: "localUser", username: "u" })?.problem, "localModeNeedsUser");
    assert.equal(deleteProblem(withAuth("local", ["u", "v"], []), { kind: "localUser", username: "u" }), null);
    assert.equal(deleteProblem(withAuth("radius", ["u"], ["192.0.2.1"]), { kind: "localUser", username: "u" }), null);
    assert.equal(
      deleteProblem(withAuth("radius", [], ["192.0.2.1"]), { kind: "radiusServer", address: "192.0.2.1" })?.problem,
      "radiusModeNeedsServer",
    );
    assert.equal(deleteProblem(withAuth("local", ["u"], ["192.0.2.1"]), { kind: "radiusServer", address: "192.0.2.1" }), null);
  });

  it("keeps the last pool of local and noauth mode, counting IPv4 and IPv6 pools together", () => {
    const one = withAuth("noauth", [], []);
    one.client_ip_pools = [{ name: "P", ranges: [] }];
    assert.equal(deleteProblem(one, { kind: "ipPool", name: "P" })?.problem, "localModeNeedsPool");
    one.client_ipv6_pools = [{ name: "V", prefixes: [], delegates: [] }];
    assert.equal(deleteProblem(one, { kind: "ipPool", name: "P" }), null);
    one.client_ip_pools = [];
    assert.equal(deleteProblem(one, { kind: "ipv6Pool", name: "V" })?.problem, "localModeNeedsPool");
    one.authentication.mode = "radius";
    assert.equal(deleteProblem(one, { kind: "ipv6Pool", name: "V" }), null);
  });

  it("keeps an IPv4 pool another leaf names, but not a default IPv6 pool", () => {
    const config = withAuth("radius", [], ["192.0.2.1"]);
    config.default_pool = "P";
    assert.deepEqual(deleteProblem(config, { kind: "ipPool", name: "P" }), { problem: "poolIsDefault", params: { name: "P" } });
    config.default_pool = null;
    config.client_ip_pools = [{ name: "P", ranges: ["10.0.0.0/24"] }, { name: "Q", ranges: ["10.0.1.0/24"], next_pool: "P" }];
    assert.deepEqual(deleteProblem(config, { kind: "ipPool", name: "P" }), {
      problem: "poolIsNextPool",
      params: { name: "P", pool: "Q" },
    });
    assert.equal(deleteProblem(config, { kind: "ipPool", name: "Q" }), null);
    config.client_ipv6_pools = [{ name: "V", prefixes: [], delegates: [] }];
    config.default_ipv6_pool = "V";
    assert.equal(deleteProblem(config, { kind: "ipv6Pool", name: "V" }), null);
  });
});

// ============================================================================
// Local users
// ============================================================================

describe("local users", () => {
  const stored: L2TPLocalUser = {
    username: "alice",
    password: MASKED_SECRET,
    disabled: false,
    static_ip: "10.255.0.10",
    rate_limit: { download: "1000", upload: "500" },
  };

  it("creates a user with a password and both rate directions", () => {
    assert.deepEqual(localUserOps(null, userDraft({ password: "pw", rate_download: "10", rate_upload: "5", disabled: true })), [
      { op: "create_local_user" },
      { op: "set_local_user_password", value: "pw" },
      { op: "set_local_user_rate_limit_download", value: "10" },
      { op: "set_local_user_rate_limit_upload", value: "5" },
      { op: "set_local_user_disable" },
    ]);
  });

  it("keeps a stored password when blank, deletes the rate limit as one node", () => {
    assert.deepEqual(localUserOps(stored, userDraft({ static_ip: "", disabled: false })), [
      { op: "delete_local_user_static_ip" },
      { op: "delete_local_user_rate_limit" },
    ]);
    assert.deepEqual(localUserOps(stored, userDraft({ static_ip: "10.255.0.10", rate_download: "2000", rate_upload: "500" })), [
      { op: "set_local_user_rate_limit_download", value: "2000" },
    ]);
  });

  it("refuses an existing name, a missing or masked password and a one-way rate limit", () => {
    assert.equal(localUserProblem(null, userDraft({ password: "x" }), RANGES, ["alice"])?.problem, "userExists");
    assert.equal(localUserProblem(null, userDraft(), RANGES, [])?.problem, "passwordRequired");
    assert.equal(localUserProblem(null, userDraft({ password: MASKED_SECRET }), RANGES, [])?.problem, "secretIsMask");
    assert.equal(localUserProblem(stored, userDraft({ rate_download: "1000", rate_upload: "" }), RANGES, [])?.problem, "rateLimitBothDirections");
    assert.equal(localUserProblem(stored, userDraft({ rate_download: "0", rate_upload: "1" }), RANGES, [])?.problem, "rateDownloadRange");
    assert.equal(localUserProblem(stored, userDraft({ static_ip: "x" }), RANGES, [])?.problem, "staticIpInvalid");
    assert.equal(localUserProblem(stored, userDraft({ static_ip: "10.255.0.10", rate_download: "1000", rate_upload: "500" }), RANGES, []), null);
  });
});

// ============================================================================
// RADIUS servers
// ============================================================================

describe("RADIUS servers", () => {
  const stored: L2TPRadiusServer = {
    address: "10.0.0.1",
    key: MASKED_SECRET,
    port: "1812",
    disabled: true,
    backup: false,
    disable_accounting: false,
  };

  it("names the server in every value", () => {
    assert.deepEqual(radiusServerOps(null, serverDraft({ key: "k", port: "1812", backup: true })), [
      { op: "create_radius_server", value: "10.0.0.1" },
      { op: "set_radius_server_key", value: "10.0.0.1|k" },
      { op: "set_radius_server_port", value: "10.0.0.1|1812" },
      { op: "set_radius_server_backup", value: "10.0.0.1" },
    ]);
    assert.deepEqual(radiusServerOps(stored, serverDraft({ acct_port: "1813", priority: "5", fail_time: "0", disable_accounting: true })), [
      { op: "delete_radius_server_port", value: "10.0.0.1" },
      { op: "set_radius_server_acct_port", value: "10.0.0.1|1813" },
      { op: "set_radius_server_priority", value: "10.0.0.1|5" },
      { op: "set_radius_server_fail_time", value: "10.0.0.1|0" },
      { op: "delete_radius_server_disable", value: "10.0.0.1" },
      { op: "set_radius_server_disable_accounting", value: "10.0.0.1" },
    ]);
  });

  it("refuses a duplicate, a bad address, a missing or masked key and out-of-range numbers", () => {
    assert.equal(radiusServerProblem(null, serverDraft({ key: "k" }), RANGES, ["10.0.0.1"])?.problem, "addressExists");
    assert.equal(radiusServerProblem(null, serverDraft({ address: "10.0.0.1|x", key: "k" }), RANGES, [])?.problem, "addressInvalid");
    assert.equal(radiusServerProblem(null, serverDraft(), RANGES, [])?.problem, "keyRequired");
    assert.equal(radiusServerProblem(null, serverDraft({ key: MASKED_SECRET }), RANGES, [])?.problem, "secretIsMask");
    assert.equal(radiusServerProblem(null, serverDraft({ key: "ключ" }), RANGES, [])?.problem, "keyInvalid");
    assert.equal(radiusServerProblem(stored, serverDraft({ port: "0" }), RANGES, [])?.problem, "portRange");
    assert.equal(radiusServerProblem(stored, serverDraft({ priority: "256" }), RANGES, [])?.problem, "priorityRange");
    assert.equal(radiusServerProblem(stored, serverDraft({ fail_time: "601" }), RANGES, [])?.problem, "failTimeRange");
    assert.equal(radiusServerProblem(stored, serverDraft(), RANGES, []), null);
  });
});

// ============================================================================
// RADIUS settings
// ============================================================================

describe("RADIUS settings", () => {
  it("sets the leaves and the DAE server with its key", () => {
    assert.deepEqual(names(radiusSettingsOps(emptyRadius(), radiusDraft({
      source_address: "10.0.0.2",
      timeout: "5",
      max_try: "3",
      nas_identifier: "nas",
      nas_ip_address: "10.0.0.3",
      preallocate_vif: true,
      accounting_interim_interval: "60",
      acct_interim_jitter: "5",
      acct_timeout: "10",
      dae_server: "10.0.0.4",
      dae_port: "3799",
      dae_key: "secret",
      rate_limit_enable: true,
      rate_limit_attribute: "Filter-Id",
      rate_limit_vendor: "Cisco",
      rate_limit_multiplier: "0.5",
    }))), ops(
      "set_radius_source_address", "set_radius_timeout", "set_radius_max_try", "set_radius_nas_identifier",
      "set_radius_nas_ip_address", "set_radius_preallocate_vif", "set_radius_accounting_interim_interval",
      "set_radius_acct_interim_jitter", "set_radius_acct_timeout", "set_radius_dae_server", "set_radius_dae_port",
      "set_radius_dae_key", "set_radius_rate_limit_enable", "set_radius_rate_limit_attribute",
      "set_radius_rate_limit_vendor", "set_radius_rate_limit_multiplier",
    ));
  });

  const withDae: L2TPRadiusSettings = {
    ...emptyRadius(),
    dynamic_author: { server: "10.0.0.4", port: "3799", key: MASKED_SECRET },
    rate_limit: { enable: true, attribute: "Filter-Id" },
  };

  it("keeps the masked DAE key, deletes the node with the server and the port alone", () => {
    const keep = radiusDraft({ dae_server: "10.0.0.4", dae_port: "3799", dae_key: MASKED_SECRET, rate_limit_enable: true, rate_limit_attribute: "Filter-Id" });
    assert.deepEqual(radiusSettingsOps(withDae, keep), []);
    assert.deepEqual(radiusSettingsOps(withDae, { ...keep, dae_port: "" }), [{ op: "delete_radius_dae_port" }]);
    assert.deepEqual(radiusSettingsOps(withDae, { ...keep, dae_key: "new" }), [{ op: "set_radius_dae_key", value: "new" }]);
    assert.deepEqual(radiusSettingsOps(withDae, { ...keep, dae_server: "", dae_port: "3799" }), [{ op: "delete_radius_dae" }]);
  });

  it("refuses a DAE server without a key and a masked key with nothing stored", () => {
    assert.equal(radiusSettingsProblem(withDae, radiusDraft({ dae_server: "10.0.0.4", dae_key: "" }), RANGES)?.problem, "daeKeyRequired");
    assert.equal(radiusSettingsProblem(emptyRadius(), radiusDraft({ dae_server: "10.0.0.4", dae_key: MASKED_SECRET }), RANGES)?.problem, "secretIsMask");
    assert.equal(radiusSettingsProblem(withDae, radiusDraft({ dae_server: "10.0.0.4", dae_key: `${MASKED_SECRET}x` }), RANGES)?.problem, "secretContainsMask");
    assert.equal(radiusSettingsProblem(emptyRadius(), radiusDraft({ dae_port: "3799" }), RANGES)?.problem, "daeNeedsServer");
    // Clearing the stored server drops what is beside it, so the leftovers are not checked.
    assert.equal(radiusSettingsProblem(withDae, radiusDraft({ dae_port: "3799", dae_key: MASKED_SECRET }), RANGES), null);
  });

  it("keeps a port or key stored without a server editable and clears it", () => {
    const orphan: L2TPRadiusSettings = { ...emptyRadius(), dynamic_author: { port: "3799", key: MASKED_SECRET } };
    assert.deepEqual(radiusSettingsOps(orphan, radiusDraft({ dae_port: "3799", dae_key: MASKED_SECRET })), []);
    assert.deepEqual(radiusSettingsOps(orphan, radiusDraft({ dae_port: "", dae_key: MASKED_SECRET })), [{ op: "delete_radius_dae_port" }]);
    assert.deepEqual(radiusSettingsOps(orphan, radiusDraft({ dae_port: "3799", dae_key: "" })), [
      { op: "delete_radius_dae" },
      { op: "set_radius_dae_port", value: "3799" },
    ]);
    assert.deepEqual(radiusSettingsOps(orphan, radiusDraft()), [{ op: "delete_radius_dae" }]);
  });

  it("deletes the rate-limit node when every leaf is cleared, else the leaf", () => {
    const full: L2TPRadiusSettings = { ...emptyRadius(), rate_limit: { enable: true, attribute: "a", vendor: "v", multiplier: "2" } };
    assert.deepEqual(radiusSettingsOps(full, radiusDraft()), [{ op: "delete_radius_rate_limit" }]);
    assert.deepEqual(
      radiusSettingsOps(full, radiusDraft({ rate_limit_enable: false, rate_limit_attribute: "a", rate_limit_vendor: "", rate_limit_multiplier: "" })),
      [{ op: "delete_radius_rate_limit_enable" }, { op: "delete_radius_rate_limit_vendor" }, { op: "delete_radius_rate_limit_multiplier" }],
    );
    assert.deepEqual(
      radiusSettingsOps({ ...emptyRadius(), preallocate_vif: true, timeout: "5" }, radiusDraft({ rate_limit_enable: true })),
      [{ op: "delete_radius_timeout" }, { op: "delete_radius_preallocate_vif" }, { op: "set_radius_rate_limit_enable" }],
    );
  });

  it("checks the ranges and the decimal multiplier", () => {
    assert.equal(radiusSettingsProblem(emptyRadius(), radiusDraft({ timeout: "61" }), RANGES)?.problem, "timeoutRange");
    assert.equal(radiusSettingsProblem(emptyRadius(), radiusDraft({ acct_timeout: "0" }), RANGES), null);
    assert.equal(radiusSettingsProblem(emptyRadius(), radiusDraft({ rate_limit_multiplier: "0.0001" }), RANGES)?.problem, "multiplierRange");
    assert.equal(radiusSettingsProblem(emptyRadius(), radiusDraft({ rate_limit_multiplier: "0.001" }), RANGES), null);
    assert.equal(radiusSettingsProblem(emptyRadius(), radiusDraft({ source_address: "x" }), RANGES)?.problem, "sourceAddressInvalid");
    assert.equal(
      radiusSettingsProblem({ ...emptyRadius(), source_address: "x" }, radiusDraft({ source_address: "x" }), RANGES),
      null,
    );
  });
});

// ============================================================================
// IPsec
// ============================================================================

describe("IPsec settings", () => {
  const psk: L2TPIPSecSettings = {
    configured: true,
    authentication: { mode: "pre-shared-secret", pre_shared_secret: MASKED_SECRET, x509: { ca_certificates: [] } },
    ike_group: "IKE",
  };
  const x509: L2TPIPSecSettings = {
    configured: true,
    authentication: {
      mode: "x509",
      x509: { ca_certificates: ["ca1", "ca2"], certificate: "srv", passphrase: MASKED_SECRET },
    },
  };

  it("needs a mode, the outside address, and the secret of the mode", () => {
    assert.equal(ipsecProblem(emptyIpsec(), ipsecDraft({ lifetime: "3600" }), RANGES, "203.0.113.1")?.problem, "modeRequired");
    assert.equal(ipsecProblem(emptyIpsec(), ipsecDraft({ mode: "pre-shared-secret", psk: "s" }), RANGES, "")?.problem, "outsideAddressRequired");
    assert.equal(ipsecProblem(emptyIpsec(), ipsecDraft({ mode: "pre-shared-secret" }), RANGES, "1.2.3.4")?.problem, "pskRequired");
    assert.equal(ipsecProblem(emptyIpsec(), ipsecDraft({ mode: "pre-shared-secret", psk: MASKED_SECRET }), RANGES, "1.2.3.4")?.problem, "secretIsMask");
    assert.equal(ipsecProblem(psk, ipsecDraft({ mode: "pre-shared-secret" }), RANGES, "1.2.3.4"), null);
    assert.equal(ipsecProblem(emptyIpsec(), ipsecDraft({ mode: "x509", certificate: "srv" }), RANGES, "1.2.3.4")?.problem, "caRequired");
    assert.equal(ipsecProblem(emptyIpsec(), ipsecDraft({ mode: "x509", ca_certificates: ["ca"] }), RANGES, "1.2.3.4")?.problem, "certificateRequired");
    assert.equal(
      ipsecProblem(emptyIpsec(), ipsecDraft({ mode: "x509", ca_certificates: ["ca"], certificate: "c", passphrase: MASKED_SECRET }), RANGES, "1.2.3.4")?.problem,
      "secretIsMask",
    );
    assert.equal(
      ipsecProblem(x509, ipsecDraft({ mode: "x509", ca_certificates: ["ca1", "ca2"], certificate: "srv", passphrase: `${MASKED_SECRET}x` }), RANGES, "1.2.3.4")?.problem,
      "secretContainsMask",
    );
    assert.equal(ipsecProblem(psk, ipsecDraft({ mode: "pre-shared-secret", ike_lifetime: "29" }), RANGES, "1.2.3.4")?.problem, "ikeLifetimeRange");
    // Everything cleared removes the section: nothing to check.
    assert.equal(ipsecProblem(psk, ipsecDraft(), RANGES, ""), null);
  });

  it("switches x509 to PSK and back in one batch", () => {
    assert.deepEqual(ipsecOps(x509, ipsecDraft({ mode: "pre-shared-secret", psk: "s" })), [
      { op: "set_ipsec_auth_mode", value: "pre-shared-secret" },
      { op: "set_ipsec_psk", value: "s" },
      { op: "delete_ipsec_x509" },
    ]);
    assert.deepEqual(ipsecOps(psk, ipsecDraft({ mode: "x509", ca_certificates: ["ca1"], certificate: "srv", ike_group: "IKE" })), [
      { op: "set_ipsec_auth_mode", value: "x509" },
      { op: "delete_ipsec_psk" },
      { op: "set_ipsec_x509_ca_certificate", value: "ca1" },
      { op: "set_ipsec_x509_certificate", value: "srv" },
    ]);
  });

  it("drops the other mode's stored leaves whatever mode was loaded", () => {
    // PSK mode with an x509 subtree left beside it (both commit), and a mode-less section with a PSK.
    const both: L2TPIPSecSettings = {
      configured: true,
      authentication: {
        mode: "pre-shared-secret",
        pre_shared_secret: MASKED_SECRET,
        x509: { ca_certificates: ["ca1"], certificate: "srv" },
      },
    };
    assert.deepEqual(ipsecOps(both, ipsecDraft({ mode: "pre-shared-secret" })), [{ op: "delete_ipsec_x509" }]);
    const modeless: L2TPIPSecSettings = {
      configured: true,
      authentication: { pre_shared_secret: MASKED_SECRET, x509: { ca_certificates: [] } },
    };
    assert.deepEqual(ipsecOps(modeless, ipsecDraft({ mode: "x509", ca_certificates: ["ca1"], certificate: "srv" })), [
      { op: "set_ipsec_auth_mode", value: "x509" },
      { op: "delete_ipsec_psk" },
      { op: "set_ipsec_x509_ca_certificate", value: "ca1" },
      { op: "set_ipsec_x509_certificate", value: "srv" },
    ]);
  });

  it("edits the CA list one value at a time and the passphrase by the mask rule", () => {
    const keep = ipsecDraft({ mode: "x509", ca_certificates: ["ca2", "ca3"], certificate: "srv", passphrase: MASKED_SECRET });
    assert.deepEqual(ipsecOps(x509, keep), [
      { op: "delete_ipsec_x509_ca_certificate_value", value: "ca1" },
      { op: "set_ipsec_x509_ca_certificate", value: "ca3" },
    ]);
    assert.deepEqual(ipsecOps(x509, { ...keep, ca_certificates: ["ca1", "ca2"], passphrase: "" }), [
      { op: "delete_ipsec_x509_passphrase" },
    ]);
    assert.deepEqual(ipsecOps(x509, { ...keep, ca_certificates: ["ca1", "ca2"], certificate: "other", passphrase: "pp" }), [
      { op: "set_ipsec_x509_certificate", value: "other" },
      { op: "set_ipsec_x509_passphrase", value: "pp" },
    ]);
  });

  it("sets and clears the groups and lifetimes, and removes the section when everything is cleared", () => {
    assert.deepEqual(ipsecOps(psk, ipsecDraft({ mode: "pre-shared-secret", esp_group: "ESP", ike_lifetime: "3600", lifetime: "1800" })), [
      { op: "delete_ipsec_ike_group" },
      { op: "set_ipsec_esp_group", value: "ESP" },
      { op: "set_ipsec_ike_lifetime", value: "3600" },
      { op: "set_ipsec_lifetime", value: "1800" },
    ]);
    assert.deepEqual(ipsecOps({ ...psk, esp_group: "E", ike_lifetime: "60", lifetime: "60" }, ipsecDraft({ mode: "pre-shared-secret", ike_group: "IKE" })), [
      { op: "delete_ipsec_esp_group" },
      { op: "delete_ipsec_ike_lifetime" },
      { op: "delete_ipsec_lifetime" },
    ]);
    assert.deepEqual(ipsecOps(x509, ipsecDraft({ passphrase: MASKED_SECRET })), [{ op: "delete_ipsec_settings" }]);
    assert.deepEqual(ipsecOps(emptyIpsec(), ipsecDraft()), []);
  });
});

// ============================================================================
// Pools
// ============================================================================

describe("client IPv4 pools", () => {
  it("creates, diffs ranges and deletes the range node when emptied", () => {
    assert.deepEqual(ipPoolOps(null, { name: "p1", ranges: ["10.0.0.0/24"], next_pool: "p2" }), [
      { op: "create_client_ip_pool" },
      { op: "set_client_ip_pool_range", value: "10.0.0.0/24" },
      { op: "set_client_ip_pool_next_pool", value: "p2" },
    ]);
    const stored = { name: "p1", ranges: ["10.0.0.0/24", "10.0.1.0/24"], next_pool: "p2" };
    assert.deepEqual(ipPoolOps(stored, { name: "p1", ranges: ["10.0.1.0/24"], next_pool: "" }), [
      { op: "delete_client_ip_pool_range_value", value: "10.0.0.0/24" },
      { op: "delete_client_ip_pool_next_pool" },
    ]);
    assert.deepEqual(ipPoolOps(stored, { name: "p1", ranges: [], next_pool: "" }), [
      { op: "delete_client_ip_pool_range" },
      { op: "delete_client_ip_pool_next_pool" },
    ]);
  });

  it("checks the name, a new range, self next-pool and next-pool without a range", () => {
    assert.equal(ipPoolProblem(null, { name: "", ranges: [], next_pool: "" }, [])?.problem, "poolNameRequired");
    assert.equal(ipPoolProblem(null, { name: "p1", ranges: [], next_pool: "" }, [{ name: "p1", ranges: [] }])?.problem, "poolExists");
    assert.equal(ipPoolProblem(null, { name: ".bad", ranges: [], next_pool: "" }, [])?.problem, "poolNameInvalid");
    assert.equal(ipPoolProblem(null, { name: "p1", ranges: ["10.0.0.1"], next_pool: "" }, [])?.problem, "rangeInvalid");
    assert.equal(ipPoolProblem(null, { name: "p1", ranges: ["10.0.0.1-10.0.0.9"], next_pool: "p1" }, [])?.problem, "nextPoolLoop");
    assert.equal(ipPoolProblem(null, { name: "p1", ranges: [], next_pool: "p2" }, [])?.problem, "nextPoolWithoutRange");
    // A stored range a newer check would refuse does not block the save.
    const odd = { name: "p1", ranges: ["odd"] };
    assert.equal(ipPoolProblem(odd, { name: "p1", ranges: ["odd"], next_pool: "" }, [odd]), null);
  });

  it("refuses a next-pool chain that comes back to the pool (lab: circular reference)", () => {
    const r = ["10.0.0.0/24"];
    // Two pools: A -> B -> A.
    const two = [{ name: "A", ranges: r }, { name: "B", ranges: r, next_pool: "A" }];
    assert.deepEqual(ipPoolProblem(two[0], { name: "A", ranges: r, next_pool: "B" }, two), {
      problem: "nextPoolLoop", params: { pools: "A → B → A" },
    });
    // Three pools: a new C -> A -> B -> C.
    const three = [{ name: "A", ranges: r, next_pool: "B" }, { name: "B", ranges: r, next_pool: "C" }];
    assert.deepEqual(ipPoolProblem(null, { name: "C", ranges: r, next_pool: "A" }, three), {
      problem: "nextPoolLoop", params: { pools: "C → A → B → C" },
    });
    // A chain that ends, or loops without reaching this pool, is not this pool's loop.
    const chain = [{ name: "A", ranges: r, next_pool: "B" }, { name: "B", ranges: r, next_pool: "C" }, { name: "C", ranges: r }];
    assert.equal(ipPoolProblem(null, { name: "D", ranges: r, next_pool: "A" }, chain), null);
    const otherLoop = [{ name: "A", ranges: r, next_pool: "B" }, { name: "B", ranges: r, next_pool: "A" }];
    assert.equal(ipPoolProblem(null, { name: "D", ranges: r, next_pool: "A" }, otherLoop), null);
    // Clearing the stored next-pool of a looped pool breaks the loop.
    assert.equal(ipPoolProblem(two[0], { name: "A", ranges: r, next_pool: "" }, [{ ...two[0], next_pool: "B" }, two[1]]), null);
  });
});

describe("client IPv6 pools", () => {
  const stored = {
    name: "v6",
    prefixes: [{ prefix: "2001:db8::/48", mask: "64" }, { prefix: "2001:db8:1::/48" }],
    delegates: [{ prefix: "2001:db8:f::/48", delegation_prefix: "56" }],
  };

  it("creates a pool with prefixes and delegates", () => {
    assert.deepEqual(ipv6PoolOps(null, {
      name: "v6",
      prefixes: [{ prefix: "2001:db8::/48", mask: "64" }, { prefix: "2001:db8:1::/48", mask: "" }],
      delegates: [{ prefix: "2001:db8:f::/48", delegation_prefix: "56" }, { prefix: "2001:db8:e::/48", delegation_prefix: "" }],
    }), [
      { op: "create_client_ipv6_pool" },
      { op: "set_client_ipv6_pool_prefix_mask", value: "2001:db8::/48|64" },
      { op: "set_client_ipv6_pool_prefix", value: "2001:db8:1::/48" },
      { op: "set_client_ipv6_pool_delegate_prefix", value: "2001:db8:f::/48|56" },
      { op: "set_client_ipv6_pool_delegate", value: "2001:db8:e::/48" },
    ]);
  });

  it("deletes removed rows and cleared child leaves", () => {
    assert.deepEqual(ipv6PoolOps(stored, {
      name: "v6",
      prefixes: [{ prefix: "2001:db8::/48", mask: "" }],
      delegates: [{ prefix: "2001:db8:e::/48", delegation_prefix: "60" }],
    }), [
      { op: "delete_client_ipv6_pool_prefix", value: "2001:db8:1::/48" },
      { op: "delete_client_ipv6_pool_prefix_mask", value: "2001:db8::/48" },
      { op: "delete_client_ipv6_pool_delegate", value: "2001:db8:f::/48" },
      { op: "set_client_ipv6_pool_delegate_prefix", value: "2001:db8:e::/48|60" },
    ]);
    assert.deepEqual(ipv6PoolOps(stored, {
      name: "v6",
      prefixes: [{ prefix: "2001:db8::/48", mask: "64" }, { prefix: "2001:db8:1::/48", mask: "" }],
      delegates: [{ prefix: "2001:db8:f::/48", delegation_prefix: "" }],
    }), [{ op: "delete_client_ipv6_pool_delegate_prefix", value: "2001:db8:f::/48" }]);
  });

  it("checks rows, ranges, duplicates and a delegate without a prefix", () => {
    const draft = (prefixes: { prefix: string; mask: string }[], delegates: { prefix: string; delegation_prefix: string }[] = []) =>
      ({ name: "n", prefixes, delegates });
    assert.equal(ipv6PoolProblem(null, draft([{ prefix: "", mask: "64" }]), RANGES, [])?.problem, "prefixRequired");
    assert.equal(ipv6PoolProblem(null, draft([{ prefix: "2001:db8::/48|1", mask: "" }]), RANGES, [])?.problem, "prefixInvalid");
    assert.equal(ipv6PoolProblem(null, draft([{ prefix: "2001:db8::/48", mask: "" }, { prefix: "2001:db8::/48", mask: "" }]), RANGES, [])?.problem, "duplicatePrefix");
    assert.deepEqual(ipv6PoolProblem(null, draft([{ prefix: "2001:db8::/48", mask: "47" }]), RANGES, []), {
      problem: "maskRange", params: { min: RANGES.ipv6_prefix_mask.min, max: RANGES.ipv6_prefix_mask.max, prefix: "2001:db8::/48" },
    });
    assert.equal(ipv6PoolProblem(null, draft([], [{ prefix: "2001:db8:f::/48", delegation_prefix: "56" }]), RANGES, [])?.problem, "delegateWithoutPrefix");
    assert.equal(
      ipv6PoolProblem(null, draft([{ prefix: "2001:db8::/48", mask: "" }], [{ prefix: "2001:db8:f::/48", delegation_prefix: "65" }]), RANGES, [])?.problem,
      "delegationPrefixRange",
    );
    assert.equal(ipv6PoolProblem(null, draft([{ prefix: "", mask: "" }]), RANGES, []), null);
  });
});

// ============================================================================
// PPP options
// ============================================================================

describe("PPP options", () => {
  it("sets every leaf on an empty node", () => {
    assert.deepEqual(names(pppOptionsOps(emptyPpp(), pppDraft({
      ipv4: "allow",
      ipv6: "prefer",
      mppe: "require",
      disable_ccp: true,
      interface_cache: "10",
      min_mtu: "1280",
      mru: "1400",
      lcp_echo_failure: "3",
      lcp_echo_interval: "30",
      lcp_echo_timeout: "60",
      ipv6_interface_id: "random",
      ipv6_peer_interface_id: CALLING_SID,
      ipv6_peer_interface_id_secret: "0123456789abcdef",
      ipv6_accept_peer_interface_id: true,
    }), true)), ops(
      "set_ppp_ipv4", "set_ppp_ipv6", "set_ppp_mppe", "set_ppp_disable_ccp", "set_ppp_interface_cache", "set_ppp_min_mtu",
      "set_ppp_mru", "set_ppp_lcp_echo_failure", "set_ppp_lcp_echo_interval", "set_ppp_lcp_echo_timeout",
      "set_ppp_ipv6_interface_id", "set_ppp_ipv6_peer_interface_id", "set_ppp_ipv6_peer_interface_id_secret",
      "set_ppp_ipv6_accept_peer_interface_id",
    ));
  });

  it("deletes the node when every shown leaf is cleared, else the leaf", () => {
    const stored: L2TPPPPOptions = { ...emptyPpp(), ipv4: "allow", mru: "1400", disable_ccp: true };
    assert.deepEqual(pppOptionsOps(stored, pppDraft(), true), [{ op: "delete_ppp_options" }]);
    assert.deepEqual(pppOptionsOps(stored, pppDraft({ ipv4: "allow" }), true), [
      { op: "delete_ppp_disable_ccp" },
      { op: "delete_ppp_mru" },
    ]);
    // A secret the screen hides (not on calling-sid) does not keep the node alive.
    assert.deepEqual(
      pppOptionsOps({ ...stored, ipv6_peer_interface_id_secret: MASKED_SECRET }, pppDraft({ ipv6_peer_interface_id_secret: MASKED_SECRET }), true),
      [{ op: "delete_ppp_options" }],
    );
  });

  it("keeps, replaces and deletes the calling-sid secret", () => {
    const stored: L2TPPPPOptions = { ...emptyPpp(), ipv6_peer_interface_id: CALLING_SID, ipv6_peer_interface_id_secret: MASKED_SECRET };
    const keep = pppDraft({ ipv6_peer_interface_id: CALLING_SID, ipv6_peer_interface_id_secret: MASKED_SECRET });
    assert.deepEqual(pppOptionsOps(stored, keep, true), []);
    assert.deepEqual(pppOptionsOps(stored, { ...keep, ipv6_peer_interface_id: "random" }, true), [
      { op: "set_ppp_ipv6_peer_interface_id", value: "random" },
      { op: "delete_ppp_ipv6_peer_interface_id_secret" },
    ]);
    assert.equal(pppOptionsProblem(stored, { ...keep, ipv6_peer_interface_id_secret: "" }, RANGES, true, KEYWORDS)?.problem, "peerSecretRequired");
    assert.equal(pppOptionsProblem(emptyPpp(), { ...keep }, RANGES, true, KEYWORDS)?.problem, "secretIsMask");
    assert.equal(
      pppOptionsProblem(stored, { ...keep, ipv6_peer_interface_id_secret: `${MASKED_SECRET}0123456789abcdef` }, RANGES, true, KEYWORDS)?.problem,
      "secretContainsMask",
    );
    assert.equal(pppOptionsProblem(stored, { ...keep, ipv6_peer_interface_id_secret: "short" }, RANGES, true, KEYWORDS)?.problem, "peerSecretInvalid");
    // 1.4 has no secret leaf: nothing is checked or sent for it.
    assert.equal(pppOptionsProblem(emptyPpp(), pppDraft({ ipv6_peer_interface_id: CALLING_SID }), RANGES, false, KEYWORDS), null);
    assert.deepEqual(pppOptionsOps(emptyPpp(), pppDraft({ ipv6_peer_interface_id: CALLING_SID, ipv6_peer_interface_id_secret: "x" }), false), [
      { op: "set_ppp_ipv6_peer_interface_id", value: CALLING_SID },
    ]);
  });

  it("checks the ranges, the LCP minimums and the interface ids from the capability keywords", () => {
    assert.equal(pppOptionsProblem(emptyPpp(), pppDraft({ min_mtu: "67" }), RANGES, true, KEYWORDS)?.problem, "minMtuRange");
    // The LCP echo leaves are positive with no lab upper bound: the messages name `{min}` alone.
    const atLeast = { min: 1, max: 9999999999 };
    const lcp = (patch: Parameters<typeof pppDraft>[0]) => pppOptionsProblem(emptyPpp(), pppDraft(patch), RANGES, true, KEYWORDS);
    assert.deepEqual(lcp({ lcp_echo_interval: "0" }), { problem: "lcpEchoIntervalMin", params: atLeast });
    assert.deepEqual(lcp({ lcp_echo_failure: "0" }), { problem: "lcpEchoFailureMin", params: atLeast });
    assert.deepEqual(lcp({ lcp_echo_timeout: "-1" }), { problem: "lcpEchoTimeoutMin", params: atLeast });
    for (const bad of ["abc", "12abc", "1.5", "1e3", "+5", "0x10"]) {
      assert.deepEqual(lcp({ lcp_echo_failure: bad }), { problem: "lcpEchoFailureMin", params: atLeast }, bad);
    }
    assert.equal(lcp({ lcp_echo_failure: "1", lcp_echo_interval: "30", lcp_echo_timeout: "999999999" }), null);
    // A blank is unset; surrounding spaces are not part of the number.
    assert.equal(lcp({ lcp_echo_failure: "", lcp_echo_interval: "   ", lcp_echo_timeout: " 3 " }), null);
    // The served top is the ten digits the shared check reads.
    assert.equal(lcp({ lcp_echo_timeout: "9999999999" }), null);
    assert.deepEqual(lcp({ lcp_echo_timeout: "10000000000" }), { problem: "lcpEchoTimeoutMin", params: atLeast });
    assert.equal(pppOptionsProblem(emptyPpp(), pppDraft({ ipv6_interface_id: "1:2:3:4" }), RANGES, true, KEYWORDS), null);
    assert.equal(pppOptionsProblem(emptyPpp(), pppDraft({ ipv6_interface_id: "a:b:c:d" }), RANGES, true, KEYWORDS)?.problem, "interfaceIdInvalid");
    assert.equal(pppOptionsProblem(emptyPpp(), pppDraft({ ipv6_peer_interface_id: "ipv4-addr" }), RANGES, true, KEYWORDS), null);
    assert.equal(pppOptionsProblem(emptyPpp(), pppDraft({ ipv6_interface_id: "ipv4-addr" }), RANGES, true, KEYWORDS)?.problem, "interfaceIdInvalid");
    // The messages list the served keywords.
    assert.deepEqual(pppOptionsProblem(emptyPpp(), pppDraft({ ipv6_interface_id: "x" }), RANGES, true, KEYWORDS)?.params, {
      value: "x", keywords: "random",
    });
    assert.deepEqual(pppOptionsProblem(emptyPpp(), pppDraft({ ipv6_peer_interface_id: "x" }), RANGES, true, KEYWORDS)?.params, {
      value: "x", keywords: "random, calling-sid, ipv4-addr",
    });
    // A stored id is not rechecked.
    assert.equal(pppOptionsProblem({ ...emptyPpp(), ipv6_interface_id: "odd" }, pppDraft({ ipv6_interface_id: "odd" }), RANGES, true, KEYWORDS), null);
  });
});

// ============================================================================
// Advanced
// ============================================================================

describe("advanced settings", () => {
  it("turns a bare section on and off, and sets its leaves", () => {
    assert.deepEqual(names(advancedOps(emptyConfig(), advancedDraft({
      limits_enabled: true,
      shaper_enabled: true,
      snmp_enabled: true,
      scripts_enabled: true,
    }))), ops("set_limits", "set_shaper", "set_snmp", "set_extended_scripts"));
    assert.deepEqual(names(advancedOps(emptyConfig(), advancedDraft({
      lns_host_name: "lns",
      lns_shared_secret: "s",
      log_level: "3",
      limits_enabled: true,
      limits_burst: "10",
      limits_connection_limit: "60/sec",
      limits_timeout: "60",
      shaper_enabled: true,
      shaper_fwmark: "5",
      snmp_enabled: true,
      snmp_master_agent: true,
      scripts_enabled: true,
      scripts_on_change: "/config/scripts/a",
      scripts_on_down: "/config/scripts/b",
      scripts_on_pre_up: "/config/scripts/c",
      scripts_on_up: "/config/scripts/d",
    }))), ops(
      "set_lns_host_name", "set_lns_shared_secret", "set_log_level", "set_limits_burst", "set_limits_connection_limit",
      "set_limits_timeout", "set_shaper_fwmark", "set_snmp_master_agent", "set_extended_scripts_on_change",
      "set_extended_scripts_on_down", "set_extended_scripts_on_pre_up", "set_extended_scripts_on_up",
    ));
    const on: L2TPConfigResponse = {
      ...emptyConfig(),
      limits: { enabled: true, burst: "10" },
      shaper: { enabled: true, fwmark: "5" },
      snmp: { enabled: true, master_agent: true },
      extended_scripts: { enabled: true, on_up: "/x" },
      log: { level: "3" },
    };
    assert.deepEqual(names(advancedOps(on, advancedDraft())), ops(
      "delete_log_level", "delete_limits", "delete_shaper", "delete_snmp", "delete_extended_scripts",
    ));
    assert.deepEqual(names(advancedOps(on, advancedDraft({
      log_level: "3", limits_enabled: true, shaper_enabled: true, snmp_enabled: true, scripts_enabled: true,
    }))), ops(
      "delete_limits_burst", "delete_shaper_fwmark", "delete_snmp_master_agent", "delete_extended_scripts_on_up",
    ));
    assert.deepEqual(names(advancedOps(
      { ...on, limits: { enabled: true, connection_limit: "1/sec", timeout: "5" }, extended_scripts: { enabled: true, on_change: "/a", on_down: "/b", on_pre_up: "/c" } },
      advancedDraft({ log_level: "3", limits_enabled: true, shaper_enabled: true, shaper_fwmark: "5", snmp_enabled: true, snmp_master_agent: true, scripts_enabled: true }),
    )), ops(
      "delete_limits_connection_limit", "delete_limits_timeout", "delete_extended_scripts_on_change",
      "delete_extended_scripts_on_down", "delete_extended_scripts_on_pre_up",
    ));
  });

  it("deletes the LNS node when both leaves are cleared, else the leaf; the secret follows the mask rule", () => {
    const current = { ...emptyConfig(), lns: { host_name: "lns", shared_secret: MASKED_SECRET } };
    assert.deepEqual(advancedOps(current, advancedDraft()), [{ op: "delete_lns" }]);
    assert.deepEqual(advancedOps(current, advancedDraft({ lns_host_name: "lns", lns_shared_secret: MASKED_SECRET })), []);
    assert.deepEqual(advancedOps(current, advancedDraft({ lns_host_name: "lns" })), [{ op: "delete_lns_shared_secret" }]);
    assert.deepEqual(advancedOps(current, advancedDraft({ lns_shared_secret: MASKED_SECRET })), [{ op: "delete_lns_host_name" }]);
  });

  it("checks the host name, a masked secret, the connection limit and the fwmark", () => {
    assert.equal(advancedProblem(emptyConfig(), advancedDraft({ lns_host_name: "-x" }), RANGES)?.problem, "hostNameInvalid");
    assert.equal(advancedProblem(emptyConfig(), advancedDraft({ lns_shared_secret: MASKED_SECRET }), RANGES)?.problem, "secretIsMask");
    const lns = { ...emptyConfig(), lns: { ...emptyConfig().lns, shared_secret: MASKED_SECRET } };
    assert.equal(advancedProblem(lns, advancedDraft({ lns_shared_secret: `${MASKED_SECRET}x` }), RANGES)?.problem, "secretContainsMask");
    assert.equal(advancedProblem(emptyConfig(), advancedDraft({ limits_enabled: true, limits_connection_limit: "10" }), RANGES)?.problem, "connectionLimitFormat");
    assert.equal(advancedProblem(emptyConfig(), advancedDraft({ limits_enabled: true, limits_connection_limit: "10/min" }), RANGES), null);
    assert.equal(advancedProblem(emptyConfig(), advancedDraft({ shaper_enabled: true, shaper_fwmark: "0" }), RANGES)?.problem, "fwmarkRange");
    assert.equal(advancedProblem(emptyConfig(), advancedDraft({ shaper_enabled: false, shaper_fwmark: "0" }), RANGES), null);
  });
});

// ============================================================================
// Service
// ============================================================================

describe("L2TP service", () => {
  it("posts one batch, makes no request for an empty one and never refreshes the cache itself", async () => {
    const original = apiClient.post;
    const calls: { url: string; body: unknown }[] = [];
    apiClient.post = (async (url: string, body: unknown) => {
      calls.push({ url, body });
      return { success: true };
    }) as typeof apiClient.post;
    try {
      await l2tpService.batchConfigure(GLOBAL_ITEM, []);
      assert.equal(calls.length, 0);
      await l2tpService.deleteRadiusServer("10.0.0.1");
      await l2tpService.deleteLocalUser("alice");
      assert.deepEqual(calls, [
        { url: "/vyos/vpn/l2tp/batch", body: { item_name: "l2tp", operations: [{ op: "delete_radius_server", value: "10.0.0.1" }] } },
        { url: "/vyos/vpn/l2tp/batch", body: { item_name: "alice", operations: [{ op: "delete_local_user" }] } },
      ]);
    } finally {
      apiClient.post = original;
    }
  });

  it("throws a refused commit", async () => {
    const original = apiClient.post;
    apiClient.post = (async () => ({ success: false, error: "commit failed" })) as typeof apiClient.post;
    try {
      await assert.rejects(() => l2tpService.deleteL2TP(), { message: "commit failed" });
    } finally {
      apiClient.post = original;
    }
  });
});

describe("the served bounds", () => {
  it("decide every numeric check", () => {
    const only = { min: 7, max: 8 };
    assert.equal(generalProblem(emptyConfig(), generalDraft({ mtu: "1400" }), RANGES, []), null);
    assert.deepEqual(generalProblem(emptyConfig(), generalDraft({ mtu: "1400" }), { ...RANGES, mtu: only }, []),
      { problem: "mtuRange", params: only });
    assert.deepEqual(generalProblem(emptyConfig(), generalDraft({ max_concurrent_sessions: "7-9" }),
      { ...RANGES, max_concurrent_sessions: only }, []), { problem: "maxSessionsRange", params: only });
    const half = { min: 0.5, max: 1.5 };
    const multiplier = (value: string) =>
      radiusSettingsProblem(emptyRadius(), radiusDraft({ rate_limit_multiplier: value }), { ...RANGES, radius_rate_limit_multiplier: half });
    assert.equal(multiplier("1.5"), null);
    assert.deepEqual(multiplier("1.6"), { problem: "multiplierRange", params: half });
  });
});
