import type {
  FirewallZone,
  ZoneBatchOperation,
  ZoneFromPolicy,
  ZoneIntraFiltering,
  ZonesCapabilities,
} from "./types/firewall-zones";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { isRulesetName } from "../validators/tag-name";
import { addedValues, flag, leaf, multi, text, textList } from "../save-ops";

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
  | DescriptionProblemKey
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
    interfaces: textList(draft.interfaces),
    vrfs: textList(draft.vrfs),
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
 * or null. `name` is the offending member for `memberInUse`, `params` the values of a description text.
 */
export function zoneProblem(
  original: FirewallZone | null,
  draft: ZoneDraft,
  zones: FirewallZone[]
): { problem: ZoneProblem; name?: string; params?: Record<string, string | number> } | null {
  const next = normalizeZoneDraft(draft);
  if (!original) {
    if (!next.name.trim()) return { problem: "nameRequired" };
    if (!isRulesetName(next.name)) return { problem: "nameInvalid" };
    if (zones.some((zone) => zone.name === next.name)) return { problem: "nameExists" };
    if (provisionCreatesLocal(zones) && next.name === NEW_LOCAL_ZONE) return { problem: "nameExists" };
  }
  if (next.description !== text(original?.description)) {
    const description = descriptionIssue(next.description);
    if (description) return description;
  }
  if (original?.local_zone) return null;
  if (next.interfaces.length + next.vrfs.length === 0) return { problem: "memberRequired" };
  const self = original?.name ?? next.name;
  const others = zones.filter((zone) => zone.name !== self);
  const addedInterfaces = addedValues(original?.interfaces, next.interfaces);
  const addedVrfs = addedValues(original?.vrfs, next.vrfs);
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

/** Batch ops that turn a configured zone into `draft` (one commit). */
export function zoneUpdateOps(
  original: FirewallZone,
  draft: ZoneDraft,
  caps: ZonesCapabilities | null
): ZoneBatchOperation[] {
  const before = normalizeZoneDraft(zoneDraft(original));
  const after = normalizeZoneDraft(draft);
  const ops: ZoneBatchOperation[] = [];

  leaf(ops, "set_zone_description", "delete_zone_description", before.description, after.description);
  leaf(ops, "set_zone_default_action", "delete_zone_default_action", before.defaultAction, after.defaultAction);
  flag(ops, "set_zone_default_log", "delete_zone_default_log", before.defaultLog, after.defaultLog);

  multi(ops, "set_zone_interface", "delete_zone_interface", before.interfaces, after.interfaces);
  multi(ops, "set_zone_vrf", "delete_zone_vrf", before.vrfs, after.vrfs);

  if (caps?.features.default_firewall.supported) {
    if (!after.defaultFirewallName && !after.defaultFirewallIpv6Name) {
      // The lab rejects a default-firewall with no name left: drop the node.
      if (before.defaultFirewallName || before.defaultFirewallIpv6Name) {
        ops.push({ op: "delete_zone_default_firewall" });
      }
    } else {
      leaf(ops, "set_zone_default_firewall_name", "delete_zone_default_firewall_name", before.defaultFirewallName, after.defaultFirewallName);
      leaf(ops, "set_zone_default_firewall_ipv6_name", "delete_zone_default_firewall_ipv6_name", before.defaultFirewallIpv6Name, after.defaultFirewallIpv6Name);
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
  leaf(ops, "set_zone_from_firewall_name", "delete_zone_from_firewall_name",
    original?.firewall_name, after.firewallName, from, ":");
  leaf(ops, "set_zone_from_firewall_ipv6_name", "delete_zone_from_firewall_ipv6_name",
    original?.firewall_ipv6_name, after.firewallIpv6Name, from, ":");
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
  leaf(ops, "set_zone_intra_zone_action", "delete_zone_intra_zone_action", original?.action, after.action);
  leaf(ops, "set_zone_intra_zone_firewall_name", "delete_zone_intra_zone_firewall_name", original?.firewall_name, after.firewallName);
  leaf(ops, "set_zone_intra_zone_firewall_ipv6_name", "delete_zone_intra_zone_firewall_ipv6_name", original?.firewall_ipv6_name, after.firewallIpv6Name);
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
