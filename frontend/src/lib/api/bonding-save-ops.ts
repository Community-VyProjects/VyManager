/**
 * Batch ops and save checks for the bonding (link aggregation) interface.
 *
 * The interface has ethernet's shared interface-level leaves and, on devices
 * that have it, ethernet's `eapol`; the form, the normalizer, the emit and the
 * checks of those leaves are the ethernet ones (`ethernet-save-ops.ts`). Only
 * the bond's own leaves (mode, hashing, LACP, link monitoring, members,
 * primary, system MAC, ARP monitor, EVPN) and its own rules live here. Its
 * vif, vif-s and vif-c sub-interfaces are saved by the shared VLAN save-ops.
 *
 * A create starts with the bare `set_interface`, which commits alone.
 * `delete_eapol_certificate` is never emitted: the certificate cannot be
 * deleted while other EAPoL leaves stay, so clearing it removes the node.
 */
import {
  ETHERNET_SUB_RULES,
  Emitter,
  eapolForm,
  eapolOps,
  eapolProblem,
  mtuBelowVlanProblem,
  mtuNeedsIpv6OffProblem,
  normalizeEapol,
  normalizeList,
  normalizeSub,
  problem as sharedProblem,
  subForm,
  subOps,
  subProblem,
  withDrafts,
  type EapolForm,
  type EthernetProblem,
  type ProblemArea,
  type SubDrafts,
  type SubForm,
  type SubInterfaceCapabilities,
} from "./ethernet-save-ops";
import { inRange, type NumberRange } from "../validators/number-range";
import { isIPv4Address } from "../validators/ipv4-address";
import { withPendingValue } from "../multi-value-pending";
import type { EthernetOp } from "./types/ethernet";
import type { BondingCapabilities, BondingFeature, BondingInterface } from "./bonding";
import { isMacAddress } from "../validators/mac-address";

/** The lab tag regex of `interfaces bonding`. */
const NAME_RE = /^bond[0-9]+$/;

/** The only mode in which the device takes a `system-mac`. */
const SYSTEM_MAC_MODE = "802.3ad";

/** Modes in which the device refuses an ARP monitor interval above 0. */
const ARP_INTERVAL_REFUSED_MODES: readonly string[] = ["802.3ad", "adaptive-load-balance", "transmit-load-balance"];

/** Modes in which the device takes a `primary` member. */
const PRIMARY_MODES: readonly string[] = ["active-backup", "transmit-load-balance", "adaptive-load-balance"];

/** An EVPN Ethernet Segment id written as ten hex bytes; otherwise it is a number. */
const ES_ID_BYTES_RE = /^[0-9a-fA-F]{2}(:[0-9a-fA-F]{2}){9}$/;

type Caps = BondingCapabilities | null | undefined;

/** True only when the device reports the version-only leaf. */
export function bondingSupports(caps: Caps, feature: BondingFeature): boolean {
  return caps?.features?.[feature]?.supported === true;
}

/** The value the device uses while the leaf is unset (empty until capabilities load). */
export function bondingDefault(caps: Caps, leaf: keyof BondingCapabilities["defaults"]): string {
  return caps?.defaults?.[leaf] || "";
}

/**
 * The sub-interface capabilities of a bond and of its VLANs (the VLAN dialogs
 * read them through the page's bond parent tab). Every value list and bound
 * comes from the bonding capabilities; the ethernet verify rules hold at every
 * level.
 */
export function bondingSubCapabilities(caps: Caps): SubInterfaceCapabilities | null {
  if (!caps) return null;
  return {
    supports: {
      dhcpv6_no_request_dns: bondingSupports(caps, "dhcpv6_no_request_dns"),
      dhcpv6_no_request_domain_name: bondingSupports(caps, "dhcpv6_no_request_domain_name"),
      ipv6_interface_identifier: bondingSupports(caps, "ipv6_interface_identifier"),
      ipv6_address_node: true,
      prefix_delegation: true,
    },
    values: caps.values,
    ranges: caps.ranges,
    separator: ":",
    rules: ETHERNET_SUB_RULES,
    addressIpv6Network: bondingSupports(caps, "address_ipv6_network"),
  };
}

