/**
 * Every NHRP emit and save check. The screens build drafts, run the
 * `*Problem` check and post the `*Ops` result through `nhrpService`.
 *
 * Lab rules:
 *   both  The pass phrase is 1-8 UTF-8 bytes without ASCII whitespace and
 *         loads as the mask.
 *   1.4   The tunnel must exist as `interfaces tunnel <t>` (1.5 commits NHRP
 *         without it; the Add picker offers existing `tun<N>` on both).
 *         `map <ip>` needs `nbma-address` and `dynamic-map <net>` needs
 *         `nbma-domain-name`: a create sends both in one batch, an edit
 *         replaces the leaf with a set, and the leaf delete is never sent.
 *         `multicast` holds one keyword: a set replaces it.
 *   1.5   `map tunnel-ip <ip>` and `nhs tunnel-ip <ip>` commit bare; `multicast`
 *         and the NHS `nbma` hold several values. Deleting the last map or
 *         NHS entry leaves an empty `map` / `nhs` node, so the last one goes
 *         with `delete_all_maps` / `delete_all_nhs`.
 *   both  A value checks only when it would be sent: a stored value the
 *         check would reject never blocks a save or its own delete.
 *   both  Deleting the last tunnel sends `delete_nhrp`: the tunnel delete
 *         fails on 1.5 and leaves a bare `protocols nhrp` on 1.4.
 *
 * Batch values are comma-separated and only the last one keeps its commas,
 * so no id (tunnel IP, network, target) may hold one.
 */
import type {
  NhrpBatchOperation,
  NhrpCapabilities,
  NhrpConfig,
  NhrpDynamicMap,
  NhrpMapEntry,
  NhrpNhsEntry,
  NhrpRangeKey,
  NhrpShortcutTarget,
  NhrpTunnel,
} from "./nhrp";
import { first, flag, leaf, pimRange, pimText, rangeProblem } from "./pim-save-ops";
import { canonicalPrefix, isIPAddress, keyed } from "../validators/ip-address";
import { isIPv4Address } from "../validators/ipv4-address";
import { parseWhole, wholeText } from "../validators/number-range";
import { withPendingValue } from "../multi-value-pending";

type Op = NhrpBatchOperation;
type Caps = NhrpCapabilities;

/** What GET /config returns in place of a stored pass phrase. */
export const MASKED_SECRET = "***";

/** Lab limit of the pass phrase, in UTF-8 bytes: "ääää" commits, "äääää" does not. */
const PASS_PHRASE_MAX_BYTES = 8;

// The lab's whitespace class is ASCII only; the builder uses the same six characters.
const PASS_PHRASE_SPACE = /[ \t\n\r\f\v]/;

/** The builder's rule: 1-8 UTF-8 bytes, none of them ASCII whitespace. */
function isPassPhrase(value: string): boolean {
  const bytes = new TextEncoder().encode(value).length;
  return bytes >= 1 && bytes <= PASS_PHRASE_MAX_BYTES && !PASS_PHRASE_SPACE.test(value);
}

// ============================================================================
// Drafts and the one normalizer the checks and the emits both read
// ============================================================================

/** The tunnel form's raw field values. `multicastPending` is add-box text not added yet. */
export interface NhrpTunnelDraft {
  name: string;
  authentication: string;
  holdingTime: string;
  mtu: string;
  networkId: string;
  multicast: string[];
  multicastPending: string;
  redirect: boolean;
  shortcut: boolean;
  nonCaching: boolean;
  shortcutDestination: boolean;
  registrationNoUnique: boolean;
}

export interface NhrpMapDraft {
  tunnelIp: string;
  nbma: string;
  cisco: boolean;
  register: boolean;
}

/** `nbmaPending` is add-box text not added yet. */
export interface NhrpNhsDraft {
  tunnelIp: string;
  nbmaAddresses: string[];
  nbmaPending: string;
}

export interface NhrpDynamicMapDraft {
  network: string;
  nbmaDomainName: string;
}

