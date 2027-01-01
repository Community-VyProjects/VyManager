import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  advancedOps,
  advancedProblem,
  authOps,
  authProblem,
  generalOps,
  generalProblem,
  interfaceOps,
  interfaceProblem,
  ipPoolOps,
  ipPoolProblem,
  ipv6PoolOps,
  ipv6PoolProblem,
  isVlanValue,
  localUserOps,
  localUserProblem,
  pppOptionsOps,
  pppOptionsProblem,
  radiusServerOps,
  radiusServerProblem,
  radiusSettingsOps,
  radiusSettingsProblem,
  isPoolRange,
  type PPPoEAdvancedDraft,
  type PPPoEGeneralDraft,
  type PPPoELocalUserDraft,
  type PPPoEPppOptionsDraft,
  type PPPoERadiusServerDraft,
  type PPPoERadiusSettingsDraft,
} from "./pppoe-server-save-ops";
import {
  pppoeServerService,
  type BatchOperation,
  type PPPoEConfigResponse,
  type PPPoELocalUser,
  type PPPoEPppOptions,
  type PPPoERadiusServer,
  type PPPoERadiusSettings,
  type PPPoERanges,
} from "./pppoe-server";
import { apiClient } from "./client";
import { MASKED_SECRET } from "../save-ops";

