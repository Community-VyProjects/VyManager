/**
 * Batch ops and save checks for the VPP interface screen. One form covers the
 * seven sub-types; a create diffs it against nothing, an edit against the
 * loaded interface. A changed single-value leaf is set, a cleared one deleted,
 * an untouched one emits nothing. `multi:` leaves (address, member) and the
 * keyed children (vif by VLAN id, bridge member by interface) are diffed by
 * key; a list the user empties sends its bulk delete. The save check and the
 * emit read every value through the same normalizer.
 *
 * The router binds the interface from the request. One extra builder argument
 * is sent as `value`; two are joined as `"<vlan_id>:<value>"`.
 */
import type {
  VppAnyConfig,
  VppBatchOperation,
  VppBridgeMember,
  VppConfigResponse,
  VppSubType,
  VppVif,
} from "./vpp";
import { isInterfaceAddress } from "../validators/interface-address";
import { IPV6_MIN_MTU } from "../validators/ipv6-min-mtu";
import { inRange, wholeText, type NumberRange } from "../validators/number-range";
import { utf8Length } from "../validators/utf8-length";
import { withPendingValue } from "../multi-value-pending";
import { canonicalAddress, canonicalPrefix, isIPAddress } from "../validators/ip-address";
import { isMacAddress, isMulticastMac } from "../validators/mac-address";

// ============================================================================
// Lab bounds (node.def on 1.5; 1.4 has no `interfaces vpp`)
// ============================================================================

export const MTU_RANGE: NumberRange = { min: 68, max: 16000 };
/**
 * Bond, GRE, IPIP and VXLAN verify run `verify_mtu_ipv6`, which refuses an MTU
 * below 1280 unless `ipv6 address no-default-link-local` is set; VPP interfaces
 * have no ipv6 node, so the floor always applies. Loopback and vif MTU do not.
 */
export const IPV6_MTU_RANGE: NumberRange = { min: IPV6_MIN_MTU, max: MTU_RANGE.max };
const IPV6_MTU_TYPES: ReadonlySet<VppSubType> = new Set(["bonding", "gre", "ipip", "vxlan"]);

/** The MTU range the lab accepts on this sub-type's own `mtu` leaf. */
export function vppMtuRange(subType: VppSubType): NumberRange {
  return IPV6_MTU_TYPES.has(subType) ? IPV6_MTU_RANGE : MTU_RANGE;
}
export const VLAN_ID_RANGE: NumberRange = { min: 0, max: 4094 };
export const GRE_KEY_RANGE: NumberRange = { min: 0, max: 4294967295 };
export const VNI_RANGE: NumberRange = { min: 0, max: 16777214 };
/** `description` (interface and vif) is `.{0,255}`, counted in UTF-8 bytes. */
export const DESCRIPTION_MAX = 255;
/** An xconnect joins exactly two interfaces (conf_mode verify). */
export const XCONNECT_MEMBER_COUNT = 2;

export const ALL_VPP_SUB_TYPES: VppSubType[] = ["bonding", "bridge", "gre", "ipip", "loopback", "vxlan", "xconnect"];

/** Tag-node name regex per sub-type (`vppbr0` is reserved). */
export const VPP_NAME_PATTERNS: Record<VppSubType, RegExp> = {
  bonding: /^vppbond\d+$/,
  bridge: /^vppbr(?!0$)\d+$/,
  gre: /^vppgre\d+$/,
  ipip: /^vppipip\d+$/,
  loopback: /^vpplo\d+$/,
  vxlan: /^vppvxlan\d+$/,
  xconnect: /^vppxcon\d+$/,
};

export const VPP_NAME_EXAMPLES: Record<VppSubType, string> = {
  bonding: "vppbond0",
  bridge: "vppbr1",
  gre: "vppgre0",
  ipip: "vppipip0",
  loopback: "vpplo0",
  vxlan: "vppvxlan0",
  xconnect: "vppxcon0",
};

/** Sub-types whose tag may exist with no leaf: a create that sets nothing sends the bare `set_<type>`. */
const BARE_CREATE: ReadonlySet<VppSubType> = new Set(["bonding", "bridge", "loopback"]);

