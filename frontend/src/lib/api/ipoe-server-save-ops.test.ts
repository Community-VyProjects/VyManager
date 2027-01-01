import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  advancedOps,
  advancedProblem,
  authMacOps,
  authMacProblem,
  authModeOps,
  authModeProblem,
  generalProblem,
  invalidVlan,
  luaUsernameInUse,
  generalOps,
  interfaceOps,
  interfaceProblem,
  ipPoolOps,
  ipv6PoolOps,
  ipv6PoolProblem,
  radiusServerOps,
  radiusServerProblem,
  radiusSettingsOps,
  radiusSettingsProblem,
  type IPoEAdvancedCheckDraft,
  type IPoEAdvancedDraft,
  type IPoEAuthMacDraft,
  type IPoEGeneralCheckDraft,
  type IPoEGeneralDraft,
  type IPoEInterfaceDraft,
  type IPoERadiusServerDraft,
  type IPoERadiusSettingsDraft,
} from "./ipoe-server-save-ops";
import { apiClient } from "./client";
import {
  ipoeServerService,
  type BatchOperation,
  type IPoEConfigResponse,
  type IPoEInterface,
  type IPoERadiusServer,
  type IPoERadiusSettings,
  type IPoERanges,
} from "./ipoe-server";

/** As the backend serves them on 1.5. */
const RANGES: IPoERanges = {
  max_concurrent_sessions: { min: 0, max: 65535 },
  thread_count: { min: 1, max: 512 },
  idle_timeout: { min: 0, max: 86400 },
  vlan: { min: 1, max: 4094 },
  rate_limit: { min: 1, max: 4294967295 },
  port: { min: 1, max: 65535 },
  radius_priority: { min: 1, max: 255 },
  radius_fail_time: { min: 0, max: 600 },
  radius_timeout: { min: 1, max: 60 },
  radius_max_try: { min: 1, max: 20 },
  radius_acct_interim_interval: { min: 1, max: 3600 },
  radius_acct_interim_jitter: { min: 1, max: 60 },
  radius_acct_timeout: { min: 0, max: 60 },
  radius_rate_limit_multiplier: { min: 0.001, max: 1000 },
  shaper_fwmark: { min: 1, max: 2147483647 },
  ipv6_prefix_mask: { min: 48, max: 128 },
  ipv6_delegation_prefix: { min: 32, max: 64 },
};

/** What the config response returns for a stored secret. */
const MASK = "***";
/** Capability `thread_count_keywords` (lab `allowed: echo "all half"`). */
const KEYWORDS = ["all", "half"];

function config(overrides: Partial<IPoEConfigResponse> = {}): IPoEConfigResponse {
  return {
    configured: true,
    log: {},
    shaper: { enabled: false },
    snmp: { enabled: false, master_agent: false },
    extended_scripts: {},
    limits: { enabled: false },
    authentication: { interfaces: [], radius: { servers: [] } },
    client_ip_pools: [],
    client_ipv6_pools: [],
    interfaces: [],
    totals: { auth_interfaces: 0, radius_servers: 0, client_ip_pools: 0, client_ipv6_pools: 0, interfaces: 0 },
    ...overrides,
  };
}

function generalDraft(current: IPoEConfigResponse, overrides: Partial<IPoEGeneralDraft> = {}): IPoEGeneralDraft {
  return {
    description: current.description || "",
    default_pool: current.default_pool || "",
    default_ipv6_pool: current.default_ipv6_pool || "",
    gateway_addresses: current.gateway_addresses || [],
    name_servers: current.name_servers || [],
    max_concurrent_sessions: current.max_concurrent_sessions || "",
    thread_count: current.thread_count || "",
    lua_file: current.lua_file || "",
    idle_timeout: current.idle_timeout || "",
    ...overrides,
  };
}

function interfaceDraft(current: IPoEInterface | null, overrides: Partial<IPoEInterfaceDraft> = {}): IPoEInterfaceDraft {
  return {
    interface: current?.interface || "",
    mode: current?.mode || "",
    network: current?.network || "",
    start_session: current?.start_session || "",
    client_subnet: current?.client_subnet || "",
    vlans: current?.vlans || [],
    vlan_mon: current?.vlan_mon || false,
    lua_username: current?.lua_username || "",
    dhcp_relay: current?.external_dhcp?.dhcp_relay || "",
    giaddr: current?.external_dhcp?.giaddr || "",
    ...overrides,
  };
}

function stubbed(): { service: typeof ipoeServerService; sent: Array<[string, BatchOperation[]]> } {
  const sent: Array<[string, BatchOperation[]]> = [];
  const service = Object.create(ipoeServerService) as typeof ipoeServerService;
  service.batchConfigure = async (itemName: string, operations: BatchOperation[]) => {
    sent.push([itemName, operations]);
    return { success: true };
  };
  return { service, sent };
}

describe("generalOps", () => {
  const current = config({
    description: "lab",
    default_pool: "p1",
    gateway_addresses: ["192.0.2.1/24", "198.51.100.1/24"],
    name_servers: ["192.0.2.53"],
    thread_count: "half",
    idle_timeout: "300",
  });

  it("sends nothing for an untouched save", () => {
    assert.deepEqual(generalOps(current, generalDraft(current), true), []);
  });

  it("sets changed leaves, deletes cleared ones and diffs multi values", () => {
    const ops = generalOps(current, generalDraft(current, {
      description: " ",
      default_pool: "p2",
      gateway_addresses: ["198.51.100.1/24", " 203.0.113.1/24 "],
      name_servers: [],
      thread_count: "4",
      idle_timeout: "",
    }), true);
    assert.deepEqual(ops, [
      { op: "delete_description" },
      { op: "set_default_pool", value: "p2" },
      { op: "delete_gateway_address", value: "192.0.2.1/24" },
      { op: "set_gateway_address", value: "203.0.113.1/24" },
      { op: "delete_name_server", value: "192.0.2.53" },
      { op: "set_thread_count", value: "4" },
      { op: "delete_idle_timeout" },
    ]);
  });

  it("deletes the whole gateway list once when it is emptied", () => {
    const ops = generalOps(current, generalDraft(current, { gateway_addresses: [] }), true);
    assert.deepEqual(ops, [{ op: "delete_all_gateway_addresses" }]);
  });

  it("never emits idle-timeout where the leaf does not exist", () => {
    const ops = generalOps(config(), generalDraft(config(), { idle_timeout: "60" }), false);
    assert.deepEqual(ops, []);
    assert.deepEqual(generalOps(config(), generalDraft(config(), { idle_timeout: " 60 " }), true), [
      { op: "set_idle_timeout", value: "60" },
    ]);
  });
});

