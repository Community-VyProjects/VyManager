import type {
  FirewallZone,
  ZoneBatchOperation,
  ZoneFromPolicy,
  ZoneIntraFiltering,
  ZonesCapabilities,
} from "./types/firewall-zones";

/** Lab zone and ruleset name syntax (VyOS 1.4 and 1.5), ASCII only. */
const ZONE_NAME_PATTERN = /^[a-zA-Z0-9][\w\-.]*$/;

/** The local zone /provision creates with the first zone when the device has none. */
export const NEW_LOCAL_ZONE = "LOCAL";

/** Whether provisioning the next zone also creates the local zone `NEW_LOCAL_ZONE` (no zone yet). */
export function provisionCreatesLocal(zones: FirewallZone[]): boolean {
  return zones.length === 0;
}

// ============================================================================
// Drafts
// ============================================================================

export interface ZoneDraft {
  /** Checked as typed: a padded name is rejected, never trimmed. */
  name: string;
  description: string;
  /** "" leaves the leaf unset (the device default). */
  defaultAction: string;
  defaultLog: boolean;
  interfaces: string[];
  vrfs: string[];
  /** 1.5 `default-firewall name`; "" when unset. */
  defaultFirewallName: string;
  /** 1.5 `default-firewall ipv6-name`; "" when unset. */
  defaultFirewallIpv6Name: string;
}

export interface ZoneFromDraft {
  fromZone: string;
  firewallName: string;
  firewallIpv6Name: string;
}

export type IntraZoneMode = "none" | "action" | "rulesets";

export interface IntraZoneDraft {
  mode: IntraZoneMode;
  action: string;
  firewallName: string;
  firewallIpv6Name: string;
}

export type ZoneProblem =
  | "nameRequired"
  | "nameInvalid"
  | "nameExists"
  | "memberRequired"
  | "memberInUse";

export type IntraZoneProblem = "rulesetRequired";

export function zoneDraft(zone: FirewallZone | null | undefined): ZoneDraft {
  return {
    name: zone?.name ?? "",
    description: zone?.description ?? "",
    defaultAction: zone?.default_action ?? "",
    defaultLog: zone?.default_log ?? false,
    interfaces: [...(zone?.interfaces ?? [])],
    vrfs: [...(zone?.vrfs ?? [])],
    defaultFirewallName: zone?.default_firewall?.name ?? "",
    defaultFirewallIpv6Name: zone?.default_firewall?.ipv6_name ?? "",
  };
}

export function fromPolicyDraft(fromZone: string, policy: ZoneFromPolicy | null | undefined): ZoneFromDraft {
  return {
    fromZone,
    firewallName: policy?.firewall_name ?? "",
    firewallIpv6Name: policy?.firewall_ipv6_name ?? "",
  };
}

export function intraZoneDraft(intra: ZoneIntraFiltering | null | undefined): IntraZoneDraft {
  const action = intra?.action ?? "";
  const firewallName = intra?.firewall_name ?? "";
  const firewallIpv6Name = intra?.firewall_ipv6_name ?? "";
  const mode: IntraZoneMode = action ? "action" : firewallName || firewallIpv6Name ? "rulesets" : "none";
  return { mode, action, firewallName, firewallIpv6Name };
}

