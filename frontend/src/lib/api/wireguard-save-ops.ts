/**
 * Batch ops and save checks for the WireGuard screen: the interface and peer
 * dialogs, the client-config dialog, the .conf import and the quick setup.
 *
 * A create diffs the form against nothing, an edit against the loaded record.
 * A changed leaf is set (a set replaces it), a cleared leaf is deleted, an
 * untouched leaf emits nothing. `multi:` leaves (interface address, `ipv6
 * address eui64`, peer allowed-ips) are diffed by value. The save check and the emit read every
 * value through the same normalizer (trim, mask rule).
 *
 * Lab rules the screen keeps (VyOS 1.4 and 1.5):
 * - `private-key`, peer `public-key` and peer `allowed-ips` are required, so
 *   their deletes (`delete_interface_private_key`, `delete_peer_public_key`,
 *   `delete_all_peer_allowed_ips`) are never emitted: a new key is set over
 *   the old one, and an emptied allowed-ips list is a save problem.
 * - On 1.4 an interface needs a peer in the same commit as its creation, and
 *   its last peer cannot be deleted (`peer_required_on_create`).
 * - `mirror` and `redirect` cannot be set together, and a bare `mirror {}`
 *   left by deleting both mirror leaves still counts, so an emptied mirror
 *   is removed with `delete_interface_mirror`.
 * - Below the IPv6 minimum MTU the interface needs `ipv6 address
 *   no-default-link-local` and no IPv6 address, SLAAC or EUI-64 prefix.
 * - Interface `address` is `ip-host` on 1.4 and `interface-address` on 1.5:
 *   1.4 refuses an IPv6 network address below /127 (`address_ipv6_network`).
 *   Peer `allowed-ips` is `ip-prefix` (no host bits), the peer endpoint
 *   `address` is `ip-address` or `ipv6-link-local`. Each is checked only for
 *   a value the save adds, so a stored value never blocks an edit.
 *
 * The router binds the interface (and, in a peer group, the peer) from the
 * request; every op takes at most one value.
 */
import type {
  PeerBatchGroup,
  WireGuardBatchOperation,
  WireGuardCapabilities,
  WireGuardInterface,
  WireGuardPeer,
} from "./wireguard";
import { firstFreeName } from "../free-name";
import { firstFreeNumber, inRange, wholeText, type NumberRange } from "../validators/number-range";
import { isEui64Prefix } from "../validators/eui64-prefix";
import { adjustMssProblem } from "../validators/adjust-mss";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { IPV6_MIN_MTU, mtuBelowIpv6Minimum } from "../validators/ipv6-min-mtu";
import { ipv6NetworkBelowHostRoute, isInterfaceAddress } from "../validators/interface-address";
import { isFqdn, isIPAddressOrLinkLocal, isIPPrefix } from "../validators/ip-address";
import { isIPv4Address, ipv4ToNumber } from "../validators/ipv4-address";
import { isIPv4WithLength } from "../validators/ipv4-prefix";
import { withDraftValue } from "../multi-value-drafts";
import {
  flag,
  isSecretMask,
  leaf,
  multi,
  op,
  rawText,
  requiredLeaf,
  requiredSecretLeaf,
  secretLeaf,
  secretMaskProblem,
  type SecretMaskProblem,
  text,
  textList,
} from "../save-ops";

/** Keepalive the generated client peers get (inside every lab range). */
export const CLIENT_KEEPALIVE = "25";

// Lab node.def for ``interfaces wireguard``: ``--regex 'wg[0-9]+'``.
const INTERFACE_NAME_RE = /^wg[0-9]+$/;

type Caps = WireGuardCapabilities | null | undefined;
type RangeKey = keyof WireGuardCapabilities["ranges"];

/** A version-dependent rule or leaf: supported only when the device says so. */
export function wireguardSupports(caps: Caps, flag: keyof WireGuardCapabilities["features"]): boolean {
  return caps?.features?.[flag]?.supported === true;
}

export function hostNameSupported(caps: Caps): boolean {
  return wireguardSupports(caps, "peer_host_name");
}

export function maxDnsRetrySupported(caps: Caps): boolean {
  return wireguardSupports(caps, "max_dns_retry");
}

export function peerRequiredOnCreate(caps: Caps): boolean {
  return wireguardSupports(caps, "peer_required_on_create");
}

/** The lab range of a numeric leaf, from capabilities (none until they load). */
export function wireguardRange(caps: Caps, key: RangeKey): NumberRange | undefined {
  return caps?.ranges?.[key];
}

// ============================================================================
// Forms (what the dialogs edit)
// ============================================================================

export interface InterfaceIpForm {
  arpCacheTimeout: string;
  disableArpFilter: boolean;
  disableForwarding: boolean;
  enableArpAccept: boolean;
  enableArpAnnounce: boolean;
  enableArpIgnore: boolean;
  enableDirectedBroadcast: boolean;
  enableProxyArp: boolean;
  proxyArpPvlan: boolean;
  /** "" or a `values.source_validation` value. */
  sourceValidation: string;
}

export interface InterfaceIpv6Form {
  /** "" or a `values.accept_dad` value. */
  acceptDad: string;
  autoconf: boolean;
  /** `ipv6 address eui64` prefixes. */
  eui64: string[];
  noDefaultLinkLocal: boolean;
  /** `ipv6 adjust-mss`: "" unset, `clamp-mss-to-pmtu`, or a number. */
  mss: string;
  baseReachableTime: string;
  disableForwarding: boolean;
  dadTransmits: string;
  /** "" or a `values.source_validation` value. */
  sourceValidation: string;
}

export interface InterfaceForm {
  name: string;
  description: string;
  /** `address` values. */
  addresses: string[];
  port: string;
  /** The loaded mask, a new key, or blank. */
  privateKey: string;
  mtu: string;
  fwmark: string;
  perClientThread: boolean;
  /** `ip adjust-mss`: "" unset, `clamp-mss-to-pmtu`, or a number. */
  mss: string;
  maxDnsRetry: string;
  disabled: boolean;
  vrf: string;
  redirect: string;
  mirrorIngress: string;
  mirrorEgress: string;
  ip: InterfaceIpForm;
  ipv6: InterfaceIpv6Form;
}

export interface PeerForm {
  name: string;
  publicKey: string;
  /** `allowed-ips` values. */
  allowedIps: string[];
  /** The loaded mask, a new key, or blank. */
  presharedKey: string;
  address: string;
  port: string;
  persistentKeepalive: string;
  description: string;
  disabled: boolean;
  hostName: string;
}

