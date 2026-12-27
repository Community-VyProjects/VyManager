/**
 * Batch ops and save checks for the ethernet screen: the interface itself and
 * its vif, vif-s and vif-c sub-interfaces (ethernet, bond, pseudo-ethernet or
 * virtual-ethernet parent; a bridge parent has vif only). The bond, bridge,
 * pseudo-ethernet, virtual-ethernet, WWAN and wireless interface levels reuse
 * the shared sub-level form, normalizer, emit and checks from here; the bond
 * interface also the EAPoL ones.
 *
 * Each dialog edits one form. A create diffs it against the empty form, an
 * edit against the loaded config. A changed leaf is set, a cleared leaf is
 * deleted (never delete-then-set), an untouched leaf emits nothing, and a
 * `multi:` leaf (address, dhcp-options reject, ipv6 address eui64, eapol
 * ca-certificate) is diffed by value. A section the edit empties is removed as
 * one node (`delete_ip`, `delete_dhcpv6_options`, ...). The save check and the
 * emit read every value through the same normalizer.
 *
 * Ops carry their arguments as a list (`EthernetOp`); each service packs them
 * into the wire value with the `:` its batch router splits on.
 */
import type {
  DHCPOptionsConfig,
  DHCPv6OptionsConfig,
  EAPoLConfig,
  EthernetCapabilities,
  EthernetFeature,
  EthernetInterface,
  EthernetOp,
  IPConfig,
  IPv6Config,
  InterruptCoalescingConfig,
  SubInterfaceConfig,
  SubInterfaceRangeKey,
  SubInterfaceValueLists,
  SubLeafRangeKey,
  SubLeafValueLists,
  VIFCConfig,
  VIFConfig,
  VIFSConfig,
  VlanParent,
  WireBatchOperation,
} from "./types/ethernet";
import { inRange, wholeText, type NumberRange } from "../validators/number-range";
import { ipv6NetworkBelowHostRoute, isInterfaceAddress } from "../validators/interface-address";
import { isEui64Prefix } from "../validators/eui64-prefix";
import { isInterfaceIdentifier } from "../validators/interface-identifier";
import { isIPv4Address } from "../validators/ipv4-address";
import { isIPv4Prefix } from "../validators/ipv4-prefix";
import { withPendingValue } from "../multi-value-pending";
import { IPV6_MIN_MTU, saveNeedsIpv6Off } from "../validators/ipv6-min-mtu";
import { isMacAddress } from "../validators/mac-address";
import { isDhcpOptionText, isDuid } from "../validators/dhcp-option";
import { isHostName } from "../validators/host-name";

// ============================================================================
// Leaf lists
// ============================================================================

/** The masked value GET /config returns for a stored EAPoL passphrase. */
export const MASKED_SECRET = "***";

/** MTU an interface (ethernet or bond parent) has when its `mtu` leaf is unset. A VLAN has no default. */
const PARENT_DEFAULT_MTU = 1500;

const DHCP_FLAGS = ["mtu", "no_default_route"] as const;
const DHCP_VALUES = ["client_id", "default_route_distance", "host_name", "user_class", "vendor_class_id"] as const;
const DHCPV6_FLAGS = [
  "no_release",
  "no_request_dns",
  "no_request_domain_name",
  "parameters_only",
  "rapid_commit",
  "temporary",
] as const;
const IP_FLAGS = [
  "disable_arp_filter",
  "disable_forwarding",
  "enable_arp_accept",
  "enable_arp_announce",
  "enable_arp_ignore",
  "enable_directed_broadcast",
  "enable_proxy_arp",
  "proxy_arp_pvlan",
] as const;
const IP_VALUES = ["adjust_mss", "arp_cache_timeout", "source_validation"] as const;
const IPV6_FLAGS = ["address_autoconf", "address_no_default_link_local", "disable_forwarding"] as const;
const IPV6_VALUES = [
  "accept_dad",
  "address_interface_identifier",
  "adjust_mss",
  "base_reachable_time",
  "dup_addr_detect_transmits",
  "source_validation",
] as const;
export const OFFLOAD_FLAGS = ["gro", "gso", "hw_tc_offload", "lro", "rfs", "rps", "rx", "sg", "tso"] as const;
export const COALESCE_FLAGS = ["adaptive_rx", "adaptive_tx", "cqe_mode_rx", "cqe_mode_tx"] as const;
export const COALESCE_VALUES = [
  "pkt_rate_high",
  "pkt_rate_low",
  "rx_frame_high",
  "rx_frame_low",
  "rx_frames",
  "rx_frames_irq",
  "rx_usecs",
  "rx_usecs_high",
  "rx_usecs_irq",
  "rx_usecs_low",
  "sample_interval",
  "stats_block_usecs",
  "tx_aggr_max_bytes",
  "tx_aggr_max_frames",
  "tx_aggr_time_usecs",
  "tx_frame_high",
  "tx_frame_low",
  "tx_frames",
  "tx_frames_irq",
  "tx_usecs",
  "tx_usecs_high",
  "tx_usecs_irq",
  "tx_usecs_low",
] as const;

type DhcpFlag = (typeof DHCP_FLAGS)[number];
type DhcpValue = (typeof DHCP_VALUES)[number];
export type Dhcpv6Flag = (typeof DHCPV6_FLAGS)[number];
type IpFlag = (typeof IP_FLAGS)[number];
type IpValue = (typeof IP_VALUES)[number];
type Ipv6Flag = (typeof IPV6_FLAGS)[number];
type Ipv6Value = (typeof IPV6_VALUES)[number];
export type OffloadFlag = (typeof OFFLOAD_FLAGS)[number];
type CoalesceFlag = (typeof COALESCE_FLAGS)[number];
type CoalesceValue = (typeof COALESCE_VALUES)[number];

/** The served range a coalescing value is checked against: `*-usecs` timers, else counts. */
export function coalesceRangeKey(field: CoalesceValue): "coalesce_usecs" | "coalesce_count" {
  return /^(rx|tx)_usecs/.test(field) || field === "tx_aggr_time_usecs" ? "coalesce_usecs" : "coalesce_count";
}

// ============================================================================
// Capabilities the shared sub-interface fields read
// ============================================================================

/** Leaves or editors one parent type or version may lack. */
type SubFeature =
  | "dhcpv6_no_request_dns"
  | "dhcpv6_no_request_domain_name"
  | "ipv6_interface_identifier"
  | "ipv6_address_node"
  | "prefix_delegation";

/**
 * What the shared address/IP/DHCP/mirror fields and their checks need: the
 * whole of it for an interface type without VLAN levels (WWAN, wireless).
 */
export interface SubLeafCapabilities {
  supports: Record<SubFeature, boolean>;
  values: SubLeafValueLists;
  /** A type without an `mtu` leaf (wireless) serves no `mtu` range; the MTU is then not checked. */
  ranges: Record<Exclude<SubLeafRangeKey, "mtu">, NumberRange> & { mtu?: NumberRange };
  /**
   * The separator the parent's batch router splits `value` on; every interface
   * router splits on `:` and keeps the colons of the last part.
   */
  separator: ":";
  /** The verify rules of the parent's VLAN levels; unset: the ethernet ones. */
  rules?: SubRules;
  /**
   * Whether the device takes an IPv6 network address (all-zero host bits below
   * /127) as an interface address. Unset: the address check does not ask.
   */
  addressIpv6Network?: boolean;
}

