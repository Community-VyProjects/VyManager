import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  addressRangeDraftFromConfig,
  addressRangeOps,
  addressRangeProblem,
  deleteAddressRangeOps,
  deleteNetworkProblem,
  deletePrefixDelegationOps,
  deleteSubnetProblem,
  globalDraftFromConfig,
  globalOps,
  globalProblem,
  networkCreateDraft,
  optionListEdit,
  optionDraftEdit,
  optionValueEdit,
  networkCreateOps,
  networkCreateProblem,
  networkDisableOps,
  networkDraftFromConfig,
  networkOps,
  networkProblem,
  nextSubnetId,
  prefixDelegationDraftFromConfig,
  prefixDelegationOps,
  prefixDelegationProblem,
  removeServerOps,
  serverDisableOps,
  serverDisableProblem,
  staticMappingDraftFromConfig,
  staticMappingOps,
  staticMappingProblem,
  subnetDraftFromConfig,
  subnetOps,
  subnetProblem,
} from "./dhcpv6-server-save-ops";
import {
  dhcpv6ServerService,
  type BatchOperation,
  type DHCPv6AddressRange,
  type DHCPv6FeatureKey,
  type DHCPv6Options,
  type DHCPv6PrefixDelegation,
  type DHCPv6ServerCapabilities,
  type DHCPv6ServerConfig,
  type DHCPv6SharedNetwork,
  type DHCPv6StaticMapping,
  type DHCPv6Subnet,
} from "./dhcpv6-server";
import { apiClient } from "./client";

const ALL_OPTIONS = [
  "captive-portal",
  "capwap-controller",
  "domain-search",
  "info-refresh-time",
  "name-server",
  "nis-domain",
  "nisplus-domain",
  "nis-server",
  "nisplus-server",
  "sip-server",
  "sntp-server",
  "time-zone",
  "vendor-option cisco tftp-server",
];
const MULTI = [
  "domain-search",
  "name-server",
  "nis-server",
  "nisplus-server",
  "sip-server",
  "sntp-server",
  "vendor-option cisco tftp-server",
];
const V15_KEYS: DHCPv6FeatureKey[] = [
  "listen_interface",
  "log_level",
  "disable_route_autoinstall",
  "shared_network_interface",
  "subnet_interface",
  "subnet_id",
  "address_ranges_named",
  "prefix_delegation_v15",
  "static_mapping_mac",
  "static_mapping_multi_ipv6",
];
const V14_KEYS: DHCPv6FeatureKey[] = ["address_ranges_classic", "prefix_delegation_v14"];

function caps(v15: boolean): DHCPv6ServerCapabilities {
  const keys = [...V15_KEYS, ...V14_KEYS];
  const features = Object.fromEntries(
    keys.map((k) => [k, { supported: v15 ? V15_KEYS.includes(k) : V14_KEYS.includes(k), description: "" }]),
  ) as DHCPv6ServerCapabilities["features"];
  return {
    version: v15 ? "1.5" : "1.4",
    features,
    options: v15
      ? { shared_network: ALL_OPTIONS, subnet: ALL_OPTIONS, range: ALL_OPTIONS, static_mapping: ALL_OPTIONS }
      : {
          shared_network: ["domain-search", "info-refresh-time", "name-server"],
          subnet: [
            "domain-search",
            "name-server",
            "nis-domain",
            "nisplus-domain",
            "nis-server",
            "nisplus-server",
            "sip-server",
            "sntp-server",
            "vendor-option cisco tftp-server",
          ],
          range: [],
          static_mapping: [],
        },
    multi_options: MULTI,
    values: { log_level: v15 ? ["fatal", "error", "warn", "info", "debug"] : [] },
    ranges: {
      preference: { min: 0, max: 255 },
      lease_time: { min: 1, max: 4294967295 },
      info_refresh_time: { min: 1, max: 4294967295 },
      ...(v15
        ? {
            subnet_id: { min: 1, max: 4294967294 },
            pd_delegated_length: { min: 32, max: 96 },
            pd_prefix_length: { min: 32, max: 64 },
            pd_excluded_prefix_length: { min: 33, max: 128 },
          }
        : { pd_start_prefix_length: { min: 32, max: 64 } }),
    },
    patterns: { static_mapping_name: v15 ? "[A-Za-z0-9][-.A-Za-z0-9]*" : "[-_a-zA-Z0-9.]+" },
  };
}

const V14 = caps(false);
const V15 = caps(true);

/** A device with neither range nor prefix-delegation shape. */
function withoutShapes(base: DHCPv6ServerCapabilities): DHCPv6ServerCapabilities {
  const off = { supported: false, description: "" };
  return {
    ...base,
    features: {
      ...base.features,
      address_ranges_named: off,
      address_ranges_classic: off,
      prefix_delegation_v15: off,
      prefix_delegation_v14: off,
    },
  };
}

function emptyOptions(): DHCPv6Options {
  return {
    name_servers: [],
    domain_search: [],
    info_refresh_time: null,
    capwap_controller: null,
    captive_portal: null,
    time_zone: null,
    nis_domain: null,
    nisplus_domain: null,
    nis_servers: [],
    nisplus_servers: [],
    sip_servers: [],
    sntp_servers: [],
    cisco_tftp_servers: [],
  };
}

function fullOptions(): DHCPv6Options {
  return {
    name_servers: ["2001:db8::53"],
    domain_search: ["example.com"],
    info_refresh_time: 3600,
    capwap_controller: "2001:db8::5",
    captive_portal: "https://portal.example.com/a,b",
    time_zone: "Europe/Berlin",
    nis_domain: "nis",
    nisplus_domain: "nisplus",
    nis_servers: ["2001:db8::6"],
    nisplus_servers: ["2001:db8::7"],
    sip_servers: ["sip.example.com"],
    sntp_servers: ["2001:db8::8"],
    cisco_tftp_servers: ["2001:db8::9"],
  };
}

function subnet(cidr: string, patch: Partial<DHCPv6Subnet> = {}): DHCPv6Subnet {
  return {
    subnet: cidr,
    subnet_id: null,
    interface: null,
    lease_default: null,
    lease_minimum: null,
    lease_maximum: null,
    options: emptyOptions(),
    address_ranges: [],
    prefix_delegations: [],
    static_mappings: [],
    ...patch,
  };
}

function network(name: string, subnets: DHCPv6Subnet[], patch: Partial<DHCPv6SharedNetwork> = {}): DHCPv6SharedNetwork {
  return { name, description: null, disabled: false, interface: null, options: emptyOptions(), subnets, ...patch };
}

function config(networks: DHCPv6SharedNetwork[], patch: Partial<DHCPv6ServerConfig> = {}): DHCPv6ServerConfig {
  return {
    configured: true,
    disabled: false,
    disable_route_autoinstall: false,
    preference: null,
    log_level: null,
    global_name_servers: [],
    listen_interfaces: [],
    shared_networks: networks,
    total_subnets: networks.reduce((n, net) => n + net.subnets.length, 0),
    total_static_mappings: 0,
    ...patch,
  };
}

const names = (ops: BatchOperation[]) => ops.map((op) => op.op);