/** The interface dialog's starting form: the loaded interface, or a new one. */
export function interfaceForm(existing: WireGuardInterface | null, existingNames: string[] = []): InterfaceForm {
  const ip = existing?.ip;
  const v6 = existing?.ipv6;
  return {
    name: existing ? existing.name : firstFreeName("wg", existingNames),
    description: rawText(existing?.description),
    addresses: [...(existing?.addresses ?? [])],
    port: rawText(existing?.port),
    privateKey: rawText(existing?.private_key),
    mtu: rawText(existing?.mtu),
    fwmark: rawText(existing?.fwmark),
    perClientThread: existing?.per_client_thread ?? false,
    mss: rawText(existing?.mss_clamping),
    maxDnsRetry: rawText(existing?.max_dns_retry),
    disabled: existing?.disabled ?? false,
    vrf: rawText(existing?.vrf),
    redirect: rawText(existing?.redirect),
    mirrorIngress: rawText(existing?.mirror?.ingress),
    mirrorEgress: rawText(existing?.mirror?.egress),
    ip: {
      arpCacheTimeout: rawText(ip?.arp_cache_timeout),
      disableArpFilter: ip?.disable_arp_filter ?? false,
      disableForwarding: ip?.disable_forwarding ?? false,
      enableArpAccept: ip?.enable_arp_accept ?? false,
      enableArpAnnounce: ip?.enable_arp_announce ?? false,
      enableArpIgnore: ip?.enable_arp_ignore ?? false,
      enableDirectedBroadcast: ip?.enable_directed_broadcast ?? false,
      enableProxyArp: ip?.enable_proxy_arp ?? false,
      proxyArpPvlan: ip?.proxy_arp_pvlan ?? false,
      sourceValidation: rawText(ip?.source_validation),
    },
    ipv6: {
      acceptDad: rawText(v6?.accept_dad),
      autoconf: v6?.address?.autoconf ?? false,
      eui64: [...(v6?.address?.eui64 ?? [])],
      noDefaultLinkLocal: v6?.address?.no_default_link_local ?? false,
      mss: rawText(v6?.adjust_mss),
      baseReachableTime: rawText(v6?.base_reachable_time),
      disableForwarding: v6?.disable_forwarding ?? false,
      dadTransmits: rawText(v6?.dup_addr_detect_transmits),
      sourceValidation: rawText(v6?.source_validation),
    },
  };
}

/** The peer dialog's starting form: the loaded peer, or a new one. */
export function peerForm(existing: WireGuardPeer | null): PeerForm {
  return {
    name: rawText(existing?.name),
    publicKey: rawText(existing?.public_key),
    allowedIps: [...(existing?.allowed_ips ?? [])],
    presharedKey: rawText(existing?.preshared_key),
    address: rawText(existing?.address),
    port: rawText(existing?.port),
    persistentKeepalive: rawText(existing?.persistent_keepalive),
    description: rawText(existing?.description),
    disabled: existing?.disabled ?? false,
    hostName: rawText(existing?.host_name),
  };
}

/** Text typed into a list's add box but never added; merged into the list on save. */
export interface InterfaceDrafts {
  addresses: string;
  eui64: string;
}

export const NO_INTERFACE_DRAFTS: InterfaceDrafts = { addresses: "", eui64: "" };

/** The interface form with each add-box text merged into its list. */
export function interfaceWithDrafts(form: InterfaceForm, drafts: InterfaceDrafts): InterfaceForm {
  return {
    ...form,
    addresses: withDraftValue(form.addresses, drafts.addresses),
    ipv6: { ...form.ipv6, eui64: withDraftValue(form.ipv6.eui64, drafts.eui64) },
  };
}

/** The peer form with the allowed-ips add-box text merged in. */
export function peerWithDraft(form: PeerForm, allowedIpsDraft: string): PeerForm {
  return { ...form, allowedIps: withDraftValue(form.allowedIps, allowedIpsDraft) };
}

// ============================================================================
// Normalizer (read by both the save check and the emit). A numeric leaf is read through `wholeText`
// on both sides: a typed, pasted or stored `051820` is the number `51820`, and is sent plain.
// ============================================================================

interface NormInterface {
  name: string;
  description: string;
  addresses: string[];
  port: string;
  privateKey: string;
  mtu: string;
  fwmark: string;
  perClientThread: boolean;
  mss: string;
  maxDnsRetry: string;
  disabled: boolean;
  vrf: string;
  redirect: string;
  mirrorIngress: string;
  mirrorEgress: string;
  ip: InterfaceIpForm;
  ipv6: InterfaceIpv6Form;
}

function normInterface(f: InterfaceForm, caps: Caps): NormInterface {
  return {
    name: text(f.name),
    description: text(f.description),
    addresses: textList(f.addresses),
    port: wholeText(f.port),
    privateKey: text(f.privateKey),
    mtu: wholeText(f.mtu),
    fwmark: wholeText(f.fwmark),
    perClientThread: f.perClientThread,
    // A keyword stays as it is; a number loses its leading zeros.
    mss: wholeText(f.mss),
    // A 1.5-only leaf the device lacks is never read or sent.
    maxDnsRetry: maxDnsRetrySupported(caps) ? wholeText(f.maxDnsRetry) : "",
    disabled: f.disabled,
    vrf: text(f.vrf),
    redirect: text(f.redirect),
    mirrorIngress: text(f.mirrorIngress),
    mirrorEgress: text(f.mirrorEgress),
    ip: {
      ...f.ip,
      arpCacheTimeout: wholeText(f.ip.arpCacheTimeout),
      sourceValidation: text(f.ip.sourceValidation),
    },
    ipv6: {
      acceptDad: text(f.ipv6.acceptDad),
      autoconf: f.ipv6.autoconf,
      eui64: textList(f.ipv6.eui64),
      noDefaultLinkLocal: f.ipv6.noDefaultLinkLocal,
      mss: wholeText(f.ipv6.mss),
      baseReachableTime: wholeText(f.ipv6.baseReachableTime),
      disableForwarding: f.ipv6.disableForwarding,
      dadTransmits: wholeText(f.ipv6.dadTransmits),
      sourceValidation: text(f.ipv6.sourceValidation),
    },
  };
}

/** Nothing configured: what a create diffs against. */
const EMPTY_INTERFACE: NormInterface = { ...normInterface(interfaceForm(null), null), name: "" };

interface NormPeer {
  name: string;
  publicKey: string;
  allowedIps: string[];
  presharedKey: string;
  address: string;
  port: string;
  persistentKeepalive: string;
  description: string;
  disabled: boolean;
  hostName: string;
}

function normPeer(f: PeerForm, caps: Caps): NormPeer {
  return {
    name: text(f.name),
    publicKey: text(f.publicKey),
    allowedIps: textList(f.allowedIps),
    presharedKey: text(f.presharedKey),
    address: text(f.address),
    port: wholeText(f.port),
    persistentKeepalive: wholeText(f.persistentKeepalive),
    description: text(f.description),
    disabled: f.disabled,
    hostName: hostNameSupported(caps) ? text(f.hostName) : "",
  };
}

const EMPTY_PEER: NormPeer = {
  name: "",
  publicKey: "",
  allowedIps: [],
  presharedKey: "",
  address: "",
  port: "",
  persistentKeepalive: "",
  description: "",
  disabled: false,
  hostName: "",
};

// ============================================================================
// Emit helpers
// ============================================================================

type Ops = WireGuardBatchOperation[];