// ============================================================================
// Form (what the dialog edits)
// ============================================================================

export interface VppVifForm {
  vlan_id: string;
  description: string;
  disable: boolean;
  addresses: string[];
  mtu: string;
}

export interface VppBridgeMemberForm {
  interface: string;
  bvi: boolean;
}

export interface VppForm {
  name: string;
  description: string;
  disable: boolean;
  mtu: string;
  mac: string;
  mode: string;
  hash_policy: string;
  remote: string;
  source_address: string;
  tunnel_type: string;
  key: string;
  vni: string;
  addresses: string[];
  members: string[];
  bridge_members: VppBridgeMemberForm[];
  vifs: VppVifForm[];
}

/** Single-value text leaves, in emit order; each is `set_<type>_<leaf>` / `delete_<type>_<leaf>`. */
const TEXT_LEAVES = [
  "description",
  "mtu",
  "mac",
  "mode",
  "hash_policy",
  "remote",
  "source_address",
  "tunnel_type",
  "key",
  "vni",
] as const;
type TextLeaf = (typeof TEXT_LEAVES)[number];

export type VppField = TextLeaf | "disable" | "addresses" | "members" | "bridge_members" | "vifs";

/** The leaves each sub-type has on the lab. */
const FIELDS: Record<VppSubType, ReadonlySet<VppField>> = {
  bonding: new Set<VppField>(["description", "disable", "mtu", "mac", "mode", "hash_policy", "addresses", "members", "vifs"]),
  bridge: new Set<VppField>(["description", "bridge_members"]),
  gre: new Set<VppField>(["description", "disable", "mtu", "remote", "source_address", "tunnel_type", "key", "addresses"]),
  ipip: new Set<VppField>(["description", "disable", "mtu", "remote", "source_address", "addresses"]),
  loopback: new Set<VppField>(["description", "disable", "mtu", "mac", "addresses", "vifs"]),
  vxlan: new Set<VppField>(["description", "disable", "mtu", "remote", "source_address", "vni", "addresses"]),
  xconnect: new Set<VppField>(["description", "disable", "members"]),
};

/** True when the sub-type has this leaf; the dialog renders a control only then. */
export function vppHas(subType: VppSubType, field: VppField): boolean {
  return FIELDS[subType].has(field);
}

type Loaded = Record<string, unknown>;

const str = (row: Loaded | null, key: string): string => {
  const v = row?.[key];
  return typeof v === "string" ? v : "";
};
const strings = (row: Loaded | null, key: string): string[] => {
  const v = row?.[key];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
};

export function emptyVifForm(vlanId = ""): VppVifForm {
  return { vlan_id: vlanId, description: "", disable: false, addresses: [], mtu: "" };
}

function vifFormFrom(v: VppVif): VppVifForm {
  return {
    vlan_id: v.vlan_id,
    description: v.description ?? "",
    disable: v.disabled,
    addresses: [...v.addresses],
    mtu: v.mtu ?? "",
  };
}

/**
 * The dialog's starting form: the loaded interface, or a new one named
 * `name`. Optional leaves the device does not hold (bond mode, hash policy,
 * GRE tunnel type) start unset.
 */
export function vppForm(subType: VppSubType, existing: VppAnyConfig | null, name = ""): VppForm {
  const row = existing as unknown as Loaded | null;
  const bridgeRows = subType === "bridge" && Array.isArray(row?.members) ? (row.members as VppBridgeMember[]) : [];
  const vifRows = Array.isArray(row?.vif) ? (row.vif as VppVif[]) : [];
  return {
    name: existing ? existing.name : name,
    description: str(row, "description"),
    disable: row?.disabled === true,
    mtu: str(row, "mtu"),
    mac: str(row, "mac"),
    mode: str(row, "mode"),
    hash_policy: str(row, "hash_policy"),
    remote: str(row, "remote"),
    source_address: str(row, "source_address"),
    tunnel_type: str(row, "tunnel_type"),
    key: str(row, "key"),
    vni: str(row, "vni"),
    addresses: strings(row, "addresses"),
    members: subType === "bridge" ? [] : strings(row, "members"),
    bridge_members: bridgeRows.map((m) => ({ interface: m.interface, bvi: m.bvi })),
    vifs: vifRows.map(vifFormFrom),
  };
}