// ============================================================================
// Form
// ============================================================================

export interface BondingForm extends SubForm {
  name: string;
  mode: string;
  hash_policy: string;
  lacp_rate: string;
  min_links: string;
  mii_mon_interval: string;
  primary: string;
  system_mac: string;
  members: string[];
  arp_monitor: { interval: string; targets: string[] };
  evpn: { es_df_pref: string; es_id: string; es_sys_mac: string; uplink: boolean };
  eapol: EapolForm;
}

/** The dialog's starting form: the loaded interface, or a new one. */
export function bondingForm(existing: BondingInterface | null): BondingForm {
  return {
    ...subForm(existing),
    name: existing?.name ?? "",
    mode: existing?.mode ?? "",
    hash_policy: existing?.hash_policy ?? "",
    lacp_rate: existing?.lacp_rate ?? "",
    min_links: existing?.min_links ?? "",
    mii_mon_interval: existing?.mii_mon_interval ?? "",
    primary: existing?.primary ?? "",
    system_mac: existing?.system_mac ?? "",
    members: [...(existing?.members ?? [])],
    arp_monitor: {
      interval: existing?.arp_monitor?.interval ?? "",
      targets: [...(existing?.arp_monitor?.targets ?? [])],
    },
    evpn: {
      es_df_pref: existing?.evpn?.es_df_pref ?? "",
      es_id: existing?.evpn?.es_id ?? "",
      es_sys_mac: existing?.evpn?.es_sys_mac ?? "",
      uplink: existing?.evpn?.uplink ?? false,
    },
    eapol: eapolForm(existing?.eapol),
  };
}

/** Add-box text typed but not added: the shared lists and the ARP monitor targets. */
export interface BondingDrafts extends SubDrafts {
  arpTargets: string;
}

export const NO_BONDING_DRAFTS: BondingDrafts = { addresses: "", reject: "", eui64: "", arpTargets: "" };

/** The form with each list's pending add-box text merged in. */
export function withBondingDrafts(form: BondingForm, drafts: BondingDrafts): BondingForm {
  const merged = withDrafts(form, drafts);
  return {
    ...merged,
    arp_monitor: { ...merged.arp_monitor, targets: withPendingValue(merged.arp_monitor.targets, drafts.arpTargets) },
  };
}

/**
 * Read by both the save check and the emit: the shared normalizer (it trims
 * the own text leaves too), with every leaf the device lacks left unset, so
 * it is neither checked nor sent. The passphrase is kept as typed: the mask
 * means the stored passphrase stays.
 */
function normalize(form: BondingForm, caps: Caps): BondingForm {
  const n = normalizeSub(form);
  const has = (feature: BondingFeature) => bondingSupports(caps, feature);
  const text = (value: string) => value.trim();
  return {
    ...n,
    members: normalizeList(form.members),
    arp_monitor: { interval: text(form.arp_monitor.interval), targets: normalizeList(form.arp_monitor.targets) },
    evpn: {
      es_df_pref: text(form.evpn.es_df_pref),
      es_id: text(form.evpn.es_id),
      es_sys_mac: text(form.evpn.es_sys_mac),
      uplink: form.evpn.uplink,
    },
    eapol: has("eapol") ? normalizeEapol(form.eapol) : eapolForm(null),
    dhcpv6_options: {
      ...n.dhcpv6_options,
      no_request_dns: has("dhcpv6_no_request_dns") && n.dhcpv6_options.no_request_dns,
      no_request_domain_name: has("dhcpv6_no_request_domain_name") && n.dhcpv6_options.no_request_domain_name,
    },
    ipv6: {
      ...n.ipv6,
      address_interface_identifier: has("ipv6_interface_identifier") ? n.ipv6.address_interface_identifier : "",
    },
  };
}

// ============================================================================
// Member picker
// ============================================================================

