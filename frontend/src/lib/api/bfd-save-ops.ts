import type { BfdBatchOperation, BfdConfig, BfdPeer, BfdProfile } from "./bfd";
import { inRange, type NumberRange } from "../validators/number-range";
import { canonicalAddress, isIPAddress } from "../validators/ip-address";
import { isIPv6Address } from "../validators/ipv6-address";
import { isIPv6LinkLocal } from "../validators/ipv6-link-local";

// ============================================================================
// Lab bounds (protocols bfd is the same on VyOS 1.4 and 1.5)
// ============================================================================

export type BfdNumberKey = "transmit" | "receive" | "echoInterval" | "multiplier" | "minimumTtl";

/** `val_help` bounds of every numeric peer and profile leaf. */
export const BFD_RANGES: Record<BfdNumberKey, NumberRange> = {
  transmit: { min: 10, max: 60000 },
  receive: { min: 10, max: 60000 },
  echoInterval: { min: 10, max: 60000 },
  multiplier: { min: 2, max: 255 },
  minimumTtl: { min: 1, max: 254 },
};

/** Lab defaults of an unset interval leaf (`help:` "default: 300" / "default: 3"). */
export const BFD_DEFAULT_INTERVAL = 300;
export const BFD_DEFAULT_MULTIPLIER = 3;

/** `protocols bfd profile` tag syntax on both labs. */
const PROFILE_NAME = /^[-_a-zA-Z0-9]{1,32}$/;

// ============================================================================
// Form fields. The save check and the emit both read them through
// normalize*, so a padded value is checked and sent the same way.
// ============================================================================

export interface BfdTimerFields {
  echoMode: boolean;
  passive: boolean;
  shutdown: boolean;
  transmit: string;
  receive: string;
  echoInterval: string;
  multiplier: string;
  minimumTtl: string;
}

export interface BfdProfileFields extends BfdTimerFields {
  name: string;
}

export interface BfdPeerFields extends BfdTimerFields {
  address: string;
  multihop: boolean;
  profile: string;
  sourceAddress: string;
  sourceInterface: string;
  vrf: string;
}

export type BfdProblem =
  | { key: "addressRequired" }
  | { key: "addressInvalid" }
  | { key: "addressExists"; name: string }
  | { key: "nameRequired" }
  | { key: "nameInvalid" }
  | { key: "nameExists"; name: string }
  | { key: "range"; field: BfdNumberKey; min: number; max: number }
  | { key: "sourceAddressInvalid" }
  | { key: "ipv6SourceAddressRequired" }
  | { key: "linkLocalSourceRequired" }
  | { key: "multihopSourceAddressRequired" }
  | { key: "multihopEchoMode" }
  | { key: "multihopSourceInterface" };

