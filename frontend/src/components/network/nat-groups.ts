import type { FirewallGroup, GroupsConfigResponse } from "@/lib/api/types/firewall-groups";

/** The configured groups of each CLI group type a NAT rule names (`interface-group` for its interface). */
export const NAT_GROUP_LISTS: Record<string, (config: GroupsConfigResponse) => FirewallGroup[]> = {
  "address-group": (config) => config.address_groups,
  "network-group": (config) => config.network_groups,
  "domain-group": (config) => config.domain_groups,
  "mac-group": (config) => config.mac_groups,
  "port-group": (config) => config.port_groups,
  "interface-group": (config) => config.interface_groups,
};

/** `nat` message keys of the group types the labs serve; a type without one shows its CLI name. */
export const NAT_GROUP_LABEL_KEYS = {
  "address-group": "form.addressGroup",
  "network-group": "form.networkGroup",
  "domain-group": "form.domainGroup",
  "mac-group": "form.macGroup",
  "port-group": "form.portGroup",
} as const;

/** The label of a group type through the caller's `nat` translator. */
export function natGroupLabel(
  t: (key: (typeof NAT_GROUP_LABEL_KEYS)[keyof typeof NAT_GROUP_LABEL_KEYS]) => string,
  type: string,
): string {
  return type in NAT_GROUP_LABEL_KEYS ? t(NAT_GROUP_LABEL_KEYS[type as keyof typeof NAT_GROUP_LABEL_KEYS]) : type;
}

/** Names of the configured groups of one type; [] when the groups are not loaded or the type is unknown. */
export function natGroupNames(config: GroupsConfigResponse | null, type: string): string[] {
  return config && NAT_GROUP_LISTS[type] ? NAT_GROUP_LISTS[type](config).map((group) => group.name) : [];
}

/** Members of a configured group by type and name (a stored `!` inversion is ignored). */
export function natGroupMembers(config: GroupsConfigResponse | null, type: string, name: string): string[] {
  const clean = name.startsWith("!") ? name.substring(1) : name;
  const list = config && NAT_GROUP_LISTS[type] ? NAT_GROUP_LISTS[type](config) : [];
  return list.find((group) => group.name === clean)?.members ?? [];
}