/** As the backend serves them on 1.5. */
const RANGES: PPPoERanges = {
  mtu: { min: 128, max: 16384 },
  max_concurrent_sessions: { min: 0, max: 65535 },
  thread_count: { min: 1, max: 512 },
  pado_delay: { min: 1, max: 999999 },
  pado_sessions: { min: 1, max: 999999 },
  interface_cache: { min: 1, max: 256000 },
  ppp_min_mtu: { min: 68, max: 65535 },
  ppp_mru: { min: 68, max: 65535 },
  shaper_fwmark: { min: 1, max: 2147483647 },
  vlan: { min: 1, max: 4094 },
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

/** What the advanced check reads of the capabilities. */
const CAPS = { ranges: RANGES, values: { pado_delay_keywords: ["disable"] } };

const THREAD_KEYWORDS = ["all", "half"];

function radius(overrides: Partial<PPPoERadiusSettings> = {}): PPPoERadiusSettings {
  return {
    servers: [],
    preallocate_vif: false,
    dynamic_author: {},
    rate_limit: { enable: false },
    ...overrides,
  };
}

function pppOptions(overrides: Partial<PPPoEPppOptions> = {}): PPPoEPppOptions {
  return { disable_ccp: false, ipv6_accept_peer_interface_id: false, ...overrides };
}

function config(overrides: Partial<PPPoEConfigResponse> = {}): PPPoEConfigResponse {
  return {
    configured: true,
    service_names: [],
    name_servers: [],
    wins_servers: [],
    accept_any_service: false,
    accept_blank_service: false,
    pado_delays: [],
    log: {},
    shaper: { enabled: false },
    snmp: { enabled: false, master_agent: false },
    extended_scripts: { enabled: false },
    limits: { enabled: false },
    ppp_options: pppOptions(),
    authentication: { protocols: [], any_login: false, local_users: [], radius: radius() },
    client_ip_pools: [],
    client_ipv6_pools: [],
    interfaces: [],
    totals: { local_users: 0, radius_servers: 0, client_ip_pools: 0, client_ipv6_pools: 0, interfaces: 0 },
    ...overrides,
  };
}

function generalDraft(current: PPPoEConfigResponse, overrides: Partial<PPPoEGeneralDraft> = {}): PPPoEGeneralDraft {
  return {
    description: current.description || "",
    access_concentrator: current.access_concentrator || "",
    service_names: current.service_names,
    gateway_address: current.gateway_address || "",
    name_servers: current.name_servers,
    wins_servers: current.wins_servers,
    mtu: current.mtu || "",
    max_concurrent_sessions: current.max_concurrent_sessions || "",
    thread_count: current.thread_count || "",
    default_pool: current.default_pool || "",
    default_ipv6_pool: current.default_ipv6_pool || "",
    session_control: current.session_control || "",
    accept_any_service: current.accept_any_service,
    accept_blank_service: current.accept_blank_service,
    ...overrides,
  };
}

function userDraft(current: PPPoELocalUser | null, overrides: Partial<PPPoELocalUserDraft> = {}): PPPoELocalUserDraft {
  return {
    username: current?.username || "",
    password: "",
    static_ip: current?.static_ip || "",
    rate_download: current?.rate_limit.download || "",
    rate_upload: current?.rate_limit.upload || "",
    disabled: current?.disabled || false,
    ...overrides,
  };
}

function serverDraft(current: PPPoERadiusServer | null, overrides: Partial<PPPoERadiusServerDraft> = {}): PPPoERadiusServerDraft {
  return {
    address: current?.address || "",
    key: "",
    port: current?.port || "",
    acct_port: current?.acct_port || "",
    priority: current?.priority || "",
    fail_time: current?.fail_time || "",
    disabled: current?.disabled || false,
    backup: current?.backup || false,
    disable_accounting: current?.disable_accounting || false,
    ...overrides,
  };
}

function radiusDraft(current: PPPoERadiusSettings, overrides: Partial<PPPoERadiusSettingsDraft> = {}): PPPoERadiusSettingsDraft {
  return {
    source_address: current.source_address || "",
    timeout: current.timeout || "",
    max_try: current.max_try || "",
    nas_identifier: current.nas_identifier || "",
    nas_ip_address: current.nas_ip_address || "",
    preallocate_vif: current.preallocate_vif,
    accounting_interim_interval: current.accounting_interim_interval || "",
    acct_interim_jitter: current.acct_interim_jitter || "",
    acct_timeout: current.acct_timeout || "",
    called_sid_format: current.called_sid_format || "",
    dae_server: current.dynamic_author.server || "",
    dae_port: current.dynamic_author.port || "",
    dae_key: current.dynamic_author.key || "",
    rate_limit_enable: current.rate_limit.enable,
    rate_limit_attribute: current.rate_limit.attribute || "",
    rate_limit_vendor: current.rate_limit.vendor || "",
    rate_limit_multiplier: current.rate_limit.multiplier || "",
    ...overrides,
  };
}

function pppDraft(current: PPPoEPppOptions, overrides: Partial<PPPoEPppOptionsDraft> = {}): PPPoEPppOptionsDraft {
  return {
    ipv4: current.ipv4 || "",
    ipv6: current.ipv6 || "",
    mppe: current.mppe || "",
    disable_ccp: current.disable_ccp,
    interface_cache: current.interface_cache || "",
    min_mtu: current.min_mtu || "",
    mru: current.mru || "",
    lcp_echo_failure: current.lcp_echo_failure || "",
    lcp_echo_interval: current.lcp_echo_interval || "",
    lcp_echo_timeout: current.lcp_echo_timeout || "",
    ipv6_interface_id: current.ipv6_interface_id || "",
    ipv6_peer_interface_id: current.ipv6_peer_interface_id || "",
    ipv6_peer_interface_id_secret: current.ipv6_peer_interface_id_secret || "",
    ipv6_accept_peer_interface_id: current.ipv6_accept_peer_interface_id,
    ...overrides,
  };
}

function advancedDraft(current: PPPoEConfigResponse, overrides: Partial<PPPoEAdvancedDraft> = {}): PPPoEAdvancedDraft {
  return {
    log_level: current.log.level || "",
    pado_delays: current.pado_delays.map((d) => ({ delay: d.delay, sessions: d.sessions || "" })),
    limits_enabled: current.limits.enabled,
    limits_burst: current.limits.burst || "",
    limits_connection_limit: current.limits.connection_limit || "",
    limits_timeout: current.limits.timeout || "",
    shaper_enabled: current.shaper.enabled,
    shaper_fwmark: current.shaper.fwmark || "",
    snmp_enabled: current.snmp.enabled,
    snmp_master_agent: current.snmp.master_agent,
    scripts_enabled: current.extended_scripts.enabled,
    scripts_on_change: current.extended_scripts.on_change || "",
    scripts_on_down: current.extended_scripts.on_down || "",
    scripts_on_pre_up: current.extended_scripts.on_pre_up || "",
    scripts_on_up: current.extended_scripts.on_up || "",
    ...overrides,
  };
}

function capture() {
  const sent: [string, BatchOperation[]][] = [];
  const service = Object.create(pppoeServerService) as typeof pppoeServerService;
  service.batchConfigure = async (itemName: string, operations: BatchOperation[]) => {
    sent.push([itemName, operations]);
    return { success: true };
  };
  return { service, sent };
}

/** The keywords the served capabilities list for the two interface-id leaves. */
const ID_KEYWORDS = { interfaceId: ["random"], peerInterfaceId: ["random", "calling-sid", "ipv4-addr"] };

function pppProblem(current: PPPoEPppOptions, draft: PPPoEPppOptionsDraft, secretSupported: boolean) {
  return pppOptionsProblem(current, draft, RANGES, secretSupported, ID_KEYWORDS);
}

describe("generalOps", () => {
  const current = config({
    description: "isp",
    service_names: ["isp", "backup"],
    gateway_address: "10.0.0.1",
    name_servers: ["192.0.2.53"],
    wins_servers: ["192.0.2.80"],
    thread_count: "half",
    accept_any_service: true,
  });

  it("sends nothing for an untouched save", () => {
    assert.deepEqual(generalOps(current, generalDraft(current)), []);
  });

  it("diffs service names per value and sets the single gateway", () => {
    const ops = generalOps(current, generalDraft(current, {
      description: " ",
      service_names: ["backup", " gold "],
      gateway_address: "10.0.0.254",
      name_servers: [],
      wins_servers: ["192.0.2.80", "192.0.2.81"],
      thread_count: "4",
      accept_any_service: false,
      accept_blank_service: true,
    }));
    assert.deepEqual(ops, [
      { op: "delete_description" },
      { op: "delete_service_name", value: "isp" },
      { op: "set_service_name", value: "gold" },
      { op: "set_gateway_address", value: "10.0.0.254" },
      { op: "delete_name_server", value: "192.0.2.53" },
      { op: "set_wins_server", value: "192.0.2.81" },
      { op: "set_thread_count", value: "4" },
      { op: "delete_accept_any_service" },
      { op: "set_accept_blank_service" },
    ]);
  });

  it("deletes a cleared gateway by leaf, with no value", () => {
    assert.deepEqual(generalOps(current, generalDraft(current, { gateway_address: "" })), [
      { op: "delete_gateway_address" },
    ]);
  });

  it("checks ranges, thread keywords and resolver limits", () => {
    const base = generalDraft(current);
    assert.equal(generalProblem(current, base, RANGES, THREAD_KEYWORDS), null);
    assert.deepEqual(generalProblem(current, { ...base, max_concurrent_sessions: "70000" }, RANGES, THREAD_KEYWORDS),
      { problem: "maxSessionsRange", params: { min: 0, max: 65535 } });
    // The lab leaf takes a range too: a stored one never blocks an unrelated save.
    const ranged = config({ max_concurrent_sessions: "100-200" });
    assert.equal(generalProblem(ranged, generalDraft(ranged), RANGES, THREAD_KEYWORDS), null);
    assert.equal(generalProblem(ranged, generalDraft(ranged, { description: "lab" }), RANGES, THREAD_KEYWORDS), null);
    assert.deepEqual(generalProblem(ranged, generalDraft(ranged, { max_concurrent_sessions: "70000" }), RANGES, THREAD_KEYWORDS),
      { problem: "maxSessionsRange", params: { min: 0, max: 65535 } });
    assert.equal(generalProblem(current, { ...base, thread_count: "1e1" }, RANGES, THREAD_KEYWORDS)?.problem, "threadCountInvalid");
    assert.equal(generalProblem(current, { ...base, thread_count: "all" }, RANGES, THREAD_KEYWORDS), null);
    assert.equal(generalProblem(current, { ...base, thread_count: "all" }, RANGES, [])?.problem, "threadCountInvalid");
    assert.equal(generalProblem(current, { ...base, name_servers: ["1.1.1.1", "8.8.8.8", "9.9.9.9"] }, RANGES, THREAD_KEYWORDS)?.problem,
      "tooManyIpv4NameServers");
    assert.equal(generalProblem(current, { ...base, wins_servers: ["192.0.2.1", "192.0.2.2", "192.0.2.3"] }, RANGES, THREAD_KEYWORDS)?.problem,
      "tooManyWinsServers");
  });

  it("bounds the MTU to the lab range", () => {
    const base = generalDraft(current);
    assert.deepEqual(generalProblem(current, { ...base, mtu: "127" }, RANGES, THREAD_KEYWORDS),
      { problem: "mtuRange", params: { min: 128, max: 16384 } });
    assert.equal(generalProblem(current, { ...base, mtu: "16385" }, RANGES, THREAD_KEYWORDS)?.problem, "mtuRange");
    assert.equal(generalProblem(current, { ...base, mtu: "1492.5" }, RANGES, THREAD_KEYWORDS)?.problem, "mtuRange");
    assert.equal(generalProblem(current, { ...base, mtu: "128" }, RANGES, THREAD_KEYWORDS), null);
    assert.equal(generalProblem(current, { ...base, mtu: "16384" }, RANGES, THREAD_KEYWORDS), null);
    assert.equal(generalProblem(current, { ...base, mtu: "" }, RANGES, THREAD_KEYWORDS), null);
  });
});

describe("authOps", () => {
  const auth = config({
    authentication: {
      mode: "local",
      protocols: ["chap", "pap"],
      any_login: false,
      local_users: [],
      radius: radius(),
    },
  }).authentication;

  it("diffs protocols per value and deletes the mode for the default", () => {
    assert.deepEqual(authOps(auth, { mode: "", protocols: ["chap", "mschap-v2"], any_login: true }, true), [
      { op: "delete_auth_mode" },
      { op: "delete_auth_protocol", value: "pap" },
      { op: "set_auth_protocol", value: "mschap-v2" },
      { op: "set_auth_any_login" },
    ]);
  });

  it("deletes every protocol once when the list is emptied, and skips any-login on 1.4", () => {
    assert.deepEqual(authOps(auth, { mode: "radius", protocols: [], any_login: true }, false), [
      { op: "set_auth_mode", value: "radius" },
      { op: "delete_all_auth_protocols" },
    ]);
  });

  it("turns any-login off", () => {
    assert.deepEqual(authOps({ ...auth, any_login: true }, { mode: "local", protocols: ["chap", "pap"], any_login: false }, true), [
      { op: "delete_auth_any_login" },
    ]);
  });

  it("rejects a mode the lab verify refuses with nothing configured for it", () => {
    assert.equal(authProblem(auth, { mode: "local", protocols: [], any_login: false })?.problem, "localModeNeedsUser");
    assert.equal(authProblem(auth, { mode: "radius", protocols: [], any_login: false })?.problem, "radiusModeNeedsServer");
    assert.equal(authProblem(auth, { mode: "noauth", protocols: [], any_login: false }), null);
  });

  it("treats an unset mode as local, any-login included", () => {
    const auth = config().authentication;
    assert.equal(authProblem(auth, { mode: "", protocols: [], any_login: false })?.problem, "localModeNeedsUser");
    assert.equal(authProblem(auth, { mode: "  ", protocols: [], any_login: true })?.problem, "localModeNeedsUser");
    const withUser = { ...auth, local_users: [{ username: "u" } as PPPoELocalUser] };
    assert.equal(authProblem(withUser, { mode: "", protocols: [], any_login: false }), null);
  });
});

describe("localUserOps", () => {
  const alice: PPPoELocalUser = {
    username: "alice",
    password: MASKED_SECRET,
    disabled: true,
    static_ip: "10.0.0.5",
    rate_limit: { download: "1000", upload: "500" },
  };

  it("creates a user with its password and leaves", () => {
    const draft = userDraft(null, { username: " bob ", password: "s3cret", rate_download: "10", rate_upload: "5" });
    assert.equal(localUserProblem(null, draft, RANGES, ["alice"]), null);
    assert.deepEqual(localUserOps(null, draft), [
      { op: "create_local_user" },
      { op: "set_local_user_password", value: "s3cret" },
      { op: "set_local_user_rate_limit_download", value: "10" },
      { op: "set_local_user_rate_limit_upload", value: "5" },
    ]);
  });

  it("edits in place: a blank password keeps the stored one", () => {
    assert.deepEqual(localUserOps(alice, userDraft(alice)), []);
    assert.deepEqual(localUserOps(alice, userDraft(alice, {
      static_ip: "", rate_download: "", rate_upload: "", disabled: false,
    })), [
      { op: "delete_local_user_static_ip" },
      { op: "delete_local_user_rate_limit" },
      { op: "delete_local_user_disable" },
    ]);
  });

  it("rejects a duplicate, a missing password, the mask and a one-way rate limit", () => {
    assert.equal(localUserProblem(null, userDraft(null, { username: "alice ", password: "x" }), RANGES, ["alice"])?.problem, "userExists");
    assert.equal(localUserProblem(null, userDraft(null, { username: "bob" }), RANGES, [])?.problem, "passwordRequired");
    assert.equal(localUserProblem(alice, userDraft(alice, { password: MASKED_SECRET }), RANGES, [])?.problem, "secretIsMask");
    assert.equal(localUserProblem(alice, userDraft(alice, { rate_upload: "" }), RANGES, [])?.problem, "rateLimitBothDirections");
    assert.equal(localUserProblem(alice, userDraft(alice), RANGES, []), null);
  });
});

describe("radiusServerOps", () => {
  const stored: PPPoERadiusServer = {
    address: "192.0.2.1",
    key: MASKED_SECRET,
    port: "1812",
    acct_port: "1813",
    priority: "1",
    fail_time: "30",
    disabled: false,
    backup: true,
    disable_accounting: true,
  };

  it("edits in place: a blank key keeps the stored one and nothing is deleted", () => {
    assert.deepEqual(radiusServerOps(stored, serverDraft(stored)), []);
    assert.deepEqual(radiusServerOps(stored, serverDraft(stored, {
      port: "", acct_port: "", priority: "", fail_time: "", disabled: true, backup: false, disable_accounting: false,
    })), [
      { op: "delete_radius_server_port" },
      { op: "delete_radius_server_acct_port" },
      { op: "delete_radius_server_priority" },
      { op: "delete_radius_server_fail_time" },
      { op: "set_radius_server_disable" },
      { op: "delete_radius_server_backup" },
      { op: "delete_radius_server_disable_accounting" },
    ]);
  });

  it("creates with the key and checks ranges", () => {
    const draft = serverDraft(null, { address: "192.0.2.9", key: "k", port: "1812", backup: true });
    assert.equal(radiusServerProblem(null, draft, RANGES, ["192.0.2.1"]), null);
    assert.deepEqual(radiusServerOps(null, draft), [
      { op: "set_radius_server" },
      { op: "set_radius_server_key", value: "k" },
      { op: "set_radius_server_port", value: "1812" },
      { op: "set_radius_server_backup" },
    ]);
    assert.equal(radiusServerProblem(null, { ...draft, key: "" }, RANGES, [])?.problem, "keyRequired");
    assert.equal(radiusServerProblem(null, { ...draft, key: MASKED_SECRET }, RANGES, [])?.problem, "secretIsMask");
    assert.equal(radiusServerProblem(null, { ...draft, address: "192.0.2.1" }, RANGES, ["192.0.2.1"])?.problem, "addressExists");
    assert.deepEqual(radiusServerProblem(null, { ...draft, priority: "256" }, RANGES, []),
      { problem: "priorityRange", params: { min: 1, max: 255 } });
    assert.equal(radiusServerProblem(null, { ...draft, fail_time: "601" }, RANGES, [])?.problem, "failTimeRange");
  });
});

describe("radiusSettingsOps", () => {
  const current = radius({
    timeout: "3",
    dynamic_author: { server: "192.0.2.2", port: "3799", key: MASKED_SECRET },
    rate_limit: { enable: true, attribute: "Filter-Id", multiplier: "1" },
  });

  it("sends nothing for an untouched save and keeps the stored DAE key", () => {
    assert.deepEqual(radiusSettingsOps(current, radiusDraft(current)), []);
    assert.equal(radiusSettingsProblem(current, radiusDraft(current), RANGES), null);
  });

  it("deletes each cleared DAE leaf and the key by leaf", () => {
    const draft = radiusDraft(current, { dae_server: "", dae_port: "", dae_key: "" });
    assert.equal(radiusSettingsProblem(current, draft, RANGES), null);
    assert.deepEqual(radiusSettingsOps(current, draft), [
      { op: "delete_radius_dynamic_author_server" },
      { op: "delete_radius_dynamic_author_port" },
      { op: "delete_radius_dynamic_author_key" },
    ]);
  });

  it("clearing the DAE server alone deletes the stored port and mask key too", () => {
    // The port and key inputs are disabled without a server, so they keep their loaded values.
    const draft = radiusDraft(current, { dae_server: "" });
    assert.equal(draft.dae_key, MASKED_SECRET);
    assert.equal(radiusSettingsProblem(current, draft, RANGES), null);
    assert.deepEqual(radiusSettingsOps(current, draft), [
      { op: "delete_radius_dynamic_author_server" },
      { op: "delete_radius_dynamic_author_port" },
      { op: "delete_radius_dynamic_author_key" },
    ]);
    // Port and key stored without a server are left alone: the save clears no server.
    const leftover = radius({ dynamic_author: { server: "", port: "3799", key: MASKED_SECRET } });
    assert.deepEqual(radiusSettingsOps(leftover, radiusDraft(leftover)), []);
    assert.deepEqual(radiusSettingsOps(leftover, radiusDraft(leftover, { timeout: "5" })),
      [{ op: "set_radius_timeout", value: "5" }]);
    // A stored port or key with no server stays clearable: clearing emits its delete.
    assert.equal(radiusSettingsProblem(leftover, radiusDraft(leftover, { dae_port: "" }), RANGES), null);
    assert.deepEqual(radiusSettingsOps(leftover, radiusDraft(leftover, { dae_port: "" })),
      [{ op: "delete_radius_dynamic_author_port" }]);
    assert.deepEqual(radiusSettingsOps(leftover, radiusDraft(leftover, { dae_key: "" })),
      [{ op: "delete_radius_dynamic_author_key" }]);
    // It can only be kept or cleared without a server; a new value needs the server first.
    assert.equal(radiusSettingsProblem(leftover, radiusDraft(leftover, { dae_port: "4000" }), RANGES)?.problem, "daeNeedsServer");
    assert.equal(radiusSettingsProblem(leftover, radiusDraft(leftover, { dae_key: "new" }), RANGES)?.problem, "daeNeedsServer");
    // Only what is stored is deleted, and port/key typed without a server are discarded.
    const serverOnly = radius({ dynamic_author: { server: "192.0.2.2", port: "", key: "" } });
    const typed = radiusDraft(serverOnly, { dae_server: "", dae_port: "99999", dae_key: "k" });
    assert.equal(radiusSettingsProblem(serverOnly, typed, RANGES), null);
    assert.deepEqual(radiusSettingsOps(serverOnly, typed), [{ op: "delete_radius_dynamic_author_server" }]);
  });

  it("requires a DAE key for a server and rejects the typed mask", () => {
    assert.equal(radiusSettingsProblem(current, radiusDraft(current, { dae_key: "" }), RANGES)?.problem, "daeKeyRequired");
    assert.equal(radiusSettingsProblem(current, radiusDraft(current, { dae_key: `${MASKED_SECRET}x` }), RANGES)?.problem, "secretContainsMask");
    const empty = radius();
    assert.equal(radiusSettingsProblem(empty, radiusDraft(empty, { dae_server: "192.0.2.2", dae_key: MASKED_SECRET }), RANGES)?.problem,
      "secretIsMask");
    assert.equal(radiusSettingsProblem(empty, radiusDraft(empty, { dae_server: "192.0.2.2", dae_key: "k", dae_port: "0" }), RANGES)?.problem,
      "daePortRange");
    assert.deepEqual(radiusSettingsOps(empty, radiusDraft(empty, { dae_server: "192.0.2.2", dae_key: "k" })), [
      { op: "set_radius_dynamic_author_server", value: "192.0.2.2" },
      { op: "set_radius_dynamic_author_key", value: "k" },
    ]);
  });

  it("turns rate-limit enable off alone and deletes the section once it is empty", () => {
    assert.deepEqual(radiusSettingsOps(current, radiusDraft(current, { rate_limit_enable: false, called_sid_format: "ifname" })), [
      { op: "set_radius_called_sid_format", value: "ifname" },
      { op: "delete_radius_rate_limit_enable" },
    ]);
    assert.deepEqual(radiusSettingsOps(current, radiusDraft(current, {
      rate_limit_enable: false, rate_limit_attribute: "", rate_limit_multiplier: "",
    })), [{ op: "delete_radius_rate_limit" }]);
  });

  it("checks the lab ranges, decimals included", () => {
    assert.deepEqual(radiusSettingsProblem(current, radiusDraft(current, { timeout: "61" }), RANGES),
      { problem: "timeoutRange", params: { min: 1, max: 60 } });
    assert.equal(radiusSettingsProblem(current, radiusDraft(current, { rate_limit_multiplier: "0.5" }), RANGES), null);
    assert.equal(radiusSettingsProblem(current, radiusDraft(current, { rate_limit_multiplier: "1e3" }), RANGES)?.problem, "multiplierRange");
  });
});

describe("pools", () => {
  it("diffs IPv4 ranges by value and picks the next pool", () => {
    const pool = { name: "p1", ranges: ["10.0.0.0/24", "10.0.1.0/24"], next_pool: "p2" };
    assert.deepEqual(ipPoolOps(pool, { name: "p1", ranges: ["10.0.1.0/24", "10.0.2.0/24"], next_pool: "" }), [
      { op: "delete_pool_range", value: "10.0.0.0/24" },
      { op: "set_pool_range", value: "10.0.2.0/24" },
      { op: "delete_pool_next_pool" },
    ]);
    assert.deepEqual(ipPoolOps(null, { name: "p3", ranges: ["10.0.3.0/24"], next_pool: "p1" }), [
      { op: "create_pool" },
      { op: "set_pool_range", value: "10.0.3.0/24" },
      { op: "set_pool_next_pool", value: "p1" },
    ]);
    assert.equal(ipPoolProblem(null, { name: "p1", ranges: [], next_pool: "" }, ["p1"])?.problem, "poolExists");
    assert.equal(ipPoolProblem(null, { name: "p3", ranges: [], next_pool: "p1" }, ["p1"])?.problem, "nextPoolWithoutRange");
  });

  it("edits an IPv6 pool in place keyed by prefix", () => {
    const pool = {
      name: "v6",
      prefixes: [{ prefix: "2001:db8::/48", mask: "64" }, { prefix: "2001:db8:1::/48", mask: "64" }],
      delegates: [{ prefix: "2001:db8:f::/48", delegation_prefix: "56" }, { prefix: "2001:db8:e::/48", delegation_prefix: "56" }],
    };
    assert.deepEqual(ipv6PoolOps(pool, {
      name: "v6",
      prefixes: [{ prefix: "2001:db8::/48", mask: "" }, { prefix: "2001:db8:2::/48", mask: "" }],
      delegates: [{ prefix: "2001:db8:f::/48", delegation_prefix: "60" }],
    }), [
      { op: "delete_ipv6_pool_prefix", value: "2001:db8:1::/48" },
      { op: "delete_ipv6_pool_prefix_mask", value: "2001:db8::/48" },
      { op: "set_ipv6_pool_prefix", value: "2001:db8:2::/48" },
      { op: "delete_ipv6_pool_delegate", value: "2001:db8:e::/48" },
      { op: "set_ipv6_pool_delegate", value: "2001:db8:f::/48|60" },
    ]);
    assert.deepEqual(ipv6PoolOps(null, {
      name: "new",
      prefixes: [{ prefix: "2001:db8::/48", mask: "64" }],
      delegates: [],
    }), [
      { op: "create_ipv6_pool" },
      { op: "set_ipv6_pool_prefix_mask", value: "2001:db8::/48|64" },
    ]);
  });

  it("names the row an IPv6 check fails on", () => {
    const draft = { name: "v6", prefixes: [{ prefix: "2001:db8::/48", mask: "40" }], delegates: [] };
    assert.deepEqual(ipv6PoolProblem(null, draft, RANGES, []),
      { problem: "maskRange", params: { min: 48, max: 128, prefix: "2001:db8::/48" } });
    assert.deepEqual(ipv6PoolProblem(null, {
      name: "v6", prefixes: [{ prefix: "2001:db8::/48", mask: "" }], delegates: [{ prefix: "2001:db8:f::/48", delegation_prefix: "" }],
    }, RANGES, []), { problem: "delegationPrefixRequired", params: { prefix: "2001:db8:f::/48" } });
    assert.equal(ipv6PoolProblem(null, {
      name: "v6", prefixes: [], delegates: [{ prefix: "2001:db8:f::/48", delegation_prefix: "56" }],
    }, RANGES, [])?.problem, "delegateWithoutPrefix");
  });

  it("rejects a | in a prefix or a delegate prefix through the IPv6 prefix check, naming it", () => {
    assert.deepEqual(ipv6PoolProblem(null, {
      name: "v6", prefixes: [{ prefix: "2001:db8::/48|64", mask: "" }], delegates: [],
    }, RANGES, []), { problem: "prefixInvalid", params: { prefix: "2001:db8::/48|64" } });
    assert.deepEqual(ipv6PoolProblem(null, {
      name: "v6",
      prefixes: [{ prefix: "2001:db8::/48", mask: "" }],
      delegates: [{ prefix: "2001:db8:f::/48|56", delegation_prefix: "56" }],
    }, RANGES, []), { problem: "delegatePrefixInvalid", params: { prefix: "2001:db8:f::/48|56" } });
  });
});

describe("interfaceOps", () => {
  const eth1 = { interface: "eth1", vlans: ["10", "20-30"], vlan_mon: true, combined: true };

  it("creates with valueless combined and vlan-mon flags", () => {
    assert.deepEqual(interfaceOps(null, { interface: "eth2", vlans: ["100"], vlan_mon: true, combined: true }, true), [
      { op: "create_interface" },
      { op: "set_interface_vlan", value: "100" },
      { op: "set_interface_vlan_mon" },
      { op: "set_interface_combined" },
    ]);
  });

  it("deletes one VLAN by value and every VLAN at once when emptied", () => {
    assert.deepEqual(interfaceOps(eth1, { ...eth1, vlans: ["20-30", "40"] }, true), [
      { op: "delete_interface_vlan", value: "10" },
      { op: "set_interface_vlan", value: "40" },
    ]);
    assert.deepEqual(interfaceOps(eth1, { ...eth1, vlans: [], vlan_mon: false, combined: false }, true), [
      { op: "delete_interface_all_vlans" },
      { op: "delete_interface_vlan_mon" },
      { op: "delete_interface_combined" },
    ]);
  });

  it("never emits vlan-mon where the leaf does not exist", () => {
    assert.deepEqual(interfaceOps(null, { interface: "eth2", vlans: [], vlan_mon: true, combined: false }, false), [
      { op: "create_interface" },
    ]);
  });

  it("checks VLAN ids and ranges", () => {
    assert.ok(isVlanValue("1", RANGES.vlan) && isVlanValue("4094", RANGES.vlan) && isVlanValue("100-200", RANGES.vlan));
    assert.ok(!isVlanValue("0", RANGES.vlan) && !isVlanValue("4095", RANGES.vlan) && !isVlanValue("200-100", RANGES.vlan) && !isVlanValue("1e2", RANGES.vlan));
    assert.equal(interfaceProblem(null, { ...eth1, vlans: ["5000"] }, RANGES, true)?.problem, "vlanInvalid");
    assert.equal(interfaceProblem(eth1, { ...eth1, vlans: ["10", "5000"] }, RANGES, true)?.problem, "vlanInvalid");
    assert.equal(interfaceProblem(null, { ...eth1, vlans: [] }, RANGES, true)?.problem, "vlanMonWithoutVlan");
    assert.equal(interfaceProblem(null, { ...eth1, vlans: [] }, RANGES, false), null);
  });

  it("does not recheck a stored VLAN on an untouched save", () => {
    const stored = { ...eth1, vlans: ["10", "0100"] };
    assert.equal(interfaceProblem(stored, { ...stored }, RANGES, true), null);
    assert.equal(interfaceProblem(stored, { ...stored, combined: false }, RANGES, true), null);
  });
});

describe("pppOptionsOps", () => {
  const current = pppOptions({
    mppe: "prefer",
    min_mtu: "1280",
    ipv6_peer_interface_id: "calling-sid",
    ipv6_peer_interface_id_secret: MASKED_SECRET,
  });

  it("keeps the stored peer secret on an untouched save", () => {
    assert.deepEqual(pppOptionsOps(current, pppDraft(current), true), []);
    assert.equal(pppProblem(current, pppDraft(current), true), null);
  });

  it("leaves a stored secret next to another peer id alone, even when it is the only leaf", () => {
    const random = pppOptions({ ipv6_peer_interface_id: "random", ipv6_peer_interface_id_secret: MASKED_SECRET });
    assert.deepEqual(pppOptionsOps(random, pppDraft(random), true), []);
    assert.deepEqual(pppOptionsOps(random, pppDraft(random, { mru: "1492" }), true), [{ op: "set_ppp_mru", value: "1492" }]);
    const secretOnly = pppOptions({ ipv6_peer_interface_id_secret: MASKED_SECRET });
    assert.deepEqual(pppOptionsOps(secretOnly, pppDraft(secretOnly), true), []);
    // Clearing every shown leaf would leave a node only the hidden secret holds: the node goes.
    assert.deepEqual(pppOptionsOps(random, pppDraft(random, { ipv6_peer_interface_id: "" }), true),
      [{ op: "delete_ppp_options" }]);
    // A partial clear keeps the secret alone.
    const two = pppOptions({ mru: "1492", ipv6_peer_interface_id: "random", ipv6_peer_interface_id_secret: MASKED_SECRET });
    assert.deepEqual(pppOptionsOps(two, pppDraft(two, { ipv6_peer_interface_id: "" }), true),
      [{ op: "delete_ppp_ipv6_peer_interface_id" }]);
    assert.deepEqual(pppOptionsOps(two, pppDraft(two, { ipv6_peer_interface_id: "", mru: "" }), true),
      [{ op: "delete_ppp_options" }]);
  });

  it("clears the secret on calling-sid when the field is emptied", () => {
    assert.deepEqual(pppOptionsOps(current, pppDraft(current, { ipv6_peer_interface_id_secret: "" }), true),
      [{ op: "delete_ppp_ipv6_peer_interface_id_secret" }]);
  });

  it("deletes the secret by leaf when calling-sid is left", () => {
    assert.deepEqual(pppOptionsOps(current, pppDraft(current, { ipv6_peer_interface_id: "random" }), true), [
      { op: "set_ppp_ipv6_peer_interface_id", value: "random" },
      { op: "delete_ppp_ipv6_peer_interface_id_secret" },
    ]);
  });

  it("bounds min-mtu and mru, and requires positive LCP echo values", () => {
    const empty = pppOptions();
    const check = (overrides: Partial<PPPoEPppOptionsDraft>) => pppProblem(empty, pppDraft(empty, overrides), true);
    assert.deepEqual(check({ min_mtu: "67" }), { problem: "minMtuRange", params: { min: 68, max: 65535 } });
    assert.equal(check({ min_mtu: "68" }), null);
    assert.deepEqual(check({ mru: "65536" }), { problem: "mruRange", params: { min: 68, max: 65535 } });
    assert.equal(check({ mru: "65535" }), null);
    // Positive has no lab upper bound: the messages name `{min}` alone.
    const atLeast = { min: 1, max: 9999999999 };
    assert.deepEqual(check({ lcp_echo_failure: "0" }), { problem: "lcpEchoFailureMin", params: atLeast });
    assert.deepEqual(check({ lcp_echo_interval: "-5" }), { problem: "lcpEchoIntervalMin", params: atLeast });
    assert.deepEqual(check({ lcp_echo_timeout: "1.5" }), { problem: "lcpEchoTimeoutMin", params: atLeast });
    for (const bad of ["abc", "12abc", "1e3", "+5", "0x10"]) {
      assert.deepEqual(check({ lcp_echo_failure: bad }), { problem: "lcpEchoFailureMin", params: atLeast }, bad);
    }
    assert.equal(check({ lcp_echo_failure: "1", lcp_echo_interval: "30", lcp_echo_timeout: "999999999" }), null);
    // A blank is unset; surrounding spaces are not part of the number.
    assert.equal(check({ lcp_echo_failure: "", lcp_echo_interval: "   ", lcp_echo_timeout: " 3 " }), null);
    // The served top is the ten digits the shared check reads.
    assert.equal(check({ lcp_echo_timeout: "9999999999" }), null);
    assert.deepEqual(check({ lcp_echo_timeout: "10000000000" }), { problem: "lcpEchoTimeoutMin", params: atLeast });
  });

  it("checks the 1.5 secret and sets a typed one", () => {
    const empty = pppOptions();
    const draft = pppDraft(empty, { ipv6_peer_interface_id: "calling-sid" });
    assert.equal(pppProblem(empty, draft, true)?.problem, "peerSecretRequired");
    assert.equal(pppProblem(empty, draft, false), null);
    assert.equal(pppProblem(empty, { ...draft, ipv6_peer_interface_id_secret: MASKED_SECRET }, true)?.problem,
      "secretIsMask");
    assert.equal(pppProblem(current, pppDraft(current, { ipv6_peer_interface_id_secret: `${MASKED_SECRET}0123456789abcdef` }), true)?.problem,
      "secretContainsMask");
    assert.deepEqual(pppProblem(empty, { ...draft, ipv6_peer_interface_id_secret: "short" }, true),
      { problem: "peerSecretInvalid", params: { min: 16, max: 128 } });
    assert.equal(pppProblem(empty, { ...draft, ipv6_peer_interface_id_secret: "has a space in it!!" }, true)?.problem,
      "peerSecretInvalid");
    const secret = "0123456789abcdef";
    assert.deepEqual(pppOptionsOps(empty, { ...draft, ipv6_peer_interface_id_secret: secret }, true), [
      { op: "set_ppp_ipv6_peer_interface_id", value: "calling-sid" },
      { op: "set_ppp_ipv6_peer_interface_id_secret", value: secret },
    ]);
    assert.deepEqual(pppOptionsOps(empty, draft, false), [
      { op: "set_ppp_ipv6_peer_interface_id", value: "calling-sid" },
    ]);
  });

  it("sets and clears every leaf, and drops the node once all are cleared", () => {
    const full = pppOptions({
      ipv4: "allow", ipv6: "deny", mppe: "require", disable_ccp: true, interface_cache: "10", min_mtu: "1280",
      mru: "1492", lcp_echo_failure: "3", lcp_echo_interval: "30", lcp_echo_timeout: "0", ipv6_interface_id: "random",
      ipv6_peer_interface_id: "ipv4-addr", ipv6_accept_peer_interface_id: true,
    });
    assert.equal(pppOptionsOps(pppOptions(), pppDraft(full), true).length, 13);
    assert.deepEqual(pppOptionsOps(full, pppDraft(full, { mru: "", disable_ccp: false }), true), [
      { op: "delete_ppp_disable_ccp" },
      { op: "delete_ppp_mru" },
    ]);
    assert.deepEqual(pppOptionsOps(full, pppDraft(pppOptions()), true), [{ op: "delete_ppp_options" }]);
    assert.equal(pppProblem(full, pppDraft(full, { interface_cache: "0" }), true)?.problem, "interfaceCacheRange");
  });
});

describe("advancedOps", () => {
  const current = config({
    log: { level: "3" },
    pado_delays: [{ delay: "100", sessions: "64" }, { delay: "200", sessions: "128" }, { delay: "300" }],
    limits: { enabled: true, burst: "3", timeout: "60" },
    shaper: { enabled: true, fwmark: "5" },
    snmp: { enabled: true, master_agent: true },
    extended_scripts: { enabled: true, on_up: "/config/up.sh" },
  });

  it("sends nothing for an untouched save", () => {
    assert.deepEqual(advancedOps(current, advancedDraft(current)), []);
    assert.equal(advancedProblem(advancedDraft(current), CAPS), null);
  });

  it("edits PADO delays in one batch keyed by delay", () => {
    const ops = advancedOps(current, advancedDraft(current, {
      pado_delays: [
        { delay: "100", sessions: "" },
        { delay: "200", sessions: "256" },
        { delay: " 400 ", sessions: "512" },
      ],
    }));
    assert.deepEqual(ops, [
      { op: "delete_pado_delay", value: "300" },
      { op: "delete_pado_delay_sessions", value: "100" },
      { op: "set_pado_delay_sessions", value: "200|256" },
      { op: "set_pado_delay_sessions", value: "400|512" },
    ]);
    assert.deepEqual(advancedOps(config(), advancedDraft(config(), { pado_delays: [{ delay: "50", sessions: "" }] })), [
      { op: "set_pado_delay", value: "50" },
    ]);
    assert.deepEqual(advancedOps(current, advancedDraft(current, { pado_delays: [] })), [
      { op: "delete_all_pado_delays" },
    ]);
  });

  it("rejects the PADO combinations the lab verify refuses", () => {
    const draft = (rows: { delay: string; sessions: string }[]) => advancedDraft(config(), { pado_delays: rows });
    assert.equal(advancedProblem(draft([{ delay: "disable", sessions: "" }]), CAPS)?.problem, "padoDisableNeedsSessions");
    assert.equal(advancedProblem(draft([{ delay: "1", sessions: "" }, { delay: "2", sessions: "" }]), CAPS)?.problem,
      "padoOneWithoutSessions");
    assert.deepEqual(advancedProblem(draft([{ delay: "disable", sessions: "100" }, { delay: "5", sessions: "200" }]), CAPS),
      { problem: "padoAfterDisable", params: { delay: "5" } });
    assert.equal(advancedProblem(draft([{ delay: "5", sessions: "1" }, { delay: "5 ", sessions: "2" }]), CAPS)?.problem,
      "duplicatePadoDelay");
    assert.equal(advancedProblem(draft([{ delay: "0", sessions: "1" }]), CAPS)?.problem, "padoDelayInvalid");
    const other = { ...CAPS, values: { pado_delay_keywords: ["other"] } };
    assert.equal(advancedProblem(draft([{ delay: "other", sessions: "1" }]), other), null);
    assert.equal(advancedProblem(draft([{ delay: "disable", sessions: "1" }]), other)?.problem, "padoDelayInvalid");
    assert.equal(advancedProblem(draft([{ delay: "", sessions: "1" }]), CAPS)?.problem, "padoDelayRequired");
    assert.equal(advancedProblem(draft([{ delay: "disable", sessions: "300" }, { delay: "5", sessions: "200" }]), CAPS), null);
  });

  it("requires the connection-limit rate format; burst and timeout stay free-form", () => {
    const limits = (overrides: Partial<PPPoEAdvancedDraft>) =>
      advancedProblem(advancedDraft(config(), { limits_enabled: true, ...overrides }), CAPS);
    assert.equal(limits({ limits_connection_limit: "60/sec" }), null);
    assert.equal(limits({ limits_connection_limit: "10/min" }), null);
    assert.deepEqual(limits({ limits_connection_limit: "60" }),
      { problem: "connectionLimitFormat", params: { value: "60" } });
    assert.equal(limits({ limits_connection_limit: "60/hour" })?.problem, "connectionLimitFormat");
    assert.equal(limits({ limits_connection_limit: "x60/sec" })?.problem, "connectionLimitFormat");
    assert.equal(limits({ limits_connection_limit: "60/secs" })?.problem, "connectionLimitFormat");
    assert.equal(limits({ limits_burst: "anything", limits_timeout: "anything" }), null);
    // Disabled limits are deleted, so their leftovers are not checked.
    assert.equal(advancedProblem(advancedDraft(config(), { limits_enabled: false, limits_connection_limit: "60" }), CAPS), null);
  });

  it("turns a bare section on with its node and off with one delete", () => {
    const off = config();
    assert.deepEqual(advancedOps(off, advancedDraft(off, {
      limits_enabled: true, shaper_enabled: true, snmp_enabled: true, scripts_enabled: true,
    })), [
      { op: "set_limits" },
      { op: "set_shaper" },
      { op: "set_snmp" },
      { op: "set_extended_scripts" },
    ]);
    assert.deepEqual(advancedOps(current, advancedDraft(current, {
      limits_enabled: false, shaper_enabled: false, snmp_enabled: false, scripts_enabled: false, log_level: "",
    })), [
      { op: "delete_log_level" },
      { op: "delete_limits" },
      { op: "delete_shaper" },
      { op: "delete_snmp" },
      { op: "delete_extended_scripts" },
    ]);
  });

  it("sets a child without the bare node and deletes a child alone", () => {
    const off = config();
    assert.deepEqual(advancedOps(off, advancedDraft(off, {
      limits_enabled: true, limits_connection_limit: "20/min", shaper_enabled: true, shaper_fwmark: "7",
      snmp_enabled: true, snmp_master_agent: true, scripts_enabled: true, scripts_on_change: "/c", scripts_on_down: "/d",
      scripts_on_pre_up: "/p",
    })), [
      { op: "set_limits_connection_limit", value: "20/min" },
      { op: "set_shaper_fwmark", value: "7" },
      { op: "set_snmp_master_agent" },
      { op: "set_script_on_change", value: "/c" },
      { op: "set_script_on_down", value: "/d" },
      { op: "set_script_on_pre_up", value: "/p" },
    ]);
    assert.deepEqual(advancedOps(current, advancedDraft(current, {
      limits_burst: "", limits_timeout: "", shaper_fwmark: "", snmp_master_agent: false, scripts_on_up: "",
    })), [
      { op: "delete_limits_burst" },
      { op: "delete_limits_timeout" },
      { op: "delete_shaper_fwmark" },
      { op: "delete_snmp_master_agent" },
      { op: "delete_script_on_up" },
    ]);
    assert.equal(advancedProblem(advancedDraft(current, { shaper_fwmark: "0" }), CAPS)?.problem, "fwmarkRange");
  });
});

describe("service saves", () => {
  it("posts object edits under the trimmed object name, in one batch", async () => {
    const { service, sent } = capture();
    await service.saveLocalUser(null, userDraft(null, { username: " bob ", password: "pw" }));
    await service.saveRadiusServer(null, serverDraft(null, { address: " 192.0.2.9 ", key: "k" }));
    await service.saveInterface(null, { interface: " eth3 ", vlans: [], vlan_mon: false, combined: true }, true);
    await service.saveIPPool(null, { name: " p9 ", ranges: [], next_pool: "" });
    assert.deepEqual(sent.map(([item]) => item), ["bob", "192.0.2.9", "eth3", "p9"]);
    assert.deepEqual(sent[0][1], [{ op: "create_local_user" }, { op: "set_local_user_password", value: "pw" }]);
  });

  it("throws the commit error of a rejected batch without refreshing, and skips an empty one", async () => {
    const posts: string[] = [];
    const original = apiClient.post;
    apiClient.post = (async (url: string) => {
      posts.push(url);
      return url.endsWith("/batch") ? { success: false, error: "Commit failed" } : { success: true };
    }) as typeof apiClient.post;
    try {
      await assert.rejects(pppoeServerService.deleteInterface("eth1"), { message: "Commit failed" });
      assert.deepEqual(posts, ["/vyos/pppoe-server/batch"]);
      // An untouched save posts nothing.
      const current = config();
      await pppoeServerService.updateGeneralSettings(current, generalDraft(current));
      await pppoeServerService.updateAdvancedSettings(current, advancedDraft(current));
      assert.equal(posts.length, 1);
    } finally {
      apiClient.post = original;
    }
  });

  it("throws a refused commit as an ApiError", async () => {
    const original = apiClient.post;
    apiClient.post = (async () => ({ success: false, error: "x" })) as typeof apiClient.post;
    try {
      await assert.rejects(pppoeServerService.deletePPPoEServer(), { message: "x", status: 200, details: { detail: "x" } });
    } finally {
      apiClient.post = original;
    }
  });

  it("returns a landed commit without a cache refresh", async () => {
    const posts: string[] = [];
    const original = apiClient.post;
    apiClient.post = (async (url: string) => {
      posts.push(url);
      return { success: true };
    }) as typeof apiClient.post;
    try {
      const result = await pppoeServerService.deleteInterface("eth1");
      assert.equal(result.success, true);
      await pppoeServerService.deleteIPPool("p1");
      assert.deepEqual(posts, ["/vyos/pppoe-server/batch", "/vyos/pppoe-server/batch"]);
      assert.ok(!posts.includes("/vyos/config/refresh"));
    } finally {
      apiClient.post = original;
    }
  });

  it("throws a refused session reset as an ApiError, and returns a landed one", async () => {
    const posts: string[] = [];
    const original = apiClient.post;
    apiClient.post = (async (url: string) => {
      posts.push(url);
      return url.includes("/bob/") ? { success: false, error: "No session" } : { success: true };
    }) as typeof apiClient.post;
    try {
      await assert.rejects(pppoeServerService.resetSession("bob"), {
        message: "No session",
        status: 200,
        details: { detail: "No session" },
      });
      assert.equal((await pppoeServerService.resetSession("a b")).success, true);
      assert.deepEqual(posts, [
        "/vyos/pppoe-server/sessions/bob/reset",
        "/vyos/pppoe-server/sessions/a%20b/reset",
      ]);
    } finally {
      apiClient.post = original;
    }
  });
});

describe("the shared range checks", () => {
  it("reads every bounded leaf through the shared whole-number check, at most 10 digits", () => {
    const off = config();
    // The largest bound (shaper fwmark) still fits in 10 digits.
    assert.equal(advancedProblem(advancedDraft(off, { shaper_enabled: true, shaper_fwmark: "2147483647" }), CAPS), null);
    assert.deepEqual(advancedProblem(advancedDraft(off, { shaper_enabled: true, shaper_fwmark: "2147483648" }), CAPS),
      { problem: "fwmarkRange", params: { min: 1, max: 2147483647 } });
    // Leading zeros do not count as digits: the number is read.
    assert.equal(generalProblem(off, generalDraft(off, { max_concurrent_sessions: "00000000001" }), RANGES, THREAD_KEYWORDS), null);
    assert.equal(generalProblem(off, generalDraft(off, { max_concurrent_sessions: "00000065536" }), RANGES, THREAD_KEYWORDS)?.problem,
      "maxSessionsRange");
    assert.equal(generalProblem(off, generalDraft(off, { max_concurrent_sessions: " 10 " }), RANGES, THREAD_KEYWORDS), null);
    assert.equal(generalProblem(off, generalDraft(off, { thread_count: "512" }), RANGES, THREAD_KEYWORDS), null);
    assert.equal(generalProblem(off, generalDraft(off, { thread_count: "513" }), RANGES, THREAD_KEYWORDS)?.problem, "threadCountInvalid");
    const server = (overrides: Partial<PPPoERadiusServerDraft>) =>
      radiusServerProblem(null, serverDraft(null, { address: "192.0.2.1", key: "k", ...overrides }), RANGES, []);
    assert.deepEqual(server({ port: "65536" }), { problem: "portRange", params: { min: 1, max: 65535 } });
    assert.deepEqual(server({ fail_time: "-1" }), { problem: "failTimeRange", params: { min: 0, max: 600 } });
    assert.equal(server({ priority: "255", fail_time: "0" }), null);
  });

  it("keeps a decimal multiplier and a VLAN range strict", () => {
    const current = radius();
    assert.equal(radiusSettingsProblem(current, radiusDraft(current, { rate_limit_multiplier: "0.001" }), RANGES), null);
    assert.deepEqual(radiusSettingsProblem(current, radiusDraft(current, { rate_limit_multiplier: "1e2" }), RANGES),
      { problem: "multiplierRange", params: { min: 0.001, max: 1000 } });
    assert.equal(isVlanValue("100-200", RANGES.vlan), true);
    for (const vlan of ["100-", "-100", "1 -5", "200-100", "4095", "0"]) assert.equal(isVlanValue(vlan, RANGES.vlan), false, vlan);
  });

  it("checks a PADO delay by the shared range and keeps the disable keyword", () => {
    const draft = (rows: { delay: string; sessions: string }[]) => advancedDraft(config(), { pado_delays: rows });
    assert.equal(advancedProblem(draft([{ delay: "999999", sessions: "1" }]), CAPS), null);
    assert.deepEqual(advancedProblem(draft([{ delay: "1000000", sessions: "1" }]), CAPS),
      { problem: "padoDelayInvalid", params: { delay: "1000000", min: 1, max: 999999 }, lists: { keywords: ["disable"] } });
    assert.deepEqual(advancedProblem(draft([{ delay: "5", sessions: "1000000" }]), CAPS),
      { problem: "padoSessionsRange", params: { min: 1, max: 999999, delay: "5" } });
  });
});

describe("lab formats of the free-text leaves", () => {
  it("checks the general settings text, the lists by entry, and only what the save adds or changes", () => {
    const current = config({ description: "x".repeat(300), access_concentrator: "old ac", name_servers: ["bad"] });
    const check = (overrides: Partial<PPPoEGeneralDraft>) => generalProblem(current, generalDraft(current, overrides), RANGES, THREAD_KEYWORDS);
    // Stored values a newer check refuses do not block an unrelated edit.
    assert.equal(check({ mtu: "1492" }), null);
    const cjk85 = "密".repeat(85);
    assert.equal(check({ description: cjk85 }), null);
    assert.deepEqual(check({ description: `${cjk85}x` }), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(check({ description: `${cjk85}密` }), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(check({ description: "it's" }), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(check({ description: "a\nb" }), { problem: "descriptionMultiline", params: {} });
    assert.equal(check({ description: "" }), null);
    for (const ac of ["T_1", "T-1", "vyos-ac"]) assert.equal(check({ access_concentrator: ac }), null, ac);
    for (const ac of ["T.1", "T 1"]) {
      assert.deepEqual(check({ access_concentrator: ac }), { problem: "accessConcentratorInvalid", params: { value: ac } }, ac);
    }
    assert.equal(check({ service_names: ["internet", "a-1", "x".repeat(100)] }), null);
    assert.deepEqual(check({ service_names: ["ok", "bad_name"] }),
      { problem: "serviceNameInvalid", params: { value: "bad_name", max: 100 } });
    assert.equal(check({ service_names: ["x".repeat(101)] })?.problem, "serviceNameInvalid");
    for (const gateway of ["10.0.0.1", "0.0.0.0", ""]) assert.equal(check({ gateway_address: gateway }), null, gateway);
    for (const gateway of ["01.2.3.4", "10.0.0.1/24", "2001:db8::1", "host"]) {
      assert.deepEqual(check({ gateway_address: gateway }), { problem: "gatewayAddressInvalid", params: { value: gateway } }, gateway);
    }
    assert.equal(check({ name_servers: ["bad", "192.0.2.53", "2001:db8::53"] }), null);
    assert.deepEqual(check({ name_servers: ["bad", "192.0.2.053"] }),
      { problem: "nameServerInvalid", params: { value: "192.0.2.053" } });
    assert.equal(check({ wins_servers: ["192.0.2.80"] }), null);
    assert.deepEqual(check({ wins_servers: ["2001:db8::80"] }), { problem: "winsServerInvalid", params: { value: "2001:db8::80" } });
  });

  it("checks a local user's static IP and rate limits", () => {
    const stored: PPPoELocalUser = { username: "u", password: MASKED_SECRET, disabled: false, static_ip: "bad", rate_limit: { download: "0", upload: "0" } };
    const check = (current: PPPoELocalUser | null, overrides: Partial<PPPoELocalUserDraft>) =>
      localUserProblem(current, userDraft(current, { username: "u2", password: "p", ...overrides }), RANGES, []);
    // Stored values are not rechecked on an unrelated edit.
    assert.equal(check(stored, { disabled: true }), null);
    assert.equal(check(null, { static_ip: "192.0.2.10" }), null);
    assert.deepEqual(check(null, { static_ip: "192.0.2.010" }), { problem: "staticIpInvalid", params: { value: "192.0.2.010" } });
    assert.equal(check(null, { rate_download: "1", rate_upload: "10000000" }), null);
    assert.deepEqual(check(null, { rate_download: "0", rate_upload: "1" }),
      { problem: "rateDownloadRange", params: { min: 1, max: 10000000 } });
    assert.deepEqual(check(null, { rate_download: "1", rate_upload: "10000001" }),
      { problem: "rateUploadRange", params: { min: 1, max: 10000000 } });
    assert.equal(check(null, { rate_download: "10m", rate_upload: "1" })?.problem, "rateDownloadRange");
  });

  it("checks a new RADIUS server's address and any typed key", () => {
    const draft = serverDraft(null, { address: "192.0.2.9", key: "k" });
    assert.deepEqual(radiusServerProblem(null, { ...draft, address: "radius.example" }, RANGES, []),
      { problem: "addressInvalid", params: { address: "radius.example" } });
    assert.equal(radiusServerProblem(null, { ...draft, address: "2001:db8::1" }, RANGES, [])?.problem, "addressInvalid");
    // An existing server's address is not editable, so it is not rechecked.
    const stored: PPPoERadiusServer = { ...serverDraft(null, { address: "srv" }), key: MASKED_SECRET };
    assert.equal(radiusServerProblem(stored, serverDraft(stored), RANGES, []), null);
    assert.equal(radiusServerProblem(null, { ...draft, key: "a b!~".padEnd(128, "x") }, RANGES, []), null);
    assert.deepEqual(radiusServerProblem(null, { ...draft, key: "x".repeat(129) }, RANGES, []), { problem: "keyInvalid", params: { max: 128 } });
    assert.deepEqual(radiusServerProblem(null, { ...draft, key: "clé" }, RANGES, []), { problem: "keyInvalid", params: { max: 128 } });
  });

  it("checks the RADIUS settings addresses", () => {
    const current = radius({ source_address: "bad", dynamic_author: { server: "bad", key: MASKED_SECRET } });
    assert.equal(radiusSettingsProblem(current, radiusDraft(current, { timeout: "3" }), RANGES), null);
    const check = (overrides: Partial<PPPoERadiusSettingsDraft>) => radiusSettingsProblem(current, radiusDraft(current, overrides), RANGES);
    assert.equal(check({ source_address: "192.0.2.1", nas_ip_address: "192.0.2.2", dae_server: "192.0.2.3" }), null);
    assert.deepEqual(check({ source_address: "192.0.2.1/32" }), { problem: "sourceAddressInvalid", params: { value: "192.0.2.1/32" } });
    assert.deepEqual(check({ nas_ip_address: "nas" }), { problem: "nasIpAddressInvalid", params: { value: "nas" } });
    assert.deepEqual(check({ dae_server: "2001:db8::1" }), { problem: "daeServerInvalid", params: { value: "2001:db8::1" } });
    assert.equal(check({ source_address: "", nas_ip_address: "" }), null);
  });

  it("checks pool names and IPv4 pool ranges", () => {
    for (const range of ["10.0.0.0/24", "10.0.0.5/24", "10.0.0.5/32", "0.0.0.0/0", "10.0.0.5-10.0.0.5", "10.0.0.1-10.0.0.254"]) {
      assert.equal(isPoolRange(range), true, range);
    }
    for (const range of ["10.0.0.0/33", "10.0.0.5", "10.0.0.9-10.0.0.5", "10.0.0.5-10.0.1.3", "010.0.0.1/24", "10.0.0.0/024", "10.0.0.1 -10.0.0.2"]) {
      assert.equal(isPoolRange(range), false, range);
    }
    const pool = (overrides: Partial<{ name: string; ranges: string[]; next_pool: string }>) =>
      ipPoolProblem(null, { name: "p1", ranges: [], next_pool: "", ...overrides }, []);
    for (const name of ["p1", "_p", "-p", "p.1+x", "pool_1"]) assert.equal(pool({ name }), null, name);
    for (const name of [".p", "+p", "p 1", "p/1"]) assert.deepEqual(pool({ name }), { problem: "poolNameInvalid", params: { name } }, name);
    assert.deepEqual(pool({ ranges: ["10.0.0.0/24", "10.0.0.5"] }), { problem: "rangeInvalid", params: { value: "10.0.0.5" } });
    // Only added ranges are checked; an edited pool keeps its stored name.
    const stored = { name: "old name", ranges: ["10.0.0.5"], next_pool: "" };
    assert.equal(ipPoolProblem(stored, { ...stored, ranges: ["10.0.0.5", "10.0.1.0/24"] }, []), null);
    assert.equal(ipPoolProblem(stored, { ...stored, ranges: ["10.0.0.5", "10.0.1.9-10.0.1.1"] }, [])?.problem, "rangeInvalid");
  });

  it("checks IPv6 pool names and the prefix and delegate rows, naming the row", () => {
    const check = (prefixes: string[], delegates: string[] = [], name = "v6") => ipv6PoolProblem(null, {
      name,
      prefixes: prefixes.map((prefix) => ({ prefix, mask: "" })),
      delegates: delegates.map((prefix) => ({ prefix, delegation_prefix: "56" })),
    }, RANGES, []);
    assert.equal(check(["2001:db8::/48"], ["2001:db8:f::/48"]), null);
    assert.deepEqual(check(["2001:db8::/48"], [], "v 6"), { problem: "poolNameInvalid", params: { name: "v 6" } });
    assert.deepEqual(check(["2001:db8::1/48"]), { problem: "prefixInvalid", params: { prefix: "2001:db8::1/48" } });
    assert.deepEqual(check(["2001:db8::/48", "10.0.0.0/24"]), { problem: "prefixInvalid", params: { prefix: "10.0.0.0/24" } });
    assert.deepEqual(check(["2001:db8::/48"], ["2001:db8:f::"]), { problem: "delegatePrefixInvalid", params: { prefix: "2001:db8:f::" } });
    // Stored rows are not rechecked.
    const stored = { name: "v6", prefixes: [{ prefix: "2001:db8::1/48", mask: "" }], delegates: [{ prefix: "x", delegation_prefix: "56" }] };
    assert.equal(ipv6PoolProblem(stored, { ...stored, delegates: [...stored.delegates] }, RANGES, []), null);
  });

  it("checks the IPv6 interface ids", () => {
    const empty = pppOptions();
    const check = (overrides: Partial<PPPoEPppOptionsDraft>) => pppProblem(empty, pppDraft(empty, overrides), true);
    for (const id of ["1:2:3:4", "12345:1:1:1", "random", ""]) assert.equal(check({ ipv6_interface_id: id }), null, id);
    for (const id of ["a:b:c:d", "1:2:3", "calling-sid", "1:2:3:4:5"]) {
      assert.deepEqual(check({ ipv6_interface_id: id }), { problem: "interfaceIdInvalid", params: { value: id } }, id);
    }
    for (const id of ["1:2:3:4", "random", "ipv4-addr"]) assert.equal(check({ ipv6_peer_interface_id: id }), null, id);
    assert.equal(check({ ipv6_peer_interface_id: "calling-sid", ipv6_peer_interface_id_secret: "0123456789abcdef" }), null);
    assert.deepEqual(check({ ipv6_peer_interface_id: "a:b:c:d" }), { problem: "peerInterfaceIdInvalid", params: { value: "a:b:c:d" } });
    // A stored id is not rechecked.
    const stored = pppOptions({ ipv6_interface_id: "bad" });
    assert.equal(pppProblem(stored, pppDraft(stored, { mru: "1492" }), true), null);
  });
});

describe("the served bounds", () => {
  it("decide every numeric check", () => {
    const only = { min: 7, max: 8 };
    const current = config();
    assert.equal(generalProblem(current, generalDraft(current, { mtu: "1400" }), RANGES, THREAD_KEYWORDS), null);
    assert.deepEqual(generalProblem(current, generalDraft(current, { mtu: "1400" }), { ...RANGES, mtu: only }, THREAD_KEYWORDS),
      { problem: "mtuRange", params: only });
    const pado = advancedDraft(current, { pado_delays: [{ delay: "9", sessions: "9" }] });
    assert.equal(advancedProblem(pado, CAPS), null);
    assert.deepEqual(advancedProblem(pado, { ...CAPS, ranges: { ...RANGES, pado_delay: only } }), { problem: "padoDelayInvalid", params: { delay: "9", ...only }, lists: { keywords: ["disable"] } });
    assert.deepEqual(advancedProblem(pado, { ...CAPS, ranges: { ...RANGES, pado_sessions: only } }), { problem: "padoSessionsRange", params: { delay: "9", ...only } });
    assert.equal(isVlanValue("7-9", only), false);
  });
});
