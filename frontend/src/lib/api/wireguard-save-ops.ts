/**
 * Batch ops and save checks for the WireGuard screen: the interface and peer
 * dialogs, the client-config dialog, the .conf import and the quick setup.
 *
 * A create diffs the form against nothing, an edit against the loaded record.
 * A changed leaf is set (a set replaces it), a cleared leaf is deleted, an
 * untouched leaf emits nothing. `multi:` leaves (interface address, peer
 * allowed-ips) are diffed by value. The save check and the emit read every
 * value through the same normalizer (trim, mask rule).
 *
 * Lab rules the screen keeps (VyOS 1.4 and 1.5):
 * - `private-key`, peer `public-key` and peer `allowed-ips` are required, so
 *   their deletes (`delete_interface_private_key`, `delete_peer_public_key`,
 *   `delete_all_peer_allowed_ips`) are never emitted: a new key is set over
 *   the old one, and an emptied allowed-ips list is a save problem.
 * - On 1.4 an interface needs a peer in the same commit as its creation, and
 *   its last peer cannot be deleted (`peer_required_on_create`).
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
import { inRange, type NumberRange } from "../validators/number-range";

/** Placeholder the API returns instead of a stored secret. */
export const MASKED_SECRET = "***";

/** Adjust-MSS Select items besides the capability keywords. */
export const MSS_NONE = "__none__";
export const MSS_CUSTOM = "__custom__";

/** Keepalive the generated client peers get (inside every lab range). */
export const CLIENT_KEEPALIVE = "25";

// Lab node.def for ``interfaces wireguard``: ``--regex 'wg[0-9]+'``.
const INTERFACE_NAME_RE = /^wg[0-9]+$/;

type Caps = WireGuardCapabilities | null | undefined;
type RangeKey = keyof WireGuardCapabilities["ranges"];

export function hostNameSupported(caps: Caps): boolean {
  return caps?.features?.peer_host_name?.supported === true;
}

export function maxDnsRetrySupported(caps: Caps): boolean {
  return caps?.features?.max_dns_retry?.supported === true;
}

export function peerRequiredOnCreate(caps: Caps): boolean {
  return caps?.features?.peer_required_on_create?.supported === true;
}

/** The lab range of a numeric leaf, from capabilities (none until they load). */
export function wireguardRange(caps: Caps, key: RangeKey): NumberRange | undefined {
  return caps?.ranges?.[key];
}

/** First `wgN` no configured interface uses. */
export function nextInterfaceName(existingNames: string[]): string {
  let n = 0;
  while (existingNames.includes(`wg${n}`)) n += 1;
  return `wg${n}`;
}

// ============================================================================
// Forms (what the dialogs edit)
// ============================================================================

export interface InterfaceForm {
  name: string;
  description: string;
  /** Comma-separated `address` values. */
  addresses: string;
  port: string;
  /** The loaded mask, a new key, or blank. */
  privateKey: string;
  mtu: string;
  fwmark: string;
  perClientThread: boolean;
  /** MSS_NONE, MSS_CUSTOM or a `values.adjust_mss` keyword. */
  mssMode: string;
  mssCustom: string;
  maxDnsRetry: string;
  disabled: boolean;
}

export interface PeerForm {
  name: string;
  publicKey: string;
  /** Comma-separated `allowed-ips` values. */
  allowedIps: string;
  /** The loaded mask, a new key, or blank. */
  presharedKey: string;
  address: string;
  port: string;
  persistentKeepalive: string;
  description: string;
  disabled: boolean;
  hostName: string;
}

const s = (value: string | null | undefined): string => value ?? "";

/** Select mode and custom text of a stored `ip adjust-mss` value. */
export function mssMode(value: string | null | undefined, caps: Caps): { mode: string; custom: string } {
  const v = s(value);
  if (!v) return { mode: MSS_NONE, custom: "" };
  if ((caps?.values?.adjust_mss ?? []).includes(v)) return { mode: v, custom: "" };
  return { mode: MSS_CUSTOM, custom: v };
}

