import { isValidIPv4, isValidIPv6 } from "../validators/firewall";
import { isIPv4Address } from "../validators/ipv4-address";
import { isIPv4Prefix } from "../validators/ipv4-prefix";
import { inRange, type NumberRange } from "../validators/number-range";

// Lab val_help bounds for BGP numeric leaves (the same on VyOS 1.4 and 1.5).
export const EBGP_MULTIHOP_RANGE: NumberRange = { min: 1, max: 255 };
export const TTL_SECURITY_RANGE: NumberRange = { min: 1, max: 254 };
export const PORT_RANGE: NumberRange = { min: 1, max: 65535 };
export const ADVERTISEMENT_INTERVAL_RANGE: NumberRange = { min: 0, max: 600 };
export const CONNECT_TIMER_RANGE: NumberRange = { min: 0, max: 65535 };
export const KEEPALIVE_RANGE: NumberRange = { min: 1, max: 65535 };
export const HOLDTIME_RANGE: NumberRange = { min: 0, max: 65535 };
export const BFD_HOLD_TIME_RANGE: NumberRange = { min: 1, max: 4294967295 };
export const MAXIMUM_PREFIX_RANGE: NumberRange = { min: 1, max: 4294967295 };
export const ALLOWAS_IN_RANGE: NumberRange = { min: 1, max: 10 };
export const WEIGHT_RANGE: NumberRange = { min: 1, max: 65535 };
export const ASN_RANGE: NumberRange = { min: 1, max: 4294967294 };
export const REDISTRIBUTE_METRIC_RANGE: NumberRange = { min: 1, max: 4294967295 };
export const BMP_MIN_RETRY_RANGE: NumberRange = { min: 100, max: 86400000 };
export const BMP_MAX_RETRY_RANGE: NumberRange = { min: 100, max: 4294967295 };
export const BMP_MIRROR_BUFFER_RANGE: NumberRange = { min: 0, max: 4294967294 };
export const LOCAL_PREF_RANGE: NumberRange = { min: 0, max: 4294967295 };
export const DISTANCE_RANGE: NumberRange = { min: 1, max: 255 };
export const QUEUE_LIMIT_RANGE: NumberRange = { min: 1, max: 4294967295 };
export const MAXIMUM_PATHS_RANGE: NumberRange = { min: 1, max: 256 };
export const UPDATE_DELAY_ESTABLISH_WAIT_RANGE: NumberRange = { min: 1, max: 3600 };
export const UPDATE_DELAY_MAX_DELAY_RANGE: NumberRange = { min: 0, max: 3600 };

export type RangeProblem<F extends string> = { field: F; range: NumberRange } | null;

