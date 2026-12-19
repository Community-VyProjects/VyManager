/**
 * Batch ops for the IPsec screen. Every dialog diffs its draft against the
 * loaded config: a changed leaf is set, a cleared leaf is deleted, and an
 * untouched leaf emits nothing. Each save is one batch. The save checks and
 * the emit read every value through the same normalizers.
 *
 * The batch item is the object's name (IKE / ESP group, peer, connection,
 * pool, profile, PSK, PPK) or the RADIUS server address. Values that name a
 * row inside the object are packed `<row>|<value>` (proposal and tunnel
 * numbers, local users); a delete names the row alone. Global settings use
 * `SETTINGS_ITEM` and carry a single-value leaf in the op's own `item_name`.
 */
import type {
  AuthPPK,
  AuthPSK,
  BatchOperation,
  ESPGroup,
  IKEGroup,
  IPSecConfigResponse,
  IPSecLog,
  IPSecOptions,
  IPSecProfile,
  IPSecProposal,
  RAConnection,
  RADhcp,
  RAPool,
  RARadius,
  RARadiusServer,
  SiteToSitePeer,
} from "./ipsec";
import { decimalInRange, type NumberRange } from "../validators/number-range";
import { rangeIssue, saveIssue, type SaveIssue } from "../save-issue";
import { isIPAddress, isIPAddressOrFqdn, isIPPrefix } from "../validators/ip-address";
import { ipv4ToNumber, isIPv4Address } from "../validators/ipv4-address";
import { ipv6Groups } from "../validators/ipv6-address";
import { utf8Length } from "../validators/utf8-length";

/** Request item of the global settings batch; each op names its leaf value in `item_name`. */
export const SETTINGS_ITEM = "_settings";

/** What the config response returns for a stored secret. */
export const MASKED_SECRET = "***";

/** Authentication modes the screen branches on. */
export const IPSEC_PSK = "pre-shared-secret";
export const IPSEC_X509 = "x509";
export const IPSEC_RSA = "rsa";

/** Remote-access `authentication server-mode` when the leaf is unset (lab default). */
export const RA_DEFAULT_SERVER_MODE = IPSEC_X509;

/** The two remote-access `pool` keywords that are not pool names. */
const RA_POOL_DHCP = "dhcp";
const RA_POOL_RADIUS = "radius";

/** The client mode a RADIUS pool needs. */
const RA_CLIENT_EAP_RADIUS = "eap-radius";

/** The client modes that read the connection's `authentication x509` CA and certificate. */
const RA_CLIENT_X509_MODES = ["x509", "eap-tls"];

/** The IKE key exchange the 1.5-only leaves (any `authentication ppk`, childless) and every remote-access connection need. */
const IKEV2 = "ikev2";

/** The ESP group mode that refuses tunnel prefixes and a protocol without a fixed peer and local address. */
const ESP_TRANSPORT = "transport";

/** The peer names and local addresses that are not fixed. */
const UNFIXED_ADDRESS = ["any", "0.0.0.0"];

// ============================================================================
// Lab ranges (val_help) the capabilities do not carry
// ============================================================================

export const IPSEC_RANGES = {
  /** ike-group lifetime. */
  ikeLifetime: { min: 0, max: 86400 },
  /** esp-group lifetime. */
  espLifetime: { min: 30, max: 86400 },
  /** ike-group dead-peer-detection interval and timeout. */
  dpdInterval: { min: 2, max: 86400 },
  dpdTimeout: { min: 2, max: 86400 },
  /** esp-group life-bytes and life-packets (wider than u32: see `bigRangeIssue`). */
  lifeBytes: { min: 1024, max: 26843545600000 },
  lifePackets: { min: 1000, max: 26843545600000 },
  /** ike-group and esp-group proposal numbers. */
  proposal: { min: 1, max: 65535 },
  /** site-to-site peer tunnel numbers (u32). */
  tunnel: { min: 0, max: 4294967295 },
  /** peer and connection replay-window. */
  replayWindow: { min: 0, max: 2040 },
  /** remote-access connection timeout. */
  raTimeout: { min: 0, max: 86400 },
  /** tunnel local/remote port, connection local port, RADIUS server port. */
  port: { min: 1, max: 65535 },
  /** tunnel priority. */
  tunnelPriority: { min: 1, max: 100 },
  /** remote-access radius timeout. */
  radiusTimeout: { min: 1, max: 240 },
  /** options retransmission (attempts, base is a decimal, timeout). */
  retransmissionAttempts: { min: 1, max: 65535 },
  retransmissionBase: { min: 1, max: 5 },
  retransmissionTimeout: { min: 1, max: 1000 },
} as const satisfies Record<string, NumberRange>;

// ============================================================================
// Lab formats of the free-text leaves (the same on 1.4 and 1.5)
// ============================================================================

/** peer and connection description: `.{0,255}`, counted in UTF-8 bytes. */
export const DESCRIPTION_MAX = 255;
/** site-to-site peer name: `[-_a-zA-Z0-9|@]+` (verify also refuses `.` and `:`). */
const PEER_NAME = /^[-_a-zA-Z0-9|@]+$/;
/** remote-access connection and profile name: `[a-zA-Z][0-9a-zA-Z_-]+`. */
const CONNECTION_NAME = /^[a-zA-Z][0-9a-zA-Z_-]+$/;
/** remote-access eap-id: `[[:ascii:]]{1,64}`. */
const EAP_ID = /^[\x00-\x7f]{1,64}$/;
/** RADIUS server key: `[[:ascii:]]{1,128}`. */
export const RADIUS_KEY_MAX = 128;
const RADIUS_KEY = /^[\x00-\x7f]{1,128}$/;
/** Lab verify: at most two name-servers per remote-access pool. */
const POOL_NAME_SERVER_MAX = 2;
/** The `any` keyword the local-address and remote-address leaves take. */
const ANY = "any";

// ============================================================================
// Normalizers and emit helpers
// ============================================================================

/** Text leaf as both the save checks and the emit read it. */
export function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** Secret as both the save checks and the emit read it: never trimmed; a blank one counts as not typed. */
function secret(value: string | null | undefined): string {
  const v = value ?? "";
  return v.trim() ? v : "";
}

/** Trimmed, non-empty, de-duplicated list in input order. */
function list(values: (string | null | undefined)[] | null | undefined): string[] {
  const out: string[] = [];
  for (const value of values ?? []) {
    const v = text(value);
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string | null | undefined,
  after: string | null | undefined,
): void {
  const b = text(before);
  const a = text(after);
  if (a === b) return;
  ops.push(a ? { op: setOp, value: a } : { op: deleteOp });
}

/** A required leaf without a delete op: set when filled and changed (the save check refuses blank). */
function required(ops: BatchOperation[], setOp: string, before: string | null | undefined, after: string): void {
  const a = text(after);
  if (a && a !== text(before)) ops.push({ op: setOp, value: a });
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: BatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before === after) return;
  ops.push({ op: after ? setOp : deleteOp });
}

/** `multi:` leaf: delete each removed value and set each added one. */
function multi(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string[] | null | undefined,
  after: string[],
): void {
  const b = list(before);
  const a = list(after);
  for (const v of b) {
    if (!a.includes(v)) ops.push({ op: deleteOp, value: v });
  }
  for (const v of a) {
    if (!b.includes(v)) ops.push({ op: setOp, value: v });
  }
}

/** A typed secret: set when typed, a blank one keeps the stored secret (a lab-required secret). */
function requiredSecret(ops: BatchOperation[], setOp: string, draft: string): void {
  const typed = secret(draft);
  if (typed) ops.push({ op: setOp, value: typed });
}

/** Optional secret loaded as the mask: the untouched mask skips, a cleared field deletes, new text sets. */
function optionalSecret(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  stored: string | null | undefined,
  draft: string,
): void {
  if (stored && draft === MASKED_SECRET) return;
  const typed = secret(draft);
  if (typed) ops.push({ op: setOp, value: typed });
  else if (stored) ops.push({ op: deleteOp });
}

/** A typed secret equal to the mask while nothing is stored would never be sent. */
function typedMask(stored: string | null | undefined, draft: string): boolean {
  return !stored && draft === MASKED_SECRET;
}

/**
 * A leaf value the save adds or changes. Format checks read only these: a stored value a newer
 * check would refuse must not block an unrelated edit.
 */
function changedValue(before: string | null | undefined, after: string | null | undefined): string | null {
  const a = text(after);
  return a && a !== text(before) ? a : null;
}

/** The trimmed entries of a `multi:` leaf the save adds (not stored before). */
function addedValues(before: string[] | null | undefined, after: string[]): string[] {
  const stored = list(before);
  return list(after).filter((value) => !stored.includes(value));
}

/** First trimmed value that appears twice, or null. */
function firstDuplicate(values: string[]): string | null {
  return values.find((value, index) => values.indexOf(value) !== index) ?? null;
}

/** A filled value outside a range wider than u32 (life-bytes, life-packets), as a keyed issue. */
function bigRangeIssue<K extends string>(problem: K, value: string, range: NumberRange): SaveIssue<K> | null {
  const v = text(value);
  if (!v) return null;
  if (/^\d{1,14}$/.test(v) && Number(v) >= range.min && Number(v) <= range.max) return null;
  return saveIssue(problem, { min: range.min, max: range.max });
}

/** The next row number not used by a row on screen nor by a stored row (`min` when there is none). */
export function nextFreeNumber(onScreen: string[], stored: string[], min: number): string {
  const used = new Set([...onScreen, ...stored].map((n) => Number(text(n))).filter((n) => Number.isFinite(n)));
  let next = min;
  for (const n of used) if (n >= next) next = n + 1;
  return String(next);
}

/**
 * Ops of an object that existed: the `create_*` op of the item goes first when the save changes
 * anything (as the screen always sent it), and an untouched save sends nothing.
 */
function objectOps(createOp: BatchOperation, current: unknown, inner: BatchOperation[]): BatchOperation[] {
  if (current && inner.length === 0) return [];
  return [createOp, ...inner];
}

// ============================================================================
// Proposals (IKE and ESP groups)
// ============================================================================

export interface IPSecProposalRow {
  number: string;
  encryption: string;
  hash: string;
  dh_group: string;
  prf: string;
  esn: string;
}