/** Text typed into an add box but never added; merged into the list on save. */
export interface VppDrafts {
  addresses: string;
  /** One per vif row, by row index. */
  vifAddresses: string[];
}

export const NO_DRAFTS: VppDrafts = { addresses: "", vifAddresses: [] };

/** The form with each pending add-box text merged into its list. */
export function withDrafts(form: VppForm, drafts: VppDrafts): VppForm {
  return {
    ...form,
    addresses: withPendingValue(form.addresses, drafts.addresses, canonicalPrefix),
    vifs: form.vifs.map((v, i) => ({ ...v, addresses: withPendingValue(v.addresses, drafts.vifAddresses[i] ?? "", canonicalPrefix) })),
  };
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** Trimmed, non-empty, de-duplicated (by `key`) list in input order. */
function list(values: string[], key: (v: string) => string = (v) => v): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const v = text(value);
    if (!v || seen.has(key(v))) continue;
    seen.add(key(v));
    out.push(v);
  }
  return out;
}

function normalizeVif(v: VppVifForm): VppVifForm {
  return {
    vlan_id: wholeText(v.vlan_id),
    description: text(v.description),
    disable: v.disable,
    addresses: list(v.addresses, canonicalPrefix),
    mtu: wholeText(v.mtu),
  };
}

const vifIsBlank = (v: VppVifForm) => !v.vlan_id && !v.description && !v.disable && !v.mtu && v.addresses.length === 0;

/**
 * Every value trimmed and every whole number (mtu, key, vni, vif id and vif mtu) in one spelling;
 * leaves the sub-type does not have are emptied so they are never read or sent.
 */
function normalize(subType: VppSubType, f: VppForm): VppForm {
  const has = (field: VppField) => vppHas(subType, field);
  const t = (field: TextLeaf) => (has(field) ? text(f[field]) : "");
  const n = (field: "mtu" | "key" | "vni") => (has(field) ? wholeText(f[field]) : "");
  const bridgeMembers: VppBridgeMemberForm[] = [];
  if (has("bridge_members")) {
    for (const m of f.bridge_members) {
      const name = text(m.interface);
      if (name && !bridgeMembers.some((b) => b.interface === name)) bridgeMembers.push({ interface: name, bvi: m.bvi });
    }
  }
  return {
    name: text(f.name),
    description: t("description"),
    disable: has("disable") ? f.disable : false,
    mtu: n("mtu"),
    mac: t("mac"),
    mode: t("mode"),
    hash_policy: t("hash_policy"),
    remote: t("remote"),
    source_address: t("source_address"),
    tunnel_type: t("tunnel_type"),
    key: n("key"),
    vni: n("vni"),
    addresses: has("addresses") ? list(f.addresses, canonicalPrefix) : [],
    members: has("members") ? list(f.members) : [],
    bridge_members: bridgeMembers,
    // A row the user added and never filled is dropped; one with data but no id is a problem.
    vifs: has("vifs") ? f.vifs.map(normalizeVif).filter((v) => !vifIsBlank(v)) : [],
  };
}

// ============================================================================
// Emit helpers
// ============================================================================

function op(name: string, value?: string): VppBatchOperation {
  return value === undefined ? { op: name } : { op: name, value };
}

/** `"<vlan>:<value>"` for a vif op, else the value itself. */
function scoped(scope: string | undefined, value: string): string {
  return scope === undefined ? value : `${scope}:${value}`;
}

/** Single-value leaf: set replaces, delete only when cleared. */
function leaf(ops: VppBatchOperation[], setOp: string, deleteOp: string, before: string, after: string, scope?: string): void {
  if (before === after) return;
  ops.push(after ? op(setOp, scoped(scope, after)) : op(deleteOp, scope));
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: VppBatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean, scope?: string): void {
  if (before !== after) ops.push(op(after ? setOp : deleteOp, scope));
}

/**
 * `multi:` leaf diffed by key: removed values deleted, added ones set. A list
 * that had entries and ends empty sends the one bulk delete.
 */
