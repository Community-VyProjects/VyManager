import type { BabelConfig } from "@/lib/api/babel";
import type { BfdConfig } from "@/lib/api/bfd";
import type { FirewallGlobalOptionsConfig } from "@/lib/api/firewall-global-options";
import type { HAConfig } from "@/lib/api/high-availability";
import type { IPSecConfigResponse } from "@/lib/api/ipsec";
import type { IsisConfig, IsisGlobalConfig } from "@/lib/api/isis";
import type { L2TPAuthentication, L2TPConfigResponse } from "@/lib/api/l2tp";
import type { MplsConfig, MplsLdpConfig } from "@/lib/api/mpls";
import type { NAT66ConfigResponse } from "@/lib/api/nat66";
import type { OpenfabricConfig } from "@/lib/api/openfabric";
import type { OspfConfig } from "@/lib/api/ospf";
import type { Ospfv3Config } from "@/lib/api/ospfv3";
import type { RipConfig } from "@/lib/api/rip";
import type { RipNgConfig } from "@/lib/api/ripng";
import type { RpkiConfig } from "@/lib/api/rpki";
import type { StaticRoutesConfig } from "@/lib/api/static-routes";
import type { SystemConfig } from "@/lib/api/system-settings";
import type { TrafficEngineeringConfig } from "@/lib/api/traffic-engineering";
import type {
  BABEL_TABS,
  BFD_TABS,
  GLOBAL_OPTION_CARDS,
  HIGH_AVAILABILITY_TABS,
  IPSEC_TABS,
  ISIS_TABS,
  L2TP_TABS,
  MPLS_TABS,
  NAT66_TYPES,
  OPENFABRIC_TABS,
  OSPF_TABS,
  OSPFV3_TABS,
  RIP_TABS,
  RIPNG_TABS,
  RPKI_TABS,
  STATIC_ROUTE_TABS,
  SYSTEM_SETTINGS_TABS,
  TRAFFIC_ENGINEERING_TABS,
} from "@/lib/query-tabs";

// Which tab of its screen shows each field of a config answer. A path starts at the answer's
// top-level key. Every key is listed, so a field added to an answer has to be given its tab here.

type Tab<Tabs extends readonly string[]> = Tabs[number];
type TabsOf<Config, Tabs extends readonly string[]> = Record<keyof Config, Tab<Tabs>>;

/** The tab of the path's first key; `fallback` for the answer itself (an empty path). */
function tabAt<K extends string, T extends string>(tabs: Record<K, T>, path: readonly string[], fallback: T): T {
  const [key] = path;
  return key !== undefined && Object.hasOwn(tabs, key) ? tabs[key as K] : fallback;
}

const SYSTEM_SETTINGS: TabsOf<SystemConfig, typeof SYSTEM_SETTINGS_TABS> = {
  hostname: "general",
  domain_name: "general",
  domain_search: "general",
  name_servers: "general",
  time_zone: "general",
  performance: "general",
  login: "users",
  max_login_session: "users",
  login_radius: "users",
  login_tacacs: "users",
  syslog: "syslog",
  syslog_marker: "syslog",
  conntrack: "conntrack",
  conntrack_log: "conntrack",
  conntrack_ignore: "conntrack",
  conntrack_global_timeouts: "conntrack",
  conntrack_timeout_custom: "conntrack",
  ip: "ipsettings",
  ipv6: "ipsettings",
  config_management: "advanced",
  static_host_mapping: "hostmap",
  console_devices: "advanced",
  console_powersave: "advanced",
  sysctl_parameters: "advanced",
  watchdog: "advanced",
  wireless_country_code: "advanced",
  frr: "advanced",
  lcd: "advanced",
  options: "advanced",
  proxy: "advanced",
  logs: "advanced",
  update_check: "advanced",
  flow_accounting: "flowaccounting",
  sflow: "flowaccounting",
  task_scheduler: "scheduler",
  acceleration: "advanced",
};

