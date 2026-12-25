import { ANY_WHOLE, wholeText, type NumberRange } from "../validators/number-range";
import { canonicalAddress, isIPAddress } from "../validators/ip-address";

/** Keys of the builder RANGES table served in capabilities (`ranges`); the 1.5-only ones are absent on 1.4. */
export type BgpRangeKey =
  | "asn"
  | "timers_keepalive"
  | "timers_holdtime"
  | "timers_connect"
  | "default_local_pref"
  | "minimum_holdtime"
  | "conditional_advertisement_timer"
  | "dampening_half_life"
  | "dampening_max_suppress_time"
  | "dampening_re_use"
  | "dampening_start_suppress_time"
  | "distance"
  | "graceful_restart_stalepath_time"
  | "tcp_keepalive_idle"
  | "tcp_keepalive_interval"
  | "tcp_keepalive_probes"
  | "port"
  | "ebgp_multihop"
  | "advertisement_interval"
  | "ttl_security_hops"
  | "path_attribute"
  | "allowas_in_number"
  | "distribute_list"
  | "maximum_prefix"
  | "weight"
  | "maximum_paths"
  | "redistribute_metric"
  | "redistribute_table"
  | "label"
  | "network_path_limit"
  | "sid_index"
  | "evi_limit"
  | "vni"
  | "listen_limit"
  | "bmp_mirror_buffer_limit"
  | "bmp_min_retry"
  | "bmp_max_retry"
  | "bfd_strict_hold_time"
  | "input_queue_limit"
  | "output_queue_limit"
  | "update_delay_establish_wait"
  | "update_delay_max_delay";

/** `capabilities.ranges`: the bounds of every numeric leaf, as the backend checks them. */
export type BgpRanges = Partial<Record<BgpRangeKey, NumberRange>>;

/** The served bounds of a leaf; a key the device does not serve still takes a whole number only. */
export function bgpRange(ranges: BgpRanges | null | undefined, key: BgpRangeKey): NumberRange {
  return ranges?.[key] ?? ANY_WHOLE;
}

/** The served bounds of each field of a form, for `firstRangeProblem`. */
export function bgpFieldRanges<F extends string>(
  ranges: BgpRanges | null | undefined,
  keys: Record<F, BgpRangeKey>,
): Record<F, NumberRange> {
  const out = {} as Record<F, NumberRange>;
  for (const field of Object.keys(keys) as F[]) out[field] = bgpRange(ranges, keys[field]);
  return out;
}

export type NeighborRangeField =
  | "ebgpMultihop"
  | "ttlSecurityHops"
  | "port"
  | "advertisementInterval"
  | "connect"
  | "keepalive"
  | "holdtime"
  | "bfdHoldTime"
  | "localAs"
  | "remoteAs"
  | "treatAsWithdraw";

export const NEIGHBOR_RANGE_KEYS: Record<NeighborRangeField, BgpRangeKey> = {
  ebgpMultihop: "ebgp_multihop",
  ttlSecurityHops: "ttl_security_hops",
  port: "port",
  advertisementInterval: "advertisement_interval",
  connect: "timers_connect",
  keepalive: "timers_keepalive",
  holdtime: "timers_holdtime",
  bfdHoldTime: "bfd_strict_hold_time",
  localAs: "asn",
  remoteAs: "asn",
  treatAsWithdraw: "path_attribute",
};

export type PeerGroupRangeField = Exclude<NeighborRangeField, "advertisementInterval" | "connect" | "keepalive" | "holdtime">;

export const PEER_GROUP_RANGE_KEYS: Record<PeerGroupRangeField, BgpRangeKey> = {
  ebgpMultihop: "ebgp_multihop",
  ttlSecurityHops: "ttl_security_hops",
  port: "port",
  bfdHoldTime: "bfd_strict_hold_time",
  localAs: "asn",
  remoteAs: "asn",
  treatAsWithdraw: "path_attribute",
};

export type OverviewRangeField = "systemAs" | "keepalive" | "holdtime";

export const OVERVIEW_RANGE_KEYS: Record<OverviewRangeField, BgpRangeKey> = {
  systemAs: "asn",
  keepalive: "timers_keepalive",
  holdtime: "timers_holdtime",
};

export type BmpTargetRangeField = "port" | "minRetry" | "maxRetry";

export const BMP_TARGET_RANGE_KEYS: Record<BmpTargetRangeField, BgpRangeKey> = {
  port: "port",
  minRetry: "bmp_min_retry",
  maxRetry: "bmp_max_retry",
};

export type ParametersRangeField =
  | "defaultLocalPref"
  | "minimumHoldtime"
  | "inputQueueLimit"
  | "outputQueueLimit"
  | "updateDelayEstablishWait"
  | "updateDelayMaxDelay"
  | "distanceExternal"
  | "distanceInternal"
  | "distanceLocal"
  | "stalepathTime"
  | "conditionalAdvertisementTimer"
  | "tcpKeepaliveIdle"
  | "tcpKeepaliveInterval"
  | "tcpKeepaliveProbes"
  | "dampeningHalfLife"
  | "dampeningReUse"
  | "dampeningStartSuppressTime"
  | "dampeningMaxSuppressTime"
  | "confederationIdentifier";