/** First field whose text is outside its range. Empty text is unset and passes. */
export function firstRangeProblem<F extends string>(
  values: Record<F, string>,
  ranges: Record<F, NumberRange>,
): RangeProblem<F> {
  for (const field of Object.keys(ranges) as F[]) {
    if (!inRange(values[field], ranges[field])) return { field, range: ranges[field] };
  }
  return null;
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
  | "remoteAs";

export const NEIGHBOR_RANGES: Record<NeighborRangeField, NumberRange> = {
  ebgpMultihop: EBGP_MULTIHOP_RANGE,
  ttlSecurityHops: TTL_SECURITY_RANGE,
  port: PORT_RANGE,
  advertisementInterval: ADVERTISEMENT_INTERVAL_RANGE,
  connect: CONNECT_TIMER_RANGE,
  keepalive: KEEPALIVE_RANGE,
  holdtime: HOLDTIME_RANGE,
  bfdHoldTime: BFD_HOLD_TIME_RANGE,
  localAs: ASN_RANGE,
  remoteAs: ASN_RANGE,
};

export type PeerGroupRangeField = "ebgpMultihop" | "port" | "ttlSecurityHops" | "bfdHoldTime" | "localAs" | "remoteAs";

export const PEER_GROUP_RANGES: Record<PeerGroupRangeField, NumberRange> = {
  ebgpMultihop: EBGP_MULTIHOP_RANGE,
  port: PORT_RANGE,
  ttlSecurityHops: TTL_SECURITY_RANGE,
  bfdHoldTime: BFD_HOLD_TIME_RANGE,
  localAs: ASN_RANGE,
  remoteAs: ASN_RANGE,
};

export type OverviewRangeField = "systemAs" | "keepalive" | "holdtime";

export const OVERVIEW_RANGES: Record<OverviewRangeField, NumberRange> = {
  systemAs: ASN_RANGE,
  keepalive: KEEPALIVE_RANGE,
  holdtime: HOLDTIME_RANGE,
};

export type BmpTargetRangeField = "port" | "minRetry" | "maxRetry";

export const BMP_TARGET_RANGES: Record<BmpTargetRangeField, NumberRange> = {
  port: PORT_RANGE,
  minRetry: BMP_MIN_RETRY_RANGE,
  maxRetry: BMP_MAX_RETRY_RANGE,
};

export type ParametersRangeField =
  | "defaultLocalPref"
  | "inputQueueLimit"
  | "outputQueueLimit"
  | "updateDelayEstablishWait"
  | "updateDelayMaxDelay"
  | "distanceExternal"
  | "distanceInternal"
  | "distanceLocal";

export const PARAMETERS_RANGES: Record<ParametersRangeField, NumberRange> = {
  defaultLocalPref: LOCAL_PREF_RANGE,
  inputQueueLimit: QUEUE_LIMIT_RANGE,
  outputQueueLimit: QUEUE_LIMIT_RANGE,
  updateDelayEstablishWait: UPDATE_DELAY_ESTABLISH_WAIT_RANGE,
  updateDelayMaxDelay: UPDATE_DELAY_MAX_DELAY_RANGE,
  distanceExternal: DISTANCE_RANGE,
  distanceInternal: DISTANCE_RANGE,
  distanceLocal: DISTANCE_RANGE,
};

/** Text of an optional numeric value, for a range check ("" when unset). */
export function numberText(value: number | string | null | undefined): string {
  return value == null ? "" : String(value);
}

/** Lab verify rules across parameter leaves, as a `content.params.*` message key. */
export function parametersProblem(values: {
  distanceExternal: number | null | undefined;
  distanceInternal: number | null | undefined;
  distanceLocal: number | null | undefined;
  updateDelayEstablishWait: number | null | undefined;
  updateDelayMaxDelay: number | null | undefined;
}): "distanceIncomplete" | "updateDelayNeedsMaxDelay" | "updateDelayEstablishTooLarge" | null {
  const distances = [values.distanceExternal, values.distanceInternal, values.distanceLocal];
  const setCount = distances.filter((d) => d != null).length;
  if (setCount > 0 && setCount < distances.length) return "distanceIncomplete";
  const establish = values.updateDelayEstablishWait;
  const maxDelay = values.updateDelayMaxDelay;
  if (establish != null && maxDelay == null) return "updateDelayNeedsMaxDelay";
  if (establish != null && maxDelay != null && establish > maxDelay) return "updateDelayEstablishTooLarge";
  return null;
}

/** Remote-as text to range-check: a number is an ASN; a keyword (the list differs by version) is left to the lab. */
export function remoteAsNumber(value: string): string {
  return /^\d+$/.test(value.trim()) ? value : "";
}

/** Words a remote-as takes besides a number; `auto` only where the device has it (1.5). */
export function remoteAsWords(remoteAsAuto: boolean): string[] {
  return remoteAsAuto ? ["external", "internal", "auto"] : ["external", "internal"];
}

/** A neighbor or peer-group remote-as that is neither a number nor one of the device's words. */
export function remoteAsWordProblem(
  value: string,
  remoteAsAuto: boolean,
): "remoteAsInvalid" | "remoteAsInvalidNoAuto" | null {
  const text = value.trim();
  if (!text || /^\d+$/.test(text) || remoteAsWords(remoteAsAuto).includes(text)) return null;
  return remoteAsAuto ? "remoteAsInvalid" : "remoteAsInvalidNoAuto";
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
 * A decimal number (an AS number, a distance) in one spelling ("065000" is
 * "65000"); any other text (`internal`, `auto`) trimmed; "" when unset.
 */
export function asNumber(value: string | number | null | undefined): string {
  const text = String(value ?? "").trim();
  return /^\d+$/.test(text) ? String(Number(text)) : text;
}

/**
 * A remote-as is iBGP: `internal`, or the number equal to the system AS.
 * Anything else, `auto` included, is eBGP (lab: auto mixes with external
 * members and is refused route-reflector-client).
 */
export function isIbgpRemoteAs(remoteAs: string, systemAs: string | null | undefined): boolean {
  const asn = asNumber(remoteAs);
  return asn === "internal" || (/^\d+$/.test(asn) && asn === asNumber(systemAs));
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
  const localAs = asNumber(values.localAs);
  const systemAs = asNumber(values.systemAs);
  const own = asNumber(values.remoteAs);
  const neighbor = values.neighbor;
  // `auto` is eBGP here, as the lab's member mixing rule reads it.
  const isIbgp = (asn: string) => isIbgpRemoteAs(asn, systemAs);
  // The remote-as the session uses: its own, else its peer group's (VyOS
  // verify resolves it through the peer group).
  const inherited = neighbor?.peerGroup ? asNumber(neighbor.peerGroupRemoteAs) : "";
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

/** A network prefix as the lab's ipaddrcheck `--is-ipv4-net` / `--is-ipv6-net` accepts it (host bits zero). */
export function isNetworkPrefix(value: string, family: "ipv4" | "ipv6"): boolean {
  if (family === "ipv4") return isIPv4Prefix(value.trim());
  const parts = value.trim().split("/");
  if (parts.length !== 2 || !/^(0|[1-9]\d{0,2})$/.test(parts[1])) return false;
  const [address, lengthText] = parts;
  const length = Number(lengthText);
  if (!address || length > 128 || address.includes("%") || address.includes(".") || !isValidIPv6(address)) return false;
  return hostBitsZero(canonicalAddress(address).split(":").map((group) => parseInt(group, 16).toString(2).padStart(16, "0")), length);
}

function hostBitsZero(groups: string[], length: number): boolean {
  return !groups.join("").slice(length).includes("1");
}

export type NeighborAfRangeField = "maximumPrefix" | "maximumPrefixOut" | "allowasIn" | "weight";

export const NEIGHBOR_AF_RANGES: Record<NeighborAfRangeField, NumberRange> = {
  maximumPrefix: MAXIMUM_PREFIX_RANGE,
  maximumPrefixOut: MAXIMUM_PREFIX_RANGE,
  allowasIn: ALLOWAS_IN_RANGE,
  weight: WEIGHT_RANGE,
};

/** A single IPv4 or IPv6 address as the lab's ipaddrcheck accepts it (no leading-zero octet, no zone). */
export function isIPAddress(value: string): boolean {
  const text = value.trim();
  if (text.includes("%")) return false;
  if (isValidIPv4(text)) return isIPv4Address(text);
  return isValidIPv6(text);
}

/** One spelling per address: IPv6 lowercased and fully expanded without leading zeros. */
export function canonicalAddress(value: string): string {
  const text = value.trim().toLowerCase();
  if (!text.includes(":") || text.includes(".")) return text;
  const [head, tail] = text.includes("::") ? text.split("::") : [text, null];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === null ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

/** One spelling per prefix: the canonical address plus the prefix length. */
export function canonicalPrefix(value: string): string {
  const [address, length] = value.trim().split("/");
  return length === undefined ? canonicalAddress(address) : `${canonicalAddress(address)}/${length}`;
}

export function sameNeighborAddress(a: string, b: string): boolean {
  return canonicalAddress(a) === canonicalAddress(b);
}