/** Diff the mirror leaves; `mirrorNode` is true when the device holds a `mirror` node (maybe bare). */
function mirrorOps(ops: Ops, before: NormInterface, after: NormInterface, mirrorNode: boolean): void {
  const leavesBefore = Boolean(before.mirrorIngress || before.mirrorEgress);
  const leavesAfter = Boolean(after.mirrorIngress || after.mirrorEgress);
  // Deleting both leaves leaves a bare `mirror {}` that still blocks redirect
  // (both labs), so a mirror that ends empty is removed as one node.
  if (mirrorNode && !leavesAfter && (leavesBefore || after.redirect)) {
    ops.push(op("delete_interface_mirror"));
    return;
  }
  leaf(ops, "set_interface_mirror_ingress", "delete_interface_mirror_ingress", before.mirrorIngress, after.mirrorIngress);
  leaf(ops, "set_interface_mirror_egress", "delete_interface_mirror_egress", before.mirrorEgress, after.mirrorEgress);
}

function ipOps(ops: Ops, b: InterfaceIpForm, a: InterfaceIpForm): void {
  leaf(ops, "set_interface_ip_arp_cache_timeout", "delete_interface_ip_arp_cache_timeout",
    b.arpCacheTimeout, a.arpCacheTimeout);
  flag(ops, "set_interface_ip_disable_arp_filter", "delete_interface_ip_disable_arp_filter",
    b.disableArpFilter, a.disableArpFilter);
  flag(ops, "set_interface_ip_disable_forwarding", "delete_interface_ip_disable_forwarding",
    b.disableForwarding, a.disableForwarding);
  flag(ops, "set_interface_ip_enable_arp_accept", "delete_interface_ip_enable_arp_accept",
    b.enableArpAccept, a.enableArpAccept);
  flag(ops, "set_interface_ip_enable_arp_announce", "delete_interface_ip_enable_arp_announce",
    b.enableArpAnnounce, a.enableArpAnnounce);
  flag(ops, "set_interface_ip_enable_arp_ignore", "delete_interface_ip_enable_arp_ignore",
    b.enableArpIgnore, a.enableArpIgnore);
  flag(ops, "set_interface_ip_enable_directed_broadcast", "delete_interface_ip_enable_directed_broadcast",
    b.enableDirectedBroadcast, a.enableDirectedBroadcast);
  flag(ops, "set_interface_ip_enable_proxy_arp", "delete_interface_ip_enable_proxy_arp",
    b.enableProxyArp, a.enableProxyArp);
  flag(ops, "set_interface_ip_proxy_arp_pvlan", "delete_interface_ip_proxy_arp_pvlan",
    b.proxyArpPvlan, a.proxyArpPvlan);
  leaf(ops, "set_interface_ip_source_validation", "delete_interface_ip_source_validation",
    b.sourceValidation, a.sourceValidation);
}

function ipv6Ops(ops: Ops, b: InterfaceIpv6Form, a: InterfaceIpv6Form): void {
  leaf(ops, "set_interface_ipv6_accept_dad", "delete_interface_ipv6_accept_dad", b.acceptDad, a.acceptDad);
  flag(ops, "set_interface_ipv6_address_autoconf", "delete_interface_ipv6_address_autoconf", b.autoconf, a.autoconf);
  multi(ops, "set_interface_ipv6_address_eui64", "delete_interface_ipv6_address_eui64", b.eui64, a.eui64);
  flag(ops, "set_interface_ipv6_address_no_default_link_local", "delete_interface_ipv6_address_no_default_link_local",
    b.noDefaultLinkLocal, a.noDefaultLinkLocal);
  leaf(ops, "set_interface_ipv6_adjust_mss", "delete_interface_ipv6_adjust_mss", b.mss, a.mss);
  leaf(ops, "set_interface_ipv6_base_reachable_time", "delete_interface_ipv6_base_reachable_time",
    b.baseReachableTime, a.baseReachableTime);
  flag(ops, "set_interface_ipv6_disable_forwarding", "delete_interface_ipv6_disable_forwarding",
    b.disableForwarding, a.disableForwarding);
  leaf(ops, "set_interface_ipv6_dup_addr_detect_transmits", "delete_interface_ipv6_dup_addr_detect_transmits",
    b.dadTransmits, a.dadTransmits);
  leaf(ops, "set_interface_ipv6_source_validation", "delete_interface_ipv6_source_validation",
    b.sourceValidation, a.sourceValidation);
}

function interfaceDiff(before: NormInterface, after: NormInterface, mirrorNode: boolean): Ops {
  const ops: Ops = [];
  leaf(ops, "set_interface_description", "delete_interface_description", before.description, after.description);
  multi(ops, "set_interface_address", "delete_interface_address", before.addresses, after.addresses);
  leaf(ops, "set_interface_port", "delete_interface_port", before.port, after.port);
  requiredSecretLeaf(ops, "set_interface_private_key", after.privateKey);
  leaf(ops, "set_interface_mtu", "delete_interface_mtu", before.mtu, after.mtu);
  leaf(ops, "set_interface_fwmark", "delete_interface_fwmark", before.fwmark, after.fwmark);
  leaf(ops, "set_interface_mss_clamping", "delete_interface_mss_clamping", before.mss, after.mss);
  leaf(ops, "set_interface_max_dns_retry", "delete_interface_max_dns_retry", before.maxDnsRetry, after.maxDnsRetry);
  flag(ops, "set_interface_per_client_thread", "delete_interface_per_client_thread",
    before.perClientThread, after.perClientThread);
  flag(ops, "set_interface_disable", "delete_interface_disable", before.disabled, after.disabled);
  leaf(ops, "set_interface_vrf", "delete_interface_vrf", before.vrf, after.vrf);
  mirrorOps(ops, before, after, mirrorNode);
  leaf(ops, "set_interface_redirect", "delete_interface_redirect", before.redirect, after.redirect);
  ipOps(ops, before.ip, after.ip);
  ipv6Ops(ops, before.ipv6, after.ipv6);
  return ops;
}

function peerDiff(before: NormPeer, after: NormPeer, storedPsk: string | null | undefined): Ops {
  const ops: Ops = [];
  // A set replaces the stored key; the required leaf is never deleted.
  requiredLeaf(ops, "set_peer_public_key", before.publicKey, after.publicKey);
  multi(ops, "set_peer_allowed_ips", "delete_peer_allowed_ips", before.allowedIps, after.allowedIps);
  secretLeaf(ops, "set_peer_preshared_key", "delete_peer_preshared_key", storedPsk, after.presharedKey);
  // Switching from address to host-name deletes the address in the same batch.
  leaf(ops, "set_peer_address", "delete_peer_address", before.address, after.address);
  leaf(ops, "set_peer_host_name", "delete_peer_host_name", before.hostName, after.hostName);
  leaf(ops, "set_peer_port", "delete_peer_port", before.port, after.port);
  leaf(ops, "set_peer_persistent_keepalive", "delete_peer_persistent_keepalive",
    before.persistentKeepalive, after.persistentKeepalive);
  leaf(ops, "set_peer_description", "delete_peer_description", before.description, after.description);
  flag(ops, "set_peer_disable", "delete_peer_disable", before.disabled, after.disabled);
  return ops;
}

// ============================================================================
// Batches
// ============================================================================