describe("authModeOps", () => {
  it("sets a picked mode, deletes for the default, and skips an untouched one", () => {
    assert.deepEqual(authModeOps(null, "radius"), [{ op: "set_auth_mode", value: "radius" }]);
    assert.deepEqual(authModeOps("radius", ""), [{ op: "delete_auth_mode" }]);
    assert.deepEqual(authModeOps(null, ""), []);
    assert.deepEqual(authModeOps("local", "local"), []);
  });
});

describe("interfaceOps", () => {
  const current: IPoEInterface = {
    interface: "eth1",
    mode: "l3",
    vlans: ["10", "20-30"],
    vlan_mon: true,
    external_dhcp: { dhcp_relay: "192.0.2.4", giaddr: "192.0.2.1" },
  };

  it("creates with only the leaves the user set (no default written)", () => {
    const ops = interfaceOps(null, interfaceDraft(null, { interface: "eth2", client_subnet: "10.0.0.0/24" }), true);
    assert.deepEqual(ops, [
      { op: "create_interface" },
      { op: "set_interface_client_subnet", value: "10.0.0.0/24" },
    ]);
  });

  it("sends nothing for an untouched edit", () => {
    assert.deepEqual(interfaceOps(current, interfaceDraft(current), true), []);
  });

  it("deletes one VLAN by value and the default mode by leaf", () => {
    const ops = interfaceOps(current, interfaceDraft(current, { mode: "", vlans: ["20-30", "40"] }), true);
    assert.deepEqual(ops, [
      { op: "delete_interface_mode" },
      { op: "delete_interface_vlan", value: "10" },
      { op: "set_interface_vlan", value: "40" },
    ]);
  });

  it("clears every VLAN and vlan-mon in one batch", () => {
    const ops = interfaceOps(current, interfaceDraft(current, { vlans: [], vlan_mon: false }), true);
    assert.deepEqual(ops, [{ op: "delete_interface_vlan_mon" }, { op: "delete_interface_all_vlans" }]);
  });

  it("deletes external-dhcp as a section when both leaves are cleared", () => {
    const ops = interfaceOps(current, interfaceDraft(current, { dhcp_relay: "", giaddr: " " }), true);
    assert.deepEqual(ops, [{ op: "delete_interface_external_dhcp" }]);
    const one = interfaceOps(current, interfaceDraft(current, { dhcp_relay: "", giaddr: "192.0.2.9" }), true);
    assert.deepEqual(one, [
      { op: "delete_interface_external_dhcp_relay" },
      { op: "set_interface_external_dhcp_giaddr", value: "192.0.2.9" },
    ]);
  });

  it("never emits vlan-mon where the leaf does not exist", () => {
    const ops = interfaceOps(null, interfaceDraft(null, { interface: "eth2", vlans: ["5"], vlan_mon: true }), false);
    assert.deepEqual(ops, [{ op: "create_interface" }, { op: "set_interface_vlan", value: "5" }]);
  });

  it("rejects the combinations the lab verify refuses", () => {
    const check = (
      draft: Partial<IPoEInterfaceDraft>,
      existing: IPoEInterface | null = null,
      { lua_file = "ipoe.lua", mode = "radius" } = {},
    ) => interfaceProblem(existing, interfaceDraft(existing, { interface: "eth2", ...draft }), RANGES, config({
      lua_file, interfaces: [{ interface: "eth1" }], authentication: { mode, interfaces: [], radius: { servers: [] } },
    }))?.problem ?? null;
    assert.equal(check({ interface: " " }), "interfaceRequired");
    assert.equal(check({ interface: "eth1" }), "interfaceExists");
    assert.equal(check({ client_subnet: "10.0.0.0/24", vlans: ["5"] }), "subnetWithVlan");
    assert.equal(check({ vlan_mon: true }), "vlanMonWithoutVlan");
    assert.equal(check({ dhcp_relay: "192.0.2.4" }), "relayWithoutGiaddr");
    assert.equal(check({ lua_username: "user" }, null, { lua_file: " " }), "luaUsernameWithoutLuaFile");
    assert.equal(check({ lua_username: "user" }, null, { mode: "local" }), "luaUsernameWithoutRadius");
    assert.equal(check({ lua_username: "user" }), null);
    assert.equal(check({}, current), null);
  });

  it("keeps the client subnet or DHCP relay that is the only source of client addresses", () => {
    const only: IPoEInterface = { interface: "eth1", client_subnet: "10.0.0.0/24" };
    const check = (draft: Partial<IPoEInterfaceDraft>, over: Partial<IPoEConfigResponse> = {}) =>
      interfaceProblem(only, interfaceDraft(only, draft), RANGES, config({ interfaces: [only], ...over }))?.problem ?? null;
    assert.equal(check({ client_subnet: " " }), "localModeNeedsAddresses");
    assert.equal(check({ client_subnet: "10.0.1.0/24" }), null);
    assert.equal(check({ client_subnet: "", dhcp_relay: "192.0.2.4", giaddr: "192.0.2.9" }), null);
    assert.equal(check({ client_subnet: "" }, { client_ip_pools: [{ name: "P" }] }), null);
    assert.equal(check({ client_subnet: "" }, { interfaces: [only, { interface: "eth2", client_subnet: "10.0.2.0/24" }] }), null);
    const radius = { mode: "radius", interfaces: [], radius: { servers: [{ address: "192.0.2.1" }] } };
    assert.equal(check({ client_subnet: "" }, { authentication: radius }), null);
    // A new interface takes nothing away.
    assert.equal(interfaceProblem(null, interfaceDraft(null, { interface: "eth1" }), RANGES, config()), null);
  });
});