type ProposalField = "encryption" | "hash" | "dh_group" | "prf" | "esn";

/** The op names of one proposal field. */
interface ProposalFieldOps {
  field: ProposalField;
  set: string;
  remove: string;
}

const IKE_PROPOSAL_OPS: ProposalFieldOps[] = [
  { field: "encryption", set: "set_ike_group_proposal_encryption", remove: "delete_ike_group_proposal_encryption" },
  { field: "hash", set: "set_ike_group_proposal_hash", remove: "delete_ike_group_proposal_hash" },
  { field: "dh_group", set: "set_ike_group_proposal_dh_group", remove: "delete_ike_group_proposal_dh_group" },
  { field: "prf", set: "set_ike_group_proposal_prf", remove: "delete_ike_group_proposal_prf" },
  { field: "esn", set: "set_ike_group_proposal_esn", remove: "delete_ike_group_proposal_esn" },
];

const ESP_PROPOSAL_OPS: ProposalFieldOps[] = [
  { field: "encryption", set: "set_esp_group_proposal_encryption", remove: "delete_esp_group_proposal_encryption" },
  { field: "hash", set: "set_esp_group_proposal_hash", remove: "delete_esp_group_proposal_hash" },
  { field: "esn", set: "set_esp_group_proposal_esn", remove: "delete_esp_group_proposal_esn" },
];

/** A proposal row loaded from the config. */
export function proposalRow(proposal: IPSecProposal): IPSecProposalRow {
  return {
    number: proposal.number,
    encryption: proposal.encryption || "",
    hash: proposal.hash || "",
    dh_group: proposal.dh_group || "",
    prf: proposal.prf || "",
    esn: proposal.esn || "",
  };
}

/**
 * The rows a save sends: every stored number (kept even when emptied) and every new row with data.
 * A new row is numbered when added, so one added and never filled is dropped here.
 */
function sentRows<T extends { number: string }>(rows: T[], stored: string[], filled: (row: T) => boolean): T[] {
  const was = new Set(stored.map(text));
  return rows.filter((row) => was.has(text(row.number)) || filled(row));
}

/**
 * Proposals keyed by number: a removed one is deleted, a new one is created with its fields, and a
 * kept one diffs each field (`<number>|<value>` sets, `<number>` deletes).
 */
function proposalOps(
  ops: BatchOperation[],
  createOp: string,
  deleteOp: string,
  fields: ProposalFieldOps[],
  before: IPSecProposal[] | null | undefined,
  after: IPSecProposalRow[],
): void {
  const was = new Map((before ?? []).map((p) => [text(p.number), p]));
  const sent = sentRows(after, [...was.keys()], proposalFilled);
  const now = new Map(sent.map((row) => [text(row.number), row]));
  for (const number of was.keys()) {
    if (!now.has(number)) ops.push({ op: deleteOp, value: number });
  }
  for (const [number, row] of now) {
    const prev = was.get(number);
    if (!prev) ops.push({ op: createOp, value: number });
    for (const { field, set, remove } of fields) {
      const a = text(row[field]);
      const b = text(prev?.[field]);
      if (a === b) continue;
      ops.push(a ? { op: set, value: `${number}|${a}` } : { op: remove, value: number });
    }
  }
}

export type ProposalProblem = "proposalRange";

/** A proposal row with a value in any field. */
function proposalFilled(row: IPSecProposalRow): boolean {
  return [row.encryption, row.hash, row.dh_group, row.prf, row.esn].some((v) => !!text(v));
}

/** Row numbers are assigned, not typed: only one past the lab range is refused. */
function proposalProblem(rows: IPSecProposalRow[], stored: IPSecProposal[] | null | undefined): SaveIssue<ProposalProblem> | null {
  for (const row of sentRows(rows, (stored ?? []).map((p) => p.number), proposalFilled)) {
    const bad = rangeIssue("proposalRange", row.number, IPSEC_RANGES.proposal, { number: text(row.number) });
    if (bad) return bad;
  }
  return null;
}

/** What a group check reads from the objects that use the group. */
export interface GroupUsers {
  peers: SiteToSitePeer[];
  connections: RAConnection[];
}

/** IKE group name -> its key exchange, as the peer and connection checks read it. */
export function ikeKeyExchanges(groups: IKEGroup[]): Record<string, string> {
  return Object.fromEntries(groups.map((group) => [text(group.name), text(group.key_exchange)]));
}

/** ESP group name -> its mode, as the peer check reads it. */
export function espModes(groups: ESPGroup[]): Record<string, string> {
  return Object.fromEntries(groups.map((group) => [text(group.name), text(group.mode)]));
}

// ============================================================================
// IKE groups
// ============================================================================

export interface IKEGroupDraft {
  name: string;
  key_exchange: string;
  lifetime: string;
  mode: string;
  close_action: string;
  dpd_action: string;
  dpd_interval: string;
  dpd_timeout: string;
  disable_mobike: boolean;
  ikev2_reauth: boolean;
  proposals: IPSecProposalRow[];
}

export type IKEGroupProblem =
  | "nameRequired"
  | "nameExists"
  | "lifetimeRange"
  | "dpdIntervalRange"
  | "dpdTimeoutRange"
  | "ikev2InUse"
  | ProposalProblem;

/** The peer has an `authentication ppk` node: a PPK id or `required`. */
function peerHasPpk(auth: { ppk_id?: string | null; ppk_required?: boolean } | null | undefined): boolean {
  return !!text(auth?.ppk_id) || !!auth?.ppk_required;
}

/**
 * The first object that needs the IKE group at `ikev2` (lab verify): every remote-access
 * connection, and a site-to-site peer with any `authentication ppk` (id or `required`) or `childless` (1.5).
 */
function ikev2User(name: string, users: GroupUsers): string | null {
  return users.connections.find((c) => text(c.ike_group) === name)?.name
    ?? users.peers.find((p) => text(p.ike_group) === name
      && (peerHasPpk(p.authentication) || !!text(p.childless)))?.name
    ?? null;
}

/**
 * `configured` is every IKE group name; Add rejects them. `users` are the peers and connections:
 * a group one of them needs at `ikev2` cannot move off it.
 */
export function ikeGroupProblem(
  current: IKEGroup | null,
  draft: IKEGroupDraft,
  configured: string[],
  users: GroupUsers,
): SaveIssue<IKEGroupProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("nameRequired");
  if (!current && configured.includes(name)) return saveIssue("nameExists", { name });
  if (current && text(current.key_exchange) === IKEV2 && text(draft.key_exchange) !== IKEV2) {
    const user = ikev2User(name, users);
    if (user) return saveIssue("ikev2InUse", { name, user });
  }
  return rangeIssue("lifetimeRange", draft.lifetime, IPSEC_RANGES.ikeLifetime)
    ?? rangeIssue("dpdIntervalRange", draft.dpd_interval, IPSEC_RANGES.dpdInterval)
    ?? rangeIssue("dpdTimeoutRange", draft.dpd_timeout, IPSEC_RANGES.dpdTimeout)
    ?? proposalProblem(draft.proposals, current?.proposals);
}

/**
 * The IKE `mode` control shows unless key-exchange is ikev2; a stored mode always shows, so it can be cleared.
 * A mode picked while the control was shown and then hidden is not sent.
 */
export function ikeModeShown(current: IKEGroup | null, draft: Pick<IKEGroupDraft, "key_exchange">): boolean {
  return text(draft.key_exchange) !== IKEV2 || !!text(current?.mode);
}

/** Ops for one IKE group; `current` null creates it. The item is the group name. */
export function ikeGroupOps(current: IKEGroup | null, draft: IKEGroupDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_ike_group_key_exchange", "delete_ike_group_key_exchange", current?.key_exchange, draft.key_exchange);
  leaf(ops, "set_ike_group_lifetime", "delete_ike_group_lifetime", current?.lifetime, draft.lifetime);
  leaf(ops, "set_ike_group_mode", "delete_ike_group_mode", current?.mode, ikeModeShown(current, draft) ? draft.mode : "");
  leaf(ops, "set_ike_group_close_action", "delete_ike_group_close_action", current?.close_action, draft.close_action);
  leaf(ops, "set_ike_group_dpd_action", "delete_ike_group_dpd_action", current?.dpd_action, draft.dpd_action);
  leaf(ops, "set_ike_group_dpd_interval", "delete_ike_group_dpd_interval", current?.dpd_interval, draft.dpd_interval);
  leaf(ops, "set_ike_group_dpd_timeout", "delete_ike_group_dpd_timeout", current?.dpd_timeout, draft.dpd_timeout);
  flag(ops, "set_ike_group_disable_mobike", "delete_ike_group_disable_mobike", !!current?.disable_mobike,
    draft.disable_mobike);
  flag(ops, "set_ike_group_ikev2_reauth", "delete_ike_group_ikev2_reauth", !!current?.ikev2_reauth, draft.ikev2_reauth);
  proposalOps(ops, "create_ike_group_proposal", "delete_ike_group_proposal", IKE_PROPOSAL_OPS, current?.proposals,
    draft.proposals);
  return objectOps({ op: "create_ike_group" }, current, ops);
}

// ============================================================================
// ESP groups
// ============================================================================

export interface ESPGroupDraft {
  name: string;
  lifetime: string;
  mode: string;
  pfs: string;
  compression: boolean;
  disable_rekey: boolean;
  life_bytes: string;
  life_packets: string;
  proposals: IPSecProposalRow[];
}

export type ESPGroupProblem =
  | "nameRequired"
  | "nameExists"
  | "lifetimeRange"
  | "lifeBytesRange"
  | "lifePacketsRange"
  | "transportInUse"
  | ProposalProblem;