/** The tab of the System page, and the card on its Conntrack tab. */
export function systemSettingsLink(path: string[]): Record<string, string> {
  const tab = tabAt(SYSTEM_SETTINGS, path, "general");
  const [top, field = ""] = path;
  if (top !== "conntrack") return { tab };
  if (field.startsWith("tcp_")) return { tab, section: "tcp-settings" };
  return field.endsWith("_size") || field === "flow_accounting" ? { tab, section: "table-sizes" } : { tab };
}

const L2TP: TabsOf<L2TPConfigResponse, typeof L2TP_TABS> = {
  configured: "overview",
  description: "overview",
  outside_address: "overview",
  gateway_address: "overview",
  mtu: "overview",
  name_servers: "overview",
  wins_servers: "overview",
  default_pool: "overview",
  default_ipv6_pool: "overview",
  max_concurrent_sessions: "overview",
  thread_count: "overview",
  authentication: "auth",
  ipsec_settings: "overview",
  client_ip_pools: "pools",
  client_ipv6_pools: "ipv6pools",
  ppp_options: "overview",
  lns: "overview",
  limits: "overview",
  log: "overview",
  extended_scripts: "overview",
  shaper: "overview",
  snmp: "overview",
  totals: "overview",
};

const L2TP_AUTHENTICATION: TabsOf<L2TPAuthentication, typeof L2TP_TABS> = {
  mode: "auth",
  protocols: "auth",
  local_users: "users",
  radius: "radius",
};

export const l2tpTab = (path: string[]) =>
  path[0] === "authentication" ? tabAt(L2TP_AUTHENTICATION, path.slice(1), "auth") : tabAt(L2TP, path, "overview");

const HIGH_AVAILABILITY: TabsOf<HAConfig, typeof HIGH_AVAILABILITY_TABS> = { disabled: "vrrp", vrrp: "vrrp", virtual_servers: "vs" };

export const highAvailabilityTab = (path: string[]): Tab<typeof HIGH_AVAILABILITY_TABS> =>
  path[0] === "vrrp" && path[1] === "sync_groups" ? "sync" : tabAt(HIGH_AVAILABILITY, path, "vrrp");

const NAT66: TabsOf<NAT66ConfigResponse, typeof NAT66_TYPES> = {
  source_rules: "source",
  destination_rules: "destination",
  total: "source",
};

export const nat66Type = (path: string[]) => tabAt(NAT66, path, "source");

const OSPF: TabsOf<OspfConfig, typeof OSPF_TABS> = {
  configured: "overview",
  parameters: "overview",
  areas: "areas",
  interfaces: "interfaces",
  redistribute: "redistribute",
  default_information: "overview",
  distance: "advanced",
  timers_throttle_spf: "advanced",
  max_metric_router_lsa: "advanced",
  graceful_restart: "advanced",
  neighbors: "advanced",
  access_lists: "advanced",
  default_metric: "overview",
  mpls_te: "advanced",
  summary_addresses: "advanced",
  segment_routing: "advanced",
  auto_cost_reference_bandwidth: "overview",
  log_adjacency_changes: "overview",
  log_adjacency_changes_detail: "overview",
  passive_interface_default: "overview",
  maximum_paths: "overview",
  ldp_sync: "advanced",
  ldp_sync_holddown: "advanced",
  refresh_timers: "advanced",
  aggregation_timer: "advanced",
  capability_opaque: "advanced",
};

export const ospfTab = (path: string[]) => tabAt(OSPF, path, "overview");

const OSPFV3: TabsOf<Ospfv3Config, typeof OSPFV3_TABS> = {
  configured: "overview",
  parameters: "overview",
  areas: "areas",
  interfaces: "interfaces",
  redistribute: "redistribute",
  default_information: "overview",
  distance: "advanced",
  graceful_restart: "advanced",
  auto_cost_reference_bandwidth: "overview",
  log_adjacency_changes: "overview",
  log_adjacency_changes_detail: "overview",
};

