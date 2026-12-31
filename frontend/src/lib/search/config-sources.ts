import { haService } from "@/lib/api/high-availability";
import { firewallGlobalOptionsService } from "@/lib/api/firewall-global-options";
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
import { FeatureGroup } from "@/lib/api/user-management";
import type { SearchEntityKind } from "./types";
import {
  babelTab,
  bfdTab,
  globalOptionsCard,
  highAvailabilityTab,
  ipsecTab,
  isisTab,
  l2tpTab,
  mplsTab,
  nat66Type,
  openfabricTab,
  ospfTab,
  ospfv3Tab,
  ripngTab,
  ripTab,
  rpkiTab,
  staticRoutesLink,
  systemSettingsLink,
  trafficEngineeringTab,
} from "./config-tabs";

export interface ConfigSourceDefinition {
  id: string;
  feature: string;
  /** The feature whose read permission the backend asks for. */
  permission: FeatureGroup;
  hrefBase: string;
  fetch: () => Promise<unknown>;
  hrefParams?: (path: string[]) => Record<string, string>;
  kind?: SearchEntityKind;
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
    permission: FeatureGroup.SYSTEM,
    hrefBase: "/system/settings",
    fetch: () => systemSettingsService.getConfig(),
    hrefParams: systemSettingsLink,
  },
  {
    id: "ha",
    feature: "High Availability",
    permission: FeatureGroup.HIGH_AVAILABILITY,
    hrefBase: "/network/high-availability",
    fetch: () => haService.getConfig(),
    hrefParams: (path) => ({ tab: highAvailabilityTab(path) }),
  },
  {
    id: "firewall-global-options",
    feature: "Firewall",
    permission: FeatureGroup.FIREWALL_GLOBAL_OPTIONS,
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
    hrefParams: (path) => ({ section: globalOptionsCard(path) }),
  },
  {
    id: "firewall-flowtables",
    feature: "Firewall",
    permission: FeatureGroup.FIREWALL_FLOWTABLES,
    hrefBase: "/firewall/flowtables",
    fetch: () => flowtablesService.getConfig(),
  },
  {
    id: "access-list",
    feature: "Policies",
    permission: FeatureGroup.ACCESS_LIST,
    hrefBase: "/policies/access-list",
    fetch: () => accessListService.getConfig(),
    hrefParams: (path) => ({ section: path[0] === "ipv6_lists" ? "ipv6" : "ipv4" }),
  },
  {
    id: "prefix-list",
    feature: "Policies",
    permission: FeatureGroup.PREFIX_LIST,
    hrefBase: "/policies/prefix-list",
    fetch: () => prefixListService.getConfig(),
    hrefParams: (path) => ({ section: path[0] === "ipv6_lists" ? "ipv6" : "ipv4" }),
  },
  {
    id: "route-policy",
    feature: "Policies",
    permission: FeatureGroup.ROUTE_POLICY,
    hrefBase: "/policies/route",
    // Only the policy lists are config; the totals are counts.
    fetch: () =>
      routeService.getConfig().then(({ ipv4_policies, ipv6_policies }) => ({ ipv4_policies, ipv6_policies })),
    hrefParams: (path) => ({ section: path[0] === "ipv6_policies" ? "route6" : "route" }),
  },
  {
    id: "route-map",
    feature: "Policies",
    permission: FeatureGroup.ROUTE_MAP,
    hrefBase: "/policies/route-map",
    fetch: () => routeMapService.getConfig(),
  },
  {
    id: "local-route",
    feature: "Policies",
    permission: FeatureGroup.LOCAL_ROUTE,
    hrefBase: "/policies/local-route",
    // Only the rules are config; the totals are counts.
    fetch: () => localRouteService.getConfig().then(({ ipv4_rules, ipv6_rules }) => ({ ipv4_rules, ipv6_rules })),
    hrefParams: (path) => ({ section: path[0] === "ipv6_rules" ? "ipv6" : "ipv4" }),
  },
  {
    id: "bgp-as-path",
    feature: "Policies",
    permission: FeatureGroup.BGP_AS_PATH,
    hrefBase: "/policies/as-path-list",
    fetch: () => asPathListService.getConfig(),
  },
  {
    id: "bgp-community",
    feature: "Policies",
    permission: FeatureGroup.BGP_COMMUNITY,
    hrefBase: "/policies/community-list",
    fetch: () => communityListService.getConfig(),
  },
  {
    id: "bgp-ext-community",
    feature: "Policies",
    permission: FeatureGroup.BGP_EXTENDED_COMMUNITY,
    hrefBase: "/policies/extcommunity-list",
    fetch: () => extcommunityListService.getConfig(),
  },
  {
    id: "bgp-large-community",
    feature: "Policies",
    permission: FeatureGroup.BGP_LARGE_COMMUNITY,
    hrefBase: "/policies/large-community-list",
    fetch: () => largeCommunityListService.getConfig(),
  },
  {
    id: "ipsec",
    feature: "VPN",
    permission: FeatureGroup.IPSEC,
    hrefBase: "/vpn/ipsec",
    fetch: () => ipsecService.getConfig(),
    hrefParams: (path) => ({ tab: ipsecTab(path) }),
  },
  {
    id: "l2tp",
    feature: "VPN",
    permission: FeatureGroup.L2TP,
    hrefBase: "/vpn/l2tp",
    fetch: () => l2tpService.getConfig(),
    hrefParams: (path) => ({ tab: l2tpTab(path) }),
  },
  {
    id: "openvpn",
    feature: "VPN",
    permission: FeatureGroup.OPENVPN,
    hrefBase: "/vpn/openvpn",
    fetch: () => openvpnService.getConfig(),
  },
  {
    id: "static-routes",
    feature: "Routing",
    permission: FeatureGroup.STATIC_ROUTES,
    hrefBase: "/routing/static-failover/static-routes",
    fetch: () => staticRoutesService.getConfig(),
    hrefParams: staticRoutesLink,
  },
  {
    id: "nat64",
    feature: "Network",
    permission: FeatureGroup.NAT64,
    hrefBase: "/network/nat64",
    fetch: () => nat64Service.getConfig(),
  },
  {
    id: "nat66",
    feature: "Network",
    permission: FeatureGroup.NAT66,
    hrefBase: "/network/nat66",
    fetch: () => nat66Service.getConfig(),
    hrefParams: (path) => ({ type: nat66Type(path) }),
  },
  {
    id: "ospf",
    feature: "Routing",
    permission: FeatureGroup.OSPF,
    hrefBase: "/routing/unicast-protocols",
    fetch: () => ospfService.getConfig(),
    hrefParams: (path) => ({ protocol: "ospf", tab: ospfTab(path) }),
  },
  {
    id: "ospfv3",
    feature: "Routing",
    permission: FeatureGroup.OSPFV3,
    hrefBase: "/routing/unicast-protocols",
    fetch: () => ospfv3Service.getConfig(),
    hrefParams: (path) => ({ protocol: "ospfv3", tab: ospfv3Tab(path) }),
  },
  {
    id: "isis",
    feature: "Routing",
    permission: FeatureGroup.ISIS,
    hrefBase: "/routing/unicast-protocols",
    fetch: () => isisService.getConfig(),
    hrefParams: (path) => ({ protocol: "isis", tab: isisTab(path) }),
  },
  {
    id: "rip",
    feature: "Routing",
    permission: FeatureGroup.RIP,
    hrefBase: "/routing/unicast-protocols",
    fetch: () => ripService.getConfig(),
    hrefParams: (path) => ({ protocol: "rip", tab: ripTab(path) }),
  },
  {
    id: "ripng",
    feature: "Routing",
    permission: FeatureGroup.RIPNG,
    hrefBase: "/routing/unicast-protocols",
    fetch: () => ripNgService.getConfig(),
    hrefParams: (path) => ({ protocol: "ripng", tab: ripngTab(path) }),
  },
  {
    id: "babel",
    feature: "Routing",
    permission: FeatureGroup.BABEL,
    hrefBase: "/routing/unicast-protocols",
    fetch: () => withoutConfigured(babelService.getConfig()),
    hrefParams: (path) => ({ protocol: "babel", tab: babelTab(path) }),
  },
  {
    id: "openfabric",
    feature: "Routing",
    permission: FeatureGroup.OPENFABRIC,
    hrefBase: "/routing/unicast-protocols",
    fetch: () => openfabricService.getConfig(),
    hrefParams: (path) => ({ protocol: "openfabric", tab: openfabricTab(path) }),
  },
  {
    id: "bfd",
    feature: "Routing",
    permission: FeatureGroup.BFD,
    hrefBase: "/routing/infrastructure",
    fetch: () => bfdService.getConfig(),
    hrefParams: (path) => ({ section: "bfd", tab: bfdTab(path) }),
  },
  {
    id: "mpls",
    feature: "Routing",
    permission: FeatureGroup.MPLS,
    hrefBase: "/routing/infrastructure",
    fetch: () => mplsService.getConfig(),
    hrefParams: (path) => ({ section: "mpls", tab: mplsTab(path) }),
  },
  {
    id: "nhrp",
    feature: "Routing",
    permission: FeatureGroup.NHRP,
    hrefBase: "/routing/infrastructure",
    fetch: () => withoutConfigured(nhrpService.getConfig()),
    hrefParams: () => ({ section: "nhrp" }),
  },
  {
    id: "rpki",
    feature: "Routing",
    permission: FeatureGroup.RPKI,
    hrefBase: "/routing/infrastructure",
    fetch: () => rpkiService.getConfig(),
    hrefParams: (path) => ({ section: "rpki", tab: rpkiTab(path) }),
  },
  {
    id: "traffic-engineering",
    feature: "Routing",
    permission: FeatureGroup.TRAFFIC_ENGINEERING,
    hrefBase: "/routing/infrastructure",
    fetch: () => trafficEngineeringService.getConfig(),
    hrefParams: (path) => ({ section: "traffic-engineering", tab: trafficEngineeringTab(path) }),
  },
  {
    id: "failover",
    feature: "Routing",
    permission: FeatureGroup.FAILOVER,
    hrefBase: "/routing/static-failover/failover",
    fetch: () => failoverService.getConfig(),
  },
  {
    id: "igmp-proxy",
    feature: "Routing",
    permission: FeatureGroup.IGMP_PROXY,
    hrefBase: "/routing/multicast",
    fetch: () => igmpProxyService.getConfig(),
    hrefParams: () => ({ section: "igmp-proxy" }),
  },
  {
    id: "broadcast-relay",
    feature: "Service",
    permission: FeatureGroup.BROADCAST_RELAY,
    hrefBase: "/service/broadcast-relay",
    fetch: () => withoutConfigured(broadcastRelayService.getConfig()),
  },
  {
    id: "bonding",
    feature: "Network",
    permission: FeatureGroup.BONDING,
    hrefBase: "/network/interfaces",
    fetch: () => bondingService.getConfig(),
    hrefParams: () => ({ type: "bonding" }),
  },
  {
    id: "bridge-if",
    feature: "Network",
    permission: FeatureGroup.BRIDGE,
    hrefBase: "/network/interfaces",
    fetch: () => bridgeService.getConfig(),
    hrefParams: () => ({ type: "bridge" }),
  },
  {
    id: "tunnel",
    feature: "Network",
    permission: FeatureGroup.TUNNEL,
    hrefBase: "/network/interfaces",
    fetch: () => tunnelService.getConfig(),
    hrefParams: () => ({ type: "tunnel" }),
  },
  {
    id: "vxlan",
    feature: "Network",
    permission: FeatureGroup.VXLAN,
    hrefBase: "/network/interfaces",
    fetch: () => vxlanService.getConfig(),
    hrefParams: () => ({ type: "vxlan" }),
  },
];