describe("authMacOps", () => {
  it("creates the MAC with each leaf under it", () => {
    const ops = authMacOps(null, {
      interface: "eth1", mac: " 00:11:22:33:44:55 ", ip_address: "192.0.2.10", vlan: "", rate_download: "100", rate_upload: "",
    });
    assert.deepEqual(ops, [
      { op: "set_auth_interface_mac", value: "00:11:22:33:44:55" },
      { op: "set_auth_mac_ip_address", value: "00:11:22:33:44:55|192.0.2.10" },
      { op: "set_auth_mac_rate_limit_download", value: "00:11:22:33:44:55|100" },
    ]);
  });

  it("deletes a cleared leaf by MAC and skips untouched ones", () => {
    const current = { mac: "00:11:22:33:44:55", ip_address: "192.0.2.10", vlan: "10", rate_limit: { download: "100" } };
    const ops = authMacOps(current, {
      interface: "eth1", mac: current.mac, ip_address: "192.0.2.10", vlan: "", rate_download: "200", rate_upload: "",
    });
    assert.deepEqual(ops, [
      { op: "delete_auth_mac_vlan", value: "00:11:22:33:44:55" },
      { op: "set_auth_mac_rate_limit_download", value: "00:11:22:33:44:55|200" },
    ]);
  });

  it("drops the rate-limit node once both directions are cleared", () => {
    const current = { mac: "00:11:22:33:44:55", rate_limit: { download: "100", upload: "50" } };
    const base = { interface: "eth1", mac: current.mac, ip_address: "", vlan: "" };
    assert.deepEqual(authMacOps(current, { ...base, rate_download: "", rate_upload: "" }), [
      { op: "delete_auth_mac_rate_limit", value: "00:11:22:33:44:55" },
    ]);
    assert.deepEqual(authMacOps(current, { ...base, rate_download: "100", rate_upload: "" }), [
      { op: "delete_auth_mac_rate_limit_upload", value: "00:11:22:33:44:55" },
    ]);
  });

  it("rejects a MAC already on the interface, in any case", () => {
    const draft = { interface: "eth1", mac: "AA:BB:CC:DD:EE:FF", ip_address: "", vlan: "", rate_download: "", rate_upload: "" };
    assert.equal(authMacProblem(null, draft, RANGES, ["aa:bb:cc:dd:ee:ff"])?.problem, "macExists");
    assert.equal(authMacProblem(null, { ...draft, interface: "" }, RANGES, [])?.problem, "interfaceRequired");
    assert.equal(authMacProblem(null, { ...draft, mac: " " }, RANGES, [])?.problem, "macRequired");
  });
});

describe("radiusServerOps", () => {
  const current: IPoERadiusServer = { address: "192.0.2.2", key: MASK, port: "1812", priority: "1", backup: true };
  const draft = (overrides: Partial<IPoERadiusServerDraft> = {}): IPoERadiusServerDraft => ({
    address: "192.0.2.2", key: "", port: "1812", acct_port: "", priority: "1", fail_time: "",
    disabled: false, backup: true, disable_accounting: false, ...overrides,
  });

  it("edits in place: a blank key keeps the stored one and nothing is deleted", () => {
    assert.deepEqual(radiusServerOps(current, draft()), []);
    assert.deepEqual(radiusServerOps(current, draft({ port: "", acct_port: "1813", backup: false, disabled: true })), [
      { op: "delete_radius_server_port" },
      { op: "set_radius_server_acct_port", value: "1813" },
      { op: "set_radius_server_disable" },
      { op: "delete_radius_server_backup" },
    ]);
  });

  it("sets a typed key as entered", () => {
    assert.deepEqual(radiusServerOps(current, draft({ key: " new key " })), [
      { op: "set_radius_server_key", value: " new key " },
    ]);
  });

  it("creates with the key and requires one", () => {
    const create = draft({ address: "192.0.2.3", key: "s3cret", port: "", priority: "", backup: false });
    assert.deepEqual(radiusServerOps(null, create), [
      { op: "set_radius_server" },
      { op: "set_radius_server_key", value: "s3cret" },
    ]);
    assert.equal(radiusServerProblem(null, { ...create, key: "" }, RANGES, [])?.problem, "keyRequired");
    assert.equal(radiusServerProblem(null, { ...create, key: MASK }, RANGES, [])?.problem, "secretIsMask");
    assert.equal(radiusServerProblem(current, draft({ key: MASK }), RANGES, ["192.0.2.2"])?.problem, "secretIsMask");
    assert.equal(radiusServerProblem(null, create, RANGES, ["192.0.2.3"])?.problem, "addressExists");
    assert.equal(radiusServerProblem(current, draft(), RANGES, ["192.0.2.2"]), null);
  });

  it("saves through one batch keyed on the address", async () => {
    const { service, sent } = stubbed();
    await service.saveRadiusServer(current, draft({ priority: "" }));
    assert.deepEqual(sent, [["192.0.2.2", [{ op: "delete_radius_server_priority" }]]]);
    await service.saveRadiusServer(current, draft());
    assert.equal(sent.length, 1);
  });
});

