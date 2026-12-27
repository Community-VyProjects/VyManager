/**
 * Batch ops and save checks for the bridge interface.
 *
 * The interface has ethernet's shared interface-level leaves; the form, the
 * normalizer, the emit and the checks of those leaves are the ethernet ones
 * (`ethernet-save-ops.ts`). Only the bridge's own leaves (STP and its timers,
 * aging, protocol, VLAN awareness, IGMP, member ports) and its own rules live
 * here. Its vifs are saved by the shared VLAN save-ops under
 * `NO_VERIFY_SUB_RULES`.
 *
 * A create starts with the bare `set_interface`, which commits alone. Member
 * ports are keyed by name: a new port gets the bare `set_member_interface`
 * and then its leaves, a removed one `delete_member_interface`, and a kept
 * one only its changed leaves. A member list that ends empty removes the
 * `member` node, and IGMP with both flags off removes the `igmp` node (the
 * last leaf delete leaves a bare node).
 */
import {
  ETHERNET_SUB_RULES,
  Emitter,
  NO_VERIFY_SUB_RULES,
  mtuBelowVlanProblem,
  mtuNeedsIpv6OffProblem,
  normalizeList,
  normalizeSub,
  problem as sharedProblem,
  subForm,
  subOps,
  subProblem,
  withDrafts,
  type EthernetProblem,
  type ProblemArea,
  type SubDrafts,
  type SubForm,
  type SubInterfaceCapabilities,
} from "./ethernet-save-ops";
import { inRange, type NumberRange } from "../validators/number-range";
import { withPendingValue } from "../multi-value-pending";
import type { EthernetOp, VlanParent } from "./types/ethernet";
import type { BridgeCapabilities, BridgeFeature, BridgeInterface, BridgeMember } from "./bridge";

/** The lab tag regex of `interfaces bridge`. */
const NAME_RE = /^br[0-9]+$/;

/** One `allowed-vlan` value: a VLAN id or an `a-b` range. */
const VLAN_ID_RE = /^\d+$/;
const VLAN_RANGE_RE = /^(\d+)-(\d+)$/;

type Caps = BridgeCapabilities | null | undefined;

/** True only when the device reports the version-only leaf. */
export function bridgeSupports(caps: Caps, feature: BridgeFeature): boolean {
  return caps?.features?.[feature]?.supported === true;
}

/** The value the device uses while the leaf is unset (empty until capabilities load). */
export function bridgeDefault(caps: Caps, leaf: keyof BridgeCapabilities["defaults"]): string {
  return caps?.defaults?.[leaf] || "";
}

/**
 * The sub-interface capabilities of a bridge and of its vifs (the shared VLAN
 * dialogs read them from the bridge row). Every value list and bound comes
 * from the bridge capabilities. A bridge has no vif-s, so it serves no vif-s
 * protocols. `rules` are those of a bridge vif, where none of the shared
 * verify runs; the interface itself keeps the ethernet rules.
 */
export function bridgeSubCapabilities(caps: Caps): SubInterfaceCapabilities | null {
  if (!caps) return null;
  return {
    supports: {
      dhcpv6_no_request_dns: bridgeSupports(caps, "dhcpv6_no_request_dns"),
      dhcpv6_no_request_domain_name: bridgeSupports(caps, "dhcpv6_no_request_domain_name"),
      ipv6_interface_identifier: bridgeSupports(caps, "ipv6_interface_identifier"),
      ipv6_address_node: true,
      prefix_delegation: true,
    },
    values: { ...caps.values, vif_s_protocol: [] },
    ranges: caps.ranges,
    separator: ":",
    rules: NO_VERIFY_SUB_RULES,
    addressIpv6Network: bridgeSupports(caps, "address_ipv6_network"),
  };
}

/** A bridge as the parent of its vifs in the shared VLAN dialogs (a bridge has no vif-s). */
export function bridgeAsVlanParent(bridge: BridgeInterface): VlanParent {
  return {
    name: bridge.name,
    description: bridge.description,
    mtu: bridge.mtu,
    vif: bridge.vif,
    vif_s: [],
  };
}

// ============================================================================
// Form
// ============================================================================

/** One member port row. `stored`: loaded from the device, so its name is locked. */
export interface BridgeMemberForm {
  name: string;
  stored: boolean;
  cost: string;
  priority: string;
  native_vlan: string;
  allowed_vlan: string[];
  isolated: boolean;
  bpdu_guard: boolean;
  root_guard: boolean;
  disable_learning: boolean;
}