/**
 * The same with what the VLAN dialogs read on top (the vif-s protocols, the
 * VLAN id range), for an ethernet, pseudo-ethernet or virtual-ethernet
 * interface and for a VLAN of an ethernet, bond, pseudo-ethernet or
 * virtual-ethernet parent.
 */
export interface SubInterfaceCapabilities extends SubLeafCapabilities {
  values: SubInterfaceValueLists;
  ranges: Record<SubInterfaceRangeKey, NumberRange>;
}

/**
 * Verify rules one level may lack. All hold on an ethernet or bridge interface
 * and on the VLAN levels of an ethernet, bond or pseudo-ethernet parent. The
 * DHCPv6 ones do not hold on the pseudo-ethernet, WWAN or wireless interface
 * itself; none holds on a virtual-ethernet interface or its VLAN levels, nor
 * on a bridge vif.
 */
export interface SubRules {
  /** `temporary` cannot be set together with `parameters-only`. */
  temporaryExcludesParametersOnly: boolean;
  /** A prefix delegation cannot exist without a delegated interface. */
  pdNeedsInterface: boolean;
  /** A mirror cannot be set together with a redirect, nor point at the interface itself. */
  mirrorVerified: boolean;
  /**
   * The delegated interfaces of one prefix delegation need distinct SLA ids.
   * Unset: they do, and an interface without one counts as its position (`repeatedSlaId`).
   */
  pdSlaIdUnique?: boolean;
}

export const ETHERNET_SUB_RULES: SubRules = {
  temporaryExcludesParametersOnly: true,
  pdNeedsInterface: true,
  mirrorVerified: true,
};

/**
 * The rules of a pseudo-ethernet, WWAN or wireless interface itself: DHCPv6
 * `temporary` commits beside `parameters-only`, a prefix delegation commits
 * without an interface, and two of its interfaces commit with one SLA id; the
 * mirror rules hold.
 */
export const MIRROR_ONLY_SUB_RULES: SubRules = {
  temporaryExcludesParametersOnly: false,
  pdNeedsInterface: false,
  mirrorVerified: true,
  pdSlaIdUnique: false,
};

/**
 * The rules of a bridge vif and of a virtual-ethernet interface and its VLAN
 * levels, whose conf scripts run none of the shared verify: a mirror commits
 * beside a redirect and to the VLAN itself, DHCPv6 `temporary` commits beside
 * `parameters-only`, a prefix delegation commits without an interface, and two
 * delegated interfaces commit with one SLA id.
 */
export const NO_VERIFY_SUB_RULES: SubRules = {
  temporaryExcludesParametersOnly: false,
  pdNeedsInterface: false,
  mirrorVerified: false,
  pdSlaIdUnique: false,
};

type Caps = EthernetCapabilities | null | undefined;

/** True only when the device reports the version-only leaf. */
export function ethernetSupports(caps: Caps, feature: EthernetFeature): boolean {
  return caps?.features?.[feature]?.supported === true;
}

/** The sub-interface capabilities of an ethernet interface and its VLANs. */
export function ethernetSubCapabilities(caps: Caps): SubInterfaceCapabilities | null {
  if (!caps) return null;
  return {
    supports: {
      dhcpv6_no_request_dns: ethernetSupports(caps, "dhcpv6_no_request_dns"),
      dhcpv6_no_request_domain_name: ethernetSupports(caps, "dhcpv6_no_request_domain_name"),
      ipv6_interface_identifier: ethernetSupports(caps, "ipv6_interface_identifier"),
      ipv6_address_node: true,
      prefix_delegation: true,
    },
    values: caps.values,
    ranges: caps.ranges,
    separator: ":",
  };
}

// ============================================================================
// Forms
// ============================================================================

interface PdInterfaceForm {
  name: string;
  address: string;
  sla_id: string;
}

export interface PdForm {
  id: string;
  length: string;
  interfaces: PdInterfaceForm[];
}

export type DhcpForm = Record<DhcpFlag, boolean> & Record<DhcpValue, string> & { reject: string[] };
export type Dhcpv6Form = Record<Dhcpv6Flag, boolean> & { duid: string; pd: PdForm[] };
export type IpForm = Record<IpFlag, boolean> & Record<IpValue, string>;
export type Ipv6Form = Record<Ipv6Flag, boolean> & Record<Ipv6Value, string> & { address_eui64: string[] };

/** The leaves an interface and every VLAN level share. */
export interface SubForm {
  description: string;
  addresses: string[];
  mtu: string;
  mac: string;
  vrf: string;
  disable: boolean;
  disable_link_detect: boolean;
  redirect: string;
  mirror_ingress: string;
  mirror_egress: string;
  dhcp_options: DhcpForm;
  dhcpv6_options: Dhcpv6Form;
  ip: IpForm;
  ipv6: Ipv6Form;
}

export interface EthernetForm extends SubForm {
  name: string;
  hw_id: string;
  duplex: string;
  speed: string;
  disable_flow_control: boolean;
  switchdev: boolean;
  evpn_uplink: boolean;
  offload: Record<OffloadFlag, boolean>;
  ring_buffer: { rx: string; tx: string };
  interrupt_coalescing: Record<CoalesceFlag, boolean> & Record<CoalesceValue, string>;
  eapol: EapolForm;
}

/** The `eapol` leaves (ethernet and bond interfaces). */
export interface EapolForm {
  ca_certificate: string[];
  certificate: string;
  passphrase: string;
}

export type VlanLevel = "vif" | "vif-s" | "vif-c";
export type VlanConfig = VIFConfig | VIFSConfig | VIFCConfig;

export interface VlanForm extends SubForm {
  parent: string;
  /** The vif-s a vif-c sits under (vif-c only). */
  s_vlan_id: string;
  vlan_id: string;
  /** vif only. */
  egress_qos: string;
  ingress_qos: string;
  /** vif-s only. */
  protocol: string;
}

const s = (value: string | null | undefined): string => value ?? "";

function flagsOf<K extends string>(keys: readonly K[], source: Partial<Record<K, boolean>> | null | undefined) {
  return Object.fromEntries(keys.map((k) => [k, source?.[k] ?? false])) as Record<K, boolean>;
}

function valuesOf<K extends string>(keys: readonly K[], source: Partial<Record<K, string | null>> | null | undefined) {
  return Object.fromEntries(keys.map((k) => [k, s(source?.[k])])) as Record<K, string>;
}

function dhcpForm(d: DHCPOptionsConfig | null | undefined): DhcpForm {
  return { ...flagsOf(DHCP_FLAGS, d), ...valuesOf(DHCP_VALUES, d), reject: [...(d?.reject ?? [])] };
}

function dhcpv6Form(d: DHCPv6OptionsConfig | null | undefined): Dhcpv6Form {
  return {
    ...flagsOf(DHCPV6_FLAGS, d),
    duid: s(d?.duid),
    pd: (d?.pd ?? []).map((p) => ({
      id: p.id,
      length: s(p.length),
      interfaces: p.interfaces.map((i) => ({ name: i.name, address: s(i.address), sla_id: s(i.sla_id) })),
    })),
  };
}

function ipForm(d: IPConfig | null | undefined): IpForm {
  return { ...flagsOf(IP_FLAGS, d), ...valuesOf(IP_VALUES, d) };
}

function ipv6Form(d: IPv6Config | null | undefined): Ipv6Form {
  return { ...flagsOf(IPV6_FLAGS, d), ...valuesOf(IPV6_VALUES, d), address_eui64: [...(d?.address_eui64 ?? [])] };
}

