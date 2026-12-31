import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  authDomainDraftFromConfig,
  authDomainOps,
  authDomainProblem,
  authDomainRowPatched,
  deleteAuthDomainOps,
  deleteDomainOps,
  deleteNameServerOps,
  deleteZoneCacheOps,
  domainDraftFromConfig,
  domainOps,
  domainProblem,
  emptyMxServer,
  emptyNameServerRow,
  emptyNaptrRule,
  emptyRecord,
  emptySrvEntry,
  nameServerOps,
  nameServerProblem,
  removeForwardingOps,
  settingsDraftFromConfig,
  settingsOps,
  settingsProblem,
  zoneCacheDraftFromConfig,
  zoneCacheOps,
  zoneCacheProblem,
  type AuthDomainDraft,
  type SettingsDraft,
} from "./dns-forwarding-save-ops";
import {
  dnsForwardingService,
  type AuthoritativeDomain,
  type BatchOperation,
  type DNSForwardingCapabilities,
  type DNSForwardingConfig,
  type DomainForwarder,
  type ZoneCache,
} from "./dns-forwarding";
import { apiClient } from "./client";

const ns = (ip: string, port: string) => ({ ...emptyNameServerRow(), ip, port });

const V15_KEYS = ["zone_cache", "minimum_ttl_override", "nothing_below_nxdomain", "recursion_exclude_address", "ttl_percent"] as const;

function caps(v15: boolean): DNSForwardingCapabilities {
  const features = Object.fromEntries(
    V15_KEYS.map((k) => [k, { supported: v15, description: "" }]),
  ) as DNSForwardingCapabilities["features"];
  return {
    version: v15 ? "1.5" : "1.4",
    features,
    values: {
      dnssec: ["off", "process-no-validate", "process", "log-fail", "validate"],
      nothing_below_nxdomain: v15 ? ["no", "dnssec", "yes"] : [],
      zone_cache_dnssec: v15 ? ["ignore", "validate", "require"] : [],
      zone_cache_zonemd: v15 ? ["ignore", "validate", "require"] : [],
    },
    ranges: {
      port: { min: 1, max: 65535 },
      cache_size: { min: 0, max: 2147483647 },
      negative_ttl: { min: 0, max: 7200 },
      timeout: { min: 10, max: 60000 },
      serve_stale_extension: { min: 0, max: 65535 },
      name_server_port: { min: 1, max: 65535 },
      ecs_ipv4_bits: { min: 0, max: 32 },
      record_ttl: { min: 0, max: 2147483647 },
      mx_priority: { min: 1, max: 999 },
      naptr_rule: { min: 0, max: 65535 },
      naptr_order: { min: 0, max: 65535 },
      naptr_preference: { min: 0, max: 65535 },
      srv_entry: { min: 0, max: 65535 },
      srv_port: { min: 0, max: 65535 },
      srv_priority: { min: 0, max: 65535 },
      srv_weight: { min: 0, max: 65535 },
      ...(v15
        ? {
            minimum_ttl_override: { min: 0, max: 2147483647 },
            ttl_percent: { min: 0, max: 100 },
            zone_cache_max_zone_size: { min: 0, max: 1024 },
            zone_cache_refresh_interval: { min: 0, max: 31536000 },
            zone_cache_retry_interval: { min: 1, max: 86400 },
            zone_cache_timeout: { min: 1, max: 3600 },
          }
        : {}),
    },
  };
}

const V14 = caps(false);
const V15 = caps(true);

const AUTH: AuthoritativeDomain = {
  domain: "lan",
  disabled: false,
  records: {
    a: [{ hostname: "www", addresses: ["192.0.2.1", "192.0.2.2"], ttl: 300, disabled: false }],
    aaaa: [{ hostname: "www", addresses: ["2001:db8::1"], ttl: null, disabled: false }],
    cname: [{ hostname: "alias", target: "www.lan", ttl: null, disabled: false }],
    mx: [{ hostname: "@", servers: [{ server: "mx1.lan", priority: 10 }, { server: "mx2.lan", priority: null }], ttl: null, disabled: false }],
    txt: [{ hostname: "@", values: ["v=a,b"], ttl: null, disabled: false }],
    ns: [{ hostname: "sub", targets: ["ns1.lan"], ttl: null, disabled: false }],
    ptr: [{ hostname: "1", target: "www.lan", ttl: null, disabled: false }],
    naptr: [{
      hostname: "sip",
      rules: [{
        rule: "10", order: 100, preference: 10, lookup_a: false, lookup_srv: true, protocol_specific: false,
        resolve_uri: false, regexp: "!a!b!", replacement: "sip.lan", service: "SIP+D2U",
      }],
      ttl: null,
      disabled: false,
    }],
    spf: [{ hostname: "@", value: "v=spf1 -all", ttl: null, disabled: false }],
    srv: [{
      hostname: "_sip._tcp",
      entries: [{ entry: "0", hostname: "sip.lan", port: 5060, priority: 10, weight: 5 }],
      ttl: null,
      disabled: false,
    }],
  },
};

const ZONE: ZoneCache = {
  zone: "example.com",
  source_url: "https://example.com/zone",
  source_axfr: null,
  options: {
    dnssec: "validate",
    max_zone_size: 10,
    refresh_interval: null,
    refresh_on_reload: true,
    retry_interval: null,
    timeout: 30,
    zonemd: null,
  },
};

const FORWARDER: DomainForwarder = {
  domain: "corp",
  name_servers: [{ ip: "10.0.0.1", port: null }, { ip: "2001:DB8::53", port: 5353 }],
  addnta: true,
  recursion_desired: false,
};

