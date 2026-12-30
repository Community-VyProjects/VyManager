/** The sections of each page a link can name, and how a page reads the one it is asked for.
 *  A page must read the parameter that navigation and search send. */

const BGP_TABS = [
  "overview",
  "neighbors",
  "peer-groups",
  "address-families",
  "parameters",
  "bmp",
] as const;

type BgpTab = (typeof BGP_TABS)[number];

export function bgpTabFromSearch(
  get: (key: string) => string | null,
): BgpTab | null {
  // Every protocol of the page uses `tab`: it is BGP's only on a BGP link.
  const value = get("protocol") === "bgp" ? get("tab") : null;
  return (BGP_TABS as readonly string[]).includes(value ?? "")
    ? (value as BgpTab)
    : null;
}

const CONTAINER_TABS = [
  "containers",
  "networks",
  "registries",
  "images",
  "apps",
] as const;

export type ContainerTab = (typeof CONTAINER_TABS)[number];

/** Nav emits `running` for the containers list tab. */
const CONTAINER_TAB_FROM_NAV: Record<string, ContainerTab> = {
  running: "containers",
  containers: "containers",
  networks: "networks",
  registries: "registries",
  images: "images",
  apps: "apps",
};

export function containerTabFromSearch(
  get: (key: string) => string | null,
): ContainerTab | null {
  const value = get("tab");
  return value ? CONTAINER_TAB_FROM_NAV[value] ?? null : null;
}

export const STATIC_ROUTE_TABS = ["routes", "arp", "mroute", "neighbor-proxy", "tables"] as const;
export const ROUTE_FAMILIES = ["ipv4", "ipv6"] as const;
export const ROUTE_POLICY_TYPES = ["route", "route6"] as const;
export const PKI_TABS = ["certificates", "ca", "keypairs", "dh", "openssh", "openvpn", "x509"] as const;
export type PkiTab = (typeof PKI_TABS)[number];
export const DHCP_SERVER_TABS = ["subnets", "ranges", "static", "leases"] as const;
export const IPSEC_TABS = ["s2s", "ra", "ike", "esp", "auth", "pools", "settings"] as const;
export const PPPOE_SERVER_TABS = ["overview", "sessions", "interfaces", "auth", "pools", "ipv6pools", "ppp-options", "advanced"] as const;
export const IPOE_SERVER_TABS = ["overview", "interfaces", "local-auth", "radius", "pools", "ipv6pools", "advanced"] as const;
export const HIGH_AVAILABILITY_TABS = ["vrrp", "sync", "vs"] as const;
export const HAPROXY_TABS = ["backends", "services"] as const;
export const HAPROXY_DETAIL_TABS = ["config", "rules"] as const;
export const GLOBAL_OPTION_CARDS = [
  "icmp-settings", "source-routing", "icmp-redirects", "security-options", "dns-resolver", "state-policies",
  "bridged-traffic", "geoip", "connection-timeouts",
] as const;
export const NAT_TYPES = ["source", "destination", "static", "cgnat"] as const;
export const SYSTEM_SETTINGS_TABS = [
  "general", "users", "syslog", "conntrack", "hostmap", "ipsettings", "scheduler", "flowaccounting", "advanced", "history",
] as const;
export const L2TP_TABS = ["overview", "users", "radius", "pools", "ipv6pools", "auth"] as const;
export const NAT66_TYPES = ["source", "destination"] as const;
export const CGNAT_TABS = ["pools", "rules"] as const;
export const VLAN_LEVELS = ["vif", "vif-s", "vif-c"] as const;
export const VLAN_PARENTS = ["ethernet", "bonding"] as const;
export const OSPF_TABS = ["overview", "areas", "interfaces", "redistribute", "advanced"] as const;
export const OSPFV3_TABS = ["overview", "areas", "interfaces", "redistribute", "advanced"] as const;
export const ISIS_TABS = ["overview", "interfaces", "redistribute", "advanced"] as const;
export const RIP_TABS = ["overview", "networks", "interfaces", "redistribute", "filters"] as const;
export const RIPNG_TABS = ["overview", "networks", "interfaces", "redistribute", "filters"] as const;
export const BABEL_TABS = ["interfaces", "parameters", "redistribute", "distribute-list"] as const;
export const OPENFABRIC_TABS = ["overview", "domains", "interfaces"] as const;
export const BFD_TABS = ["peers", "live", "profiles"] as const;
export const MPLS_TABS = ["overview", "ldp-interfaces", "neighbors", "ldp-general", "filters", "targeted"] as const;
export const RPKI_TABS = ["cache-servers", "settings"] as const;
export const TRAFFIC_ENGINEERING_TABS = ["admin-groups", "interfaces"] as const;