export interface NhrpShortcutTargetDraft {
  target: string;
  holdingTime: string;
}

/**
 * A secret is sent as typed: only ASCII whitespace (or nothing) is none, any
 * other text stays untrimmed. A non-ASCII space is a character the builder
 * takes, so it is not blank here either.
 */
function secretText(value: string): string {
  return /^[ \t\n\r\f\v]*$/.test(value) ? "" : value;
}

/** Trimmed, blank-free and deduplicated values, in entry order. */
function uniqueList(values: string[]): string[] {
  return [...keyed(values).values()];
}

export function nhrpTunnelDraft(tunnel: NhrpTunnel | null): NhrpTunnelDraft {
  return {
    name: tunnel?.name ?? "",
    authentication: tunnel?.authentication ? MASKED_SECRET : "",
    holdingTime: tunnel?.holding_time ?? "",
    mtu: tunnel?.mtu ?? "",
    networkId: tunnel?.network_id ?? "",
    multicast: [...(tunnel?.multicast ?? [])],
    multicastPending: "",
    redirect: tunnel?.redirect ?? false,
    shortcut: tunnel?.shortcut ?? false,
    nonCaching: tunnel?.non_caching ?? false,
    shortcutDestination: tunnel?.shortcut_destination ?? false,
    registrationNoUnique: tunnel?.registration_no_unique ?? false,
  };
}

export function nhrpMapDraft(map: NhrpMapEntry | null): NhrpMapDraft {
  return {
    tunnelIp: map?.tunnel_ip ?? "",
    nbma: map?.nbma_address ?? "",
    cisco: map?.cisco ?? false,
    register: map?.register ?? false,
  };
}

export function nhrpNhsDraft(nhs: NhrpNhsEntry | null): NhrpNhsDraft {
  return { tunnelIp: nhs?.tunnel_ip ?? "", nbmaAddresses: [...(nhs?.nbma_addresses ?? [])], nbmaPending: "" };
}

export function nhrpDynamicMapDraft(map: NhrpDynamicMap | null): NhrpDynamicMapDraft {
  return { network: map?.network ?? "", nbmaDomainName: map?.nbma_domain_name ?? "" };
}

export function nhrpShortcutTargetDraft(target: NhrpShortcutTarget | null): NhrpShortcutTargetDraft {
  return { target: target?.target ?? "", holdingTime: target?.holding_time ?? "" };
}

function normalizeTunnel(draft: NhrpTunnelDraft): NhrpTunnelDraft {
  return {
    name: pimText(draft.name),
    authentication: secretText(draft.authentication),
    // Whole numbers: a padded one is its canonical text for the check, the compare and the emit.
    holdingTime: wholeText(draft.holdingTime),
    mtu: wholeText(draft.mtu),
    networkId: wholeText(draft.networkId),
    multicast: uniqueList(withPendingValue(draft.multicast, draft.multicastPending, canonicalPrefix)),
    multicastPending: "",
    redirect: draft.redirect,
    shortcut: draft.shortcut,
    nonCaching: draft.nonCaching,
    shortcutDestination: draft.shortcutDestination,
    registrationNoUnique: draft.registrationNoUnique,
  };
}

function normalizeMap(draft: NhrpMapDraft): NhrpMapDraft {
  return { tunnelIp: pimText(draft.tunnelIp), nbma: pimText(draft.nbma), cisco: draft.cisco, register: draft.register };
}

function normalizeNhs(draft: NhrpNhsDraft): NhrpNhsDraft {
  return {
    tunnelIp: pimText(draft.tunnelIp),
    nbmaAddresses: uniqueList(withPendingValue(draft.nbmaAddresses, draft.nbmaPending, canonicalPrefix)),
    nbmaPending: "",
  };
}

function normalizeDynamicMap(draft: NhrpDynamicMapDraft): NhrpDynamicMapDraft {
  return { network: pimText(draft.network), nbmaDomainName: pimText(draft.nbmaDomainName) };
}