/** One POST to `/batch`: interface ops plus per-peer groups, one commit. */
export interface WireGuardBatch {
  interface: string;
  operations: WireGuardBatchOperation[];
  peers: PeerBatchGroup[];
}

function peerCreateGroup(form: PeerForm, caps: Caps): PeerBatchGroup {
  const n = normPeer(form, caps);
  return { peer: n.name, operations: [op("create_peer"), ...peerDiff(EMPTY_PEER, n, null)] };
}

/** Create an interface, with its first peers in the same commit. Run `createProblem` first. */
export function interfaceCreateBatch(form: InterfaceForm, caps: Caps, peers: PeerForm[] = []): WireGuardBatch {
  const n = normInterface(form, caps);
  return {
    interface: n.name,
    operations: [op("create_interface"), ...interfaceDiff(EMPTY_INTERFACE, n, false)],
    peers: peers.map((p) => peerCreateGroup(p, caps)),
  };
}

/** Turn the loaded interface into the form. Run `interfaceProblem` first. */
export function interfaceUpdateBatch(original: WireGuardInterface, form: InterfaceForm, caps: Caps): WireGuardBatch {
  const before = normInterface(interfaceForm(original), caps);
  const ops = interfaceDiff(before, normInterface(form, caps), original.mirror_configured);
  return { interface: original.name, operations: ops, peers: [] };
}

export function interfaceDeleteBatch(name: string): WireGuardBatch {
  return { interface: name, operations: [op("delete_interface")], peers: [] };
}

/** Add a peer to an interface. Run `peerProblem` first. */
export function peerCreateBatch(interfaceName: string, form: PeerForm, caps: Caps): WireGuardBatch {
  return { interface: interfaceName, operations: [], peers: [peerCreateGroup(form, caps)] };
}

/** Turn the loaded peer into the form. Run `peerProblem` first. */
export function peerUpdateBatch(interfaceName: string, original: WireGuardPeer, form: PeerForm, caps: Caps): WireGuardBatch {
  const before = normPeer(peerForm(original), caps);
  const ops = peerDiff(before, normPeer(form, caps), original.preshared_key);
  return { interface: interfaceName, operations: [], peers: [{ peer: original.name, operations: ops }] };
}

export function peerDeleteBatch(interfaceName: string, peerName: string): WireGuardBatch {
  return { interface: interfaceName, operations: [], peers: [{ peer: peerName, operations: [op("delete_peer")] }] };
}

/** The peer a generated client config adds on the router. */
export function clientPeerForm(name: string, publicKey: string, address: string): PeerForm {
  return { ...peerForm(null), name, publicKey, allowedIps: address.split(","), persistentKeepalive: CLIENT_KEEPALIVE };
}

// ============================================================================
// .conf import
// ============================================================================

export interface ParsedPeer {
  public_key?: string;
  preshared_key?: string;
  allowed_ips: string[];
  endpoint_address?: string;
  endpoint_hostname?: string;
  endpoint_port?: string;
  persistent_keepalive?: string;
  raw_endpoint?: string;
}

export interface ParsedConfig {
  interface: {
    private_key?: string;
    addresses: string[];
    listen_port?: string;
    mtu?: string;
    fwmark?: string;
    has_dns: boolean;
    /** The hook keys the file has, by their wg-quick names. */
    scripts: string[];
  };
  peers: ParsedPeer[];
  /** What the import does not read: unknown keys and lines without a key (`[Peer] ...` in a peer), other sections, lines above the first section. */
  unknown_entries: string[];
  /** `[Section] Key` of each `wg` key written without a value, or as an AllowedIPs list with an empty entry. */
  empty_keys: string[];
}

/**
 * An endpoint host that looks like an address (only digits and dots, or any `:`) goes to `address`,
 * so the save check names it when the lab would refuse it (`300.1.1.1`); other text to `host-name`.
 */
function setEndpointHost(peer: ParsedPeer, host: string): void {
  if (/^[\d.]+$/.test(host) || host.includes(":")) peer.endpoint_address = host;
  else if (host) peer.endpoint_hostname = host;
}

function splitEndpoint(peer: ParsedPeer, endpoint: string): void {
  // A host in brackets, as `wg` takes it: [::1]:51820 (a missing port is left for the save check).
  if (endpoint.startsWith("[")) {
    const close = endpoint.indexOf("]");
    if (close < 0) return;
    setEndpointHost(peer, endpoint.slice(1, close));
    if (endpoint[close + 1] === ":") peer.endpoint_port = endpoint.slice(close + 2);
    return;
  }
  // Without brackets `wg` splits at the last ":"; a host with no ":" keeps no port.
  const colon = endpoint.lastIndexOf(":");
  if (colon < 0) {
    setEndpointHost(peer, endpoint);
    return;
  }
  const host = endpoint.slice(0, colon);
  // An IPv6 (or link-local fe80::1%eth0) address written without a port would lose its last group
  // to that split. When what is left is no address, it stays whole and the save check names the missing port.
  if (!isIPAddressOrLinkLocal(host) && isIPAddressOrLinkLocal(endpoint)) {
    peer.endpoint_address = endpoint;
    return;
  }
  peer.endpoint_port = endpoint.slice(colon + 1);
  setEndpointHost(peer, host);
}

/** Read an `Endpoint` value into the peer; a repeated line replaces the earlier one. */
function parseEndpoint(peer: ParsedPeer, endpoint: string): void {
  delete peer.endpoint_address;
  delete peer.endpoint_hostname;
  delete peer.endpoint_port;
  splitEndpoint(peer, endpoint);
  // A value with neither a host nor a port to take stays whole as the address, for the save check to refuse.
  const parts: (string | undefined)[] = [peer.endpoint_address, peer.endpoint_hostname, peer.endpoint_port];
  if (!parts.some(Boolean)) peer.endpoint_address = endpoint;
}

/** The wg-quick hook keys, by the lower case this import compares them in. */
const HOOK_KEYS = new Map([["preup", "PreUp"], ["postup", "PostUp"], ["predown", "PreDown"], ["postdown", "PostDown"]]);

/** The keys `wg` itself reads. It removes all whitespace from their lines and refuses one without a value. */
const WG_KEYS = {
  Interface: ["privatekey", "listenport", "fwmark"],
  Peer: ["publickey", "presharedkey", "allowedips", "endpoint", "persistentkeepalive"],
};

/**
 * Read a wg-quick `.conf` file. As in `wg`, a line ends at its first `#`, `[Interface]` and `[Peer]`
 * are compared without whitespace or case, a repeated key replaces the earlier value and a repeated
 * list key adds to it. No line is dropped without a trace: one this import does not read is listed
 * in `unknown_entries` (a section other than those two by its header alone), and a `wg` key without a value (or an AllowedIPs list with an empty entry) in
 * `empty_keys`.
 */