/** The leaves every level has, with those a level may lack (mtu, mac, link detect, mirror, redirect, ip, ipv6) optional. */
export type SubFormSource = Pick<
  SubInterfaceConfig,
  "addresses" | "description" | "vrf" | "disable" | "dhcp_options" | "dhcpv6_options"
> &
  Partial<SubInterfaceConfig>;

/** The shared leaves of a loaded interface or VLAN, or the empty form. A leaf the level lacks stays unset. */
export function subForm(c: SubFormSource | null): SubForm {
  return {
    description: s(c?.description),
    addresses: [...(c?.addresses ?? [])],
    mtu: s(c?.mtu),
    mac: s(c?.mac),
    vrf: s(c?.vrf),
    disable: c?.disable ?? false,
    disable_link_detect: c?.disable_link_detect ?? false,
    redirect: s(c?.redirect),
    mirror_ingress: s(c?.mirror?.ingress),
    mirror_egress: s(c?.mirror?.egress),
    dhcp_options: dhcpForm(c?.dhcp_options),
    dhcpv6_options: dhcpv6Form(c?.dhcpv6_options),
    ip: ipForm(c?.ip),
    ipv6: ipv6Form(c?.ipv6),
  };
}

/** Leaf groups of the shared form that one level may lack. */
export type SubLeafGroup = "mtu" | "mac" | "link" | "mirror" | "ip" | "ipv6";

/**
 * The form with the leaf groups this level lacks left unset, so they are
 * neither checked nor sent: `link` is mac and disable-link-detect (`mac`: the
 * mac alone), `mirror` is mirror and redirect.
 */
export function withoutSubLeaves<F extends SubForm>(form: F, lacks: readonly SubLeafGroup[]): F {
  const empty = subForm(null);
  const out = { ...form };
  if (lacks.includes("mtu")) out.mtu = empty.mtu;
  if (lacks.includes("mac") || lacks.includes("link")) out.mac = empty.mac;
  if (lacks.includes("link")) out.disable_link_detect = empty.disable_link_detect;
  if (lacks.includes("mirror")) {
    out.mirror_ingress = empty.mirror_ingress;
    out.mirror_egress = empty.mirror_egress;
    out.redirect = empty.redirect;
  }
  if (lacks.includes("ip")) out.ip = empty.ip;
  if (lacks.includes("ipv6")) out.ipv6 = empty.ipv6;
  return out;
}

/** The ethernet dialog's starting form: the loaded interface, or a new one named `name`. */
export function ethernetForm(existing: EthernetInterface | null, name = ""): EthernetForm {
  const ic = existing?.interrupt_coalescing as Partial<InterruptCoalescingConfig> | undefined;
  return {
    ...subForm(existing),
    name: existing ? existing.name : name,
    hw_id: s(existing?.hw_id),
    duplex: s(existing?.duplex),
    speed: s(existing?.speed),
    disable_flow_control: existing?.disable_flow_control ?? false,
    switchdev: existing?.switchdev ?? false,
    evpn_uplink: existing?.evpn?.uplink ?? false,
    offload: flagsOf(OFFLOAD_FLAGS, existing?.offload),
    ring_buffer: { rx: s(existing?.ring_buffer?.rx), tx: s(existing?.ring_buffer?.tx) },
    interrupt_coalescing: { ...flagsOf(COALESCE_FLAGS, ic), ...valuesOf(COALESCE_VALUES, ic) },
    eapol: eapolForm(existing?.eapol),
  };
}

/** The loaded `eapol` node, or the empty form. The stored passphrase loads as the mask. */
export function eapolForm(e: EAPoLConfig | null | undefined): EapolForm {
  return {
    ca_certificate: [...(e?.ca_certificate ?? [])],
    certificate: s(e?.certificate),
    passphrase: s(e?.passphrase),
  };
}

/** Where a VLAN sits: its parent, and for a vif-c the vif-s above it. */
interface VlanPlace {
  parent: string;
  sVlanId?: string;
}

/** The VLAN dialog's starting form: the loaded VLAN, or a new one under `place`. */
export function vlanForm(existing: VlanConfig | null, place: VlanPlace = { parent: "" }): VlanForm {
  const vif = existing && "egress_qos" in existing ? existing : null;
  const vifS = existing && "protocol" in existing ? existing : null;
  return {
    ...subForm(existing),
    parent: place.parent,
    s_vlan_id: s(place.sVlanId),
    vlan_id: s(existing?.vlan_id),
    egress_qos: s(vif?.egress_qos),
    ingress_qos: s(vif?.ingress_qos),
    protocol: s(vifS?.protocol),
  };
}

// ============================================================================
// Add-box text typed but not added
// ============================================================================

export interface SubDrafts {
  addresses: string;
  reject: string;
  eui64: string;
}

export const NO_DRAFTS: SubDrafts = { addresses: "", reject: "", eui64: "" };

/** The form with each list's pending add-box text merged in. */
export function withDrafts<F extends SubForm>(form: F, drafts: SubDrafts): F {
  return {
    ...form,
    addresses: withPendingValue(form.addresses, drafts.addresses),
    dhcp_options: { ...form.dhcp_options, reject: withPendingValue(form.dhcp_options.reject, drafts.reject) },
    ipv6: { ...form.ipv6, address_eui64: withPendingValue(form.ipv6.address_eui64, drafts.eui64) },
  };
}

// ============================================================================
// Prefix delegation rows
// ============================================================================