/** `peers` are the configured site-to-site peers: a group their tunnels cannot run in transport mode stays. */
export function espGroupProblem(
  current: ESPGroup | null,
  draft: ESPGroupDraft,
  configured: string[],
  peers: SiteToSitePeer[],
): SaveIssue<ESPGroupProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("nameRequired");
  if (!current && configured.includes(name)) return saveIssue("nameExists", { name });
  if (current && text(current.mode) !== ESP_TRANSPORT && text(draft.mode) === ESP_TRANSPORT) {
    for (const peer of peers) {
      const tunnel = peer.tunnels.find((t) => (text(t.esp_group) || text(peer.default_esp_group)) === name
        && transportRefuses(peer.name, peer.local_address, t.local_prefix, t.remote_prefix, t.protocol));
      if (tunnel) return saveIssue("transportInUse", { name, user: peer.name, number: text(tunnel.number) });
    }
  }
  return rangeIssue("lifetimeRange", draft.lifetime, IPSEC_RANGES.espLifetime)
    ?? bigRangeIssue("lifeBytesRange", draft.life_bytes, IPSEC_RANGES.lifeBytes)
    ?? bigRangeIssue("lifePacketsRange", draft.life_packets, IPSEC_RANGES.lifePackets)
    ?? proposalProblem(draft.proposals, current?.proposals);
}

/**
 * Lab verify, ESP transport mode: a tunnel takes no local or remote prefix, and a protocol only
 * with a fixed peer: neither the peer name nor its local address may be unset, `any` or `0.0.0.0`.
 */
function transportRefuses(
  peerName: string | null | undefined,
  localAddress: string | null | undefined,
  localPrefixes: string[] | null | undefined,
  remotePrefixes: string[] | null | undefined,
  protocol: string | null | undefined,
): "prefix" | "protocol" | null {
  if (list(localPrefixes).length > 0 || list(remotePrefixes).length > 0) return "prefix";
  const local = text(localAddress);
  if (text(protocol) && (UNFIXED_ADDRESS.includes(text(peerName)) || !local || UNFIXED_ADDRESS.includes(local))) {
    return "protocol";
  }
  return null;
}

/** Ops for one ESP group; `current` null creates it. The item is the group name. */
export function espGroupOps(current: ESPGroup | null, draft: ESPGroupDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_esp_group_lifetime", "delete_esp_group_lifetime", current?.lifetime, draft.lifetime);
  leaf(ops, "set_esp_group_mode", "delete_esp_group_mode", current?.mode, draft.mode);
  leaf(ops, "set_esp_group_pfs", "delete_esp_group_pfs", current?.pfs, draft.pfs);
  leaf(ops, "set_esp_group_life_bytes", "delete_esp_group_life_bytes", current?.life_bytes, draft.life_bytes);
  leaf(ops, "set_esp_group_life_packets", "delete_esp_group_life_packets", current?.life_packets, draft.life_packets);
  flag(ops, "set_esp_group_compression", "delete_esp_group_compression", !!current?.compression, draft.compression);
  flag(ops, "set_esp_group_disable_rekey", "delete_esp_group_disable_rekey", !!current?.disable_rekey,
    draft.disable_rekey);
  proposalOps(ops, "create_esp_group_proposal", "delete_esp_group_proposal", ESP_PROPOSAL_OPS, current?.proposals,
    draft.proposals);
  return objectOps({ op: "create_esp_group" }, current, ops);
}

// ============================================================================
// Site-to-site peers
// ============================================================================

export interface S2STunnelRow {
  number: string;
  esp_group: string;
  local_prefixes: string[];
  remote_prefixes: string[];
  protocol: string;
  disabled: boolean;
  local_port: string;
  remote_port: string;
  priority: string;
}

export interface S2SPeerDraft {
  name: string;
  description: string;
  ike_group: string;
  default_esp_group: string;
  local_address: string;
  remote_addresses: string[];
  connection_type: string;
  dhcp_interface: string;
  force_udp_encapsulation: boolean;
  disabled: boolean;
  ikev2_reauth: string;
  replay_window: string;
  virtual_addresses: string[];
  unique: string;
  childless: string;
  auth_mode: string;
  local_id: string;
  remote_id: string;
  use_x509_id: boolean;
  ppk_id: string;
  ppk_required: boolean;
  ca_certificates: string[];
  certificate: string;
  /** Optional, loaded as the mask when stored. */
  x509_passphrase: string;
  rsa_local_key: string;
  rsa_remote_key: string;
  /** Optional, loaded as the mask when stored. */
  rsa_passphrase: string;
  tunnels: S2STunnelRow[];
  vti_bind: string;
  vti_esp_group: string;
  vti_local_prefixes: string[];
  vti_remote_prefixes: string[];
}

/** A tunnel row loaded from the config. */
function tunnelRow(tunnel: SiteToSitePeer["tunnels"][number]): S2STunnelRow {
  return {
    number: tunnel.number,
    esp_group: tunnel.esp_group || "",
    local_prefixes: tunnel.local_prefix || [],
    remote_prefixes: tunnel.remote_prefix || [],
    protocol: tunnel.protocol || "",
    disabled: !!tunnel.disabled,
    local_port: tunnel.local_port || "",
    remote_port: tunnel.remote_port || "",
    priority: tunnel.priority || "",
  };
}

/** A new, empty tunnel row. */
export function emptyTunnelRow(number: string): S2STunnelRow {
  return {
    number,
    esp_group: "",
    local_prefixes: [],
    remote_prefixes: [],
    protocol: "",
    disabled: false,
    local_port: "",
    remote_port: "",
    priority: "",
  };
}

/** The peer draft a dialog starts from: the stored peer, or Add's defaults. */
export function s2sPeerDraft(peer: SiteToSitePeer | null): S2SPeerDraft {
  const auth = peer?.authentication;
  const vti = peer?.vti;
  return {
    name: peer?.name || "",
    description: peer?.description || "",
    ike_group: peer?.ike_group || "",
    default_esp_group: peer?.default_esp_group || "",
    local_address: peer?.local_address || "",
    remote_addresses: peer?.remote_address || [],
    connection_type: peer?.connection_type || "",
    dhcp_interface: peer?.dhcp_interface || "",
    force_udp_encapsulation: !!peer?.force_udp_encapsulation,
    disabled: !!peer?.disabled,
    ikev2_reauth: peer?.ikev2_reauth || "",
    replay_window: peer?.replay_window || "",
    virtual_addresses: peer?.virtual_address || [],
    unique: peer?.unique || "",
    childless: peer?.childless || "",
    auth_mode: peer ? auth?.mode || "" : IPSEC_PSK,
    local_id: auth?.local_id || "",
    remote_id: auth?.remote_id || "",
    use_x509_id: !!auth?.use_x509_id,
    ppk_id: auth?.ppk_id || "",
    ppk_required: !!auth?.ppk_required,
    ca_certificates: auth?.x509?.ca_certificate || [],
    certificate: auth?.x509?.certificate || "",
    x509_passphrase: auth?.x509?.passphrase || "",
    rsa_local_key: auth?.rsa?.local_key || "",
    rsa_remote_key: auth?.rsa?.remote_key || "",
    rsa_passphrase: auth?.rsa?.passphrase || "",
    tunnels: (peer?.tunnels || []).map(tunnelRow),
    vti_bind: vti?.bind || "",
    vti_esp_group: vti?.esp_group || "",
    vti_local_prefixes: vti?.traffic_selector?.local_prefix || [],
    vti_remote_prefixes: vti?.traffic_selector?.remote_prefix || [],
  };
}

export type S2SPeerProblem =
  | "nameRequired"
  | "nameExists"
  | "nameInvalid"
  | "descriptionTooLong"
  | "ikeGroupRequired"
  | "ikev2Required"
  | "remoteAddressInvalid"
  | "localAddressInvalid"
  | "localAddressRequired"
  | "vtiSingleLocal"
  | "virtualAddressInvalid"
  | "replayWindowRange"
  | "authModeRequired"
  | "caRequired"
  | "certificateRequired"
  | "localKeyRequired"
  | "remoteKeyRequired"
  | "passphraseIsMask"
  | "tunnelOrVtiRequired"
  | "tunnelRange"
  | "tunnelEspGroupRequired"
  | "tunnelTransportPrefix"
  | "tunnelTransportProtocol"
  | "tunnelLocalPortRange"
  | "tunnelRemotePortRange"
  | "tunnelPriorityRange"
  | "prefixInvalid";

/** A tunnel row with a value in any field. */
function tunnelFilled(row: S2STunnelRow): boolean {
  return row.disabled || list(row.local_prefixes).length > 0 || list(row.remote_prefixes).length > 0
    || [row.esp_group, row.protocol, row.local_port, row.remote_port, row.priority].some((v) => !!text(v));
}

/** The rows the save sends: stored ones (kept even when emptied) and new ones with data. */
function tunnelRows(current: SiteToSitePeer | null, draft: S2SPeerDraft): S2STunnelRow[] {
  return sentRows(draft.tunnels, (current?.tunnels ?? []).map((tunnel) => tunnel.number), tunnelFilled);
}

/** What a peer check reads from the rest of the config. */
export interface S2SPeerContext {
  /** Every configured peer name; Add rejects them. */
  peers: string[];
  /** IKE group name -> key exchange (see `ikeKeyExchanges`). */
  ikeKeyExchange: Record<string, string>;
  /** ESP group name -> mode (see `espModes`). */
  espMode: Record<string, string>;
}