function normalizeShortcutTarget(draft: NhrpShortcutTargetDraft): NhrpShortcutTargetDraft {
  return { target: pimText(draft.target), holdingTime: wholeText(draft.holdingTime) };
}

// ============================================================================
// Value shapes
// ============================================================================

/** A dotted IPv4 address with a prefix length of 0-32 (host bits allowed). */
function isIpv4WithLength(value: string): boolean {
  const parts = value.split("/");
  return parts.length === 2 && isIPv4Address(parts[0]) && /^(0|[1-9]\d?)$/.test(parts[1]) && Number(parts[1]) <= 32;
}

/** Free text the device takes as one word. */
function isWord(value: string): boolean {
  return /^\S+$/.test(value);
}

// ============================================================================
// Save checks
// ============================================================================

type NhrpProblemKey =
  | "tunnelRequired"
  | "passPhraseInvalid"
  | "passPhraseMask"
  | "passPhraseRetype"
  | "holdingTimeRange"
  | "holdingTimeInvalid"
  | "mtuRange"
  | "networkIdRange"
  | "multicastAddressInvalid"
  | "tunnelIpRequired"
  | "mapTunnelIpInvalid"
  | "mapTunnelIpPrefixInvalid"
  | "mapExists"
  | "nbmaRequired"
  | "nbmaInvalid"
  | "nbmaWordInvalid"
  | "nhsTunnelIpInvalid"
  | "nhsExists"
  | "nhsNbmaInvalid"
  | "networkRequired"
  | "networkInvalid"
  | "dynamicMapExists"
  | "domainRequired"
  | "domainInvalid"
  | "targetRequired"
  | "targetInvalid"
  | "targetExists";

/**
 * A keyed error under `validation`. A range key carries the served bounds,
 * `value` the rejected entry and `keywords` the served keyword list.
 */
export interface NhrpProblem {
  key: NhrpProblemKey;
  min?: number;
  max?: number;
  value?: string;
  keywords?: string[];
}

function problem(key: NhrpProblemKey, extra: Omit<NhrpProblem, "key"> = {}): NhrpProblem {
  return { key, ...extra };
}

/**
 * Blank removes the pass phrase. The mask stands for the stored one, so it
 * only means "keep" on a tunnel that has one; typed text equal to it would
 * never be sent. On a tunnel with a stored one, text that contains the mask
 * is the loaded mask with something typed or pasted around it (or cannot be
 * told from that), so it is refused, never altered or sent.
 */
function passPhraseProblem(original: NhrpTunnel | null, value: string): NhrpProblem | null {
  if (!value) return null;
  if (value === MASKED_SECRET) return original?.authentication ? null : problem("passPhraseMask");
  if (original?.authentication && value.includes(MASKED_SECRET)) {
    return problem("passPhraseRetype");
  }
  return isPassPhrase(value) ? null : problem("passPhraseInvalid", { max: PASS_PHRASE_MAX_BYTES });
}

/** A holding time the lab does not range-check (1.4): blank, or digits of any length. */
function holdingTimeInvalid(value: string): NhrpProblem | null {
  return Number.isNaN(parseWhole(value)) ? problem("holdingTimeInvalid") : null;
}

/** The served range when the lab has one; a whole number where it does not check (1.4). */
function holdingTimeProblem(caps: Pick<Caps, "ranges">, value: string): NhrpProblem | null {
  if (!pimRange<NhrpRangeKey>(caps, "holding_time")) return holdingTimeInvalid(value);
  return rangeProblem<NhrpRangeKey, NhrpProblemKey>(caps, "holding_time", "holdingTimeRange", value);
}

/** A new value is a served keyword or an address; only a leaf that takes addresses has free entry. */
function multicastProblem(values: string[], caps: Caps): NhrpProblem | null {
  if (!caps.multicast_address) return null;
  const keywords = caps.values.multicast;
  const bad = values.find((value) => !keywords.includes(value) && !isIPAddress(value));
  return bad === undefined ? null : problem("multicastAddressInvalid", { value: bad, keywords });
}