// ============================================================================
// Normalizer (one for the checks and the emits)
// ============================================================================

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function names(values: string[]): string[] {
  const out: string[] = [];
  for (const raw of values) {
    const value = raw.trim();
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

interface NormalizedZone {
  name: string;
  description: string;
  defaultAction: string;
  defaultLog: boolean;
  interfaces: string[];
  vrfs: string[];
  defaultFirewallName: string;
  defaultFirewallIpv6Name: string;
}

function normalizeZoneDraft(draft: ZoneDraft): NormalizedZone {
  return {
    name: draft.name,
    description: text(draft.description),
    defaultAction: text(draft.defaultAction),
    defaultLog: draft.defaultLog,
    interfaces: names(draft.interfaces),
    vrfs: names(draft.vrfs),
    defaultFirewallName: text(draft.defaultFirewallName),
    defaultFirewallIpv6Name: text(draft.defaultFirewallIpv6Name),
  };
}

function normalizeFrom(draft: ZoneFromDraft) {
  return {
    fromZone: text(draft.fromZone),
    firewallName: text(draft.firewallName),
    firewallIpv6Name: text(draft.firewallIpv6Name),
  };
}

/** Only the leaves of the chosen mode survive. */
function normalizeIntra(draft: IntraZoneDraft) {
  return {
    action: draft.mode === "action" ? text(draft.action) : "",
    firewallName: draft.mode === "rulesets" ? text(draft.firewallName) : "",
    firewallIpv6Name: draft.mode === "rulesets" ? text(draft.firewallIpv6Name) : "",
  };
}

// ============================================================================
// Save checks
// ============================================================================

/**
 * The first reason the lab would reject this create (original null) or edit,
 * or null. `name` is the offending member for `memberInUse`.
 */
export function zoneProblem(
  original: FirewallZone | null,
  draft: ZoneDraft,
  zones: FirewallZone[]
): { problem: ZoneProblem; name?: string } | null {
  const next = normalizeZoneDraft(draft);
  if (!original) {
    if (!next.name.trim()) return { problem: "nameRequired" };
    if (!ZONE_NAME_PATTERN.test(next.name)) return { problem: "nameInvalid" };
    if (zones.some((zone) => zone.name === next.name)) return { problem: "nameExists" };
    if (provisionCreatesLocal(zones) && next.name === NEW_LOCAL_ZONE) return { problem: "nameExists" };
  }
  if (original?.local_zone) return null;
  if (next.interfaces.length + next.vrfs.length === 0) return { problem: "memberRequired" };
  const self = original?.name ?? next.name;
  const others = zones.filter((zone) => zone.name !== self);
  const addedInterfaces = next.interfaces.filter((name) => !original?.interfaces.includes(name));
  const addedVrfs = next.vrfs.filter((name) => !original?.vrfs.includes(name));
  for (const member of addedInterfaces) {
    if (others.some((zone) => zone.interfaces.includes(member))) return { problem: "memberInUse", name: member };
  }
  for (const member of addedVrfs) {
    if (others.some((zone) => zone.vrfs.includes(member))) return { problem: "memberInUse", name: member };
  }
  return null;
}

export function intraZoneProblem(draft: IntraZoneDraft): IntraZoneProblem | null {
  const next = normalizeIntra(draft);
  if (draft.mode === "rulesets" && !next.firewallName && !next.firewallIpv6Name) return "rulesetRequired";
  return null;
}

// ============================================================================
// Emits
// ============================================================================

/**
 * A single-value leaf: a change emits only the set (the set replaces the old
 * value); a clear emits the delete, and only when the leaf was set.
 */
function leaf(
  ops: ZoneBatchOperation[],
  before: string,
  after: string,
  set: (value: string) => ZoneBatchOperation,
  remove: ZoneBatchOperation
): void {
  if (after === before) return;
  if (after) ops.push(set(after));
  else if (before) ops.push(remove);
}

function list(
  ops: ZoneBatchOperation[],
  before: string[],
  after: string[],
  setOp: string,
  deleteOp: string
): void {
  for (const value of before) {
    if (!after.includes(value)) ops.push({ op: deleteOp, value });
  }
  for (const value of after) {
    if (!before.includes(value)) ops.push({ op: setOp, value });
  }
}

/** Batch ops that turn a configured zone into `draft` (one commit). */
export function zoneUpdateOps(
  original: FirewallZone,
  draft: ZoneDraft,
  caps: ZonesCapabilities | null
): ZoneBatchOperation[] {
  const before = normalizeZoneDraft(zoneDraft(original));
  const after = normalizeZoneDraft(draft);
  const ops: ZoneBatchOperation[] = [];

  leaf(ops, before.description, after.description,
    (value) => ({ op: "set_zone_description", value }), { op: "delete_zone_description" });
  leaf(ops, before.defaultAction, after.defaultAction,
    (value) => ({ op: "set_zone_default_action", value }), { op: "delete_zone_default_action" });
  if (after.defaultLog !== before.defaultLog) {
    ops.push({ op: after.defaultLog ? "set_zone_default_log" : "delete_zone_default_log" });
  }

  list(ops, before.interfaces, after.interfaces, "set_zone_interface", "delete_zone_interface");
  list(ops, before.vrfs, after.vrfs, "set_zone_vrf", "delete_zone_vrf");

  if (caps?.features.default_firewall.supported) {
    if (!after.defaultFirewallName && !after.defaultFirewallIpv6Name) {
      // The lab rejects a default-firewall with no name left: drop the node.
      if (before.defaultFirewallName || before.defaultFirewallIpv6Name) {
        ops.push({ op: "delete_zone_default_firewall" });
      }
    } else {
      leaf(ops, before.defaultFirewallName, after.defaultFirewallName,
        (value) => ({ op: "set_zone_default_firewall_name", value }),
        { op: "delete_zone_default_firewall_name" });
      leaf(ops, before.defaultFirewallIpv6Name, after.defaultFirewallIpv6Name,
        (value) => ({ op: "set_zone_default_firewall_ipv6_name", value }),
        { op: "delete_zone_default_firewall_ipv6_name" });
    }
  }

  return ops;
}

/**
 * Batch ops (on the destination zone) that turn its `from <zone>` entry
 * (null when absent) into `draft`. Clearing both rulesets removes the entry.
 */
export function fromPolicyOps(original: ZoneFromPolicy | null, draft: ZoneFromDraft): ZoneBatchOperation[] {
  const after = normalizeFrom(draft);
  const from = original?.from_zone ?? after.fromZone;
  if (!after.firewallName && !after.firewallIpv6Name) {
    return original ? [{ op: "delete_zone_from", value: from }] : [];
  }
  const ops: ZoneBatchOperation[] = original ? [] : [{ op: "set_zone_from", value: from }];
  leaf(ops, text(original?.firewall_name), after.firewallName,
    (value) => ({ op: "set_zone_from_firewall_name", value: `${from}:${value}` }),
    { op: "delete_zone_from_firewall_name", value: from });
  leaf(ops, text(original?.firewall_ipv6_name), after.firewallIpv6Name,
    (value) => ({ op: "set_zone_from_firewall_ipv6_name", value: `${from}:${value}` }),
    { op: "delete_zone_from_firewall_ipv6_name", value: from });
  return ops;
}

/**
 * Batch ops that turn a zone's intra-zone filtering (null when absent) into
 * `draft`. Clearing every leaf removes the node.
 */
export function intraZoneOps(original: ZoneIntraFiltering | null, draft: IntraZoneDraft): ZoneBatchOperation[] {
  const after = normalizeIntra(draft);
  if (!after.action && !after.firewallName && !after.firewallIpv6Name) {
    return original ? [{ op: "delete_zone_intra_zone_filtering" }] : [];
  }
  const ops: ZoneBatchOperation[] = [];
  leaf(ops, text(original?.action), after.action,
    (value) => ({ op: "set_zone_intra_zone_action", value }),
    { op: "delete_zone_intra_zone_action" });
  leaf(ops, text(original?.firewall_name), after.firewallName,
    (value) => ({ op: "set_zone_intra_zone_firewall_name", value }),
    { op: "delete_zone_intra_zone_firewall_name" });
  leaf(ops, text(original?.firewall_ipv6_name), after.firewallIpv6Name,
    (value) => ({ op: "set_zone_intra_zone_firewall_ipv6_name", value }),
    { op: "delete_zone_intra_zone_firewall_ipv6_name" });
  return ops;
}

/**
 * `/provision` body for a new zone. An unset default action stays unset on the
 * device; the default-firewall rulesets go only where the device has them (1.5).
 */
export function zoneProvisionRequest(
  draft: ZoneDraft,
  existingZones: string[],
  isFirstZone: boolean,
  caps: ZonesCapabilities | null
) {
  const next = normalizeZoneDraft(draft);
  const defaultFirewall = caps?.features.default_firewall.supported ?? false;
  return {
    zone_name: next.name,
    description: next.description || null,
    ...(next.defaultAction ? { default_action: next.defaultAction } : {}),
    default_log: next.defaultLog,
    interfaces: next.interfaces,
    vrfs: next.vrfs,
    ...(defaultFirewall && next.defaultFirewallName ? { default_firewall_name: next.defaultFirewallName } : {}),
    ...(defaultFirewall && next.defaultFirewallIpv6Name
      ? { default_firewall_ipv6_name: next.defaultFirewallIpv6Name }
      : {}),
    existing_zones: existingZones,
    is_first_zone: isFirstZone,
  };
}