const CONNTRACK_SECTIONS = ["table-sizes", "tcp-settings"] as const;

type ConntrackSection = (typeof CONNTRACK_SECTIONS)[number];

export function conntrackSectionFromSearch(
  get: (key: string) => string | null,
): ConntrackSection | null {
  const value = get("section");
  return (CONNTRACK_SECTIONS as readonly string[]).includes(value ?? "")
    ? (value as ConntrackSection)
    : null;
}

const ADMINISTRATION_TABS = [
  "instance",
  "users",
  "authentication",
  "tokens",
  "backup",
] as const;

export type AdministrationTab = (typeof ADMINISTRATION_TABS)[number];

/** Nav emits `section`. Site Manager used user-management / api-tokens. */
const ADMINISTRATION_TAB_FROM_NAV: Record<string, AdministrationTab> = {
  instance: "instance",
  users: "users",
  "user-management": "users",
  authentication: "authentication",
  tokens: "tokens",
  "api-tokens": "tokens",
  backup: "backup",
};

export function administrationTabFromSearch(
  get: (key: string) => string | null,
): AdministrationTab | null {
  const value = get("section") ?? get("tab");
  return value ? ADMINISTRATION_TAB_FROM_NAV[value] ?? null : null;
}

/** Opens the appliance instance editor. `ssh` is the SSH key setup tab. */
export const INSTANCE_EDITOR_QUERY = "edit";

const INSTANCE_EDITOR_TABS = ["basic", "connection", "ssh"] as const;

export type InstanceEditorTab = (typeof INSTANCE_EDITOR_TABS)[number];

function isInstanceEditorTab(value: string): value is InstanceEditorTab {
  return (INSTANCE_EDITOR_TABS as readonly string[]).includes(value);
}

export function instanceEditorTabFromSearch(
  get: (key: string) => string | null,
): InstanceEditorTab | null {
  const value = get(INSTANCE_EDITOR_QUERY);
  return value && isInstanceEditorTab(value) ? value : null;
}

/** Open the editor once per query value, and only after the instance has loaded. */
export function instanceEditorToOpen(
  tab: InstanceEditorTab | null,
  hasInstance: boolean,
  honored: string | null,
): InstanceEditorTab | null {
  if (!tab || !hasInstance || honored === tab) return null;
  return tab;
}

/** Drop the editor query. Keep the administration section and any other params. */
export function administrationPathAfterEditorClose(search: string): string {
  const next = new URLSearchParams(search);
  next.delete(INSTANCE_EDITOR_QUERY);
  const query = next.toString();
  return query ? `/administration?${query}` : "/administration";
}

/** A click on a page whose link can name a section: the link's whole query string then, and the section picked. */
export interface SectionPick<T extends string> {
  link: string;
  id: T;
}

/**
 * The section a page of several shows: the user's pick while the link is still the one it was at
 * that click, else the section the link names (`asked`), else the first. `link` is the whole query
 * string, so a later link that names the same section beside another parameter is followed again.
 * Always one of `shown`, or null when there is none to show.
 */
export function shownSection<T extends string>(shown: readonly T[], asked: string | null, link: string, pick: SectionPick<T> | null): T | null {
  const wanted = pick && pick.link === link ? pick.id : asked;
  return shown.find((id) => id === wanted) ?? shown[0] ?? null;
}

/** Which query parameter of a link names the section of a screen, and for which links it does. */
export interface LinkedSection {
  /** `tab` when left out. */
  param?: string;
  /**
   * The other parameters the link must carry for `param` to mean this screen: a page of several
   * protocols has one `tab`, which belongs to the protocol the link names.
   */
  of?: Readonly<Record<string, string>>;
}

/** The section the link asks this screen for, or null when it names none or speaks of another screen. */
export function askedSection(get: (key: string) => string | null, { param = "tab", of = {} }: LinkedSection = {}): string | null {
  return Object.entries(of).every(([key, value]) => get(key) === value) ? get(param) : null;
}