/**
 * Blocks a tunnel save the device would reject. `original` null is an Add:
 * the picker offers only `tun<N>` interfaces NHRP does not use yet. A leaf
 * this device lacks is hidden, so it is neither checked nor sent.
 */
export function nhrpTunnelProblem(
  original: NhrpTunnel | null,
  draft: NhrpTunnelDraft,
  caps: Caps,
): NhrpProblem | null {
  const d = normalizeTunnel(draft);
  const before = normalizeTunnel(nhrpTunnelDraft(original));
  if (!original && !d.name) return problem("tunnelRequired");
  const stored = keyed(before.multicast);
  return first(
    passPhraseProblem(original, d.authentication),
    d.holdingTime === before.holdingTime ? null : holdingTimeProblem(caps, d.holdingTime),
    caps.features.mtu.supported && d.mtu !== before.mtu
      ? rangeProblem<NhrpRangeKey, NhrpProblemKey>(caps, "mtu", "mtuRange", d.mtu)
      : null,
    caps.features.network_id.supported && d.networkId !== before.networkId
      ? rangeProblem<NhrpRangeKey, NhrpProblemKey>(caps, "network_id", "networkIdRange", d.networkId)
      : null,
    multicastProblem(d.multicast.filter((value) => !stored.has(canonicalPrefix(value))), caps),
  );
}

/** `changed` false is the stored value of an edit, which is not sent. */
function mapNbmaProblem(nbma: string, changed: boolean, caps: Caps): NhrpProblem | null {
  const keywords = caps.values.map_nbma;
  if (!nbma) return caps.map_nbma_required ? problem("nbmaRequired") : null;
  if (!changed) return null;
  if (!caps.typed_addresses) return isWord(nbma) ? null : problem("nbmaWordInvalid");
  return keywords.includes(nbma) || isIPv4Address(nbma) ? null : problem("nbmaInvalid", { keywords });
}

/** Blocks a map save the device would reject; an Add also rejects a tunnel IP the tunnel already maps. */
export function nhrpMapProblem(
  tunnel: Pick<NhrpTunnel, "maps">,
  original: NhrpMapEntry | null,
  draft: NhrpMapDraft,
  caps: Caps,
): NhrpProblem | null {
  const d = normalizeMap(draft);
  if (!original) {
    if (!d.tunnelIp) return problem("tunnelIpRequired");
    if (caps.map_prefix_length) {
      if (!isIPv4Address(d.tunnelIp) && !isIpv4WithLength(d.tunnelIp)) return problem("mapTunnelIpPrefixInvalid");
    } else if (!isIPv4Address(d.tunnelIp)) {
      return problem("mapTunnelIpInvalid");
    }
    if (tunnel.maps.some((map) => pimText(map.tunnel_ip) === d.tunnelIp)) return problem("mapExists");
  }
  return mapNbmaProblem(d.nbma, d.nbma !== normalizeMap(nhrpMapDraft(original)).nbma, caps);
}

/** Blocks an NHS save the device would reject: the tunnel IP is a served keyword or IPv4, each NBMA an address. */
export function nhrpNhsProblem(
  tunnel: Pick<NhrpTunnel, "nhs_entries">,
  original: NhrpNhsEntry | null,
  draft: NhrpNhsDraft,
  caps: Caps,
): NhrpProblem | null {
  const d = normalizeNhs(draft);
  if (!original) {
    const keywords = caps.values.nhs_tunnel_ip;
    if (!d.tunnelIp) return problem("tunnelIpRequired");
    if (!keywords.includes(d.tunnelIp) && !isIPv4Address(d.tunnelIp)) return problem("nhsTunnelIpInvalid", { keywords });
    if (tunnel.nhs_entries.some((nhs) => pimText(nhs.tunnel_ip) === d.tunnelIp)) return problem("nhsExists");
  }
  // A stored address is not sent again, so it is not checked.
  const stored = keyed(original?.nbma_addresses ?? []);
  const bad = d.nbmaAddresses.find((address) => !stored.has(canonicalPrefix(address)) && !isIPAddress(address));
  return bad === undefined ? null : problem("nhsNbmaInvalid", { value: bad });
}