export const ospfv3Tab = (path: string[]) => tabAt(OSPFV3, path, "overview");

const ISIS: TabsOf<IsisConfig, typeof ISIS_TABS> = {
  enabled: "overview",
  global_config: "overview",
  interfaces: "interfaces",
  redistribute_ipv4: "redistribute",
  redistribute_ipv6: "redistribute",
  default_info_ipv4: "overview",
  default_info_ipv6: "overview",
  segment_routing: "advanced",
  traffic_engineering: "advanced",
  fast_reroute: "advanced",
  srv6_locator_names: "advanced",
};

const ISIS_GLOBAL: TabsOf<IsisGlobalConfig, typeof ISIS_TABS> = {
  net: "overview",
  level: "overview",
  metric_style: "overview",
  dynamic_hostname: "overview",
  purge_originator: "overview",
  advertise_passive_only: "overview",
  advertise_high_metrics: "overview",
  set_attached_bit: "overview",
  set_overload_bit: "overview",
  log_adjacency_changes: "overview",
  topology: "overview",
  lsp_mtu: "advanced",
  lsp_gen_interval: "advanced",
  lsp_refresh_interval: "advanced",
  max_lsp_lifetime: "advanced",
  spf_interval: "advanced",
  area_password_md5: "overview",
  area_password_plaintext: "overview",
  domain_password_md5: "overview",
  domain_password_plaintext: "overview",
  ldp_sync: "advanced",
  ldp_sync_holddown: "advanced",
  spf_delay_ietf: "advanced",
};

export const isisTab = (path: string[]) =>
  path[0] === "global_config" ? tabAt(ISIS_GLOBAL, path.slice(1), "overview") : tabAt(ISIS, path, "overview");

const RIP: TabsOf<RipConfig, typeof RIP_TABS> = {
  configured: "overview",
  default_distance: "overview",
  default_information_originate: "overview",
  default_metric: "overview",
  route_map: "overview",
  version: "overview",
  networks: "networks",
  neighbors: "networks",
  routes: "networks",
  passive_interfaces: "networks",
  distribute_list: "filters",
  interfaces: "interfaces",
  network_distances: "filters",
  redistribute: "redistribute",
  timers: "overview",
};

export const ripTab = (path: string[]) => tabAt(RIP, path, "overview");

const RIPNG: TabsOf<RipNgConfig, typeof RIPNG_TABS> = {
  configured: "overview",
  default_information_originate: "overview",
  default_metric: "overview",
  route_map: "overview",
  aggregate_addresses: "networks",
  networks: "networks",
  routes: "networks",
  passive_interfaces: "networks",
  distribute_list: "filters",
  interfaces: "interfaces",
  redistribute: "redistribute",
  timers: "overview",
};

export const ripngTab = (path: string[]) => tabAt(RIPNG, path, "overview");

const BABEL: TabsOf<BabelConfig, typeof BABEL_TABS> = {
  configured: "interfaces",
  interfaces: "interfaces",
  parameters: "parameters",
  redistribute: "redistribute",
  distribute_list: "distribute-list",
};

export const babelTab = (path: string[]) => tabAt(BABEL, path, "interfaces");

const OPENFABRIC: TabsOf<OpenfabricConfig, typeof OPENFABRIC_TABS> = {
  enabled: "overview",
  net: "overview",
  domains: "domains",
};

export const openfabricTab = (path: string[]) => tabAt(OPENFABRIC, path, "overview");

const BFD: TabsOf<BfdConfig, typeof BFD_TABS> = { peers: "peers", profiles: "profiles" };

export const bfdTab = (path: string[]) => tabAt(BFD, path, "peers");

const MPLS: Record<Exclude<keyof MplsConfig, "ldp">, Tab<typeof MPLS_TABS>> = {
  enabled: "overview",
  interfaces: "overview",
  parameters: "overview",
};