describe("server", () => {
  it("removes and toggles the server", () => {
    assert.deepEqual(removeServerOps(), [{ op: "delete_dhcpv6_server" }]);
    const cfg = config([network("LAN", [subnet("2001:db8::/64", { subnet_id: 1 })])]);
    assert.deepEqual(serverDisableOps(cfg, true), [{ op: "set_disable" }]);
    assert.deepEqual(serverDisableOps({ ...cfg, disabled: true }, false), [{ op: "delete_disable" }]);
    assert.deepEqual(serverDisableOps(cfg, false), []);
  });

  it("enabling checks the stored config (1.5 subnet-id, a subnet per network)", () => {
    const missingId = config([network("LAN", [subnet("2001:db8::/64")])], { disabled: true });
    assert.equal(serverDisableProblem(missingId, false, V15)?.problem, "subnetIdMissing");
    assert.equal(serverDisableProblem(missingId, false, V14), null);
    assert.equal(serverDisableProblem(missingId, true, V15), null);
    const bare = config([network("LAN", [])], { disabled: true });
    assert.equal(serverDisableProblem(bare, false, V14)?.problem, "networkNeedsSubnet");
    const none = config([], { disabled: true });
    assert.equal(serverDisableProblem(none, false, V14)?.problem, "networkRequired");
    const dup = config(
      [network("A", [subnet("2001:db8:1::/64", { subnet_id: 4 })]), network("B", [subnet("2001:db8:2::/64", { subnet_id: 4 })])],
      { disabled: true },
    );
    assert.equal(serverDisableProblem(dup, false, V15)?.problem, "subnetIdUsed");
  });

  it("enabling rechecks the rules the modals skip while disabled", () => {
    const off = (sub: DHCPv6Subnet, more: DHCPv6Subnet[] = []) =>
      config([network("A", [sub]), ...(more.length ? [network("B", more)] : [])], { disabled: true });
    const ok = subnet("2001:db8:1::/64", { subnet_id: 1 });
    assert.equal(serverDisableProblem(off(ok), false, V15), null);

    const twice = off(ok, [subnet("2001:DB8:1::/64", { subnet_id: 2 })]);
    assert.equal(serverDisableProblem(twice, false, V15)?.problem, "exists");
    assert.equal(serverDisableProblem(twice, false, V14)?.problem, "exists");

    const range = (patch: Partial<DHCPv6AddressRange>): DHCPv6AddressRange => ({
      range_id: "r", start: null, stop: null, prefix: null, temporary: false, options: emptyOptions(), ...patch,
    });
    const withRange = (r: DHCPv6AddressRange) => off({ ...ok, address_ranges: [r] });
    assert.equal(serverDisableProblem(withRange(range({ start: "2001:db8:1::1" })), false, V15)?.problem, "startNeedsStop");
    assert.equal(serverDisableProblem(withRange(range({ stop: "2001:db8:1::1" })), false, V15)?.problem, "stopNeedsStart");
    assert.equal(serverDisableProblem(withRange(range({ stop: "2001:db8:1::1", prefix: "2001:db8:1::/80" })), false, V15), null);
    assert.equal(serverDisableProblem(withRange(range({})), false, V15)?.problem, "rangeEmpty");
    assert.equal(serverDisableProblem(withRange(range({ prefix: "2001:db8:1::/80" })), false, V15), null);

    const pd: DHCPv6PrefixDelegation = {
      prefix: "2001:db8:100::", delegated_length: 64, prefix_length: 48,
      excluded_prefix: "2001:db8:100::", excluded_prefix_length: null, start: null, stop: null,
    };
    const withPd = off({ ...ok, prefix_delegations: [pd] });
    assert.equal(serverDisableProblem(withPd, false, V15)?.problem, "excludedPair");
    const pdOk = off({ ...ok, prefix_delegations: [{ ...pd, excluded_prefix_length: 72 }] });
    assert.equal(serverDisableProblem(pdOk, false, V15), null);

    const mapping = (patch: Partial<DHCPv6StaticMapping>): DHCPv6StaticMapping => ({
      name: "h", disabled: false, duid: null, mac: "00:11:22:33:44:55",
      ipv6_addresses: ["2001:db8:1::5"], ipv6_prefixes: [], options: emptyOptions(), ...patch,
    });
    const withMapping = (m: DHCPv6StaticMapping) => off({ ...ok, static_mappings: [m] });
    assert.equal(serverDisableProblem(withMapping(mapping({})), false, V15), null);
    const both = serverDisableProblem(withMapping(mapping({ duid: "00:01" })), false, V15);
    assert.equal(both?.problem, "mappingIdentity");
    assert.equal(both?.where, "2001:db8:1::/64 h");
    const twoTftp = off({ ...ok, options: { ...emptyOptions(), cisco_tftp_servers: ["a", "b"] } });
    assert.equal(serverDisableProblem(twoTftp, false, V15), null);
    const lengthOnly = off({ ...ok, prefix_delegations: [{ ...pd, excluded_prefix: null, excluded_prefix_length: 72 }] });
    assert.equal(serverDisableProblem(lengthOnly, false, V15), null);
    const tftp = off({ ...ok, options: { ...emptyOptions(), cisco_tftp_servers: ["a", "b", "c"] } });
    assert.equal(serverDisableProblem(tftp, false, V15)?.where, "2001:db8:1::/64");
    assert.equal(serverDisableProblem(withRange(range({})), false, V15)?.where, "2001:db8:1::/64 r");
    assert.equal(serverDisableProblem(withPd, false, V15)?.where, "2001:db8:1::/64 2001:db8:100::");
    const bare = serverDisableProblem(withMapping(mapping({ ipv6_addresses: [] })), false, V15);
    assert.equal(bare?.where, "2001:db8:1::/64 h");
    assert.equal(serverDisableProblem(withMapping(mapping({ mac: null })), false, V15)?.problem, "mappingIdentity");
    assert.equal(serverDisableProblem(withMapping(mapping({ ipv6_addresses: [] })), false, V15)?.problem, "addressRequired");
    // 1.4 has no such rules: an identifier-only mapping and a bare 1.4 entry commit.
    const v14 = { ...ok, subnet_id: null, static_mappings: [mapping({ mac: null, duid: "00:01", ipv6_addresses: [] })] };
    assert.equal(serverDisableProblem(off(v14), false, V14), null);
  });
});

describe("global settings", () => {
  const stored = config([network("LAN", [subnet("2001:db8::/64", { subnet_id: 1 })])], {
    preference: 5,
    global_name_servers: ["2001:db8::1", "2001:db8::2"],
    listen_interfaces: ["eth0"],
    log_level: "info",
    disable_route_autoinstall: true,
  });

  it("emits nothing for an untouched form", () => {
    assert.deepEqual(globalOps(stored, globalDraftFromConfig(stored), V15), []);
  });

  it("ignores a typed name server that is a listed one in another spelling", () => {
    const draft = { ...globalDraftFromConfig(stored), nameServerDraft: " 2001:DB8:0::2 " };
    assert.deepEqual(globalOps(stored, draft, V15), []);
    assert.equal(globalProblem(stored, draft, V15), null);
  });

  it("diffs every leaf on 1.5 and clears each with its delete", () => {
    const draft = {
      ...globalDraftFromConfig(stored),
      preference: "",
      nameServers: ["2001:DB8::1"],
      nameServerDraft: " 2001:db8::3 ",
      listenInterfaces: ["eth1"],
      logLevel: "",
      disableRouteAutoinstall: false,
    };
    assert.deepEqual(globalOps(stored, draft, V15), [
      { op: "delete_preference" },
      { op: "delete_global_name_server", value: "2001:db8::2" },
      { op: "set_global_name_server", value: "2001:db8::3" },
      { op: "delete_listen_interface", value: "eth0" },
      { op: "set_listen_interface", value: "eth1" },
      { op: "delete_log_level" },
      { op: "delete_disable_route_autoinstall" },
    ]);
  });

  it("sets from empty and skips 1.5 leaves on 1.4", () => {
    const empty = config([network("LAN", [subnet("2001:db8::/64")])]);
    const draft = {
      ...globalDraftFromConfig(empty),
      preference: "007",
      nameServers: ["2001:db8::1"],
      listenInterfaces: ["eth0"],
      logLevel: "debug",
      disableRouteAutoinstall: true,
    };
    assert.deepEqual(names(globalOps(empty, draft, V15)), [
      "set_preference",
      "set_global_name_server",
      "set_listen_interface",
      "set_log_level",
      "set_disable_route_autoinstall",
    ]);
    assert.deepEqual(globalOps(empty, draft, V14), [
      { op: "set_preference", value: "7" },
      { op: "set_global_name_server", value: "2001:db8::1" },
    ]);
  });

  it("rejects bad numbers instead of deleting, and a server without a network", () => {
    const draft = { ...globalDraftFromConfig(stored), preference: "64e" };
    assert.equal(globalProblem(stored, draft, V15)?.problem, "range");
    assert.deepEqual(globalProblem(stored, draft, V15)?.params, { min: 0, max: 255 });
    const bare = config([], { configured: false });
    assert.equal(globalProblem(bare, { ...globalDraftFromConfig(bare), preference: "1" }, V15)?.problem, "networkRequired");
    assert.equal(globalProblem(bare, globalDraftFromConfig(bare), V15), null);
  });
});