/** A value as the check and the emit read it: trimmed, "" when unset. */
export function bfdText(value: string | number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function timerFields(row: BfdPeer | BfdProfile | null | undefined): BfdTimerFields {
  return {
    echoMode: row?.echo_mode ?? false,
    passive: row?.passive ?? false,
    shutdown: row?.shutdown ?? false,
    transmit: bfdText(row?.interval.transmit),
    receive: bfdText(row?.interval.receive),
    echoInterval: bfdText(row?.interval.echo_interval),
    multiplier: bfdText(row?.interval.multiplier),
    minimumTtl: bfdText(row?.minimum_ttl),
  };
}

export function bfdProfileFields(profile: BfdProfile | null | undefined): BfdProfileFields {
  return { ...timerFields(profile), name: bfdText(profile?.name) };
}

export function bfdPeerFields(peer: BfdPeer | null | undefined): BfdPeerFields {
  return {
    ...timerFields(peer),
    address: bfdText(peer?.address),
    multihop: peer?.multihop ?? false,
    profile: bfdText(peer?.profile),
    sourceAddress: bfdText(peer?.source.address),
    sourceInterface: bfdText(peer?.source.interface),
    vrf: bfdText(peer?.vrf),
  };
}

function normalizeTimers(fields: BfdTimerFields): BfdTimerFields {
  return {
    echoMode: fields.echoMode,
    passive: fields.passive,
    shutdown: fields.shutdown,
    transmit: bfdText(fields.transmit),
    receive: bfdText(fields.receive),
    echoInterval: bfdText(fields.echoInterval),
    multiplier: bfdText(fields.multiplier),
    minimumTtl: bfdText(fields.minimumTtl),
  };
}

function normalizeProfile(fields: BfdProfileFields): BfdProfileFields {
  return { ...normalizeTimers(fields), name: bfdText(fields.name) };
}

/**
 * Minimum TTL exists only for multihop sessions (both labs reject it
 * otherwise), so the peer form keeps it only while multihop is on.
 */
export function bfdPeerMinimumTtl(fields: Pick<BfdPeerFields, "multihop" | "minimumTtl">): string {
  return fields.multihop ? bfdText(fields.minimumTtl) : "";
}

function normalizePeer(fields: BfdPeerFields): BfdPeerFields {
  return {
    ...normalizeTimers(fields),
    minimumTtl: bfdPeerMinimumTtl(fields),
    address: bfdText(fields.address),
    multihop: fields.multihop,
    profile: bfdText(fields.profile),
    sourceAddress: bfdText(fields.sourceAddress),
    sourceInterface: bfdText(fields.sourceInterface),
    vrf: bfdText(fields.vrf),
  };
}

// ============================================================================
// Save checks: what the lab commit rejects (proven on 1.4 and 1.5). The peer
// tag and `source address` are VyOS `ip-address` leaves.
// ============================================================================

function first(...problems: (BfdProblem | null)[]): BfdProblem | null {
  return problems.find((p) => p !== null) ?? null;
}

function timerProblem(fields: BfdTimerFields): BfdProblem | null {
  const keys: BfdNumberKey[] = ["transmit", "receive", "echoInterval", "multiplier", "minimumTtl"];
  for (const field of keys) {
    const range = BFD_RANGES[field];
    if (!inRange(fields[field], range)) return { key: "range", field, ...range };
  }
  return null;
}

/** Profile create or edit; `existing` is every configured profile name. */
export function bfdProfileProblem(
  original: BfdProfile | null,
  updated: BfdProfileFields,
  existing: string[],
): BfdProblem | null {
  const fields = normalizeProfile(updated);
  if (original === null) {
    if (!fields.name) return { key: "nameRequired" };
    if (!PROFILE_NAME.test(fields.name)) return { key: "nameInvalid" };
    if (existing.includes(fields.name)) return { key: "nameExists", name: fields.name };
  }
  return timerProblem(fields);
}

/** Peer create or edit; `existing` is every configured peer address. */
export function bfdPeerProblem(
  original: BfdPeer | null,
  updated: BfdPeerFields,
  existing: string[],
): BfdProblem | null {
  const fields = normalizePeer(updated);
  if (original === null) {
    if (!fields.address) return { key: "addressRequired" };
    if (!isIPAddress(fields.address)) return { key: "addressInvalid" };
    const key = canonicalAddress(fields.address);
    const taken = existing.find((address) => canonicalAddress(address) === key);
    if (taken !== undefined) return { key: "addressExists", name: taken };
  }
  return first(
    timerProblem(fields),
    fields.sourceAddress && !isIPAddress(fields.sourceAddress) ? { key: "sourceAddressInvalid" } : null,
    isIPv6LinkLocal(fields.address) && !(fields.sourceAddress && fields.sourceInterface)
      ? { key: "linkLocalSourceRequired" }
      : null,
    isIPv6Address(fields.address) && !fields.sourceAddress ? { key: "ipv6SourceAddressRequired" } : null,
    fields.multihop && !fields.sourceAddress ? { key: "multihopSourceAddressRequired" } : null,
    fields.multihop && fields.echoMode ? { key: "multihopEchoMode" } : null,
    fields.multihop && fields.sourceInterface ? { key: "multihopSourceInterface" } : null,
  );
}

// ============================================================================
// Emit. A create diffs against null; an edit sets changed leaves and deletes
// cleared ones in the same batch (a set replaces a single value).
// ============================================================================

type Kind = "peer" | "profile";
type Op = BfdBatchOperation;

function flag(ops: Op[], kind: Kind, name: string, leaf: string, before: boolean, after: boolean): void {
  if (before === after) return;
  ops.push({ op: `${after ? "set" : "delete"}_${kind}_${leaf}`, value: name });
}

function leaf(ops: Op[], kind: Kind, name: string, op: string, before: string, after: string): void {
  if (before === after) return;
  if (after) ops.push({ op: `set_${kind}_${op}`, value: `${name},${after}` });
  else ops.push({ op: `delete_${kind}_${op}`, value: name });
}

function timerOps(ops: Op[], kind: Kind, name: string, before: BfdTimerFields, after: BfdTimerFields): void {
  flag(ops, kind, name, "echo_mode", before.echoMode, after.echoMode);
  flag(ops, kind, name, "passive", before.passive, after.passive);
  flag(ops, kind, name, "shutdown", before.shutdown, after.shutdown);
  leaf(ops, kind, name, "interval_transmit", before.transmit, after.transmit);
  leaf(ops, kind, name, "interval_receive", before.receive, after.receive);
  leaf(ops, kind, name, "interval_echo_interval", before.echoInterval, after.echoInterval);
  leaf(ops, kind, name, "interval_multiplier", before.multiplier, after.multiplier);
  leaf(ops, kind, name, "minimum_ttl", before.minimumTtl, after.minimumTtl);
}

export function bfdProfileOps(original: BfdProfile | null, updated: BfdProfileFields): Op[] {
  const after = normalizeProfile(updated);
  const before = bfdProfileFields(original);
  const name = original ? original.name : after.name;
  const ops: Op[] = original ? [] : [{ op: "set_profile", value: name }];
  timerOps(ops, "profile", name, before, after);
  return ops;
}

export function bfdPeerOps(original: BfdPeer | null, updated: BfdPeerFields): Op[] {
  const after = normalizePeer(updated);
  const before = bfdPeerFields(original);
  const name = original ? original.address : after.address;
  const ops: Op[] = original ? [] : [{ op: "set_peer", value: name }];
  timerOps(ops, "peer", name, before, after);
  flag(ops, "peer", name, "multihop", before.multihop, after.multihop);
  leaf(ops, "peer", name, "profile", before.profile, after.profile);
  leaf(ops, "peer", name, "source_address", before.sourceAddress, after.sourceAddress);
  leaf(ops, "peer", name, "source_interface", before.sourceInterface, after.sourceInterface);
  leaf(ops, "peer", name, "vrf", before.vrf, after.vrf);
  return ops;
}

export const bfdDeleteOps = {
  peer: (address: string): Op[] => [{ op: "delete_peer", value: address }],
  profile: (name: string): Op[] => [{ op: "delete_profile", value: name }],
};

/** Peers that name the profile; both labs reject deleting a profile a peer still uses. */
export function bfdProfileUsers(name: string, peers: BfdPeer[]): string[] {
  return peers.filter((peer) => peer.profile === name).map((peer) => peer.address);
}

// ============================================================================
// Page deletes
// ============================================================================

export type BfdDeleteKind = "peer" | "profile";

/** What a page delete removes: a peer address or a profile name. */
export interface BfdDeleteSubject {
  kind: BfdDeleteKind;
  name: string;
}

/** True while the loaded config still holds the subject, so its confirm may stay open. */
export function bfdDeleteSubjectPresent(config: BfdConfig, subject: BfdDeleteSubject): boolean {
  const { name } = subject;
  switch (subject.kind) {
    case "peer": return config.peers.some((peer) => peer.address === name);
    case "profile": return config.profiles.some((profile) => profile.name === name);
  }
}