describe("radiusSettingsOps", () => {
  const current: IPoERadiusSettings = {
    servers: [],
    timeout: "3",
    dynamic_author: { server: "192.0.2.3", port: "3799", key: MASK },
    rate_limit: { enable: true, attribute: "Filter-Id" },
  };
  const draft = (overrides: Partial<IPoERadiusSettingsDraft> = {}): IPoERadiusSettingsDraft => ({
    source_address: "", timeout: "3", max_try: "", nas_identifier: "", nas_ip_address: "", preallocate_vif: false,
    accounting_interim_interval: "", acct_interim_jitter: "", acct_timeout: "",
    dae_server: "192.0.2.3", dae_port: "3799", dae_key: "",
    rate_limit_enable: true, rate_limit_attribute: "Filter-Id", rate_limit_vendor: "", rate_limit_multiplier: "",
    ...overrides,
  });

  it("sends nothing for an untouched save and keeps the stored DAE key", () => {
    assert.deepEqual(radiusSettingsOps(current, draft()), []);
  });

  it("drops the DAE node once every leaf is cleared, and the key with its server", () => {
    assert.deepEqual(radiusSettingsOps(current, draft({ dae_server: "", dae_port: "" })), [
      { op: "delete_radius_dynamic_author" },
    ]);
    assert.deepEqual(radiusSettingsOps(current, draft({ dae_server: "" })), [
      { op: "delete_radius_dynamic_author_server" },
      { op: "delete_radius_dynamic_author_key" },
    ]);
  });

  it("drops a stored DAE key that has no server, and rejects a typed key without one", () => {
    const untouched = { timeout: "", rate_limit_enable: false, rate_limit_attribute: "" };
    const keyOnly: IPoERadiusSettings = { servers: [], dynamic_author: { key: MASK } };
    assert.deepEqual(radiusSettingsOps(keyOnly, draft({ ...untouched, dae_server: "", dae_port: "" })), [
      { op: "delete_radius_dynamic_author" },
    ]);
    const keyPort: IPoERadiusSettings = { servers: [], dynamic_author: { port: "1700", key: MASK } };
    assert.deepEqual(radiusSettingsOps(keyPort, draft({ ...untouched, dae_server: "", dae_port: "1700" })), [
      { op: "delete_radius_dynamic_author_key" },
    ]);
    assert.deepEqual(radiusSettingsOps(keyPort, draft({ ...untouched, dae_server: "", dae_port: "" })), [
      { op: "delete_radius_dynamic_author" },
    ]);
    assert.equal(radiusSettingsProblem(keyOnly, draft({ ...untouched, dae_server: "", dae_key: "k" }), RANGES)?.problem, "daeServerRequired");
    assert.deepEqual(radiusSettingsOps(keyOnly, draft({ ...untouched, dae_server: "192.0.2.9", dae_port: "" })), [
      { op: "set_radius_dynamic_author_server", value: "192.0.2.9" },
    ]);
  });

  it("treats a blank DAE key as not typed", () => {
    const empty: IPoERadiusSettings = { servers: [] };
    assert.equal(radiusSettingsProblem(empty, draft({ dae_key: "   " }), RANGES)?.problem, "daeKeyRequired");
  });

  it("requires a key for a new DAE server", () => {
    const empty: IPoERadiusSettings = { servers: [] };
    assert.equal(radiusSettingsProblem(empty, draft({ dae_key: "" }), RANGES)?.problem, "daeKeyRequired");
    assert.equal(radiusSettingsProblem(empty, draft({ dae_key: MASK }), RANGES)?.problem, "secretIsMask");
    assert.equal(radiusSettingsProblem(current, draft({ dae_key: MASK }), RANGES)?.problem, "secretIsMask");
    assert.equal(radiusSettingsProblem(current, draft(), RANGES), null);
  });

  it("turns rate-limit enable off alone and deletes the section once it is empty", () => {
    assert.deepEqual(radiusSettingsOps(current, draft({ rate_limit_enable: false })), [
      { op: "delete_radius_rate_limit_enable" },
    ]);
    assert.deepEqual(radiusSettingsOps(current, draft({ rate_limit_enable: false, rate_limit_attribute: "" })), [
      { op: "delete_radius_rate_limit" },
    ]);
  });
});

describe("pools", () => {
  it("diffs IPv4 ranges by value and picks the next pool", () => {
    const current = { name: "p1", ranges: ["10.0.0.0/24", "10.0.1.0/24"], next_pool: "p2" };
    assert.deepEqual(ipPoolOps(current, { name: "p1", ranges: ["10.0.1.0/24", "10.0.2.0/24"], next_pool: "" }), [
      { op: "delete_pool_range", value: "10.0.0.0/24" },
      { op: "set_pool_range", value: "10.0.2.0/24" },
      { op: "delete_pool_next_pool" },
    ]);
  });

  it("edits an IPv6 pool in place keyed by prefix", () => {
    const current = {
      name: "v6",
      prefixes: [{ prefix: "2001:db8::/48", mask: "64" }, { prefix: "2001:db8:2::/48", mask: "64" }],
      delegates: [{ prefix: "2001:db8:1::/48", delegation_prefix: "56" }],
    };
    const ops = ipv6PoolOps(current, {
      name: "v6",
      prefixes: [{ prefix: " 2001:db8::/48 ", mask: "60" }, { prefix: "", mask: "" }],
      delegates: [{ prefix: "2001:db8:1::/48", delegation_prefix: "56" }],
    });
    assert.deepEqual(ops, [
      { op: "delete_ipv6_pool_prefix", value: "2001:db8:2::/48" },
      { op: "set_ipv6_pool_prefix_mask", value: "2001:db8::/48|60" },
    ]);
  });

  it("leaves an unset mask on the lab default and deletes a cleared one", () => {
    const current = { name: "v6", prefixes: [{ prefix: "2001:db8::/48", mask: "64" }], delegates: [] };
    assert.deepEqual(ipv6PoolOps(current, {
      name: "v6",
      prefixes: [{ prefix: "2001:db8::/48", mask: "" }, { prefix: "2001:db8:3::/48", mask: "" }],
      delegates: [],
    }), [
      { op: "delete_ipv6_pool_prefix_mask", value: "2001:db8::/48" },
      { op: "set_ipv6_pool_prefix", value: "2001:db8:3::/48" },
    ]);
    const unset = { name: "v6", prefixes: [{ prefix: "2001:db8::/48" }], delegates: [] };
    assert.deepEqual(ipv6PoolOps(unset, { name: "v6", prefixes: [{ prefix: "2001:db8::/48", mask: "" }], delegates: [] }), []);
  });

  it("names the row a check fails on", () => {
    const draft = (prefixes: Array<{ prefix: string; mask: string }>) => ({ name: "v6", prefixes, delegates: [] });
    assert.equal(ipv6PoolProblem(null, draft([{ prefix: "2001:db8::/48", mask: "" }]), RANGES, []), null);
    assert.deepEqual(ipv6PoolProblem(null, draft([{ prefix: "", mask: "64" }]), RANGES, []),
      { problem: "prefixRequired", params: {} });
    assert.deepEqual(ipv6PoolProblem(null, draft([
      { prefix: "2001:db8::/48", mask: "64" }, { prefix: "2001:db8::/48 ", mask: "60" },
    ]), RANGES, []), { problem: "duplicatePrefix", params: { prefix: "2001:db8::/48" } });
    assert.deepEqual(ipv6PoolProblem(null, draft([]), RANGES, ["v6"]), { problem: "poolExists", params: { name: "v6" } });
    assert.equal(ipv6PoolProblem(null, draft([{ prefix: "", mask: "" }]), RANGES, []), null);
    assert.deepEqual(ipv6PoolProblem(null, {
      name: "v6", prefixes: [], delegates: [{ prefix: "2001:db8:1::/48", delegation_prefix: "56" }],
    }, RANGES, []), { problem: "delegateWithoutPrefix", params: {} });
  });
});

