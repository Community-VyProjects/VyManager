// Test data of the BGP save paths, and a drive through every one of them
// (the op-coverage test compares what it sends with the backend builder).
import type {
  BgpAddressFamily,
  BgpAddressFamilyEvpn,
  BgpAddressFamilyVpn,
  BgpBmp,
  BgpBmpTarget,
  BgpConfig,
  BgpNeighbor,
  BgpNeighborAddressFamilyConfig,
  BgpNeighborInterface,
  BgpParameters,
  BgpPeerGroup,
  BgpWriteService,
} from "./bgp";
import type { BgpRanges } from "./bgp-ranges";
import {
  BGP_PARAMETER_FLAGS,
  bgpAfDistanceForm,
  bgpAfDistanceProblem,
  bgpAfVpnForm,
  bgpAfVpnProblem,
  bgpAggregateProblem,
  bgpBmpMirrorBufferProblem,
  bgpBmpTargetForm,
  bgpBmpTargetProblem,
  bgpEvpnForm,
  bgpEvpnProblem,
  bgpInterfaceRows,
  bgpListenForm,
  bgpListenProblem,
  bgpMaximumPathsProblem,
  bgpNeighborDraft,
  bgpNeighborProblem,
  bgpNetworkProblem,
  bgpOverviewForm,
  bgpOverviewProblem,
  bgpParametersForm,
  bgpParametersProblem,
  bgpPathLimitProblem,
  bgpPeerGroupDraft,
  bgpPeerGroupProblem,
  bgpRedistributeMetricProblem,
  bgpSrv6Form,
  bgpSrv6Problem,
  BLANK_NETWORK,
  BLANK_PEER_AF,
  type BgpOverviewForm,
} from "./bgp-save-ops";

/** The builder RANGES table of VyOS 1.5, as `capabilities.ranges` serves it. */
export const RANGES: BgpRanges = {
  asn: { min: 1, max: 4294967294 },
  timers_keepalive: { min: 1, max: 65535 },
  timers_holdtime: { min: 0, max: 65535 },
  timers_connect: { min: 0, max: 65535 },
  default_local_pref: { min: 0, max: 4294967295 },
  minimum_holdtime: { min: 1, max: 65535 },
  conditional_advertisement_timer: { min: 5, max: 240 },
  dampening_half_life: { min: 1, max: 45 },
  dampening_max_suppress_time: { min: 1, max: 255 },
  dampening_re_use: { min: 1, max: 20000 },
  dampening_start_suppress_time: { min: 1, max: 20000 },
  distance: { min: 1, max: 255 },
  graceful_restart_stalepath_time: { min: 1, max: 3600 },
  tcp_keepalive_idle: { min: 1, max: 65535 },
  tcp_keepalive_interval: { min: 1, max: 65535 },
  tcp_keepalive_probes: { min: 1, max: 30 },
  port: { min: 1, max: 65535 },
  ebgp_multihop: { min: 1, max: 255 },
  advertisement_interval: { min: 0, max: 600 },
  ttl_security_hops: { min: 1, max: 254 },
  path_attribute: { min: 1, max: 255 },
  allowas_in_number: { min: 1, max: 10 },
  distribute_list: { min: 1, max: 65535 },
  maximum_prefix: { min: 1, max: 4294967295 },
  weight: { min: 1, max: 65535 },
  maximum_paths: { min: 1, max: 256 },
  redistribute_metric: { min: 1, max: 4294967295 },
  redistribute_table: { min: 1, max: 200 },
  label: { min: 0, max: 1048575 },
  network_path_limit: { min: 0, max: 255 },
  sid_index: { min: 1, max: 1048575 },
  evi_limit: { min: 1, max: 1000 },
  vni: { min: 1, max: 16777215 },
  listen_limit: { min: 1, max: 5000 },
  bmp_mirror_buffer_limit: { min: 0, max: 4294967294 },
  bmp_min_retry: { min: 100, max: 86400000 },
  bmp_max_retry: { min: 100, max: 4294967295 },
  bfd_strict_hold_time: { min: 1, max: 4294967295 },
  input_queue_limit: { min: 1, max: 4294967295 },
  output_queue_limit: { min: 1, max: 4294967295 },
  update_delay_establish_wait: { min: 1, max: 3600 },
  update_delay_max_delay: { min: 0, max: 3600 },
};

export const AF_FULL: BgpNeighborAddressFamilyConfig = {
  route_map_export: "RM-OUT",
  route_map_import: "RM-IN",
  prefix_list_export: "PL-OUT",
  prefix_list_import: "PL-IN",
  filter_list_export: "AS-OUT",
  filter_list_import: "AS-IN",
  // A prefix-list and a distribute-list cannot share a direction: AF_DISTRIBUTE holds the other pair.
  distribute_list_export: null,
  distribute_list_import: null,
  soft_reconfiguration_inbound: true,
  route_reflector_client: true,
  route_server_client: true,
  nexthop_self: true,
  nexthop_self_force: true,
  addpath_tx_all: true,
  addpath_tx_per_as: true,
  allowas_in_number: 3,
  as_override: true,
  attribute_unchanged_as_path: true,
  attribute_unchanged_med: true,
  attribute_unchanged_next_hop: true,
  default_originate: true,
  default_originate_route_map: "RM-DEF",
  maximum_prefix: 1000,
  maximum_prefix_out: 500,
  remove_private_as: true,
  remove_private_as_all: true,
  disable_send_community_extended: true,
  disable_send_community_standard: true,
  weight: 100,
  unsuppress_map: "RM-UN",
  capability_orf_prefix_list_receive: true,
  capability_orf_prefix_list_send: true,
  conditionally_advertise_advertise_map: "RM-ADV",
  conditionally_advertise_exist_map: "RM-EX",
  conditionally_advertise_non_exist_map: null,
  // IPv6 families only: AF_DISTRIBUTE holds it.
  nexthop_local_unchanged: false,
};
export const AF_EMPTY: BgpNeighborAddressFamilyConfig = { ...BLANK_PEER_AF };
export const AF_DISTRIBUTE: BgpNeighborAddressFamilyConfig = { ...BLANK_PEER_AF, distribute_list_export: "10", distribute_list_import: "11", nexthop_local_unchanged: true };