describe("shared networks", () => {
  it("creates a network with its first subnet in one batch", () => {
    const cfg = config([], { configured: false });
    const draft = networkCreateDraft(V15);
    draft.name = " LAN ";
    draft.description = "office";
    draft.interface = "eth1";
    draft.options.lists["name-server"] = ["2001:db8::53"];
    draft.subnet.subnet = "2001:db8::/64";
    draft.subnet.subnetId = nextSubnetId(cfg);
    draft.subnet.interface = "eth1";
    assert.equal(networkCreateProblem(cfg, draft, V15), null);
    // An option value typed in another spelling of a listed one is not a second value.
    draft.options.drafts["name-server"] = "2001:DB8:0::53";
    assert.equal(networkCreateProblem(cfg, draft, V15), null);
    assert.deepEqual(networkCreateOps(cfg, draft, V15), [
      { op: "set_shared_network", value: "LAN" },
      { op: "set_network_description", value: "LAN,office" },
      { op: "set_network_interface", value: "LAN,eth1" },
      { op: "set_network_name_server", value: "LAN,2001:db8::53" },
      { op: "set_subnet", value: "LAN,2001:db8::/64" },
      { op: "set_subnet_interface", value: "LAN,2001:db8::/64,eth1" },
      { op: "set_subnet_id", value: "LAN,2001:db8::/64,1" },
    ]);
  });

  it("checks the first subnet of a new network against every network", () => {
    const cfg = config([
      network("A", [subnet("2001:db8:1::/64", { subnet_id: 1 })]),
      network("B", [subnet("2001:db8:2::/64", { subnet_id: 2 })]),
    ]);
    const draft = networkCreateDraft(V15);
    draft.name = "C";
    draft.subnet = { ...draft.subnet, subnet: "2001:db8:2:0::/64", subnetId: "3" };
    assert.equal(networkCreateProblem(cfg, draft, V15)?.problem, "exists");
    draft.subnet = { ...draft.subnet, subnet: "2001:db8:3::/64" };
    assert.equal(networkCreateProblem(cfg, draft, V15), null);
  });

  it("checks names, commas, existing networks and the first subnet", () => {
    const cfg = config([network("LAN", [subnet("2001:db8::/64", { subnet_id: 1 })])]);
    const draft = networkCreateDraft(V15);
    draft.subnet.subnet = "2001:db8:1::/64";
    draft.subnet.subnetId = "2";
    assert.equal(networkCreateProblem(cfg, { ...draft, name: "" }, V15)?.problem, "required");
    assert.equal(networkCreateProblem(cfg, { ...draft, name: "a,b" }, V15)?.problem, "comma");
    assert.equal(networkCreateProblem(cfg, { ...draft, name: "bad name" }, V15)?.problem, "invalidName");
    assert.equal(networkCreateProblem(cfg, { ...draft, name: "LAN" }, V15)?.problem, "exists");
    assert.equal(networkCreateProblem(cfg, { ...draft, name: "lan" }, V15), null);
    const noId = { ...draft, name: "WAN", subnet: { ...draft.subnet, subnetId: "" } };
    assert.equal(networkCreateProblem(cfg, noId, V15)?.problem, "required");
    assert.equal(networkCreateProblem(cfg, noId, V14), null);
    const usedId = { ...draft, name: "WAN", subnet: { ...draft.subnet, subnetId: "1" } };
    assert.equal(networkCreateProblem(cfg, usedId, V15)?.problem, "subnetIdUsed");
  });

  it("edits only changed leaves; a cleared interface deletes without a value", () => {
    const stored = network("LAN", [subnet("2001:db8::/64")], {
      description: "office",
      interface: "eth1",
      options: fullOptions(),
    });
    assert.deepEqual(networkOps(stored, networkDraftFromConfig(stored, V15), V15), []);
    const draft = { ...networkDraftFromConfig(stored, V15), description: "", interface: "" };
    assert.deepEqual(networkOps(stored, draft, V15), [
      { op: "delete_network_description", value: "LAN" },
      { op: "delete_network_interface", value: "LAN" },
    ]);
    const changed = { ...networkDraftFromConfig(stored, V15), interface: "eth2" };
    assert.deepEqual(networkOps(stored, changed, V15), [{ op: "set_network_interface", value: "LAN,eth2" }]);
  });

  it("checks the description and toggles the network", () => {
    const stored = network("LAN", []);
    assert.equal(networkProblem({ ...networkDraftFromConfig(stored, V14), description: "a\nb" }, V14)?.problem, "descriptionMultiline");
    assert.equal(
      networkProblem({ ...networkDraftFromConfig(stored, V14), description: "x".repeat(256) }, V14)?.problem,
      "descriptionTooLong",
    );
    // The device counts UTF-8 bytes: 255 fit, 256 do not.
    const described = (description: string) => networkProblem({ ...networkDraftFromConfig(stored, V14), description }, V14);
    assert.equal(described("x".repeat(255)), null);
    assert.equal(described("中".repeat(85)), null);
    assert.equal(described("中".repeat(86))?.problem, "descriptionTooLong");
    assert.deepEqual(described("中".repeat(86))?.params, { max: 255 });
    assert.equal(described("it's")?.problem, "descriptionQuote");
    assert.deepEqual(described("it's")?.params, { character: "'" });
    assert.deepEqual(networkDisableOps(stored, true), [{ op: "set_network_disable", value: "LAN" }]);
    assert.deepEqual(networkDisableOps({ ...stored, disabled: true }, false), [
      { op: "delete_network_disable", value: "LAN" },
    ]);
  });

  it("keeps the 1.5-only interface and subnet-id ops off 1.4", () => {
    const stored = subnet("2001:db8::/64");
    const net = network("LAN", [stored]);
    const cfg = config([net]);
    const gated = ["set_network_interface", "set_subnet_interface", "set_subnet_id"];
    const none = (ops: BatchOperation[]) => assert.deepEqual(names(ops).filter((op) => gated.includes(op)), []);
    none(networkOps(net, { ...networkDraftFromConfig(net, V14), interface: "eth1" }, V14));
    none(subnetOps(cfg, "LAN", stored, { ...subnetDraftFromConfig(stored, V14), interface: "eth1", subnetId: "5" }, V14));
    const create = networkCreateDraft(V14);
    create.name = "WAN";
    create.interface = "eth1";
    create.subnet = { ...create.subnet, subnet: "2001:db8:1::/64", interface: "eth1", subnetId: "5" };
    const created = networkCreateOps(cfg, create, V14);
    assert.deepEqual(names(created), ["set_shared_network", "set_subnet"]);
    // The same drafts do emit them on 1.5.
    assert.deepEqual(
      names(subnetOps(cfg, "LAN", stored, { ...subnetDraftFromConfig(stored, V15), interface: "eth1", subnetId: "5" }, V15)),
      ["set_subnet_interface", "set_subnet_id"],
    );
  });

  it("refuses to delete the last network of a running server", () => {
    const one = config([network("LAN", [subnet("2001:db8::/64")])]);
    assert.equal(deleteNetworkProblem(one, "LAN")?.problem, "lastNetwork");
    assert.equal(deleteNetworkProblem({ ...one, disabled: true }, "LAN"), null);
    const two = config([network("LAN", []), network("WAN", [])]);
    assert.equal(deleteNetworkProblem(two, "LAN"), null);
  });
});