describe("advancedOps", () => {
  const draft = (current: IPoEConfigResponse, overrides: Partial<IPoEAdvancedDraft> = {}): IPoEAdvancedDraft => ({
    log_level: current.log.level || "",
    shaper_enabled: !!current.shaper.enabled,
    shaper_fwmark: current.shaper.fwmark || "",
    snmp_enabled: !!current.snmp.enabled,
    snmp_master_agent: !!current.snmp.master_agent,
    limits_enabled: !!current.limits.enabled,
    limits_burst: current.limits.burst || "",
    limits_connection_limit: current.limits.connection_limit || "",
    limits_timeout: current.limits.timeout || "",
    scripts_enabled: !!current.extended_scripts.enabled,
    scripts_on_change: "",
    scripts_on_down: "",
    scripts_on_pre_up: "",
    scripts_on_up: "",
    ...overrides,
  });

  it("turns a bare section on with its node and off with one delete", () => {
    const off = config();
    assert.deepEqual(advancedOps(off, draft(off, { shaper_enabled: true, snmp_enabled: true, limits_enabled: true })), [
      { op: "set_shaper" },
      { op: "set_snmp" },
      { op: "set_limits" },
    ]);
    const on = config({
      shaper: { enabled: true, fwmark: "5" },
      snmp: { enabled: true, master_agent: true },
      limits: { enabled: true, burst: "3" },
    });
    assert.deepEqual(advancedOps(on, draft(on, { shaper_enabled: false, snmp_enabled: false, limits_enabled: false })), [
      { op: "delete_shaper" },
      { op: "delete_snmp" },
      { op: "delete_limits" },
    ]);
  });

  it("sets a child without the bare node and deletes a child alone", () => {
    const off = config();
    assert.deepEqual(advancedOps(off, draft(off, { shaper_enabled: true, shaper_fwmark: "7", snmp_enabled: true, snmp_master_agent: true })), [
      { op: "set_shaper_fwmark", value: "7" },
      { op: "set_snmp_master_agent" },
    ]);
    const on = config({
      shaper: { enabled: true, fwmark: "5" },
      snmp: { enabled: true, master_agent: true },
      limits: { enabled: true, burst: "3", timeout: "60" },
      log: { level: "3" },
    });
    assert.deepEqual(advancedOps(on, draft(on, { shaper_fwmark: "", snmp_master_agent: false, limits_burst: "", log_level: "" })), [
      { op: "delete_log_level" },
      { op: "delete_shaper_fwmark" },
      { op: "delete_snmp_master_agent" },
      { op: "delete_limits_burst" },
    ]);
  });

  it("turns extended scripts on and off as a section", () => {
    const on = config({ extended_scripts: { enabled: true, on_up: "/config/up.sh", on_down: "/config/down.sh" } });
    const kept = draft(on, { scripts_on_up: "/config/up.sh", scripts_on_down: "/config/down.sh" });
    assert.deepEqual(advancedOps(on, kept), []);
    assert.deepEqual(advancedOps(on, { ...kept, scripts_on_down: "" }), [{ op: "delete_script_on_down" }]);
    assert.deepEqual(advancedOps(on, { ...kept, scripts_enabled: false }), [{ op: "delete_extended_scripts" }]);
    const bare = config({ extended_scripts: { enabled: true } });
    assert.deepEqual(advancedOps(bare, draft(bare)), []);
    const none = config();
    assert.deepEqual(advancedOps(none, draft(none)), []);
    assert.deepEqual(advancedOps(none, draft(none, { scripts_enabled: true })), [{ op: "set_extended_scripts" }]);
    assert.deepEqual(advancedOps(none, draft(none, { scripts_enabled: true, scripts_on_up: "/config/up.sh" })), [
      { op: "set_script_on_up", value: "/config/up.sh" },
    ]);
  });
});

describe("lua-username checks from the global side", () => {
  it("blocks clearing lua-file or leaving radius while an interface uses lua-username", () => {
    const used = config({ lua_file: "/config/scripts/ipoe.lua", interfaces: [{ interface: "eth1", lua_username: "user" }] });
    const general = (lua_file: string) => ({ description: "", lua_file, max_concurrent_sessions: "", thread_count: "", idle_timeout: "" });
    assert.equal(luaUsernameInUse(used.interfaces), true);
    assert.equal(generalProblem(used, general(" "), RANGES, KEYWORDS)?.problem, "luaFileInUse");
    assert.equal(generalProblem(used, general("/config/scripts/ipoe.lua"), RANGES, KEYWORDS), null);
    assert.equal(generalProblem(config(), general(""), RANGES, KEYWORDS), null);
    const authentication = { interfaces: [{ interface: "eth1", macs: [{ mac: "00:11:22:33:44:55" }] }], radius: { servers: [{ address: "192.0.2.1" }] } };
    const ready = { authentication, client_ip_pools: [{ name: "P" }] };
    assert.deepEqual(authModeProblem({ ...used, ...ready }, ""), { problem: "luaUsernameNeedsRadius", params: {} });
    assert.equal(authModeProblem({ ...used, ...ready }, "local")?.problem, "luaUsernameNeedsRadius");
    assert.equal(authModeProblem({ ...used, ...ready }, "radius"), null);
    assert.equal(authModeProblem(config(ready), "local"), null);
    // Without lua-username the needs of the mode itself are checked.
    assert.equal(authModeProblem(config({ authentication: { ...authentication, mode: "radius", interfaces: [] } }), "local")?.problem, "localModeNeedsMac");
  });
});