const MPLS_LDP: TabsOf<MplsLdpConfig, typeof MPLS_TABS> = {
  router_id: "ldp-general",
  interfaces: "ldp-interfaces",
  neighbors: "neighbors",
  discovery: "ldp-general",
  allocation: "filters",
  export: "filters",
  ldp_import: "filters",
  targeted_neighbor_ipv4: "targeted",
  targeted_neighbor_ipv6: "targeted",
  parameters: "ldp-general",
};

export const mplsTab = (path: string[]) =>
  path[0] === "ldp" ? tabAt(MPLS_LDP, path.slice(1), "ldp-general") : tabAt(MPLS, path, "overview");

const RPKI: TabsOf<RpkiConfig, typeof RPKI_TABS> = {
  configured: "cache-servers",
  cache_servers: "cache-servers",
  expire_interval: "settings",
  polling_period: "settings",
  retry_interval: "settings",
};

export const rpkiTab = (path: string[]) => tabAt(RPKI, path, "cache-servers");

const TRAFFIC_ENGINEERING: TabsOf<TrafficEngineeringConfig, typeof TRAFFIC_ENGINEERING_TABS> = {
  configured: "admin-groups",
  admin_groups: "admin-groups",
  interfaces: "interfaces",
};

export const trafficEngineeringTab = (path: string[]) => tabAt(TRAFFIC_ENGINEERING, path, "admin-groups");

const GLOBAL_OPTIONS: TabsOf<FirewallGlobalOptionsConfig, typeof GLOBAL_OPTION_CARDS> = {
  configured: "security-options",
  all_ping: "icmp-settings",
  broadcast_ping: "icmp-settings",
  directed_broadcast: "icmp-settings",
  ip_src_route: "source-routing",
  ipv6_src_route: "source-routing",
  receive_redirects: "icmp-redirects",
  ipv6_receive_redirects: "icmp-redirects",
  send_redirects: "icmp-redirects",
  log_martians: "security-options",
  source_validation: "security-options",
  ipv6_source_validation: "security-options",
  syn_cookies: "security-options",
  twa_hazards_protection: "security-options",
  resolver_cache: "dns-resolver",
  resolver_interval: "dns-resolver",
  state_policy: "state-policies",
  bridged_traffic: "bridged-traffic",
  geoip: "geoip",
  timeouts: "connection-timeouts",
};

/** The card of the Global Options page, which is one long page without tabs. */
export const globalOptionsCard = (path: string[]) => tabAt(GLOBAL_OPTIONS, path, "security-options");

const IPSEC: TabsOf<IPSecConfigResponse, typeof IPSEC_TABS> = {
  ike_groups: "ike",
  esp_groups: "esp",
  site_to_site_peers: "s2s",
  remote_access: "settings",
  profiles: "settings",
  authentication: "auth",
  options: "settings",
  log: "settings",
  interfaces: "settings",
  disable_uniqreqids: "settings",
  totals: "s2s",
};

const IPSEC_REMOTE_ACCESS: TabsOf<IPSecConfigResponse["remote_access"], typeof IPSEC_TABS> = {
  connections: "ra",
  pools: "pools",
  dhcp: "settings",
  radius: "settings",
};

export const ipsecTab = (path: string[]) =>
  path[0] === "remote_access" ? tabAt(IPSEC_REMOTE_ACCESS, path.slice(1), "settings") : tabAt(IPSEC, path, "s2s");

const STATIC_ROUTES: TabsOf<StaticRoutesConfig, typeof STATIC_ROUTE_TABS> = {
  ipv4_routes: "routes",
  ipv6_routes: "routes",
  routing_tables: "tables",
  route_map: "routes",
  arp_interfaces: "arp",
  multicast_routes: "mroute",
  neighbor_proxy: "neighbor-proxy",
};

/** The tab of the Static Routes page, and the family of its global list. A table lists both families together. */
export function staticRoutesLink(path: string[]): Record<string, string> {
  const section = tabAt(STATIC_ROUTES, path, "routes");
  return section === "routes" ? { section, family: path[0] === "ipv6_routes" ? "ipv6" : "ipv4" } : { section };
}