const BFD_FULL = { enabled: true, check_control_plane_failure: true, profile: "BFD1", strict: true, strict_hold_time: 30 };
const BFD_EMPTY = { enabled: false, check_control_plane_failure: false, profile: null, strict: false, strict_hold_time: null };
const CAP_FULL = { dynamic: true, extended_nexthop: true, software_version: true };
const CAP_EMPTY = { dynamic: false, extended_nexthop: false, software_version: false };
const NO_PATH_ATTRIBUTE = { configured: false, discard: [], treat_as_withdraw: null };

/** A neighbor with nothing set but its remote-as; `patch` overrides. */
export function neighbor(patch: Partial<BgpNeighbor> = {}): BgpNeighbor {
  return {
    address: "192.0.2.1",
    remote_as: "65002",
    description: null,
    peer_group: null,
    update_source: null,
    password: null,
    port: null,
    shutdown: false,
    passive: false,
    solo: false,
    enforce_first_as: false,
    override_capability: false,
    strict_capability_match: false,
    disable_capability_negotiation: false,
    disable_connected_check: false,
    ebgp_multihop: null,
    advertisement_interval: null,
    graceful_restart: null,
    local_as: { asn: null, no_prepend: false, no_prepend_replace_as: false },
    local_role: null,
    local_role_strict: false,
    bfd: BFD_EMPTY,
    link_state: false,
    capability: CAP_EMPTY,
    timers: { connect: null, keepalive: null, holdtime: null },
    ttl_security_hops: null,
    path_attribute: NO_PATH_ATTRIBUTE,
    interface: null,
    address_families: {},
    ...patch,
  };
}

/** A peer-group with nothing set but its remote-as; `patch` overrides. */
export function peerGroup(patch: Partial<BgpPeerGroup> = {}): BgpPeerGroup {
  return {
    name: "PG",
    remote_as: "65002",
    description: null,
    update_source: null,
    password: null,
    port: null,
    shutdown: false,
    passive: false,
    solo: false,
    override_capability: false,
    disable_capability_negotiation: false,
    disable_connected_check: false,
    ebgp_multihop: null,
    graceful_restart: null,
    local_as: { asn: null, no_prepend: false, no_prepend_replace_as: false },
    local_role: null,
    local_role_strict: false,
    bfd: BFD_EMPTY,
    link_state: false,
    capability: CAP_EMPTY,
    ttl_security_hops: null,
    path_attribute: NO_PATH_ATTRIBUTE,
    address_families: {},
    ...patch,
  };
}

/**
 * Every shared leaf that one valid form can hold: iBGP (route-reflector-client
 * needs it), eBGP multihop without ttl-security (the lab refuses the pair).
 */
const PEER_FULL = {
  remote_as: "internal",
  description: "peer",
  update_source: "192.0.2.254",
  password: "secret",
  port: 1179,
  shutdown: true,
  passive: true,
  solo: true,
  override_capability: true,
  disable_capability_negotiation: true,
  disable_connected_check: true,
  ebgp_multihop: 2,
  graceful_restart: "enable",
  local_as: { asn: "65010", no_prepend: true, no_prepend_replace_as: true },
  local_role: "customer",
  local_role_strict: true,
  bfd: BFD_FULL,
  link_state: true,
  capability: CAP_FULL,
  ttl_security_hops: null,
  path_attribute: { configured: true, discard: [], treat_as_withdraw: 20 },
  address_families: { "ipv4-unicast": AF_FULL, "ipv6-unicast": AF_DISTRIBUTE },
};

export const NEIGHBOR_FULL: BgpNeighbor = neighbor({
  ...PEER_FULL,
  peer_group: "PG",
  enforce_first_as: true,
  advertisement_interval: 5,
  timers: { connect: 10, keepalive: 30, holdtime: 90 },
  interface: { remote_as: null, peer_group: null, v6only: false, v6only_remote_as: null, v6only_peer_group: null, source_interface: "eth0" },
});
export const PEER_GROUP_FULL: BgpPeerGroup = peerGroup(PEER_FULL);

export function parameters(patch: Partial<BgpParameters> = {}): BgpParameters {
  return {
    router_id: null,
    cluster_id: null,
    default_local_pref: null,
    minimum_holdtime: null,
    labeled_unicast: null,
    ...(Object.fromEntries(BGP_PARAMETER_FLAGS.map((flag) => [flag, false])) as Record<(typeof BGP_PARAMETER_FLAGS)[number], boolean>),
    bestpath: {
      as_path_confed: false,
      as_path_ignore: false,
      as_path_multipath_relax: false,
      bandwidth: null,
      compare_routerid: false,
      med: null,
      peer_type_multipath_relax: false,
    },
    dampening: { half_life: null, re_use: null, start_suppress_time: null, max_suppress_time: null },
    confederation: { identifier: null, peers: null },
    distance_global: { external: null, internal: null, local: null },
    distance_prefixes: [],
    graceful_restart_stalepath_time: null,
    conditional_advertisement_timer: null,
    tcp_keepalive: { idle: null, interval: null, probes: null },
    as_notation: null,
    input_queue_limit: null,
    output_queue_limit: null,
    update_delay_establish_wait: null,
    update_delay_max_delay: null,
    ...patch,
  };
}

