/**
 * The lists a picker takes from another feature (route-map names, PKI certificates, the router's
 * interfaces), read here only. Each belongs to a feature with its own read permission: a refused
 * read (403) leaves its list empty and says nothing, any other failure is told.
 */
import { answeredMessage } from "@/lib/api-error";
import { accessListService } from "@/lib/api/access-list";
import { asPathListService } from "@/lib/api/as-path-list";
import { bfdService } from "@/lib/api/bfd";
import { bgpService } from "@/lib/api/bgp";
import { flowtablesService } from "@/lib/api/firewall-flowtables";
import { firewallGroupsService } from "@/lib/api/firewall-groups";
import { ipsecService } from "@/lib/api/ipsec";
import { pkiService, type PKIConfigResponse } from "@/lib/api/pki";
import { communityListService, extcommunityListService, largeCommunityListService } from "@/lib/api/policy-list";
import { prefixListService } from "@/lib/api/prefix-list";
import { routeMapService } from "@/lib/api/route-map";
import { showService, type InterfaceName } from "@/lib/api/show";
import { staticRoutesService } from "@/lib/api/static-routes";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import { vrfService, type VrfInstance } from "@/lib/api/vrf";
import { isRefused } from "@/lib/refused-reads";

/** The names of one list kind that IPv4 and IPv6 keep apart. */
interface FamilyNames {
  ipv4: string[];
  ipv6: string[];
}

/** The names of the PKI objects a leaf can reference. */
export interface PkiNames {
  /** The PKI was read, so an empty list means it has none. */
  loaded: boolean;
  cas: string[];
  /** Certificates with a private key, an ACME one included: VyOS adds its key when it reads the PKI for a service. */
  certificates: string[];
  /** Those whose key has no password, for the services that cannot be given one (EAPoL, OpenVPN, HTTPS). */
  unlockedCertificates: string[];
  /** Those with the key in the config itself: the DHCP server reads the `pki` node as it stands, so it has no ACME key. */
  storedCertificates: string[];
  /** Key pairs with a private key (an RSA local key). */
  privateKeys: string[];
  /** Key pairs with a public key (an RSA remote key). */
  publicKeys: string[];
  dh: string[];
  /** OpenVPN shared secrets. */
  sharedSecrets: string[];
  /** OpenSSH keys. */
  openssh: string[];
}

export interface PickLists {
  routeMaps: string[];
  /** Access-list numbers. */
  accessLists: FamilyNames;
  prefixLists: FamilyNames;
  asPathLists: string[];
  communityLists: string[];
  extcommunityLists: string[];
  largeCommunityLists: string[];
  bfdProfiles: string[];
  /** Static routing table ids. */
  routingTables: string[];
  vrfs: VrfInstance[];
  /** Neighbors and peer-groups of the global BGP instance. */
  bgpPeers: string[];
  /** Neighbors and peer-groups of the BGP instance of every VRF. */
  vrfBgpPeers: string[];
  /** Every interface of the router, by name. */
  interfaces: InterfaceName[];
  pki: PkiNames;
  ipsecGroups: { ike: string[]; esp: string[] };
  /** The firewall groups; null when they were not read. */
  firewallGroups: GroupsConfigResponse | null;
  flowtables: string[];
}

export type PickListKind = keyof PickLists;

const named = (items: { name: string }[]): string[] => items.map((item) => item.name);

export function pkiNames(config: PKIConfigResponse): PkiNames {
  const keyed = config.certificates.filter((item) => !!item.private_key || !!item.acme);
  const unlocked = keyed.filter((item) => !item.password_protected);
  return {
    loaded: true,
    cas: named(config.ca),
    certificates: named(keyed),
    unlockedCertificates: named(unlocked),
    storedCertificates: named(unlocked.filter((item) => !!item.private_key)),
    privateKeys: named(config.key_pairs.filter((item) => !!item.private_key)),
    publicKeys: named(config.key_pairs.filter((item) => !!item.public_key)),
    dh: named(config.dh),
    sharedSecrets: named(config.openvpn_shared_secrets),
    openssh: named(config.openssh),
  };
}

const bgpPeerNames = (config: { neighbors: { address: string }[]; peer_groups: { name: string }[] }): string[] => [
  ...config.neighbors.map((neighbor) => neighbor.address),
  ...named(config.peer_groups),
];

