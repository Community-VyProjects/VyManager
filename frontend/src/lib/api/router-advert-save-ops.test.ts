import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  effectiveIntervalMax,
  emptyPending,
  interfaceDeleteGroups,
  interfaceDraft,
  interfaceProblem,
  interfaceSaveGroups,
  nat64Draft,
  nat64Problem,
  normalizeInterfaceDraft,
  othersOf,
  prefixDraft,
  prefixProblem,
  problemValues,
  routeDraft,
  routeProblem,
  routerAdvertDeleteGroups,
  interfaceWithPending,
  type InterfaceDraft,
} from "./router-advert-save-ops";
import {
  routerAdvertService,
  type RouterAdvertBatchGroup,
  type RouterAdvertCapabilities,
  type RouterAdvertInterface,
} from "./router-advert";
import { apiClient } from "./client";

const RANGES: RouterAdvertCapabilities["ranges"] = {
  default_lifetime: { min: 4, max: 9000 },
  hop_limit: { min: 0, max: 255 },
  interval_max: { min: 4, max: 1800 },
  interval_min: { min: 3, max: 1350 },
  link_mtu: { min: 1280, max: 9000 },
  reachable_time: { min: 0, max: 3600000 },
  retrans_timer: { min: 0, max: 4294967295 },
  prefix_preferred_lifetime: { min: 0, max: 4294967295 },
  prefix_valid_lifetime: { min: 0, max: 4294967295 },
  route_valid_lifetime: { min: 0, max: 4294967295 },
  nat64prefix_valid_lifetime: { min: 4, max: 65528 },
  name_server_lifetime: { min: 0, max: 7200 },
};

const BASE_CAPS: RouterAdvertCapabilities = {
  version: "1.5",
  features: { captive_portal: true, prefix_base_interface: true },
  values: {
    preferences: ["low", "medium", "high"],
    lifetime_keywords: ["infinity"],
    nat64_prefix_lengths: [32, 40, 48, 56, 64, 96],
    max_name_servers: 3,
  },
  ranges: RANGES,
  defaults: {
    default_preference: "medium",
    hop_limit: "64",
    interval_max: "600",
    reachable_time: "0",
    retrans_timer: "0",
    prefix_preferred_lifetime: "14400",
    prefix_valid_lifetime: "2592000",
    route_preference: "medium",
    route_valid_lifetime: "1800",
    nat64prefix_valid_lifetime: "65528",
  },
};
const CAPS_15 = BASE_CAPS;
const CAPS_14: RouterAdvertCapabilities = {
  ...BASE_CAPS,
  version: "1.4",
  features: { captive_portal: false, prefix_base_interface: false },
  ranges: { ...RANGES, name_server_lifetime: { min: 1, max: 7200 } },
};
const ON = CAPS_15.features;
const OFF = CAPS_14.features;

const STORED: RouterAdvertInterface = {
  name: "eth1",
  auto_ignore: ["2001:db8:ff::/64"],
  captive_portal: "https://portal.example.com",
  default_lifetime: "1800",
  default_preference: "high",
  dnssl: ["example.com"],
  hop_limit: 64,
  interval_max: 900,
  interval_min: 300,
  link_mtu: 1500,
  managed_flag: true,
  name_server: ["2001:db8::53"],
  name_server_lifetime: 1200,
  nat64_prefixes: [{ prefix: "64:ff9b::/96", valid_lifetime: "4000" }],
  no_send_advert: true,
  no_send_interval: true,
  other_config_flag: true,
  prefixes: [
    {
      prefix: "::/64",
      base_interface: "eth0",
      decrement_lifetime: true,
      deprecate_prefix: true,
      no_autonomous_flag: true,
      no_on_link_flag: true,
      preferred_lifetime: "3600",
      valid_lifetime: "7200",
    },
    {
      prefix: "2001:db8:1::/64",
      base_interface: null,
      decrement_lifetime: false,
      deprecate_prefix: false,
      no_autonomous_flag: false,
      no_on_link_flag: false,
      preferred_lifetime: null,
      valid_lifetime: null,
    },
  ],
  reachable_time: 30000,
  retrans_timer: 1000,
  routes: [{ route: "2001:db8:2::/48", no_remove_route: true, route_preference: "low", valid_lifetime: "infinity" }],
  source_address: ["2001:db8::1"],
};

function draft(patch: Partial<InterfaceDraft> = {}): InterfaceDraft {
  return { ...interfaceDraft(STORED), ...patch };
}

function edit(patch: Partial<InterfaceDraft>, features = ON): RouterAdvertBatchGroup[] {
  return interfaceSaveGroups(STORED, normalizeInterfaceDraft(draft(patch)), features);
}

/** Every field cleared: no leaves, no flags, no lists, no tags. */
const EMPTY: Partial<InterfaceDraft> = {
  defaultLifetime: "",
  defaultPreference: "",
  hopLimit: "",
  linkMtu: "",
  reachableTime: "",
  retransTimer: "",
  intervalMax: "",
  intervalMin: "",
  captivePortal: "",
  managedFlag: false,
  otherConfigFlag: false,
  noSendAdvert: false,
  noSendInterval: false,
  sourceAddress: [],
  autoIgnore: [],
  nameServer: [],
  nameServerLifetime: "",
  dnssl: [],
  prefixes: [],
  routes: [],
  nat64Prefixes: [],
};