export const PARAMETERS_FULL: BgpParameters = parameters({
  cluster_id: "192.0.2.9",
  default_local_pref: 200,
  minimum_holdtime: 30,
  labeled_unicast: "explicit-null",
  ...(Object.fromEntries(BGP_PARAMETER_FLAGS.map((flag) => [flag, true])) as Record<(typeof BGP_PARAMETER_FLAGS)[number], boolean>),
  bestpath: {
    as_path_confed: true,
    as_path_ignore: true,
    as_path_multipath_relax: true,
    bandwidth: "ignore",
    compare_routerid: true,
    med: ["confed", "missing-as-worst"],
    peer_type_multipath_relax: true,
  },
  dampening: { half_life: 15, re_use: 750, start_suppress_time: 2000, max_suppress_time: 60 },
  confederation: { identifier: 65100, peers: ["65101", "65102"] },
  distance_global: { external: 20, internal: 200, local: 200 },
  distance_prefixes: [{ prefix: "10.0.0.0/8", distance: 90 }, { prefix: "10.1.0.0/16", distance: 91 }],
  graceful_restart_stalepath_time: 360,
  conditional_advertisement_timer: 60,
  tcp_keepalive: { idle: 60, interval: 10, probes: 3 },
  as_notation: "asdot",
  input_queue_limit: 100,
  output_queue_limit: 100,
  update_delay_establish_wait: 10,
  update_delay_max_delay: 20,
});

export const VPN_EMPTY: BgpAddressFamilyVpn = {
  export_vpn: false,
  import_vpn: false,
  import_vrfs: [],
  label_vpn_export: null,
  label_vpn_per_nexthop: false,
  nexthop_vpn_export: null,
  rd_vpn_export: null,
  route_target_vpn_both: null,
  route_target_vpn_import: null,
  route_target_vpn_export: null,
  route_map_vpn_import: null,
  route_map_vpn_export: null,
  route_map_vrf_import: null,
  sid_vpn_export: null,
};

/** Every VPN leaking leaf; the lab refuses `import vrf` / `route-map vrf` beside them (VPN_VRF). */
export const VPN_FULL: BgpAddressFamilyVpn = {
  export_vpn: true,
  import_vpn: true,
  import_vrfs: [],
  label_vpn_export: "auto",
  label_vpn_per_nexthop: true,
  nexthop_vpn_export: "192.0.2.1",
  rd_vpn_export: "65001:10",
  route_target_vpn_both: null,
  route_target_vpn_import: "65001:1 65001:11",
  route_target_vpn_export: "65001:2",
  route_map_vpn_import: "RM-IN",
  route_map_vpn_export: "RM-OUT",
  route_map_vrf_import: null,
  sid_vpn_export: "auto",
};

export const VPN_VRF: BgpAddressFamilyVpn = { ...VPN_EMPTY, import_vrfs: ["BLUE", "default"], route_map_vrf_import: "RM-VRF" };

export const EVPN_EMPTY: BgpAddressFamilyEvpn = {
  advertise_pip: null,
  advertise: false,
  advertise_ipv4: false,
  advertise_ipv6: false,
  advertise_ipv4_unicast: false,
  advertise_ipv6_unicast: false,
  advertise_ipv4_unicast_route_map: null,
  advertise_ipv6_unicast_route_map: null,
  default_originate: false,
  default_originate_ipv4: false,
  default_originate_ipv6: false,
  rd: null,
  route_target: false,
  route_target_both: [],
  route_target_import: [],
  route_target_export: [],
  flooding: false,
  flooding_disable: false,
  flooding_head_end_replication: false,
  mac_vrf: false,
  mac_vrf_soo: null,
  ead_es_frag: false,
  ead_es_frag_evi_limit: null,
  ead_es_route_target: false,
  ead_es_route_target_export: [],
  vnis: [],
};

export const EVPN_FULL: BgpAddressFamilyEvpn = {
  advertise_pip: "192.0.2.7",
  advertise: true,
  advertise_ipv4: true,
  advertise_ipv6: true,
  advertise_ipv4_unicast: true,
  advertise_ipv6_unicast: true,
  advertise_ipv4_unicast_route_map: "RM4",
  advertise_ipv6_unicast_route_map: "RM6",
  default_originate: true,
  default_originate_ipv4: true,
  default_originate_ipv6: true,
  rd: "65001:1",
  route_target: true,
  route_target_both: ["65001:10", "65001:11"],
  route_target_import: ["65001:20", "65001:21"],
  route_target_export: ["65001:30", "65001:31"],
  flooding: true,
  flooding_disable: true,
  flooding_head_end_replication: true,
  mac_vrf: true,
  mac_vrf_soo: "65001:5",
  ead_es_frag: true,
  ead_es_frag_evi_limit: 100,
  ead_es_route_target: true,
  ead_es_route_target_export: ["65001:40", "65001:41"],
  vnis: [
    {
      vni: "100",
      advertise_default_gw: true,
      advertise_svi_ip: true,
      rd: "65001:100",
      route_target: true,
      route_target_both: ["65001:110", "65001:111"],
      route_target_import: ["65001:120", "65001:121"],
      route_target_export: ["65001:130", "65001:131"],
    },
    {
      vni: "200",
      advertise_default_gw: false,
      advertise_svi_ip: false,
      rd: null,
      route_target: false,
      route_target_both: [],
      route_target_import: [],
      route_target_export: [],
    },
  ],
};

export const EVPN_FLAGS = [
  "advertise-all-vni",
  "advertise-default-gw",
  "advertise-svi-ip",
  "disable-ead-evi-rx",
  "disable-ead-evi-tx",
  "rt-auto-derive",
];

