import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";
import {
  BABEL_TABS, BFD_TABS, CGNAT_TABS, DHCP_SERVER_TABS, GLOBAL_OPTION_CARDS, HAPROXY_DETAIL_TABS, HAPROXY_TABS, HIGH_AVAILABILITY_TABS,
  IPOE_SERVER_TABS, IPSEC_TABS, ISIS_TABS, L2TP_TABS, MPLS_TABS, NAT66_TYPES, NAT_TYPES, OPENFABRIC_TABS, OSPF_TABS, OSPFV3_TABS,
  PKI_TABS, PPPOE_SERVER_TABS, RIP_TABS, RIPNG_TABS, ROUTE_FAMILIES, ROUTE_POLICY_TYPES, RPKI_TABS, STATIC_ROUTE_TABS,
  SYSTEM_SETTINGS_TABS, TRAFFIC_ENGINEERING_TABS, VLAN_LEVELS, VLAN_PARENTS,
  administrationTabFromSearch, bgpTabFromSearch, conntrackSectionFromSearch, containerTabFromSearch,
} from "@/lib/query-tabs";
import { GROUP_TYPES } from "@/lib/api/firewall-groups-save-ops";
import { ALL_VPP_SUB_TYPES } from "@/lib/api/vpp-save-ops";
import { FeatureGroup } from "@/lib/api/user-management";
import { INTERFACE_TYPE_FEATURES } from "@/lib/interface-types";
import { PAGE_FEATURES } from "@/lib/page-features";
import { navigation } from "@/lib/navigation";
import { configSources } from "./config-sources";
import { englishSearchI18n } from "./i18n";
import { buildNavigationIndex } from "./navigation-index";
import type { SearchResult } from "./types";