/** A new PD row: the lowest id used by no row on screen and no stored PD. */
export function newPdRow(rows: PdForm[], stored: PdForm[]): PdForm {
  const used = new Set([...rows, ...stored].map((p) => p.id.trim()));
  let id = 0;
  while (used.has(String(id))) id += 1;
  return { id: String(id), length: "", interfaces: [{ name: "", address: "", sla_id: "" }] };
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

const text = (value: string | null | undefined): string => (value ?? "").trim();

/** Trimmed, non-empty, de-duplicated list in input order. */
export function normalizeList(values: string[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    const v = text(value);
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

function trimValues<T extends object>(obj: T): T {
  const out: Record<string, unknown> = { ...(obj as Record<string, unknown>) };
  for (const [k, v] of Object.entries(obj)) if (typeof v === "string") out[k] = v.trim();
  return out as T;
}

function normalizePd(rows: PdForm[]): PdForm[] {
  return rows.map((p) => ({
    id: text(p.id),
    length: text(p.length),
    // A row the user added and never filled is dropped.
    interfaces: p.interfaces
      .map((i) => ({ name: text(i.name), address: text(i.address), sla_id: text(i.sla_id) }))
      .filter((i) => i.name || i.address || i.sla_id),
  }));
}

/** The form as both the save check and the emit read it: text trimmed, lists de-duplicated. */
export function normalizeSub<F extends SubForm>(f: F): F {
  const trimmed: F = trimValues(f);
  return {
    ...trimmed,
    addresses: normalizeList(f.addresses),
    dhcp_options: { ...trimValues(f.dhcp_options), reject: normalizeList(f.dhcp_options.reject) },
    dhcpv6_options: { ...trimValues(f.dhcpv6_options), pd: normalizePd(f.dhcpv6_options.pd) },
    ip: trimValues(f.ip),
    ipv6: { ...trimValues(f.ipv6), address_eui64: normalizeList(f.ipv6.address_eui64) },
  };
}

function normalizeEthernet(f: EthernetForm): EthernetForm {
  const n = normalizeSub(f);
  return {
    ...n,
    ring_buffer: trimValues(f.ring_buffer),
    interrupt_coalescing: trimValues(f.interrupt_coalescing),
    eapol: normalizeEapol(f.eapol),
  };
}

/** The `eapol` leaves as the check and the emit read them. */
export function normalizeEapol(f: EapolForm): EapolForm {
  // The passphrase is sent as typed; only the mask check reads it as a whole.
  return { ...f, certificate: text(f.certificate), ca_certificate: normalizeList(f.ca_certificate) };
}

function normalizeVlan(f: VlanForm): VlanForm {
  return normalizeSub(f);
}

// ============================================================================
// Emit
// ============================================================================

/** Leaves the interface level names `interface_<leaf>`; VLAN levels name them `<prefix><leaf>`. */
const TOP_BASIC = new Set(["address", "description", "mtu", "mac", "vrf", "disable", "duplex", "speed", "hw_id"]);

type Prefix = "" | "vif_" | "vif_s_" | "vif_c_";

const LEVEL_PREFIX: Record<VlanLevel, Prefix> = { vif: "vif_", "vif-s": "vif_s_", "vif-c": "vif_c_" };
const LEVEL_TAG: Record<VlanLevel, string> = { vif: "vif", "vif-s": "vif_s", "vif-c": "vif_c" };

/** Collects the ops of one level; `ids` are the VLAN ids that follow the interface in every op. */
export class Emitter {
  readonly ops: EthernetOp[] = [];

  constructor(private readonly prefix: Prefix, private readonly ids: string[]) {}

  private name(leaf: string): string {
    return this.prefix + (this.prefix === "" && TOP_BASIC.has(leaf) ? `interface_${leaf}` : leaf);
  }

  set(leaf: string, ...args: string[]): void {
    this.ops.push({ op: `set_${this.name(leaf)}`, args: [...this.ids, ...args] });
  }

  del(leaf: string, ...args: string[]): void {
    this.ops.push({ op: `delete_${this.name(leaf)}`, args: [...this.ids, ...args] });
  }

  /** Single-value leaf: set when changed, delete when cleared. */
  leaf(leaf: string, before: string, after: string): void {
    if (before === after) return;
    if (after) this.set(leaf, after);
    else this.del(leaf);
  }

  /** Valueless leaf: set when turned on, delete when turned off. */
  flag(leaf: string, before: boolean, after: boolean): void {
    if (before === after) return;
    if (after) this.set(leaf);
    else this.del(leaf);
  }

  /** `multi:` leaf diffed by value. */
  multi(leaf: string, before: string[], after: string[]): void {
    for (const v of before) if (!after.includes(v)) this.del(leaf, v);
    for (const v of after) if (!before.includes(v)) this.set(leaf, v);
  }

  /** A section the edit empties is deleted as one node; otherwise its leaves are diffed. */
  section(name: string, beforeEmpty: boolean, afterEmpty: boolean, leaves: () => void): void {
    if (!beforeEmpty && afterEmpty) this.del(name);
    else leaves();
  }
}

const noFlags = (obj: Record<string, unknown>, keys: readonly string[]) => keys.every((k) => !obj[k]);
const noValues = (obj: Record<string, unknown>, keys: readonly string[]) => keys.every((k) => !obj[k]);

function dhcpEmpty(d: DhcpForm): boolean {
  return noFlags(d, DHCP_FLAGS) && noValues(d, DHCP_VALUES) && d.reject.length === 0;
}

function dhcpv6Empty(d: Dhcpv6Form, pdNeedsInterface: boolean): boolean {
  // Where a PD needs an interface, a stored PD whose last interface the edit removed is
  // deleted, so it does not keep the section. Elsewhere any PD row keeps it.
  const noPd = pdNeedsInterface ? d.pd.every((p) => p.interfaces.length === 0) : d.pd.length === 0;
  return noFlags(d, DHCPV6_FLAGS) && !d.duid && noPd;
}

function ipEmpty(d: IpForm): boolean {
  return noFlags(d, IP_FLAGS) && noValues(d, IP_VALUES);
}

function ipv6Empty(d: Ipv6Form): boolean {
  return noFlags(d, IPV6_FLAGS) && noValues(d, IPV6_VALUES) && d.address_eui64.length === 0;
}

/** The `ipv6 address` group: autoconf, eui64, interface-identifier, no-default-link-local. */
function ipv6AddressEmpty(d: Ipv6Form): boolean {
  return !d.address_autoconf && !d.address_no_default_link_local && !d.address_interface_identifier && d.address_eui64.length === 0;
}

const IPV6_ADDRESS_LEAVES: readonly string[] = ["address_autoconf", "address_no_default_link_local", "address_interface_identifier"];

function pdOps(e: Emitter, before: PdForm[], after: PdForm[], pdNeedsInterface: boolean): void {
  const stored = new Map(before.map((p) => [p.id, p]));
  const kept = new Set(after.map((p) => p.id));
  for (const p of before) if (!kept.has(p.id)) e.del("dhcpv6_options_pd", p.id);
  for (const p of after) {
    const old = stored.get(p.id);
    if (!old) {
      // Where a PD exists only through an interface, the interfaces are set first.
      for (const i of p.interfaces) {
        e.set("dhcpv6_options_pd_interface", p.id, i.name);
        if (i.address) e.set("dhcpv6_options_pd_interface_address", p.id, i.name, i.address);
        if (i.sla_id) e.set("dhcpv6_options_pd_interface_sla_id", p.id, i.name, i.sla_id);
      }
      if (p.length) e.set("dhcpv6_options_pd_length", p.id, p.length);
      // A PD with neither an interface nor a length is the bare node (only where one may exist).
      else if (p.interfaces.length === 0 && !pdNeedsInterface) e.set("dhcpv6_options_pd", p.id);
      continue;
    }
    // Where a PD without an interface fails verify, removing its last interface removes the PD;
    // elsewhere the interface is deleted below and the PD stays.
    if (p.interfaces.length === 0 && pdNeedsInterface) {
      e.del("dhcpv6_options_pd", p.id);
      continue;
    }
    if (old.length !== p.length) {
      if (p.length) e.set("dhcpv6_options_pd_length", p.id, p.length);
      else e.del("dhcpv6_options_pd_length", p.id);
    }
    const oldIfaces = new Map(old.interfaces.map((i) => [i.name, i]));
    const keptIfaces = new Set(p.interfaces.map((i) => i.name));
    for (const i of old.interfaces) if (!keptIfaces.has(i.name)) e.del("dhcpv6_options_pd_interface", p.id, i.name);
    for (const i of p.interfaces) {
      const was = oldIfaces.get(i.name);
      if (!was) e.set("dhcpv6_options_pd_interface", p.id, i.name);
      const pairs: [string, string, string][] = [
        ["dhcpv6_options_pd_interface_address", was?.address ?? "", i.address],
        ["dhcpv6_options_pd_interface_sla_id", was?.sla_id ?? "", i.sla_id],
      ];
      for (const [leaf, from, to] of pairs) {
        if (from === to) continue;
        if (to) e.set(leaf, p.id, i.name, to);
        else e.del(leaf, p.id, i.name);
      }
    }
  }
}

/**
 * The ops of the leaves every level shares. `mirrorNode`: the device holds a
 * `mirror` node, even a bare one. `addressNode`: the parent's builder can
 * delete the whole `ipv6 address` node (otherwise an emptied group is cleared
 * leaf by leaf). `rules`: the level's DHCPv6 verify rules.
 */
export function subOps(
  e: Emitter,
  b: SubForm,
  a: SubForm,
  mirrorNode: boolean,
  addressNode: boolean,
  rules: SubRules = ETHERNET_SUB_RULES,
): void {
  e.leaf("description", b.description, a.description);
  e.multi("address", b.addresses, a.addresses);
  e.leaf("mtu", b.mtu, a.mtu);
  e.leaf("mac", b.mac, a.mac);
  e.leaf("vrf", b.vrf, a.vrf);
  e.flag("disable", b.disable, a.disable);
  e.flag("disable_link_detect", b.disable_link_detect, a.disable_link_detect);

  // Deleting both mirror leaves leaves a bare `mirror {}` that still blocks
  // redirect, so a mirror that ends empty is removed as one node.
  const leavesBefore = Boolean(b.mirror_ingress || b.mirror_egress);
  const leavesAfter = Boolean(a.mirror_ingress || a.mirror_egress);
  if ((mirrorNode || leavesBefore) && !leavesAfter && (leavesBefore || a.redirect)) {
    e.del("mirror");
  } else {
    e.leaf("mirror_ingress", b.mirror_ingress, a.mirror_ingress);
    e.leaf("mirror_egress", b.mirror_egress, a.mirror_egress);
  }
  e.leaf("redirect", b.redirect, a.redirect);

  const bd = b.dhcp_options;
  const ad = a.dhcp_options;
  e.section("dhcp_options", dhcpEmpty(bd), dhcpEmpty(ad), () => {
    for (const k of DHCP_VALUES) e.leaf(`dhcp_options_${k}`, bd[k], ad[k]);
    for (const k of DHCP_FLAGS) e.flag(`dhcp_options_${k}`, bd[k], ad[k]);
    e.multi("dhcp_options_reject", bd.reject, ad.reject);
  });

  const b6 = b.dhcpv6_options;
  const a6 = a.dhcpv6_options;
  const needsInterface = rules.pdNeedsInterface;
  e.section("dhcpv6_options", dhcpv6Empty(b6, needsInterface), dhcpv6Empty(a6, needsInterface), () => {
    e.leaf("dhcpv6_options_duid", b6.duid, a6.duid);
    for (const k of DHCPV6_FLAGS) e.flag(`dhcpv6_options_${k}`, b6[k], a6[k]);
    pdOps(e, b6.pd, a6.pd, needsInterface);
  });

  e.section("ip", ipEmpty(b.ip), ipEmpty(a.ip), () => {
    for (const k of IP_VALUES) e.leaf(`ip_${k}`, b.ip[k], a.ip[k]);
    for (const k of IP_FLAGS) e.flag(`ip_${k}`, b.ip[k], a.ip[k]);
  });

  e.section("ipv6", ipv6Empty(b.ipv6), ipv6Empty(a.ipv6), () => {
    // Clearing the last address leaf leaves a bare `ipv6 address {}`, so an emptied group goes as one node.
    const addressCleared = addressNode && !ipv6AddressEmpty(b.ipv6) && ipv6AddressEmpty(a.ipv6);
    if (addressCleared) e.del("ipv6_address");
    const keep = (k: string) => !(addressCleared && IPV6_ADDRESS_LEAVES.includes(k));
    for (const k of IPV6_VALUES) if (keep(k)) e.leaf(`ipv6_${k}`, b.ipv6[k], a.ipv6[k]);
    for (const k of IPV6_FLAGS) if (keep(k)) e.flag(`ipv6_${k}`, b.ipv6[k], a.ipv6[k]);
    if (!addressCleared) e.multi("ipv6_address_eui64", b.ipv6.address_eui64, a.ipv6.address_eui64);
  });
}

function eapolEmpty(e: EapolForm): boolean {
  return !e.certificate && e.ca_certificate.length === 0 && !e.passphrase;
}

/**
 * The `eapol` ops (normalized forms). A bare `eapol {}` fails verify, and
 * `certificate` cannot be deleted while other eapol leaves stay, so clearing
 * EAPoL or its certificate deletes the node. The stored passphrase loads as
 * the mask: unchanged it emits nothing. `configured`: the device holds an
 * `eapol` node, even a bare one.
 */
export function eapolOps(e: Emitter, b: EapolForm, a: EapolForm, configured: boolean): void {
  const eapolNode = configured || !eapolEmpty(b);
  const certificateCleared = Boolean(b.certificate) && !a.certificate;
  e.section("eapol", !eapolNode, eapolEmpty(a) || certificateCleared, () => {
    e.leaf("eapol_certificate", b.certificate, a.certificate);
    e.multi("eapol_ca_certificate", b.ca_certificate, a.ca_certificate);
    e.leaf("eapol_passphrase", b.passphrase, a.passphrase);
  });
}

/**
 * Ops that turn the loaded interface (null: none) into the form. A create
 * starts with the bare `set_interface`, which commits alone. Run
 * `ethernetProblem` first.
 */
export function ethernetSaveOps(original: EthernetInterface | null, form: EthernetForm): EthernetOp[] {
  const b = normalizeEthernet(ethernetForm(original));
  const a = normalizeEthernet(form);
  const e = new Emitter("", []);
  if (!original) e.ops.push({ op: "set_interface", args: [] });
  subOps(e, b, a, original?.mirror.configured ?? false, true);
  e.leaf("hw_id", b.hw_id, a.hw_id);
  e.leaf("speed", b.speed, a.speed);
  e.leaf("duplex", b.duplex, a.duplex);
  e.flag("disable_flow_control", b.disable_flow_control, a.disable_flow_control);
  e.flag("switchdev", b.switchdev, a.switchdev);

  e.section("offload", noFlags(b.offload, OFFLOAD_FLAGS), noFlags(a.offload, OFFLOAD_FLAGS), () => {
    for (const k of OFFLOAD_FLAGS) e.flag(`offload_${k}`, b.offload[k], a.offload[k]);
  });
  const rbEmpty = (r: { rx: string; tx: string }) => !r.rx && !r.tx;
  e.section("ring_buffer", rbEmpty(b.ring_buffer), rbEmpty(a.ring_buffer), () => {
    e.leaf("ring_buffer_rx", b.ring_buffer.rx, a.ring_buffer.rx);
    e.leaf("ring_buffer_tx", b.ring_buffer.tx, a.ring_buffer.tx);
  });
  const bi = b.interrupt_coalescing;
  const ai = a.interrupt_coalescing;
  const icEmpty = (ic: typeof bi) => noFlags(ic, COALESCE_FLAGS) && noValues(ic, COALESCE_VALUES);
  e.section("interrupt_coalescing", icEmpty(bi), icEmpty(ai), () => {
    for (const k of COALESCE_VALUES) e.leaf(`interrupt_coalescing_${k}`, bi[k], ai[k]);
    for (const k of COALESCE_FLAGS) e.flag(`interrupt_coalescing_${k}`, bi[k], ai[k]);
  });

  // `evpn` holds only `uplink`: turning it off removes the node, so no bare `evpn {}` stays.
  if (b.evpn_uplink && !a.evpn_uplink) e.del("evpn");
  else if (!b.evpn_uplink && a.evpn_uplink) e.set("evpn_uplink");

  eapolOps(e, b.eapol, a.eapol, original?.eapol.configured ?? false);
  return e.ops;
}

export function ethernetDeleteOps(): EthernetOp[] {
  return [{ op: "delete_interface", args: [] }];
}

/** The VLAN ids that follow the interface in every op of this VLAN. */
function vlanIds(level: VlanLevel, f: VlanForm): string[] {
  return level === "vif-c" ? [f.s_vlan_id, f.vlan_id] : [f.vlan_id];
}

/**
 * Ops that turn the loaded VLAN (null: none) into the form. A create starts
 * with the bare `set_vif` / `set_vif_s` / `set_vif_c`; an edit never deletes
 * and re-creates the VLAN. Run `vlanProblem` first. `rules`: the verify rules
 * of the parent's VLAN levels (the capabilities' `rules`).
 */
export function vlanSaveOps(
  level: VlanLevel,
  original: VlanConfig | null,
  form: VlanForm,
  addressNode = true,
  rules: SubRules = ETHERNET_SUB_RULES,
): EthernetOp[] {
  const a = normalizeVlan(form);
  const b = normalizeVlan(vlanForm(original, { parent: a.parent, sVlanId: a.s_vlan_id }));
  const ids = vlanIds(level, a);
  const e = new Emitter(LEVEL_PREFIX[level], ids);
  if (!original) e.ops.push({ op: `set_${LEVEL_TAG[level]}`, args: ids });
  subOps(e, b, a, original?.mirror.configured ?? false, addressNode, rules);
  if (level === "vif") {
    e.leaf("egress_qos", b.egress_qos, a.egress_qos);
    e.leaf("ingress_qos", b.ingress_qos, a.ingress_qos);
  }
  if (level === "vif-s") e.leaf("protocol", b.protocol, a.protocol);
  return e.ops;
}

/** The `vlan` catalog's message group of each VLAN level. */
export const VLAN_LEVEL_KEY = { vif: "vif", "vif-s": "vifS", "vif-c": "vifC" } as const satisfies Record<VlanLevel, string>;

/** The VLAN a delete removes: its level and the ids that name it under its parent. */
export interface VlanDeleteTarget {
  level: VlanLevel;
  parentInterface: string;
  vlanId: string;
  /** The vif-s of a vif-c. */
  sVlanId?: string;
}

/** A parent's VLANs as a delete reads them; a bridge has no vif-s. */
interface VlanHolder {
  name: string;
  vif: VIFConfig[];
  vif_s?: VIFSConfig[];
}

/** The VLAN `target` names as `parents` now hold it, or null once it is gone. */
export function findVlanTarget(parents: VlanHolder[], target: VlanDeleteTarget): SubInterfaceConfig | null {
  const parent = parents.find((p) => p.name === target.parentInterface);
  if (!parent) return null;
  if (target.level === "vif") return parent.vif.find((vif) => vif.vlan_id === target.vlanId) ?? null;
  const vifS = (parent.vif_s ?? []).find((s) => s.vlan_id === (target.level === "vif-s" ? target.vlanId : target.sVlanId));
  if (!vifS) return null;
  return target.level === "vif-s" ? vifS : (vifS.vif_c.find((c) => c.vlan_id === target.vlanId) ?? null);
}

/** Remove a whole VLAN (`ids`: the VLAN id, or the S and C ids of a vif-c). */
export function vlanDeleteOps(level: VlanLevel, ids: string[]): EthernetOp[] {
  return [{ op: `delete_${LEVEL_TAG[level]}`, args: ids }];
}

/** Ops as a batch router takes them: the arguments joined by its separator. */
export function wireOperations(ops: EthernetOp[], separator: string): WireBatchOperation[] {
  return ops.map((o) => (o.args.length ? { op: o.op, value: o.args.join(separator) } : { op: o.op }));
}

/** The full name of a VLAN (`eth0.10`, `eth0.200.30`). */
export function vlanFullName(level: VlanLevel, f: Pick<VlanForm, "parent" | "s_vlan_id" | "vlan_id">): string {
  const parent = f.parent.trim();
  return level === "vif-c"
    ? `${parent}.${f.s_vlan_id.trim()}.${f.vlan_id.trim()}`
    : `${parent}.${f.vlan_id.trim()}`;
}

// ============================================================================
// Save checks
// ============================================================================

/** The dialog area a problem's field sits in, so the dialog can show that tab. */
export type ProblemArea = "basic" | "ip" | "dhcp" | "advanced" | "eapol";

/** Plain numeric fields whose message is the shared `{field} ... {min} to {max}` line. */
export type RangeField =
  | "mtu"
  | "vlanId"
  | "customerVlanId"
  | "defaultRouteDistance"
  | "arpCacheTimeout"
  | "baseReachableTime"
  | "dadTransmits"
  | "ringBufferRx"
  | "ringBufferTx"
  | CoalesceValue;

export type EthernetProblemKey =
  | "capabilitiesMissing"
  | "nameRequired"
  | "range"
  | "descriptionTooLong"
  | "addressInvalid"
  | "macInvalid"
  | "hwIdInvalid"
  | "mtuAboveParent"
  | "mtuBelowVlan"
  | "mtuNeedsIpv6Off"
  | "speedDuplexMismatch"
  | "mirrorWithRedirect"
  | "clientIdInvalid"
  | "hostNameInvalid"
  | "userClassInvalid"
  | "vendorClassIdInvalid"
  | "rejectInvalid"
  | "duidInvalid"
  | "temporaryWithParametersOnly"
  | "pdIdInvalid"
  | "pdIdDuplicate"
  | "pdLengthRange"
  | "pdInterfaceRequired"
  | "pdInterfaceNameRequired"
  | "pdInterfaceDuplicate"
  | "pdAddressRange"
  | "pdSlaIdRange"
  | "pdSlaIdDuplicate"
  | "pdSlaIdPosition"
  | "ipAdjustMssInvalid"
  | "ipv6AdjustMssInvalid"
  | "eui64Invalid"
  | "interfaceIdentifierInvalid"
  | "eapolCertificateRequired"
  | "passphraseMask"
  | "parentRequired"
  | "sVlanRequired"
  | "vlanIdExists"
  | "egressQosInvalid"
  | "ingressQosInvalid";

export interface EthernetProblem {
  key: EthernetProblemKey;
  area: ProblemArea;
  values?: Record<string, string | number>;
  /** Set for `range`: which field. */
  field?: RangeField;
}

export function problem(
  key: EthernetProblemKey,
  area: ProblemArea,
  values?: Record<string, string | number>,
): EthernetProblem {
  return values ? { key, area, values } : { key, area };
}

function rangeProblem(field: RangeField, area: ProblemArea, range: NumberRange): EthernetProblem {
  return { key: "range", area, field, values: { min: range.min, max: range.max } };
}

const QOS_RE = /^[:0-7 ]+$/;

const utf8Bytes = (v: string) => new TextEncoder().encode(v).length;

function adjustMssOk(value: string, caps: SubLeafCapabilities): boolean {
  return !value || caps.values.adjust_mss_keywords.includes(value) || (/^\d+$/.test(value) && inRange(value, caps.ranges.adjust_mss));
}

/** Effective MTU of an interface (ethernet or bond parent) whose `mtu` may be unset. */
function parentMtu(mtu: string | null | undefined): number {
  return mtu && /^\d+$/.test(mtu.trim()) ? Number(mtu.trim()) : PARENT_DEFAULT_MTU;
}

/** A set VLAN MTU as a number; null when unset (a VLAN has no default). */
function setMtu(mtu: string | null | undefined): number | null {
  return mtu && /^\d+$/.test(mtu.trim()) ? Number(mtu.trim()) : null;
}

/**
 * The SLA id two delegated interfaces of one prefix delegation share, or null.
 * The device counts an interface without one as its position among them in
 * name order (`dum97` before `dum100`), starting at 0; `unset` names that one.
 */
function repeatedSlaId(interfaces: readonly { name: string; sla_id: string }[]): { sla: string; unset?: string } | null {
  const byName = [...interfaces].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const ids = byName.map((i, position) => wholeText(i.sla_id) || String(position));
  const sla = ids.find((id, n) => ids.indexOf(id) !== n);
  if (sla === undefined) return null;
  return { sla, unset: byName.find((i, n) => ids[n] === sla && !i.sla_id)?.name };
}

/**
 * Checks of the leaves every level shares. `stored` is the loaded form
 * (normalized) or null on create: an address or EUI-64 prefix already on the
 * device is not re-checked by the stricter client rules. `rules`: the level's
 * verify rules.
 */
export function subProblem(
  stored: SubForm | null,
  n: SubForm,
  caps: SubLeafCapabilities,
  rules: SubRules = ETHERNET_SUB_RULES,
): EthernetProblem | null {
  const r = caps.ranges;
  const added = (value: string, before: string[] | undefined) => !before?.includes(value);
  if (utf8Bytes(n.description) > r.description_bytes.max) {
    return problem("descriptionTooLong", "basic", { max: r.description_bytes.max });
  }
  for (const value of n.addresses) {
    if (caps.values.address_keywords.includes(value)) continue;
    if (!added(value, stored?.addresses)) continue;
    if (!isInterfaceAddress(value) || (caps.addressIpv6Network === false && ipv6NetworkBelowHostRoute(value))) {
      return problem("addressInvalid", "basic", { value });
    }
  }
  if (r.mtu && !inRange(n.mtu, r.mtu)) return rangeProblem("mtu", "basic", r.mtu);
  if (n.mac && !isMacAddress(n.mac)) return problem("macInvalid", "basic");

  // IPv4 / IPv6
  if (!adjustMssOk(n.ip.adjust_mss, caps)) {
    return problem("ipAdjustMssInvalid", "ip", { ...r.adjust_mss, keywords: caps.values.adjust_mss_keywords.join(", ") });
  }
  if (!inRange(n.ip.arp_cache_timeout, r.arp_cache_timeout)) {
    return rangeProblem("arpCacheTimeout", "ip", r.arp_cache_timeout);
  }
  if (!adjustMssOk(n.ipv6.adjust_mss, caps)) {
    return problem("ipv6AdjustMssInvalid", "ip", { ...r.adjust_mss, keywords: caps.values.adjust_mss_keywords.join(", ") });
  }
  if (!inRange(n.ipv6.base_reachable_time, r.base_reachable_time)) {
    return rangeProblem("baseReachableTime", "ip", r.base_reachable_time);
  }
  if (!inRange(n.ipv6.dup_addr_detect_transmits, r.dup_addr_detect_transmits)) {
    return rangeProblem("dadTransmits", "ip", r.dup_addr_detect_transmits);
  }
  if (n.ipv6.address_interface_identifier && !isInterfaceIdentifier(n.ipv6.address_interface_identifier)) {
    return problem("interfaceIdentifierInvalid", "ip");
  }
  for (const value of n.ipv6.address_eui64) {
    if (added(value, stored?.ipv6.address_eui64) && !isEui64Prefix(value)) {
      return problem("eui64Invalid", "ip", { value });
    }
  }

  // DHCP / DHCPv6
  const d = n.dhcp_options;
  if (d.client_id && !isDhcpOptionText(d.client_id)) return problem("clientIdInvalid", "dhcp");
  if (d.host_name && !isHostName(d.host_name)) return problem("hostNameInvalid", "dhcp");
  if (d.user_class && !isDhcpOptionText(d.user_class)) return problem("userClassInvalid", "dhcp");
  if (d.vendor_class_id && !isDhcpOptionText(d.vendor_class_id)) return problem("vendorClassIdInvalid", "dhcp");
  if (!inRange(d.default_route_distance, r.dhcp_default_route_distance)) {
    return rangeProblem("defaultRouteDistance", "dhcp", r.dhcp_default_route_distance);
  }
  for (const value of d.reject) {
    if (!isIPv4Address(value) && !isIPv4Prefix(value)) return problem("rejectInvalid", "dhcp", { value });
  }
  const d6 = n.dhcpv6_options;
  if (d6.duid && !isDuid(d6.duid)) return problem("duidInvalid", "dhcp");
  if (rules.temporaryExcludesParametersOnly && d6.temporary && d6.parameters_only) {
    return problem("temporaryWithParametersOnly", "dhcp");
  }
  const storedPds = new Set((stored?.dhcpv6_options.pd ?? []).map((p) => p.id));
  const seenPds = new Set<string>();
  for (const [index, p] of d6.pd.entries()) {
    if (!p.id || !/^\d+$/.test(p.id) || !inRange(p.id, r.pd_id)) {
      return problem("pdIdInvalid", "dhcp", { position: index + 1, min: r.pd_id.min, max: r.pd_id.max });
    }
    if (seenPds.has(p.id)) return problem("pdIdDuplicate", "dhcp", { id: p.id });
    seenPds.add(p.id);
    if (!inRange(p.length, r.pd_length)) {
      return problem("pdLengthRange", "dhcp", { id: p.id, min: r.pd_length.min, max: r.pd_length.max });
    }
    // A stored PD emptied of interfaces is removed; a new one cannot exist without one.
    if (rules.pdNeedsInterface && p.interfaces.length === 0 && !storedPds.has(p.id)) {
      return problem("pdInterfaceRequired", "dhcp", { id: p.id });
    }
    const names = new Set<string>();
    for (const i of p.interfaces) {
      if (!i.name) return problem("pdInterfaceNameRequired", "dhcp", { id: p.id });
      if (names.has(i.name)) return problem("pdInterfaceDuplicate", "dhcp", { id: p.id, name: i.name });
      names.add(i.name);
      const at = { id: p.id, name: i.name };
      if (!inRange(i.address, r.pd_interface_address)) {
        return problem("pdAddressRange", "dhcp", { ...at, min: r.pd_interface_address.min, max: r.pd_interface_address.max });
      }
      if (!inRange(i.sla_id, r.pd_sla_id)) {
        return problem("pdSlaIdRange", "dhcp", { ...at, min: r.pd_sla_id.min, max: r.pd_sla_id.max });
      }
    }
    const repeated = rules.pdSlaIdUnique === false ? null : repeatedSlaId(p.interfaces);
    if (repeated?.unset) return problem("pdSlaIdPosition", "dhcp", { id: p.id, sla: repeated.sla, name: repeated.unset });
    if (repeated) return problem("pdSlaIdDuplicate", "dhcp", { id: p.id, sla: repeated.sla });
  }

  // Mirror / redirect
  if (rules.mirrorVerified && (n.mirror_ingress || n.mirror_egress) && n.redirect) {
    return problem("mirrorWithRedirect", "advanced");
  }
  return null;
}

/**
 * The stored VLAN of `parent` whose MTU exceeds the parent's own `mtu` (unset:
 * the parent default), as a problem. The parent caps each vif and vif-s, and
 * each vif-c of a vif-s without its own MTU.
 */
export function mtuBelowVlanProblem(parent: VlanParent, mtu: string): EthernetProblem | null {
  const own = parentMtu(mtu);
  const capped: { vlan: string; mtu: string | null }[] = [];
  for (const v of parent.vif) capped.push({ vlan: `${parent.name}.${v.vlan_id}`, mtu: v.mtu });
  for (const s of parent.vif_s) {
    capped.push({ vlan: `${parent.name}.${s.vlan_id}`, mtu: s.mtu });
    if (setMtu(s.mtu) === null) {
      for (const c of s.vif_c) capped.push({ vlan: `${parent.name}.${s.vlan_id}.${c.vlan_id}`, mtu: c.mtu });
    }
  }
  for (const v of capped) {
    const set = setMtu(v.mtu);
    if (set !== null && set > own) return problem("mtuBelowVlan", "basic", { vlan: v.vlan, mtu: v.mtu ?? "" });
  }
  return null;
}

/**
 * An MTU below the IPv6 minimum while IPv6 is on (no `no-default-link-local`,
 * or an IPv6 address, `dhcpv6`, EUI-64 prefix, SLAAC or interface
 * identifier), as a problem. Runs
 * only when this save changes one of those leaves (`stored`: the loaded form,
 * normalized; null on create), so a stored state does not hold an unrelated
 * edit up.
 */
export function mtuNeedsIpv6OffProblem(stored: SubForm | null, n: SubForm): EthernetProblem | null {
  return saveNeedsIpv6Off(stored, n) ? problem("mtuNeedsIpv6Off", "basic", { min: IPV6_MIN_MTU }) : null;
}

/** The first reason the lab would reject this ethernet save, or null. */
export function ethernetProblem(
  original: EthernetInterface | null,
  form: EthernetForm,
  caps: Caps,
): EthernetProblem | null {
  const sub = ethernetSubCapabilities(caps);
  if (!caps || !sub) return problem("capabilitiesMissing", "basic");
  const n = normalizeEthernet(form);
  const stored = original ? normalizeEthernet(ethernetForm(original)) : null;
  if (!original && !n.name) return problem("nameRequired", "basic");
  const shared = subProblem(stored, n, sub);
  if (shared) return shared;
  if (n.hw_id && !isMacAddress(n.hw_id)) return problem("hwIdInvalid", "basic");
  // Unset speed and duplex are `auto`; the lab wants both auto or both fixed.
  if (((n.speed || "auto") === "auto") !== ((n.duplex || "auto") === "auto")) {
    return problem("speedDuplexMismatch", "basic");
  }
  if (original) {
    const below = mtuBelowVlanProblem(original, n.mtu);
    if (below) return below;
  }
  const ipv6Off = mtuNeedsIpv6OffProblem(stored, n);
  if (ipv6Off) return ipv6Off;
  const rb = caps.ranges.ring_buffer;
  if (!inRange(n.ring_buffer.rx, rb)) return rangeProblem("ringBufferRx", "advanced", rb);
  if (!inRange(n.ring_buffer.tx, rb)) return rangeProblem("ringBufferTx", "advanced", rb);
  for (const k of COALESCE_VALUES) {
    const range = caps.ranges[coalesceRangeKey(k)];
    if (!inRange(n.interrupt_coalescing[k], range)) return rangeProblem(k, "advanced", range);
  }
  return eapolProblem(stored?.eapol ?? null, n.eapol);
}

/**
 * The `eapol` checks (normalized forms; `stored` null on create): a typed
 * passphrase may not hold the mask, and new leaves need a certificate.
 */
export function eapolProblem(stored: EapolForm | null, n: EapolForm): EthernetProblem | null {
  const storedPassphrase = stored?.passphrase === MASKED_SECRET;
  if (n.passphrase.includes(MASKED_SECRET) && !(storedPassphrase && n.passphrase === MASKED_SECRET)) {
    return problem("passphraseMask", "eapol");
  }
  // Clearing a stored certificate removes EAPoL; new leaves without one cannot commit.
  if (!eapolEmpty(n) && !n.certificate && !stored?.certificate) {
    return problem("eapolCertificateRequired", "eapol");
  }
  return null;
}

/** The first reason the lab would reject this VLAN save, or null. */
export function vlanProblem(
  level: VlanLevel,
  original: VlanConfig | null,
  form: VlanForm,
  caps: SubInterfaceCapabilities | null,
  parents: VlanParent[],
): EthernetProblem | null {
  if (!caps) return problem("capabilitiesMissing", "basic");
  const n = normalizeVlan(form);
  const parent = parents.find((p) => p.name === n.parent);
  if (!parent) return problem("parentRequired", "basic");
  const sVlan = level === "vif-c" ? parent.vif_s.find((v) => v.vlan_id === n.s_vlan_id) : undefined;
  if (level === "vif-c" && !sVlan) return problem("sVlanRequired", "basic");
  const idRange = caps.ranges.vlan_id;
  if (!n.vlan_id || !inRange(n.vlan_id, idRange)) {
    return rangeProblem(level === "vif-c" ? "customerVlanId" : "vlanId", "basic", idRange);
  }
  if (!original) {
    // vif and vif-s share one VLAN id space on the parent.
    const taken =
      level === "vif-c"
        ? (sVlan?.vif_c ?? []).map((c) => c.vlan_id)
        : [...parent.vif.map((v) => v.vlan_id), ...parent.vif_s.map((v) => v.vlan_id)];
    if (taken.some((id) => wholeText(id) === wholeText(n.vlan_id))) {
      return problem("vlanIdExists", "basic", { vlan: vlanFullName(level, n) });
    }
  }
  const stored = original ? normalizeVlan(vlanForm(original, { parent: n.parent, sVlanId: n.s_vlan_id })) : null;
  const shared = subProblem(stored, n, caps, caps.rules);
  if (shared) return shared;
  // Every parent's VLAN levels refuse it (a virtual-ethernet one at apply, not verify).
  const ipv6Off = mtuNeedsIpv6OffProblem(stored, n);
  if (ipv6Off) return ipv6Off;
  if (n.mtu) {
    // A vif-c is capped by its vif-s only when the vif-s sets an MTU; otherwise by the parent.
    const sMtu = setMtu(sVlan?.mtu);
    const limit =
      sVlan && sMtu !== null
        ? { name: `${parent.name}.${sVlan.vlan_id}`, mtu: sMtu }
        : { name: parent.name, mtu: parentMtu(parent.mtu) };
    if (Number(n.mtu) > limit.mtu) {
      return problem("mtuAboveParent", "basic", { vlan: vlanFullName(level, n), parent: limit.name, mtu: limit.mtu });
    }
  }
  // A vif-s MTU caps its vif-c; cleared, only the parent caps them.
  const ownSMtu = setMtu(n.mtu);
  if (level === "vif-s" && original && "vif_c" in original && ownSMtu !== null) {
    for (const c of original.vif_c) {
      const mtu = setMtu(c.mtu);
      if (mtu !== null && mtu > ownSMtu) {
        return problem("mtuBelowVlan", "basic", { vlan: `${n.parent}.${n.vlan_id}.${c.vlan_id}`, mtu: c.mtu ?? "" });
      }
    }
  }
  if (level === "vif") {
    if (n.egress_qos && !QOS_RE.test(n.egress_qos)) return problem("egressQosInvalid", "basic");
    if (n.ingress_qos && !QOS_RE.test(n.ingress_qos)) return problem("ingressQosInvalid", "basic");
  }
  return null;
}