describe("options", () => {
  it("emits the options of each 1.5 scope with that scope's prefix", () => {
    const bareNet = network("LAN", []);
    const netOps = networkOps(bareNet, networkDraftFromConfig({ ...bareNet, options: fullOptions() }, V15), V15);
    assert.ok(netOps.length > 0 && netOps.every((op) => op.op.startsWith("set_network_")));
    const r1: DHCPv6AddressRange = {
      range_id: "r1", start: null, stop: null, prefix: "2001:db8::/80", temporary: false, options: emptyOptions(),
    };
    const rangeOps = addressRangeOps(
      "LAN",
      r1,
      addressRangeDraftFromConfig("2001:db8::/64", { ...r1, options: fullOptions() }, V15),
      V15,
    );
    assert.ok(rangeOps.length > 0 && rangeOps.every((op) => op.op.startsWith("set_subnet_range_")));
    const h1: DHCPv6StaticMapping = {
      name: "h1", disabled: false, duid: null, mac: "00:11:22:33:44:55",
      ipv6_addresses: ["2001:db8::5"], ipv6_prefixes: [], options: emptyOptions(),
    };
    const mapOps = staticMappingOps(
      "LAN",
      h1,
      staticMappingDraftFromConfig("2001:db8::/64", { ...h1, options: fullOptions() }, V15),
      V15,
    );
    assert.ok(mapOps.length > 0 && mapOps.every((op) => op.op.startsWith("set_static_mapping_")));
  });

  it("emits every option of a 1.5 subnet", () => {
    const stored = subnet("2001:db8::/64", { subnet_id: 1, options: emptyOptions() });
    const net = network("LAN", [stored]);
    const cfg = config([net]);
    const draft = subnetDraftFromConfig({ ...stored, options: fullOptions() }, V15);
    const ops = subnetOps(cfg, "LAN", stored, draft, V15);
    assert.equal(ops.length, 13);
    assert.ok(ops.every((op) => op.op.startsWith("set_subnet_")));
    assert.ok(ops.some((op) => op.op === "set_subnet_captive_portal" && op.value === "LAN,2001:db8::/64,https://portal.example.com/a,b"));
    assert.ok(ops.some((op) => op.op === "set_subnet_cisco_tftp_server"));
    const cleared = subnetOps(cfg, "LAN", { ...stored, options: fullOptions() }, subnetDraftFromConfig(stored, V15), V15);
    assert.equal(cleared.length, 13);
    assert.ok(cleared.some((op) => op.op === "delete_subnet_time_zone" && op.value === "LAN,2001:db8::/64"));
    assert.ok(cleared.some((op) => op.op === "delete_subnet_name_server" && op.value === "LAN,2001:db8::/64,2001:db8::53"));
  });

  it("only edits the options a 1.4 scope has", () => {
    const stored = network("LAN", [], { options: fullOptions() });
    const draft = networkDraftFromConfig(network("LAN", []), V14);
    assert.deepEqual(names(networkOps(stored, draft, V14)).sort(), [
      "delete_network_domain_search",
      "delete_network_info_refresh_time",
      "delete_network_name_server",
    ]);
  });

  it("rejects a bad refresh time, a bad NIS domain and a third TFTP server", () => {
    const stored = subnet("2001:db8::/64", { subnet_id: 1 });
    const cfg = config([network("LAN", [stored])]);
    const draft = subnetDraftFromConfig(stored, V15);
    draft.options.values["info-refresh-time"] = "1h";
    assert.equal(subnetProblem(cfg, cfg.shared_networks[0], stored, draft, V15)?.problem, "range");
    assert.equal(subnetProblem(cfg, cfg.shared_networks[0], stored, draft, V15)?.tab, "options");
    const nis = subnetDraftFromConfig(stored, V15);
    nis.options.values["nis-domain"] = "bad domain";
    assert.equal(subnetProblem(cfg, cfg.shared_networks[0], stored, nis, V15)?.problem, "invalidName");
    const tftp = subnetDraftFromConfig(stored, V14);
    tftp.options.lists["vendor-option cisco tftp-server"] = ["2001:db8::1", "2001:db8::2"];
    tftp.options.drafts["vendor-option cisco tftp-server"] = "2001:db8::3";
    assert.equal(subnetProblem(cfg, cfg.shared_networks[0], stored, tftp, V14)?.problem, "tftpMax");
    const two = subnetDraftFromConfig(stored, V14);
    two.options.lists["vendor-option cisco tftp-server"] = ["2001:db8::1", "2001:db8::2"];
    assert.equal(subnetProblem(cfg, cfg.shared_networks[0], stored, two, V14), null);
  });

  it("deletes one Cisco TFTP server by value and a subnet's last one with its container", () => {
    const leaf = "vendor-option cisco tftp-server";
    const options = { ...emptyOptions(), cisco_tftp_servers: ["2001:db8::1", "2001:db8::2"] };
    const net = network("LAN", [subnet("2001:db8::/64", { subnet_id: 1, options })]);
    for (const capabilities of [V14, V15]) {
      const save = (left: string[]) => {
        const draft = subnetDraftFromConfig(net.subnets[0], capabilities);
        draft.options.lists[leaf] = left;
        return subnetOps(config([net]), "LAN", net.subnets[0], draft, capabilities);
      };
      assert.deepEqual(save(["2001:db8::1"]), [
        { op: "delete_subnet_cisco_tftp_server", value: "LAN,2001:db8::/64,2001:db8::2" },
      ]);
      assert.deepEqual(save([]), [{ op: "delete_subnet_vendor_option", value: "LAN,2001:db8::/64" }]);
    }
  });
});