export interface BridgeForm extends SubForm {
  name: string;
  aging: string;
  forwarding_delay: string;
  hello_time: string;
  max_age: string;
  priority: string;
  protocol: string;
  stp: boolean;
  enable_vlan: boolean;
  igmp_snooping: boolean;
  igmp_querier: boolean;
  members: BridgeMemberForm[];
}

function memberForm(m: BridgeMember): BridgeMemberForm {
  return {
    name: m.name,
    stored: true,
    cost: m.cost ?? "",
    priority: m.priority ?? "",
    native_vlan: m.native_vlan ?? "",
    allowed_vlan: [...m.allowed_vlan],
    isolated: m.isolated,
    bpdu_guard: m.bpdu_guard,
    root_guard: m.root_guard,
    disable_learning: m.disable_learning,
  };
}

/** A member row the user adds: no port picked yet. */
export function newMemberRow(): BridgeMemberForm {
  return {
    name: "",
    stored: false,
    cost: "",
    priority: "",
    native_vlan: "",
    allowed_vlan: [],
    isolated: false,
    bpdu_guard: false,
    root_guard: false,
    disable_learning: false,
  };
}

/** The dialog's starting form: the loaded interface, or a new one. */
export function bridgeForm(existing: BridgeInterface | null): BridgeForm {
  return {
    ...subForm(existing),
    name: existing?.name ?? "",
    aging: existing?.aging ?? "",
    forwarding_delay: existing?.forwarding_delay ?? "",
    hello_time: existing?.hello_time ?? "",
    max_age: existing?.max_age ?? "",
    priority: existing?.priority ?? "",
    protocol: existing?.protocol ?? "",
    stp: existing?.stp ?? false,
    enable_vlan: existing?.enable_vlan ?? false,
    igmp_snooping: existing?.igmp.snooping ?? false,
    igmp_querier: existing?.igmp.querier ?? false,
    members: (existing?.members ?? []).map(memberForm),
  };
}

/** Add-box text typed but not added: the shared lists and each member row's allowed VLANs (by row index). */
export interface BridgeDrafts extends SubDrafts {
  allowedVlan: string[];
}

export const NO_BRIDGE_DRAFTS: BridgeDrafts = { addresses: "", reject: "", eui64: "", allowedVlan: [] };

/** The form with each list's pending add-box text merged in. */
export function withBridgeDrafts(form: BridgeForm, drafts: BridgeDrafts): BridgeForm {
  const merged = withDrafts(form, drafts);
  return {
    ...merged,
    members: merged.members.map((m, i) => ({
      ...m,
      allowed_vlan: withPendingValue(m.allowed_vlan, drafts.allowedVlan[i] ?? ""),
    })),
  };
}

/**
 * The member rows as the check and the emit read them: text trimmed, allowed
 * VLANs de-duplicated, a row the user added and never filled dropped, the
 * VLAN leaves empty while the bridge is not VLAN-aware (the device refuses
 * them there), and each version-only flag off where the device lacks it.
 */
function normalizeMemberRows(rows: BridgeMemberForm[], vlanAware: boolean, caps: Caps): { row: number; member: BridgeMemberForm }[] {
  const has = (feature: BridgeFeature) => bridgeSupports(caps, feature);
  return rows
    .map((m, row) => ({
      row,
      member: {
        name: m.name.trim(),
        stored: m.stored,
        cost: m.cost.trim(),
        priority: m.priority.trim(),
        native_vlan: vlanAware ? m.native_vlan.trim() : "",
        allowed_vlan: vlanAware ? normalizeList(m.allowed_vlan) : [],
        isolated: m.isolated,
        bpdu_guard: has("member_bpdu_guard") && m.bpdu_guard,
        root_guard: has("member_root_guard") && m.root_guard,
        disable_learning: has("member_disable_learning") && m.disable_learning,
      },
    }))
    .filter(({ member }) => member.name || memberHasData(member));
}

function normalizeMembers(rows: BridgeMemberForm[], vlanAware: boolean, caps: Caps): BridgeMemberForm[] {
  return normalizeMemberRows(rows, vlanAware, caps).map(({ member }) => member);
}

function memberHasData(m: BridgeMemberForm): boolean {
  return Boolean(
    m.cost || m.priority || m.native_vlan || m.allowed_vlan.length || m.isolated || m.bpdu_guard || m.root_guard || m.disable_learning,
  );
}

/**
 * Read by both the save check and the emit: the shared normalizer (it trims
 * the own text leaves too) and the member rows, with every leaf the device
 * lacks left unset, so it is neither checked nor sent.
 */
