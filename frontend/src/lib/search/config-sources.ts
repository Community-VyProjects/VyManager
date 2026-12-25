import { haService } from "@/lib/api/high-availability";
import { firewallGlobalOptionsService } from "@/lib/api/firewall-global-options";
import { firewallIPv6Service } from "@/lib/api/firewall-family";
import { flowtablesService } from "@/lib/api/firewall-flowtables";
import { accessListService } from "@/lib/api/access-list";
import { prefixListService } from "@/lib/api/prefix-list";
import { routeService } from "@/lib/api/route";
import { routeMapService } from "@/lib/api/route-map";
import { localRouteService } from "@/lib/api/local-route";
import { asPathListService } from "@/lib/api/as-path-list";
import { communityListService } from "@/lib/api/community-list";
import { extcommunityListService } from "@/lib/api/extcommunity-list";
import { largeCommunityListService } from "@/lib/api/large-community-list";
import { ipsecService } from "@/lib/api/ipsec";
import { l2tpService } from "@/lib/api/l2tp";
import { openvpnService } from "@/lib/api/openvpn";
import { staticRoutesService } from "@/lib/api/static-routes";
import { nat64Service } from "@/lib/api/nat64";
import { nat66Service } from "@/lib/api/nat66";
import { ospfService } from "@/lib/api/ospf";
import { ospfv3Service } from "@/lib/api/ospfv3";
import { isisService } from "@/lib/api/isis";
import { ripService } from "@/lib/api/rip";
import { ripNgService } from "@/lib/api/ripng";
import { babelService } from "@/lib/api/babel";
import { openfabricService } from "@/lib/api/openfabric";
import { bfdService } from "@/lib/api/bfd";
import { mplsService } from "@/lib/api/mpls";
import { nhrpService } from "@/lib/api/nhrp";
import { rpkiService } from "@/lib/api/rpki";
import { trafficEngineeringService } from "@/lib/api/traffic-engineering";
import { failoverService } from "@/lib/api/failover";
import { igmpProxyService } from "@/lib/api/igmp-proxy";
import { broadcastRelayService } from "@/lib/api/broadcast-relay";
import { bondingService } from "@/lib/api/bonding";
import { bridgeService } from "@/lib/api/bridge";
import { tunnelService } from "@/lib/api/tunnel";
import { vxlanService } from "@/lib/api/vxlan";
import { systemSettingsService } from "@/lib/api/system-settings";
import type { SearchEntityKind } from "./types";

export interface ConfigSourceDefinition {
  id: string;
  feature: string;
  hrefBase: string;
  fetch: () => Promise<unknown>;
  hrefParams?: (path: string[]) => Record<string, string>;
  kind?: SearchEntityKind;
}

function params(tab: string, extra?: Record<string, string>): Record<string, string> {
  return extra ? { tab, ...extra } : { tab };
}

function tabFromPath(path: string[], map: Record<string, string>, fallback: string): Record<string, string> {
  const joined = path.join(".").toLowerCase();
  for (const [needle, tab] of Object.entries(map)) {
    if (joined.includes(needle)) return params(tab);
  }
  return params(fallback);
}

/**
 * The IPsec page tab that shows a config path. Paths start at the config response's top-level key,
 * so a peer's `ike_group` or `authentication` stays on its own tab.
 */
export function ipsecTab(path: string[]): string {
  const [top, section] = path;
  switch (top) {
    case "ike_groups": return "ike";
    case "esp_groups": return "esp";
    case "authentication": return "auth";
    case "remote_access":
      if (section === "connections") return "ra";
      if (section === "pools") return "pools";
      return "settings";
    case "profiles":
    case "options":
    case "log":
    case "interfaces":
    case "disable_uniqreqids":
      return "settings";
    default:
      return "s2s";
  }
}

/** A config answer without its `configured` flag, which says whether the root node exists and is not a field. */
async function withoutConfigured(load: Promise<object>): Promise<Record<string, unknown>> {
  const config: Record<string, unknown> = { ...(await load) };
  delete config.configured;
  return config;
}