describe("create", () => {
  it("sets every leaf of a fully filled draft, trimmed, one group per level", () => {
    const created = normalizeInterfaceDraft({
      ...interfaceDraft(null),
      name: " eth1 ",
      defaultLifetime: " 1800 ",
      defaultPreference: "high",
      hopLimit: "64",
      linkMtu: "1500",
      reachableTime: "30000",
      retransTimer: "1000",
      intervalMax: "900",
      intervalMin: "300",
      captivePortal: " https://portal.example.com ",
      managedFlag: true,
      otherConfigFlag: true,
      noSendAdvert: true,
      noSendInterval: true,
      sourceAddress: [" 2001:db8::1 "],
      autoIgnore: ["2001:db8:ff::/64"],
      nameServer: ["2001:db8::53"],
      nameServerLifetime: "1200",
      dnssl: ["example.com"],
      prefixes: [prefixDraft(STORED.prefixes[0])],
      routes: [routeDraft(STORED.routes[0])],
      nat64Prefixes: [nat64Draft(STORED.nat64_prefixes[0])],
    });
    assert.deepEqual(interfaceSaveGroups(null, created, ON), [
      {
        interface: "eth1",
        operations: [
          { op: "set_interface" },
          { op: "set_interface_auto_ignore", value: "2001:db8:ff::/64" },
          { op: "set_interface_captive_portal", value: "https://portal.example.com" },
          { op: "set_interface_default_lifetime", value: "1800" },
          { op: "set_interface_default_preference", value: "high" },
          { op: "set_interface_dnssl", value: "example.com" },
          { op: "set_interface_hop_limit", value: "64" },
          { op: "set_interface_interval_max", value: "900" },
          { op: "set_interface_interval_min", value: "300" },
          { op: "set_interface_link_mtu", value: "1500" },
          { op: "set_interface_managed_flag" },
          { op: "set_interface_name_server", value: "2001:db8::53" },
          { op: "set_interface_name_server_lifetime", value: "1200" },
          { op: "set_interface_no_send_advert" },
          { op: "set_interface_no_send_interval" },
          { op: "set_interface_other_config_flag" },
          { op: "set_interface_reachable_time", value: "30000" },
          { op: "set_interface_retrans_timer", value: "1000" },
          { op: "set_interface_source_address", value: "2001:db8::1" },
        ],
      },
      {
        interface: "eth1",
        prefix: "::/64",
        operations: [
          { op: "set_prefix" },
          { op: "set_prefix_base_interface", value: "eth0" },
          { op: "set_prefix_decrement_lifetime" },
          { op: "set_prefix_deprecate_prefix" },
          { op: "set_prefix_no_autonomous_flag" },
          { op: "set_prefix_no_on_link_flag" },
          { op: "set_prefix_preferred_lifetime", value: "3600" },
          { op: "set_prefix_valid_lifetime", value: "7200" },
        ],
      },
      {
        interface: "eth1",
        route: "2001:db8:2::/48",
        operations: [
          { op: "set_route" },
          { op: "set_route_no_remove_route" },
          { op: "set_route_preference", value: "low" },
          { op: "set_route_valid_lifetime", value: "infinity" },
        ],
      },
      {
        interface: "eth1",
        nat64prefix: "64:ff9b::/96",
        operations: [{ op: "set_nat64prefix" }, { op: "set_nat64prefix_valid_lifetime", value: "4000" }],
      },
    ]);
  });

  it("leaves the 1.5 leaves out when the device does not have them", () => {
    const created = normalizeInterfaceDraft(interfaceDraft(STORED));
    const ops = interfaceSaveGroups(null, created, OFF).flatMap((g) => g.operations.map((o) => o.op));
    assert.ok(!ops.includes("set_interface_captive_portal"));
    assert.ok(!ops.includes("set_prefix_base_interface"));
    assert.ok(ops.includes("set_interface_default_lifetime"));
  });

  it("sends leading-zero numbers as the number", () => {
    const created = normalizeInterfaceDraft({ ...interfaceDraft(null), name: "eth2", hopLimit: "064" });
    assert.deepEqual(interfaceSaveGroups(null, created, ON), [
      { interface: "eth2", operations: [{ op: "set_interface" }, { op: "set_interface_hop_limit", value: "64" }] },
    ]);
  });
});