/** Format checks read only the values the save adds or changes (see `changedValue`). */
export function s2sPeerProblem(
  current: SiteToSitePeer | null,
  draft: S2SPeerDraft,
  context: S2SPeerContext,
): SaveIssue<S2SPeerProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("nameRequired");
  if (!current && context.peers.includes(name)) return saveIssue("nameExists", { name });
  if (!current && !PEER_NAME.test(name)) return saveIssue("nameInvalid", { name });
  const description = changedValue(current?.description, draft.description);
  if (description && utf8Length(description) > DESCRIPTION_MAX) {
    return saveIssue("descriptionTooLong", { max: DESCRIPTION_MAX });
  }
  // Lab verify: a peer needs an IKE group and an authentication mode.
  const ikeGroup = text(draft.ike_group);
  if (!ikeGroup) return saveIssue("ikeGroupRequired");
  // Lab verify (1.5): any PPK node (an id or `required`) or `childless` needs the group's key exchange set to ikev2.
  if ((peerHasPpk(draft) || text(draft.childless)) && context.ikeKeyExchange[ikeGroup] !== IKEV2) {
    return saveIssue("ikev2Required", { name: ikeGroup });
  }
  const remote = addedValues(current?.remote_address, draft.remote_addresses)
    .find((value) => value !== ANY && !isIPAddressOrFqdn(value));
  if (remote) return saveIssue("remoteAddressInvalid", { value: remote });
  const local = changedValue(current?.local_address, draft.local_address);
  if (local && local !== ANY && !isIPAddress(local)) return saveIssue("localAddressInvalid", { value: local });
  // Lab verify: a local address or a DHCP interface, and only one of them beside a VTI.
  if (!text(draft.local_address) && !text(draft.dhcp_interface)) return saveIssue("localAddressRequired");
  if (text(draft.vti_bind) && text(draft.local_address) && text(draft.dhcp_interface)) {
    return saveIssue("vtiSingleLocal");
  }
  const virtual = addedValues(current?.virtual_address, draft.virtual_addresses).find((value) => !isIPAddress(value));
  if (virtual) return saveIssue("virtualAddressInvalid", { value: virtual });
  const replay = rangeIssue("replayWindowRange", draft.replay_window, IPSEC_RANGES.replayWindow);
  if (replay) return replay;

  const mode = text(draft.auth_mode);
  if (!mode) return saveIssue("authModeRequired");
  const auth = current?.authentication;
  if (mode === IPSEC_X509) {
    // Lab verify: x509 needs a CA and a certificate.
    if (list(draft.ca_certificates).length === 0) return saveIssue("caRequired");
    if (!text(draft.certificate)) return saveIssue("certificateRequired");
    if (typedMask(auth?.x509?.passphrase, draft.x509_passphrase)) return saveIssue("passphraseIsMask");
  } else if (mode === IPSEC_RSA) {
    // Lab verify: rsa needs both keys.
    if (!text(draft.rsa_local_key)) return saveIssue("localKeyRequired");
    if (!text(draft.rsa_remote_key)) return saveIssue("remoteKeyRequired");
    if (typedMask(auth?.rsa?.passphrase, draft.rsa_passphrase)) return saveIssue("passphraseIsMask");
  }

  const counted = tunnelRows(current, draft);
  // Lab verify: a peer needs a tunnel or a VTI.
  if (counted.length === 0 && !text(draft.vti_bind)) return saveIssue("tunnelOrVtiRequired");
  for (const row of counted) {
    const number = text(row.number);
    const bad = rangeIssue("tunnelRange", number, IPSEC_RANGES.tunnel, { number });
    if (bad) return bad;
  }
  const storedTunnels = new Map((current?.tunnels ?? []).map((tunnel) => [text(tunnel.number), tunnel]));
  for (const row of counted) {
    const number = text(row.number);
    // Lab verify: each tunnel needs its own ESP group or the peer's default one.
    const espGroup = text(row.esp_group) || text(draft.default_esp_group);
    if (!espGroup) return saveIssue("tunnelEspGroupRequired", { number });
    if (context.espMode[espGroup] === ESP_TRANSPORT) {
      const refused = transportRefuses(name, draft.local_address, row.local_prefixes, row.remote_prefixes,
        row.protocol);
      if (refused === "prefix") return saveIssue("tunnelTransportPrefix", { number, name: espGroup });
      if (refused === "protocol") return saveIssue("tunnelTransportProtocol", { number, name: espGroup });
    }
    const ranged = rangeIssue("tunnelLocalPortRange", row.local_port, IPSEC_RANGES.port, { number })
      ?? rangeIssue("tunnelRemotePortRange", row.remote_port, IPSEC_RANGES.port, { number })
      ?? rangeIssue("tunnelPriorityRange", row.priority, IPSEC_RANGES.tunnelPriority, { number });
    if (ranged) return ranged;
    const stored = storedTunnels.get(number);
    const prefix = [
      ...addedValues(stored?.local_prefix, row.local_prefixes),
      ...addedValues(stored?.remote_prefix, row.remote_prefixes),
    ].find((value) => !isIPPrefix(value));
    if (prefix) return saveIssue("prefixInvalid", { value: prefix });
  }
  const selector = current?.vti?.traffic_selector;
  const vtiPrefix = [
    ...addedValues(selector?.local_prefix, draft.vti_local_prefixes),
    ...addedValues(selector?.remote_prefix, draft.vti_remote_prefixes),
  ].find((value) => !isIPPrefix(value));
  if (text(draft.vti_bind) && vtiPrefix) return saveIssue("prefixInvalid", { value: vtiPrefix });
  return null;
}

/** A tunnel `multi:` list: values `<tunnel>|<prefix>`. */
function tunnelMulti(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  number: string,
  before: string[] | null | undefined,
  after: string[],
): void {
  const inner: BatchOperation[] = [];
  multi(inner, setOp, deleteOp, before, after);
  for (const { op, value } of inner) ops.push({ op, value: `${number}|${value}` });
}

/** A tunnel single-value leaf: `<tunnel>|<value>` sets, `<tunnel>` deletes. */
function tunnelLeaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  number: string,
  before: string | null | undefined,
  after: string,
): void {
  const b = text(before);
  const a = text(after);
  if (a === b) return;
  ops.push(a ? { op: setOp, value: `${number}|${a}` } : { op: deleteOp, value: number });
}

/**
 * Ops for one peer; `current` null creates it. The item is the peer name. A mode switch drops the
 * other modes' stored leaves in the same batch; clearing the VTI bind drops the VTI leaves.
 */
export function s2sPeerOps(current: SiteToSitePeer | null, draft: S2SPeerDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_s2s_peer_description", "delete_s2s_peer_description", current?.description, draft.description);
  required(ops, "set_s2s_peer_ike_group", current?.ike_group, draft.ike_group);
  leaf(ops, "set_s2s_peer_default_esp_group", "delete_s2s_peer_default_esp_group",
    current?.default_esp_group, draft.default_esp_group);
  leaf(ops, "set_s2s_peer_local_address", "delete_s2s_peer_local_address", current?.local_address, draft.local_address);
  multi(ops, "set_s2s_peer_remote_address", "delete_s2s_peer_remote_address", current?.remote_address,
    draft.remote_addresses);
  leaf(ops, "set_s2s_peer_connection_type", "delete_s2s_peer_connection_type",
    current?.connection_type, draft.connection_type);
  leaf(ops, "set_s2s_peer_dhcp_interface", "delete_s2s_peer_dhcp_interface", current?.dhcp_interface,
    draft.dhcp_interface);
  flag(ops, "set_s2s_peer_force_udp_encapsulation", "delete_s2s_peer_force_udp_encapsulation",
    !!current?.force_udp_encapsulation, draft.force_udp_encapsulation);
  flag(ops, "set_s2s_peer_disable", "delete_s2s_peer_disable", !!current?.disabled, draft.disabled);
  leaf(ops, "set_s2s_peer_ikev2_reauth", "delete_s2s_peer_ikev2_reauth", current?.ikev2_reauth, draft.ikev2_reauth);
  leaf(ops, "set_s2s_peer_replay_window", "delete_s2s_peer_replay_window", current?.replay_window, draft.replay_window);
  multi(ops, "set_s2s_peer_virtual_address", "delete_s2s_peer_virtual_address", current?.virtual_address,
    draft.virtual_addresses);
  leaf(ops, "set_s2s_peer_unique", "delete_s2s_peer_unique", current?.unique, draft.unique);
  leaf(ops, "set_s2s_peer_childless", "delete_s2s_peer_childless", current?.childless, draft.childless);

  const auth = current?.authentication;
  const mode = text(draft.auth_mode);
  required(ops, "set_s2s_peer_auth_mode", auth?.mode, mode);
  leaf(ops, "set_s2s_peer_auth_local_id", "delete_s2s_peer_auth_local_id", auth?.local_id, draft.local_id);
  leaf(ops, "set_s2s_peer_auth_remote_id", "delete_s2s_peer_auth_remote_id", auth?.remote_id, draft.remote_id);
  leaf(ops, "set_s2s_peer_auth_ppk_id", "delete_s2s_peer_auth_ppk_id", auth?.ppk_id, draft.ppk_id);
  flag(ops, "set_s2s_peer_auth_ppk_required", "delete_s2s_peer_auth_ppk_required", !!auth?.ppk_required,
    draft.ppk_required);
  // The other modes' leaves go whatever mode was stored: the dialog shows only the chosen mode's fields.
  const x509 = mode === IPSEC_X509;
  multi(ops, "set_s2s_peer_auth_x509_ca_cert", "delete_s2s_peer_auth_x509_ca_cert", auth?.x509?.ca_certificate,
    x509 ? draft.ca_certificates : []);
  leaf(ops, "set_s2s_peer_auth_x509_cert", "delete_s2s_peer_auth_x509_cert", auth?.x509?.certificate,
    x509 ? draft.certificate : "");
  if (x509) {
    optionalSecret(ops, "set_s2s_peer_auth_x509_passphrase", "delete_s2s_peer_auth_x509_passphrase",
      auth?.x509?.passphrase, draft.x509_passphrase);
  } else if (auth?.x509?.passphrase) {
    ops.push({ op: "delete_s2s_peer_auth_x509_passphrase" });
  }
  flag(ops, "set_s2s_peer_auth_use_x509_id", "delete_s2s_peer_auth_use_x509_id", !!auth?.use_x509_id,
    x509 && draft.use_x509_id);
  const rsa = mode === IPSEC_RSA;
  leaf(ops, "set_s2s_peer_auth_rsa_local_key", "delete_s2s_peer_auth_rsa_local_key", auth?.rsa?.local_key,
    rsa ? draft.rsa_local_key : "");
  leaf(ops, "set_s2s_peer_auth_rsa_remote_key", "delete_s2s_peer_auth_rsa_remote_key", auth?.rsa?.remote_key,
    rsa ? draft.rsa_remote_key : "");
  if (rsa) {
    optionalSecret(ops, "set_s2s_peer_auth_rsa_passphrase", "delete_s2s_peer_auth_rsa_passphrase",
      auth?.rsa?.passphrase, draft.rsa_passphrase);
  } else if (auth?.rsa?.passphrase) {
    ops.push({ op: "delete_s2s_peer_auth_rsa_passphrase" });
  }

  // Clearing the bind drops the VTI leaves with it.
  const vti = current?.vti;
  const bound = !!text(draft.vti_bind);
  leaf(ops, "set_s2s_peer_vti_bind", "delete_s2s_peer_vti_bind", vti?.bind, draft.vti_bind);
  leaf(ops, "set_s2s_peer_vti_esp_group", "delete_s2s_peer_vti_esp_group", vti?.esp_group,
    bound ? draft.vti_esp_group : "");
  multi(ops, "set_s2s_peer_vti_ts_local_prefix", "delete_s2s_peer_vti_ts_local_prefix",
    vti?.traffic_selector?.local_prefix, bound ? draft.vti_local_prefixes : []);
  multi(ops, "set_s2s_peer_vti_ts_remote_prefix", "delete_s2s_peer_vti_ts_remote_prefix",
    vti?.traffic_selector?.remote_prefix, bound ? draft.vti_remote_prefixes : []);

  const stored = new Map((current?.tunnels ?? []).map((tunnel) => [text(tunnel.number), tunnel]));
  const rows = tunnelRows(current, draft);
  const kept = new Set(rows.map((row) => text(row.number)));
  for (const number of stored.keys()) {
    if (!kept.has(number)) ops.push({ op: "delete_s2s_peer_tunnel", value: number });
  }
  for (const row of rows) {
    const number = text(row.number);
    const old = stored.get(number);
    const inner: BatchOperation[] = [];
    tunnelLeaf(inner, "set_s2s_peer_tunnel_esp_group", "delete_s2s_peer_tunnel_esp_group", number, old?.esp_group,
      row.esp_group);
    tunnelMulti(inner, "set_s2s_peer_tunnel_local_prefix", "delete_s2s_peer_tunnel_local_prefix", number,
      old?.local_prefix, row.local_prefixes);
    tunnelMulti(inner, "set_s2s_peer_tunnel_remote_prefix", "delete_s2s_peer_tunnel_remote_prefix", number,
      old?.remote_prefix, row.remote_prefixes);
    tunnelLeaf(inner, "set_s2s_peer_tunnel_protocol", "delete_s2s_peer_tunnel_protocol", number, old?.protocol,
      row.protocol);
    if (row.disabled !== !!old?.disabled) {
      inner.push({ op: row.disabled ? "set_s2s_peer_tunnel_disable" : "delete_s2s_peer_tunnel_disable", value: number });
    }
    tunnelLeaf(inner, "set_s2s_peer_tunnel_local_port", "delete_s2s_peer_tunnel_local_port", number, old?.local_port,
      row.local_port);
    tunnelLeaf(inner, "set_s2s_peer_tunnel_remote_port", "delete_s2s_peer_tunnel_remote_port", number,
      old?.remote_port, row.remote_port);
    tunnelLeaf(inner, "set_s2s_peer_tunnel_priority", "delete_s2s_peer_tunnel_priority", number, old?.priority,
      row.priority);
    ops.push(...objectOps({ op: "create_s2s_peer_tunnel", value: number }, old, inner));
  }
  return objectOps({ op: "create_s2s_peer" }, current, ops);
}