const STORED: DNSForwardingConfig = {
  configured: true,
  listen_addresses: ["192.0.2.1", "2001:db8::1"],
  allow_from: ["192.0.2.0/24"],
  name_servers: [{ ip: "9.9.9.9", port: null }, { ip: "1.1.1.1", port: 53 }],
  port: 53,
  cache_size: null,
  dnssec: "process",
  system: false,
  negative_ttl: null,
  timeout: 1500,
  dhcp_interfaces: ["eth0"],
  ignore_hosts_file: false,
  no_serve_rfc1918: true,
  source_addresses: [],
  serve_stale_extension: null,
  dns64_prefix: null,
  exclude_throttle_addresses: [],
  minimum_ttl_override: 60,
  nothing_below_nxdomain: "dnssec",
  recursion_exclude_addresses: ["!10.0.0.1", "10.0.0.0/8"],
  ttl_percent: null,
  domain_forwarders: [FORWARDER],
  authoritative_domains: [AUTH],
  zone_caches: [ZONE],
  ecs_options: { ecs_add_for: ["0.0.0.0/0"], ecs_ipv4_bits: 24, edns_subnet_allow_list: [] },
};

const EMPTY: DNSForwardingConfig = {
  ...STORED,
  configured: false,
  listen_addresses: [],
  allow_from: [],
  name_servers: [],
  port: null,
  dnssec: null,
  timeout: null,
  dhcp_interfaces: [],
  no_serve_rfc1918: false,
  minimum_ttl_override: null,
  nothing_below_nxdomain: null,
  recursion_exclude_addresses: [],
  domain_forwarders: [],
  authoritative_domains: [],
  zone_caches: [],
  ecs_options: { ecs_add_for: [], ecs_ipv4_bits: null, edns_subnet_allow_list: [] },
};

function settings(patch: Partial<SettingsDraft> = {}, from = STORED): SettingsDraft {
  return { ...settingsDraftFromConfig(from), ...patch };
}

describe("settings", () => {
  it("emits nothing for an untouched save, padded numbers included", () => {
    assert.deepEqual(settingsOps(STORED, settings({ port: " 053 ", timeout: "1500" }), V15), []);
  });

  it("diffs multi lists value by value and normalizes IPv6 case", () => {
    assert.deepEqual(
      settingsOps(STORED, settings({ listenAddresses: ["2001:DB8::1", " 192.0.2.9 "] }), V15),
      [
        { op: "delete_listen_address", value: "192.0.2.1" },
        { op: "set_listen_address", value: "192.0.2.9" },
      ],
    );
  });

  it("merges add-box text into the list", () => {
    assert.deepEqual(settingsOps(STORED, settings(), V15, { allowFrom: " 198.51.100.0/24 " }), [
      { op: "set_allow_from", value: "198.51.100.0/24" },
    ]);
  });

  it("ignores add-box text that is a listed value in another spelling, negation included", () => {
    for (const listed of ["2001:db8::/32", "!2001:db8::/32"]) {
      const draft = settings({ allowFrom: ["192.0.2.0/24", listed] });
      const drafts = { allowFrom: listed.toUpperCase().replace("::", ":0::") };
      assert.deepEqual(settingsOps(STORED, draft, V15, drafts), settingsOps(STORED, draft, V15));
      assert.deepEqual(settingsProblem(STORED, draft, V15, drafts), settingsProblem(STORED, draft, V15));
    }
    // A negated prefix is not the plain one.
    const both = settingsOps(STORED, settings({ allowFrom: ["192.0.2.0/24", "2001:db8::/32"] }), V15, { allowFrom: "!2001:db8::/32" });
    assert.ok(both.some((op) => op.value === "!2001:db8::/32"));
    // Record values: an address by its canonical form, a name server by its lowercased name.
    assert.deepEqual(authDomainOps(AUTH, auth((d) => {
      d.records.aaaa[0].draft = "2001:DB8:0::1";
      d.records.ns[0].draft = d.records.ns[0].values[0].toUpperCase();
    })), []);
  });

  it("sets, replaces and deletes single leaves and flags", () => {
    assert.deepEqual(
      settingsOps(STORED, settings({ port: "", cacheSize: "100", dnssec: "", system: true, noServeRfc1918: false }), V15),
      [
        { op: "delete_port" },
        { op: "set_cache_size", value: "100" },
        { op: "delete_dnssec" },
        { op: "set_system" },
        { op: "delete_no_serve_rfc1918" },
      ],
    );
  });

  it("deletes an emptied list with its bulk op", () => {
    assert.deepEqual(settingsOps(STORED, settings({ dhcpInterfaces: [] }), V15), [{ op: "delete_dhcp_interfaces" }]);
    assert.deepEqual(
      settingsOps({ ...STORED, source_addresses: ["192.0.2.5"], exclude_throttle_addresses: ["192.0.2.6"] },
        settings({ sourceAddresses: [], excludeThrottleAddresses: [] }), V15),
      [{ op: "delete_source_addresses" }, { op: "delete_exclude_throttle_addresses" }],
    );
  });

  it("deletes the whole options node when every ECS leaf is cleared", () => {
    assert.deepEqual(settingsOps(STORED, settings({ ecsAddFor: [], ecsIpv4Bits: "" }), V15), [{ op: "delete_options" }]);
  });

  it("keeps options and clears one ECS list with its bulk op", () => {
    assert.deepEqual(
      settingsOps(STORED, settings({ ecsAddFor: [], ednsSubnetAllowList: ["192.0.2.0/24"] }), V15),
      [
        { op: "delete_options_ecs_add_for_all" },
        { op: "set_options_edns_subnet_allow_list", value: "192.0.2.0/24" },
      ],
    );
    assert.deepEqual(
      settingsOps({ ...STORED, ecs_options: { ...STORED.ecs_options, edns_subnet_allow_list: ["192.0.2.0/24"] } },
        settings({ ednsSubnetAllowList: [], ecsIpv4Bits: "" }, { ...STORED, ecs_options: { ...STORED.ecs_options, edns_subnet_allow_list: ["192.0.2.0/24"] } }), V15),
      [{ op: "delete_options_ecs_ipv4_bits" }, { op: "delete_options_edns_subnet_allow_list_all" }],
    );
  });

  it("emits the 1.5 leaves and never on 1.4", () => {
    const draft = settings({
      minimumTtlOverride: "",
      nothingBelowNxdomain: "yes",
      recursionExcludeAddresses: ["!10.0.0.1"],
      ttlPercent: "20",
    });
    assert.deepEqual(settingsOps(STORED, draft, V15), [
      { op: "delete_minimum_ttl_override" },
      { op: "set_nothing_below_nxdomain", value: "yes" },
      { op: "delete_recursion_exclude_address", value: "10.0.0.0/8" },
      { op: "set_ttl_percent", value: "20" },
    ]);
    assert.deepEqual(settingsOps(STORED, draft, V14), []);
    assert.deepEqual(
      settingsOps(STORED, settings({ nothingBelowNxdomain: "", recursionExcludeAddresses: [] }), V15),
      [{ op: "delete_nothing_below_nxdomain" }, { op: "delete_recursion_exclude_addresses" }],
    );
  });

  it("rejects bad numeric text instead of deleting the leaf", () => {
    assert.deepEqual(settingsProblem(STORED, settings({ port: "64e" }), V15), { problem: "range", params: { min: 1, max: 65535 }, label: "port", tab: "listener" });
    assert.equal(settingsProblem(STORED, settings({ ttlPercent: "101" }), V15)?.label, "ttlPercent");
    assert.equal(settingsProblem(STORED, settings({ ttlPercent: "101" }), V14), null);
  });

  it("requires a listen address and an allowed network while configured or being created", () => {
    assert.equal(settingsProblem(STORED, settings({ listenAddresses: [] }), V15)?.problem, "listenRequired");
    assert.equal(settingsProblem(STORED, settings({ allowFrom: [] }), V15)?.problem, "allowFromRequired");
    assert.equal(settingsProblem(EMPTY, settings({ listenAddresses: ["192.0.2.1"] }, EMPTY), V15)?.problem, "allowFromRequired");
    assert.equal(settingsProblem(EMPTY, settings({}, EMPTY), V15), null);
    assert.equal(
      settingsProblem(EMPTY, settings({ listenAddresses: ["192.0.2.1"], allowFrom: ["0.0.0.0/0"] }, EMPTY), V15),
      null,
    );
  });

  it("rejects a duplicate list value", () => {
    assert.deepEqual(settingsProblem(STORED, settings({ listenAddresses: ["2001:db8::1", "2001:DB8:0::1"] }), V15), { problem: "duplicate", params: { value: "2001:DB8:0::1" }, label: "listenAddresses", tab: "listener" });
  });

  it("removes the service with one op", () => {
    assert.deepEqual(removeForwardingOps(), [{ op: "delete_forwarding" }]);
  });
});