export const configSources: ConfigSourceDefinition[] = [
  {
    id: "system-settings",
    feature: "System",
    hrefBase: "/system/settings",
    fetch: () => systemSettingsService.getConfig(),
    hrefParams: (path) => {
      const j = path.join(".").toLowerCase();
      if (j.includes("host")) return params("hostmap");
      if (j.includes("user") || j.includes("login")) return params("users");
      if (j.includes("syslog")) return params("syslog");
      if (j.includes("conntrack")) {
        if (j.includes("tcp")) return params("conntrack", { section: "tcp-settings" });
        if (j.includes("table") || j.includes("hash") || j.includes("size")) {
          return params("conntrack", { section: "table-sizes" });
        }
        return params("conntrack");
      }
      if (j.includes("advanced")) return params("advanced");
      return params("general");
    },
  },
  {
    id: "ha",
    feature: "High Availability",
    hrefBase: "/network/high-availability",
    fetch: () => haService.getConfig(),
    hrefParams: (path) =>
      tabFromPath(path, { sync_groups: "sync", virtual_servers: "vs", vrrp: "vrrp" }, "vrrp"),
  },
  {
    id: "firewall-global-options",
    feature: "Firewall",
    hrefBase: "/firewall/global-options",
    fetch: async () => {
      // The 1.5-only bridged/geoip/timeout sections
      // parse as false/null on 1.4, so index them only when something is set.
      const config = await withoutConfigured(firewallGlobalOptionsService.getConfig());
      for (const section of ["bridged_traffic", "geoip", "timeouts"]) {
        const values = Object.values((config[section] ?? {}) as Record<string, unknown>);
        if (!values.some((value) => (Array.isArray(value) ? value.length > 0 : !!value))) delete config[section];
      }
      return config;
    },
    hrefParams: (path) => {
      const s = path.join(".").toLowerCase();
      if (s.includes("timeout")) return { section: "connection-timeouts" };
      if (s.includes("state_policy")) return { section: "state-policies" };
      if (s.includes("bridged")) return { section: "bridged-traffic" };
      if (s.includes("geoip")) return { section: "geoip" };
      if (s.includes("redirect")) return { section: "icmp-redirects" };
      if (s.includes("src_route")) return { section: "source-routing" };
      if (s.includes("ping") || s.includes("broadcast")) return { section: "icmp-settings" };
      if (s.includes("resolver")) return { section: "dns-resolver" };
      return { section: "security-options" };
    },
  },
  {
    id: "firewall-ipv6",
    feature: "Firewall",
    hrefBase: "/firewall/policies",
    fetch: () => firewallIPv6Service.getConfig(),
    hrefParams: () => ({ section: "ipv6" }),
  },
  {
    id: "firewall-flowtables",
    feature: "Firewall",
    hrefBase: "/firewall/flowtables",
    fetch: () => flowtablesService.getConfig(),
  },
  {
    id: "access-list",
    feature: "Policies",
    hrefBase: "/policies/access-list",
    fetch: () => accessListService.getConfig(),
    hrefParams: (path) =>
      path.join(".").includes("ipv6") ? { section: "ipv6" } : { section: "ipv4" },
  },
  {
    id: "prefix-list",
    feature: "Policies",
    hrefBase: "/policies/prefix-list",
    fetch: () => prefixListService.getConfig(),
    hrefParams: (path) =>
      path.join(".").includes("ipv6") ? { section: "ipv6" } : { section: "ipv4" },
  },
  {
    id: "route-policy",
    feature: "Policies",
    hrefBase: "/policies/route",
    // Only the policy lists are config; the totals are counts.
    fetch: () =>
      routeService.getConfig().then(({ ipv4_policies, ipv6_policies }) => ({ ipv4_policies, ipv6_policies })),
    hrefParams: (path) => (path.includes("ipv6_policies") ? { section: "route6" } : { section: "route" }),
  },
  {
    id: "route-map",
    feature: "Policies",
    hrefBase: "/policies/route-map",
    fetch: () => routeMapService.getConfig(),
  },
  {
    id: "local-route",
    feature: "Policies",
    hrefBase: "/policies/local-route",
    // Only the rules are config; the totals are counts.
    fetch: () => localRouteService.getConfig().then(({ ipv4_rules, ipv6_rules }) => ({ ipv4_rules, ipv6_rules })),
    hrefParams: (path) =>
      path.join(".").includes("ipv6") ? { section: "ipv6" } : { section: "ipv4" },
  },
  {
    id: "bgp-as-path",
    feature: "Policies",
    hrefBase: "/policies/as-path-list",
    fetch: () => asPathListService.getConfig(),
  },
  {
    id: "bgp-community",
    feature: "Policies",
    hrefBase: "/policies/community-list",
    fetch: () => communityListService.getConfig(),
  },
  {
    id: "bgp-ext-community",
    feature: "Policies",
    hrefBase: "/policies/extcommunity-list",
    fetch: () => extcommunityListService.getConfig(),
  },
  {
    id: "bgp-large-community",
    feature: "Policies",
    hrefBase: "/policies/large-community-list",
    fetch: () => largeCommunityListService.getConfig(),
  },
  {
    id: "ipsec",
    feature: "VPN",
    hrefBase: "/vpn/ipsec",
    fetch: () => ipsecService.getConfig(),
    hrefParams: (path) => params(ipsecTab(path)),
  },
  {
    id: "l2tp",
    feature: "VPN",
    hrefBase: "/vpn/l2tp",
    fetch: () => l2tpService.getConfig(),
    hrefParams: (path) => tabFromPath(path, { user: "users", pool: "pools", radius: "radius", auth: "auth" }, "overview"),
  },
  {
    id: "openvpn",
    feature: "VPN",
    hrefBase: "/vpn/openvpn",
    fetch: () => openvpnService.getConfig(),
  },
  {
    id: "static-routes",
    feature: "Routing",
    hrefBase: "/routing/static-failover/static-routes",
    fetch: () => staticRoutesService.getConfig(),
    hrefParams: (path) => {
      const j = path.join(".").toLowerCase();
      // neighbor_proxy.arp_entries holds "arp" too: the proxy tab is checked first.
      if (j.includes("neighbor")) return { section: "neighbor-proxy" };
      if (j.includes("arp")) return { section: "arp" };
      if (j.includes("mroute") || j.includes("multicast")) return { section: "mroute" };
      // A table lists both families together; the global list shows one family at a time.
      if (j.includes("table")) return { section: "tables" };
      return { section: "routes", family: j.startsWith("ipv6_routes") ? "ipv6" : "ipv4" };
    },
  },
  {
    id: "nat64",
    feature: "Network",
    hrefBase: "/network/nat64",
    fetch: () => nat64Service.getConfig(),
  },
  {
    id: "nat66",
    feature: "Network",
    hrefBase: "/network/nat66",
    fetch: () => nat66Service.getConfig(),
  },
  {
    id: "ospf",
    feature: "Routing",
    hrefBase: "/routing/unicast-protocols",
    fetch: () => ospfService.getConfig(),
    hrefParams: () => ({ protocol: "ospf" }),
  },
  {
    id: "ospfv3",
    feature: "Routing",
    hrefBase: "/routing/unicast-protocols",
    fetch: () => ospfv3Service.getConfig(),
    hrefParams: () => ({ protocol: "ospfv3" }),
  },
  {
    id: "isis",
    feature: "Routing",
    hrefBase: "/routing/unicast-protocols",
    fetch: () => isisService.getConfig(),
    hrefParams: () => ({ protocol: "isis" }),
  },
  {
    id: "rip",
    feature: "Routing",
    hrefBase: "/routing/unicast-protocols",
    fetch: () => ripService.getConfig(),
    hrefParams: () => ({ protocol: "rip" }),
  },
  {
    id: "ripng",
    feature: "Routing",
    hrefBase: "/routing/unicast-protocols",
    fetch: () => ripNgService.getConfig(),
    hrefParams: () => ({ protocol: "ripng" }),
  },
  {
    id: "babel",
    feature: "Routing",
    hrefBase: "/routing/unicast-protocols",
    fetch: () => withoutConfigured(babelService.getConfig()),
    hrefParams: () => ({ protocol: "babel" }),
  },
  {
    id: "openfabric",
    feature: "Routing",
    hrefBase: "/routing/unicast-protocols",
    fetch: () => openfabricService.getConfig(),
    hrefParams: () => ({ protocol: "openfabric" }),
  },
  {
    id: "bfd",
    feature: "Routing",
    hrefBase: "/routing/infrastructure",
    fetch: () => bfdService.getConfig(),
    hrefParams: () => ({ section: "bfd" }),
  },
  {
    id: "mpls",
    feature: "Routing",
    hrefBase: "/routing/infrastructure",
    fetch: () => mplsService.getConfig(),
    hrefParams: () => ({ section: "mpls" }),
  },
  {
    id: "nhrp",
    feature: "Routing",
    hrefBase: "/routing/infrastructure",
    fetch: () => withoutConfigured(nhrpService.getConfig()),
    hrefParams: () => ({ section: "nhrp" }),
  },
  {
    id: "rpki",
    feature: "Routing",
    hrefBase: "/routing/infrastructure",
    fetch: () => rpkiService.getConfig(),
    hrefParams: () => ({ section: "rpki" }),
  },
  {
    id: "traffic-engineering",
    feature: "Routing",
    hrefBase: "/routing/infrastructure",
    fetch: () => trafficEngineeringService.getConfig(),
    hrefParams: () => ({ section: "traffic-engineering" }),
  },
  {
    id: "failover",
    feature: "Routing",
    hrefBase: "/routing/static-failover/failover",
    fetch: () => failoverService.getConfig(),
  },
  {
    id: "igmp-proxy",
    feature: "Routing",
    hrefBase: "/routing/multicast",
    fetch: () => igmpProxyService.getConfig(),
  },
  {
    id: "broadcast-relay",
    feature: "Service",
    hrefBase: "/service/broadcast-relay",
    fetch: () => withoutConfigured(broadcastRelayService.getConfig()),
  },
  {
    id: "bonding",
    feature: "Network",
    hrefBase: "/network/interfaces",
    fetch: () => bondingService.getConfig(),
    hrefParams: () => ({ type: "bonding" }),
  },
  {
    id: "bridge-if",
    feature: "Network",
    hrefBase: "/network/interfaces",
    fetch: () => bridgeService.getConfig(),
    hrefParams: () => ({ type: "bridge" }),
  },
  {
    id: "tunnel",
    feature: "Network",
    hrefBase: "/network/interfaces",
    fetch: () => tunnelService.getConfig(),
    hrefParams: () => ({ type: "tunnel" }),
  },
  {
    id: "vxlan",
    feature: "Network",
    hrefBase: "/network/interfaces",
    fetch: () => vxlanService.getConfig(),
    hrefParams: () => ({ type: "vxlan" }),
  },
];