export function parseWireGuardConfig(source: string): ParsedConfig {
  const result: ParsedConfig = {
    interface: { addresses: [], has_dns: false, scripts: [] },
    peers: [],
    unknown_entries: [],
    empty_keys: [],
  };
  // "Other": a section this import does not read. Its header is listed once, its keys are not.
  let section: "Interface" | "Peer" | "Other" | null = null;
  let peer: ParsedPeer | null = null;
  const note = (list: string[], entry: string) => {
    if (!list.includes(entry)) list.push(entry);
  };

  for (const raw of source.split("\n")) {
    // wg-quick keeps the text after a `#` only in the commands of PreUp, PostUp, PreDown and
    // PostDown; this import records that the file has such a line and nothing of its command.
    const line = raw.split("#")[0].trim();
    if (!line) continue;
    if (line.startsWith("[")) {
      const header = line.replace(/\s+/g, "").toLowerCase();
      if (header === "[peer]") {
        peer = { allowed_ips: [] };
        result.peers.push(peer);
        section = "Peer";
      } else if (header === "[interface]") {
        section = "Interface";
      } else {
        section = "Other";
        note(result.unknown_entries, line);
      }
      continue;
    }
    if (section === "Other") continue;
    const eq = line.indexOf("=");
    // The name of the line in a notice: its key, or the whole line when it has none.
    const name = line.slice(0, Math.max(eq, 0)).trim() || line;
    const unknown = section === "Peer" ? `[Peer] ${name}` : name;
    const written = eq < 0 ? "" : line.slice(eq + 1).trim();
    const wgKey = name.replace(/\s+/g, "").toLowerCase();
    if (section === null) {
      note(result.unknown_entries, unknown);
    } else if (WG_KEYS[section].includes(wgKey)) {
      const value = written.replace(/\s+/g, "");
      // `wg` refuses the key without a value, and an AllowedIPs list with an empty entry.
      if (!value || (wgKey === "allowedips" && value.split(",").includes(""))) {
        note(result.empty_keys, `[${section}] ${name}`);
      } else if (section === "Interface") {
        if (wgKey === "privatekey") result.interface.private_key = value;
        else if (wgKey === "listenport") result.interface.listen_port = value;
        else result.interface.fwmark = value;
      } else if (peer) {
        if (wgKey === "publickey") peer.public_key = value;
        else if (wgKey === "presharedkey") peer.preshared_key = value;
        else if (wgKey === "allowedips") peer.allowed_ips.push(...value.split(","));
        else if (wgKey === "persistentkeepalive") peer.persistent_keepalive = value;
        else {
          peer.raw_endpoint = value;
          parseEndpoint(peer, value);
        }
      }
    } else if (section === "Peer" || eq < 0) {
      note(result.unknown_entries, unknown);
    } else {
      // The keys wg-quick reads itself, compared as written. An empty Address or DNS adds nothing
      // and an empty MTU unsets it. (This import lists such a key without `=` instead of reading it.)
      const key = name.toLowerCase();
      const hook = HOOK_KEYS.get(key);
      if (key === "address") result.interface.addresses.push(...written.split(/[,\s]+/).filter(Boolean));
      else if (key === "mtu") result.interface.mtu = written;
      else if (key === "dns") result.interface.has_dns ||= written !== "";
      else if (hook) note(result.interface.scripts, hook);
      else note(result.unknown_entries, unknown);
    }
  }
  return result;
}

/** A peer name suggested for an imported `[Peer]`. */
function suggestedPeerName(peer: ParsedPeer, idx: number): string {
  if (peer.endpoint_hostname) {
    const sanitized = peer.endpoint_hostname
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24);
    if (sanitized) return sanitized;
  }
  return `imported-peer-${idx + 1}`;
}

/** Distinct suggested names for every imported `[Peer]` (a repeat gets `-2`, `-3`, ...). */
export function importPeerNames(parsed: ParsedConfig): string[] {
  const names: string[] = [];
  parsed.peers.forEach((peer, idx) => {
    const base = suggestedPeerName(peer, idx);
    names.push(names.includes(base) ? firstFreeName(`${base}-`, names, 2) : base);
  });
  return names;
}

/** The forms an import creates: the interface and one peer per `[Peer]`. */
export function importForms(
  parsed: ParsedConfig,
  interfaceName: string,
  peerNames: string[],
): { iface: InterfaceForm; peers: PeerForm[] } {
  const iface: InterfaceForm = {
    ...interfaceForm(null),
    name: interfaceName,
    addresses: [...parsed.interface.addresses],
    port: rawText(parsed.interface.listen_port),
    privateKey: rawText(parsed.interface.private_key),
    mtu: rawText(parsed.interface.mtu),
    fwmark: rawText(parsed.interface.fwmark),
  };
  const peers = parsed.peers.map((p, idx) => ({
    ...peerForm(null),
    name: rawText(peerNames[idx]),
    publicKey: rawText(p.public_key),
    allowedIps: [...p.allowed_ips],
    presharedKey: rawText(p.preshared_key),
    address: rawText(p.endpoint_address),
    hostName: rawText(p.endpoint_hostname),
    port: rawText(p.endpoint_port),
    persistentKeepalive: rawText(p.persistent_keepalive),
  }));
  return { iface, peers };
}

/**
 * The save check of an import. The paste step runs it with the names the
 * preview step suggests, so both steps report the same problems.
 */
export function importProblem(
  parsed: ParsedConfig,
  interfaceName: string,
  peerNames: string[],
  caps: Caps,
  interfaces: WireGuardInterface[],
): WireGuardProblem | null {
  if (parsed.empty_keys.length > 0) return problem("importValueMissing", { key: parsed.empty_keys[0] });
  const { iface, peers } = importForms(parsed, interfaceName, peerNames);
  return createProblem(iface, peers, caps, interfaces);
}

// ============================================================================
// Quick setup
// ============================================================================

export interface QuickSetupInput {
  interfaceName: string;
  serverAddress: string;
  listenPort: string;
  publicEndpoint: string;
  createClient: boolean;
  clientName: string;
  clientAddress: string;
}

/** The forms a quick setup creates, once its keys are generated. */
export function quickSetupForms(
  input: QuickSetupInput,
  serverPrivateKey: string,
  clientPublicKey: string | null,
): { iface: InterfaceForm; peers: PeerForm[] } {
  const iface: InterfaceForm = {
    ...interfaceForm(null),
    name: input.interfaceName,
    addresses: input.serverAddress.split(","),
    port: input.listenPort,
    privateKey: serverPrivateKey,
  };
  const peers = input.createClient && clientPublicKey
    ? [clientPeerForm(input.clientName, clientPublicKey, input.clientAddress)]
    : [];
  return { iface, peers };
}

/** What the quick setup shows once the interface is committed. */
export interface QuickSetupResult {
  interfaceName: string;
  interfaceAddress: string;
  port: string;
  serverPublicKey: string;
  clientConfig?: string;
  clientName?: string;
}

/**
 * The summary of a finished quick setup. The listen port is the plain number the save sent, here
 * and in the client config (`clientEndpointPort` does the same for a generated client).
 */