const READERS: { [Kind in PickListKind]: () => Promise<PickLists[Kind]> } = {
  routeMaps: async () => named((await routeMapService.getConfig()).route_maps),
  accessLists: async () => {
    const { ipv4_lists, ipv6_lists } = await accessListService.getConfig();
    return { ipv4: ipv4_lists.map((list) => list.number), ipv6: ipv6_lists.map((list) => list.number) };
  },
  prefixLists: async () => {
    const { ipv4_lists, ipv6_lists } = await prefixListService.getConfig();
    return { ipv4: named(ipv4_lists), ipv6: named(ipv6_lists) };
  },
  asPathLists: async () => named((await asPathListService.getConfig()).as_path_lists),
  communityLists: async () => named((await communityListService.getConfig()).community_lists),
  extcommunityLists: async () => named((await extcommunityListService.getConfig()).extcommunity_lists),
  largeCommunityLists: async () => named((await largeCommunityListService.getConfig()).large_community_lists),
  bfdProfiles: async () => named((await bfdService.getConfig()).profiles),
  routingTables: async () => (await staticRoutesService.getConfig()).routing_tables.map((table) => String(table.table_id)),
  vrfs: async () => (await vrfService.getConfig()).instances,
  bgpPeers: async () => bgpPeerNames(await bgpService.getConfig()),
  vrfBgpPeers: async () => (await vrfService.getConfig()).instances.flatMap((vrf) => bgpPeerNames(vrf.bgp.config)),
  interfaces: async () =>
    [...(await showService.getAllInterfaces()).interfaces].sort((a, b) => a.name.localeCompare(b.name)),
  pki: async () => pkiNames(await pkiService.getConfig()),
  ipsecGroups: async () => {
    const { ike_groups, esp_groups } = await ipsecService.getConfig();
    return { ike: named(ike_groups), esp: named(esp_groups) };
  },
  firewallGroups: () => firewallGroupsService.getConfig(),
  flowtables: async () => named((await flowtablesService.getConfig()).flowtables),
};

const EMPTY: PickLists = {
  routeMaps: [],
  accessLists: { ipv4: [], ipv6: [] },
  prefixLists: { ipv4: [], ipv6: [] },
  asPathLists: [],
  communityLists: [],
  extcommunityLists: [],
  largeCommunityLists: [],
  bfdProfiles: [],
  routingTables: [],
  vrfs: [],
  bgpPeers: [],
  vrfBgpPeers: [],
  interfaces: [],
  pki: {
    loaded: false,
    cas: [],
    certificates: [],
    unlockedCertificates: [],
    storedCertificates: [],
    privateKeys: [],
    publicKeys: [],
    dh: [],
    sharedSecrets: [],
    openssh: [],
  },
  ipsecGroups: { ike: [], esp: [] },
  firewallGroups: null,
  flowtables: [],
};

/** The lists before they are read: all empty. */
export function emptyPickLists<Kind extends PickListKind>(kinds: readonly Kind[]): Pick<PickLists, Kind> {
  const lists: Partial<PickLists> = {};
  const clear = <K extends PickListKind>(kind: K) => {
    lists[kind] = EMPTY[kind];
  };
  kinds.forEach(clear);
  return lists as Pick<PickLists, Kind>;
}

export interface PickListsAnswer<Kind extends PickListKind> {
  lists: Pick<PickLists, Kind>;
  /** The lists that failed to load, then what the backend said about it. */
  errors: string[];
}

/**
 * Reads the lists side by side; never rejects. `failed` gives the translated text of a list that
 * could not be read (`usePickListText`).
 */
export async function readPickLists<Kind extends PickListKind>(
  kinds: readonly Kind[],
  failed: (kind: Kind) => string,
): Promise<PickListsAnswer<Kind>> {
  const lists = emptyPickLists(kinds);
  const failures: { message: string; reason: string }[] = [];
  const read = async <K extends Kind>(kind: K) => {
    try {
      lists[kind] = await READERS[kind]();
      return null;
    } catch (err) {
      return isRefused(err) ? null : { message: failed(kind), reason: answeredMessage(err, "") };
    }
  };
  for (const failure of await Promise.all(kinds.map(read))) if (failure) failures.push(failure);
  const reasons = failures.map(({ reason }) => reason).filter(Boolean);
  return { lists, errors: [...failures.map(({ message }) => message), ...new Set(reasons)] };
}

/** The error texts of several reads as one, a line they share said once; null without any. */
export function errorLines(...errors: (string | null)[]): string | null {
  return [...new Set(errors.flatMap((error) => error?.split("\n") ?? []))].join("\n") || null;
}