function multi(
  ops: VppBatchOperation[],
  names: { set: string; delete: string; bulk: string },
  before: string[],
  after: string[],
  key: (v: string) => string = (v) => v,
  scope?: string,
): void {
  if (before.length > 0 && after.length === 0) {
    ops.push(op(names.bulk, scope));
    return;
  }
  const beforeKeys = new Set(before.map(key));
  const afterKeys = new Set(after.map(key));
  for (const v of before) if (!afterKeys.has(key(v))) ops.push(op(names.delete, scoped(scope, v)));
  for (const v of after) if (!beforeKeys.has(key(v))) ops.push(op(names.set, scoped(scope, v)));
}

/** `v` is the VLAN id the ops name: the stored text of a loaded vif, the normalized id of a new one. */
function vifLeafOps(t: VppSubType, before: VppVifForm, after: VppVifForm, v: string): VppBatchOperation[] {
  const ops: VppBatchOperation[] = [];
  leaf(ops, `set_${t}_vif_description`, `delete_${t}_vif_description`, before.description, after.description, v);
  flag(ops, `set_${t}_vif_disable`, `delete_${t}_vif_disable`, before.disable, after.disable, v);
  leaf(ops, `set_${t}_vif_mtu`, `delete_${t}_vif_mtu`, before.mtu, after.mtu, v);
  multi(
    ops,
    { set: `set_${t}_vif_address`, delete: `delete_${t}_vif_address`, bulk: `delete_${t}_vif_addresses` },
    before.addresses,
    after.addresses,
    canonicalPrefix,
    v,
  );
  return ops;
}

/** The VLAN ids of the loaded vifs as stored, by their normalized id. */
function storedVifIds(vifs: VppVifForm[]): Map<string, string> {
  return new Map(vifs.map((v) => [wholeText(v.vlan_id), v.vlan_id]));
}

/**
 * Vifs keyed by VLAN id: removed deleted, new ones set (bare when leafless), kept ones diffed per leaf.
 * `storedIds` holds the stored spelling of each loaded vif, which every op on that vif names.
 */
function vifOps(
  ops: VppBatchOperation[],
  t: VppSubType,
  before: VppVifForm[],
  after: VppVifForm[],
  storedIds: Map<string, string>,
): void {
  const spelled = (id: string) => storedIds.get(id) ?? id;
  const beforeById = new Map(before.map((v) => [v.vlan_id, v]));
  const afterIds = new Set(after.map((v) => v.vlan_id));
  for (const v of before) if (!afterIds.has(v.vlan_id)) ops.push(op(`delete_${t}_vif`, spelled(v.vlan_id)));
  for (const v of after) {
    const old = beforeById.get(v.vlan_id);
    const leafOps = vifLeafOps(t, old ?? emptyVifForm(v.vlan_id), v, spelled(v.vlan_id));
    if (!old && leafOps.length === 0) ops.push(op(`set_${t}_vif`, v.vlan_id));
    else ops.push(...leafOps);
  }
}

/** Bridge members keyed by interface; the BVI flag is diffed on kept members. */
function bridgeMemberOps(ops: VppBatchOperation[], before: VppBridgeMemberForm[], after: VppBridgeMemberForm[]): void {
  if (before.length > 0 && after.length === 0) {
    ops.push(op("delete_bridge_members"));
    return;
  }
  const beforeByName = new Map(before.map((m) => [m.interface, m]));
  const afterNames = new Set(after.map((m) => m.interface));
  for (const m of before) if (!afterNames.has(m.interface)) ops.push(op("delete_bridge_member", m.interface));
  for (const m of after) {
    const old = beforeByName.get(m.interface);
    if (!old) {
      ops.push(op("set_bridge_member", m.interface));
      if (m.bvi) ops.push(op("set_bridge_member_bvi", m.interface));
    } else {
      flag(ops, "set_bridge_member_bvi", "delete_bridge_member_bvi", old.bvi, m.bvi, m.interface);
    }
  }
}