describe("name servers", () => {
  it("creates with and without a port, edits and clears the port", () => {
    assert.deepEqual(nameServerOps(null, { ip: " 8.8.8.8 ", port: "" }), [{ op: "set_name_server", value: "8.8.8.8" }]);
    assert.deepEqual(nameServerOps(null, { ip: "8.8.4.4", port: "5353" }), [
      { op: "set_name_server", value: "8.8.4.4" },
      { op: "set_name_server_port", value: "8.8.4.4,5353" },
    ]);
    assert.deepEqual(nameServerOps(STORED.name_servers[1], { ip: "1.1.1.1", port: "" }), [
      { op: "delete_name_server_port", value: "1.1.1.1" },
    ]);
    assert.deepEqual(nameServerOps(STORED.name_servers[1], { ip: "1.1.1.1", port: "053" }), []);
  });

  it("checks the IP, a duplicate and the port", () => {
    assert.equal(nameServerProblem(null, { ip: " ", port: "" }, STORED, V15.ranges)?.problem, "required");
    assert.equal(nameServerProblem(null, { ip: "9.9.9.9", port: "" }, STORED, V15.ranges)?.problem, "exists");
    assert.equal(nameServerProblem(null, { ip: "a,b", port: "" }, STORED, V15.ranges)?.problem, "comma");
    assert.equal(nameServerProblem(null, { ip: "8.8.8.8", port: "0" }, STORED, V15.ranges)?.problem, "range");
  });

  it("deletes one, or the node with the last one", () => {
    assert.deepEqual(deleteNameServerOps(STORED, "9.9.9.9"), [{ op: "delete_name_server", value: "9.9.9.9" }]);
    assert.deepEqual(deleteNameServerOps({ ...STORED, name_servers: [STORED.name_servers[0]] }, "9.9.9.9"), [
      { op: "delete_name_servers" },
    ]);
  });
});

describe("domain forwarders", () => {
  it("creates a forwarder", () => {
    assert.deepEqual(
      domainOps(null, { domain: " corp2 ", nameServers: [ns("10.0.0.2", "53"), ns("", "")], addnta: false, recursionDesired: true }),
      [
        { op: "set_domain_name_server", value: "corp2,10.0.0.2" },
        { op: "set_domain_name_server_port", value: "corp2,10.0.0.2,53" },
        { op: "set_domain_recursion_desired", value: "corp2" },
      ],
    );
  });

  it("diffs name servers by address and flags", () => {
    const draft = domainDraftFromConfig(FORWARDER);
    draft.nameServers = [ns("2001:db8::53", ""), ns("10.0.0.9", "")];
    draft.addnta = false;
    assert.deepEqual(domainOps(FORWARDER, draft), [
      { op: "delete_domain_name_server", value: "corp,10.0.0.1" },
      { op: "delete_domain_name_server_port", value: "corp,2001:DB8::53" },
      { op: "set_domain_name_server", value: "corp,10.0.0.9" },
      { op: "delete_domain_addnta", value: "corp" },
    ]);
    assert.deepEqual(domainOps(FORWARDER, domainDraftFromConfig(FORWARDER)), []);
  });

  it("needs a name server and rejects duplicates, commas and existing names", () => {
    const ranges = V15.ranges;
    assert.equal(domainProblem(FORWARDER, { ...domainDraftFromConfig(FORWARDER), nameServers: [] }, [], ranges)?.problem, "atLeastOne");
    assert.equal(domainProblem(null, { ...domainDraftFromConfig(null), domain: "corp" }, ["corp"], ranges)?.problem, "exists");
    assert.equal(domainProblem(null, { ...domainDraftFromConfig(null), domain: "a,b" }, [], ranges)?.problem, "comma");
    assert.equal(
      domainProblem(FORWARDER, { ...domainDraftFromConfig(FORWARDER), nameServers: [ns("10.0.0.1", ""), ns("10.0.0.1 ", "")] }, [], ranges)?.problem,
      "rowDuplicate",
    );
    assert.equal(
      domainProblem(FORWARDER, { ...domainDraftFromConfig(FORWARDER), nameServers: [ns("", "53")] }, [], ranges)?.problem,
      "rowRequired",
    );
    assert.equal(
      domainProblem(FORWARDER, { ...domainDraftFromConfig(FORWARDER), nameServers: [ns("10.0.0.1", "x")] }, [], ranges)?.problem,
      "rowRange",
    );
  });

  it("deletes one, or the node with the last one", () => {
    assert.deepEqual(deleteDomainOps(STORED, "corp"), [{ op: "delete_domains" }]);
    assert.deepEqual(
      deleteDomainOps({ ...STORED, domain_forwarders: [FORWARDER, { ...FORWARDER, domain: "x" }] }, "corp"),
      [{ op: "delete_domain", value: "corp" }],
    );
  });
});