describe("subnets", () => {
  const stored = subnet("2001:db8::/64", {
    subnet_id: 1,
    interface: "eth1",
    lease_default: 600,
    lease_minimum: 60,
    lease_maximum: 6000,
  });
  const net = network("LAN", [stored, subnet("2001:db8:1::/64", { subnet_id: 2 })]);
  const cfg = config([net]);

  it("edits and clears leaves; the subnet-id delete only goes out while disabled", () => {
    const draft = {
      ...subnetDraftFromConfig(stored, V15),
      subnetId: "",
      interface: "",
      leaseDefault: "",
      leaseMinimum: "61",
      leaseMaximum: "",
    };
    assert.deepEqual(subnetOps(cfg, "LAN", stored, draft, V15), [
      { op: "delete_subnet_interface", value: "LAN,2001:db8::/64" },
      { op: "delete_subnet_lease_default", value: "LAN,2001:db8::/64" },
      { op: "set_subnet_lease_minimum", value: "LAN,2001:db8::/64,61" },
      { op: "delete_subnet_lease_maximum", value: "LAN,2001:db8::/64" },
    ]);
    assert.equal(subnetProblem(cfg, net, stored, draft, V15)?.problem, "required");
    const disabled = { ...cfg, disabled: true };
    assert.equal(subnetProblem(disabled, net, stored, draft, V15), null);
    assert.equal(subnetOps(disabled, "LAN", stored, draft, V15)[1].op, "delete_subnet_id");
  });

  it("rejects an existing subnet, a used id and bad lease text", () => {
    const add = { ...subnetDraftFromConfig(null, V15), subnet: "2001:DB8::/64", subnetId: "3" };
    assert.equal(subnetProblem(cfg, net, null, add, V15)?.problem, "exists");
    const used = { ...subnetDraftFromConfig(null, V15), subnet: "2001:db8:5::/64", subnetId: "2" };
    assert.equal(subnetProblem(cfg, net, null, used, V15)?.problem, "subnetIdUsed");
    assert.equal(subnetProblem({ ...cfg, disabled: true }, net, null, used, V15), null);
    const own = { ...subnetDraftFromConfig(stored, V15) };
    assert.equal(subnetProblem(cfg, net, stored, own, V15), null);
    const bad = { ...subnetDraftFromConfig(stored, V15), leaseDefault: "1.5" };
    assert.equal(subnetProblem(cfg, net, stored, bad, V15)?.problem, "range");
    assert.equal(nextSubnetId(cfg), "3");
  });

  it("rejects a new subnet another shared network holds", () => {
    const other = network("WAN", [subnet("2001:db8:9::/64", { subnet_id: 9 })]);
    const two = config([net, other]);
    const add = { ...subnetDraftFromConfig(null, V15), subnet: "2001:DB8:9:0::/64", subnetId: "3" };
    const p = subnetProblem(two, net, null, add, V15);
    assert.equal(p?.problem, "exists");
    assert.equal(p?.label, "subnet");
    assert.equal(subnetProblem(two, net, null, { ...add, subnet: "2001:db8:8::/64" }, V15), null);
    assert.equal(subnetProblem({ ...two, disabled: true }, net, null, add, V14)?.problem, "exists");
  });

  it("refuses to delete the last subnet of a network while running", () => {
    const one = network("LAN", [stored]);
    assert.equal(deleteSubnetProblem(config([one]), one)?.problem, "lastSubnet");
    assert.equal(deleteSubnetProblem(config([one], { disabled: true }), one), null);
    assert.equal(deleteSubnetProblem(cfg, net), null);
  });
});

describe("address ranges", () => {
  const named: DHCPv6AddressRange = {
    range_id: "r1",
    start: "2001:db8::10",
    stop: "2001:db8::20",
    prefix: null,
    temporary: false,
    options: emptyOptions(),
  };
  const sub = subnet("2001:db8::/64", { subnet_id: 1, address_ranges: [named] });
  const cfg = config([network("LAN", [sub])]);

  it("creates, edits and deletes a 1.5 named range", () => {
    const add = { ...addressRangeDraftFromConfig("2001:db8::/64", null, V15), rangeId: "r2", prefix: "2001:db8::/80" };
    add.options.values["time-zone"] = "UTC";
    assert.equal(addressRangeProblem(cfg, sub, null, add, V15), null);
    assert.deepEqual(addressRangeOps("LAN", null, add, V15), [
      { op: "set_subnet_range", value: "LAN,2001:db8::/64,r2" },
      { op: "set_subnet_range_prefix", value: "LAN,2001:db8::/64,r2,2001:db8::/80" },
      { op: "set_subnet_range_time_zone", value: "LAN,2001:db8::/64,r2,UTC" },
    ]);
    const edit = { ...addressRangeDraftFromConfig("2001:db8::/64", named, V15), start: "", stop: "", prefix: "2001:db8::/80" };
    assert.deepEqual(names(addressRangeOps("LAN", named, edit, V15)), [
      "delete_subnet_range_start",
      "delete_subnet_range_stop",
      "set_subnet_range_prefix",
    ]);
    const prefixed = { ...named, prefix: "2001:db8::/80" };
    const dropPrefix = { ...addressRangeDraftFromConfig("2001:db8::/64", prefixed, V15), prefix: "" };
    assert.deepEqual(names(addressRangeOps("LAN", prefixed, dropPrefix, V15)), ["delete_subnet_range_prefix"]);
    assert.deepEqual(deleteAddressRangeOps("LAN", "2001:db8::/64", named, V15), [
      { op: "delete_subnet_range", value: "LAN,2001:db8::/64,r1" },
    ]);
  });

  it("checks the 1.5 range rules while running", () => {
    const base = addressRangeDraftFromConfig("2001:db8::/64", null, V15);
    assert.equal(addressRangeProblem(cfg, sub, null, { ...base, rangeId: "r1", prefix: "2001:db8::/80" }, V15)?.problem, "exists");
    assert.equal(addressRangeProblem(cfg, sub, null, { ...base, rangeId: "a,b" }, V15)?.problem, "comma");
    assert.equal(addressRangeProblem(cfg, sub, null, { ...base, rangeId: "r2", start: "2001:db8::1" }, V15)?.problem, "startNeedsStop");
    assert.equal(addressRangeProblem(cfg, sub, null, { ...base, rangeId: "r2", stop: "2001:db8::1" }, V15)?.problem, "stopNeedsStart");
    // The lab commits a stop beside a prefix.
    assert.equal(addressRangeProblem(cfg, sub, null, { ...base, rangeId: "r2", stop: "2001:db8::1", prefix: "2001:db8::/80" }, V15), null);
    assert.equal(addressRangeProblem(cfg, sub, null, { ...base, rangeId: "r2" }, V15)?.problem, "rangeEmpty");
    assert.equal(addressRangeProblem({ ...cfg, disabled: true }, sub, null, { ...base, rangeId: "r2" }, V15), null);
    assert.equal(addressRangeProblem(cfg, null, null, { ...base, subnet: "" }, V15)?.problem, "required");
  });

  it("emits 1.4 address-range start and prefix entries", () => {
    const start: DHCPv6AddressRange = { ...named, range_id: "start_2001:db8::10" };
    const prefix: DHCPv6AddressRange = {
      range_id: "prefix_2001:db8::/80",
      start: null,
      stop: null,
      prefix: "2001:db8::/80",
      temporary: true,
      options: emptyOptions(),
    };
    const add = { ...addressRangeDraftFromConfig("2001:db8::/64", null, V14), start: "2001:db8::30", stop: "2001:db8::40" };
    assert.deepEqual(addressRangeOps("LAN", null, add, V14), [
      { op: "set_subnet_addr_range_start_stop", value: "LAN,2001:db8::/64,2001:db8::30,2001:db8::40" },
    ]);
    assert.equal(addressRangeProblem(cfg, sub, null, { ...add, stop: "" }, V14)?.problem, "required");
    const held = { ...sub, address_ranges: [prefix] };
    const again = { ...addressRangeDraftFromConfig("2001:db8::/64", null, V14), kind: "prefix" as const, prefix: "2001:db8::/80" };
    assert.equal(addressRangeProblem(cfg, held, null, again, V14)?.problem, "exists");
    const editStop = { ...addressRangeDraftFromConfig("2001:db8::/64", start, V14), stop: "2001:db8::99" };
    assert.deepEqual(names(addressRangeOps("LAN", start, editStop, V14)), ["set_subnet_addr_range_start_stop"]);
    const addPrefix = { ...addressRangeDraftFromConfig("2001:db8::/64", null, V14), kind: "prefix" as const, prefix: "2001:db8:0:0:1::/80", temporary: true };
    assert.deepEqual(names(addressRangeOps("LAN", null, addPrefix, V14)), [
      "set_subnet_addr_range_prefix",
      "set_subnet_addr_range_prefix_temporary",
    ]);
    const untemp = { ...addressRangeDraftFromConfig("2001:db8::/64", prefix, V14), temporary: false };
    assert.deepEqual(addressRangeOps("LAN", prefix, untemp, V14), [
      { op: "delete_subnet_addr_range_prefix_temporary", value: "LAN,2001:db8::/64,2001:db8::/80" },
    ]);
    assert.deepEqual(names(deleteAddressRangeOps("LAN", "2001:db8::/64", start, V14)), ["delete_subnet_addr_range_start"]);
    assert.deepEqual(names(deleteAddressRangeOps("LAN", "2001:db8::/64", prefix, V14)), ["delete_subnet_addr_range_prefix"]);
  });

  it("emits the 1.4 shape only with address_ranges_classic, and neither shape without a flag", () => {
    const none = withoutShapes(V14);
    const start: DHCPv6AddressRange = { ...named, range_id: "start_2001:db8::10" };
    const add = { ...addressRangeDraftFromConfig("2001:db8::/64", null, none), start: "2001:db8::30", stop: "" };
    assert.deepEqual(addressRangeOps("LAN", null, { ...add, stop: "2001:db8::40" }, none), []);
    assert.equal(addressRangeProblem(cfg, sub, null, add, none), null);
    assert.deepEqual(deleteAddressRangeOps("LAN", "2001:db8::/64", start, none), []);
    const named15 = withoutShapes(V15);
    assert.deepEqual(addressRangeOps("LAN", null, { ...add, rangeId: "r9", stop: "2001:db8::40" }, named15), []);
    assert.deepEqual(deleteAddressRangeOps("LAN", "2001:db8::/64", named, named15), []);
  });
});