describe("edit", () => {
  it("emits nothing for an untouched save", () => {
    assert.deepEqual(edit({}), []);
    assert.deepEqual(edit({}, OFF), []);
  });

  it("deletes every cleared field; both interval leaves cleared delete the interval node", () => {
    assert.deepEqual(edit(EMPTY), [
      {
        interface: "eth1",
        operations: [
          { op: "delete_interface_auto_ignore", value: "2001:db8:ff::/64" },
          { op: "delete_interface_captive_portal" },
          { op: "delete_interface_default_lifetime" },
          { op: "delete_interface_default_preference" },
          { op: "delete_interface_dnssl", value: "example.com" },
          { op: "delete_interface_hop_limit" },
          { op: "delete_interface_interval" },
          { op: "delete_interface_link_mtu" },
          { op: "delete_interface_managed_flag" },
          { op: "delete_interface_name_server", value: "2001:db8::53" },
          { op: "delete_interface_name_server_lifetime" },
          { op: "delete_interface_no_send_advert" },
          { op: "delete_interface_no_send_interval" },
          { op: "delete_interface_other_config_flag" },
          { op: "delete_interface_reachable_time" },
          { op: "delete_interface_retrans_timer" },
          { op: "delete_interface_source_address", value: "2001:db8::1" },
        ],
      },
      { interface: "eth1", prefix: "::/64", operations: [{ op: "delete_prefix" }] },
      { interface: "eth1", prefix: "2001:db8:1::/64", operations: [{ op: "delete_prefix" }] },
      { interface: "eth1", route: "2001:db8:2::/48", operations: [{ op: "delete_route" }] },
      { interface: "eth1", nat64prefix: "64:ff9b::/96", operations: [{ op: "delete_nat64prefix" }] },
    ]);
  });

  it("deletes the interval node when the only stored interval leaf is cleared", () => {
    const stored = { ...STORED, interval_min: null };
    const groups = interfaceSaveGroups(stored, normalizeInterfaceDraft({ ...interfaceDraft(stored), intervalMax: "" }), ON);
    assert.deepEqual(groups, [{ interface: "eth1", operations: [{ op: "delete_interface_interval" }] }]);
  });

  it("deletes only the cleared leaf when the other interval leaf stays", () => {
    assert.deepEqual(edit({ intervalMin: "" }), [
      { interface: "eth1", operations: [{ op: "delete_interface_interval_min" }] },
    ]);
    assert.deepEqual(edit({ intervalMax: "" }), [
      { interface: "eth1", operations: [{ op: "delete_interface_interval_max" }] },
    ]);
  });

  it("replaces a single-value leaf with a set and no delete", () => {
    assert.deepEqual(edit({ hopLimit: "10", defaultPreference: "low" }), [
      {
        interface: "eth1",
        operations: [
          { op: "set_interface_default_preference", value: "low" },
          { op: "set_interface_hop_limit", value: "10" },
        ],
      },
    ]);
  });

  it("choosing the default preference item deletes the leaf", () => {
    assert.deepEqual(edit({ defaultPreference: "" }), [
      { interface: "eth1", operations: [{ op: "delete_interface_default_preference" }] },
    ]);
    const routes = [{ ...routeDraft(STORED.routes[0]), preference: "" }];
    assert.deepEqual(edit({ routes }), [
      { interface: "eth1", route: "2001:db8:2::/48", operations: [{ op: "delete_route_preference" }] },
    ]);
  });

  it("does not touch stored 1.5 leaves when the device does not have them", () => {
    assert.deepEqual(edit({ captivePortal: "", prefixes: interfaceDraft(STORED).prefixes.map((p) => ({ ...p, baseInterface: "" })) }, OFF), []);
  });

  it("adds and removes multi values by key, stored text in deletes", () => {
    assert.deepEqual(
      edit({ nameServer: ["2001:DB8::53", "2001:db8::54"], sourceAddress: [], dnssl: ["EXAMPLE.com", "lab.example"] }),
      [
        {
          interface: "eth1",
          operations: [
            { op: "set_interface_dnssl", value: "lab.example" },
            { op: "set_interface_name_server", value: "2001:db8::54" },
            { op: "delete_interface_source_address", value: "2001:db8::1" },
          ],
        },
      ]
    );
  });

  it("edits tags by changed leaves only, never delete and re-set", () => {
    const prefixes = interfaceDraft(STORED).prefixes.map((p) =>
      p.prefix === "2001:db8:1::/64" ? { ...p, prefix: "2001:DB8:1::/64", validLifetime: "infinity", noOnLinkFlag: true } : p
    );
    const routes = [{ ...routeDraft(STORED.routes[0]), noRemoveRoute: false, validLifetime: "" }];
    const nat64Prefixes = [{ ...nat64Draft(STORED.nat64_prefixes[0]), validLifetime: "5000" }];
    assert.deepEqual(edit({ prefixes, routes, nat64Prefixes }), [
      {
        interface: "eth1",
        prefix: "2001:db8:1::/64",
        operations: [{ op: "set_prefix_no_on_link_flag" }, { op: "set_prefix_valid_lifetime", value: "infinity" }],
      },
      {
        interface: "eth1",
        route: "2001:db8:2::/48",
        operations: [{ op: "delete_route_no_remove_route" }, { op: "delete_route_valid_lifetime" }],
      },
      {
        interface: "eth1",
        nat64prefix: "64:ff9b::/96",
        operations: [{ op: "set_nat64prefix_valid_lifetime", value: "5000" }],
      },
    ]);
  });

  it("adds and removes tags", () => {
    const prefixes = [prefixDraft(STORED.prefixes[0]), { ...prefixDraft(null), prefix: " 2001:db8:9::/64 " }];
    const routes = [routeDraft(STORED.routes[0]), { ...routeDraft(null), route: "2001:db8:3::/48" }];
    const nat64Prefixes = [{ ...nat64Draft(null), prefix: "64:ff9c::/96" }];
    assert.deepEqual(edit({ prefixes, routes, nat64Prefixes }), [
      { interface: "eth1", prefix: "2001:db8:1::/64", operations: [{ op: "delete_prefix" }] },
      { interface: "eth1", prefix: "2001:db8:9::/64", operations: [{ op: "set_prefix" }] },
      { interface: "eth1", route: "2001:db8:3::/48", operations: [{ op: "set_route" }] },
      { interface: "eth1", nat64prefix: "64:ff9b::/96", operations: [{ op: "delete_nat64prefix" }] },
      { interface: "eth1", nat64prefix: "64:ff9c::/96", operations: [{ op: "set_nat64prefix" }] },
    ]);
  });

  it("reads padded and blank values the same way in the check and the emit", () => {
    const padded = draft({ hopLimit: " 64 ", linkMtu: " ", nameServer: [" 2001:db8::53 ", " "], dnssl: [" example.com "] });
    assert.equal(interfaceProblem(padded, CAPS_15), null);
    assert.deepEqual(interfaceSaveGroups(STORED, normalizeInterfaceDraft(padded), ON), [
      { interface: "eth1", operations: [{ op: "delete_interface_link_mtu" }] },
    ]);
  });
});