export function quickSetupResult(
  input: QuickSetupInput,
  serverPublicKey: string,
  clientPrivateKey: string | null,
): QuickSetupResult {
  const port = wholeText(input.listenPort);
  return {
    interfaceName: input.interfaceName.trim(),
    interfaceAddress: input.serverAddress.trim(),
    port,
    serverPublicKey,
    ...(clientPrivateKey
      ? {
          clientConfig: clientConfigText({
            privateKey: clientPrivateKey,
            address: input.clientAddress,
            serverPublicKey,
            endpoint: input.publicEndpoint,
            port,
          }),
          clientName: input.clientName.trim(),
        }
      : {}),
  };
}

// ============================================================================
// Save checks
// ============================================================================

export type WireGuardProblemKey =
  | "capabilitiesMissing"
  | "interfaceNameRequired"
  | "interfaceNameFormat"
  | "interfaceExists"
  | DescriptionProblemKey
  | "privateKeyRequired"
  | "privateKeyInvalid"
  | SecretMaskProblem
  | "addressRequired"
  | "addressInvalid"
  | "portRequired"
  | "portRange"
  | "portInUse"
  | "mtuRange"
  | "mtuBelowIpv6Min"
  | "mtuIpv6Address"
  | "fwmarkRange"
  | "ipAdjustMssInvalid"
  | "maxDnsRetryRange"
  | "mirrorWithRedirect"
  | "mirrorSelf"
  | "arpCacheTimeoutRange"
  | "ipv6AdjustMssInvalid"
  | "baseReachableTimeRange"
  | "dadTransmitsRange"
  | "eui64Invalid"
  | "peerRequired"
  | "peerNameRequired"
  | "peerNameSpaces"
  | "peerNameTooLong"
  | "peerExists"
  | "publicKeyRequired"
  | "publicKeyInvalid"
  | "publicKeyDuplicate"
  | "publicKeyIsInterface"
  | "allowedIpsRequired"
  | "allowedIpInvalid"
  | "presharedKeyInvalid"
  | "peerPortRange"
  | "keepaliveRange"
  | "hostNameUnsupported"
  | "endpointAddressInvalid"
  | "hostNameInvalid"
  | "endpointAddressAndHostName"
  | "endpointIncomplete"
  | "lastPeer"
  | "endpointRequired"
  | "serverPortRequired"
  | "serverPortRange"
  | "clientAddressRequired"
  | "clientAddressInvalid"
  | "clientPrivateKeyRequired"
  | "importValueMissing";

export interface WireGuardProblem {
  key: WireGuardProblemKey;
  values?: Record<string, string | number>;
  /** Lists the message names, joined for the locale where it is shown. */
  lists?: { keywords: readonly string[] };
}

function problem(key: WireGuardProblemKey, values?: Record<string, string | number>): WireGuardProblem {
  return values ? { key, values } : { key };
}

/** Base64 of exactly `bytes` bytes, padded (the lab `base64 --decoded-len`). */
export function isWireGuardKey(value: string, bytes: number): boolean {
  const groups = Math.floor(bytes / 3);
  const rest = bytes % 3;
  const c = "[A-Za-z0-9+/]";
  const tail = rest === 1 ? `${c}{2}==` : rest === 2 ? `${c}{3}=` : "";
  return new RegExp(`^(?:${c}{4}){${groups}}${tail}$`).test(value);
}

function keyOk(value: string, caps: WireGuardCapabilities): boolean {
  return isWireGuardKey(value, caps.limits.key_bytes);
}

/** The capability range a numeric leaf is outside of, or null (also for a leaf this device does not have). */
function refusingRange(value: string, caps: WireGuardCapabilities, key: RangeKey): NumberRange | null {
  const range = wireguardRange(caps, key);
  return range && !inRange(value, range) ? range : null;
}

function nameProblem(name: string, existingNames: string[]): WireGuardProblem | null {
  if (!name) return problem("interfaceNameRequired");
  if (!INTERFACE_NAME_RE.test(name)) return problem("interfaceNameFormat");
  if (existingNames.includes(name)) return problem("interfaceExists", { name });
  return null;
}

/** Listen port range, and a port another WireGuard interface already listens on. */
function listenPortProblem(port: string, caps: WireGuardCapabilities, others: WireGuardInterface[]): WireGuardProblem | null {
  const range = refusingRange(port, caps, "port");
  if (range) return problem("portRange", { ...range });
  const owner = port ? others.find((o) => wholeText(o.port) === port) : undefined;
  if (owner) return problem("portInUse", { port, name: owner.name });
  return null;
}

/**
 * The first interface address the save adds that the lab refuses: `interface-address` (1.5),
 * and on 1.4 (`ip-host`) also an IPv6 network address below /127. A stored one is not checked.
 */
function addressProblem(addresses: string[], stored: string[], caps: WireGuardCapabilities): WireGuardProblem | null {
  const ipv6Network = wireguardSupports(caps, "address_ipv6_network");
  for (const value of addresses) {
    if (stored.includes(value)) continue;
    if (!isInterfaceAddress(value) || (!ipv6Network && ipv6NetworkBelowHostRoute(value))) {
      return problem("addressInvalid", { value });
    }
  }
  return null;
}

/** The first client address that is no `ip-prefix`: it becomes the client peer's allowed IPs. */
function clientAddressProblem(value: string): WireGuardProblem | null {
  const bad = textList(value.split(",")).find((v) => !isIPPrefix(v));
  return bad === undefined ? null : problem("clientAddressInvalid", { value: bad });
}

/** The first allowed IP the save adds that is no `ip-prefix` (host bits set, no length). */
function allowedIpsProblem(values: string[], stored: string[], name: string): WireGuardProblem | null {
  const bad = values.find((value) => !stored.includes(value) && !isIPPrefix(value));
  return bad === undefined ? null : problem("allowedIpInvalid", { name, value: bad });
}

/**
 * The first reason the lab would reject this interface save, or null.
 * `interfaces` is every configured WireGuard interface; on create
 * `peerCount` is the number of peers sent in the same batch.
 */
