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