// ============================================================================
// Remote-access connections
// ============================================================================

export interface RALocalUserRow {
  username: string;
  /** Loads blank; blank keeps a stored password (it has no delete). */
  password: string;
  disabled: boolean;
}

export interface RAConnectionDraft {
  name: string;
  description: string;
  ike_group: string;
  esp_group: string;
  local_address: string;
  pools: string[];
  /** Empty deletes the leaf, so the lab default (x509) applies. */
  server_mode: string;
  client_mode: string;
  local_id: string;
  /** Required in PSK mode: loads blank, and blank keeps a stored one. */
  psk: string;
  ca_certificates: string[];
  certificate: string;
  /** Optional, loaded as the mask when stored. */
  x509_passphrase: string;
  always_send_cert: boolean;
  eap_id: string;
  ppk_id: string;
  ppk_required: boolean;
  disabled: boolean;
  dhcp_interface: string;
  replay_window: string;
  timeout: string;
  unique: string;
  local_prefixes: string[];
  local_port: string;
  bind: string;
  childless: string;
  users: RALocalUserRow[];
}

/** The connection draft a dialog starts from: the stored connection, or Add's defaults. */
export function raConnectionDraft(conn: RAConnection | null): RAConnectionDraft {
  return {
    name: conn?.name || "",
    description: conn?.description || "",
    ike_group: conn?.ike_group || "",
    esp_group: conn?.esp_group || "",
    local_address: conn?.local_address || "",
    pools: conn?.pools || [],
    server_mode: conn ? conn.auth_server_mode || "" : IPSEC_PSK,
    client_mode: conn?.auth_client_mode || "",
    local_id: conn?.auth_local_id || "",
    psk: "",
    ca_certificates: conn?.auth_x509_ca_cert || [],
    certificate: conn?.auth_x509_cert || "",
    x509_passphrase: conn?.auth_x509_passphrase || "",
    always_send_cert: !!conn?.auth_always_send_cert,
    eap_id: conn?.auth_eap_id || "",
    ppk_id: conn?.auth_ppk_id || "",
    ppk_required: !!conn?.auth_ppk_required,
    disabled: !!conn?.disabled,
    dhcp_interface: conn?.dhcp_interface || "",
    replay_window: conn?.replay_window || "",
    timeout: conn?.timeout || "",
    unique: conn?.unique || "",
    local_prefixes: conn?.local_prefix || [],
    local_port: conn?.local_port || "",
    bind: conn?.bind || "",
    childless: conn?.childless || "",
    users: (conn?.local_users || []).map((user) => ({ username: user.username, password: "", disabled: !!user.disabled })),
  };
}

/** The server mode a draft runs: the chosen one, or the lab default when unset. */
export function raServerMode(draft: { server_mode: string }): string {
  return text(draft.server_mode) || RA_DEFAULT_SERVER_MODE;
}

export type RAConnectionProblem =
  | "nameRequired"
  | "nameExists"
  | "nameInvalid"
  | "descriptionTooLong"
  | "ikeGroupRequired"
  | "ikev2Required"
  | "espGroupRequired"
  | "localAddressRequired"
  | "localAddressInvalid"
  | "replayWindowRange"
  | "timeoutRange"
  | "localPortRange"
  | "prefixInvalid"
  | "eapIdInvalid"
  | "pskRequired"
  | "secretIsMask"
  | "caRequired"
  | "certificateRequired"
  | "passphraseIsMask"
  | "poolDhcpAndRadius"
  | "poolDhcpAlone"
  | "poolRadiusAlone"
  | "dhcpPoolNeedsServer"
  | "radiusPoolNeedsServer"
  | "radiusPoolNeedsEapRadius"
  | "eapRadiusNeedsServer"
  | "userNameRequired"
  | "userNameInvalid"
  | "userDuplicate"
  | "userPasswordRequired"
  | "userPasswordIsMask";

/** What a connection check reads from the rest of the config. */
export interface RAConnectionContext {
  /** Every configured connection name; Add rejects them. */
  connections: string[];
  /** The remote-access DHCP server (a `dhcp` pool needs it). */
  dhcpServer: string | null | undefined;
  /** How many remote-access RADIUS servers are configured. */
  radiusServers: number;
  /** IKE group name -> key exchange (see `ikeKeyExchanges`). */
  ikeKeyExchange: Record<string, string>;
}

/** The client mode reads the `authentication x509` CA and certificate (x509, eap-tls). */
function raClientX509(draft: { client_mode: string }): boolean {
  return RA_CLIENT_X509_MODES.includes(text(draft.client_mode));
}

/** The connection keeps its `authentication x509` leaves: server mode x509 or an x509 client mode. */
export function raUsesX509(draft: { server_mode: string; client_mode: string }): boolean {
  return raServerMode(draft) === IPSEC_X509 || raClientX509(draft);
}

/** A user row the user added and never filled is dropped; any other row counts. */
function userFilled(row: RALocalUserRow): boolean {
  return !!text(row.username) || !!secret(row.password) || row.disabled;
}

/** The user rows the save sends (a nameless row with data is refused by the check). */
function userRows(draft: RAConnectionDraft): RALocalUserRow[] {
  return draft.users.filter((row) => text(row.username));
}

