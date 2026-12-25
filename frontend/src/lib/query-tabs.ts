/** Query-param tab helpers for routing pages. Nav emits `section` for static
 *  routes and `tab` for BGP; pages must consume the name nav actually sends. */

const STATIC_ROUTE_TABS = [
  "routes",
  "arp",
  "mroute",
  "neighbor-proxy",
  "tables",
] as const;

type StaticRouteTab = (typeof STATIC_ROUTE_TABS)[number];

export function staticRouteTabFromSearch(
  get: (key: string) => string | null,
): StaticRouteTab | null {
  const value = get("section") ?? get("tab");
  return (STATIC_ROUTE_TABS as readonly string[]).includes(value ?? "")
    ? (value as StaticRouteTab)
    : null;
}

/** The route family a search hit opens on the static routes list (`family=ipv6` for an IPv6 route). */
export function staticRouteFamilyFromSearch(
  get: (key: string) => string | null,
): "ipv4" | "ipv6" | null {
  const value = get("family");
  return value === "ipv4" || value === "ipv6" ? value : null;
}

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
  const value = get("tab");
  return (BGP_TABS as readonly string[]).includes(value ?? "")
    ? (value as BgpTab)
    : null;
}

const PKI_TABS = ["certificates", "ca", "keypairs", "dh", "openssh", "openvpn", "x509"] as const;

export type PkiTab = (typeof PKI_TABS)[number];

function isPkiTab(value: string | null): value is PkiTab {
  return (PKI_TABS as readonly string[]).includes(value ?? "");
}

/** Nav and search emit `tab` for the PKI page. */
export function pkiTabFromSearch(
  get: (key: string) => string | null,
): PkiTab | null {
  const value = get("tab");
  return isPkiTab(value) ? value : null;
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

const DHCP_SERVER_TABS = ["subnets", "ranges", "static", "leases"] as const;

type DhcpServerTab = (typeof DHCP_SERVER_TABS)[number];

/** Nav and search emit `section` for the DHCP server page. */
export function dhcpServerTabFromSearch(
  get: (key: string) => string | null,
): DhcpServerTab | null {
  const value = get("section");
  return (DHCP_SERVER_TABS as readonly string[]).includes(value ?? "")
    ? (value as DhcpServerTab)
    : null;
}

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