export function interfaceProblem(
  original: WireGuardInterface | null,
  form: InterfaceForm,
  caps: Caps,
  interfaces: WireGuardInterface[],
  peerCount = 0,
): WireGuardProblem | null {
  if (!caps) return problem("capabilitiesMissing");
  const n = normInterface(form, caps);
  const stored = original ? normInterface(interfaceForm(original), caps) : EMPTY_INTERFACE;
  const others = interfaces.filter((i) => i.name !== original?.name);
  if (!original) {
    const named = nameProblem(n.name, others.map((i) => i.name));
    if (named) return named;
  }
  const described = descriptionIssue(n.description, caps.limits.description_max);
  if (described) return problem(described.problem, described.params);
  if (!original && !n.privateKey) return problem("privateKeyRequired");
  // The mask only stands for a key the device already has; otherwise it would be dropped.
  const mask = secretMaskProblem(original?.private_key, n.privateKey);
  if (mask) return problem(mask);
  if (n.privateKey && !isSecretMask(n.privateKey) && !keyOk(n.privateKey, caps)) {
    return problem("privateKeyInvalid", { size: caps.limits.key_bytes });
  }
  const address = addressProblem(n.addresses, stored.addresses, caps);
  if (address) return address;
  if (n.port !== stored.port) {
    const port = listenPortProblem(n.port, caps, others);
    if (port) return port;
  }
  // An MTU the user changed is range-checked; an untouched stored one never blocks a save.
  if (n.mtu !== stored.mtu) {
    const range = refusingRange(n.mtu, caps, "mtu");
    if (range) return problem("mtuRange", { ...range });
  }
  // Both labs: below the IPv6 minimum MTU the interface needs IPv6 off, that
  // is no default link-local and no IPv6 address, SLAAC or EUI-64 prefix.
  const { autoconf, eui64, noDefaultLinkLocal } = n.ipv6;
  if (mtuBelowIpv6Minimum({ mtu: n.mtu, addresses: n.addresses, eui64, autoconf, noDefaultLinkLocal })) {
    // With link-local off, what is left to remove is the IPv6 addressing.
    return problem(noDefaultLinkLocal ? "mtuIpv6Address" : "mtuBelowIpv6Min", { min: IPV6_MIN_MTU });
  }
  if (n.fwmark !== stored.fwmark) {
    const range = refusingRange(n.fwmark, caps, "fwmark");
    if (range) return problem("fwmarkRange", { ...range });
  }
  if (n.mss !== stored.mss) {
    const mss = adjustMssProblem(n.mss, "ipAdjustMssInvalid", caps.ranges.adjust_mss, caps.values.adjust_mss_keywords);
    if (mss) return mss;
  }
  if (n.maxDnsRetry !== stored.maxDnsRetry) {
    const range = refusingRange(n.maxDnsRetry, caps, "max_dns_retry");
    if (range) return problem("maxDnsRetryRange", { ...range });
  }
  if ((n.mirrorIngress || n.mirrorEgress) && n.redirect) return problem("mirrorWithRedirect");
  // Both labs refuse mirroring an interface's traffic back to itself.
  if (n.name && (n.mirrorIngress === n.name || n.mirrorEgress === n.name)) return problem("mirrorSelf", { name: n.name });
  const options = ipOptionsProblem(n, stored, caps);
  if (options) return options;
  if (!original && peerRequiredOnCreate(caps) && peerCount === 0) return problem("peerRequired");
  return null;
}

/** The `ip` and `ipv6` option checks of an interface save. */
function ipOptionsProblem(n: NormInterface, stored: NormInterface, caps: WireGuardCapabilities): WireGuardProblem | null {
  // A value the user changed is range-checked; an untouched stored one never blocks a save.
  if (n.ip.arpCacheTimeout !== stored.ip.arpCacheTimeout) {
    const arp = refusingRange(n.ip.arpCacheTimeout, caps, "arp_cache_timeout");
    if (arp) return problem("arpCacheTimeoutRange", { ...arp });
  }
  const v6 = n.ipv6;
  if (v6.mss !== stored.ipv6.mss) {
    const mss = adjustMssProblem(v6.mss, "ipv6AdjustMssInvalid", caps.ranges.adjust_mss, caps.values.adjust_mss_keywords);
    if (mss) return mss;
  }
  if (v6.baseReachableTime !== stored.ipv6.baseReachableTime) {
    const reachable = refusingRange(v6.baseReachableTime, caps, "base_reachable_time");
    if (reachable) return problem("baseReachableTimeRange", { ...reachable });
  }
  if (v6.dadTransmits !== stored.ipv6.dadTransmits) {
    const dad = refusingRange(v6.dadTransmits, caps, "dup_addr_detect_transmits");
    if (dad) return problem("dadTransmitsRange", { ...dad });
  }
  // 1.4 commits a prefix with interface-id bits that 1.5 refuses, so only an
  // added prefix is checked.
  for (const prefix of v6.eui64) {
    if (!stored.ipv6.eui64.includes(prefix) && !isEui64Prefix(prefix)) return problem("eui64Invalid", { value: prefix });
  }
  return null;
}

/** A configured peer, or one sent earlier in the same batch. */
export interface PeerRef {
  name: string;
  public_key?: string | null;
}

/**
 * The first reason the lab would reject this peer save, or null. `peers` is
 * every peer of the interface (the edited one included). `interfacePublicKey`
 * is the interface's own public key where it is known: both labs reject an
 * enabled peer with the same key.
 */
export function peerProblem(
  original: WireGuardPeer | null,
  form: PeerForm,
  caps: Caps,
  peers: PeerRef[],
  interfacePublicKey?: string | null,
): WireGuardProblem | null {
  if (!caps) return problem("capabilitiesMissing");
  const n = normPeer(form, caps);
  const stored = original ? normPeer(peerForm(original), caps) : EMPTY_PEER;
  const name = original ? original.name : n.name;
  const others = peers.filter((p) => p.name !== original?.name);
  if (!original) {
    if (!n.name) return problem("peerNameRequired");
    if (n.name.includes(" ")) return problem("peerNameSpaces", { name });
    const max = caps.limits.peer_name_max;
    if ([...n.name].length > max) return problem("peerNameTooLong", { name, max });
    if (others.some((p) => p.name === n.name)) return problem("peerExists", { name });
  }
  if (!n.publicKey) return problem("publicKeyRequired", { name });
  if (!keyOk(n.publicKey, caps)) return problem("publicKeyInvalid", { name, size: caps.limits.key_bytes });
  const twin = others.find((p) => text(p.public_key) === n.publicKey);
  if (twin) return problem("publicKeyDuplicate", { name, other: twin.name });
  if (!n.disabled && interfacePublicKey && n.publicKey === text(interfacePublicKey)) {
    return problem("publicKeyIsInterface", { name });
  }
  if (n.allowedIps.length === 0) return problem("allowedIpsRequired", { name });
  const allowed = allowedIpsProblem(n.allowedIps, stored.allowedIps, name);
  if (allowed) return allowed;
  const mask = secretMaskProblem(original?.preshared_key, n.presharedKey);
  if (mask) return problem(mask, { name });
  if (n.presharedKey && !isSecretMask(n.presharedKey) && !keyOk(n.presharedKey, caps)) {
    return problem("presharedKeyInvalid", { name, size: caps.limits.key_bytes });
  }
  const described = descriptionIssue(n.description, caps.limits.description_max);
  if (described) return problem(described.problem, { ...described.params, name });
  const port = refusingRange(n.port, caps, "peer_port");
  if (port) return problem("peerPortRange", { name, ...port });
  const keepalive = refusingRange(n.persistentKeepalive, caps, "persistent_keepalive");
  if (keepalive) return problem("keepaliveRange", { name, ...keepalive });
  // A host name on a device without `peer host-name` (an import) would be dropped.
  if (text(form.hostName) && !hostNameSupported(caps)) return problem("hostNameUnsupported", { name });
  // `ip-address` or `ipv6-link-local` (fe80::1%eth0) on both labs.
  if (n.address && n.address !== stored.address && !isIPAddressOrLinkLocal(n.address)) {
    return problem("endpointAddressInvalid", { name, value: n.address });
  }
  // 1.5 `host-name` is `fqdn`; a stored one never blocks.
  if (n.hostName && n.hostName !== stored.hostName && !isFqdn(n.hostName)) {
    return problem("hostNameInvalid", { name, value: n.hostName });
  }
  if (n.address && n.hostName) return problem("endpointAddressAndHostName", { name });
  // An endpoint is a host (address or host-name) and a port, set or cleared together.
  if (Boolean(n.port) !== Boolean(n.address || n.hostName)) return problem("endpointIncomplete", { name });
  return null;
}