export function raConnectionProblem(
  current: RAConnection | null,
  draft: RAConnectionDraft,
  context: RAConnectionContext,
): SaveIssue<RAConnectionProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("nameRequired");
  if (!current && context.connections.includes(name)) return saveIssue("nameExists", { name });
  if (!current && !CONNECTION_NAME.test(name)) return saveIssue("nameInvalid", { name });
  const description = changedValue(current?.description, draft.description);
  if (description && utf8Length(description) > DESCRIPTION_MAX) {
    return saveIssue("descriptionTooLong", { max: DESCRIPTION_MAX });
  }
  // Lab verify: a connection needs an IKE and an ESP group, and a local address or DHCP interface.
  const ikeGroup = text(draft.ike_group);
  if (!ikeGroup) return saveIssue("ikeGroupRequired");
  // Lab verify: a remote-access connection needs its IKE group's key exchange set to ikev2.
  if (context.ikeKeyExchange[ikeGroup] !== IKEV2) return saveIssue("ikev2Required", { name: ikeGroup });
  if (!text(draft.esp_group)) return saveIssue("espGroupRequired");
  if (!text(draft.local_address) && !text(draft.dhcp_interface)) return saveIssue("localAddressRequired");
  const local = changedValue(current?.local_address, draft.local_address);
  if (local && local !== ANY && !isIPAddress(local)) return saveIssue("localAddressInvalid", { value: local });
  const ranged = rangeIssue("replayWindowRange", draft.replay_window, IPSEC_RANGES.replayWindow)
    ?? rangeIssue("timeoutRange", draft.timeout, IPSEC_RANGES.raTimeout)
    ?? rangeIssue("localPortRange", draft.local_port, IPSEC_RANGES.port);
  if (ranged) return ranged;
  const prefix = addedValues(current?.local_prefix, draft.local_prefixes).find((value) => !isIPPrefix(value));
  if (prefix) return saveIssue("prefixInvalid", { value: prefix });
  const eapId = changedValue(current?.auth_eap_id, draft.eap_id);
  if (eapId && !EAP_ID.test(eapId)) return saveIssue("eapIdInvalid", { value: eapId });

  const mode = raServerMode(draft);
  if (mode === IPSEC_PSK) {
    if (typedMask(null, draft.psk)) return saveIssue("secretIsMask");
    // Lab verify: PSK mode needs the secret.
    if (!current?.auth_psk && !secret(draft.psk)) return saveIssue("pskRequired");
  }
  if (raUsesX509(draft)) {
    // Lab verify: server mode x509 needs a CA and a certificate. Any x509 node is written out with
    // its CA and certificate, so an x509 client mode with any x509 leaf kept (a CA, the certificate,
    // or a typed or kept passphrase) needs both.
    const hasCa = list(draft.ca_certificates).length > 0;
    const hasCert = !!text(draft.certificate);
    const hasPassphrase = !!text(draft.x509_passphrase);
    if (mode === IPSEC_X509 || hasCa || hasCert || hasPassphrase) {
      if (!hasCa) return saveIssue("caRequired");
      if (!hasCert) return saveIssue("certificateRequired");
    }
    if (typedMask(current?.auth_x509_passphrase, draft.x509_passphrase)) return saveIssue("passphraseIsMask");
  }

  // Lab verify: DHCP and RADIUS pools stand alone and need their server; a RADIUS pool needs eap-radius.
  const pools = list(draft.pools);
  const dhcp = pools.includes(RA_POOL_DHCP);
  const radius = pools.includes(RA_POOL_RADIUS);
  if (dhcp && radius) return saveIssue("poolDhcpAndRadius");
  if (dhcp && pools.length > 1) return saveIssue("poolDhcpAlone");
  if (radius && pools.length > 1) return saveIssue("poolRadiusAlone");
  if (dhcp && !text(context.dhcpServer)) return saveIssue("dhcpPoolNeedsServer");
  if (radius && context.radiusServers === 0) return saveIssue("radiusPoolNeedsServer");
  if (radius && text(draft.client_mode) !== RA_CLIENT_EAP_RADIUS) return saveIssue("radiusPoolNeedsEapRadius");
  if (text(draft.client_mode) === RA_CLIENT_EAP_RADIUS && context.radiusServers === 0) {
    return saveIssue("eapRadiusNeedsServer");
  }

  const users = draft.users.filter(userFilled);
  if (users.some((row) => !text(row.username))) return saveIssue("userNameRequired");
  // `|` separates the username from the password in the op's value.
  const badUser = users.map((row) => text(row.username)).find((user) => user.includes("|"));
  if (badUser) return saveIssue("userNameInvalid", { name: badUser });
  const duplicate = firstDuplicate(users.map((row) => text(row.username)));
  if (duplicate) return saveIssue("userDuplicate", { name: duplicate });
  if (users.some((row) => row.password === MASKED_SECRET)) return saveIssue("userPasswordIsMask");
  // A user not stored under this name (new, or renamed: a delete and a create) needs a password.
  const storedUsers = new Set((current?.local_users ?? []).map((user) => text(user.username)));
  const noPassword = users.find((row) => !storedUsers.has(text(row.username)) && !secret(row.password));
  if (noPassword) return saveIssue("userPasswordRequired", { name: text(noPassword.username) });
  return null;
}

/**
 * Ops for one connection; `current` null creates it. The item is the connection name. Leaving PSK
 * server mode drops the secret; the x509 leaves go when neither the server nor the client mode reads them.
 */
export function raConnectionOps(current: RAConnection | null, draft: RAConnectionDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!current) ops.push({ op: "create_ra_connection" });
  leaf(ops, "set_ra_connection_description", "delete_ra_connection_description", current?.description,
    draft.description);
  leaf(ops, "set_ra_connection_esp_group", "delete_ra_connection_esp_group", current?.esp_group, draft.esp_group);
  leaf(ops, "set_ra_connection_ike_group", "delete_ra_connection_ike_group", current?.ike_group, draft.ike_group);
  leaf(ops, "set_ra_connection_local_address", "delete_ra_connection_local_address", current?.local_address,
    draft.local_address);
  multi(ops, "set_ra_connection_pool", "delete_ra_connection_pool", current?.pools, draft.pools);
  leaf(ops, "set_ra_connection_auth_server_mode", "delete_ra_connection_auth_server_mode", current?.auth_server_mode,
    draft.server_mode);
  leaf(ops, "set_ra_connection_auth_client_mode", "delete_ra_connection_auth_client_mode", current?.auth_client_mode,
    draft.client_mode);
  leaf(ops, "set_ra_connection_auth_local_id", "delete_ra_connection_auth_local_id", current?.auth_local_id,
    draft.local_id);
  leaf(ops, "set_ra_connection_auth_eap_id", "delete_ra_connection_auth_eap_id", current?.auth_eap_id, draft.eap_id);
  leaf(ops, "set_ra_connection_auth_ppk_id", "delete_ra_connection_auth_ppk_id", current?.auth_ppk_id, draft.ppk_id);
  flag(ops, "set_ra_connection_auth_ppk_required", "delete_ra_connection_auth_ppk_required",
    !!current?.auth_ppk_required, draft.ppk_required);

  const mode = raServerMode(draft);
  if (mode === IPSEC_PSK) requiredSecret(ops, "set_ra_connection_auth_psk", draft.psk);
  else if (current?.auth_psk) ops.push({ op: "delete_ra_connection_auth_psk" });
  // The x509 leaves stay while server mode x509 or an x509 client mode reads them.
  const x509 = raUsesX509(draft);
  multi(ops, "set_ra_connection_auth_x509_ca_cert", "delete_ra_connection_auth_x509_ca_cert",
    current?.auth_x509_ca_cert, x509 ? draft.ca_certificates : []);
  leaf(ops, "set_ra_connection_auth_x509_cert", "delete_ra_connection_auth_x509_cert", current?.auth_x509_cert,
    x509 ? draft.certificate : "");
  if (x509) {
    optionalSecret(ops, "set_ra_connection_auth_x509_passphrase", "delete_ra_connection_auth_x509_passphrase",
      current?.auth_x509_passphrase, draft.x509_passphrase);
  } else if (current?.auth_x509_passphrase) {
    ops.push({ op: "delete_ra_connection_auth_x509_passphrase" });
  }
  flag(ops, "set_ra_connection_auth_always_send_cert", "delete_ra_connection_auth_always_send_cert",
    !!current?.auth_always_send_cert, mode === IPSEC_X509 && draft.always_send_cert);

  flag(ops, "set_ra_connection_disable", "delete_ra_connection_disable", !!current?.disabled, draft.disabled);
  leaf(ops, "set_ra_connection_dhcp_interface", "delete_ra_connection_dhcp_interface", current?.dhcp_interface,
    draft.dhcp_interface);
  leaf(ops, "set_ra_connection_replay_window", "delete_ra_connection_replay_window", current?.replay_window,
    draft.replay_window);
  leaf(ops, "set_ra_connection_timeout", "delete_ra_connection_timeout", current?.timeout, draft.timeout);
  leaf(ops, "set_ra_connection_unique", "delete_ra_connection_unique", current?.unique, draft.unique);
  multi(ops, "set_ra_connection_local_prefix", "delete_ra_connection_local_prefix", current?.local_prefix,
    draft.local_prefixes);
  leaf(ops, "set_ra_connection_local_port", "delete_ra_connection_local_port", current?.local_port, draft.local_port);
  leaf(ops, "set_ra_connection_bind", "delete_ra_connection_bind", current?.bind, draft.bind);
  leaf(ops, "set_ra_connection_childless", "delete_ra_connection_childless", current?.childless, draft.childless);

  // Local users keyed by name: values `<user>` or `<user>|<password>`.
  const stored = new Map((current?.local_users ?? []).map((user) => [text(user.username), user]));
  const rows = userRows(draft);
  const kept = new Set(rows.map((row) => text(row.username)));
  for (const username of stored.keys()) {
    if (!kept.has(username)) ops.push({ op: "delete_ra_connection_auth_local_user", value: username });
  }
  for (const row of rows) {
    const username = text(row.username);
    const old = stored.get(username);
    if (!old) ops.push({ op: "create_ra_connection_auth_local_user", value: username });
    const password = secret(row.password);
    if (password) ops.push({ op: "set_ra_connection_auth_local_user_password", value: `${username}|${password}` });
    if (row.disabled !== !!old?.disabled) {
      ops.push({
        op: row.disabled ? "set_ra_connection_auth_local_user_disable" : "delete_ra_connection_auth_local_user_disable",
        value: username,
      });
    }
  }
  return ops;
}

// ============================================================================
// Remote-access pools
// ============================================================================

export interface RAPoolDraft {
  name: string;
  prefix: string;
  name_servers: string[];
  exclude: string[];
  range_start: string;
  range_stop: string;
}

export type RAPoolProblem =
  | "nameRequired"
  | "nameExists"
  | "prefixRequired"
  | "prefixOrRangeRequired"
  | "prefixAndRange"
  | "prefixInvalid"
  | "rangeIncomplete"
  | "rangeAddressInvalid"
  | "rangeFamily"
  | "rangeOrder"
  | "nameServerInvalid"
  | "tooManyNameServers"
  | "nameServerFamily"
  | "excludeInvalid"
  | "excludeFamily";

/** The family of an address or prefix: IPv6 when it holds a colon. */
function family(value: string): "ipv4" | "ipv6" {
  return value.includes(":") ? "ipv6" : "ipv4";
}