// Every search hit and menu section opens the tab of the page that shows it. A page falls back to
// its first tab for a name it does not know, so a wrong link is silent.

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const triggers = (path: string) => [...read(path).matchAll(/<TabsTrigger\s+value="([^"]+)"/g)].map((match) => match[1]);
const panes = (path: string) => [...read(path).matchAll(/\{activeTab === "([^"]+)" && \(/g)].map((match) => match[1]);
/** The ids of a page's `{ id: "...", ... permission: ... }` list. */
const listed = (path: string) => [...read(path).matchAll(/\{ id: "([^"]+)"[^\n]*permission/g)].map((match) => match[1]);

const get = (params: URLSearchParams) => (key: string) => params.get(key);

describe("the tab lists links are checked against", () => {
  // Each screen, its tabs as it draws them, and how it reads the link.
  const SCREENS: Array<[path: string, drawn: string[] | null, tabs: readonly string[], hook: string]> = [
    ...([
      ["app/system/settings/page.tsx", SYSTEM_SETTINGS_TABS, "SYSTEM_SETTINGS_TABS"],
      ["app/vpn/l2tp/page.tsx", L2TP_TABS, "L2TP_TABS"],
      ["app/vpn/ipsec/page.tsx", IPSEC_TABS, "IPSEC_TABS"],
      ["app/pki/page.tsx", PKI_TABS, "PKI_TABS"],
      ["app/service/pppoe-server/page.tsx", PPPOE_SERVER_TABS, "PPPOE_SERVER_TABS"],
      ["app/service/ipoe-server/page.tsx", IPOE_SERVER_TABS, "IPOE_SERVER_TABS"],
      ["app/routing/static-failover/static-routes/page.tsx", STATIC_ROUTE_TABS, 'STATIC_ROUTE_TABS, { param: "section" }'],
      ["components/service/dhcp-server/DHCPServerContent.tsx", DHCP_SERVER_TABS, 'DHCP_SERVER_TABS, { param: "section" }'],
      ["components/load-balancing/HAProxyContent.tsx", HAPROXY_TABS, "HAPROXY_TABS"],
      ["components/load-balancing/HAProxyBackendDetail.tsx", HAPROXY_DETAIL_TABS, "HAPROXY_DETAIL_TABS"],
      ["components/load-balancing/HAProxyServiceDetail.tsx", HAPROXY_DETAIL_TABS, "HAPROXY_DETAIL_TABS"],
      ["components/ospf/OspfContent.tsx", OSPF_TABS, 'OSPF_TABS, { of: { protocol: "ospf" } }'],
      ["components/ospfv3/Ospfv3Content.tsx", OSPFV3_TABS, 'OSPFV3_TABS, { of: { protocol: "ospfv3" } }'],
      ["components/isis/IsisContent.tsx", ISIS_TABS, 'ISIS_TABS, { of: { protocol: "isis" } }'],
      ["components/rip/RipContent.tsx", RIP_TABS, 'RIP_TABS, { of: { protocol: "rip" } }'],
      ["components/ripng/RipngContent.tsx", RIPNG_TABS, 'RIPNG_TABS, { of: { protocol: "ripng" } }'],
      ["components/babel/BabelContent.tsx", BABEL_TABS, 'BABEL_TABS, { of: { protocol: "babel" } }'],
      ["components/openfabric/OpenfabricContent.tsx", OPENFABRIC_TABS, 'OPENFABRIC_TABS, { of: { protocol: "openfabric" } }'],
      ["components/bfd/BfdContent.tsx", BFD_TABS, 'BFD_TABS, { of: { section: "bfd" } }'],
      ["components/mpls/MplsContent.tsx", MPLS_TABS, 'MPLS_TABS, { of: { section: "mpls" } }'],
    ] as const).map(([path, tabs, hook]): [string, string[], readonly string[], string] => [path, triggers(path), tabs, hook]),
    ...([
      ["components/rpki/RpkiContent.tsx", RPKI_TABS, 'RPKI_TABS, { of: { section: "rpki" } }'],
      ["components/traffic-engineering/TrafficEngineeringContent.tsx", TRAFFIC_ENGINEERING_TABS, 'TRAFFIC_ENGINEERING_TABS, { of: { section: "traffic-engineering" } }'],
      ["components/network/CGNATView.tsx", CGNAT_TABS, 'CGNAT_TABS, { of: { type: "cgnat" } }'],
    ] as const).map(([path, tabs, hook]): [string, string[], readonly string[], string] => [path, panes(path), tabs, hook]),
    ["app/network/nat/page.tsx", [...new Set([...read("app/network/nat/page.tsx").matchAll(/pickType\("([^"]+)"\)/g)].map((match) => match[1]))], NAT_TYPES, 'NAT_TYPES, { param: "type" }'],
    ["app/network/nat66/page.tsx", [...read("app/network/nat66/page.tsx").matchAll(/setSelectedType\("([^"]+)"\)/g)].map((match) => match[1]), NAT66_TYPES, 'NAT66_TYPES, { param: "type" }'],
    ["app/policies/access-list/page.tsx", null, ROUTE_FAMILIES, 'ROUTE_FAMILIES, { param: "section" }'],
    ["app/policies/prefix-list/page.tsx", null, ROUTE_FAMILIES, 'ROUTE_FAMILIES, { param: "section" }'],
    ["app/policies/local-route/page.tsx", null, ROUTE_FAMILIES, 'ROUTE_FAMILIES, { param: "section" }'],
    ["app/policies/route/page.tsx", null, ROUTE_POLICY_TYPES, 'ROUTE_POLICY_TYPES, { param: "section" }'],
    ["app/routing/static-failover/static-routes/page.tsx", null, ROUTE_FAMILIES, 'ROUTE_FAMILIES, { param: "family" }'],
    ["app/network/interfaces/page.tsx", triggers("app/network/interfaces/page.tsx").slice(0, 2), VLAN_PARENTS, 'VLAN_PARENTS, { param: "vlanParent", of: { type: "vlan" } }'],
    ["app/network/interfaces/page.tsx", triggers("app/network/interfaces/page.tsx").slice(2), VLAN_LEVELS, 'VLAN_LEVELS, { param: "vlanSubTab", of: { type: "vlan" } }'],
    ["app/network/interfaces/page.tsx", null, ALL_VPP_SUB_TYPES, 'ALL_VPP_SUB_TYPES, { param: "vppSubTab", of: { type: "vpp" } }'],
  ];
  for (const [path, drawn, tabs, hook] of SCREENS) {
    it(`${path} draws these tabs and opens on the one its link names: ${hook}`, () => {
      if (drawn) assert.deepEqual(drawn, [...tabs]);
      assert.ok(read(path).includes(`useLinkedSection(${hook})`));
    });
  }

  it("open a page of several protocols on the one its link names", () => {
    assert.match(read("app/routing/multicast/page.tsx"), /shownSection\([^;]*, searchParams\.get\("section"\), link, pick\)/);
    for (const [path, param] of [["unicast-protocols", "protocol"], ["infrastructure", "section"]]) {
      const page = read(`app/routing/${path}/page.tsx`);
      assert.ok(page.includes(`const asked = searchParams.get("${param}");`), path);
      assert.match(page, /shownSection\([^;]*, asked, link, pick\)/, path);
    }
  });

  it("keep a rule or route dialog on the list it was opened for when a link switches the page", () => {
    const page = read("app/network/nat66/page.tsx");
    assert.match(page, /ruleType=\{ruleSubject\.type\}\n\s*editingRule=\{ruleSubject\.rule\}/);
    assert.match(page, /nextRuleNumber=\{nextNumber\(ruleSubject\.type\)\}/);
    const routes = read("app/routing/static-failover/static-routes/page.tsx");
    assert.match(routes, /family=\{routeSubject\.family\}\n\s*existing=\{routeSubject\.route\}/);
    assert.match(routes, /configured=\{routesOf\(routeSubject\.family\)\.map\(/);
  });

  it("name the tabs of High Availability and the cards of Global Options", () => {
    assert.deepEqual(triggers("components/high-availability/HighAvailabilityContent.tsx"), [...HIGH_AVAILABILITY_TABS]);
    for (const card of GLOBAL_OPTION_CARDS) assert.ok(read("app/firewall/global-options/page.tsx").includes(`<Card id="${card}">`), card);
  });
});

/** Whether a page shows what a parameter of its link names. */
type Reader = (params: URLSearchParams, value: string) => boolean;
const oneOf = (values: readonly string[]): Reader => (_params, value) => values.includes(value);
const reads = (from: (key: (name: string) => string | null) => string | null): Reader => (params) => from(get(params)) !== null;

const FAMILIES = oneOf(ROUTE_FAMILIES);
const PROTOCOL_TABS: Record<string, Reader> = {
  bgp: reads(bgpTabFromSearch),
  ospf: oneOf(OSPF_TABS),
  ospfv3: oneOf(OSPFV3_TABS),
  isis: oneOf(ISIS_TABS),
  rip: oneOf(RIP_TABS),
  ripng: oneOf(RIPNG_TABS),
  babel: oneOf(BABEL_TABS),
  openfabric: oneOf(OPENFABRIC_TABS),
};
const INFRASTRUCTURE_TABS: Record<string, Reader> = {
  bfd: oneOf(BFD_TABS),
  mpls: oneOf(MPLS_TABS),
  rpki: oneOf(RPKI_TABS),
  "traffic-engineering": oneOf(TRAFFIC_ENGINEERING_TABS),
};
const tabOf = (param: string, tabs: Record<string, Reader>): Reader => (params, value) =>
  tabs[params.get(param) ?? ""]?.(params, value) ?? false;

const cards = (path: string): Reader => (_params, value) => read(path).includes(`id="${value}"`);

const PAGES: Record<string, Record<string, Reader>> = {
  "/firewall/policies": { section: FAMILIES, view: oneOf(["custom-chains"]), custom: oneOf(["1"]), chain: () => true },
  "/firewall/global-options": { section: oneOf(GLOBAL_OPTION_CARDS), field: () => true },
  "/network/interfaces": {
    type: oneOf(Object.keys(INTERFACE_TYPE_FEATURES)),
    vlanParent: oneOf(VLAN_PARENTS),
    vlanSubTab: oneOf(VLAN_LEVELS),
    vppSubTab: oneOf(ALL_VPP_SUB_TYPES),
  },
  "/network/nat": {
    type: oneOf(NAT_TYPES),
    tab: tabOf("type", { cgnat: oneOf(CGNAT_TABS) }),
  },
  "/network/nat66": { type: oneOf(NAT66_TYPES) },
  "/network/high-availability": { tab: oneOf(HIGH_AVAILABILITY_TABS) },
  "/service/dhcp-server": { section: oneOf(DHCP_SERVER_TABS) },
  "/service/suricata": { section: cards("components/service/suricata/SuricataEditor.tsx") },
  "/routing/unicast-protocols": {
    protocol: oneOf(listed("app/routing/unicast-protocols/page.tsx")),
    tab: tabOf("protocol", PROTOCOL_TABS),
  },
  "/routing/infrastructure": {
    section: oneOf(listed("app/routing/infrastructure/page.tsx")),
    tab: tabOf("section", INFRASTRUCTURE_TABS),
  },
  "/routing/multicast": { section: oneOf(listed("app/routing/multicast/page.tsx")) },
  "/routing/static-failover/static-routes": { section: oneOf(STATIC_ROUTE_TABS), family: FAMILIES },
  "/pki": { tab: oneOf(PKI_TABS) },
  "/policies/access-list": { section: FAMILIES },
  "/policies/prefix-list": { section: FAMILIES },
  "/policies/local-route": { section: FAMILIES },
  "/policies/route": { section: oneOf(ROUTE_POLICY_TYPES) },
  "/vpn/ipsec": { tab: oneOf(IPSEC_TABS) },
  "/vpn/l2tp": { tab: oneOf(L2TP_TABS) },
  "/load-balancing/haproxy": { tab: oneOf(HAPROXY_TABS) },
  "/load-balancing/haproxy/backend/be": { tab: oneOf(HAPROXY_DETAIL_TABS) },
  "/load-balancing/haproxy/service/fe": { tab: oneOf(HAPROXY_DETAIL_TABS) },
  "/monitoring": { command: oneOf(["monitor_traffic", "monitor_log", "show_log_tail"]) },
  "/system/settings": { tab: oneOf(SYSTEM_SETTINGS_TABS), section: reads(conntrackSectionFromSearch) },
  "/system/containers": { tab: reads(containerTabFromSearch) },
  "/administration": { section: reads(administrationTabFromSearch) },
  // #2380: the VRF page has these tabs but reads no parameter yet, neither the VRF nor its tab.
  "/network/vrf": { vrf: () => true, tab: oneOf(triggers("components/vrf/VrfContent.tsx")) },
};

/** The parameters of a link its page shows nothing for. */
function lost(href: string): string[] {
  const { pathname, searchParams } = new URL(href, "http://x");
  return [...searchParams]
    .filter(([key, value]) => !PAGES[pathname]?.[key]?.(searchParams, value))
    .map(([key, value]) => `${href}: ${key}=${value}`);
}

describe("menu and field links", () => {
  it("name only what their page shows", () => {
    const hrefs = buildNavigationIndex().map((result) => result.href ?? "");
    assert.ok(hrefs.filter((href) => href.includes("?")).length > 100);
    assert.deepEqual(hrefs.flatMap(lost), []);
  });

  it("name only what the Administration page shows, which the index leaves out on a router of its own", () => {
    const sections = navigation.filter((item) => item.href === "/administration").flatMap((item) => item.sections ?? []);
    assert.ok(sections.length > 1);
    for (const { searchParams } of sections) assert.deepEqual(lost(`/administration?${new URLSearchParams(searchParams)}`), []);
  });

  it("open the tab of the System page that holds the field", () => {
    const href = (id: string) => buildNavigationIndex().find((result) => result.id === id)?.href;
    for (const id of ["ui-system-watchdog-timeout", "ui-system-frr-profile", "ui-system-config-commit-revisions"]) {
      assert.equal(href(id), "/system/settings?tab=advanced", id);
    }
    for (const id of ["ui-system-pre-login-banner", "ui-system-post-login-banner"]) {
      assert.equal(href(id), "/system/settings?tab=users", id);
    }
  });
});

describe("config hits", () => {
  const CASES: Record<string, Array<[string, Record<string, string>]>> = {
    "system-settings": [
      ["", { tab: "general" }],
      ["domain_name", { tab: "general" }],
      ["login.timeout", { tab: "users" }],
      ["max_login_session", { tab: "users" }],
      ["login_radius.security_mode", { tab: "users" }],
      ["syslog.remote_hosts.0.port", { tab: "syslog" }],
      ["syslog.users.0", { tab: "syslog" }],
      ["syslog_marker.interval", { tab: "syslog" }],
      ["conntrack.table_size", { tab: "conntrack", section: "table-sizes" }],
      ["conntrack.hash_size", { tab: "conntrack", section: "table-sizes" }],
      ["conntrack.tcp_loose", { tab: "conntrack", section: "tcp-settings" }],
      ["conntrack.flow_accounting", { tab: "conntrack", section: "table-sizes" }],
      ["conntrack.modules.ftp", { tab: "conntrack" }],
      ["conntrack_global_timeouts.tcp.close", { tab: "conntrack" }],
      ["conntrack_log.queue_size", { tab: "conntrack" }],
      ["static_host_mapping.0", { tab: "hostmap" }],
      ["ip.tcp_mss_base", { tab: "ipsettings" }],
      ["ipv6.strict_dad", { tab: "ipsettings" }],
      ["task_scheduler.0.interval", { tab: "scheduler" }],
      ["flow_accounting.netflow.version", { tab: "flowaccounting" }],
      ["sflow.polling", { tab: "flowaccounting" }],
      ["config_management.commit_revisions", { tab: "advanced" }],
      ["proxy.url", { tab: "advanced" }],
      ["watchdog.timeout", { tab: "advanced" }],
    ],
    ha: [
      ["disabled", { tab: "vrrp" }],
      ["vrrp.groups.0.priority", { tab: "vrrp" }],
      ["vrrp.sync_groups.0", { tab: "sync" }],
      ["virtual_servers.0.port", { tab: "vs" }],
    ],
    l2tp: [
      ["default_pool", { tab: "overview" }],
      ["default_ipv6_pool", { tab: "overview" }],
      ["client_ip_pools.0.next_pool", { tab: "pools" }],
      ["client_ipv6_pools.0", { tab: "ipv6pools" }],
      ["authentication.mode", { tab: "auth" }],
      ["authentication.local_users.0.static_ip", { tab: "users" }],
      ["authentication.radius.timeout", { tab: "radius" }],
      ["totals.client_ipv6_pools", { tab: "overview" }],
    ],
    nat66: [
      ["source_rules.0.description", { type: "source" }],
      ["destination_rules.0.description", { type: "destination" }],
    ],
    ospf: [
      ["parameters.router_id", { protocol: "ospf", tab: "overview" }],
      ["areas.0.area_type", { protocol: "ospf", tab: "areas" }],
      ["redistribute.0.metric", { protocol: "ospf", tab: "redistribute" }],
      ["graceful_restart.enabled", { protocol: "ospf", tab: "advanced" }],
    ],
    ospfv3: [
      ["areas.0", { protocol: "ospfv3", tab: "areas" }],
      ["distance.global_value", { protocol: "ospfv3", tab: "advanced" }],
    ],
    isis: [
      ["global_config.net", { protocol: "isis", tab: "overview" }],
      ["global_config.lsp_mtu", { protocol: "isis", tab: "advanced" }],
      ["default_info_ipv4.0", { protocol: "isis", tab: "overview" }],
      ["redistribute_ipv6.0.level", { protocol: "isis", tab: "redistribute" }],
    ],
    rip: [
      ["timers.update", { protocol: "rip", tab: "overview" }],
      ["network_distances.0", { protocol: "rip", tab: "filters" }],
    ],
    ripng: [["distribute_list.global_filters.access_list_in", { protocol: "ripng", tab: "filters" }]],
    babel: [
      ["parameters.diversity", { protocol: "babel", tab: "parameters" }],
      ["distribute_list.ipv4_interfaces.0", { protocol: "babel", tab: "distribute-list" }],
    ],
    openfabric: [
      ["net", { protocol: "openfabric", tab: "overview" }],
      ["domains.0.fabric_tier", { protocol: "openfabric", tab: "domains" }],
    ],
    bfd: [
      ["peers.0", { section: "bfd", tab: "peers" }],
      ["profiles.0", { section: "bfd", tab: "profiles" }],
    ],
    mpls: [
      ["parameters.maximum_ttl", { section: "mpls", tab: "overview" }],
      ["ldp.router_id", { section: "mpls", tab: "ldp-general" }],
      ["ldp.neighbors.0", { section: "mpls", tab: "neighbors" }],
      ["ldp.export.ipv4_explicit_null", { section: "mpls", tab: "filters" }],
      ["ldp.targeted_neighbor_ipv6.enable", { section: "mpls", tab: "targeted" }],
    ],
    rpki: [
      ["cache_servers.0.port", { section: "rpki", tab: "cache-servers" }],
      ["polling_period", { section: "rpki", tab: "settings" }],
    ],
    "traffic-engineering": [["admin_groups.0", { section: "traffic-engineering", tab: "admin-groups" }]],
    "igmp-proxy": [["disabled", { section: "igmp-proxy" }]],
    nhrp: [["tunnels.0", { section: "nhrp" }]],
    "firewall-global-options": [
      ["all_ping", { section: "icmp-settings" }],
      ["directed_broadcast", { section: "icmp-settings" }],
      ["ipv6_src_route", { section: "source-routing" }],
      ["send_redirects", { section: "icmp-redirects" }],
      ["syn_cookies", { section: "security-options" }],
      ["resolver_interval", { section: "dns-resolver" }],
      ["state_policy.established.action", { section: "state-policies" }],
      ["bridged_traffic.invalid_connections", { section: "bridged-traffic" }],
      ["geoip.provider", { section: "geoip" }],
      ["timeouts.tcp.established", { section: "connection-timeouts" }],
    ],
    "static-routes": [
      ["ipv6_routes.0", { section: "routes", family: "ipv6" }],
      ["routing_tables.0.ipv6_routes.0", { section: "tables" }],
    ],
    "access-list": [["ipv4_lists.0", { section: "ipv4" }], ["ipv6_lists.0", { section: "ipv6" }]],
    "prefix-list": [["ipv4_lists.0", { section: "ipv4" }], ["ipv6_lists.0", { section: "ipv6" }]],
    "local-route": [["ipv4_rules.0", { section: "ipv4" }], ["ipv6_rules.0", { section: "ipv6" }]],
    "route-policy": [["ipv4_policies.0", { section: "route" }], ["ipv6_policies.0", { section: "route6" }]],
    ipsec: [["remote_access.pools.0", { tab: "pools" }], ["ike_groups.0", { tab: "ike" }]],
    bonding: [["interfaces.0", { type: "bonding" }]],
    "bridge-if": [["interfaces.0", { type: "bridge" }]],
    tunnel: [["interfaces.0", { type: "tunnel" }]],
    vxlan: [["interfaces.0", { type: "vxlan" }]],
  };

  for (const [id, cases] of Object.entries(CASES)) {
    it(`of ${id} open the tab that shows the field`, () => {
      const source = configSources.find((known) => known.id === id);
      if (!source?.hrefParams) throw new Error(`${id} names no tab`);
      for (const [path, params] of cases) {
        assert.deepEqual(source.hrefParams(path ? path.split(".") : []), params, path);
        assert.deepEqual(lost(`${source.hrefBase}?${new URLSearchParams(params)}`), []);
      }
    });
  }

  it("have a case above for every source whose links name a section", () => {
    assert.deepEqual(Object.keys(CASES).sort(), configSources.filter((source) => source.hrefParams).map((source) => source.id).sort());
  });
});

describe("indexed objects", () => {
  const NO_GROUPS = Object.fromEntries(GROUP_TYPES.map(({ list }) => [list, []]));
  const GROUPS = { ...NO_GROUPS, address_groups: [{ name: "SERVERS", type: "address-group", members: [], included_groups: [] }] };
  const FAMILY_RULES = {
    base_chains: [{ name: "forward", rules: [{ rule_number: 10, nodes: [] }] }],
    custom_chains: [{ name: "GUESTS", rules: [{ rule_number: 10, nodes: [] }] }],
  };
  const ANSWERS: Record<string, unknown> = {
    "/vyos/container/config": {
      containers: [{ name: "web", image: "nginx" }],
      registries: [{ name: "ghcr.io", disabled: false }],
      networks: [{ name: "lan" }],
    },
    "/vyos/ethernet/config": { interfaces: [{ name: "eth0", type: "ethernet", addresses: [] }] },
    "/vyos/show/all-interfaces": {
      interfaces: [
        { name: "eth0.10", type: "vif" },
        { name: "bond0", type: "bonding" },
        { name: "bond0.20", type: "vif-s" },
        { name: "bond0.20.5", type: "vif-c" },
        { name: "br0", type: "bridge" },
        { name: "br0.30", type: "vif" },
        { name: "wg0", type: "wireguard" },
        { name: "vtun0", type: "openvpn" },
        { name: "podman0", type: "bridge" },
        { name: "podman0.7", type: "vif" },
        { name: "vpplo0", type: "vpp" },
        { name: "vpplo0.9", type: "vif" },
        { name: "vppgre1", type: "vpp" },
        { name: "red", type: "vrf" },
        { name: "cust.a", type: "vrf" },
        { name: "tailscale0", type: "none" },
      ],
    },
    "/vyos/dhcp-server/config": {
      shared_networks: [
        {
          name: "LAN",
          authoritative: true,
          subnets: [
            {
              subnet: "192.0.2.0/24",
              ranges: [{ range_id: "0", start: "192.0.2.10", stop: "192.0.2.20" }],
              static_mappings: [{ name: "printer" }],
            },
          ],
        },
      ],
    },
    "/vyos/nat/config": {
      source_rules: [{ rule_number: 10, outbound_interface: { name: "eth0" } }],
      destination_rules: [{ rule_number: 20, inbound_interface: { group: "WAN" } }],
      static_rules: [{ rule_number: 30, inbound_interface: "eth0" }],
      cgnat: {
        external_pools: [{ name: "ext", ranges: [] }],
        internal_pools: [{ name: "int", ranges: [] }],
        rules: [{ rule_number: 40 }],
      },
    },
    "/vyos/ospf/config": { interfaces: [{ name: "eth0", area: "0" }] },
    "/vyos/bgp/config": { neighbors: [{ address: "192.0.2.1", remote_as: 1 }], peer_groups: [{ name: "PG" }] },
    "/vyos/firewall/ipv4/config": FAMILY_RULES,
    "/vyos/firewall/ipv6/config": FAMILY_RULES,
    "/vyos/vrf/config": { instances: [{ name: "red" }] },
    "/vyos/system/config": {
      static_host_mapping: [{ hostname: "nas", inet: ["192.0.2.5"], aliases: [] }],
      login: { users: [{ username: "ops", ssh_keys: [{ key_name: "laptop", key_type: "ssh-ed25519" }] }] },
    },
    "/vyos/load-balancing/config": {
      reverse_proxy: {
        backends: [{ name: "be", servers: [{ name: "s1", address: "192.0.2.9", port: 80 }], rules: [{ rule_id: "1" }] }],
        services: [{ name: "fe", rules: [{ rule_id: "2" }], backends: [], listen_addresses: [] }],
      },
    },
    "/vyos/firewall/groups/config": GROUPS,
    "/vyos/firewall/zones/config": { zones: [{ name: "LAN", interfaces: ["eth1"], vrfs: [] }] },
    "/vyos/firewall/bridge/config": { chains: [{ name: "forward", rule_count: 1, rules: [{ rule_number: 10 }] }], custom_chains: [] },
    "/vyos/vpn/wireguard/config": { interfaces: [{ name: "wg0", peers: [{ name: "phone", allowed_ips: [] }] }] },
    "/vyos/pki/config": { dh: [{ name: "dh1" }], certificates: [{ name: "crt" }] },
  };

  let built: Promise<SearchResult[]> | undefined;
  const failed: unknown[] = [];
  const index = () =>
    (built ??= (async () => {
      // An indexer that throws is skipped with a warning, and its links would go unchecked.
      mock.method(console, "warn", (...said: unknown[]) => failed.push(said));
      Object.assign(globalThis, {
        window: { location: { pathname: "/" } },
        fetch: async (url: string) => {
          const path = new URL(String(url), "http://x").pathname.replace(/^\/api/, "");
          return new Response(JSON.stringify(ANSWERS[path] ?? {}), { status: 200 });
        },
      });
      const { dynamicIndexers } = await import("./indexers");
      // Before the merge of equal rows, which keeps one of two that share a title.
      return (await Promise.all(dynamicIndexers.map((indexer) => indexer.index(englishSearchI18n, () => true)))).flat();
    })());
  const href = async (id: string) => {
    const hit = (await index()).find((result) => result.id === id);
    if (!hit) throw new Error(`no hit ${id}`);
    return hit.href;
  };

  it("each open the page and the tab that show them", async () => {
    const LINKS: Record<string, string> = {
      "hostmap-nas": "/system/settings?tab=hostmap",
      "system-user-ops": "/system/settings?tab=users",
      "ssh-key-ops-laptop": "/system/settings?tab=users",
      "container-web": "/system/containers?tab=running",
      "container-registry-ghcr.io": "/system/containers?tab=registries",
      "container-network-lan": "/system/containers?tab=networks",
      "dhcp-server-LAN": "/service/dhcp-server?section=subnets",
      "dhcp-subnet-192.0.2.0/24": "/service/dhcp-server?section=subnets",
      "dhcp-range-192.0.2.0/24-0": "/service/dhcp-server?section=ranges",
      "dhcp-static-192.0.2.0/24-printer": "/service/dhcp-server?section=static",
      "nat-source-10": "/network/nat?type=source",
      "nat-destination-20": "/network/nat?type=destination",
      "nat-static-30": "/network/nat?type=static",
      "nat-cgnat-ext-ext": "/network/nat?type=cgnat&tab=pools",
      "nat-cgnat-int-int": "/network/nat?type=cgnat&tab=pools",
      "nat-cgnat-rule-40": "/network/nat?type=cgnat&tab=rules",
      "vrf-red": "/network/vrf?vrf=red",
      "vrf-red-tab-dhcp": "/network/vrf?vrf=red&tab=dhcp",
      "ospf-interface-eth0": "/routing/unicast-protocols?protocol=ospf&tab=interfaces",
      "bgp-neighbor-192.0.2.1": "/routing/unicast-protocols?protocol=bgp&tab=neighbors",
      "bgp-peer-group-PG": "/routing/unicast-protocols?protocol=bgp&tab=peer-groups",
      "pki-dh-dh1": "/pki?tab=dh",
      "pki-cert-crt": "/pki?tab=certificates",
      "fw-ipv4-forward-10": "/firewall/policies?section=ipv4&chain=forward",
      "fw-ipv6-custom-chain-GUESTS": "/firewall/policies?section=ipv6&chain=GUESTS&custom=1",
      "fw-group-address-group-SERVERS": "/firewall/groups",
      "fw-zone-LAN": "/firewall/zones",
      "fw-bridge-chain-forward": "/firewall/bridge",
      "wg-peer-wg0-phone": "/vpn/wireguard",
      "haproxy-backend-be": "/load-balancing/haproxy/backend/be",
      "haproxy-backend-rule-be-1": "/load-balancing/haproxy/backend/be?tab=rules",
      "haproxy-service-rule-fe-2": "/load-balancing/haproxy/service/fe?tab=rules",
    };
    await index();
    assert.deepEqual(failed, []);
    for (const [id, link] of Object.entries(LINKS)) assert.equal(await href(id), link, id);
    assert.deepEqual((await index()).flatMap((result) => lost(result.href ?? "")), []);
  });

  it("say which tab they are on, and what a destination rule comes in on", async () => {
    const hit = async (id: string) => (await index()).find((result) => result.id === id);
    assert.equal((await hit("container-registry-ghcr.io"))?.subcategory, "Containers · Registries");
    assert.equal((await hit("dhcp-server-LAN"))?.subcategory, "DHCP · Subnets");
    assert.match((await hit("nat-destination-20"))?.description ?? "", /WAN/);
  });

  it("open an interface on the list that has it", async () => {
    const vlan = (parent: string, level: string) => `/network/interfaces?type=vlan&vlanParent=${parent}&vlanSubTab=${level}`;
    assert.equal(await href("interface-eth0"), "/network/interfaces?type=ethernet");
    assert.equal(await href("interface-eth0.10"), vlan("ethernet", "vif"));
    assert.equal(await href("interface-bond0.20"), vlan("bonding", "vif-s"));
    assert.equal(await href("interface-bond0.20.5"), vlan("bonding", "vif-c"));
    assert.equal(await href("interface-br0.30"), "/network/interfaces?type=bridge");
    assert.equal(await href("interface-wg0"), "/network/interfaces?type=wireguard");
    assert.equal(await href("interface-vtun0"), "/vpn/openvpn");
    assert.equal(await href("interface-podman0.7"), "/network/interfaces?type=bridge");
    assert.equal(await href("interface-vpplo0"), "/network/interfaces?type=vpp&vppSubTab=loopback");
    assert.equal(await href("interface-vpplo0.9"), "/network/interfaces?type=vpp&vppSubTab=loopback");
    assert.equal(await href("interface-vppgre1"), "/network/interfaces?type=vpp&vppSubTab=gre");
    assert.equal(await href("interface-red"), "/network/vrf?vrf=red");
    assert.equal(await href("interface-cust.a"), "/network/vrf?vrf=cust.a");
    assert.equal(await href("interface-tailscale0"), "/network/interfaces");
  });

  it("name for an interface the features that open that list", async () => {
    const openedBy = async (id: string) => (await index()).find((result) => result.id === id)?.openedBy;
    assert.deepEqual(await openedBy("interface-eth0"), [FeatureGroup.ETHERNET]);
    assert.deepEqual(await openedBy("interface-eth0.10"), [FeatureGroup.ETHERNET]);
    assert.deepEqual(await openedBy("interface-bond0.20"), [FeatureGroup.BONDING]);
    assert.deepEqual(await openedBy("interface-wg0"), [FeatureGroup.WIREGUARD]);
    assert.deepEqual(await openedBy("interface-vtun0"), [FeatureGroup.OPENVPN]);
    assert.deepEqual(await openedBy("interface-vppgre1"), [FeatureGroup.VPP]);
    assert.deepEqual(await openedBy("interface-red"), [FeatureGroup.VRF]);
    assert.deepEqual(await openedBy("interface-tailscale0"), PAGE_FEATURES[FeatureGroup.INTERFACES]);
  });
});
