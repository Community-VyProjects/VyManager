import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  BABEL_TABS, BFD_TABS, CGNAT_TABS, ISIS_TABS, L2TP_TABS, MPLS_TABS, NAT66_TYPES, OPENFABRIC_TABS, OSPF_TABS, OSPFV3_TABS,
  RIP_TABS, RIPNG_TABS, RPKI_TABS, SYSTEM_SETTINGS_TABS, TRAFFIC_ENGINEERING_TABS, VLAN_LEVELS, VLAN_PARENTS,
  administrationTabFromSearch, bgpTabFromSearch, conntrackSectionFromSearch, containerTabFromSearch, dhcpServerTabFromSearch,
  pkiTabFromSearch, staticRouteFamilyFromSearch, staticRouteTabFromSearch,
} from "@/lib/query-tabs";
import { INTERFACE_TYPE_FEATURES } from "@/lib/interface-types";
import { configSources } from "./config-sources";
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
  const SCREENS: Array<[string, readonly string[], (path: string) => string[]]> = [
    ["app/system/settings/page.tsx", SYSTEM_SETTINGS_TABS, triggers],
    ["app/vpn/l2tp/page.tsx", L2TP_TABS, triggers],
    ["app/network/interfaces/page.tsx", [...VLAN_PARENTS, ...VLAN_LEVELS], triggers],
    ["components/ospf/OspfContent.tsx", OSPF_TABS, triggers],
    ["components/ospfv3/Ospfv3Content.tsx", OSPFV3_TABS, triggers],
    ["components/isis/IsisContent.tsx", ISIS_TABS, triggers],
    ["components/rip/RipContent.tsx", RIP_TABS, triggers],
    ["components/ripng/RipngContent.tsx", RIPNG_TABS, triggers],
    ["components/babel/BabelContent.tsx", BABEL_TABS, triggers],
    ["components/openfabric/OpenfabricContent.tsx", OPENFABRIC_TABS, triggers],
    ["components/bfd/BfdContent.tsx", BFD_TABS, triggers],
    ["components/mpls/MplsContent.tsx", MPLS_TABS, triggers],
    ["components/rpki/RpkiContent.tsx", RPKI_TABS, panes],
    ["components/traffic-engineering/TrafficEngineeringContent.tsx", TRAFFIC_ENGINEERING_TABS, panes],
    ["components/network/CGNATView.tsx", CGNAT_TABS, panes],
  ];
  for (const [path, tabs, of] of SCREENS) {
    it(`${path} has exactly these tabs and follows the link`, () => {
      assert.deepEqual(of(path), [...tabs]);
      assert.match(read(path), /useLinkedSection\(/);
    });
  }
});

/** What a page does with each parameter of a link: the value it reads, or null when it shows nothing by that name. */
type Reader = (params: URLSearchParams, value: string) => boolean;
const oneOf = (values: readonly string[]): Reader => (_params, value) => values.includes(value);
const reads = (from: (key: (name: string) => string | null) => string | null): Reader => (params) => from(get(params)) !== null;