function diffOps(t: VppSubType, before: VppForm, after: VppForm, storedIds: Map<string, string>): VppBatchOperation[] {
  const ops: VppBatchOperation[] = [];
  for (const field of TEXT_LEAVES) {
    if (vppHas(t, field)) leaf(ops, `set_${t}_${field}`, `delete_${t}_${field}`, before[field], after[field]);
  }
  if (vppHas(t, "disable")) flag(ops, `set_${t}_disable`, `delete_${t}_disable`, before.disable, after.disable);
  if (vppHas(t, "addresses")) {
    multi(ops, { set: `set_${t}_address`, delete: `delete_${t}_address`, bulk: `delete_${t}_addresses` },
      before.addresses, after.addresses, canonicalPrefix);
  }
  if (vppHas(t, "members")) {
    multi(ops, { set: `set_${t}_member`, delete: `delete_${t}_member`, bulk: `delete_${t}_members` },
      before.members, after.members);
  }
  if (vppHas(t, "bridge_members")) bridgeMemberOps(ops, before.bridge_members, after.bridge_members);
  if (vppHas(t, "vifs")) vifOps(ops, t, before.vifs, after.vifs, storedIds);
  return ops;
}

/**
 * Ops that turn `original` (null on create) into the form. Run `vppProblem`
 * first. A create that would set nothing sends the bare tag where the lab
 * allows one.
 */
export function vppOps(subType: VppSubType, original: VppAnyConfig | null, updated: VppForm): VppBatchOperation[] {
  const loaded = vppForm(subType, original);
  const ops = diffOps(subType, normalize(subType, loaded), normalize(subType, updated), storedVifIds(loaded.vifs));
  if (!original && ops.length === 0 && BARE_CREATE.has(subType)) return [op(`set_${subType}`)];
  return ops;
}

export function vppDeleteOps(subType: VppSubType): VppBatchOperation[] {
  return [op(`delete_${subType}`)];
}

// ============================================================================
// Member pickers (shared by the dialog and the save check)
// ============================================================================

/** The loaded VPP rows, per sub-type. */
export type VppRows = Pick<VppConfigResponse, VppSubType>;

export const NO_VPP_ROWS: VppRows = { bonding: [], bridge: [], gre: [], ipip: [], loopback: [], vxlan: [], xconnect: [] };

/** The device state a save is checked against, beyond the interface itself. */
export interface VppSaveContext {
  /** Every configured VPP interface, the edited one included. */
  rows: VppRows;
  /** Names under `vpp settings interface`. */
  settingsInterfaces: string[];
  /** `capabilities.values.vif_address_keywords` (dhcp, dhcpv6). */
  vifAddressKeywords: string[];
  /** Interfaces a VPP feature already holds (`verify_vpp_interface_not_in_feature`). */
  featureInterfaces: string[];
  /** Names under `service pppoe-server interface`. */
  pppoeServerInterfaces: string[];
}

/** What keeps an interface or vif from being removed; `held` is the name actually in use. */
export type VppHold =
  | { kind: "member"; owner: string }
  | { kind: "feature"; held: string }
  | { kind: "pppoe"; held: string };

/** Sub-types whose removal the lab checks against VPP features, and those that also match `<name>.<vlan>`. */
const FEATURE_CHECKED: ReadonlySet<VppSubType> = new Set(["bonding", "gre", "ipip", "loopback", "vxlan"]);
const FEATURE_MATCHES_VLANS: ReadonlySet<VppSubType> = new Set(["bonding", "loopback"]);

/**
 * Why the lab would refuse to remove an interface (`vlan` omitted) or one of
 * its vifs (`vlan` given), or null:
 * - interface still a member of a bond, bridge or xconnect
 *   (`verify_vpp_remove_bridge_interface` / `..._xconnect_...`);
 * - a VPP feature holds it (`verify_vpp_remove_interface`: exact name for
 *   GRE/IPIP/VXLAN, also any `<name>.<vlan>` for a bond or loopback; a vif
 *   removal checks `<name>.<vlan>` itself);
 * - bond only: the PPPoE server uses the bond or one of its vifs.
 */
