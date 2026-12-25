import { FeatureGroup } from "@/lib/api/user-management";
import { shownSection, type SectionPick } from "@/lib/query-tabs";

/**
 * The interface types of the Interfaces page, in the order of its list, each with the features
 * whose read permission shows it: the group its backend routes ask for, or INTERFACES, which gives
 * every group under it. WireGuard is under VPN, so INTERFACES does not give it; L2TPv3 has no group
 * of its own; the VLANs are read with ethernet and bonding. The page's list of types and the type
 * it opens on both go by this table, and its features are the ones that open the page
 * (`PAGE_FEATURES[FeatureGroup.INTERFACES]`).
 */
export const INTERFACE_TYPE_FEATURES = {
  bonding: [FeatureGroup.BONDING, FeatureGroup.INTERFACES],
  bridge: [FeatureGroup.BRIDGE, FeatureGroup.INTERFACES],
  dummy: [FeatureGroup.DUMMY, FeatureGroup.INTERFACES],
  ethernet: [FeatureGroup.ETHERNET, FeatureGroup.INTERFACES],
  geneve: [FeatureGroup.GENEVE, FeatureGroup.INTERFACES],
  input: [FeatureGroup.INPUT_IFACE, FeatureGroup.INTERFACES],
  l2tpv3: [FeatureGroup.INTERFACES],
  loopback: [FeatureGroup.LOOPBACK, FeatureGroup.INTERFACES],
  macsec: [FeatureGroup.MACSEC, FeatureGroup.INTERFACES],
  pppoe: [FeatureGroup.PPPOE, FeatureGroup.INTERFACES],
  "pseudo-ethernet": [FeatureGroup.PSEUDO_ETHERNET, FeatureGroup.INTERFACES],
  sstpc: [FeatureGroup.SSTPC, FeatureGroup.INTERFACES],
  tunnel: [FeatureGroup.TUNNEL, FeatureGroup.INTERFACES],
  "virtual-ethernet": [FeatureGroup.VIRTUAL_ETHERNET, FeatureGroup.INTERFACES],
  vlan: [FeatureGroup.ETHERNET, FeatureGroup.BONDING, FeatureGroup.INTERFACES],
  vpp: [FeatureGroup.VPP, FeatureGroup.INTERFACES],
  vti: [FeatureGroup.VTI, FeatureGroup.INTERFACES],
  vxlan: [FeatureGroup.VXLAN, FeatureGroup.INTERFACES],
  wireguard: [FeatureGroup.WIREGUARD],
  wireless: [FeatureGroup.WIRELESS, FeatureGroup.INTERFACES],
  wwan: [FeatureGroup.WWAN, FeatureGroup.INTERFACES],
} as const satisfies Record<string, readonly FeatureGroup[]>;

export type InterfaceType = keyof typeof INTERFACE_TYPE_FEATURES;

const INTERFACE_TYPES = Object.keys(INTERFACE_TYPE_FEATURES) as InterfaceType[];

/** The type the page opens on when the link names none, for a user it is offered to: as it always was. */
const FIRST_TYPE: InterfaceType = "ethernet";

/**
 * The types the page offers, in the order of its list: those the user may read, without VPP on a
 * router that has none, and without a type whose read the backend refused (the VLANs only when it
 * refused both of the reads they come from).
 */
export function offeredInterfaceTypes(
  canRead: (feature: FeatureGroup) => boolean,
  vppSupported: boolean,
  refused: ReadonlySet<InterfaceType>,
): InterfaceType[] {
  return INTERFACE_TYPES.filter((type) => {
    if (!INTERFACE_TYPE_FEATURES[type].some(canRead)) return false;
    if (type === "vpp") return vppSupported;
    if (type === "vlan") return !(refused.has("ethernet") && refused.has("bonding"));
    return !refused.has(type);
  });
}

/**
 * The type the page shows, always one it offers: the user's pick while the link is still the one
 * it was at that click, else the type the link names (`?type=`) when it is offered, else Ethernet,
 * else the first offered. Null when none is offered.
 */
export function shownInterfaceType(
  offered: readonly InterfaceType[],
  asked: string | null,
  link: string,
  pick: SectionPick<InterfaceType> | null,
): InterfaceType | null {
  const first = offered.filter((type) => type === FIRST_TYPE);
  return shownSection([...first, ...offered.filter((type) => type !== FIRST_TYPE)], asked, link, pick);
}