function normalize(form: BridgeForm, caps: Caps): BridgeForm {
  const n = normalizeSub(form);
  const has = (feature: BridgeFeature) => bridgeSupports(caps, feature);
  return {
    ...n,
    members: normalizeMembers(form.members, form.enable_vlan, caps),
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

/** A configured bridge as the member picker reads it. */
export interface BridgePorts {
  name: string;
  members: string[];
}

/**
 * The interfaces the member picker offers to `self`: every interface of the
 * interface list (`/vyos/show/all-interfaces`, readable with bridge read
 * alone) except `lo`, the bridge itself, the ports of other bridges and the
 * bond members. Loaded members stay as rows whatever this returns.
 */
export function bridgeMemberCandidates(
  shown: { name: string }[],
  self: string,
  bridges: BridgePorts[],
  bondMembers: string[],
): string[] {
  const taken = new Set(["lo", self, ...bridges.filter((b) => b.name !== self).flatMap((b) => b.members), ...bondMembers]);
  return shown.map((i) => i.name).filter((name) => !taken.has(name));
}

// ============================================================================
// Emit
// ============================================================================

function memberOps(e: Emitter, before: BridgeMemberForm[], after: BridgeMemberForm[]): void {
  if (before.length > 0 && after.length === 0) {
    e.del("member");
    return;
  }
  const stored = new Map(before.map((m) => [m.name, m]));
  const kept = new Set(after.map((m) => m.name));
  for (const m of before) if (!kept.has(m.name)) e.del("member_interface", m.name);
  for (const m of after) {
    const old = stored.get(m.name);
    if (!old) e.set("member_interface", m.name);
    const was = old ?? { ...newMemberRow(), name: m.name };
    // Every member op takes the port name after the bridge.
    const port = new Emitter("", [m.name]);
    port.leaf("member_interface_cost", was.cost, m.cost);
    port.leaf("member_interface_priority", was.priority, m.priority);
    port.leaf("member_interface_native_vlan", was.native_vlan, m.native_vlan);
    port.multi("member_interface_allowed_vlan", was.allowed_vlan, m.allowed_vlan);
    port.flag("member_interface_isolated", was.isolated, m.isolated);
    port.flag("member_interface_bpdu_guard", was.bpdu_guard, m.bpdu_guard);
    port.flag("member_interface_root_guard", was.root_guard, m.root_guard);
    port.flag("member_interface_disable_learning", was.disable_learning, m.disable_learning);
    e.ops.push(...port.ops);
  }
}

/**
 * Ops that turn the loaded interface (null: none) into the form. A create
 * starts with the bare `set_interface`; an edit never deletes and re-creates
 * the interface or a member port. Turning VLAN awareness off deletes every
 * member's VLAN leaves in the same batch. Run `bridgeProblem` first.
 */
export function bridgeSaveOps(original: BridgeInterface | null, form: BridgeForm, caps: Caps): EthernetOp[] {
  const b = normalize(bridgeForm(original), caps);
  const a = normalize(form, caps);
  const e = new Emitter("", []);
  if (!original) e.ops.push({ op: "set_interface", args: [] });
  e.leaf("aging", b.aging, a.aging);
  e.leaf("forwarding_delay", b.forwarding_delay, a.forwarding_delay);
  e.leaf("hello_time", b.hello_time, a.hello_time);
  e.leaf("max_age", b.max_age, a.max_age);
  e.leaf("priority", b.priority, a.priority);
  e.leaf("protocol", b.protocol, a.protocol);
  e.flag("stp", b.stp, a.stp);
  e.flag("enable_vlan", b.enable_vlan, a.enable_vlan);
  const igmpOff = (f: BridgeForm) => !f.igmp_snooping && !f.igmp_querier;
  e.section("igmp", igmpOff(b), igmpOff(a), () => {
    e.flag("igmp_snooping", b.igmp_snooping, a.igmp_snooping);
    e.flag("igmp_querier", b.igmp_querier, a.igmp_querier);
  });
  memberOps(e, b.members, a.members);
  subOps(e, b, a, original?.mirror.configured ?? false, true, ETHERNET_SUB_RULES);
  return e.ops;
}

export function bridgeDeleteOps(): EthernetOp[] {
  return [{ op: "delete_interface", args: [] }];
}

// ============================================================================
// Save checks
// ============================================================================

/** The dialog area of a problem: the shared tabs, the bridge tab or the members tab. */
export type BridgeArea = ProblemArea | "bridge" | "members";

/** Own numeric fields whose message is the shared `{field} ... {min} to {max}` line. */
export type BridgeRangeField = "forwardingDelay" | "helloTime" | "maxAge" | "priority";

export type BridgeOwnProblemKey =
  | "namePattern"
  | "alreadyConfigured"
  | "range"
  | "agingRange"
  | "vlanAwareHasVifs"
  | "memberNameRequired"
  | "memberDuplicate"
  | "memberHasAddress"
  | "memberHasVrf"
  | "memberCostRange"
  | "memberPriorityRange"
  | "memberNativeVlanRange"
  | "memberAllowedVlanInvalid"
  | "memberGuards";

/** A problem of an own leaf or rule (texts in the `bridgeInterface` catalog, or the common lines). */
export interface BridgeOwnProblem {
  source: "bridge";
  key: BridgeOwnProblemKey;
  area: BridgeArea;
  values?: Record<string, string | number>;
  /** Set for `range`: which field. */
  field?: BridgeRangeField;
}

/** A problem of a shared leaf (texts in the `ethernet` catalog) or of an own leaf. */
export type BridgeProblem = EthernetProblem | BridgeOwnProblem;

/** True for a problem whose text is not in the `ethernet` catalog. */
export function isOwnProblem(p: BridgeProblem): p is BridgeOwnProblem {
  return "source" in p;
}

function own(key: BridgeOwnProblemKey, area: BridgeArea, values?: Record<string, string | number>): BridgeOwnProblem {
  return values ? { source: "bridge", key, area, values } : { source: "bridge", key, area };
}

function rangeProblem(field: BridgeRangeField, range: NumberRange): BridgeOwnProblem {
  return { source: "bridge", key: "range", area: "bridge", field, values: { min: range.min, max: range.max } };
}

/** What the save check reads besides the form: the page's other bridges and its interfaces. */
export interface BridgeContext {
  /** Names of the other configured bridges. */
  others: string[];
  /** The interfaces as the page loaded them; a new member they hold an address or VRF on is refused. */
  ports: { name: string; addresses: string[]; vrf: string | null }[];
}

/** A page-loaded interface with its VLAN sub-interfaces, as `bridgePorts` reads it. */
export interface PortSource {
  name: string;
  /** Unset for a type without an address leaf (SSTP client). */
  addresses?: string[];
  vrf?: string | null;
  vif?: { vlan_id: string; addresses: string[]; vrf?: string | null }[];
  vif_s?: {
    vlan_id: string;
    addresses: string[];
    vrf?: string | null;
    vif_c?: { vlan_id: string; addresses: string[]; vrf?: string | null }[];
  }[];
}

/**
 * The interfaces the page loaded whose type has an `address` or `vrf` leaf,
 * with their VLAN sub-interfaces, by kernel name (`eth1`, `eth1.10`,
 * `eth1.20.30`), as the member check reads them: the picker offers
 * sub-interfaces too, and the device refuses a member that holds an address
 * or a VRF at any level.
 */
export function bridgePorts(sources: PortSource[]): BridgeContext["ports"] {
  const out: BridgeContext["ports"] = [];
  const add = (name: string, i: { addresses?: string[]; vrf?: string | null }) =>
    out.push({ name, addresses: i.addresses ?? [], vrf: i.vrf ?? null });
  for (const s of sources) {
    add(s.name, s);
    for (const v of s.vif ?? []) add(`${s.name}.${v.vlan_id}`, v);
    for (const v of s.vif_s ?? []) {
      add(`${s.name}.${v.vlan_id}`, v);
      for (const c of v.vif_c ?? []) add(`${s.name}.${v.vlan_id}.${c.vlan_id}`, c);
    }
  }
  return out;
}

/** One `allowed-vlan` value: an id, or an `a-b` range with `a` below `b`, each in `range`. */
function allowedVlanOk(value: string, range: NumberRange): boolean {
  if (VLAN_ID_RE.test(value)) return inRange(value, range);
  const m = VLAN_RANGE_RE.exec(value);
  return m !== null && inRange(m[1], range) && inRange(m[2], range) && Number(m[1]) < Number(m[2]);
}

/** The first reason the lab would reject a member row, or null; each rule runs only when the row changes what it reads. */
function memberProblem(
  m: BridgeMemberForm,
  position: number,
  stored: BridgeMemberForm | undefined,
  caps: BridgeCapabilities,
  context: BridgeContext,
): BridgeOwnProblem | null {
  const r = caps.ranges;
  if (!m.name) return own("memberNameRequired", "members", { position });
  const name = m.name;
  if (!stored) {
    const port = context.ports.find((i) => i.name === name);
    if (port && port.addresses.length > 0) return own("memberHasAddress", "members", { name });
    if (port?.vrf) return own("memberHasVrf", "members", { name });
  }
  if (m.cost !== stored?.cost && !inRange(m.cost, r.member_cost)) {
    return own("memberCostRange", "members", { name, min: r.member_cost.min, max: r.member_cost.max });
  }
  if (m.priority !== stored?.priority && !inRange(m.priority, r.member_priority)) {
    return own("memberPriorityRange", "members", { name, min: r.member_priority.min, max: r.member_priority.max });
  }
  if (m.native_vlan !== stored?.native_vlan && !inRange(m.native_vlan, r.member_vlan)) {
    return own("memberNativeVlanRange", "members", { name, min: r.member_vlan.min, max: r.member_vlan.max });
  }
  for (const value of m.allowed_vlan) {
    if (!stored?.allowed_vlan.includes(value) && !allowedVlanOk(value, r.member_vlan)) {
      return own("memberAllowedVlanInvalid", "members", { name, value, min: r.member_vlan.min, max: r.member_vlan.max });
    }
  }
  const guardsSame = stored && stored.bpdu_guard === m.bpdu_guard && stored.root_guard === m.root_guard;
  if (m.bpdu_guard && m.root_guard && !guardsSame) return own("memberGuards", "members", { name });
  return null;
}

/**
 * The first reason the lab would reject this save, or null. Each rule runs
 * only when this save changes a leaf it reads, so a stored state does not hold
 * an unrelated edit up.
 */
export function bridgeProblem(
  original: BridgeInterface | null,
  form: BridgeForm,
  caps: Caps,
  context: BridgeContext,
): BridgeProblem | null {
  const sub = bridgeSubCapabilities(caps);
  if (!caps || !sub) return sharedProblem("capabilitiesMissing", "basic");
  const n = normalize(form, caps);
  const stored = original ? normalize(bridgeForm(original), caps) : null;
  if (!original) {
    if (!n.name) return sharedProblem("nameRequired", "basic");
    if (!NAME_RE.test(n.name)) return own("namePattern", "basic");
    if (context.others.includes(n.name)) return own("alreadyConfigured", "basic", { name: n.name });
  }
  const r = caps.ranges;
  const same = <T>(read: (f: BridgeForm) => T) => stored !== null && JSON.stringify(read(stored)) === JSON.stringify(read(n));

  // Bridge tab
  if (!same((f) => f.aging) && !inRange(n.aging, r.aging_disabled) && !inRange(n.aging, r.aging)) {
    return own("agingRange", "bridge", { off: r.aging_disabled.max, min: r.aging.min, max: r.aging.max });
  }
  const timers: [BridgeRangeField, (f: BridgeForm) => string, NumberRange][] = [
    ["forwardingDelay", (f) => f.forwarding_delay, r.forwarding_delay],
    ["helloTime", (f) => f.hello_time, r.hello_time],
    ["maxAge", (f) => f.max_age, r.max_age],
    ["priority", (f) => f.priority, r.priority],
  ];
  for (const [field, read, range] of timers) {
    if (!same(read) && !inRange(read(n), range)) return rangeProblem(field, range);
  }
  // A vif needs VLAN awareness: the vifs go first.
  if (original && !n.enable_vlan && !same((f) => f.enable_vlan) && original.vif.length > 0) {
    return own("vlanAwareHasVifs", "bridge", { name: original.name });
  }

  // Members tab
  const storedMembers = new Map((stored?.members ?? []).map((m) => [m.name, m]));
  const seen = new Set<string>();
  // `row` is the form row the dialog labels, counted before blank rows are dropped.
  for (const { row, member: m } of normalizeMemberRows(form.members, form.enable_vlan, caps)) {
    if (m.name && seen.has(m.name)) return own("memberDuplicate", "members", { name: m.name });
    seen.add(m.name);
    const issue = memberProblem(m, row + 1, storedMembers.get(m.name), caps, context);
    if (issue) return issue;
  }

  const shared = subProblem(stored, n, sub, ETHERNET_SUB_RULES);
  if (shared) return shared;

  // A lower MTU must still hold every stored vif, and one below the IPv6 minimum needs IPv6 off.
  if (original && stored && n.mtu !== stored.mtu) {
    const below = mtuBelowVlanProblem(bridgeAsVlanParent(original), n.mtu);
    if (below) return below;
  }
  return mtuNeedsIpv6OffProblem(stored, n);
}