/** A loaded address family with nothing set; `patch` overrides. */
export function addressFamily(afi: string, patch: Partial<BgpAddressFamily> = {}): BgpAddressFamily {
  return {
    afi,
    networks: [],
    aggregate_addresses: [],
    redistribute: [],
    maximum_paths_ebgp: null,
    maximum_paths_ibgp: null,
    evpn_flags: [],
    distance_external: null,
    distance_internal: null,
    distance_local: null,
    distance_prefixes: [],
    vpn: VPN_EMPTY,
    local_install: false,
    local_install_interfaces: [],
    evpn: EVPN_EMPTY,
    ...patch,
  };
}

/** A loaded config with nothing set; `patch` overrides. */
export function bgpConfig(patch: Partial<BgpConfig> = {}): BgpConfig {
  return {
    configured: true,
    system_as: null,
    timers: { keepalive: null, holdtime: null },
    parameters: parameters(),
    neighbors: [],
    peer_groups: [],
    address_families: [],
    listen: { limit: null, ranges: [] },
    interfaces: [],
    bmp: { mirror_buffer_limit: null, targets: [] },
    srv6_locator: null,
    srv6_locator_names: [],
    local_addresses: [],
    sid_vpn_per_vrf_export: null,
    dependent_vrfs: [],
    ...patch,
  };
}

export const BMP_FULL: BgpBmpTarget = {
  name: "B1",
  address: "192.0.2.50",
  port: 5000,
  min_retry: 1000,
  max_retry: 2000,
  mirror: true,
  source_interface: null,
  monitors: [],
};

const INTERFACE_NONE: BgpNeighborInterface = {
  remote_as: null, peer_group: null, v6only: false, v6only_remote_as: null, v6only_peer_group: null, source_interface: null,
};

/** What the device serves to the save checks of the drive. */
const SERVED = { ranges: RANGES, labelKeywords: ["auto"], sidKeywords: ["auto"] };
const PEER_CONTEXT = { ranges: RANGES, remoteAsWords: ["external", "internal", "auto"], systemAs: "65000", deterministicMed: true };
const NEIGHBOR_CONTEXT = {
  ...PEER_CONTEXT,
  configuredAddresses: [],
  // PG sets no remote-as, PGR sets one.
  peerGroupRemoteAs: { PG: null, PGR: "65002" },
  peerGroupMembers: {},
};
const GROUP_CONTEXT = { ...PEER_CONTEXT, configuredNames: [], members: [] };

/** The drive posts only what the screen would: a form its save check refuses stops it. */
function accepted(problem: unknown): void {
  if (problem) throw new Error(`the drive posts a form its save check refuses: ${JSON.stringify(problem)}`);
}

/**
 * Calls every save path of the screen with the edits that reach each op:
 * create against nothing, set every leaf, clear one leaf beside a kept
 * sibling, clear a whole container, delete. Every form passes its own save
 * check first, so an op only a refused form would send does not count.
 */