/** The interface dialog's starting form: the loaded interface, or a new one. */
export function interfaceForm(existing: WireGuardInterface | null, caps: Caps, existingNames: string[] = []): InterfaceForm {
  const mss = mssMode(existing?.mss_clamping, caps);
  return {
    name: existing ? existing.name : nextInterfaceName(existingNames),
    description: s(existing?.description),
    addresses: (existing?.addresses ?? []).join(", "),
    port: s(existing?.port),
    privateKey: s(existing?.private_key),
    mtu: s(existing?.mtu),
    fwmark: s(existing?.fwmark),
    perClientThread: existing?.per_client_thread ?? false,
    mssMode: mss.mode,
    mssCustom: mss.custom,
    maxDnsRetry: s(existing?.max_dns_retry),
    disabled: existing?.disabled ?? false,
  };
}

/** The peer dialog's starting form: the loaded peer, or a new one. */
export function peerForm(existing: WireGuardPeer | null): PeerForm {
  return {
    name: s(existing?.name),
    publicKey: s(existing?.public_key),
    allowedIps: (existing?.allowed_ips ?? []).join(", "),
    presharedKey: s(existing?.preshared_key),
    address: s(existing?.address),
    port: s(existing?.port),
    persistentKeepalive: s(existing?.persistent_keepalive),
    description: s(existing?.description),
    disabled: existing?.disabled ?? false,
    hostName: s(existing?.host_name),
  };
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** Comma-separated text to a trimmed, non-empty, de-duplicated list. */
function list(value: string): string[] {
  const out: string[] = [];
  for (const part of value.split(",")) {
    const v = part.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

interface NormInterface {
  name: string;
  description: string;
  addresses: string[];
  port: string;
  privateKey: string;
  mtu: string;
  fwmark: string;
  perClientThread: boolean;
  mssMode: string;
  mss: string;
  maxDnsRetry: string;
  disabled: boolean;
}

function normInterface(f: InterfaceForm, caps: Caps): NormInterface {
  const mss = f.mssMode === MSS_NONE ? "" : f.mssMode === MSS_CUSTOM ? text(f.mssCustom) : f.mssMode;
  return {
    name: text(f.name),
    description: text(f.description),
    addresses: list(f.addresses),
    port: text(f.port),
    privateKey: text(f.privateKey),
    mtu: text(f.mtu),
    fwmark: text(f.fwmark),
    perClientThread: f.perClientThread,
    mssMode: f.mssMode,
    mss,
    // A 1.5-only leaf the device lacks is never read or sent.
    maxDnsRetry: maxDnsRetrySupported(caps) ? text(f.maxDnsRetry) : "",
    disabled: f.disabled,
  };
}

const EMPTY_INTERFACE: NormInterface = {
  name: "",
  description: "",
  addresses: [],
  port: "",
  privateKey: "",
  mtu: "",
  fwmark: "",
  perClientThread: false,
  mssMode: MSS_NONE,
  mss: "",
  maxDnsRetry: "",
  disabled: false,
};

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
    allowedIps: list(f.allowedIps),
    presharedKey: text(f.presharedKey),
    address: text(f.address),
    port: text(f.port),
    persistentKeepalive: text(f.persistentKeepalive),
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

/** One op; `value` is the one extra argument (none for a name-only op). */
function op(name: string, value?: string): WireGuardBatchOperation {
  return value === undefined ? { op: name } : { op: name, value };
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(ops: Ops, setOp: string, deleteOp: string, before: string, after: string): void {
  if (before === after) return;
  ops.push(after ? op(setOp, after) : op(deleteOp));
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: Ops, setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before !== after) ops.push(op(after ? setOp : deleteOp));
}

/** `multi:` leaf diffed by value through keyed Maps: removed values deleted, added ones set. */
function multi(ops: Ops, setOp: string, deleteOp: string, before: string[], after: string[]): void {
  const kept = new Map(after.map((v) => [v, true]));
  const stored = new Map(before.map((v) => [v, true]));
  for (const v of before) if (!kept.has(v)) ops.push(op(deleteOp, v));
  for (const v of after) if (!stored.has(v)) ops.push(op(setOp, v));
}

/**
 * Required secret (interface private-key): blank or the mask keeps the stored
 * key, new text replaces it. The leaf is never deleted.
 */
function requiredSecret(ops: Ops, setOp: string, typed: string): void {
  if (typed && typed !== MASKED_SECRET) ops.push(op(setOp, typed));
}

/**
 * Optional secret (peer preshared-key): the unchanged mask keeps it, a cleared
 * field deletes it, new text sets it.
 */
function optionalSecret(ops: Ops, setOp: string, deleteOp: string, stored: boolean, typed: string): void {
  if (stored && typed === MASKED_SECRET) return;
  if (!typed) {
    if (stored) ops.push(op(deleteOp));
    return;
  }
  ops.push(op(setOp, typed));
}

function interfaceDiff(before: NormInterface, after: NormInterface): Ops {
  const ops: Ops = [];
  leaf(ops, "set_interface_description", "delete_interface_description", before.description, after.description);
  multi(ops, "set_interface_address", "delete_interface_address", before.addresses, after.addresses);
  leaf(ops, "set_interface_port", "delete_interface_port", before.port, after.port);
  requiredSecret(ops, "set_interface_private_key", after.privateKey);
  leaf(ops, "set_interface_mtu", "delete_interface_mtu", before.mtu, after.mtu);
  leaf(ops, "set_interface_fwmark", "delete_interface_fwmark", before.fwmark, after.fwmark);
  leaf(ops, "set_interface_mss_clamping", "delete_interface_mss_clamping", before.mss, after.mss);
  leaf(ops, "set_interface_max_dns_retry", "delete_interface_max_dns_retry", before.maxDnsRetry, after.maxDnsRetry);
  flag(ops, "set_interface_per_client_thread", "delete_interface_per_client_thread",
    before.perClientThread, after.perClientThread);
  flag(ops, "set_interface_disable", "delete_interface_disable", before.disabled, after.disabled);
  return ops;
}

function peerDiff(before: NormPeer, after: NormPeer, storedPsk: boolean): Ops {
  const ops: Ops = [];
  // A set replaces the stored key; the required leaf is never deleted.
  if (after.publicKey && after.publicKey !== before.publicKey) ops.push(op("set_peer_public_key", after.publicKey));
  multi(ops, "set_peer_allowed_ips", "delete_peer_allowed_ips", before.allowedIps, after.allowedIps);
  optionalSecret(ops, "set_peer_preshared_key", "delete_peer_preshared_key", storedPsk, after.presharedKey);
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
  return { peer: n.name, operations: [op("create_peer"), ...peerDiff(EMPTY_PEER, n, false)] };
}

/** Create an interface, with its first peers in the same commit. Run `createProblem` first. */
export function interfaceCreateBatch(form: InterfaceForm, caps: Caps, peers: PeerForm[] = []): WireGuardBatch {
  const n = normInterface(form, caps);
  return {
    interface: n.name,
    operations: [op("create_interface"), ...interfaceDiff(EMPTY_INTERFACE, n)],
    peers: peers.map((p) => peerCreateGroup(p, caps)),
  };
}

/** Turn the loaded interface into the form. Run `interfaceProblem` first. */
export function interfaceUpdateBatch(original: WireGuardInterface, form: InterfaceForm, caps: Caps): WireGuardBatch {
  const before = normInterface(interfaceForm(original, caps), caps);
  return { interface: original.name, operations: interfaceDiff(before, normInterface(form, caps)), peers: [] };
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
  const ops = peerDiff(before, normPeer(form, caps), original.preshared_key === MASKED_SECRET);
  return { interface: interfaceName, operations: [], peers: [{ peer: original.name, operations: ops }] };
}

export function peerDeleteBatch(interfaceName: string, peerName: string): WireGuardBatch {
  return { interface: interfaceName, operations: [], peers: [{ peer: peerName, operations: [op("delete_peer")] }] };
}

/** The peer a generated client config adds on the router. */
export function clientPeerForm(name: string, publicKey: string, address: string): PeerForm {
  return { ...peerForm(null), name, publicKey, allowedIps: address, persistentKeepalive: CLIENT_KEEPALIVE };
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
    has_scripts: boolean;
    unknown_keys: string[];
  };
  peers: ParsedPeer[];
}

function setEndpointHost(peer: ParsedPeer, host: string): void {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) peer.endpoint_address = host;
  else if (host) peer.endpoint_hostname = host;
}

function parseEndpoint(peer: ParsedPeer, endpoint: string): void {
  // IPv6 literal: [::1]:51820 (a missing port is left for the save check).
  if (endpoint.startsWith("[")) {
    const close = endpoint.indexOf("]");
    if (close < 0) return;
    peer.endpoint_address = endpoint.slice(1, close);
    if (endpoint[close + 1] === ":") peer.endpoint_port = endpoint.slice(close + 2);
    return;
  }
  // host:port or IPv4:port, split at the last ":"; a bare host keeps no port.
  const colon = endpoint.lastIndexOf(":");
  if (colon < 0) {
    setEndpointHost(peer, endpoint);
    return;
  }
  peer.endpoint_port = endpoint.slice(colon + 1);
  setEndpointHost(peer, endpoint.slice(0, colon));
}

/** Read a wg-quick `.conf` file. */
export function parseWireGuardConfig(source: string): ParsedConfig {
  const result: ParsedConfig = {
    interface: { addresses: [], has_dns: false, has_scripts: false, unknown_keys: [] },
    peers: [],
  };
  let section: "Interface" | "Peer" | null = null;
  let peer: ParsedPeer | null = null;

  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (/^\[Interface\]/i.test(line)) {
      section = "Interface";
      peer = null;
      continue;
    }
    if (/^\[Peer\]/i.test(line)) {
      if (peer) result.peers.push(peer);
      peer = { allowed_ips: [] };
      section = "Peer";
      continue;
    }
    if (line.startsWith("[")) {
      section = null;
      continue;
    }
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line.slice(eq + 1).trim();
    const values = () => value.split(",").map((v) => v.trim()).filter(Boolean);

    if (section === "Interface") {
      if (key === "privatekey") result.interface.private_key = value;
      else if (key === "address") result.interface.addresses.push(...values());
      else if (key === "listenport") result.interface.listen_port = value;
      else if (key === "mtu") result.interface.mtu = value;
      else if (key === "fwmark") result.interface.fwmark = value;
      else if (key === "dns") result.interface.has_dns = true;
      else if (["postup", "postdown", "preup", "predown"].includes(key)) result.interface.has_scripts = true;
      else result.interface.unknown_keys.push(line.slice(0, eq).trim());
    } else if (section === "Peer" && peer) {
      if (key === "publickey") peer.public_key = value;
      else if (key === "presharedkey") peer.preshared_key = value;
      else if (key === "allowedips") peer.allowed_ips.push(...values());
      else if (key === "endpoint") {
        peer.raw_endpoint = value;
        parseEndpoint(peer, value);
      } else if (key === "persistentkeepalive") peer.persistent_keepalive = value;
    }
  }
  if (peer) result.peers.push(peer);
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
    let name = base;
    for (let n = 2; names.includes(name); n += 1) name = `${base}-${n}`;
    names.push(name);
  });
  return names;
}