export function vppRemovalHold(
  subType: VppSubType,
  name: string,
  ctx: Pick<VppSaveContext, "rows" | "featureInterfaces" | "pppoeServerInterfaces">,
  vlan?: string,
): VppHold | null {
  const pppoeChecked = subType === "bonding";
  if (vlan !== undefined) {
    const vif = `${name}.${vlan}`;
    if (FEATURE_MATCHES_VLANS.has(subType) && ctx.featureInterfaces.includes(vif)) return { kind: "feature", held: vif };
    if (pppoeChecked && ctx.pppoeServerInterfaces.includes(vif)) return { kind: "pppoe", held: vif };
    return null;
  }
  const owner = vppMemberOwner(name, name, ctx.rows);
  if (owner) return { kind: "member", owner };
  const holds = (list: string[], vlans: boolean) =>
    list.find((i) => i === name || (vlans && i.startsWith(`${name}.`))) ?? null;
  if (FEATURE_CHECKED.has(subType)) {
    const held = holds(ctx.featureInterfaces, FEATURE_MATCHES_VLANS.has(subType));
    if (held) return { kind: "feature", held };
  }
  if (pppoeChecked) {
    const held = holds(ctx.pppoeServerInterfaces, true);
    if (held) return { kind: "pppoe", held };
  }
  return null;
}

function configuredNames(rows: VppRows, types: VppSubType[]): string[] {
  return types.flatMap((t) => rows[t].map((r) => r.name));
}

/** Sub-types whose rows hold members; the lab lets an interface sit in only one of them. */
const MEMBER_HOLDERS: VppSubType[] = ["bonding", "bridge", "xconnect"];

function memberNamesOf(subType: VppSubType, row: VppAnyConfig): string[] {
  const members = (row as unknown as Loaded).members;
  if (!Array.isArray(members)) return [];
  return subType === "bridge" ? (members as VppBridgeMember[]).map((m) => m.interface) : (members as string[]);
}

/** `<parent>.<vlan>` for every vif of the configured bonds and loopbacks. */
function vifNames(rows: VppRows): string[] {
  return [...rows.bonding, ...rows.loopback].flatMap((r) => r.vif.map((v) => `${r.name}.${v.vlan_id}`));
}

/** Every name the lab accepts as a member of this sub-type, before taking used ones out. */
function allowedMembers(subType: VppSubType, self: string, ctx: VppSaveContext): string[] {
  let names: string[];
  if (subType === "bonding") {
    names = ctx.settingsInterfaces;
  } else if (subType === "bridge") {
    // verify: settings interfaces and any name starting vppbond / vppgre / vpplo / vppvxlan, vifs included.
    names = [
      ...ctx.settingsInterfaces,
      ...configuredNames(ctx.rows, ["bonding", "gre", "loopback", "vxlan"]),
      ...vifNames(ctx.rows),
    ];
  } else if (subType === "xconnect") {
    const vpp = configuredNames(ctx.rows, ALL_VPP_SUB_TYPES).filter((n) => !/^vpp(bond|br|lo)/.test(n));
    names = [...ctx.settingsInterfaces, ...vpp];
  } else {
    return [];
  }
  return [...new Set(names)].filter((n) => n !== self);
}

/**
 * The bond, bridge or xconnect other than `self` that already holds `member`,
 * or null. The lab's `verify_member_conflicts` refuses an interface that is a
 * member of any of them, whatever the sub-type being saved.
 */
export function vppMemberOwner(member: string, self: string, rows: VppRows): string | null {
  for (const t of MEMBER_HOLDERS) {
    const owner = rows[t].find((r) => r.name !== self && memberNamesOf(t, r).includes(member));
    if (owner) return owner.name;
  }
  return null;
}

/**
 * Names the member picker offers: interfaces the lab accepts for this
 * sub-type, minus the interface itself, members any other bond, bridge or
 * xconnect already holds, and interfaces a VPP feature uses.
 */
export function vppMemberOptions(subType: VppSubType, self: string, ctx: VppSaveContext): string[] {
  return allowedMembers(subType, self, ctx).filter(
    (n) => vppMemberOwner(n, self, ctx.rows) === null && !ctx.featureInterfaces.includes(n),
  );
}

/** The bridges that list `gre` as a member. */
function bridgesHolding(gre: string, rows: VppRows): string[] {
  return rows.bridge.filter((b) => b.members.some((m) => m.interface === gre)).map((b) => b.name);
}