export async function driveEverySavePath(bgp: BgpWriteService): Promise<void> {
  // Overview: the system AS stays (required while BGP exists).
  const overview = bgpConfig({ system_as: "65001", timers: { keepalive: 30, holdtime: 90 }, parameters: parameters({ router_id: "192.0.2.1" }) });
  const saveOverview = async (current: BgpConfig, form: BgpOverviewForm) => {
    accepted(bgpOverviewProblem(form, RANGES));
    await bgp.saveOverview(current, form);
  };
  const overviewForm = bgpOverviewForm(overview);
  await saveOverview(bgpConfig(), overviewForm);
  await saveOverview(overview, { ...overviewForm, systemAs: "65002", routerId: "", keepalive: "", holdtime: "" });
  await saveOverview(overview, { ...overviewForm, keepalive: "" });
  await saveOverview(overview, { ...overviewForm, holdtime: "" });
  // The router id cleared while the parameters tab still holds a leaf.
  await saveOverview({ ...overview, parameters: parameters({ router_id: "192.0.2.1", cluster_id: "192.0.2.9" }) }, { ...overviewForm, routerId: "" });

  const listen = { limit: 10, ranges: [{ prefix: "10.9.0.0/24", peer_group: "PG" }, { prefix: "2001:db8::/64", peer_group: "PG" }] };
  const saveListen = async (current: BgpConfig["listen"], form: ReturnType<typeof bgpListenForm>) => {
    accepted(bgpListenProblem(form, RANGES));
    await bgp.saveListen(current, form);
  };
  await saveListen({ limit: null, ranges: [] }, bgpListenForm(listen));
  await saveListen(listen, { limit: "", ranges: [{ prefix: "10.9.0.0/24", peerGroup: "PG2" }] });
  await saveListen(listen, { limit: "", ranges: [] });

  const srv6 = { srv6_locator: "LOC", sid_vpn_per_vrf_export: "auto" };
  const saveSrv6 = async (current: BgpConfig, form: ReturnType<typeof bgpSrv6Form>) => {
    accepted(bgpSrv6Problem(form, SERVED));
    await bgp.saveSrv6(current, form);
  };
  await saveSrv6(bgpConfig(), bgpSrv6Form(srv6));
  await saveSrv6(bgpConfig(srv6), { locator: "", sidExport: "" });

  const interfaces = [{ name: "eth1", mpls_forwarding: true }];
  await bgp.saveInterfaces([], bgpInterfaceRows(interfaces));
  await bgp.saveInterfaces(interfaces, [{ name: "eth1", mplsForwarding: false }]);

  // Neighbors and peer-groups
  const saveNeighbor = async (stored: BgpNeighbor | null, next: BgpNeighbor) => {
    const draft = bgpNeighborDraft(next);
    accepted(bgpNeighborProblem(stored, draft, NEIGHBOR_CONTEXT));
    await (stored ? bgp.updateNeighbor(stored, draft) : bgp.createNeighbor(draft));
  };
  const saveGroup = async (stored: BgpPeerGroup | null, next: BgpPeerGroup) => {
    const draft = bgpPeerGroupDraft(next);
    accepted(bgpPeerGroupProblem(stored, draft, GROUP_CONTEXT));
    await (stored ? bgp.updatePeerGroup(stored, draft) : bgp.createPeerGroup(draft));
  };
  /** The same edit of the shared leaves on a neighbor and on a peer-group. */
  const saveBoth = async (was: Partial<Omit<BgpPeerGroup, "name">>, now: Partial<Omit<BgpPeerGroup, "name">>) => {
    await saveNeighbor({ ...NEIGHBOR_FULL, ...was }, { ...NEIGHBOR_FULL, ...was, ...now });
    await saveGroup({ ...PEER_GROUP_FULL, ...was }, { ...PEER_GROUP_FULL, ...was, ...now });
  };
  const bare = { remote_as: "internal", address_families: { "ipv4-unicast": AF_EMPTY } };
  await saveNeighbor(null, NEIGHBOR_FULL);
  await saveNeighbor(neighbor(bare), NEIGHBOR_FULL);
  await saveNeighbor(NEIGHBOR_FULL, neighbor(bare));
  await saveGroup(null, PEER_GROUP_FULL);
  await saveGroup(peerGroup(bare), PEER_GROUP_FULL);
  await saveGroup(PEER_GROUP_FULL, peerGroup({ remote_as: null, address_families: { "ipv4-unicast": AF_EMPTY } }));
  // The leaves a full form cannot hold beside the others: ttl-security (not with eBGP multihop), strict-capability-match (not with override-capability).
  const other = { ebgp_multihop: null, ttl_security_hops: 3, override_capability: false };
  await saveGroup(peerGroup(), peerGroup(other));
  await saveGroup(peerGroup(other), peerGroup());
  await saveNeighbor(neighbor(), neighbor({ ...other, strict_capability_match: true }));
  await saveNeighbor(neighbor({ ...other, strict_capability_match: true }), neighbor());
  // The own remote-as handed over to a peer group that sets one, and back.
  await saveNeighbor(neighbor(), neighbor({ remote_as: null, peer_group: "PGR" }));
  await saveNeighbor(neighbor({ remote_as: null, peer_group: "PGR" }), neighbor());
  // One timer cleared beside kept ones.
  await saveNeighbor(NEIGHBOR_FULL, { ...NEIGHBOR_FULL, timers: { connect: null, keepalive: 30, holdtime: 90 } });
  // BFD: leaves cleared while BFD stays, then strict alone.
  await saveBoth({}, { bfd: { ...BFD_EMPTY, enabled: true, strict: true } });
  await saveBoth({}, { bfd: { ...BFD_FULL, strict: false, strict_hold_time: null } });
  // One capability cleared beside kept ones.
  await saveBoth({}, { capability: { ...CAP_FULL, dynamic: false } });
  await saveBoth({}, { capability: { ...CAP_FULL, extended_nexthop: false, software_version: false } });
  // Local-as: each mode step on the stored tag, and a new number.
  const noPrepend = { asn: "65010", no_prepend: true, no_prepend_replace_as: false };
  await saveBoth({}, { local_as: noPrepend });
  await saveBoth({ local_as: noPrepend }, { local_as: { ...noPrepend, no_prepend: false } });
  await saveBoth({ local_as: noPrepend }, { local_as: { ...noPrepend, asn: "65011" } });
  // Role strict off and on for a stored role.
  await saveBoth({}, { local_role_strict: false });
  await saveBoth({ local_role_strict: false }, { local_role_strict: true });
  // Treat-as-withdraw cleared beside stored discard values: only the leaf goes.
  const discarding = { configured: true, discard: [5], treat_as_withdraw: 20 };
  await saveBoth({ path_attribute: discarding }, { path_attribute: { ...discarding, treat_as_withdraw: null } });

  // Address families of a peer: one leaf of each group cleared beside its sibling, both ways.
  const afImports = {
    ...AF_FULL, route_map_import: null, prefix_list_import: null, filter_list_import: null,
    attribute_unchanged_as_path: false, attribute_unchanged_med: false, disable_send_community_standard: false,
    capability_orf_prefix_list_receive: false, conditionally_advertise_exist_map: null, conditionally_advertise_non_exist_map: "RM-NEX",
  };
  const afExports = {
    ...AF_FULL, route_map_export: null, prefix_list_export: null, filter_list_export: null,
    attribute_unchanged_next_hop: false, disable_send_community_extended: false, capability_orf_prefix_list_send: false,
  };
  // The flags that sit on a node of their own (nexthop-self force, default-originate route-map, remove-private-as all) cleared while the node stays.
  const afParents: BgpNeighborAddressFamilyConfig = { ...AF_EMPTY, nexthop_self: true, default_originate: true, remove_private_as: true };
  for (const [v4, v6] of [
    [afImports, { ...AF_DISTRIBUTE, distribute_list_import: null }],
    [afExports, { ...AF_DISTRIBUTE, distribute_list_export: null }],
    [afParents, AF_EMPTY],
  ]) {
    await saveBoth({}, { address_families: { "ipv4-unicast": v4, "ipv6-unicast": v6 } });
  }
  await saveBoth({ address_families: { "ipv4-unicast": afImports } }, { address_families: { "ipv4-unicast": AF_FULL } });
  // One family switched off, then the last one.
  await saveBoth({}, { address_families: { "ipv4-unicast": AF_FULL } });
  await saveBoth({}, { address_families: {} });
  // Link-state lives under the same node: it keeps it above, and the last of the two out takes it.
  await saveBoth({}, { link_state: false });
  await saveBoth({ link_state: false }, { address_families: {} });
  await saveBoth({ address_families: {} }, { link_state: false });
  await bgp.deleteNeighbor("192.0.2.1");
  await bgp.deletePeerGroup("PG");

  // Interface neighbors: each shape of the interface node.
  const iface = (node: Partial<BgpNeighborInterface> | null) =>
    neighbor({ address: "eth1", remote_as: null, interface: node ? { ...INTERFACE_NONE, ...node } : null });
  const standard = { remote_as: "external" };
  const grouped = { peer_group: "PGR" };
  const v6only = { v6only: true, v6only_remote_as: "external" };
  const v6grouped = { v6only: true, v6only_peer_group: "PGR" };
  await saveNeighbor(null, iface(standard));
  await saveNeighbor(null, iface(v6grouped));
  await saveNeighbor(iface(standard), iface(v6only));
  await saveNeighbor(iface(v6only), iface(grouped));
  await saveNeighbor(iface(grouped), iface(standard));
  await saveNeighbor(iface(v6only), iface(v6grouped));
  await saveNeighbor(iface(v6grouped), iface(v6only));

  // Parameters
  const saveParameters = async (current: BgpParameters, next: BgpParameters) => {
    const form = bgpParametersForm(next);
    accepted(bgpParametersProblem(bgpConfig({ parameters: current }), form, RANGES));
    await bgp.saveParameters(current, form);
  };
  await saveParameters(parameters(), PARAMETERS_FULL);
  // Everything cleared: the parameters node goes.
  await saveParameters(PARAMETERS_FULL, parameters());
  // Everything but one leaf cleared: each container goes with its own delete.
  await saveParameters(PARAMETERS_FULL, parameters({ cluster_id: "192.0.2.9" }));
  // One leaf of each container cleared while a sibling stays.
  await saveParameters(PARAMETERS_FULL, {
    ...PARAMETERS_FULL,
    bestpath: {
      as_path_confed: false, as_path_ignore: false, as_path_multipath_relax: false, compare_routerid: false,
      peer_type_multipath_relax: false, bandwidth: null, med: ["confed"],
    },
    dampening: { half_life: 15, re_use: null, start_suppress_time: null, max_suppress_time: null },
    confederation: { identifier: null, peers: ["65101"] },
    distance_global: { external: null, internal: null, local: null },
    distance_prefixes: [{ prefix: "10.0.0.0/8", distance: 95 }],
    update_delay_establish_wait: null,
    cluster_id: null,
  });
  await saveParameters(PARAMETERS_FULL, { ...PARAMETERS_FULL, confederation: { identifier: 65100, peers: [] }, distance_prefixes: [] });
  // One as-path flag cleared beside another (the last one takes the as-path node, above).
  await saveParameters(PARAMETERS_FULL, { ...PARAMETERS_FULL, bestpath: { ...PARAMETERS_FULL.bestpath, as_path_confed: false } });
  await saveParameters(PARAMETERS_FULL, {
    ...PARAMETERS_FULL,
    bestpath: { ...PARAMETERS_FULL.bestpath, as_path_ignore: false, as_path_multipath_relax: false },
  });

  // Address families
  const network = (prefix: string, patch: Partial<BgpAddressFamily["networks"][number]> = {}) =>
    ({ prefix, route_map: null, backdoor: false, path_limit: null, label: null, rd: null, ...patch });
  for (const afi of ["ipv4-unicast", "ipv6-unicast"]) {
    const v4 = afi === "ipv4-unicast";
    const prefix = v4 ? "10.0.0.0/24" : "2001:db8::/32";
    const leaves = v4 ? ["network route-map", "network backdoor"] : ["network route-map", "network path-limit"];
    /** The family with one network (so it outlives the edit of another card), plus `patch`. */
    const family = (patch: Partial<BgpAddressFamily> = {}) => addressFamily(afi, { networks: [network(prefix)], ...patch });
    const added = { ...BLANK_NETWORK, prefix, route_map: "RM", backdoor: true, path_limit: "5" };
    accepted(bgpNetworkProblem(afi, leaves, [], added, RANGES));
    await bgp.addNetwork(afi, leaves, added);
    if (v4) {
      await bgp.setNetworkBackdoor(afi, prefix, false);
      await bgp.setNetworkBackdoor(afi, prefix, true);
    } else {
      accepted(bgpPathLimitProblem("7", RANGES));
      await bgp.saveNetworkPathLimit(afi, network(prefix, { path_limit: 5 }), "7");
      await bgp.saveNetworkPathLimit(afi, network(prefix, { path_limit: 5 }), "");
    }
    // A table row removed beside another one; the last row of a family beside another family; the last of all.
    const aggregate = { prefix, as_set: false, summary_only: false, route_map: null };
    const rows = family({
      aggregate_addresses: [aggregate],
      redistribute: [{ protocol: "connected", route_map: null, metric: null, table: null }, { protocol: "table", route_map: null, metric: null, table: "100" }],
    });
    await bgp.deleteNetwork([rows], afi, prefix);
    await bgp.deleteNetwork([family(), addressFamily("ipv4-vpn", { networks: [network("10.9.0.0/24")] })], afi, prefix);
    await bgp.deleteNetwork([family()], afi, prefix);
    accepted(bgpRedistributeMetricProblem("10", RANGES));
    await bgp.addRedistribute(afi, "connected", "RM", "10");
    await bgp.deleteRedistribute([rows], afi, "connected");
    await bgp.addRedistributeTable(afi, "100", "RM", "10");
    await bgp.deleteRedistributeTable([rows], afi, "100");
    // The last source of a family that keeps a network: the redistribute node goes.
    await bgp.deleteRedistribute([family({ redistribute: [rows.redistribute[0]] })], afi, "connected");
    await bgp.deleteRedistributeTable([family({ redistribute: [rows.redistribute[1]] })], afi, "100");
    accepted(bgpAggregateProblem(afi, [], prefix));
    await bgp.addAggregateAddress(afi, { prefix, asSet: true, summaryOnly: true, routeMap: "RM" });
    // A configured row edited in place: each leaf replaced, then cleared.
    for (const value of ["RM2", ""]) {
      await bgp.saveNetworkRouteMap(afi, network(prefix, { route_map: "RM" }), value);
      await bgp.saveAggregateRouteMap(afi, { ...aggregate, route_map: "RM" }, value);
      for (const row of rows.redistribute) await bgp.saveRedistributeLeaf(afi, { ...row, route_map: "RM" }, "route_map", value);
    }
    for (const value of ["20", ""]) {
      accepted(bgpRedistributeMetricProblem(value, RANGES));
      for (const row of rows.redistribute) await bgp.saveRedistributeLeaf(afi, { ...row, metric: "10" }, "metric", value);
    }
    for (const flag of ["as_set", "summary_only"] as const) {
      await bgp.setAggregateFlag(afi, aggregate, flag, true);
      await bgp.setAggregateFlag(afi, { ...aggregate, [flag]: true }, flag, false);
    }
    await bgp.deleteAggregateAddress([rows], afi, prefix);

    const saveMaximumPaths = async (af: BgpAddressFamily, form: { ebgp: string; ibgp: string }) => {
      accepted(bgpMaximumPathsProblem(form, RANGES));
      await bgp.saveMaximumPaths([af], afi, form);
    };
    const paths = family({ maximum_paths_ebgp: 4, maximum_paths_ibgp: 4 });
    await saveMaximumPaths(family(), { ebgp: "4", ibgp: "4" });
    await saveMaximumPaths(paths, { ebgp: "", ibgp: "4" });
    await saveMaximumPaths(paths, { ebgp: "4", ibgp: "" });
    await saveMaximumPaths(paths, { ebgp: "", ibgp: "" });

    // Distance: full against nothing, an edit that drops a prefix, then emptied.
    const saveDistance = async (af: BgpAddressFamily, form: ReturnType<typeof bgpAfDistanceForm>) => {
      accepted(bgpAfDistanceProblem(afi, form, RANGES));
      await bgp.saveAfDistance([af], afi, form);
    };
    const distances = family({ distance_external: 20, distance_internal: 200, distance_local: 200, distance_prefixes: [{ prefix, distance: 90 }] });
    await saveDistance(family(), bgpAfDistanceForm(distances));
    await saveDistance(distances, { ...bgpAfDistanceForm(distances), external: "30", prefixes: [] });
    await saveDistance(distances, { external: "", internal: "", local: "", prefixes: [] });

    // VPN leaves: container by container.
    const saveVpn = async (families: BgpAddressFamily[], form: ReturnType<typeof bgpAfVpnForm>) => {
      accepted(bgpAfVpnProblem(form, SERVED));
      await bgp.saveAfVpn(families, afi, form);
    };
    const vrfLeak: BgpAddressFamilyVpn = v4 ? VPN_VRF : { ...VPN_VRF, route_map_vrf_import: null };
    const full = bgpAfVpnForm(VPN_FULL);
    const blank = bgpAfVpnForm(undefined);
    const leaking = family({ vpn: VPN_FULL });
    await saveVpn([family()], full);
    // One leaf of each pair cleared, and each single-leaf container emptied.
    await saveVpn([leaking], {
      ...full, export_vpn: false, label_vpn_export: "", nexthop_vpn_export: "", rd_vpn_export: "", sid_vpn_export: "",
      route_map_vpn_import: "", route_target_vpn_import: [],
    });
    await saveVpn([leaking], { ...full, label_vpn_per_nexthop: false, route_map_vpn_export: "", route_target_vpn_export: [] });
    // Route targets for both, replaced by an import list.
    const both = family({ vpn: { ...VPN_EMPTY, route_target_vpn_both: "65001:3" } });
    await saveVpn([family()], { ...blank, route_target_vpn_both: ["65001:3"] });
    await saveVpn([both], { ...blank, route_target_vpn_import: ["65001:1"] });
    // VPN leaking replaced by VRF leaking and back (the lab refuses the two together).
    await saveVpn([leaking], bgpAfVpnForm(vrfLeak));
    await saveVpn([family({ vpn: vrfLeak })], { ...full, label_vpn_export: "", label_vpn_per_nexthop: false, sid_vpn_export: "", nexthop_vpn_export: "" });
    await saveVpn([family({ vpn: vrfLeak })], { ...bgpAfVpnForm(vrfLeak), import_vrfs: ["default"] });
    // Emptied: beside a network, as the last thing of the family, and of the last family.
    await saveVpn([leaking], blank);
    await saveVpn([family({ vpn: vrfLeak })], blank);
    const only = addressFamily(afi, { vpn: VPN_FULL });
    await saveVpn([only, addressFamily("ipv4-vpn", { networks: [network("10.9.0.0/24")] })], blank);
    await saveVpn([only], blank);
  }
  // A VPN family's network: rd and label.
  const vpnNetwork = { ...BLANK_NETWORK, prefix: "10.9.0.0/24", rd: "65001:1", label: "100" };
  accepted(bgpNetworkProblem("ipv4-vpn", ["network rd", "network label"], [], vpnNetwork, RANGES));
  await bgp.addNetwork("ipv4-vpn", ["network rd", "network label"], vpnNetwork);

  // Flowspec local-install: all a flowspec family holds.
  const installed = addressFamily("ipv4-flowspec", { local_install: true, local_install_interfaces: ["eth0", "eth1"] });
  await bgp.saveLocalInstall([], "ipv4-flowspec", ["eth0", "eth1"]);
  await bgp.saveLocalInstall([installed], "ipv4-flowspec", ["eth0"]);
  await bgp.saveLocalInstall([installed], "ipv4-flowspec", []);

  // l2vpn-evpn
  const evpn = addressFamily("l2vpn-evpn", { evpn_flags: EVPN_FLAGS, evpn: EVPN_FULL });
  const saveEvpn = async (families: BgpAddressFamily[], form: ReturnType<typeof bgpEvpnForm>) => {
    accepted(bgpEvpnProblem(families.find((af) => af.afi === "l2vpn-evpn"), form, RANGES));
    await bgp.saveEvpn(families, form);
  };
  const full = bgpEvpnForm(evpn);
  const none = bgpEvpnForm(undefined);
  await saveEvpn([], full);
  await saveEvpn([evpn, addressFamily("ipv4-unicast", { networks: [network("10.0.0.0/24")] })], none);
  // One value of each list and one leaf of each pair removed; the first VNI stripped, the second removed.
  const first = <T,>(values: T[]) => values.slice(0, 1);
  await saveEvpn([evpn], {
    ...full,
    flags: ["advertise-all-vni"],
    advertise_pip: "",
    advertise_ipv4_unicast_route_map: "",
    advertise_ipv6_unicast: false,
    default_originate_ipv4: false,
    flooding_disable: false,
    rd: "",
    route_target_both: first(full.route_target_both),
    route_target_import: first(full.route_target_import),
    route_target_export: first(full.route_target_export),
    ead_es_route_target_export: first(full.ead_es_route_target_export),
    vnis: [{
      ...full.vnis[0],
      advertise_default_gw: false,
      advertise_svi_ip: false,
      rd: "",
      route_target_both: first(full.vnis[0].route_target_both),
      route_target_import: first(full.vnis[0].route_target_import),
      route_target_export: first(full.vnis[0].route_target_export),
    }],
  });
  // The other leaf of each pair, and each container emptied while the address family stays.
  await saveEvpn([evpn], {
    ...none,
    flags: ["advertise-all-vni"],
    advertise_ipv6_unicast: true,
    default_originate_ipv4: true,
    flooding_disable: true,
    vnis: [{ ...full.vnis[0], route_target_both: [], route_target_import: [], route_target_export: [] }],
  });
  await saveEvpn([evpn], {
    ...full,
    flags: [],
    advertise_ipv4_unicast: false,
    advertise_ipv6_unicast: false,
    default_originate_ipv4: false,
    default_originate_ipv6: false,
    flooding_disable: false,
    flooding_head_end_replication: false,
    vnis: [],
  });
  // The bare unicast flags, without a route-map.
  await saveEvpn([], { ...none, advertise_ipv4_unicast: true, advertise_ipv6_unicast: true });

  // BMP
  const bmp = (patch: Partial<BgpBmp> = {}): BgpBmp => ({ mirror_buffer_limit: null, targets: [], ...patch });
  const saveBuffer = async (current: BgpBmp, value: string) => {
    accepted(bgpBmpMirrorBufferProblem(value, RANGES));
    await bgp.saveBmpMirrorBufferLimit(current, value);
  };
  await saveBuffer(bmp(), "1000");
  await saveBuffer(bmp({ mirror_buffer_limit: 1000, targets: [BMP_FULL] }), "");
  await saveBuffer(bmp({ mirror_buffer_limit: 1000 }), "");
  const saveTarget = async (stored: BgpBmpTarget | null, form: ReturnType<typeof bgpBmpTargetForm>) => {
    accepted(bgpBmpTargetProblem(stored, form, { ranges: RANGES, configuredNames: stored ? [stored.name] : [] }));
    await bgp.saveBmpTarget(stored, form);
  };
  await saveTarget(null, bgpBmpTargetForm(BMP_FULL));
  // The address stays: a target needs it.
  await saveTarget(BMP_FULL, { ...bgpBmpTargetForm(BMP_FULL), port: "", min_retry: "", max_retry: "" });
  await bgp.setBmpMirror("B1", true);
  await bgp.setBmpMirror("B1", false);
  await bgp.setBmpSourceInterface("B1", "eth0");
  await bgp.setBmpSourceInterface("B1", null);
  // A policy switched on; off beside another policy of its family, as the last of its family, as the last of all.
  const monitoring = {
    ...BMP_FULL,
    monitors: [{ afi: "ipv4-unicast", policy: "pre-policy" }, { afi: "ipv4-unicast", policy: "post-policy" }, { afi: "ipv6-unicast", policy: "pre-policy" }],
  };
  await bgp.setBmpMonitor(BMP_FULL, "ipv4-unicast", "pre-policy", true);
  await bgp.setBmpMonitor(monitoring, "ipv4-unicast", "pre-policy", false);
  await bgp.setBmpMonitor(monitoring, "ipv6-unicast", "pre-policy", false);
  await bgp.setBmpMonitor({ ...BMP_FULL, monitors: [{ afi: "ipv4-unicast", policy: "pre-policy" }] }, "ipv4-unicast", "pre-policy", false);
  await bgp.deleteBmpTarget(bmp({ targets: [BMP_FULL, { ...BMP_FULL, name: "B2" }] }), "B1");
  await bgp.deleteBmpTarget(bmp({ targets: [BMP_FULL] }), "B1");
  await bgp.deleteBgp();
}