describe("prefix delegation", () => {
  const p1: DHCPv6PrefixDelegation = {
    prefix: "2001:db8:100::",
    delegated_length: 64,
    prefix_length: 48,
    excluded_prefix: "2001:db8:100::",
    excluded_prefix_length: 72,
    start: null,
    stop: null,
  };
  const sub = subnet("2001:db8::/64", { subnet_id: 1, prefix_delegations: [p1] });
  const cfg = config([network("LAN", [sub])]);

  it("creates and edits a 1.5 prefix entry; clearing the exclusion deletes both leaves", () => {
    const add = {
      ...prefixDelegationDraftFromConfig("2001:db8::/64", null),
      prefix: "2001:db8:200::",
      delegatedLength: "64",
      prefixLength: "48",
      excludedPrefix: "2001:db8:200::",
      excludedPrefixLength: "72",
    };
    assert.equal(prefixDelegationProblem(cfg, sub, null, add, V15), null);
    assert.deepEqual(names(prefixDelegationOps("LAN", null, add, V15)), [
      "set_subnet_pd_prefix",
      "set_subnet_pd_prefix_delegated_length",
      "set_subnet_pd_prefix_length",
      "set_subnet_pd_prefix_excluded_prefix",
      "set_subnet_pd_prefix_excluded_prefix_length",
    ]);
    const clear = { ...prefixDelegationDraftFromConfig("2001:db8::/64", p1), excludedPrefix: "", excludedPrefixLength: "" };
    assert.deepEqual(prefixDelegationOps("LAN", p1, clear, V15), [
      { op: "delete_subnet_pd_prefix_excluded_prefix", value: "LAN,2001:db8::/64,2001:db8:100::" },
      { op: "delete_subnet_pd_prefix_excluded_prefix_length", value: "LAN,2001:db8::/64,2001:db8:100::" },
    ]);
    // The lab rejects an excluded prefix without its length, not the reverse, and only while running.
    const noLength = { ...clear, excludedPrefix: "2001:db8:100::" };
    assert.equal(prefixDelegationProblem(cfg, sub, p1, noLength, V15)?.problem, "excludedPair");
    assert.equal(prefixDelegationProblem({ ...cfg, disabled: true }, sub, p1, noLength, V15), null);
    assert.equal(prefixDelegationProblem(cfg, sub, p1, { ...clear, excludedPrefixLength: "72" }, V15), null);
    assert.equal(prefixDelegationProblem(cfg, sub, null, { ...add, prefix: "2001:DB8:100::" }, V15)?.problem, "exists");
    assert.equal(prefixDelegationProblem(cfg, sub, p1, { ...clear, delegatedLength: "" }, V15)?.problem, "required");
    assert.equal(prefixDelegationProblem(cfg, sub, p1, { ...clear, delegatedLength: "97" }, V15)?.problem, "range");
  });

  it("deletes the container with the last entry", () => {
    assert.deepEqual(deletePrefixDelegationOps("LAN", sub, p1), [
      { op: "delete_subnet_prefix_delegation", value: "LAN,2001:db8::/64" },
    ]);
    const p2 = { ...p1, prefix: "2001:db8:300::" };
    const two = { ...sub, prefix_delegations: [p1, p2] };
    assert.deepEqual(deletePrefixDelegationOps("LAN", two, p2), [
      { op: "delete_subnet_pd_prefix", value: "LAN,2001:db8::/64,2001:db8:300::" },
    ]);
  });

  it("emits 1.4 start entries; stop and prefix-length are only replaced", () => {
    const s1: DHCPv6PrefixDelegation = {
      prefix: null,
      delegated_length: null,
      prefix_length: 56,
      excluded_prefix: null,
      excluded_prefix_length: null,
      start: "2001:db8:1::",
      stop: "2001:db8:1:ff00::",
    };
    const sub14 = subnet("2001:db8::/64", { prefix_delegations: [s1] });
    const add = { ...prefixDelegationDraftFromConfig("2001:db8::/64", null), start: "2001:db8:2::", stop: "2001:db8:2:ff00::", prefixLength: "56" };
    assert.deepEqual(prefixDelegationOps("LAN", null, add, V14), [
      { op: "set_subnet_pd_start_stop", value: "LAN,2001:db8::/64,2001:db8:2::,2001:db8:2:ff00::" },
      { op: "set_subnet_pd_start_prefix_length", value: "LAN,2001:db8::/64,2001:db8:2::,56" },
    ]);
    assert.equal(prefixDelegationProblem(cfg, sub14, s1, { ...prefixDelegationDraftFromConfig("x", s1), prefixLength: "" }, V14)?.problem, "required");
    assert.equal(prefixDelegationProblem(cfg, sub14, null, { ...add, start: "2001:DB8:1::" }, V14)?.problem, "exists");
    const two = { ...sub14, prefix_delegations: [s1, { ...s1, start: "2001:db8:9::" }] };
    assert.deepEqual(names(deletePrefixDelegationOps("LAN", two, s1)), ["delete_subnet_pd_start"]);
  });

  it("emits the 1.4 start shape only with prefix_delegation_v14, and neither shape without a flag", () => {
    const none = withoutShapes(V14);
    const add = { ...prefixDelegationDraftFromConfig("2001:db8::/64", null), start: "2001:db8:2::", stop: "", prefixLength: "" };
    assert.deepEqual(prefixDelegationOps("LAN", null, { ...add, stop: "2001:db8:2:ff00::", prefixLength: "56" }, none), []);
    assert.equal(prefixDelegationProblem(cfg, sub, null, add, none), null);
    const v15add = { ...add, prefix: "2001:db8:200::", delegatedLength: "64", prefixLength: "48" };
    assert.deepEqual(prefixDelegationOps("LAN", null, v15add, withoutShapes(V15)), []);
  });
});