/** The forms an import creates: the interface and one peer per `[Peer]`. */
export function importForms(
  parsed: ParsedConfig,
  interfaceName: string,
  peerNames: string[],
  caps: Caps,
): { iface: InterfaceForm; peers: PeerForm[] } {
  const iface: InterfaceForm = {
    ...interfaceForm(null, caps),
    name: interfaceName,
    addresses: parsed.interface.addresses.join(", "),
    port: s(parsed.interface.listen_port),
    privateKey: s(parsed.interface.private_key),
    mtu: s(parsed.interface.mtu),
    fwmark: s(parsed.interface.fwmark),
  };
  const peers = parsed.peers.map((p, idx) => ({
    ...peerForm(null),
    name: s(peerNames[idx]),
    publicKey: s(p.public_key),
    allowedIps: p.allowed_ips.join(", "),
    presharedKey: s(p.preshared_key),
    address: s(p.endpoint_address),
    hostName: s(p.endpoint_hostname),
    port: s(p.endpoint_port),
    persistentKeepalive: s(p.persistent_keepalive),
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
  const { iface, peers } = importForms(parsed, interfaceName, peerNames, caps);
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
  caps: Caps,
): { iface: InterfaceForm; peers: PeerForm[] } {
  const iface: InterfaceForm = {
    ...interfaceForm(null, caps),
    name: input.interfaceName,
    addresses: input.serverAddress,
    port: input.listenPort,
    privateKey: serverPrivateKey,
  };
  const peers = input.createClient && clientPublicKey
    ? [clientPeerForm(input.clientName, clientPublicKey, input.clientAddress)]
    : [];
  return { iface, peers };
}

// ============================================================================
// Save checks
// ============================================================================

export type WireGuardProblemKey =
  | "interfaceNameRequired"
  | "interfaceNameFormat"
  | "interfaceExists"
  | "descriptionTooLong"
  | "descriptionNewline"
  | "privateKeyRequired"
  | "privateKeyInvalid"
  | "privateKeyMask"
  | "addressRequired"
  | "portRequired"
  | "portRange"
  | "portInUse"
  | "mtuRange"
  | "mtuBelowIpv6Min"
  | "mtuIpv6Address"
  | "fwmarkRange"
  | "mssCustomRequired"
  | "mssRange"
  | "maxDnsRetryRange"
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
  | "presharedKeyMask"
  | "presharedKeyInvalid"
  | "peerDescriptionTooLong"
  | "peerDescriptionNewline"
  | "peerPortRange"
  | "keepaliveRange"
  | "hostNameUnsupported"
  | "endpointAddressAndHostName"
  | "endpointIncomplete"
  | "lastPeer"
  | "endpointRequired"
  | "serverPortRequired"
  | "clientAddressRequired"
  | "clientPrivateKeyRequired"
  | "clientKeyRequired";

export interface WireGuardProblem {
  key: WireGuardProblemKey;
  values?: Record<string, string | number>;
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

/** A key is checked once capabilities give the lab size. */
function keyOk(value: string, caps: Caps): boolean {
  const bytes = caps?.limits?.key_bytes;
  return bytes === undefined || isWireGuardKey(value, bytes);
}

/** A numeric leaf outside its capability range (unchecked until they load). */
function outOfRange(value: string, caps: Caps, key: RangeKey): NumberRange | null {
  const range = wireguardRange(caps, key);
  return value && range && !inRange(value, range) ? range : null;
}

/** Description `.{0,N}`: code points, one line. */
function descriptionProblem(
  value: string,
  caps: Caps,
  tooLong: WireGuardProblemKey,
  newline: WireGuardProblemKey,
  name?: string,
): WireGuardProblem | null {
  const max = caps?.limits?.description_max;
  const named: Record<string, string | number> = name === undefined ? {} : { name };
  if (max !== undefined && [...value].length > max) return problem(tooLong, { ...named, max });
  if (value.includes("\n")) return problem(newline, name === undefined ? undefined : named);
  return null;
}

function nameProblem(name: string, existingNames: string[]): WireGuardProblem | null {
  if (!name) return problem("interfaceNameRequired");
  if (!INTERFACE_NAME_RE.test(name)) return problem("interfaceNameFormat");
  if (existingNames.includes(name)) return problem("interfaceExists", { name });
  return null;
}

/** Listen port range, and a port another WireGuard interface already listens on. */
function listenPortProblem(port: string, caps: Caps, others: WireGuardInterface[]): WireGuardProblem | null {
  const range = outOfRange(port, caps, "port");
  if (range) return problem("portRange", { ...range });
  const owner = port ? others.find((o) => text(o.port) === port) : undefined;
  if (owner) return problem("portInUse", { port, name: owner.name });
  return null;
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
  const n = normInterface(form, caps);
  const stored = original ? normInterface(interfaceForm(original, caps), caps) : EMPTY_INTERFACE;
  const others = interfaces.filter((i) => i.name !== original?.name);
  if (!original) {
    const named = nameProblem(n.name, others.map((i) => i.name));
    if (named) return named;
  }
  const description = descriptionProblem(n.description, caps, "descriptionTooLong", "descriptionNewline");
  if (description) return description;
  if (!original && !n.privateKey) return problem("privateKeyRequired");
  // The mask only stands for a key the device already has; otherwise it would be dropped.
  if (n.privateKey === MASKED_SECRET && original?.private_key !== MASKED_SECRET) return problem("privateKeyMask");
  if (n.privateKey && n.privateKey !== MASKED_SECRET && !keyOk(n.privateKey, caps)) {
    return problem("privateKeyInvalid", { size: caps?.limits?.key_bytes ?? "" });
  }
  if (n.port !== stored.port) {
    const port = listenPortProblem(n.port, caps, others);
    if (port) return port;
  }
  // An MTU the user changed is checked; an untouched stored one never blocks a save.
  const ipv6Min = caps?.limits?.ipv6_min_mtu;
  if (n.mtu !== stored.mtu) {
    const range = outOfRange(n.mtu, caps, "mtu");
    if (range) return problem("mtuRange", { ...range });
    if (n.mtu && ipv6Min !== undefined && Number(n.mtu) < ipv6Min) return problem("mtuBelowIpv6Min", { min: ipv6Min });
  }
  const addedIpv6 = n.addresses.some((a) => a.includes(":") && !stored.addresses.includes(a));
  if (n.mtu && ipv6Min !== undefined && Number(n.mtu) < ipv6Min && addedIpv6) {
    return problem("mtuIpv6Address", { min: ipv6Min });
  }
  if (n.fwmark !== stored.fwmark) {
    const range = outOfRange(n.fwmark, caps, "fwmark");
    if (range) return problem("fwmarkRange", { ...range });
  }
  if (n.mssMode === MSS_CUSTOM && !n.mss) return problem("mssCustomRequired");
  if (n.mss !== stored.mss && n.mssMode === MSS_CUSTOM) {
    const range = wireguardRange(caps, "adjust_mss");
    if (range && !inRange(n.mss, range)) return problem("mssRange", { ...range });
  }
  if (n.maxDnsRetry !== stored.maxDnsRetry) {
    const range = outOfRange(n.maxDnsRetry, caps, "max_dns_retry");
    if (range) return problem("maxDnsRetryRange", { ...range });
  }
  if (!original && peerRequiredOnCreate(caps) && peerCount === 0) return problem("peerRequired");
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
  const n = normPeer(form, caps);
  const name = original ? original.name : n.name;
  const others = peers.filter((p) => p.name !== original?.name);
  if (!original) {
    if (!n.name) return problem("peerNameRequired");
    if (n.name.includes(" ")) return problem("peerNameSpaces", { name });
    const max = caps?.limits?.peer_name_max;
    if (max !== undefined && [...n.name].length > max) return problem("peerNameTooLong", { name, max });
    if (others.some((p) => p.name === n.name)) return problem("peerExists", { name });
  }
  if (!n.publicKey) return problem("publicKeyRequired", { name });
  if (!keyOk(n.publicKey, caps)) return problem("publicKeyInvalid", { name, size: caps?.limits?.key_bytes ?? "" });
  const twin = others.find((p) => text(p.public_key) === n.publicKey);
  if (twin) return problem("publicKeyDuplicate", { name, other: twin.name });
  if (!n.disabled && interfacePublicKey && n.publicKey === text(interfacePublicKey)) {
    return problem("publicKeyIsInterface", { name });
  }
  if (n.allowedIps.length === 0) return problem("allowedIpsRequired", { name });
  const storedPsk = original?.preshared_key === MASKED_SECRET;
  if (n.presharedKey === MASKED_SECRET && !storedPsk) return problem("presharedKeyMask", { name });
  if (n.presharedKey && n.presharedKey !== MASKED_SECRET && !keyOk(n.presharedKey, caps)) {
    return problem("presharedKeyInvalid", { name, size: caps?.limits?.key_bytes ?? "" });
  }
  const description = descriptionProblem(n.description, caps, "peerDescriptionTooLong", "peerDescriptionNewline", name);
  if (description) return description;
  const port = outOfRange(n.port, caps, "peer_port");
  if (port) return problem("peerPortRange", { name, ...port });
  const keepalive = outOfRange(n.persistentKeepalive, caps, "persistent_keepalive");
  if (keepalive) return problem("keepaliveRange", { name, ...keepalive });
  // A host name on a device without `peer host-name` (an import) would be dropped.
  if (text(form.hostName) && !hostNameSupported(caps)) return problem("hostNameUnsupported", { name });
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
  return text(iface.port) || text(input.endpointPort);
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
  if (!text(input.endpoint)) return problem("endpointRequired");
  if (!text(iface.port)) {
    const port = text(input.endpointPort);
    if (!port) return problem("serverPortRequired");
    const range = outOfRange(port, caps, "port");
    if (range) return problem("portRange", { ...range });
  }
  if (!text(input.address)) return problem("clientAddressRequired");
  // The dialog fills both keys from one generated keypair.
  if (!text(input.privateKey)) return problem("clientPrivateKeyRequired");
  if (!text(input.publicKey)) return problem("clientKeyRequired");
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

/** `host:port`; a bare IPv6 literal gets the brackets wg-quick needs. */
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

/**
 * The next free /32 after the interface's first IPv4 address: no peer's
 * allowed-ips and no interface address uses it. Blank when none is left.
 */
export function nextClientAddress(iface: WireGuardInterface | null): string {
  const match = iface?.addresses[0]?.match(/^(\d+\.\d+\.\d+\.)(\d+)(\/\d+)?$/);
  if (!iface || !match) return "";
  const used = new Set<string>();
  for (const address of iface.addresses) used.add(address.split("/")[0]);
  for (const p of iface.peers) for (const ip of p.allowed_ips) used.add(ip.split("/")[0]);
  for (let host = parseInt(match[2], 10) + 1; host <= 254; host += 1) {
    if (!used.has(`${match[1]}${host}`)) return `${match[1]}${host}/32`;
  }
  return "";
}

/** The wizard's server step. */
export function quickSetupServerProblem(
  input: QuickSetupInput,
  caps: Caps,
  interfaces: WireGuardInterface[],
): WireGuardProblem | null {
  const named = nameProblem(text(input.interfaceName), interfaces.map((i) => i.name));
  if (named) return named;
  if (!text(input.serverAddress)) return problem("addressRequired");
  const port = text(input.listenPort);
  if (!port) return problem("portRequired");
  const portIssue = listenPortProblem(port, caps, interfaces);
  if (portIssue) return portIssue;
  if (input.createClient && !text(input.publicEndpoint)) return problem("endpointRequired");
  if (!input.createClient && peerRequiredOnCreate(caps)) return problem("peerRequired");
  return null;
}

/** The wizard's client step (its key is generated at the end). */
export function quickSetupClientProblem(input: QuickSetupInput, caps: Caps): WireGuardProblem | null {
  if (!input.createClient) return null;
  const name = text(input.clientName);
  if (!name) return problem("peerNameRequired");
  if (name.includes(" ")) return problem("peerNameSpaces", { name });
  const max = caps?.limits?.peer_name_max;
  if (max !== undefined && [...name].length > max) return problem("peerNameTooLong", { name, max });
  if (!text(input.clientAddress)) return problem("clientAddressRequired");
  return null;
}