const FAMILIES = oneOf(["ipv4", "ipv6"]);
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
  "/firewall/global-options": { section: cards("app/firewall/global-options/page.tsx"), field: () => true },
  "/network/interfaces": {
    type: oneOf(Object.keys(INTERFACE_TYPE_FEATURES)),
    vlanParent: oneOf(VLAN_PARENTS),
    vlanSubTab: oneOf(VLAN_LEVELS),
  },
  "/network/nat": {
    type: oneOf(["source", "destination", "static", "cgnat"]),
    tab: tabOf("type", { cgnat: oneOf(CGNAT_TABS) }),
  },
  "/network/nat66": { type: oneOf(NAT66_TYPES) },
  "/network/high-availability": { tab: oneOf(triggers("components/high-availability/HighAvailabilityContent.tsx")) },
  "/service/dhcp-server": { section: reads(dhcpServerTabFromSearch) },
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
  "/routing/static-failover/static-routes": { section: reads(staticRouteTabFromSearch), family: reads(staticRouteFamilyFromSearch) },
  "/pki": { tab: reads(pkiTabFromSearch) },
  "/policies/access-list": { section: FAMILIES },
  "/policies/prefix-list": { section: FAMILIES },
  "/policies/local-route": { section: FAMILIES },
  "/policies/route": { section: oneOf(["route", "route6"]) },
  "/vpn/ipsec": { tab: oneOf(triggers("app/vpn/ipsec/page.tsx")) },
  "/vpn/l2tp": { tab: oneOf(L2TP_TABS) },
  "/load-balancing/haproxy": { tab: oneOf(triggers("components/load-balancing/HAProxyContent.tsx")) },
  "/monitoring": { command: oneOf(["monitor_traffic", "monitor_log", "show_log_tail"]) },
  "/system/settings": { tab: oneOf(SYSTEM_SETTINGS_TABS), section: reads(conntrackSectionFromSearch) },
  "/system/containers": { tab: reads(containerTabFromSearch) },
  "/administration": { section: reads(administrationTabFromSearch) },
  // #2380: the VRF page reads no parameter yet, neither the VRF nor its tab.
  "/network/vrf": { vrf: () => true, tab: () => true },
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
      ["conntrack.flow_accounting", { tab: "conntrack" }],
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

  it("name only what their page shows, for every source", () => {
    for (const source of configSources) {
      const params = new URLSearchParams(source.hrefParams?.(["anything"]) ?? {});
      assert.deepEqual(lost(`${source.hrefBase}?${params}`), [], source.id);
    }
  });
});

describe("indexed objects", () => {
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
        { name: "podman0.7", type: "vif" },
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
    "/vyos/pki/config": { dh: [{ name: "dh1" }], certificates: [{ name: "crt" }] },
  };

  let built: Promise<SearchResult[]> | undefined;
  const index = () =>
    (built ??= (async () => {
      Object.assign(globalThis, {
        window: { location: { pathname: "/" } },
        fetch: async (url: string) => {
          const path = new URL(String(url), "http://x").pathname.replace(/^\/api/, "");
          return new Response(JSON.stringify(ANSWERS[path] ?? {}), { status: 200 });
        },
      });
      const { buildDynamicSearchIndex } = await import("./indexers");
      return buildDynamicSearchIndex();
    })());
  const href = async (id: string) => {
    const hit = (await index()).find((result) => result.id === id);
    if (!hit) throw new Error(`no hit ${id}`);
    return hit.href;
  };

  it("name only what their page shows", async () => {
    const hrefs = (await index()).map((result) => result.href ?? "");
    for (const page of ["containers", "interfaces", "dhcp-server", "nat", "unicast-protocols", "pki", "policies", "vrf"]) {
      assert.ok(hrefs.some((known) => known.split("?")[0].endsWith(`/${page}`)), page);
    }
    assert.deepEqual(hrefs.flatMap(lost), []);
  });

  it("open a container registry on the Registries tab", async () => {
    assert.equal(await href("container-registry-ghcr.io"), "/system/containers?tab=registries");
    assert.equal(await href("container-network-lan"), "/system/containers?tab=networks");
    const hit = (await index()).find((result) => result.id === "container-registry-ghcr.io");
    assert.equal(hit?.subcategory, "Containers · Registries");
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
    assert.equal(await href("interface-podman0.7"), "/network/interfaces");
    assert.equal(await href("interface-tailscale0"), "/network/interfaces");
  });

  it("open a DHCP network on its subnets, a CGNAT object and an OSPF interface on their tab", async () => {
    assert.equal(await href("dhcp-server-LAN"), "/service/dhcp-server?section=subnets");
    assert.equal(await href("nat-cgnat-ext-ext"), "/network/nat?type=cgnat&tab=pools");
    assert.equal(await href("nat-cgnat-rule-40"), "/network/nat?type=cgnat&tab=rules");
    assert.equal(await href("ospf-interface-eth0"), "/routing/unicast-protocols?protocol=ospf&tab=interfaces");
  });
});