describe("static mappings", () => {
  const m15: DHCPv6StaticMapping = {
    name: "host1",
    disabled: false,
    duid: null,
    mac: "00:11:22:33:44:55",
    ipv6_addresses: ["2001:db8::100", "2001:db8::101"],
    ipv6_prefixes: [],
    options: emptyOptions(),
  };
  const sub = subnet("2001:db8::/64", { subnet_id: 1, static_mappings: [m15] });
  const cfg = config([network("LAN", [sub])]);

  it("switches identifier in one batch and edits addresses per value", () => {
    const draft = {
      ...staticMappingDraftFromConfig("2001:db8::/64", m15, V15),
      identifyBy: "duid" as const,
      duid: "00:01:00:01",
      ipv6Addresses: ["2001:db8::100"],
      ipv6Prefixes: ["2001:db8:5::/64"],
      disabled: true,
    };
    assert.equal(staticMappingProblem(cfg, sub, m15, draft, V15), null);
    assert.deepEqual(staticMappingOps("LAN", m15, draft, V15), [
      { op: "set_static_mapping_disable", value: "LAN,2001:db8::/64,host1" },
      { op: "set_static_mapping_duid", value: "LAN,2001:db8::/64,host1,00:01:00:01" },
      { op: "delete_static_mapping_mac", value: "LAN,2001:db8::/64,host1" },
      { op: "delete_static_mapping_ipv6_address_value", value: "LAN,2001:db8::/64,host1,2001:db8::101" },
      { op: "set_static_mapping_ipv6_prefix", value: "LAN,2001:db8::/64,host1,2001:db8:5::/64" },
    ]);
    const back = { ...staticMappingDraftFromConfig("2001:db8::/64", { ...m15, mac: null, duid: "00:01" }, V15), identifyBy: "mac" as const, mac: "aa:bb:cc:dd:ee:ff" };
    assert.deepEqual(names(staticMappingOps("LAN", { ...m15, mac: null, duid: "00:01" }, back, V15)), [
      "set_static_mapping_mac",
      "delete_static_mapping_duid",
    ]);
    // A stored mapping with both identifiers: an untouched choice drops the other one.
    const twoIds = { ...m15, duid: "00:01" };
    const kept = staticMappingDraftFromConfig("2001:db8::/64", twoIds, V15);
    assert.equal(staticMappingProblem(cfg, sub, twoIds, kept, V15), null);
    assert.deepEqual(names(staticMappingOps("LAN", twoIds, kept, V15)), ["delete_static_mapping_duid"]);
    const prefixed = { ...m15, ipv6_prefixes: ["2001:db8:5::/64"] };
    const dropPrefix = { ...staticMappingDraftFromConfig("2001:db8::/64", prefixed, V15), ipv6Prefixes: [] };
    assert.deepEqual(names(staticMappingOps("LAN", prefixed, dropPrefix, V15)), ["delete_static_mapping_ipv6_prefix_value"]);
  });

  it("requires one identifier and an address or prefix on 1.5 while running", () => {
    const add = { ...staticMappingDraftFromConfig("2001:db8::/64", null, V15), name: "host2" };
    const noId = staticMappingProblem(cfg, sub, null, add, V15);
    assert.equal(noId?.problem, "mappingIdentity");
    assert.equal(noId?.where, undefined);
    assert.equal(staticMappingProblem(cfg, sub, null, { ...add, mac: "aa:bb:cc:dd:ee:ff" }, V15)?.problem, "addressRequired");
    assert.equal(
      staticMappingProblem(cfg, sub, null, { ...add, mac: "aa:bb:cc:dd:ee:ff", addressDraft: "2001:db8::5" }, V15),
      null,
    );
    // A listed address or prefix typed in another spelling is not a second value, so no duplicate is raised.
    const listed = { ...add, mac: "aa:bb:cc:dd:ee:ff", ipv6Addresses: ["2001:db8::5"], ipv6Prefixes: ["2001:db8:1::/64"] };
    assert.equal(staticMappingProblem(cfg, sub, null, listed, V15), staticMappingProblem(cfg, sub, null, { ...listed, addressDraft: "2001:DB8:0::5", prefixDraft: "2001:DB8:1:0::/64" }, V15));
    assert.notEqual(staticMappingProblem(cfg, sub, null, { ...listed, addressDraft: "2001:DB8:0::5", prefixDraft: "2001:DB8:1:0::/64" }, V15)?.problem, "duplicate");
    assert.equal(staticMappingProblem({ ...cfg, disabled: true }, sub, null, add, V15), null);
    assert.equal(staticMappingProblem(cfg, sub, null, { ...add, name: "host1" }, V15)?.problem, "exists");
    assert.equal(staticMappingProblem(cfg, sub, null, { ...add, name: "Host1", mac: "a", addressDraft: "2001:db8::5" }, V15), null);
    assert.equal(staticMappingProblem(cfg, sub, null, { ...add, name: "a,b" }, V15)?.problem, "comma");
    const mapping = { ...add, mac: "aa:bb:cc:dd:ee:ff", addressDraft: "2001:db8::5" };
    mapping.options.values["captive-portal"] = "https://x/y,z";
    assert.deepEqual(names(staticMappingOps("LAN", null, mapping, V15)), [
      "set_static_mapping",
      "set_static_mapping_mac",
      "set_static_mapping_ipv6_address",
      "set_static_mapping_captive_portal",
    ]);
  });

  it("checks the mapping name against the device pattern (full match)", () => {
    const add = {
      ...staticMappingDraftFromConfig("2001:db8::/64", null, V15),
      mac: "aa:bb:cc:dd:ee:ff",
      addressDraft: "2001:db8::5",
    };
    const key = (name: string, c: DHCPv6ServerCapabilities) => {
      const p = staticMappingProblem(cfg, sub, null, { ...add, name }, c);
      return p ? [p.problem, p.label] : null;
    };
    assert.deepEqual(key("_host", V15), ["invalidName", "mappingName"]);
    assert.deepEqual(key("host_1", V15), ["invalidName", "mappingName"]);
    assert.deepEqual(key("host 1", V15), ["invalidName", "mappingName"]);
    assert.equal(key("host-1.lan", V15), null);
    const v14 = { ...add, identifyBy: "duid" as const, mac: "" };
    const key14 = (name: string) => staticMappingProblem(cfg, sub, null, { ...v14, name }, V14)?.problem ?? null;
    assert.equal(key14("_host_1"), null);
    assert.equal(key14("host 1"), "invalidName");
    assert.equal(key14("host/1"), "invalidName");
  });

  it("1.4: one address and prefix each; a clear deletes the whole leaf", () => {
    const m14: DHCPv6StaticMapping = {
      name: "h",
      disabled: false,
      duid: "00:01",
      mac: null,
      ipv6_addresses: ["2001:db8::100"],
      ipv6_prefixes: ["2001:db8:5::/64"],
      options: emptyOptions(),
    };
    const draft = { ...staticMappingDraftFromConfig("2001:db8::/64", m14, V14), duid: "", ipv6Addresses: [""], ipv6Prefixes: ["2001:db8:6::/64"] };
    assert.deepEqual(staticMappingOps("LAN", m14, draft, V14), [
      { op: "delete_static_mapping_duid", value: "LAN,2001:db8::/64,h" },
      { op: "delete_static_mapping_ipv6_address", value: "LAN,2001:db8::/64,h" },
      { op: "set_static_mapping_ipv6_prefix", value: "LAN,2001:db8::/64,h,2001:db8:6::/64" },
    ]);
    const onlyId = { ...staticMappingDraftFromConfig("2001:db8::/64", null, V14), name: "h2", duid: "00:02" };
    assert.equal(staticMappingProblem(cfg, sub, null, onlyId, V14), null);
    const clearPrefix = { ...staticMappingDraftFromConfig("2001:db8::/64", m14, V14), ipv6Prefixes: [] };
    assert.deepEqual(names(staticMappingOps("LAN", m14, clearPrefix, V14)), ["delete_static_mapping_ipv6_prefix"]);
  });
});

