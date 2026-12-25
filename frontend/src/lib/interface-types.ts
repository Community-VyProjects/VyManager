import { FeatureGroup } from "@/lib/api/user-management";
import { shownSection, type SectionPick } from "@/lib/query-tabs";

/**
 * The interface types of the Interfaces page, in the order of its list, each with the features
 * whose read permission shows it: the group its backend routes ask for. A user who holds INTERFACES
 * holds every group under it (the backend passes a parent's permission on), so the table names the
 * parent only for L2TPv3, which has no group of its own. WireGuard is under VPN; the VLANs are read
 * with ethernet and bonding. The page's list of types and the type
 * it opens on both go by this table, and its features are the ones that open the page
 * (`PAGE_FEATURES[FeatureGroup.INTERFACES]`).
 */
export const INTERFACE_TYPE_FEATURES = {
  bonding: [FeatureGroup.BONDING],
  bridge: [FeatureGroup.BRIDGE],
  dummy: [FeatureGroup.DUMMY],
  ethernet: [FeatureGroup.ETHERNET],
  geneve: [FeatureGroup.GENEVE],
  input: [FeatureGroup.INPUT_IFACE],
  l2tpv3: [FeatureGroup.INTERFACES],
  loopback: [FeatureGroup.LOOPBACK],
  macsec: [FeatureGroup.MACSEC],
  pppoe: [FeatureGroup.PPPOE],
  "pseudo-ethernet": [FeatureGroup.PSEUDO_ETHERNET],
  sstpc: [FeatureGroup.SSTPC],
  tunnel: [FeatureGroup.TUNNEL],
  "virtual-ethernet": [FeatureGroup.VIRTUAL_ETHERNET],
  vlan: [FeatureGroup.ETHERNET, FeatureGroup.BONDING],
  vpp: [FeatureGroup.VPP],
  vti: [FeatureGroup.VTI],
  vxlan: [FeatureGroup.VXLAN],
  wireguard: [FeatureGroup.WIREGUARD],
  wireless: [FeatureGroup.WIRELESS],
  wwan: [FeatureGroup.WWAN],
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
 * Whether the user may change interfaces of a type: by the write permission of the group that
 * shows it. A VLAN is changed through the parent it hangs on, so it goes by that parent's group.
 */
export function canWriteInterfaceType(
  canWrite: (feature: FeatureGroup) => boolean,
  type: InterfaceType,
  vlanParent: "ethernet" | "bonding",
): boolean {
  return INTERFACE_TYPE_FEATURES[type === "vlan" ? vlanParent : type].some(canWrite);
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