/** Compares two addresses of one family (negative when `a` comes first). */
function compareAddresses(a: string, b: string): number {
  if (family(a) === "ipv4") return ipv4ToNumber(a) - ipv4ToNumber(b);
  const ga = ipv6Groups(a) ?? [];
  const gb = ipv6Groups(b) ?? [];
  for (let i = 0; i < Math.max(ga.length, gb.length); i += 1) {
    const d = (ga[i] ?? 0) - (gb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * `rangeSupported` is the 1.5 `range` node: there a pool takes a prefix or a range (not both);
 * without it a pool needs its prefix.
 */
export function raPoolProblem(
  current: RAPool | null,
  draft: RAPoolDraft,
  configured: string[],
  rangeSupported: boolean,
): SaveIssue<RAPoolProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("nameRequired");
  if (!current && configured.includes(name)) return saveIssue("nameExists", { name });
  const prefix = text(draft.prefix);
  const start = rangeSupported ? text(draft.range_start) : "";
  const stop = rangeSupported ? text(draft.range_stop) : "";
  const hasRange = !!start || !!stop;
  // Lab verify: a pool needs a prefix (1.4) or one of a prefix and a range (1.5).
  if (!rangeSupported && !prefix) return saveIssue("prefixRequired");
  if (rangeSupported && !prefix && !hasRange) return saveIssue("prefixOrRangeRequired");
  if (prefix && hasRange) return saveIssue("prefixAndRange");
  const changedPrefix = changedValue(current?.prefix, draft.prefix);
  if (changedPrefix && !isIPPrefix(changedPrefix)) return saveIssue("prefixInvalid", { value: changedPrefix });
  if (hasRange) {
    if (!start || !stop) return saveIssue("rangeIncomplete");
    const bad = [changedValue(current?.range_start, start), changedValue(current?.range_stop, stop)]
      .find((value) => value && !isIPAddress(value));
    if (bad) return saveIssue("rangeAddressInvalid", { value: bad });
    if (isIPAddress(start) && isIPAddress(stop)) {
      if (family(start) !== family(stop)) return saveIssue("rangeFamily");
      if (compareAddresses(stop, start) < 0) return saveIssue("rangeOrder");
    }
  }
  const nameServer = addedValues(current?.name_servers, draft.name_servers).find((value) => !isIPAddress(value));
  if (nameServer) return saveIssue("nameServerInvalid", { value: nameServer });
  const servers = list(draft.name_servers);
  if (servers.length > POOL_NAME_SERVER_MAX) return saveIssue("tooManyNameServers", { max: POOL_NAME_SERVER_MAX });
  const exclude = addedValues(current?.exclude, draft.exclude).find((value) => !isIPPrefix(value));
  if (exclude) return saveIssue("excludeInvalid", { value: exclude });
  // Lab verify: name servers and excludes are of the pool's address family.
  const poolAddress = prefix || start;
  if (poolAddress) {
    const poolFamily = family(poolAddress);
    const otherServer = servers.find((value) => family(value) !== poolFamily);
    if (otherServer) return saveIssue("nameServerFamily", { value: otherServer });
    const otherExclude = list(draft.exclude).find((value) => family(value) !== poolFamily);
    if (otherExclude) return saveIssue("excludeFamily", { value: otherExclude });
  }
  return null;
}

/** Ops for one pool; `current` null creates it. The range leaves are sent only where the node exists. */
export function raPoolOps(current: RAPool | null, draft: RAPoolDraft, rangeSupported: boolean): BatchOperation[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_ra_pool_prefix", "delete_ra_pool_prefix", current?.prefix, draft.prefix);
  multi(ops, "set_ra_pool_name_server", "delete_ra_pool_name_server", current?.name_servers, draft.name_servers);
  multi(ops, "set_ra_pool_exclude", "delete_ra_pool_exclude", current?.exclude, draft.exclude);
  if (rangeSupported) {
    leaf(ops, "set_ra_pool_range_start", "delete_ra_pool_range_start", current?.range_start, draft.range_start);
    leaf(ops, "set_ra_pool_range_stop", "delete_ra_pool_range_stop", current?.range_stop, draft.range_stop);
  }
  return objectOps({ op: "create_ra_pool" }, current, ops);
}

// ============================================================================
// Profiles (DMVPN)
// ============================================================================

export interface ProfileDraft {
  name: string;
  disabled: boolean;
  ike_group: string;
  esp_group: string;
  auth_mode: string;
  /** Required in PSK mode: loads blank, and blank keeps a stored one. */
  psk: string;
  bind_tunnels: string[];
}

export type ProfileProblem =
  | "nameRequired"
  | "nameExists"
  | "nameInvalid"
  | "ikeGroupRequired"
  | "espGroupRequired"
  | "authModeRequired"
  | "pskRequired"
  | "secretIsMask";

export function profileProblem(
  current: IPSecProfile | null,
  draft: ProfileDraft,
  configured: string[],
): SaveIssue<ProfileProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("nameRequired");
  if (!current && configured.includes(name)) return saveIssue("nameExists", { name });
  if (!current && !CONNECTION_NAME.test(name)) return saveIssue("nameInvalid", { name });
  // Lab verify: a profile needs an ESP group, an IKE group and its authentication.
  if (!text(draft.ike_group)) return saveIssue("ikeGroupRequired");
  if (!text(draft.esp_group)) return saveIssue("espGroupRequired");
  if (!text(draft.auth_mode)) return saveIssue("authModeRequired");
  if (text(draft.auth_mode) === IPSEC_PSK) {
    if (typedMask(null, draft.psk)) return saveIssue("secretIsMask");
    // The lab commits PSK mode without a secret and renders it empty: the screen requires one.
    if (!current?.auth_psk && !secret(draft.psk)) return saveIssue("pskRequired");
  }
  return null;
}

/** Ops for one profile; `current` null creates it. A blank secret keeps the stored one; leaving PSK mode drops it. */
export function profileOps(current: IPSecProfile | null, draft: ProfileDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  flag(ops, "set_profile_disable", "delete_profile_disable", !!current?.disabled, draft.disabled);
  leaf(ops, "set_profile_ike_group", "delete_profile_ike_group", current?.ike_group, draft.ike_group);
  leaf(ops, "set_profile_esp_group", "delete_profile_esp_group", current?.esp_group, draft.esp_group);
  leaf(ops, "set_profile_auth_mode", "delete_profile_auth_mode", current?.auth_mode, draft.auth_mode);
  if (text(draft.auth_mode) === IPSEC_PSK) {
    requiredSecret(ops, "set_profile_auth_psk", draft.psk);
  } else if (current?.auth_psk) {
    ops.push({ op: "delete_profile_auth_psk" });
  }
  multi(ops, "set_profile_bind_tunnel", "delete_profile_bind_tunnel", current?.bind_tunnels, draft.bind_tunnels);
  return objectOps({ op: "create_profile" }, current, ops);
}

// ============================================================================
// Remote-access RADIUS servers
// ============================================================================

export interface RadiusServerDraft {
  address: string;
  /** Required: loads blank, and blank keeps the stored key (it has no delete). */
  key: string;
  port: string;
  disabled: boolean;
  disable_accounting: boolean;
}

export type RadiusServerProblem =
  | "addressRequired"
  | "addressExists"
  | "addressInvalid"
  | "keyRequired"
  | "keyIsMask"
  | "keyInvalid"
  | "portRange";

export function radiusServerProblem(
  current: RARadiusServer | null,
  draft: RadiusServerDraft,
  configured: string[],
): SaveIssue<RadiusServerProblem> | null {
  const address = text(draft.address);
  if (!address) return saveIssue("addressRequired");
  if (!current && configured.includes(address)) return saveIssue("addressExists", { name: address });
  // The address names an existing server and is not editable, so only Add checks its format.
  if (!current && !isIPv4Address(address)) return saveIssue("addressInvalid", { value: address });
  if (typedMask(null, draft.key)) return saveIssue("keyIsMask");
  // Lab verify: a RADIUS server needs its key.
  if (!current?.key && !secret(draft.key)) return saveIssue("keyRequired");
  const key = secret(draft.key);
  if (key && !RADIUS_KEY.test(key)) return saveIssue("keyInvalid", { max: RADIUS_KEY_MAX });
  return rangeIssue("portRange", draft.port, IPSEC_RANGES.port);
}

/** Ops for one server; `current` null creates it. The item is the server address. */
export function radiusServerOps(current: RARadiusServer | null, draft: RadiusServerDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  requiredSecret(ops, "set_ra_radius_server_key", draft.key);
  leaf(ops, "set_ra_radius_server_port", "delete_ra_radius_server_port", current?.port, draft.port);
  flag(ops, "set_ra_radius_server_disable", "delete_ra_radius_server_disable", !!current?.disabled, draft.disabled);
  flag(ops, "set_ra_radius_server_disable_accounting", "delete_ra_radius_server_disable_accounting",
    !!current?.disable_accounting, draft.disable_accounting);
  return objectOps({ op: "create_ra_radius_server" }, current, ops);
}

// ============================================================================
// Authentication PSKs and PPKs
// ============================================================================

export interface AuthKeyDraft {
  name: string;
  /** Required: loads blank, and blank keeps the stored secret (it has no delete). */
  secret: string;
  secret_type: string;
  ids: string[];
  /** PSK only. */
  dhcp_interfaces: string[];
}

export type AuthKeyProblem =
  | "nameRequired"
  | "nameExists"
  | "idRequired"
  | "secretRequired"
  | "secretIsMask"
  | "ppkIdTaken";

/** Lab verify: a PSK needs an id and a secret. */
export function pskProblem(
  current: AuthPSK | null,
  draft: AuthKeyDraft,
  configured: string[],
): SaveIssue<AuthKeyProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("nameRequired");
  if (!current && configured.includes(name)) return saveIssue("nameExists", { name });
  if (list(draft.ids).length === 0) return saveIssue("idRequired");
  if (typedMask(null, draft.secret)) return saveIssue("secretIsMask");
  if (!current?.secret && !secret(draft.secret)) return saveIssue("secretRequired");
  return null;
}

export function pskOps(current: AuthPSK | null, draft: AuthKeyDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  multi(ops, "set_auth_psk_id", "delete_auth_psk_id", current?.identities, draft.ids);
  requiredSecret(ops, "set_auth_psk_secret", draft.secret);
  leaf(ops, "set_auth_psk_secret_type", "delete_auth_psk_secret_type", current?.secret_type, draft.secret_type);
  multi(ops, "set_auth_psk_dhcp_interface", "delete_auth_psk_dhcp_interface", current?.dhcp_interface,
    draft.dhcp_interfaces);
  return objectOps({ op: "create_auth_psk" }, current, ops);
}

/** Lab verify: a PPK needs an id and a secret, and an id names one PPK only. `others` are the other PPKs. */
export function ppkProblem(
  current: AuthPPK | null,
  draft: AuthKeyDraft,
  others: AuthPPK[],
): SaveIssue<AuthKeyProblem> | null {
  const name = text(draft.name);
  if (!name) return saveIssue("nameRequired");
  if (!current && others.some((ppk) => ppk.name === name)) return saveIssue("nameExists", { name });
  const ids = list(draft.ids);
  if (ids.length === 0) return saveIssue("idRequired");
  for (const id of ids) {
    const owner = others.find((ppk) => ppk.name !== name && list(ppk.identities).includes(id));
    if (owner) return saveIssue("ppkIdTaken", { id, name: owner.name });
  }
  if (typedMask(null, draft.secret)) return saveIssue("secretIsMask");
  if (!current?.secret && !secret(draft.secret)) return saveIssue("secretRequired");
  return null;
}