// ============================================================================
// Save checks
// ============================================================================

export type VppProblemKey =
  | "nameRequired"
  | "namePattern"
  | "nameExists"
  | "descriptionTooLong"
  | "mtuRange"
  | "macInvalid"
  | "macMulticast"
  | "remoteRequired"
  | "remoteInvalid"
  | "sourceRequired"
  | "sourceInvalid"
  | "remoteEqualsSource"
  | "tunnelTypeRequired"
  | "keyRange"
  | "vniRequired"
  | "vniRange"
  | "addressInvalid"
  | "memberInvalid"
  | "memberInUse"
  | "memberInFeature"
  | "greInBridgeNotTeb"
  | "xconnectMemberCount"
  | "bviNotLoopback"
  | "bviMultiple"
  | "greMemberNotTeb"
  | "vifIdRequired"
  | "vifIdRange"
  | "vifIdDuplicate"
  | "vifDescriptionTooLong"
  | "vifMtuRange"
  | "vifAddressInvalid"
  | "vifInFeature"
  | "vifInPppoe";

export interface VppProblem {
  key: VppProblemKey;
  values?: Record<string, string | number>;
}

function problem(key: VppProblemKey, values?: Record<string, string | number>): VppProblem {
  return values ? { key, values } : { key };
}

const bounds = (range: NumberRange) => ({ min: range.min, max: range.max });

function endpointProblem(n: VppForm): VppProblem | null {
  if (!n.source_address) return problem("sourceRequired");
  if (!isIPAddress(n.source_address)) return problem("sourceInvalid", { value: n.source_address });
  if (!n.remote) return problem("remoteRequired");
  if (!isIPAddress(n.remote)) return problem("remoteInvalid", { value: n.remote });
  if (canonicalAddress(n.remote) === canonicalAddress(n.source_address)) return problem("remoteEqualsSource");
  return null;
}

function memberProblem(
  subType: VppSubType,
  self: string,
  members: string[],
  stored: string[],
  ctx: VppSaveContext,
): VppProblem | null {
  const allowed = allowedMembers(subType, self, ctx);
  // A member already stored was committed on this device; only added ones are checked against the pick list.
  for (const name of members) {
    if (stored.includes(name)) continue;
    const owner = vppMemberOwner(name, self, ctx.rows);
    if (owner) return problem("memberInUse", { name, owner });
    if (ctx.featureInterfaces.includes(name)) return problem("memberInFeature", { name });
    if (!allowed.includes(name)) return problem("memberInvalid", { name });
  }
  return null;
}

function bridgeProblem(n: VppForm, ctx: VppSaveContext): VppProblem | null {
  const bvis = n.bridge_members.filter((m) => m.bvi);
  for (const m of bvis) if (!m.interface.startsWith("vpplo")) return problem("bviNotLoopback", { name: m.interface });
  if (bvis.length > 1) return problem("bviMultiple");
  for (const m of n.bridge_members) {
    if (!m.interface.startsWith("vppgre")) continue;
    const gre = ctx.rows.gre.find((g) => g.name === m.interface);
    if (gre && gre.tunnel_type !== "teb") return problem("greMemberNotTeb", { name: m.interface });
  }
  return null;
}

function vifProblem(vifs: VppVifForm[], ctx: VppSaveContext): VppProblem | null {
  const seen = new Set<string>();
  for (const v of vifs) {
    if (!v.vlan_id) return problem("vifIdRequired");
    if (!inRange(v.vlan_id, VLAN_ID_RANGE)) return problem("vifIdRange", { vlan: v.vlan_id, ...bounds(VLAN_ID_RANGE) });
    if (seen.has(v.vlan_id)) return problem("vifIdDuplicate", { vlan: v.vlan_id });
    seen.add(v.vlan_id);
    if (utf8Length(v.description) > DESCRIPTION_MAX) {
      return problem("vifDescriptionTooLong", { vlan: v.vlan_id, max: DESCRIPTION_MAX });
    }
    if (!inRange(v.mtu, MTU_RANGE)) return problem("vifMtuRange", { vlan: v.vlan_id, ...bounds(MTU_RANGE) });
    for (const a of v.addresses) {
      if (!isInterfaceAddress(a) && !ctx.vifAddressKeywords.includes(a)) {
        return problem("vifAddressInvalid", { vlan: v.vlan_id, value: a });
      }
    }
  }
  return null;
}