/**
 * An interface create with its first peers: the interface, then each peer
 * against the ones before it. `interfacePublicKey` is known when the screen
 * generated the interface keypair.
 */
export function createProblem(
  form: InterfaceForm,
  peers: PeerForm[],
  caps: Caps,
  interfaces: WireGuardInterface[],
  interfacePublicKey?: string | null,
): WireGuardProblem | null {
  const iface = interfaceProblem(null, form, caps, interfaces, peers.length);
  if (iface) return iface;
  const sent: PeerRef[] = [];
  for (const p of peers) {
    const issue = peerProblem(null, p, caps, sent, interfacePublicKey);
    if (issue) return issue;
    sent.push({ name: text(p.name), public_key: text(p.publicKey) });
  }
  return null;
}

/** 1.4 cannot commit an interface without peers, so its last peer stays. */
export function peerDeleteProblem(iface: WireGuardInterface, caps: Caps): WireGuardProblem | null {
  return peerRequiredOnCreate(caps) && iface.peers.length <= 1 ? problem("lastPeer", { name: iface.name }) : null;
}

export interface ClientConfigInput {
  name: string;
  /** The client's own key; it goes into the `.conf`, never to the router. */
  privateKey: string;
  publicKey: string;
  address: string;
  endpoint: string;
  /** The endpoint port the client dials; typed only when the interface has no `port`. */
  endpointPort: string;
}

/** The listen port the client config names: the interface's, else the one typed. */
export function clientEndpointPort(iface: WireGuardInterface, input: ClientConfigInput): string {
  return wholeText(iface.port) || wholeText(input.endpointPort);
}

/**
 * Checks for a generated client: the config fields, then the peer it adds.
 * `serverPublicKey` is the interface's own public key.
 */
export function clientConfigProblem(
  iface: WireGuardInterface,
  input: ClientConfigInput,
  caps: Caps,
  serverPublicKey: string | null,
): WireGuardProblem | null {
  if (!caps) return problem("capabilitiesMissing");
  if (!text(input.endpoint)) return problem("endpointRequired");
  if (!text(iface.port)) {
    const port = wholeText(input.endpointPort);
    if (!port) return problem("serverPortRequired");
    const range = refusingRange(port, caps, "port");
    if (range) return problem("serverPortRange", { ...range });
  }
  if (!text(input.address)) return problem("clientAddressRequired");
  // The dialog fills both keys from one generated keypair.
  if (!text(input.privateKey)) return problem("clientPrivateKeyRequired");
  const address = clientAddressProblem(input.address);
  if (address) return address;
  return peerProblem(null, clientPeerForm(input.name, input.publicKey, input.address), caps, iface.peers, serverPublicKey);
}

/** What a client `.conf` names: its own key and address, and how to reach the router. */
export interface ClientConfigParts {
  privateKey: string;
  address: string;
  /** Comma-separated DNS servers; omitted when blank. */
  dns?: string;
  serverPublicKey: string;
  endpoint: string;
  port: string;
}

/** `host:port`; an IPv6 address goes in brackets, so its last group is not read as the port. */
function endpointText(host: string, port: string): string {
  const h = text(host);
  const bracketed = h.includes(":") && !h.startsWith("[") ? `[${h}]` : h;
  return `${bracketed}:${text(port)}`;
}

/** The wg-quick `.conf` for a generated client (all traffic through the tunnel). */
export function clientConfigText(parts: ClientConfigParts): string {
  const lines = ["[Interface]", `PrivateKey = ${text(parts.privateKey)}`, `Address = ${text(parts.address)}`];
  if (text(parts.dns)) lines.push(`DNS = ${text(parts.dns)}`);
  lines.push(
    "",
    "[Peer]",
    `PublicKey = ${text(parts.serverPublicKey)}`,
    `Endpoint = ${endpointText(parts.endpoint, parts.port)}`,
    "AllowedIPs = 0.0.0.0/0, ::/0",
    `PersistentKeepalive = ${CLIENT_KEEPALIVE}`,
  );
  return lines.join("\n");
}

const numberToIpv4 = (n: number): string => [24, 16, 8, 0].map((shift) => Math.floor(n / 2 ** shift) % 256).join(".");

/**
 * The first free host /32 inside the interface's first IPv4 address prefix: not the network or
 * broadcast address (a /31 or /32 has none to spare), no interface address and no peer `/32`
 * allowed IP. Blank when the interface has no IPv4 address or its prefix has no free host.
 */
export function nextClientAddress(iface: WireGuardInterface | null): string {
  const first = iface?.addresses.find(isIPv4WithLength)?.split("/");
  if (!iface || !first) return "";
  const length = Number(first[1]);
  if (length >= 31) return "";
  const size = 2 ** (32 - length);
  const network = ipv4ToNumber(first[0]) - (ipv4ToNumber(first[0]) % size);
  const used = new Set<number>();
  for (const address of iface.addresses) {
    const [ip] = address.split("/");
    if (isIPv4Address(ip)) used.add(ipv4ToNumber(ip));
  }
  for (const p of iface.peers) {
    for (const allowed of p.allowed_ips) {
      const [ip, len] = allowed.split("/");
      if (len === "32" && isIPv4Address(ip)) used.add(ipv4ToNumber(ip));
    }
  }
  const host = firstFreeNumber(used, network + 1, { min: network + 1, max: network + size - 2 });
  return host === null ? "" : `${numberToIpv4(host)}/32`;
}

/** The wizard's server step. */
export function quickSetupServerProblem(
  input: QuickSetupInput,
  caps: Caps,
  interfaces: WireGuardInterface[],
): WireGuardProblem | null {
  if (!caps) return problem("capabilitiesMissing");
  const named = nameProblem(text(input.interfaceName), interfaces.map((i) => i.name));
  if (named) return named;
  if (!text(input.serverAddress)) return problem("addressRequired");
  const address = addressProblem(textList(input.serverAddress.split(",")), [], caps);
  if (address) return address;
  const port = wholeText(input.listenPort);
  if (!port) return problem("portRequired");
  const portIssue = listenPortProblem(port, caps, interfaces);
  if (portIssue) return portIssue;
  if (input.createClient && !text(input.publicEndpoint)) return problem("endpointRequired");
  return null;
}

/** The wizard's client step (its key is generated at the end). */
export function quickSetupClientProblem(input: QuickSetupInput, caps: Caps): WireGuardProblem | null {
  if (!input.createClient) return null;
  if (!caps) return problem("capabilitiesMissing");
  const name = text(input.clientName);
  if (!name) return problem("peerNameRequired");
  if (name.includes(" ")) return problem("peerNameSpaces", { name });
  const max = caps.limits.peer_name_max;
  if ([...name].length > max) return problem("peerNameTooLong", { name, max });
  if (!text(input.clientAddress)) return problem("clientAddressRequired");
  return clientAddressProblem(input.clientAddress);
}