describe("the server description", () => {
  it("is one line without quotes, up to 255 UTF-8 bytes after trimming", () => {
    const described = (description: string) =>
      generalProblem(config(), { description, lua_file: "", max_concurrent_sessions: "", thread_count: "", idle_timeout: "" }, RANGES, KEYWORDS);
    assert.equal(described(` ${"中".repeat(85)} `), null);
    assert.deepEqual(described("中".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(described("it's"), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(described("a\nb"), { problem: "descriptionMultiline", params: {} });
  });
});

describe("numeric lab ranges", () => {
  it("rejects general settings outside their val_help ranges", () => {
    const draft = (over: Partial<IPoEGeneralCheckDraft>): IPoEGeneralCheckDraft => ({
      description: "", lua_file: "", max_concurrent_sessions: "", thread_count: "", idle_timeout: "", ...over,
    });
    assert.equal(generalProblem(config(), draft({}), RANGES, KEYWORDS), null);
    assert.equal(generalProblem(config(), draft({ max_concurrent_sessions: "0" }), RANGES, KEYWORDS), null);
    assert.equal(generalProblem(config(), draft({ max_concurrent_sessions: "65535" }), RANGES, KEYWORDS), null);
    assert.equal(generalProblem(config(), draft({ max_concurrent_sessions: "70000" }), RANGES, KEYWORDS)?.problem, "maxSessionsRange");
    assert.equal(generalProblem(config(), draft({ max_concurrent_sessions: "-1" }), RANGES, KEYWORDS)?.problem, "maxSessionsRange");
    assert.equal(generalProblem(config(), draft({ thread_count: "half" }), RANGES, KEYWORDS), null);
    assert.equal(generalProblem(config(), draft({ thread_count: " 512 " }), RANGES, KEYWORDS), null);
    assert.equal(generalProblem(config(), draft({ thread_count: "0" }), RANGES, KEYWORDS)?.problem, "threadCountInvalid");
    assert.equal(generalProblem(config(), draft({ thread_count: "1.5" }), RANGES, KEYWORDS)?.problem, "threadCountInvalid");
    assert.equal(generalProblem(config(), draft({ thread_count: "all" }), RANGES, [])?.problem, "threadCountInvalid");
    assert.equal(generalProblem(config(), draft({ idle_timeout: "86400" }), RANGES, KEYWORDS), null);
    assert.equal(generalProblem(config(), draft({ idle_timeout: "86401" }), RANGES, KEYWORDS)?.problem, "idleTimeoutRange");
    assert.deepEqual(generalProblem(config(), draft({ max_concurrent_sessions: "70000" }), RANGES, KEYWORDS), {
      problem: "maxSessionsRange", params: { min: 0, max: 65535 },
    });
    assert.deepEqual(generalProblem(config(), draft({ thread_count: "0" }), RANGES, KEYWORDS), {
      problem: "threadCountInvalid", params: { keywords: "all, half", min: 1, max: 512 },
    });
    assert.deepEqual(generalProblem(config(), draft({ idle_timeout: "x" }), RANGES, KEYWORDS), {
      problem: "idleTimeoutRange", params: { min: 0, max: 86400 },
    });
  });

  it("names the first VLAN entry that is not an id or a range of ids in 1-4094", () => {
    assert.equal(invalidVlan(["10", " 100-200 ", "1-4094"], RANGES.vlan), null);
    assert.equal(invalidVlan(["10", "0"], RANGES.vlan), "0");
    assert.equal(invalidVlan(["5000"], RANGES.vlan), "5000");
    assert.equal(invalidVlan(["10-"], RANGES.vlan), "10-");
    assert.equal(invalidVlan(["1-2-3"], RANGES.vlan), "1-2-3");
    assert.equal(invalidVlan(["a"], RANGES.vlan), "a");
    assert.equal(invalidVlan(["100 - 200"], RANGES.vlan), "100 - 200");
    const issue = interfaceProblem(
      null,
      interfaceDraft(null, { interface: "eth2", vlans: ["10", "4095"] }),
      RANGES,
      config(),
    );
    assert.deepEqual(issue, { problem: "vlanInvalid", params: { vlan: "4095", min: 1, max: 4094 } });
  });
});

describe("service saves", () => {
  it("skips the post when nothing changed", async () => {
    const { service, sent } = stubbed();
    const current = config({ description: "lab" });
    const result = await service.updateGeneralSettings(current, generalDraft(current), true);
    assert.deepEqual(result, { success: true });
    assert.deepEqual(sent, []);
  });

  it("posts interface and pool edits under the object name", async () => {
    const { service, sent } = stubbed();
    await service.saveInterface({ interface: "eth1" }, interfaceDraft({ interface: "eth1" }, { mode: "l3" }), true);
    await service.saveIPPool(null, { name: " p9 ", ranges: ["10.9.0.0/24"], next_pool: "" });
    assert.deepEqual(sent, [
      ["eth1", [{ op: "set_interface_mode", value: "l3" }]],
      ["p9", [{ op: "create_pool" }, { op: "set_pool_range", value: "10.9.0.0/24" }]],
    ]);
  });

  it("deletes the auth interface with its last MAC", async () => {
    const { service, sent } = stubbed();
    await service.deleteAuthMac("eth1", "00:11:22:33:44:55", false);
    await service.deleteAuthMac("eth1", "00:11:22:33:44:66", true);
    assert.deepEqual(sent, [
      ["eth1", [{ op: "delete_auth_interface_mac", value: "00:11:22:33:44:55" }]],
      ["eth1", [{ op: "delete_auth_interface" }]],
    ]);
  });
});

describe("range checks on the numeric leaves", () => {
  const mac = (overrides: Partial<IPoEAuthMacDraft> = {}): IPoEAuthMacDraft => ({
    interface: "eth1", mac: "00:11:22:33:44:55", ip_address: "", vlan: "", rate_download: "", rate_upload: "", ...overrides,
  });

  it("checks a MAC entry's VLAN and rate limits", () => {
    assert.equal(authMacProblem(null, mac(), RANGES, []), null);
    assert.equal(authMacProblem(null, mac({ vlan: " 4094 ", rate_download: "1", rate_upload: "4294967295" }), RANGES, []), null);
    assert.deepEqual(authMacProblem(null, mac({ vlan: "0" }), RANGES, []), { problem: "vlanRange", params: { min: 1, max: 4094 } });
    assert.deepEqual(authMacProblem(null, mac({ vlan: "4095" }), RANGES, []), { problem: "vlanRange", params: { min: 1, max: 4094 } });
    assert.equal(authMacProblem(null, mac({ vlan: "1a" }), RANGES, [])?.problem, "vlanRange");
    assert.deepEqual(authMacProblem(null, mac({ rate_download: "4294967296" }), RANGES, []), {
      problem: "rateDownloadRange", params: { min: 1, max: 4294967295 },
    });
    assert.equal(authMacProblem(null, mac({ rate_download: "0" }), RANGES, [])?.problem, "rateDownloadRange");
    assert.equal(authMacProblem(null, mac({ rate_upload: "10k" }), RANGES, [])?.problem, "rateUploadRange");
    assert.equal(authMacProblem(null, mac({ rate_upload: "0" }), RANGES, [])?.problem, "rateUploadRange");
  });

  it("checks a RADIUS server's ports, priority and fail time", () => {
    const server = (overrides: Partial<IPoERadiusServerDraft> = {}): IPoERadiusServerDraft => ({
      address: "192.0.2.5", key: "k", port: "", acct_port: "", priority: "", fail_time: "",
      disabled: false, backup: false, disable_accounting: false, ...overrides,
    });
    assert.equal(radiusServerProblem(null, server(), RANGES, []), null);
    assert.equal(radiusServerProblem(null, server({ port: "65535", acct_port: "1", priority: "255", fail_time: "0" }), RANGES, []), null);
    assert.deepEqual(radiusServerProblem(null, server({ port: "0" }), RANGES, []), { problem: "portRange", params: { min: 1, max: 65535 } });
    assert.equal(radiusServerProblem(null, server({ port: "1812x" }), RANGES, [])?.problem, "portRange");
    assert.equal(radiusServerProblem(null, server({ acct_port: "65536" }), RANGES, [])?.problem, "acctPortRange");
    assert.equal(radiusServerProblem(null, server({ acct_port: "-1" }), RANGES, [])?.problem, "acctPortRange");
    assert.deepEqual(radiusServerProblem(null, server({ priority: "256" }), RANGES, []), {
      problem: "priorityRange", params: { min: 1, max: 255 },
    });
    assert.equal(radiusServerProblem(null, server({ priority: "0" }), RANGES, [])?.problem, "priorityRange");
    assert.equal(radiusServerProblem(null, server({ priority: "high" }), RANGES, [])?.problem, "priorityRange");
    assert.deepEqual(radiusServerProblem(null, server({ fail_time: "601" }), RANGES, []), {
      problem: "failTimeRange", params: { min: 0, max: 600 },
    });
    assert.equal(radiusServerProblem(null, server({ fail_time: "1.5" }), RANGES, [])?.problem, "failTimeRange");
  });

  it("checks the RADIUS settings' timers, DAE port and multiplier", () => {
    const empty: IPoERadiusSettings = { servers: [] };
    const settings = (overrides: Partial<IPoERadiusSettingsDraft> = {}): IPoERadiusSettingsDraft => ({
      source_address: "", timeout: "", max_try: "", nas_identifier: "", nas_ip_address: "", preallocate_vif: false,
      accounting_interim_interval: "", acct_interim_jitter: "", acct_timeout: "",
      dae_server: "", dae_port: "", dae_key: "",
      rate_limit_enable: false, rate_limit_attribute: "", rate_limit_vendor: "", rate_limit_multiplier: "",
      ...overrides,
    });
    assert.equal(radiusSettingsProblem(empty, settings(), RANGES), null);
    assert.equal(radiusSettingsProblem(empty, settings({
      timeout: "60", max_try: "20", accounting_interim_interval: "3600", acct_interim_jitter: "1", acct_timeout: "0",
      dae_port: "65535", rate_limit_multiplier: "0.001",
    }), RANGES), null);
    const cases: Array<[Partial<IPoERadiusSettingsDraft>, string, { min: number; max: number }]> = [
      [{ timeout: "0" }, "timeoutRange", { min: 1, max: 60 }],
      [{ timeout: "61" }, "timeoutRange", { min: 1, max: 60 }],
      [{ max_try: "21" }, "maxTryRange", { min: 1, max: 20 }],
      [{ max_try: "x" }, "maxTryRange", { min: 1, max: 20 }],
      [{ accounting_interim_interval: "3601" }, "interimIntervalRange", { min: 1, max: 3600 }],
      [{ acct_interim_jitter: "0" }, "interimJitterRange", { min: 1, max: 60 }],
      [{ acct_timeout: "61" }, "acctTimeoutRange", { min: 0, max: 60 }],
      [{ acct_timeout: "-1" }, "acctTimeoutRange", { min: 0, max: 60 }],
      [{ dae_port: "0" }, "daePortRange", { min: 1, max: 65535 }],
      [{ dae_port: "port" }, "daePortRange", { min: 1, max: 65535 }],
      [{ rate_limit_multiplier: "0" }, "multiplierRange", { min: 0.001, max: 1000 }],
      [{ rate_limit_multiplier: "1000.5" }, "multiplierRange", { min: 0.001, max: 1000 }],
      [{ rate_limit_multiplier: "1e2" }, "multiplierRange", { min: 0.001, max: 1000 }],
      [{ rate_limit_multiplier: "-1" }, "multiplierRange", { min: 0.001, max: 1000 }],
    ];
    for (const [overrides, problem, params] of cases) {
      assert.deepEqual(radiusSettingsProblem(empty, settings(overrides), RANGES), { problem, params }, JSON.stringify(overrides));
    }
  });

  it("checks the advanced connection limit and shaper fwmark only while their section is on", () => {
    const advanced = (overrides: Partial<IPoEAdvancedCheckDraft> = {}): IPoEAdvancedCheckDraft => ({
      limits_enabled: true, limits_connection_limit: "", shaper_enabled: true, shaper_fwmark: "", ...overrides,
    });
    assert.equal(advancedProblem(advanced(), RANGES), null);
    assert.equal(advancedProblem(advanced({ limits_connection_limit: "60/sec", shaper_fwmark: "2147483647" }), RANGES), null);
    assert.equal(advancedProblem(advanced({ limits_connection_limit: " 1/min " }), RANGES), null);
    assert.deepEqual(advancedProblem(advanced({ limits_connection_limit: "60" }), RANGES), {
      problem: "connectionLimitFormat", params: { value: "60" },
    });
    assert.equal(advancedProblem(advanced({ limits_connection_limit: "60/hour" }), RANGES)?.problem, "connectionLimitFormat");
    assert.equal(advancedProblem(advanced({ limits_enabled: false, limits_connection_limit: "60" }), RANGES), null);
    assert.deepEqual(advancedProblem(advanced({ shaper_fwmark: "0" }), RANGES), {
      problem: "fwmarkRange", params: { min: 1, max: 2147483647 },
    });
    assert.equal(advancedProblem(advanced({ shaper_fwmark: "2147483648" }), RANGES)?.problem, "fwmarkRange");
    assert.equal(advancedProblem(advanced({ shaper_fwmark: "mark" }), RANGES)?.problem, "fwmarkRange");
    assert.equal(advancedProblem(advanced({ shaper_enabled: false, shaper_fwmark: "0" }), RANGES), null);
  });
});

describe("IPv6 pool prefixes the router would split", () => {
  it("rejects a bar in a prefix or a delegate prefix and names the row", () => {
    const pool = (prefixes: Array<{ prefix: string; mask: string }>, delegates: Array<{ prefix: string; delegation_prefix: string }> = []) =>
      ({ name: "v6", prefixes, delegates });
    assert.deepEqual(ipv6PoolProblem(null, pool([{ prefix: " 2001:db8::/48|56 ", mask: "" }]), RANGES, []), {
      problem: "prefixPipe", params: { prefix: "2001:db8::/48|56" },
    });
    assert.deepEqual(ipv6PoolProblem(null, pool(
      [{ prefix: "2001:db8::/48", mask: "64" }],
      [{ prefix: "2001:db8:1::/48|x", delegation_prefix: "56" }],
    ), RANGES, []), { problem: "delegatePipe", params: { prefix: "2001:db8:1::/48|x" } });
    assert.equal(ipv6PoolProblem(null, pool(
      [{ prefix: "2001:db8::/48", mask: "64" }],
      [{ prefix: "2001:db8:1::/48", delegation_prefix: "56" }],
    ), RANGES, []), null);
  });
});

describe("the IPoE client", () => {
  it("throws a refused commit as an ApiError and posts no cache refresh", async () => {
    const posts: string[] = [];
    const original = apiClient.post;
    apiClient.post = (async (url: string) => {
      posts.push(url);
      return url.endsWith("/batch") ? { success: false, error: "x" } : { success: true };
    }) as typeof apiClient.post;
    try {
      await assert.rejects(ipoeServerService.deleteInterface("eth1"), { message: "x", status: 200, details: { detail: "x" } });
      assert.deepEqual(posts, ["/vyos/ipoe-server/batch"]);
    } finally {
      apiClient.post = original;
    }
  });

  it("returns a landed commit without a cache refresh, and posts nothing for an untouched save", async () => {
    const posts: string[] = [];
    const original = apiClient.post;
    apiClient.post = (async (url: string) => {
      posts.push(url);
      return { success: true };
    }) as typeof apiClient.post;
    try {
      const result = await ipoeServerService.deleteIPPool("p1");
      assert.equal(result.success, true);
      assert.deepEqual(posts, ["/vyos/ipoe-server/batch"]);
      const current = config({ description: "lab" });
      await ipoeServerService.updateGeneralSettings(current, generalDraft(current), true);
      assert.equal(posts.length, 1);
    } finally {
      apiClient.post = original;
    }
  });
});

describe("MAC format and IPv6 pool mask and delegation ranges", () => {
  it("rejects a MAC the lab mac-address validator refuses, which also keeps a bar out of the batch value", () => {
    const mac = (value: string): IPoEAuthMacDraft => ({
      interface: "eth1", mac: value, ip_address: "", vlan: "", rate_download: "", rate_upload: "",
    });
    assert.equal(authMacProblem(null, mac(" 00:11:22:AA:bb:cc "), RANGES, []), null);
    assert.deepEqual(authMacProblem(null, mac("00:11:22:33:44"), RANGES, []), { problem: "macInvalid", params: { mac: "00:11:22:33:44" } });
    assert.equal(authMacProblem(null, mac("00-11-22-33-44-55"), RANGES, [])?.problem, "macInvalid");
    assert.equal(authMacProblem(null, mac("00:11:22:33:44:5g"), RANGES, [])?.problem, "macInvalid");
    assert.equal(authMacProblem(null, mac("00:11:22:33:44:55|10"), RANGES, [])?.problem, "macInvalid");
  });

  it("range-checks every prefix mask and delegation length and names the row", () => {
    const pool = (
      prefixes: Array<{ prefix: string; mask: string }>,
      delegates: Array<{ prefix: string; delegation_prefix: string }> = [],
    ) => ({ name: "v6", prefixes, delegates });
    const prefix = "2001:db8::/48";
    const delegate = "2001:db8:1::/48";
    assert.equal(ipv6PoolProblem(null, pool([{ prefix, mask: "48" }, { prefix: "2001:db8:2::/48", mask: "128" }]), RANGES, []), null);
    assert.equal(ipv6PoolProblem(null, pool([{ prefix, mask: "" }], [{ prefix: delegate, delegation_prefix: "32" }]), RANGES, []), null);
    assert.equal(ipv6PoolProblem(null, pool([{ prefix, mask: "64" }], [{ prefix: delegate, delegation_prefix: " 64 " }]), RANGES, []), null);
    const mask = { problem: "maskRange", params: { min: 48, max: 128, prefix } };
    assert.deepEqual(ipv6PoolProblem(null, pool([{ prefix, mask: "47" }]), RANGES, []), mask);
    assert.deepEqual(ipv6PoolProblem(null, pool([{ prefix, mask: "129" }]), RANGES, []), mask);
    assert.deepEqual(ipv6PoolProblem(null, pool([{ prefix, mask: "sixty" }]), RANGES, []), mask);
    assert.deepEqual(ipv6PoolProblem(null, pool([{ prefix, mask: "64|1" }]), RANGES, []), mask);
    const length = { problem: "delegationPrefixRange", params: { min: 32, max: 64, prefix: delegate } };
    const withDelegate = (value: string) =>
      ipv6PoolProblem(null, pool([{ prefix, mask: "64" }], [{ prefix: delegate, delegation_prefix: value }]), RANGES, []);
    assert.deepEqual(withDelegate("31"), length);
    assert.deepEqual(withDelegate("65"), length);
    assert.deepEqual(withDelegate("x"), length);
    assert.deepEqual(withDelegate("64|1"), length);
  });
});

describe("the served bounds", () => {
  it("decide every numeric check", () => {
    const only = { min: 7, max: 8 };
    const general = (patch: Partial<IPoEGeneralDraft>, ranges: IPoERanges) =>
      generalProblem(config(), generalDraft(config(), patch), ranges, KEYWORDS);
    assert.equal(general({ max_concurrent_sessions: "9" }, RANGES), null);
    assert.deepEqual(general({ max_concurrent_sessions: "9" }, { ...RANGES, max_concurrent_sessions: only }),
      { problem: "maxSessionsRange", params: only });
    assert.deepEqual(general({ thread_count: "9" }, { ...RANGES, thread_count: only })?.params, { keywords: "all, half", ...only });
    assert.deepEqual(general({ idle_timeout: "9" }, { ...RANGES, idle_timeout: only }), { problem: "idleTimeoutRange", params: only });
    assert.equal(invalidVlan(["7-8"], only), null);
    assert.equal(invalidVlan(["7-9"], only), "7-9");
  });
});