export const PARAMETERS_RANGE_KEYS: Record<ParametersRangeField, BgpRangeKey> = {
  defaultLocalPref: "default_local_pref",
  minimumHoldtime: "minimum_holdtime",
  inputQueueLimit: "input_queue_limit",
  outputQueueLimit: "output_queue_limit",
  updateDelayEstablishWait: "update_delay_establish_wait",
  updateDelayMaxDelay: "update_delay_max_delay",
  distanceExternal: "distance",
  distanceInternal: "distance",
  distanceLocal: "distance",
  stalepathTime: "graceful_restart_stalepath_time",
  conditionalAdvertisementTimer: "conditional_advertisement_timer",
  tcpKeepaliveIdle: "tcp_keepalive_idle",
  tcpKeepaliveInterval: "tcp_keepalive_interval",
  tcpKeepaliveProbes: "tcp_keepalive_probes",
  dampeningHalfLife: "dampening_half_life",
  dampeningReUse: "dampening_re_use",
  dampeningStartSuppressTime: "dampening_start_suppress_time",
  dampeningMaxSuppressTime: "dampening_max_suppress_time",
  confederationIdentifier: "asn",
};

/** Remote-as text to range-check: a number is an ASN; a keyword is checked by `remoteAsWordProblem`. */
export function remoteAsNumber(value: string): string {
  const text = wholeText(value);
  return /^\d+$/.test(text) ? text : "";
}

/**
 * Words a remote-as takes besides a number: the served keywords, with `auto`
 * where the device has it (`features.remote_as_auto`).
 */
export function remoteAsWords(values: readonly string[] | null | undefined, remoteAsAuto: boolean): string[] {
  const words = [...(values || [])];
  if (remoteAsAuto && !words.includes("auto")) words.push("auto");
  return words;
}

/** A neighbor or peer-group remote-as that is neither a number nor one of the device's words. */
export function remoteAsWordProblem(
  value: string,
  words: readonly string[],
): "remoteAsInvalid" | null {
  const text = value.trim();
  if (!text || /^\d+$/.test(text) || words.includes(text)) return null;
  return "remoteAsInvalid";
}

export type PeerProblem =
  | "localAsIsSystemAs"
  | "localAsIsRemoteAs"
  | "localAsNeedsEbgp"
  | "multihopWithTtl"
  | "overrideWithStrict"
  | "passwordWhitespace"
  | "remoteAsRequired"
  | "remoteAsOverridesPeerGroup"
  | "interfaceRemoteAs"
  | "peerGroupMixed"
  | "memberOverridesRemoteAs"
  | "memberNeedsRemoteAs"
  | "memberLocalAsNeedsEbgp"
  | "routeReflectorNeedsIbgp"
  | "interfaceMultihop";

/** A configured neighbor of a peer group, as the verify rules read it. */
export interface PeerGroupMember {
  address: string;
  remoteAs: string | null;
  localAs: string | null;
  /** Joins through `interface [v6only] peer-group`. */
  viaInterface?: boolean;
}

interface SessionSource {
  remote_as: string | null;
  peer_group: string | null;
  interface?: {
    remote_as: string | null;
    peer_group: string | null;
    v6only: boolean;
    v6only_remote_as: string | null;
    v6only_peer_group: string | null;
  } | null;
}

/**
 * The remote-as and peer-group a neighbor's session uses: the interface
 * [v6only] leaves for a neighbor named by an interface, the neighbor's own otherwise.
 */
export function neighborSession(n: SessionSource): { remoteAs: string | null; peerGroup: string | null; viaInterface: boolean } {
  const iface = n.interface;
  if (!iface) return { remoteAs: n.remote_as, peerGroup: n.peer_group, viaInterface: false };
  return iface.v6only
    ? { remoteAs: iface.v6only_remote_as ?? n.remote_as, peerGroup: iface.v6only_peer_group ?? n.peer_group, viaInterface: true }
    : { remoteAs: iface.remote_as ?? n.remote_as, peerGroup: iface.peer_group ?? n.peer_group, viaInterface: true };
}

/** Configured neighbors grouped by the peer group they join (directly or through their interface node). */
export function peerGroupMembersOf(
  neighbors: (SessionSource & { address: string; local_as: { asn: string | null } })[],
): Record<string, PeerGroupMember[]> {
  const members: Record<string, PeerGroupMember[]> = {};
  for (const n of neighbors) {
    const session = neighborSession(n);
    if (!session.peerGroup) continue;
    const member: PeerGroupMember = { address: n.address, remoteAs: session.remoteAs, localAs: n.local_as.asn };
    if (session.viaInterface) member.viaInterface = true;
    (members[session.peerGroup] ??= []).push(member);
  }
  return members;
}