describe("leading zeros", () => {
  const withLifetimes = (lifetime: string, preferred: string, route: string, nat64: string): Partial<InterfaceDraft> => ({
    prefixes: interfaceDraft(STORED).prefixes.map((p) =>
      p.prefix === "::/64" ? { ...p, validLifetime: lifetime, preferredLifetime: preferred } : p
    ),
    routes: [{ ...routeDraft(STORED.routes[0]), validLifetime: route }],
    nat64Prefixes: [{ ...nat64Draft(STORED.nat64_prefixes[0]), validLifetime: nat64 }],
  });

  it("emits nothing for a number that differs from the stored one only by leading zeros", () => {
    const padded = draft({
      defaultLifetime: "01800",
      hopLimit: "064",
      linkMtu: " 01500 ",
      intervalMax: "0900",
      nameServerLifetime: "00000001200",
      ...withLifetimes("07200", " 03600 ", "infinity", "00000004000"),
    });
    assert.equal(interfaceProblem(padded, CAPS_15), null);
    assert.deepEqual(interfaceSaveGroups(STORED, normalizeInterfaceDraft(padded), ON), []);
  });

  it("reads a stored padded lifetime by its number", () => {
    const stored: RouterAdvertInterface = {
      ...STORED,
      default_lifetime: "01800",
      prefixes: STORED.prefixes.map((p) => (p.prefix === "::/64" ? { ...p, valid_lifetime: "007200", preferred_lifetime: " 03600 " } : p)),
      routes: [{ ...STORED.routes[0], valid_lifetime: "0900" }],
      nat64_prefixes: [{ ...STORED.nat64_prefixes[0], valid_lifetime: "04000" }],
    };
    const typed = normalizeInterfaceDraft(draft(withLifetimes("7200", "3600", "900", "4000")));
    assert.deepEqual(interfaceSaveGroups(stored, typed, ON), []);
    // Clearing a stored padded value is still a delete.
    assert.deepEqual(interfaceSaveGroups(stored, normalizeInterfaceDraft(draft({ ...withLifetimes("7200", "3600", "", "4000"), defaultLifetime: "" })), ON), [
      { interface: "eth1", operations: [{ op: "delete_interface_default_lifetime" }] },
      { interface: "eth1", route: "2001:db8:2::/48", operations: [{ op: "delete_route_valid_lifetime" }] },
    ]);
  });

  it("sends a padded number without its zeros and a keyword as typed", () => {
    const next = draft({ defaultLifetime: "0900", hopLimit: "010", ...withLifetimes("infinity", "007", "00000000600", "05000") });
    assert.equal(interfaceProblem(next, CAPS_15), null);
    assert.deepEqual(interfaceSaveGroups(STORED, normalizeInterfaceDraft(next), ON), [
      {
        interface: "eth1",
        operations: [
          { op: "set_interface_default_lifetime", value: "900" },
          { op: "set_interface_hop_limit", value: "10" },
        ],
      },
      {
        interface: "eth1",
        prefix: "::/64",
        operations: [
          { op: "set_prefix_preferred_lifetime", value: "7" },
          { op: "set_prefix_valid_lifetime", value: "infinity" },
        ],
      },
      { interface: "eth1", route: "2001:db8:2::/48", operations: [{ op: "set_route_valid_lifetime", value: "600" }] },
      { interface: "eth1", nat64prefix: "64:ff9b::/96", operations: [{ op: "set_nat64prefix_valid_lifetime", value: "5000" }] },
    ]);
  });

  it("checks a padded number by its value: the maximum passes, one more is refused", () => {
    const p = { ...prefixDraft(null), prefix: "2001:db8::/64" };
    const valid = (typed: string) => prefixProblem({ ...p, validLifetime: typed, preferredLifetime: "0" }, [], CAPS_15)?.key ?? null;
    const preferred = (typed: string) => prefixProblem({ ...p, validLifetime: "infinity", preferredLifetime: typed }, [], CAPS_15)?.key ?? null;
    const route = (typed: string) => routeProblem({ ...routeDraft(null), route: "2001:db8::/48", validLifetime: typed }, [], CAPS_15)?.key ?? null;
    const nat64 = (typed: string) => nat64Problem({ ...nat64Draft(null), prefix: "64:ff9b::/96", validLifetime: typed }, [], CAPS_15, "4")?.key ?? null;
    const iface = (patch: Partial<InterfaceDraft>) => interfaceProblem(draft(patch), CAPS_15)?.key ?? null;
    assert.equal(valid("04294967295"), null);
    assert.equal(valid("04294967296"), "prefixValidLifetimeRange");
    assert.equal(preferred("04294967295"), null);
    assert.equal(preferred("04294967296"), "prefixPreferredLifetimeRange");
    assert.equal(route("04294967295"), null);
    assert.equal(route("04294967296"), "routeValidLifetimeRange");
    assert.equal(nat64("065528"), null);
    assert.equal(nat64("065529"), "nat64ValidLifetimeRange");
    assert.equal(nat64("003"), "nat64ValidLifetimeRange");
    assert.equal(iface({ defaultLifetime: "09000" }), null);
    assert.equal(iface({ defaultLifetime: "09001" }), "defaultLifetimeRange");
    assert.equal(iface({ defaultLifetime: "000" }), null);
    assert.equal(iface({ hopLimit: "0255" }), null);
    assert.equal(iface({ hopLimit: "0256" }), "hopLimitRange");
    assert.equal(iface({ retransTimer: "04294967295" }), null);
    assert.equal(iface({ retransTimer: "04294967296" }), "retransTimerRange");
    assert.equal(iface({ nameServerLifetime: "07200" }), null);
    assert.equal(iface({ nameServerLifetime: "07201" }), "nameServerLifetimeRange");
    // The order check reads the padded number too.
    assert.equal(prefixProblem({ ...p, validLifetime: "0600" }, [], CAPS_15)?.key, "prefixLifetimeOrder");
  });

  it("sends a text leaf with a leading zero as typed", () => {
    assert.deepEqual(edit({ captivePortal: "007", dnssl: ["example.com", "007"] }), [
      {
        interface: "eth1",
        operations: [
          { op: "set_interface_captive_portal", value: "007" },
          { op: "set_interface_dnssl", value: "007" },
        ],
      },
    ]);
  });
});