describe("service", () => {
  function stub(result: { success: boolean; error?: string }) {
    const posted: BatchOperation[][] = [];
    const original = apiClient.post;
    (apiClient as { post: unknown }).post = async (_url: string, body: { operations: BatchOperation[] }) => {
      posted.push(body.operations);
      return result;
    };
    return { posted, restore: () => ((apiClient as { post: unknown }).post = original) };
  }

  it("posts nothing for an empty diff", async () => {
    const { posted, restore } = stub({ success: true });
    try {
      const cfg = config([network("LAN", [subnet("2001:db8::/64")])]);
      await dhcpv6ServerService.saveGlobal(cfg, globalDraftFromConfig(cfg), V14);
      assert.deepEqual(posted, []);
    } finally {
      restore();
    }
  });

  it("throws the device error on success:false", async () => {
    const { posted, restore } = stub({ success: false, error: "None of the DHCPv6 subnets are connected" });
    try {
      await assert.rejects(dhcpv6ServerService.removeServer(), { message: "None of the DHCPv6 subnets are connected" });
      assert.deepEqual(posted, [[{ op: "delete_dhcpv6_server" }]]);
    } finally {
      restore();
    }
  });

  it("throws an empty message when the device gives no reason", async () => {
    const { restore } = stub({ success: false });
    try {
      await assert.rejects(dhcpv6ServerService.deleteNetwork("LAN"), { message: "" });
    } finally {
      restore();
    }
  });
});

describe("option editor edits", () => {
  it("keep both writes of an add: the new value and the cleared add box, in either order", () => {
    const options = { values: { "domain-search": "lan" }, lists: { "name-server": ["2001:db8::53"] }, drafts: { "name-server": "2001:db8::54" } };
    const list = optionListEdit("name-server", ["2001:db8::53", "2001:db8::54"]);
    const cleared = optionDraftEdit("name-server", "");
    const expected = { ...options, lists: { "name-server": ["2001:db8::53", "2001:db8::54"] }, drafts: { "name-server": "" } };
    assert.deepEqual(cleared(list(options)), expected);
    assert.deepEqual(list(cleared(options)), expected);
    assert.deepEqual(optionValueEdit("domain-search", "office")(expected), { ...expected, values: { "domain-search": "office" } });
    // The editor hands its parent edits, and every parent applies them to the options it holds then.
    const read = (name: string) => readFileSync(fileURLToPath(new URL(`../../components/service/dhcpv6-server/${name}.tsx`, import.meta.url)), "utf8");
    const editor = read("DHCPv6ServerOptionsEditor");
    assert.ok(editor.includes("onChange={(next) => onChange(optionListEdit(name, next))}"));
    assert.ok(editor.includes("onDraftChange={(next) => onChange(optionDraftEdit(name, next))}"));
    assert.ok(!editor.includes("...value,"));
    for (const parent of ["DHCPv6ServerSubnetModal", "DHCPv6ServerStaticMappingModal", "DHCPv6ServerAddressRangeModal", "DHCPv6ServerNetworkModal"]) {
      assert.ok(read(parent).includes("setDraft((prev) => ({ ...prev, options: edit(prev.options) }));"), parent);
      assert.ok(read(parent).includes("onChange={updateOptions}"), parent);
    }
  });
});

describe("numeric leaves are sent as plain decimals", () => {
  const stored = subnet("2001:db8::/64", { subnet_id: 10, lease_default: 600, lease_minimum: 60, lease_maximum: 6000 });
  const net = network("LAN", [stored, subnet("2001:db8:1::/64", { subnet_id: 2 })]);
  const cfg = config([net]);

  it("a typed subnet id or lease time loses its leading zeros; the stored number typed padded is no change", () => {
    const same = { ...subnetDraftFromConfig(stored, V15), subnetId: "010", leaseDefault: "0600", leaseMinimum: "060", leaseMaximum: "06000" };
    assert.equal(subnetProblem(cfg, net, stored, same, V15), null);
    assert.deepEqual(subnetOps(cfg, "LAN", stored, same, V15), []);
    const changed = { ...same, subnetId: "011", leaseDefault: "0700", leaseMinimum: "070", leaseMaximum: "07000" };
    assert.deepEqual(subnetOps(cfg, "LAN", stored, changed, V15), [
      { op: "set_subnet_id", value: "LAN,2001:db8::/64,11" },
      { op: "set_subnet_lease_default", value: "LAN,2001:db8::/64,700" },
      { op: "set_subnet_lease_minimum", value: "LAN,2001:db8::/64,70" },
      { op: "set_subnet_lease_maximum", value: "LAN,2001:db8::/64,7000" },
    ]);
    // A padded id is the id another subnet holds.
    assert.equal(subnetProblem(cfg, net, stored, { ...same, subnetId: "002" }, V15)?.problem, "subnetIdUsed");
  });

  it("a typed preference and info-refresh-time lose their leading zeros", () => {
    const loaded = config([net], { preference: 7 });
    assert.deepEqual(globalOps(loaded, { ...globalDraftFromConfig(loaded), preference: "007" }, V15), []);
    assert.deepEqual(globalOps(loaded, { ...globalDraftFromConfig(loaded), preference: "010" }, V15), [
      { op: "set_preference", value: "10" },
    ]);
    const withOption = { ...stored, options: { ...emptyOptions(), info_refresh_time: 3600 } };
    const draft = subnetDraftFromConfig(withOption, V15);
    draft.options.values["info-refresh-time"] = "03600";
    assert.deepEqual(subnetOps(cfg, "LAN", withOption, draft, V15), []);
    draft.options.values["info-refresh-time"] = "07200";
    const ops = subnetOps(cfg, "LAN", withOption, draft, V15);
    assert.equal(ops.length, 1);
    assert.equal(ops[0].value, "LAN,2001:db8::/64,7200");
  });

  it("prefix-delegation lengths lose their leading zeros", () => {
    const p1: DHCPv6PrefixDelegation = {
      prefix: "2001:db8:100::", delegated_length: 64, prefix_length: 48, excluded_prefix: "2001:db8:100::",
      excluded_prefix_length: 72, start: null, stop: null,
    };
    const loaded = prefixDelegationDraftFromConfig("2001:db8::/64", p1);
    const same = { ...loaded, delegatedLength: "064", prefixLength: "048", excludedPrefixLength: "072" };
    assert.deepEqual(prefixDelegationOps("LAN", p1, same, V15), []);
    const changed = { ...loaded, delegatedLength: "060", prefixLength: "044", excludedPrefixLength: "070" };
    assert.deepEqual(prefixDelegationOps("LAN", p1, changed, V15), [
      { op: "set_subnet_pd_prefix_delegated_length", value: "LAN,2001:db8::/64,2001:db8:100::,60" },
      { op: "set_subnet_pd_prefix_length", value: "LAN,2001:db8::/64,2001:db8:100::,44" },
      { op: "set_subnet_pd_prefix_excluded_prefix_length", value: "LAN,2001:db8::/64,2001:db8:100::,70" },
    ]);
    const s1: DHCPv6PrefixDelegation = {
      prefix: null, delegated_length: null, prefix_length: 56, excluded_prefix: null, excluded_prefix_length: null,
      start: "2001:db8:200::", stop: "2001:db8:2ff::",
    };
    const start = prefixDelegationDraftFromConfig("2001:db8::/64", s1);
    assert.deepEqual(prefixDelegationOps("LAN", s1, { ...start, prefixLength: "056" }, V14), []);
    assert.deepEqual(prefixDelegationOps("LAN", s1, { ...start, prefixLength: "060" }, V14), [
      { op: "set_subnet_pd_start_prefix_length", value: "LAN,2001:db8::/64,2001:db8:200::,60" },
    ]);
  });
});