/** The first reason the lab would reject this save, or null. */
export function vppProblem(
  subType: VppSubType,
  original: VppAnyConfig | null,
  updated: VppForm,
  ctx: VppSaveContext,
): VppProblem | null {
  const n = normalize(subType, updated);
  const loaded = original ? vppForm(subType, original) : null;
  const stored = loaded ? normalize(subType, loaded) : null;
  const self = original ? original.name : n.name;
  const has = (field: VppField) => vppHas(subType, field);

  if (!original) {
    if (!n.name) return problem("nameRequired");
    if (!VPP_NAME_PATTERNS[subType].test(n.name)) return problem("namePattern", { example: VPP_NAME_EXAMPLES[subType] });
    // Names are unique across every VPP sub-type.
    if (configuredNames(ctx.rows, ALL_VPP_SUB_TYPES).includes(n.name)) return problem("nameExists", { name: n.name });
  }
  if (utf8Length(n.description) > DESCRIPTION_MAX) return problem("descriptionTooLong", { max: DESCRIPTION_MAX });
  const mtuRange = vppMtuRange(subType);
  if (!inRange(n.mtu, mtuRange)) return problem("mtuRange", bounds(mtuRange));
  if (has("mac") && n.mac) {
    if (!isMacAddress(n.mac)) return problem("macInvalid");
    if (subType === "bonding" && isMulticastMac(n.mac)) return problem("macMulticast");
  }
  if (has("remote")) {
    const endpoints = endpointProblem(n);
    if (endpoints) return endpoints;
  }
  if (has("tunnel_type") && !n.tunnel_type) return problem("tunnelTypeRequired");
  if (subType === "gre" && original && n.tunnel_type !== "teb") {
    // A bridge's GRE member must stay teb (bridge verify).
    const [bridge] = bridgesHolding(original.name, ctx.rows);
    if (bridge) return problem("greInBridgeNotTeb", { bridge });
  }
  if (!inRange(n.key, GRE_KEY_RANGE)) return problem("keyRange", bounds(GRE_KEY_RANGE));
  if (has("vni")) {
    if (!n.vni) return problem("vniRequired");
    if (!inRange(n.vni, VNI_RANGE)) return problem("vniRange", bounds(VNI_RANGE));
  }
  for (const value of n.addresses) if (!isInterfaceAddress(value)) return problem("addressInvalid", { value });

  if (has("members")) {
    const members = memberProblem(subType, self, n.members, stored?.members ?? [], ctx);
    if (members) return members;
    if (subType === "xconnect" && n.members.length !== XCONNECT_MEMBER_COUNT) {
      return problem("xconnectMemberCount", { count: XCONNECT_MEMBER_COUNT });
    }
  }
  if (has("bridge_members")) {
    const names = n.bridge_members.map((m) => m.interface);
    const storedNames = (stored?.bridge_members ?? []).map((m) => m.interface);
    const members = memberProblem(subType, self, names, storedNames, ctx);
    if (members) return members;
    const bridge = bridgeProblem(n, ctx);
    if (bridge) return bridge;
  }
  if (has("vifs")) {
    // A removed vif that a VPP feature or the PPPoE server still uses is refused (vif_remove verify).
    // The vif is matched by its normalized id and named, as its users name it, by its stored one.
    const kept = new Set(n.vifs.map((v) => v.vlan_id));
    for (const [id, vlan] of storedVifIds(loaded?.vifs ?? [])) {
      if (kept.has(id)) continue;
      const hold = vppRemovalHold(subType, self, ctx, vlan);
      if (hold?.kind === "feature") return problem("vifInFeature", { vlan, held: hold.held });
      if (hold?.kind === "pppoe") return problem("vifInPppoe", { vlan, held: hold.held });
    }
    return vifProblem(n.vifs, ctx);
  }
  return null;
}