/** Blocks a dynamic map save the device would reject: the domain name is required with the network. */
export function nhrpDynamicMapProblem(
  tunnel: Pick<NhrpTunnel, "dynamic_maps">,
  original: NhrpDynamicMap | null,
  draft: NhrpDynamicMapDraft,
): NhrpProblem | null {
  const d = normalizeDynamicMap(draft);
  if (!original) {
    if (!d.network) return problem("networkRequired");
    if (!isIpv4WithLength(d.network)) return problem("networkInvalid");
    if (tunnel.dynamic_maps.some((map) => pimText(map.network) === d.network)) return problem("dynamicMapExists");
  }
  if (!d.nbmaDomainName) return problem("domainRequired");
  if (d.nbmaDomainName === normalizeDynamicMap(nhrpDynamicMapDraft(original)).nbmaDomainName) return null;
  return isWord(d.nbmaDomainName) ? null : problem("domainInvalid");
}

/** Blocks a shortcut target save the device would reject; the holding time is optional. */
export function nhrpShortcutTargetProblem(
  tunnel: Pick<NhrpTunnel, "shortcut_targets">,
  original: NhrpShortcutTarget | null,
  draft: NhrpShortcutTargetDraft,
): NhrpProblem | null {
  const d = normalizeShortcutTarget(draft);
  if (!original) {
    if (!d.target) return problem("targetRequired");
    if (!isIpv4WithLength(d.target)) return problem("targetInvalid");
    if (tunnel.shortcut_targets.some((target) => pimText(target.target) === d.target)) return problem("targetExists");
  }
  // The node is 1.4-only, where the lab does not check the value; a stored one is not sent again.
  if (d.holdingTime === normalizeShortcutTarget(nhrpShortcutTargetDraft(original)).holdingTime) return null;
  return holdingTimeInvalid(d.holdingTime);
}

// ============================================================================
// Emits
// ============================================================================

/** The mask is never sent: unchanged keeps the stored pass phrase, blank deletes it, new text sets it. */
function passPhraseOps(ops: Op[], tunnel: string, original: NhrpTunnel | null, value: string): void {
  if (value === MASKED_SECRET) return;
  if (!value) {
    if (original?.authentication) ops.push({ op: "delete_authentication", value: tunnel });
    return;
  }
  ops.push({ op: "set_authentication", value: `${tunnel},${value}` });
}

/**
 * A multi-value leaf: set what was added, delete what was removed, and send
 * `deleteAllOp` when the list was emptied. Values compare on their
 * `canonicalPrefix` key (lowercased, IPv6 expanded); a delete names the stored text.
 */
function listOps(
  ops: Op[],
  setOp: string,
  deleteOp: string,
  deleteAllOp: string,
  target: string,
  before: string[],
  after: string[],
): void {
  const stored = keyed(before);
  const wanted = keyed(after);
  if (wanted.size === 0) {
    if (stored.size > 0) ops.push({ op: deleteAllOp, value: target });
    return;
  }
  for (const [key, value] of stored) {
    if (!wanted.has(key)) ops.push({ op: deleteOp, value: `${target},${value}` });
  }
  for (const [key, value] of wanted) {
    if (!stored.has(key)) ops.push({ op: setOp, value: `${target},${value}` });
  }
}