/**
 * A remote-as is iBGP: `internal`, or the number equal to the system AS.
 * Anything else, `auto` included, is eBGP (lab: auto mixes with external
 * members and is refused route-reflector-client).
 */
export function isIbgpRemoteAs(remoteAs: string, systemAs: string | null | undefined): boolean {
  const asn = wholeText(remoteAs);
  return asn === "internal" || (/^\d+$/.test(asn) && asn === wholeText(systemAs));
}

/**
 * Lab verify rules across neighbor or peer-group leaves, as a `form.*` message key.
 * `neighbor` is set only for a neighbor (`memberRemoteAs`: the own remote-as of the
 * other neighbors in its peer group); `members` only for a peer group (its neighbors).
 */
export function peerProblem(values: {
  localAs: string;
  systemAs: string | null | undefined;
  remoteAs: string;
  ebgpMultihop: string;
  ttlSecurityHops: string;
  overrideCapability: boolean;
  strictCapabilityMatch?: boolean;
  password: string;
  /** Any enabled address family sets route-reflector-client. */
  routeReflectorClient: boolean;
  neighbor?: {
    address: string;
    peerGroup: string;
    peerGroupRemoteAs: string | null | undefined;
    memberRemoteAs: (string | null)[];
  };
  members?: PeerGroupMember[];
}): PeerProblem | null {
  // AS numbers compare as numbers ("065000" is 65000); words stay as typed.
  const localAs = wholeText(values.localAs);
  const systemAs = wholeText(values.systemAs);
  const own = wholeText(values.remoteAs);
  const neighbor = values.neighbor;
  // `auto` is eBGP here, as the lab's member mixing rule reads it.
  const isIbgp = (asn: string) => isIbgpRemoteAs(asn, systemAs);
  // The remote-as the session uses: its own, else its peer group's (VyOS
  // verify resolves it through the peer group).
  const inherited = neighbor?.peerGroup ? wholeText(neighbor.peerGroupRemoteAs) : "";
  if (localAs && localAs === systemAs) return "localAsIsSystemAs";
  if (neighbor && localAs && localAs === (own || inherited)) return "localAsIsRemoteAs";
  if (values.ebgpMultihop.trim() && values.ttlSecurityHops.trim()) return "multihopWithTtl";
  if (values.overrideCapability && values.strictCapabilityMatch) return "overrideWithStrict";
  if (values.password.trim().includes(" ")) return "passwordWhitespace";
  let effective = own;
  if (neighbor) {
    if (!isIPAddress(neighbor.address)) {
      if (own || neighbor.peerGroup) return "interfaceRemoteAs";
      if (values.ebgpMultihop.trim()) return "interfaceMultihop";
    } else {
      if (!own && !inherited) return "remoteAsRequired";
      if (own && inherited) return "remoteAsOverridesPeerGroup";
    }
    if (own && neighbor.peerGroup && neighbor.memberRemoteAs.some((asn) => asn && isIbgp(asn) !== isIbgp(own))) {
      return "peerGroupMixed";
    }
    effective = own || inherited;
  }
  // Lab: local-as is refused only against a numeric remote-as equal to the
  // system AS; `internal` (own or inherited) commits.
  if (localAs && effective && effective === systemAs) return "localAsNeedsEbgp";
  if (values.routeReflectorClient && effective && !isIbgp(effective)) return "routeReflectorNeedsIbgp";
  if (values.members) {
    if (own && values.members.some((m) => m.remoteAs)) return "memberOverridesRemoteAs";
    if (!own && values.members.some((m) => (isIPAddress(m.address) || m.viaInterface) && !m.remoteAs)) return "memberNeedsRemoteAs";
    if (own && own === systemAs && values.members.some((m) => m.localAs && !m.remoteAs)) return "memberLocalAsNeedsEbgp";
  }
  return null;
}

/** The family whose unicast and labeled-unicast AFIs are both enabled (lab verify rejects that pair). */
export function labeledUnicastConflict(afis: Iterable<string>): "IPv4" | "IPv6" | null {
  const enabled = new Set(afis);
  if (enabled.has("ipv4-unicast") && enabled.has("ipv4-labeled-unicast")) return "IPv4";
  if (enabled.has("ipv6-unicast") && enabled.has("ipv6-labeled-unicast")) return "IPv6";
  return null;
}

/** Address family of an AFI name (every `ipv6-*` AFI is ipv6; every other network AFI is ipv4). */
export function afiFamily(afi: string): "ipv4" | "ipv6" {
  return afi.startsWith("ipv6") ? "ipv6" : "ipv4";
}

export type NeighborAfRangeField = "maximumPrefix" | "maximumPrefixOut" | "allowasIn" | "weight";

export const NEIGHBOR_AF_RANGE_KEYS: Record<NeighborAfRangeField, BgpRangeKey> = {
  maximumPrefix: "maximum_prefix",
  maximumPrefixOut: "maximum_prefix",
  allowasIn: "allowas_in_number",
  weight: "weight",
};

export function sameNeighborAddress(a: string, b: string): boolean {
  return canonicalAddress(a) === canonicalAddress(b);
}