function auth(mutate: (d: AuthDomainDraft) => void, from: AuthoritativeDomain | null = AUTH): AuthDomainDraft {
  const draft = authDomainDraftFromConfig(from);
  mutate(draft);
  return draft;
}

describe("authoritative domains", () => {
  it("emits nothing for an untouched edit", () => {
    assert.deepEqual(authDomainOps(AUTH, auth(() => {})), []);
  });

  it("creates every record type leaf by leaf", () => {
    const draft = authDomainDraftFromConfig({ ...AUTH, domain: "new" });
    const ops = authDomainOps(null, { ...draft, domain: "new" });
    assert.deepEqual(ops.slice(0, 1), [{ op: "set_authoritative_domain", value: "new" }]);
    const names = new Set(ops.map((o) => o.op));
    for (const op of [
      "set_auth_a_address", "set_auth_a_ttl", "set_auth_aaaa_address", "set_auth_cname_target",
      "set_auth_mx_server_priority", "set_auth_mx_server", "set_auth_txt_value", "set_auth_ns_target",
      "set_auth_ptr_target", "set_auth_naptr_rule", "set_auth_naptr_rule_order", "set_auth_naptr_rule_preference",
      "set_auth_naptr_rule_regexp", "set_auth_naptr_rule_service", "set_auth_naptr_rule_replacement",
      "set_auth_naptr_rule_lookup_srv", "set_auth_spf_value", "set_auth_srv_entry", "set_auth_srv_entry_hostname",
      "set_auth_srv_entry_port", "set_auth_srv_entry_priority", "set_auth_srv_entry_weight",
    ]) assert.ok(names.has(op), op);
    assert.ok(ops.some((o) => o.op === "set_auth_txt_value" && o.value === "new,@,v=a,b"));
    assert.ok(ops.some((o) => o.op === "set_auth_mx_server" && o.value === "new,@,mx2.lan"));
  });

  it("creates an empty domain", () => {
    assert.deepEqual(authDomainOps(null, { domain: "empty", disabled: true, records: authDomainDraftFromConfig(null).records }), [
      { op: "set_authoritative_domain", value: "empty" },
      { op: "set_authoritative_domain_disable", value: "empty" },
    ]);
  });

  it("diffs multi values, ttl and disable of a kept record", () => {
    assert.deepEqual(
      authDomainOps(AUTH, auth((d) => {
        d.records.a[0].values = ["192.0.2.2"];
        d.records.a[0].draft = "192.0.2.3";
        d.records.a[0].ttl = "";
        d.records.a[0].disabled = true;
        d.records.txt[0].values = ["v=a,b", "x"];
        d.records.ns[0].values = ["NS1.lan", "ns2.lan"];
      })),
      [
        { op: "delete_auth_a_address", value: "lan,www,192.0.2.1" },
        { op: "set_auth_a_address", value: "lan,www,192.0.2.3" },
        { op: "delete_auth_a_ttl", value: "lan,www" },
        { op: "set_auth_a_disable", value: "lan,www" },
        { op: "set_auth_txt_value", value: "lan,@,x" },
        { op: "set_auth_ns_target", value: "lan,sub,ns2.lan" },
      ],
    );
    assert.deepEqual(
      authDomainOps(AUTH, auth((d) => { d.records.txt[0].values = ["y"]; d.records.aaaa[0].ttl = "60"; })),
      [
        { op: "set_auth_aaaa_ttl", value: "lan,www,60" },
        { op: "delete_auth_txt_value", value: "lan,@,v=a,b" },
        { op: "set_auth_txt_value", value: "lan,@,y" },
      ],
    );
  });

  it("deletes removed records, the disable flag and every record type", () => {
    const ops = authDomainOps({ ...AUTH, disabled: true }, auth((d) => {
      d.disabled = false;
      for (const type of Object.keys(d.records) as (keyof typeof d.records)[]) d.records[type] = [];
    }, { ...AUTH, disabled: true }));
    assert.deepEqual(ops, [
      { op: "delete_authoritative_domain_disable", value: "lan" },
      { op: "delete_auth_a", value: "lan,www" },
      { op: "delete_auth_aaaa", value: "lan,www" },
      { op: "delete_auth_txt", value: "lan,@" },
      { op: "delete_auth_ns", value: "lan,sub" },
      { op: "delete_auth_cname", value: "lan,alias" },
      { op: "delete_auth_ptr", value: "lan,1" },
      { op: "delete_auth_spf", value: "lan,@" },
      { op: "delete_auth_mx", value: "lan,@" },
      { op: "delete_auth_naptr", value: "lan,sip" },
      { op: "delete_auth_srv", value: "lan,_sip._tcp" },
    ]);
  });

  it("renames a hostname as a new record plus the delete of the old one", () => {
    assert.deepEqual(
      authDomainOps(AUTH, auth((d) => { d.records.cname[0].hostname = "alias2"; })),
      [
        { op: "delete_auth_cname", value: "lan,alias" },
        { op: "set_auth_cname_target", value: "lan,alias2,www.lan" },
      ],
    );
  });

  it("replaces required single values and flags on every type", () => {
    const ops = authDomainOps(AUTH, auth((d) => {
      d.records.cname[0].value = "other.lan";
      d.records.ptr[0].value = "p.lan";
      d.records.spf[0].value = "v=spf1 a -all";
      for (const type of ["cname", "mx", "txt", "ns", "ptr", "naptr", "spf", "srv", "aaaa"] as const) {
        d.records[type][0].disabled = true;
        d.records[type][0].ttl = "5";
      }
    }));
    for (const type of ["aaaa", "cname", "mx", "txt", "ns", "ptr", "naptr", "spf", "srv"]) {
      assert.ok(ops.some((o) => o.op === `set_auth_${type}_disable`), type);
      assert.ok(ops.some((o) => o.op === `set_auth_${type}_ttl`), type);
    }
    assert.ok(ops.some((o) => o.op === "set_auth_cname_target" && o.value === "lan,alias,other.lan"));
    assert.ok(ops.some((o) => o.op === "set_auth_ptr_target" && o.value === "lan,1,p.lan"));
    assert.ok(ops.some((o) => o.op === "set_auth_spf_value" && o.value === "lan,@,v=spf1 a -all"));
    const off = { ...AUTH, records: Object.fromEntries(Object.entries(AUTH.records).map(([k, rows]) => [k, rows.map((r: { ttl: number | null }) => ({ ...r, ttl: 5, disabled: true }))])) } as AuthoritativeDomain;
    const cleared = authDomainOps(off, auth((d) => {
      for (const type of Object.keys(d.records) as (keyof typeof d.records)[]) {
        for (const r of d.records[type]) { r.ttl = ""; r.disabled = false; }
      }
    }, off));
    for (const type of ["a", "aaaa", "cname", "mx", "txt", "ns", "ptr", "naptr", "spf", "srv"]) {
      assert.ok(cleared.some((o) => o.op === `delete_auth_${type}_disable`), type);
      assert.ok(cleared.some((o) => o.op === `delete_auth_${type}_ttl`), type);
    }
  });

  it("diffs MX servers: add without priority, clear a priority, remove a server", () => {
    assert.deepEqual(
      authDomainOps(AUTH, auth((d) => {
        d.records.mx[0].servers = [{ ...emptyMxServer(), server: "mx1.lan", priority: "" }, { ...emptyMxServer(), server: "mx3.lan", priority: "" }, { ...emptyMxServer(), server: "mx4.lan", priority: "5" }];
      })),
      [
        { op: "delete_auth_mx_server", value: "lan,@,mx2.lan" },
        { op: "delete_auth_mx_server_priority", value: "lan,@,mx1.lan" },
        { op: "set_auth_mx_server", value: "lan,@,mx3.lan" },
        { op: "set_auth_mx_server_priority", value: "lan,@,mx4.lan,5" },
      ],
    );
  });

  it("diffs NAPTR rules leaf by leaf and never deletes service or replacement", () => {
    assert.deepEqual(
      authDomainOps(AUTH, auth((d) => {
        const r = d.records.naptr[0].rules[0];
        Object.assign(r, { order: "", preference: "", regexp: "", service: "E2U+sip", replacement: "x.lan", lookupA: true, lookupSrv: false, protocolSpecific: true, resolveUri: true });
        d.records.naptr[0].rules.push({ ...r, rule: "20" });
      })),
      [
        { op: "delete_auth_naptr_rule_order", value: "lan,sip,10" },
        { op: "delete_auth_naptr_rule_preference", value: "lan,sip,10" },
        { op: "delete_auth_naptr_rule_regexp", value: "lan,sip,10" },
        { op: "set_auth_naptr_rule_service", value: "lan,sip,10,E2U+sip" },
        { op: "set_auth_naptr_rule_replacement", value: "lan,sip,10,x.lan" },
        { op: "set_auth_naptr_rule_lookup_a", value: "lan,sip,10" },
        { op: "delete_auth_naptr_rule_lookup_srv", value: "lan,sip,10" },
        { op: "set_auth_naptr_rule_protocol_specific", value: "lan,sip,10" },
        { op: "set_auth_naptr_rule_resolve_uri", value: "lan,sip,10" },
        { op: "set_auth_naptr_rule", value: "lan,sip,20" },
        { op: "set_auth_naptr_rule_service", value: "lan,sip,20,E2U+sip" },
        { op: "set_auth_naptr_rule_replacement", value: "lan,sip,20,x.lan" },
        { op: "set_auth_naptr_rule_lookup_a", value: "lan,sip,20" },
        { op: "set_auth_naptr_rule_protocol_specific", value: "lan,sip,20" },
        { op: "set_auth_naptr_rule_resolve_uri", value: "lan,sip,20" },
      ],
    );
    const withTwo = { ...AUTH, records: { ...AUTH.records, naptr: [{ ...AUTH.records.naptr[0], rules: [AUTH.records.naptr[0].rules[0], { ...AUTH.records.naptr[0].rules[0], rule: "20" }] }] } };
    assert.deepEqual(
      authDomainOps(withTwo, auth((d) => { d.records.naptr[0].rules.pop(); }, withTwo)),
      [{ op: "delete_auth_naptr_rule", value: "lan,sip,20" }],
    );
  });

  it("diffs SRV entries and never deletes hostname or port", () => {
    assert.deepEqual(
      authDomainOps(AUTH, auth((d) => {
        d.records.srv[0].entries[0] = { ...emptySrvEntry(), entry: "0", hostname: "b.lan", port: "5061", priority: "", weight: "" };
        d.records.srv[0].entries.push({ ...emptySrvEntry(), entry: "1", hostname: "c.lan", port: "1", priority: "", weight: "" });
      })),
      [
        { op: "set_auth_srv_entry_hostname", value: "lan,_sip._tcp,0,b.lan" },
        { op: "set_auth_srv_entry_port", value: "lan,_sip._tcp,0,5061" },
        { op: "delete_auth_srv_entry_priority", value: "lan,_sip._tcp,0" },
        { op: "delete_auth_srv_entry_weight", value: "lan,_sip._tcp,0" },
        { op: "set_auth_srv_entry", value: "lan,_sip._tcp,1" },
        { op: "set_auth_srv_entry_hostname", value: "lan,_sip._tcp,1,c.lan" },
        { op: "set_auth_srv_entry_port", value: "lan,_sip._tcp,1,1" },
      ],
    );
    const withTwo = { ...AUTH, records: { ...AUTH.records, srv: [{ ...AUTH.records.srv[0], entries: [AUTH.records.srv[0].entries[0], { ...AUTH.records.srv[0].entries[0], entry: "1" }] }] } };
    assert.deepEqual(
      authDomainOps(withTwo, auth((d) => { d.records.srv[0].entries.shift(); }, withTwo)),
      [{ op: "delete_auth_srv_entry", value: "lan,_sip._tcp,0" }],
    );
  });

  it("a text leaf of digits with a leading zero is sent as typed", () => {
    const rule = AUTH.records.naptr[0].rules[0].rule;
    const entry = AUTH.records.srv[0].entries[0].entry;
    assert.deepEqual(
      authDomainOps(AUTH, auth((d) => {
        d.records.naptr[0].rules[0].service = "007";
        d.records.naptr[0].rules[0].replacement = "0042";
        d.records.srv[0].entries[0].hostname = "007";
      })),
      [
        { op: "set_auth_naptr_rule_service", value: `lan,sip,${rule},007` },
        { op: "set_auth_naptr_rule_replacement", value: `lan,sip,${rule},0042` },
        { op: "set_auth_srv_entry_hostname", value: `lan,_sip._tcp,${entry},007` },
      ],
    );
  });

  it("a loaded NAPTR rule or SRV entry with a padded tag id is named as stored", () => {
    const rule = AUTH.records.naptr[0].rules[0];
    const entry = AUTH.records.srv[0].entries[0];
    const padded: AuthoritativeDomain = {
      ...AUTH,
      records: {
        ...AUTH.records,
        naptr: [{ ...AUTH.records.naptr[0], rules: [{ ...rule, rule: "010" }, { ...rule, rule: "020" }] }],
        srv: [{ ...AUTH.records.srv[0], entries: [{ ...entry, entry: "007" }, { ...entry, entry: "008" }] }],
      },
    };
    assert.deepEqual(authDomainOps(padded, auth(() => {}, padded)), []);
    // Retyped plain, the rows are the stored ones: nothing to send.
    assert.deepEqual(
      authDomainOps(padded, auth((d) => {
        d.records.naptr[0].rules[0].rule = "10";
        d.records.naptr[0].rules[1].rule = " 20 ";
        d.records.srv[0].entries[0].entry = "7";
        d.records.srv[0].entries[1].entry = "0008";
      }, padded)),
      [],
    );
    // A child edit and a delete name the stored id; a new row is sent without its zeros.
    assert.deepEqual(
      authDomainOps(padded, auth((d) => {
        const rules = d.records.naptr[0].rules;
        rules[0] = { ...rules[0], rule: "10", order: "0200", regexp: "", lookupA: true };
        rules[1] = { ...rules[1], rule: "030" };
        const entries = d.records.srv[0].entries;
        entries[0] = { ...entries[0], entry: "7", port: "05061", weight: "" };
        entries[1] = { ...entries[1], entry: "09" };
      }, padded)),
      [
        { op: "delete_auth_naptr_rule", value: "lan,sip,020" },
        { op: "set_auth_naptr_rule_order", value: "lan,sip,010,200" },
        { op: "delete_auth_naptr_rule_regexp", value: "lan,sip,010" },
        { op: "set_auth_naptr_rule_lookup_a", value: "lan,sip,010" },
        { op: "set_auth_naptr_rule", value: "lan,sip,30" },
        { op: "set_auth_naptr_rule_order", value: "lan,sip,30,100" },
        { op: "set_auth_naptr_rule_preference", value: "lan,sip,30,10" },
        { op: "set_auth_naptr_rule_regexp", value: "lan,sip,30,!a!b!" },
        { op: "set_auth_naptr_rule_service", value: "lan,sip,30,SIP+D2U" },
        { op: "set_auth_naptr_rule_replacement", value: "lan,sip,30,sip.lan" },
        { op: "set_auth_naptr_rule_lookup_srv", value: "lan,sip,30" },
        { op: "delete_auth_srv_entry", value: "lan,_sip._tcp,008" },
        { op: "set_auth_srv_entry_port", value: "lan,_sip._tcp,007,5061" },
        { op: "delete_auth_srv_entry_weight", value: "lan,_sip._tcp,007" },
        { op: "set_auth_srv_entry", value: "lan,_sip._tcp,9" },
        { op: "set_auth_srv_entry_hostname", value: "lan,_sip._tcp,9,sip.lan" },
        { op: "set_auth_srv_entry_port", value: "lan,_sip._tcp,9,5060" },
        { op: "set_auth_srv_entry_priority", value: "lan,_sip._tcp,9,10" },
        { op: "set_auth_srv_entry_weight", value: "lan,_sip._tcp,9,5" },
      ],
    );
    // A new row whose id pads a loaded one is the duplicate problem.
    const dupRule = authDomainProblem(padded, auth((d) => {
      d.records.naptr[0].rules.push({ ...d.records.naptr[0].rules[0], rule: "10" });
    }, padded), [], V15.ranges);
    assert.deepEqual([dupRule?.problem, dupRule?.label, dupRule?.params.value], ["rowDuplicate", "rules", "10"]);
    const dupEntry = authDomainProblem(padded, auth((d) => {
      d.records.srv[0].entries.push({ ...d.records.srv[0].entries[0], entry: "7" });
    }, padded), [], V15.ranges);
    assert.deepEqual([dupEntry?.problem, dupEntry?.label, dupEntry?.params.value], ["rowDuplicate", "entries", "7"]);
    // The stored spelling belongs to its own record: the same id under a new hostname is a new row.
    assert.deepEqual(
      authDomainOps(padded, auth((d) => { d.records.srv[0].hostname = "_sip._udp"; d.records.srv[0].entries.pop(); }, padded))
        .filter((x) => x.op === "set_auth_srv_entry" || x.op === "delete_auth_srv"),
      [{ op: "delete_auth_srv", value: "lan,_sip._tcp" }, { op: "set_auth_srv_entry", value: "lan,_sip._udp,7" }],
    );
  });

  it("the check and the emit agree on a padded tag id or leaf", () => {
    const fresh = (mutate: (d: AuthDomainDraft) => void) => {
      const d = auth(() => {}, AUTH);
      d.domain = "new";
      mutate(d);
      return d;
    };
    const eleven = fresh((d) => {
      d.records.naptr[0].rules[0].rule = "00000000005";
      d.records.srv[0].entries[0].entry = "00000000005";
      d.records.srv[0].entries[0].port = "00000005060";
    });
    assert.equal(authDomainProblem(null, eleven, [], V15.ranges), null);
    const sent = authDomainOps(null, eleven);
    assert.ok(sent.some((x) => x.op === "set_auth_naptr_rule" && x.value === "new,sip,5"));
    assert.ok(sent.some((x) => x.op === "set_auth_srv_entry" && x.value === "new,_sip._tcp,5"));
    assert.ok(sent.some((x) => x.op === "set_auth_srv_entry_port" && x.value === "new,_sip._tcp,5,5060"));
    assert.equal(sent.some((x) => (x.value ?? "").includes("0000")), false);
    assert.equal(authDomainProblem(null, fresh((d) => { d.records.naptr[0].rules[0].rule = "065535"; }), [], V15.ranges), null);
    assert.equal(authDomainProblem(null, fresh((d) => { d.records.naptr[0].rules[0].rule = "065536"; }), [], V15.ranges)?.problem, "rowRange");
    assert.equal(authDomainProblem(null, fresh((d) => { d.records.srv[0].entries[0].entry = "065536"; }), [], V15.ranges)?.problem, "rowRange");
  });

  it("checks the lab's required leaves and the save rules", () => {
    const r = V15.ranges;
    const p = (mutate: (d: AuthDomainDraft) => void) => authDomainProblem(AUTH, auth(mutate), ["lan"], r);
    assert.deepEqual(p((d) => { d.records.a[0].values = []; }), { problem: "atLeastOne", params: { name: "A www" }, label: "addresses", tab: "a" });
    assert.equal(p((d) => { d.records.naptr[0].rules[0].service = " "; })?.label, "service");
    assert.equal(p((d) => { d.records.naptr[0].rules[0].replacement = ""; })?.label, "replacement");
    assert.equal(p((d) => { d.records.srv[0].entries[0].hostname = ""; })?.label, "hostname");
    assert.equal(p((d) => { d.records.srv[0].entries[0].port = ""; })?.label, "port");
    assert.equal(p((d) => { d.records.cname[0].value = ""; })?.problem, "rowRequired");
    assert.equal(p((d) => { d.records.mx[0].servers = []; })?.problem, "atLeastOne");
    assert.equal(p((d) => { d.records.mx[0].servers[0].priority = "1000"; })?.problem, "rowRange");
    assert.equal(p((d) => { d.records.mx[0].servers[0].server = "a,b"; })?.problem, "rowComma");
    assert.equal(p((d) => { d.records.a.push({ ...d.records.a[0] }); })?.problem, "rowDuplicate");
    assert.equal(p((d) => { d.records.a[0].ttl = "1e3"; })?.problem, "rowRange");
    assert.equal(p((d) => { d.records.a[0].hostname = ""; })?.problem, "rowRequired");
    assert.equal(p((d) => { d.records.ptr.push(emptyRecord("ptr")); }), null);
    // Blank rows the user added (each with its own row id) drop out.
    assert.equal(p((d) => {
      d.records.mx[0].servers.push(emptyMxServer());
      d.records.naptr[0].rules.push(emptyNaptrRule());
      d.records.srv[0].entries.push(emptySrvEntry());
    }), null);
    assert.equal(authDomainProblem(null, auth(() => {}, null), ["lan"], r)?.label, "zone");
    assert.equal(authDomainProblem(null, auth(() => {}, null), ["lan"], r)?.problem, "required");
    assert.equal(authDomainProblem(null, { ...auth(() => {}, null), domain: "lan" }, ["lan"], r)?.label, "zone");
    assert.equal(authDomainProblem(null, { ...auth(() => {}, null), domain: "lan" }, ["lan"], r)?.problem, "exists");
    assert.equal(p(() => {}), null);
  });

  it("deletes one domain, or the node with the last one", () => {
    assert.deepEqual(deleteAuthDomainOps(STORED, "lan"), [{ op: "delete_authoritative_domains" }]);
    assert.deepEqual(
      deleteAuthDomainOps({ ...STORED, authoritative_domains: [AUTH, { ...AUTH, domain: "b" }] }, "lan"),
      [{ op: "delete_authoritative_domain", value: "lan" }],
    );
  });
});