function multicastOps(ops: Op[], tunnel: string, before: string[], after: string[], caps: Caps): void {
  if (caps.multicast_multi) {
    listOps(ops, "set_multicast", "delete_multicast", "delete_all_multicast", tunnel, before, after);
    return;
  }
  // One value: a set replaces it, so a switch sends no delete.
  const value = after[0] ?? "";
  if (!value) {
    if (before.length > 0) ops.push({ op: "delete_all_multicast", value: tunnel });
  } else if (before.length !== 1 || canonicalPrefix(before[0]) !== canonicalPrefix(value)) {
    ops.push({ op: "set_multicast", value: `${tunnel},${value}` });
  }
}

/** The ops that turn `original` (null for an Add) into `draft`. */
export function nhrpTunnelOps(original: NhrpTunnel | null, draft: NhrpTunnelDraft, caps: Caps): Op[] {
  const d = normalizeTunnel(draft);
  const before = normalizeTunnel(nhrpTunnelDraft(original));
  const name = original?.name ?? d.name;
  const features = caps.features;
  const ops: Op[] = [];

  if (!original) ops.push({ op: "set_tunnel", value: name });
  passPhraseOps(ops, name, original, d.authentication);
  leaf(ops, "set_holding_time", "delete_holding_time", name, before.holdingTime, d.holdingTime);
  if (features.mtu.supported) leaf(ops, "set_mtu", "delete_mtu", name, before.mtu, d.mtu);
  if (features.network_id.supported) {
    leaf(ops, "set_network_id", "delete_network_id", name, before.networkId, d.networkId);
  }
  multicastOps(ops, name, before.multicast, d.multicast, caps);
  flag(ops, "set_redirect", "delete_redirect", name, before.redirect, d.redirect);
  flag(ops, "set_shortcut", "delete_shortcut", name, before.shortcut, d.shortcut);
  if (features.non_caching.supported) {
    flag(ops, "set_non_caching", "delete_non_caching", name, before.nonCaching, d.nonCaching);
  }
  if (features.shortcut_destination.supported) {
    flag(ops, "set_shortcut_destination", "delete_shortcut_destination",
      name, before.shortcutDestination, d.shortcutDestination);
  }
  if (features.registration_no_unique.supported) {
    flag(ops, "set_registration_no_unique", "delete_registration_no_unique",
      name, before.registrationNoUnique, d.registrationNoUnique);
  }
  return ops;
}

/** The last tunnel goes with the protocol: its own delete fails on 1.5 and leaves a bare node on 1.4. */
export function nhrpDeleteTunnelOps(config: Pick<NhrpConfig, "tunnels">, name: string): Op[] {
  return config.tunnels.some((tunnel) => tunnel.name !== name)
    ? [{ op: "delete_tunnel", value: name }]
    : nhrpRemoveOps();
}

/** `delete protocols nhrp`: every tunnel, also a bare node. */
export function nhrpRemoveOps(): Op[] {
  return [{ op: "delete_nhrp" }];
}

/**
 * The ops that turn `original` (null for an Add) into `draft` under `tunnel`.
 * Where the NBMA leaf is required it is only ever set; the check blocks a
 * blank one before the emit.
 */
export function nhrpMapOps(tunnel: string, original: NhrpMapEntry | null, draft: NhrpMapDraft, caps: Caps): Op[] {
  const d = normalizeMap(draft);
  const before = normalizeMap(nhrpMapDraft(original));
  const target = `${tunnel},${original?.tunnel_ip ?? d.tunnelIp}`;
  const ops: Op[] = [];

  if (!original) ops.push({ op: "set_map", value: target });
  if (d.nbma !== before.nbma) {
    if (d.nbma) ops.push({ op: "set_map_nbma", value: `${target},${d.nbma}` });
    else if (!caps.map_nbma_required) ops.push({ op: "delete_map_nbma", value: target });
  }
  if (caps.features.map_cisco.supported) {
    flag(ops, "set_map_cisco", "delete_map_cisco", target, before.cisco, d.cisco);
  }
  if (caps.features.map_register.supported) {
    flag(ops, "set_map_register", "delete_map_register", target, before.register, d.register);
  }
  return ops;
}