export function ppkOps(current: AuthPPK | null, draft: AuthKeyDraft): BatchOperation[] {
  const ops: BatchOperation[] = [];
  multi(ops, "set_auth_ppk_id", "delete_auth_ppk_id", current?.identities, draft.ids);
  requiredSecret(ops, "set_auth_ppk_secret", draft.secret);
  leaf(ops, "set_auth_ppk_secret_type", "delete_auth_ppk_secret_type", current?.secret_type, draft.secret_type);
  return objectOps({ op: "create_auth_ppk" }, current, ops);
}

// ============================================================================
// Global settings (options, log, interfaces, remote-access DHCP and RADIUS)
// ============================================================================

export interface SettingsDraft {
  disable_route_autoinstall: boolean;
  flexvpn: boolean;
  virtual_ip: boolean;
  disable_uniqreqids: boolean;
  interfaces: string[];
  options_interface: string;
  log_level: string;
  log_subsystems: string[];
  retransmission_attempts: string;
  retransmission_base: string;
  retransmission_timeout: string;
  dhcp_interface: string;
  dhcp_server: string;
  nas_identifier: string;
  radius_timeout: string;
}

/** What the settings dialog edits, as loaded. */
export interface SettingsCurrent {
  options: IPSecOptions;
  log: IPSecLog;
  interfaces: string[];
  disable_uniqreqids: boolean;
  dhcp: RADhcp;
  radius: RARadius;
}

export function settingsCurrent(config: IPSecConfigResponse): SettingsCurrent {
  return {
    options: config.options,
    log: config.log,
    interfaces: config.interfaces,
    disable_uniqreqids: config.disable_uniqreqids,
    dhcp: config.remote_access.dhcp,
    radius: config.remote_access.radius,
  };
}

export function settingsDraft(current: SettingsCurrent): SettingsDraft {
  const { options, log, dhcp, radius } = current;
  return {
    disable_route_autoinstall: !!options.disable_route_autoinstall,
    flexvpn: !!options.flexvpn,
    virtual_ip: !!options.virtual_ip,
    disable_uniqreqids: current.disable_uniqreqids,
    interfaces: current.interfaces,
    options_interface: options.interface || "",
    log_level: log.level || "",
    log_subsystems: log.subsystems || [],
    retransmission_attempts: options.retransmission_attempts || "",
    retransmission_base: options.retransmission_base || "",
    retransmission_timeout: options.retransmission_timeout || "",
    dhcp_interface: dhcp.interface || "",
    dhcp_server: dhcp.server || "",
    nas_identifier: radius.nas_identifier || "",
    radius_timeout: radius.timeout || "",
  };
}

export type SettingsProblem =
  | "dhcpServerInvalid"
  | "dhcpServerInUse"
  | "radiusTimeoutRange"
  | "retransmissionAttemptsRange"
  | "retransmissionBaseRange"
  | "retransmissionTimeoutRange";

/** `connections` are the remote-access connections: one with the `dhcp` pool keeps the DHCP server. */
export function settingsProblem(
  current: SettingsCurrent,
  draft: SettingsDraft,
  retransmissionSupported: boolean,
  connections: RAConnection[],
): SaveIssue<SettingsProblem> | null {
  const server = changedValue(current.dhcp.server, draft.dhcp_server);
  if (server && !isIPv4Address(server)) return saveIssue("dhcpServerInvalid", { value: server });
  // Lab verify: a `dhcp` pool needs the remote-access DHCP server.
  if (text(current.dhcp.server) && !text(draft.dhcp_server)) {
    const user = connections.find((c) => list(c.pools).includes(RA_POOL_DHCP))?.name;
    if (user) return saveIssue("dhcpServerInUse", { user });
  }
  const timeout = rangeIssue("radiusTimeoutRange", draft.radius_timeout, IPSEC_RANGES.radiusTimeout);
  if (timeout || !retransmissionSupported) return timeout;
  const attempts = rangeIssue("retransmissionAttemptsRange", draft.retransmission_attempts,
    IPSEC_RANGES.retransmissionAttempts);
  if (attempts) return attempts;
  if (!decimalInRange(draft.retransmission_base, IPSEC_RANGES.retransmissionBase)) {
    return saveIssue("retransmissionBaseRange", { ...IPSEC_RANGES.retransmissionBase });
  }
  return rangeIssue("retransmissionTimeoutRange", draft.retransmission_timeout, IPSEC_RANGES.retransmissionTimeout);
}

/** A global single-value leaf: the value rides in the op's `item_name` (the builder method's only parameter). */
function itemLeaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string | null | undefined,
  after: string,
): void {
  const b = text(before);
  const a = text(after);
  if (a === b) return;
  ops.push(a ? { op: setOp, item_name: a } : { op: deleteOp });
}

/** A global `multi:` leaf: each value rides in the op's `item_name`. */
function itemMulti(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string[] | null | undefined,
  after: string[],
): void {
  const inner: BatchOperation[] = [];
  multi(inner, setOp, deleteOp, before, after);
  for (const { op, value } of inner) ops.push({ op, item_name: value ?? "" });
}

/** The settings batch; the request item is `SETTINGS_ITEM`. Retransmission is sent only where supported. */
export function settingsOps(
  current: SettingsCurrent,
  draft: SettingsDraft,
  retransmissionSupported: boolean,
): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const { options, log, dhcp, radius } = current;
  flag(ops, "set_options_disable_route_autoinstall", "delete_options_disable_route_autoinstall",
    !!options.disable_route_autoinstall, draft.disable_route_autoinstall);
  flag(ops, "set_options_flexvpn", "delete_options_flexvpn", !!options.flexvpn, draft.flexvpn);
  flag(ops, "set_options_virtual_ip", "delete_options_virtual_ip", !!options.virtual_ip, draft.virtual_ip);
  flag(ops, "set_disable_uniqreqids", "delete_disable_uniqreqids", current.disable_uniqreqids, draft.disable_uniqreqids);
  itemMulti(ops, "set_interface", "delete_interface", current.interfaces, draft.interfaces);
  itemLeaf(ops, "set_log_level", "delete_log_level", log.level, draft.log_level);
  itemMulti(ops, "set_log_subsystem", "delete_log_subsystem", log.subsystems, draft.log_subsystems);
  itemLeaf(ops, "set_options_interface", "delete_options_interface", options.interface, draft.options_interface);
  itemLeaf(ops, "set_ra_dhcp_interface", "delete_ra_dhcp_interface", dhcp.interface, draft.dhcp_interface);
  itemLeaf(ops, "set_ra_dhcp_server", "delete_ra_dhcp_server", dhcp.server, draft.dhcp_server);
  itemLeaf(ops, "set_ra_radius_nas_identifier", "delete_ra_radius_nas_identifier", radius.nas_identifier,
    draft.nas_identifier);
  itemLeaf(ops, "set_ra_radius_timeout", "delete_ra_radius_timeout", radius.timeout, draft.radius_timeout);
  if (retransmissionSupported) {
    itemLeaf(ops, "set_options_retransmission_attempts", "delete_options_retransmission_attempts",
      options.retransmission_attempts, draft.retransmission_attempts);
    itemLeaf(ops, "set_options_retransmission_base", "delete_options_retransmission_base",
      options.retransmission_base, draft.retransmission_base);
    itemLeaf(ops, "set_options_retransmission_timeout", "delete_options_retransmission_timeout",
      options.retransmission_timeout, draft.retransmission_timeout);
  }
  return ops;
}

// ============================================================================
// Page deletes the lab verify refuses
// ============================================================================

export type IPSecDeleteSubject =
  | { kind: "ikeGroup"; name: string }
  | { kind: "espGroup"; name: string }
  | { kind: "pool"; name: string }
  | { kind: "radiusServer"; address: string };

export type IPSecDeleteProblem = "groupInUse" | "poolInUse" | "radiusInUse";

/**
 * Lab verify: an IKE or ESP group a peer, tunnel, connection or profile names cannot go ("Invalid
 * ike-group"/"Invalid esp-group"); a pool a connection names cannot go ("Requested pool does not
 * exist"); the last RADIUS server cannot go while a connection uses eap-radius or a RADIUS pool.
 */
export function deleteProblem(
  config: IPSecConfigResponse,
  subject: IPSecDeleteSubject,
): SaveIssue<IPSecDeleteProblem> | null {
  const peers = config.site_to_site_peers;
  const connections = config.remote_access.connections;
  switch (subject.kind) {
    case "ikeGroup": {
      const name = subject.name;
      const user = peers.find((p) => text(p.ike_group) === name)?.name
        ?? connections.find((c) => text(c.ike_group) === name)?.name
        ?? config.profiles.find((p) => text(p.ike_group) === name)?.name;
      return user ? saveIssue("groupInUse", { name, user }) : null;
    }
    case "espGroup": {
      const name = subject.name;
      const user = peers.find((p) => text(p.default_esp_group) === name
        || p.tunnels.some((tunnel) => text(tunnel.esp_group) === name))?.name
        ?? connections.find((c) => text(c.esp_group) === name)?.name
        ?? config.profiles.find((p) => text(p.esp_group) === name)?.name;
      return user ? saveIssue("groupInUse", { name, user }) : null;
    }
    case "pool": {
      const user = connections.find((c) => list(c.pools).includes(subject.name))?.name;
      return user ? saveIssue("poolInUse", { name: subject.name, user }) : null;
    }
    case "radiusServer": {
      if ((config.remote_access.radius.servers ?? []).length > 1) return null;
      const user = connections.find((c) => text(c.auth_client_mode) === RA_CLIENT_EAP_RADIUS
        || list(c.pools).includes(RA_POOL_RADIUS))?.name;
      return user ? saveIssue("radiusInUse", { name: subject.address, user }) : null;
    }
  }
}