describe("pending add-box text", () => {
  it("merges typed text into its list, trimmed and without duplicates", () => {
    const pending = { ...emptyPending(), nameServer: " 2001:db8::54 ", dnssl: " EXAMPLE.COM ", sourceAddress: "  " };
    const merged = interfaceWithPending(draft(), pending);
    assert.deepEqual(merged.nameServer, ["2001:db8::53", "2001:db8::54"]);
    assert.deepEqual(merged.dnssl, ["example.com"]);
    assert.deepEqual(merged.sourceAddress, ["2001:db8::1"]);
    assert.deepEqual(interfaceSaveGroups(STORED, normalizeInterfaceDraft(merged), ON), [
      { interface: "eth1", operations: [{ op: "set_interface_name_server", value: "2001:db8::54" }] },
    ]);
  });

  it("does not add typed text that lists an address already there in another spelling", () => {
    const merged = interfaceWithPending(draft(), { ...emptyPending(), nameServer: " 2001:DB8:0::53 " });
    assert.deepEqual(merged.nameServer, ["2001:db8::53"]);
  });

  it("checks typed text like an added value", () => {
    const merged = interfaceWithPending(draft(), { ...emptyPending(), autoIgnore: "not-a-prefix" });
    assert.deepEqual(interfaceProblem(merged, CAPS_15), { key: "autoIgnoreInvalid", values: { value: "not-a-prefix" } });
  });
});

describe("delete", () => {
  it("deletes one of several interfaces", () => {
    assert.deepEqual(interfaceDeleteGroups("eth1", ["eth1", "eth2"]), [
      { interface: "eth1", operations: [{ op: "delete_interface" }] },
    ]);
  });

  it("deletes the whole service with the last interface, so no bare node is left", () => {
    assert.deepEqual(interfaceDeleteGroups("eth1", ["eth1"]), [{ operations: [{ op: "delete_router_advert" }] }]);
    assert.deepEqual(routerAdvertDeleteGroups(), [{ operations: [{ op: "delete_router_advert" }] }]);
  });
});