/** The last map of a tunnel goes with the `map` node, so no empty node stays behind. */
export function nhrpDeleteMapOps(tunnel: Pick<NhrpTunnel, "name" | "maps">, tunnelIp: string): Op[] {
  return tunnel.maps.some((map) => map.tunnel_ip !== tunnelIp)
    ? [{ op: "delete_map", value: `${tunnel.name},${tunnelIp}` }]
    : [{ op: "delete_all_maps", value: tunnel.name }];
}

/** The ops that turn `original` (null for an Add) into `draft`; nothing where the device has no `nhs`. */
export function nhrpNhsOps(tunnel: string, original: NhrpNhsEntry | null, draft: NhrpNhsDraft, caps: Caps): Op[] {
  if (!caps.features.nhs.supported) return [];
  const d = normalizeNhs(draft);
  const before = normalizeNhs(nhrpNhsDraft(original));
  const target = `${tunnel},${original?.tunnel_ip ?? d.tunnelIp}`;
  const ops: Op[] = [];

  if (!original) ops.push({ op: "set_nhs", value: target });
  listOps(ops, "set_nhs_nbma", "delete_nhs_nbma", "delete_nhs_all_nbma", target, before.nbmaAddresses, d.nbmaAddresses);
  return ops;
}

/** The last NHS of a tunnel goes with the `nhs` node, so no empty node stays behind. */
export function nhrpDeleteNhsOps(tunnel: Pick<NhrpTunnel, "name" | "nhs_entries">, tunnelIp: string): Op[] {
  return tunnel.nhs_entries.some((nhs) => nhs.tunnel_ip !== tunnelIp)
    ? [{ op: "delete_nhs", value: `${tunnel.name},${tunnelIp}` }]
    : [{ op: "delete_all_nhs", value: tunnel.name }];
}

/** The domain name is required, so it is only ever set; nothing where the device has no `dynamic-map`. */
export function nhrpDynamicMapOps(
  tunnel: string,
  original: NhrpDynamicMap | null,
  draft: NhrpDynamicMapDraft,
  caps: Caps,
): Op[] {
  if (!caps.features.dynamic_map.supported) return [];
  const d = normalizeDynamicMap(draft);
  const before = normalizeDynamicMap(nhrpDynamicMapDraft(original));
  const target = `${tunnel},${original?.network ?? d.network}`;
  const ops: Op[] = [];

  if (!original) ops.push({ op: "set_dynamic_map", value: target });
  if (d.nbmaDomainName && d.nbmaDomainName !== before.nbmaDomainName) {
    ops.push({ op: "set_dynamic_map_nbma_domain", value: `${target},${d.nbmaDomainName}` });
  }
  return ops;
}

export function nhrpDeleteDynamicMapOps(tunnel: string, network: string): Op[] {
  return [{ op: "delete_dynamic_map", value: `${tunnel},${network}` }];
}

/** The ops that turn `original` (null for an Add) into `draft`; nothing where the device has no `shortcut-target`. */
export function nhrpShortcutTargetOps(
  tunnel: string,
  original: NhrpShortcutTarget | null,
  draft: NhrpShortcutTargetDraft,
  caps: Caps,
): Op[] {
  if (!caps.features.shortcut_target.supported) return [];
  const d = normalizeShortcutTarget(draft);
  const before = normalizeShortcutTarget(nhrpShortcutTargetDraft(original));
  const target = `${tunnel},${original?.target ?? d.target}`;
  const ops: Op[] = [];

  if (!original) ops.push({ op: "set_shortcut_target", value: target });
  leaf(ops, "set_shortcut_target_holding_time", "delete_shortcut_target_holding_time",
    target, before.holdingTime, d.holdingTime);
  return ops;
}

export function nhrpDeleteShortcutTargetOps(tunnel: string, target: string): Op[] {
  return [{ op: "delete_shortcut_target", value: `${tunnel},${target}` }];
}