describe("zone cache", () => {
  it("creates a zone with options", () => {
    assert.deepEqual(
      zoneCacheOps(null, { ...zoneCacheDraftFromConfig(null), zone: "z", source: "axfr", axfr: "192.0.2.53", zonemd: "require", refreshInterval: "60", retryInterval: "5" }),
      [
        { op: "set_zone_cache_axfr", value: "z,192.0.2.53" },
        { op: "set_zone_cache_refresh_interval", value: "z,60" },
        { op: "set_zone_cache_retry_interval", value: "z,5" },
        { op: "set_zone_cache_zonemd", value: "z,require" },
      ],
    );
  });

  it("switches the source in one batch and clears options", () => {
    assert.deepEqual(
      zoneCacheOps(ZONE, { ...zoneCacheDraftFromConfig(ZONE), source: "axfr", axfr: "192.0.2.1", dnssec: "", maxZoneSize: "", refreshOnReload: false, timeout: "" }),
      [
        { op: "delete_zone_cache_url", value: "example.com" },
        { op: "set_zone_cache_axfr", value: "example.com,192.0.2.1" },
        { op: "delete_zone_cache_dnssec", value: "example.com" },
        { op: "delete_zone_cache_max_zone_size", value: "example.com" },
        { op: "delete_zone_cache_refresh_on_reload", value: "example.com" },
        { op: "delete_zone_cache_timeout", value: "example.com" },
      ],
    );
    const axfr = { ...ZONE, source_url: null, source_axfr: "192.0.2.1", options: { ...ZONE.options, refresh_interval: 5, retry_interval: 5, zonemd: "ignore" } };
    assert.deepEqual(
      zoneCacheOps(axfr, { ...zoneCacheDraftFromConfig(axfr), source: "url", url: "https://x/z", refreshInterval: "", retryInterval: "", zonemd: "" }),
      [
        { op: "delete_zone_cache_axfr", value: "example.com" },
        { op: "set_zone_cache_url", value: "example.com,https://x/z" },
        { op: "delete_zone_cache_refresh_interval", value: "example.com" },
        { op: "delete_zone_cache_retry_interval", value: "example.com" },
        { op: "delete_zone_cache_zonemd", value: "example.com" },
      ],
    );
    assert.deepEqual(zoneCacheOps(ZONE, zoneCacheDraftFromConfig(ZONE)), []);
  });

  it("checks the source, the ranges and the name", () => {
    const r = V15.ranges;
    assert.equal(zoneCacheProblem(ZONE, { ...zoneCacheDraftFromConfig(ZONE), url: " " }, [], r)?.label, "url");
    assert.equal(zoneCacheProblem(ZONE, { ...zoneCacheDraftFromConfig(ZONE), retryInterval: "0" }, [], r)?.label, "retryInterval");
    assert.equal(zoneCacheProblem(null, { ...zoneCacheDraftFromConfig(ZONE) }, ["example.com"], r)?.problem, "exists");
    assert.equal(zoneCacheProblem(null, { ...zoneCacheDraftFromConfig(ZONE), zone: "a,b" }, [], r)?.problem, "comma");
  });

  it("deletes one zone, or the node with the last one", () => {
    assert.deepEqual(deleteZoneCacheOps(STORED, "example.com"), [{ op: "delete_zone_caches" }]);
    assert.deepEqual(
      deleteZoneCacheOps({ ...STORED, zone_caches: [ZONE, { ...ZONE, zone: "b" }] }, "example.com"),
      [{ op: "delete_zone_cache", value: "example.com" }],
    );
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
  it("posts each save and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      assert.deepEqual(await dnsForwardingService.saveSettings(STORED, settings(), V15), { success: true });
      await dnsForwardingService.saveSettings(STORED, settings({ port: " 5353 " }), V15);
      await dnsForwardingService.deleteZoneCache(STORED, "example.com");
      await dnsForwardingService.removeForwarding();
      assert.deepEqual(
        stub.calls.map(([path, body]) => [path, (body as { operations: BatchOperation[] }).operations]),
        [
          ["/vyos/dns-forwarding/batch", [{ op: "set_port", value: "5353" }]],
          ["/vyos/dns-forwarding/batch", [{ op: "delete_zone_caches" }]],
          ["/vyos/dns-forwarding/batch", [{ op: "delete_forwarding" }]],
        ],
      );
    } finally {
      stub.restore();
    }
  });

  it("throws the device error, with no English fallback, on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: null });
    try {
      await assert.rejects(dnsForwardingService.removeForwarding(), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      stub.restore();
    }
  });

  it("routes a save through batchConfigure on a stubbed service", async () => {
    const service = Object.create(dnsForwardingService) as typeof dnsForwardingService;
    const sent: BatchOperation[][] = [];
    service.batchConfigure = async (operations: BatchOperation[]) => {
      sent.push(operations);
      return { success: true };
    };
    await service.saveDomain(FORWARDER, { ...domainDraftFromConfig(FORWARDER), nameServers: [ns(" 10.0.0.1 ", " 053 "), ns("2001:db8::53", "5353")] });
    await service.saveAuthDomain(AUTH, auth((d) => { d.records.a[0].values = [" 192.0.2.1 ", "192.0.2.2"]; d.records.a[0].ttl = "0300"; }));
    await service.saveNameServer(null, { ip: " 192.0.2.53 ", port: " " });
    assert.deepEqual(sent, [
      [{ op: "set_domain_name_server_port", value: "corp,10.0.0.1,53" }],
      [],
      [{ op: "set_name_server", value: "192.0.2.53" }],
    ]);
  });
});

describe("auth-domain record chip editors", () => {
  it("keep both writes of an add: the new value and the cleared add box, in either order", () => {
    const draft = auth((d) => { d.records.a[0].draft = "192.0.2.9"; });
    const values = [...draft.records.a[0].values, "192.0.2.9"];
    for (const order of [[{ values }, { draft: "" }], [{ draft: "" }, { values }]]) {
      const next = order.reduce((d, patch) => authDomainRowPatched(d, "a", 0, patch), draft);
      assert.deepEqual(next.records.a[0], { ...draft.records.a[0], values, draft: "" });
      assert.deepEqual(next.records.aaaa, draft.records.aaaa);
    }
    // The dialog patches a row from the draft as it is then, not from the rows it rendered.
    const modal = readFileSync(fileURLToPath(new URL("../../components/service/dns-forwarding/DNSForwardingAuthDomainModal.tsx", import.meta.url)), "utf8");
    assert.ok(modal.includes("setDraft((prev) => authDomainRowPatched(prev, type, index, patch));"));
    assert.ok(!modal.includes("setRows(type, rowsOf(type).map("));
  });
});