/** A configured bond as the member picker reads it. */
export interface BondMembers {
  name: string;
  members: string[];
}

/**
 * The ethernet port names the member picker starts from: the ethernet-type
 * interfaces of the interface list (`/vyos/show/all-interfaces`, readable with
 * bonding read alone) plus the page's ethernet config where it loaded, sorted
 * and without repeats.
 */
export function bondPortNames(shown: { name: string; type: string }[], configured: string[]): string[] {
  const names = new Set([...shown.filter((i) => i.type === "ethernet").map((i) => i.name), ...configured]);
  return [...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/**
 * The ethernet interfaces the member picker offers to `self`: every one that
 * is not a member of another bond or of a bridge. Loaded members stay on the
 * list as chips whatever this returns.
 */
export function bondMemberCandidates(
  ethernet: string[],
  self: string,
  bonds: BondMembers[],
  bridgeMembers: string[],
): string[] {
  const taken = new Set([...bonds.filter((b) => b.name !== self).flatMap((b) => b.members), ...bridgeMembers]);
  return ethernet.filter((name) => !taken.has(name));
}

// ============================================================================
// Emit
// ============================================================================

/**
 * Ops that turn the loaded interface (null: none) into the form. A create
 * starts with the bare `set_interface`; an edit never deletes and re-creates
 * the interface. Members move by a set/delete diff; a member list that ends
 * empty removes the `member` node. An emptied ARP monitor or EVPN section is
 * removed as one node (the last leaf delete leaves a bare node). Run
 * `bondingProblem` first.
 */
export function bondingSaveOps(original: BondingInterface | null, form: BondingForm, caps: Caps): EthernetOp[] {
  const b = normalize(bondingForm(original), caps);
  const a = normalize(form, caps);
  const e = new Emitter("", []);
  if (!original) e.ops.push({ op: "set_interface", args: [] });
  e.leaf("mode", b.mode, a.mode);
  e.leaf("hash_policy", b.hash_policy, a.hash_policy);
  e.leaf("lacp_rate", b.lacp_rate, a.lacp_rate);
  e.leaf("min_links", b.min_links, a.min_links);
  e.leaf("mii_mon_interval", b.mii_mon_interval, a.mii_mon_interval);
  e.leaf("system_mac", b.system_mac, a.system_mac);
  if (b.members.length > 0 && a.members.length === 0) e.del("member");
  else e.multi("member_interface", b.members, a.members);
  e.leaf("primary", b.primary, a.primary);

  subOps(e, b, a, original?.mirror.configured ?? false, true, ETHERNET_SUB_RULES);

  const arpEmpty = (m: BondingForm["arp_monitor"]) => !m.interval && m.targets.length === 0;
  e.section("arp_monitor", arpEmpty(b.arp_monitor), arpEmpty(a.arp_monitor), () => {
    e.leaf("arp_monitor_interval", b.arp_monitor.interval, a.arp_monitor.interval);
    e.multi("arp_monitor_target", b.arp_monitor.targets, a.arp_monitor.targets);
  });

  const evpnEmpty = (v: BondingForm["evpn"]) => !v.es_df_pref && !v.es_id && !v.es_sys_mac && !v.uplink;
  e.section("evpn", evpnEmpty(b.evpn), evpnEmpty(a.evpn), () => {
    e.leaf("evpn_es_df_pref", b.evpn.es_df_pref, a.evpn.es_df_pref);
    e.leaf("evpn_es_id", b.evpn.es_id, a.evpn.es_id);
    e.leaf("evpn_es_sys_mac", b.evpn.es_sys_mac, a.evpn.es_sys_mac);
    e.flag("evpn_uplink", b.evpn.uplink, a.evpn.uplink);
  });

  eapolOps(e, b.eapol, a.eapol, bondingSupports(caps, "eapol") && (original?.eapol.configured ?? false));
  return e.ops;
}

export function bondingDeleteOps(): EthernetOp[] {
  return [{ op: "delete_interface", args: [] }];
}

// ============================================================================
// Save checks
// ============================================================================

/** The dialog area of a problem: the shared tabs, or the bond tab. */
export type BondingArea = ProblemArea | "bond";

/** Own numeric fields whose message is the shared `{field} ... {min} to {max}` line. */
export type BondingRangeField = "minLinks" | "arpMonitorInterval" | "evpnEsDfPref";

export type BondingOwnProblemKey =
  | "namePattern"
  | "alreadyConfigured"
  | "range"
  | "miiMonIntervalRange"
  | "systemMacInvalid"
  | "systemMacMulticast"
  | "systemMacMode"
  | "memberHasAddress"
  | "memberHasVrf"
  | "primaryMode"
  | "primaryNotMember"
  | "arpIntervalMode"
  | "arpTargetInvalid"
  | "arpTargetsTooMany"
  | "esIdInvalid"
  | "esSysMacInvalid";

/** A problem of an own leaf or rule (texts in the `bonding` catalog, or the common range line). */
export interface BondingOwnProblem {
  source: "bonding";
  key: BondingOwnProblemKey;
  area: BondingArea;
  values?: Record<string, string | number>;
  /** Set for `range`: which field. */
  field?: BondingRangeField;
}

/** A problem of a shared leaf (texts in the `ethernet` catalog) or of an own leaf. */
export type BondingProblem = EthernetProblem | BondingOwnProblem;

/** True for a problem whose text is not in the `ethernet` catalog. */
export function isOwnProblem(p: BondingProblem): p is BondingOwnProblem {
  return "source" in p;
}

function own(key: BondingOwnProblemKey, area: BondingArea, values?: Record<string, string | number>): BondingOwnProblem {
  return values ? { source: "bonding", key, area, values } : { source: "bonding", key, area };
}

function rangeProblem(field: BondingRangeField, area: BondingArea, range: NumberRange): BondingOwnProblem {
  return { source: "bonding", key: "range", area, field, values: { min: range.min, max: range.max } };
}

/** What the save check reads besides the form: the page's other bonds and its ethernet interfaces. */
export interface BondingContext {
  /** Names of the other configured bonds. */
  others: string[];
  /** The ethernet interfaces as the page loaded them; a member they hold an address or VRF on is refused. */
  ethernet: { name: string; addresses: string[]; vrf: string | null }[];
}

/** A multicast MAC address: the low bit of the first octet is set. */
function isMulticastMac(mac: string): boolean {
  return (parseInt(mac.slice(0, 2), 16) & 1) === 1;
}

/**
 * The first reason the lab would reject this save, or null. Each rule runs
 * only when this save changes a leaf it reads, so a stored state does not hold
 * an unrelated edit up; a rule that depends on the mode runs when the mode or
 * the dependent leaf changes. An unset mode is the served default.
 */
export function bondingProblem(
  original: BondingInterface | null,
  form: BondingForm,
  caps: Caps,
  context: BondingContext,
): BondingProblem | null {
  const sub = bondingSubCapabilities(caps);
  if (!caps || !sub) return sharedProblem("capabilitiesMissing", "basic");
  const n = normalize(form, caps);
  const stored = original ? normalize(bondingForm(original), caps) : null;
  if (!original) {
    if (!n.name) return sharedProblem("nameRequired", "basic");
    if (!NAME_RE.test(n.name)) return own("namePattern", "basic");
    if (context.others.includes(n.name)) return own("alreadyConfigured", "basic", { name: n.name });
  }
  const r = caps.ranges;
  const same = <T>(read: (f: BondingForm) => T) => stored !== null && JSON.stringify(read(stored)) === JSON.stringify(read(n));
  const mode = n.mode || caps.defaults.mode;
  const modeSame = same((f) => f.mode);

  // Bond tab
  if (!same((f) => f.min_links) && !inRange(n.min_links, r.min_links)) {
    return rangeProblem("minLinks", "bond", r.min_links);
  }
  if (
    !same((f) => f.mii_mon_interval) &&
    !inRange(n.mii_mon_interval, r.mii_mon_interval_disabled) &&
    !inRange(n.mii_mon_interval, r.mii_mon_interval)
  ) {
    const off = r.mii_mon_interval_disabled;
    return own("miiMonIntervalRange", "bond", { off: off.max, min: r.mii_mon_interval.min, max: r.mii_mon_interval.max });
  }
  const systemMacSame = same((f) => f.system_mac);
  if (n.system_mac && !systemMacSame) {
    if (!isMacAddress(n.system_mac)) return own("systemMacInvalid", "bond");
    if (isMulticastMac(n.system_mac)) return own("systemMacMulticast", "bond");
  }
  if (n.system_mac && !(systemMacSame && modeSame) && mode !== SYSTEM_MAC_MODE) {
    return own("systemMacMode", "bond", { mode });
  }
  const added = n.members.filter((m) => !stored?.members.includes(m));
  for (const name of added) {
    const port = context.ethernet.find((i) => i.name === name);
    if (port && port.addresses.length > 0) return own("memberHasAddress", "bond", { name });
    if (port?.vrf) return own("memberHasVrf", "bond", { name });
  }
  if (n.primary && !(same((f) => f.primary) && modeSame && same((f) => f.members))) {
    if (!PRIMARY_MODES.includes(mode)) return own("primaryMode", "bond", { mode });
    if (!n.members.includes(n.primary)) return own("primaryNotMember", "bond", { name: n.primary });
  }

  const shared = subProblem(stored, n, sub, ETHERNET_SUB_RULES);
  if (shared) return shared;

  // A lower MTU must still hold every stored VLAN, and one below the IPv6 minimum needs IPv6 off.
  if (original && stored && n.mtu !== stored.mtu) {
    const below = mtuBelowVlanProblem(original, n.mtu);
    if (below) return below;
  }
  const ipv6Off = mtuNeedsIpv6OffProblem(stored, n);
  if (ipv6Off) return ipv6Off;

  // Advanced tab: ARP monitor and EVPN
  const arp = n.arp_monitor;
  const intervalSame = same((f) => f.arp_monitor.interval);
  if (!intervalSame && !inRange(arp.interval, r.arp_monitor_interval)) {
    return rangeProblem("arpMonitorInterval", "advanced", r.arp_monitor_interval);
  }
  if (arp.interval && Number(arp.interval) > 0 && !(intervalSame && modeSame) && ARP_INTERVAL_REFUSED_MODES.includes(mode)) {
    return own("arpIntervalMode", "advanced", { mode });
  }
  if (!same((f) => f.arp_monitor.targets)) {
    for (const value of arp.targets) {
      if (!stored?.arp_monitor.targets.includes(value) && !isIPv4Address(value)) {
        return own("arpTargetInvalid", "advanced", { value });
      }
    }
    if (arp.targets.length > r.arp_monitor_targets.max) {
      return own("arpTargetsTooMany", "advanced", { max: r.arp_monitor_targets.max });
    }
  }
  const evpn = n.evpn;
  if (!same((f) => f.evpn.es_df_pref) && !inRange(evpn.es_df_pref, r.evpn_es_df_pref)) {
    return rangeProblem("evpnEsDfPref", "advanced", r.evpn_es_df_pref);
  }
  if (evpn.es_id && !same((f) => f.evpn.es_id) && !ES_ID_BYTES_RE.test(evpn.es_id) && !inRange(evpn.es_id, r.evpn_es_id)) {
    return own("esIdInvalid", "advanced", { min: r.evpn_es_id.min, max: r.evpn_es_id.max });
  }
  if (evpn.es_sys_mac && !same((f) => f.evpn.es_sys_mac) && !isMacAddress(evpn.es_sys_mac)) {
    return own("esSysMacInvalid", "advanced");
  }

  // EAPoL (the normalizer leaves it empty where the device has none)
  return eapolProblem(stored?.eapol ?? null, n.eapol);
}
