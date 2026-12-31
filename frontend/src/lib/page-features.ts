import { FeatureGroup } from "@/lib/api/user-management";

/**
 * The menu entries whose page shows several features: read access to any one of them opens the
 * page. The menu's filter and the page's read gate both go by this list, so neither offers a page
 * the other refuses. An entry that is not listed opens for its own feature alone.
 */
export const PAGE_FEATURES = {
  [FeatureGroup.INTERFACES]: [
    FeatureGroup.INTERFACES,
    FeatureGroup.BONDING,
    FeatureGroup.BRIDGE,
    FeatureGroup.DUMMY,
    FeatureGroup.ETHERNET,
    FeatureGroup.GENEVE,
    FeatureGroup.INPUT_IFACE,
    FeatureGroup.LOOPBACK,
    FeatureGroup.MACSEC,
    FeatureGroup.PPPOE,
    FeatureGroup.PSEUDO_ETHERNET,
    FeatureGroup.SSTPC,
    FeatureGroup.TUNNEL,
    FeatureGroup.VIRTUAL_ETHERNET,
    FeatureGroup.VPP,
    FeatureGroup.VTI,
    FeatureGroup.VXLAN,
    FeatureGroup.WIREGUARD,
    FeatureGroup.WIRELESS,
    FeatureGroup.WWAN,
  ],
  [FeatureGroup.UNICAST_PROTOCOLS]: [
    FeatureGroup.BGP,
    FeatureGroup.OSPF,
    FeatureGroup.OSPFV3,
    FeatureGroup.ISIS,
    FeatureGroup.OPENFABRIC,
    FeatureGroup.RIP,
    FeatureGroup.RIPNG,
    FeatureGroup.BABEL,
  ],
  [FeatureGroup.STATIC_ROUTES]: [FeatureGroup.STATIC_ROUTES, FeatureGroup.FAILOVER],
  [FeatureGroup.ROUTING_INFRASTRUCTURE]: [
    FeatureGroup.BFD,
    FeatureGroup.MPLS,
    FeatureGroup.SEGMENT_ROUTING,
    FeatureGroup.NHRP,
    FeatureGroup.RPKI,
    FeatureGroup.TRAFFIC_ENGINEERING,
  ],
  [FeatureGroup.MULTICAST]: [FeatureGroup.IGMP_PROXY, FeatureGroup.PIM, FeatureGroup.PIM6],
} as const satisfies Partial<Record<FeatureGroup, readonly FeatureGroup[]>>;

/** The features whose read permission opens the page of a menu entry. */
export function pageFeatures(entry: FeatureGroup): readonly FeatureGroup[] {
  return (PAGE_FEATURES as Partial<Record<FeatureGroup, readonly FeatureGroup[]>>)[entry] ?? [entry];
}

/**
 * The tabs of the routing pages above, in the order of their lists, each with the features whose
 * read permission shows it. The page's list and the search go by the same table (the Interfaces
 * page's is INTERFACE_TYPE_FEATURES), and its features are the ones that open the page.
 */
export const UNICAST_PROTOCOL_FEATURES = {
  bgp: [FeatureGroup.BGP],
  ospf: [FeatureGroup.OSPF],
  ospfv3: [FeatureGroup.OSPFV3],
  isis: [FeatureGroup.ISIS],
  openfabric: [FeatureGroup.OPENFABRIC],
  rip: [FeatureGroup.RIP],
  ripng: [FeatureGroup.RIPNG],
  babel: [FeatureGroup.BABEL],
} as const satisfies TabFeatures;

export const STATIC_FAILOVER_FEATURES = {
  static: [FeatureGroup.STATIC_ROUTES],
  failover: [FeatureGroup.FAILOVER],
} as const satisfies TabFeatures;

export const INFRASTRUCTURE_FEATURES = {
  bfd: [FeatureGroup.BFD],
  mpls: [FeatureGroup.MPLS],
  "segment-routing": [FeatureGroup.SEGMENT_ROUTING],
  nhrp: [FeatureGroup.NHRP],
  rpki: [FeatureGroup.RPKI],
  "traffic-engineering": [FeatureGroup.TRAFFIC_ENGINEERING],
} as const satisfies TabFeatures;

export const MULTICAST_FEATURES = {
  "igmp-proxy": [FeatureGroup.IGMP_PROXY],
  pim: [FeatureGroup.PIM],
  pim6: [FeatureGroup.PIM6],
} as const satisfies TabFeatures;

type TabFeatures = Record<string, readonly FeatureGroup[]>;

/** The tabs of such a table the user may read, in its order. */
export function readableTabs<Table extends TabFeatures>(table: Table, canRead: (feature: FeatureGroup) => boolean) {
  return (Object.keys(table) as (keyof Table & string)[]).filter((tab) => table[tab].some(canRead));
}