describe("checks", () => {
  const key = (patch: Partial<InterfaceDraft>, caps = CAPS_15) => interfaceProblem(draft(patch), caps);

  it("accepts the stored interface", () => {
    assert.equal(key({}), null);
    assert.equal(key({}, CAPS_14), null);
  });

  it("requires an interface", () => {
    assert.deepEqual(key({ name: " " }), { key: "interfaceRequired", values: {} });
  });

  it("checks every numeric leaf against the capability ranges", () => {
    assert.equal(key({ defaultLifetime: "0" }), null);
    assert.deepEqual(key({ defaultLifetime: "3" }), { key: "defaultLifetimeRange", values: { min: 4, max: 9000 } });
    assert.deepEqual(key({ defaultLifetime: "9001" }), { key: "defaultLifetimeRange", values: { min: 4, max: 9000 } });
    assert.deepEqual(key({ hopLimit: "256" }), { key: "hopLimitRange", values: { min: 0, max: 255 } });
    assert.deepEqual(key({ hopLimit: "1e2" }), { key: "hopLimitRange", values: { min: 0, max: 255 } });
    assert.deepEqual(key({ intervalMax: "3", nameServerLifetime: "" }), { key: "intervalMaxRange", values: { min: 4, max: 1800 } });
    assert.deepEqual(key({ intervalMin: "2" }), { key: "intervalMinRange", values: { min: 3, max: 1350 } });
    assert.deepEqual(key({ linkMtu: "1279" }), { key: "linkMtuRange", values: { min: 1280, max: 9000 } });
    assert.deepEqual(key({ reachableTime: "3600001" }), { key: "reachableTimeRange", values: { min: 0, max: 3600000 } });
    assert.deepEqual(key({ retransTimer: "4294967296" }), {
      key: "retransTimerRange",
      values: { min: 0, max: 4294967295 },
    });
    assert.equal(key({ reachableTime: "0", retransTimer: "0" }), null);
  });

  it("takes a numeric leaf at both bounds, padded or not, and refuses a sign, exponent, fraction or 11 digits", () => {
    const mtu = { key: "linkMtuRange", values: { min: 1280, max: 9000 } };
    for (const typed of ["", "1280", "9000", " 1500 ", "01500", "00000001500"]) {
      assert.equal(key({ linkMtu: typed }), null, typed);
    }
    for (const typed of ["1279", "9001", "-1500", "+1500", "1e3", "1500.5", "12345678901", "012345678901"]) {
      assert.deepEqual(key({ linkMtu: typed }), mtu, typed);
    }
    const hop = { key: "hopLimitRange", values: { min: 0, max: 255 } };
    for (const typed of ["", "0", "255", " 64 ", "00000000064"]) {
      assert.equal(key({ hopLimit: typed }), null, typed);
    }
    for (const typed of ["256", "-1", "1e2", "64.0", "12345678901"]) {
      assert.deepEqual(key({ hopLimit: typed }), hop, typed);
    }
  });

  it("takes a lifetime at both bounds, padded or not, or as a keyword and refuses a sign, exponent, fraction or 11 digits", () => {
    const p = { ...prefixDraft(null), prefix: "2001:db8::/64" };
    const lifetime = (typed: string) => prefixProblem({ ...p, validLifetime: typed, preferredLifetime: "0" }, [], CAPS_15);
    for (const typed of ["", "0", "4294967295", " 3600 ", "infinity", " infinity ", "00000003600"]) {
      assert.equal(lifetime(typed), null, typed);
    }
    for (const typed of ["4294967296", "-3600", "+3600", "1e3", "3600.5", "12345678901", "012345678901", "Infinity"]) {
      assert.equal(lifetime(typed)?.key, "prefixValidLifetimeRange", typed);
    }
  });

  it("does not compare interval min with max", () => {
    assert.equal(key({ intervalMax: "200", intervalMin: "1000", nameServerLifetime: "" }), null);
  });

  it("checks the address lists", () => {
    assert.deepEqual(key({ sourceAddress: ["2001:db8::/64"] }), {
      key: "sourceAddressInvalid",
      values: { value: "2001:db8::/64" },
    });
    assert.deepEqual(key({ sourceAddress: ["2001:db8::1", "2001:DB8:0::1"] }), {
      key: "sourceAddressDuplicate",
      values: { value: "2001:DB8:0::1" },
    });
    assert.deepEqual(key({ autoIgnore: ["2001:db8::1"] }), { key: "autoIgnoreInvalid", values: { value: "2001:db8::1" } });
    assert.deepEqual(key({ autoIgnore: ["2001:db8::/64", "2001:DB8::/64"] }), {
      key: "autoIgnoreDuplicate",
      values: { value: "2001:DB8::/64" },
    });
    assert.deepEqual(key({ nameServer: ["dns.example"] }), { key: "nameServerInvalid", values: { value: "dns.example" } });
    assert.deepEqual(key({ nameServer: ["2001:db8::53", "2001:DB8::53"] }), {
      key: "nameServerDuplicate",
      values: { value: "2001:DB8::53" },
    });
    assert.deepEqual(key({ dnssl: ["example.com", "Example.COM"] }), {
      key: "dnsslDuplicate",
      values: { value: "Example.COM" },
    });
  });

  it("allows at most the capability count of name servers", () => {
    assert.equal(key({ nameServer: ["2001:db8::1", "2001:db8::2", "2001:db8::3"] }), null);
    assert.deepEqual(key({ nameServer: ["2001:db8::1", "2001:db8::2", "2001:db8::3", "2001:db8::4"] }), {
      key: "nameServerLimit",
      values: { max: 3 },
    });
  });

  it("checks name-server-lifetime against the version range and the effective interval max", () => {
    assert.equal(key({ nameServerLifetime: "0" }), null);
    assert.deepEqual(key({ nameServerLifetime: "0" }, CAPS_14), {
      key: "nameServerLifetimeRange",
      values: { min: 1, max: 7200 },
    });
    assert.deepEqual(key({ nameServerLifetime: "899" }), { key: "nameServerLifetimeBelowInterval", values: { interval: 900 } });
    assert.equal(key({ nameServerLifetime: "900" }), null);
    assert.deepEqual(key({ nameServerLifetime: "599", intervalMax: "" }), {
      key: "nameServerLifetimeBelowInterval",
      values: { interval: 600 },
    });
    assert.equal(effectiveIntervalMax(" ", CAPS_15), 600);
  });

  it("checks prefix rows", () => {
    const row = prefixDraft(null);
    assert.deepEqual(prefixProblem({ ...row, prefix: " " }, [], CAPS_15), { key: "prefixRequired", values: {} });
    assert.deepEqual(prefixProblem({ ...row, prefix: "2001:db8::1/64" }, [], CAPS_15), {
      key: "prefixInvalid",
      values: { prefix: "2001:db8::1/64" },
    });
    assert.deepEqual(prefixProblem({ ...row, prefix: "2001:DB8::/64" }, ["2001:db8::/64"], CAPS_15), {
      key: "prefixDuplicate",
      values: { prefix: "2001:DB8::/64" },
    });
    const p = { ...row, prefix: "2001:db8::/64" };
    assert.deepEqual(prefixProblem({ ...p, validLifetime: "4294967296" }, [], CAPS_15), {
      key: "prefixValidLifetimeRange",
      values: { prefix: "2001:db8::/64", min: 0, max: 4294967295 },
      lists: { keywords: ["infinity"] },
    });
    assert.deepEqual(prefixProblem({ ...p, preferredLifetime: "forever" }, [], CAPS_15), {
      key: "prefixPreferredLifetimeRange",
      values: { prefix: "2001:db8::/64", min: 0, max: 4294967295 },
      lists: { keywords: ["infinity"] },
    });
    assert.equal(prefixProblem({ ...p, validLifetime: "infinity", preferredLifetime: "infinity" }, [], CAPS_15), null);
    // 0 is in range for both lifetimes; valid 0 with preferred 0 passes the order check.
    assert.equal(prefixProblem({ ...p, validLifetime: "0", preferredLifetime: "0" }, [], CAPS_15), null);
  });

  it("rejects an effective valid lifetime below the effective preferred lifetime, unset counting as the default", () => {
    const p = { ...prefixDraft(null), prefix: "2001:db8::/64" };
    assert.deepEqual(prefixProblem({ ...p, validLifetime: "600" }, [], CAPS_15), {
      key: "prefixLifetimeOrder",
      values: { prefix: "2001:db8::/64", valid: 600, preferred: 14400 },
    });
    assert.deepEqual(prefixProblem({ ...p, preferredLifetime: "3000000" }, [], CAPS_15), {
      key: "prefixLifetimeOrder",
      values: { prefix: "2001:db8::/64", valid: 2592000, preferred: 3000000 },
    });
    assert.deepEqual(prefixProblem({ ...p, validLifetime: "7200", preferredLifetime: "infinity" }, [], CAPS_15), {
      key: "prefixLifetimeOrder",
      values: { prefix: "2001:db8::/64", valid: 7200, preferred: 4294967295 },
    });
    assert.equal(prefixProblem({ ...p, validLifetime: "infinity", preferredLifetime: "3000000" }, [], CAPS_15), null);
  });

  it("allows a base interface only on ::/64 and only checks it where the device has it", () => {
    const p = { ...prefixDraft(null), prefix: "2001:db8::/64", baseInterface: "eth0" };
    assert.deepEqual(prefixProblem(p, [], CAPS_15), {
      key: "baseInterfacePrefix",
      values: { prefix: "2001:db8::/64", required: "::/64" },
    });
    assert.equal(prefixProblem({ ...p, prefix: "::/64" }, [], CAPS_15), null);
    assert.equal(prefixProblem(p, [], CAPS_14), null);
  });

  it("checks route rows", () => {
    const row = routeDraft(null);
    assert.deepEqual(routeProblem({ ...row, route: "" }, [], CAPS_15), { key: "routeRequired", values: {} });
    assert.deepEqual(routeProblem({ ...row, route: "2001:db8::/129" }, [], CAPS_15), {
      key: "routeInvalid",
      values: { route: "2001:db8::/129" },
    });
    assert.deepEqual(routeProblem({ ...row, route: "2001:db8::/48" }, ["2001:DB8::/48"], CAPS_15), {
      key: "routeDuplicate",
      values: { route: "2001:db8::/48" },
    });
    assert.deepEqual(routeProblem({ ...row, route: "2001:db8::/48", validLifetime: "-1" }, [], CAPS_15), {
      key: "routeValidLifetimeRange",
      values: { route: "2001:db8::/48", min: 0, max: 4294967295 },
      lists: { keywords: ["infinity"] },
    });
    assert.equal(routeProblem({ ...row, route: "2001:db8::/48", validLifetime: "0" }, [], CAPS_15), null);
    assert.equal(routeProblem({ ...row, route: "2001:db8::/48", validLifetime: "infinity" }, [], CAPS_15), null);
  });

  it("checks NAT64 rows: length list, number-only lifetime, at least the effective interval max", () => {
    const row = nat64Draft(null);
    assert.deepEqual(nat64Problem({ ...row, prefix: "" }, [], CAPS_15, ""), { key: "nat64Required", values: {} });
    assert.deepEqual(nat64Problem({ ...row, prefix: "64:ff9b::1/96" }, [], CAPS_15, ""), {
      key: "nat64Invalid",
      values: { prefix: "64:ff9b::1/96" },
    });
    const lengthProblem = nat64Problem({ ...row, prefix: "64:ff9b::/80" }, [], CAPS_15, "");
    assert.deepEqual(lengthProblem, {
      key: "nat64Length",
      values: { prefix: "64:ff9b::/80" },
      lists: { lengths: [32, 40, 48, 56, 64, 96] },
    });
    assert.deepEqual(problemValues(lengthProblem!, "、"), { prefix: "64:ff9b::/80", lengths: "32、40、48、56、64、96" });
    assert.deepEqual(nat64Problem({ ...row, prefix: "64:FF9B::/96" }, ["64:ff9b::/96"], CAPS_15, ""), {
      key: "nat64Duplicate",
      values: { prefix: "64:FF9B::/96" },
    });
    const n = { ...row, prefix: "64:ff9b::/96" };
    assert.deepEqual(nat64Problem({ ...n, validLifetime: "infinity" }, [], CAPS_15, ""), {
      key: "nat64ValidLifetimeRange",
      values: { prefix: "64:ff9b::/96", min: 4, max: 65528 },
    });
    assert.deepEqual(nat64Problem({ ...n, validLifetime: "599" }, [], CAPS_15, ""), {
      key: "nat64LifetimeBelowInterval",
      values: { prefix: "64:ff9b::/96", interval: 600 },
    });
    assert.deepEqual(nat64Problem({ ...n, validLifetime: "1000" }, [], CAPS_15, "1200"), {
      key: "nat64LifetimeBelowInterval",
      values: { prefix: "64:ff9b::/96", interval: 1200 },
    });
    assert.equal(nat64Problem(n, [], CAPS_15, "1800"), null);
  });

  it("reports the first problem in the modal's tab order: General, Prefixes, DNS, Routes & NAT64", () => {
    const badPrefix = [{ ...prefixDraft(null), prefix: "bad" }];
    const badRoute = [{ ...routeDraft(null), route: "bad" }];
    // A prefix problem (Prefixes tab) wins over a DNS problem and a route problem.
    assert.equal(key({ prefixes: badPrefix, nameServer: ["x"], routes: badRoute })?.key, "prefixInvalid");
    // A DNS problem wins over a route problem.
    assert.equal(key({ nameServer: ["x"], routes: badRoute })?.key, "nameServerInvalid");
    // A General problem wins over everything.
    assert.equal(key({ autoIgnore: ["x"], prefixes: badPrefix })?.key, "autoIgnoreInvalid");
    // General fields in their on-screen order: hop limit before interval max.
    assert.equal(key({ hopLimit: "999", intervalMax: "1", nameServerLifetime: "" })?.key, "hopLimitRange");
  });

  it("othersOf leaves out the edited row and keeps every row for an add row", () => {
    const rows = ["a", "b", "c"];
    assert.deepEqual(othersOf(rows, 1, (r) => r), ["a", "c"]);
    assert.deepEqual(othersOf(rows, null, (r) => r), ["a", "b", "c"]);
  });

  it("treats non-numeric typed text as a problem, never as a cleared leaf", () => {
    // A number input would report "" for these; the text inputs keep the typed text.
    for (const typed of ["64e", "abc", "1.5", "-3", "6 4"]) {
      assert.equal(key({ hopLimit: typed })?.key, "hopLimitRange", typed);
      assert.equal(key({ defaultLifetime: typed })?.key, "defaultLifetimeRange", typed);
      assert.equal(key({ nameServerLifetime: typed })?.key, "nameServerLifetimeRange", typed);
      assert.equal(
        nat64Problem({ prefix: "64:ff9b::/96", validLifetime: typed }, [], CAPS_15, "")?.key,
        "nat64ValidLifetimeRange",
        typed
      );
    }
    // Only a blank field is a clear, and it emits the delete.
    assert.deepEqual(edit({ hopLimit: "" }), [{ interface: "eth1", operations: [{ op: "delete_interface_hop_limit" }] }]);
  });

  it("checks every row on save, naming the row", () => {
    assert.deepEqual(key({ nat64Prefixes: [{ prefix: "64:ff9b::/96", validLifetime: "800" }] }), {
      key: "nat64LifetimeBelowInterval",
      values: { prefix: "64:ff9b::/96", interval: 900 },
    });
    assert.deepEqual(key({ routes: [{ ...routeDraft(null), route: "bad" }] }), { key: "routeInvalid", values: { route: "bad" } });
  });
});

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("service methods send exactly the save-ops groups", async () => {
    const sent: RouterAdvertBatchGroup[][] = [];
    const service = Object.create(routerAdvertService) as typeof routerAdvertService;
    service.batchConfigure = async (groups: RouterAdvertBatchGroup[]) => {
      sent.push(groups);
      return { success: true };
    };
    await service.saveInterface(STORED, normalizeInterfaceDraft(draft({ hopLimit: " ", captivePortal: "" })), OFF);
    await service.deleteInterface("eth1", ["eth1", "eth2"]);
    await service.deleteInterface("eth1", ["eth1"]);
    await service.deleteService();
    assert.deepEqual(sent, [
      [{ interface: "eth1", operations: [{ op: "delete_interface_hop_limit" }] }],
      [{ interface: "eth1", operations: [{ op: "delete_interface" }] }],
      [{ operations: [{ op: "delete_router_advert" }] }],
      [{ operations: [{ op: "delete_router_advert" }] }],
    ]);
  });

  it("posts the groups and skips an empty batch", async () => {
    const stub = stubPost({ success: true, data: { message: "ok" } });
    try {
      await routerAdvertService.deleteService();
      assert.deepEqual(stub.calls, [
        ["/vyos/router-advert/batch", { groups: [{ operations: [{ op: "delete_router_advert" }] }] }],
      ]);
      assert.deepEqual(await routerAdvertService.saveInterface(STORED, normalizeInterfaceDraft(draft()), ON), {
        success: true,
      });
      assert.deepEqual(await routerAdvertService.batchConfigure([]), { success: true });
      assert.equal(stub.calls.length, 1);
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, data: null, error: "Commit failed" });
    try {
      await assert.rejects(routerAdvertService.deleteService(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
    const empty = stubPost({ success: false, data: null, error: null });
    try {
      await assert.rejects(routerAdvertService.deleteInterface("eth1", ["eth1", "eth2"]), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});
