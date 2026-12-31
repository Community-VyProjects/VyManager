import { first, saveIssue, type SaveIssue } from "../save-issue";
import { isPasswordWord } from "../validators/config-value";
import { isIPv4Address } from "../validators/ipv4-address";
import { wholeText, type NumberRange } from "../validators/number-range";
import { isOspfAreaId } from "../validators/ospf-area-id";
import { pimRange, rangeProblem } from "./pim-save-ops";
import type {
  OspfAccessList,
  OspfAdvancedDraft,
  OspfArea,
  OspfAreaRange,
  OspfAuthentication,
  OspfBatchOperation,
  OspfCapabilities,
  OspfConfig,
  OspfDefaultInformation,
  OspfDistance,
  OspfGracefulRestart,
  OspfInterface,
  OspfMaxMetricRouterLsa,
  OspfMplsTe,
  OspfNeighbor,
  OspfRangeKey,
  OspfRedistribute,
  OspfSegmentRouting,
  OspfSegmentRoutingPrefix,
  OspfSummaryAddress,
  OspfTimersThrottleSpf,
  OspfVirtualLink,
} from "./ospf";
import {
  byKey,
  firstDuplicate,
  flag,
  isSecretMask,
  leaf,
  multi,
  requiredLeaf,
  requiredSecretLeaf,
  rowMaskProblem,
  type Scalar,
  secretMaskProblem,
  type SecretMaskProblem,
  secretText,
  text,
  textOrNull,
  wholeLeaf,
} from "../save-ops";

type Op = OspfBatchOperation;

// ============================================================================
// Save checks. Bounds come from the builder RANGES served in capabilities.
// ============================================================================

export type OspfProblemKey =
  | "referenceBandwidthRange"
  | "maximumPathsRange"
  | "defaultMetricRange"
  | "metricRange"
  | "spfDelayRange"
  | "spfInitialHoldtimeRange"
  | "spfMaxHoldtimeRange"
  | "distanceGlobalRange"
  | "distanceExternalRange"
  | "distanceInterAreaRange"
  | "distanceIntraAreaRange"
  | "onShutdownRange"
  | "onStartupRange"
  | "gracePeriodRange"
  | "supportedGraceTimeRange"
  | "ldpSyncHolddownRange"
  | "refreshTimersRange"
  | "aggregationTimerRange"
  | "pollIntervalRange"
  | "summaryTagRange"
  | "globalBlockLowRange"
  | "globalBlockHighRange"
  | "localBlockLowRange"
  | "localBlockHighRange"
  | "labelDepthRange"
  | "srIndexRange"
  | "defaultCostRange"
  | "costRange"
  | "priorityRange"
  | "bandwidthRange"
  | "helloIntervalRange"
  | "deadIntervalRange"
  | "helloMultiplierRange"
  | "retransmitIntervalRange"
  | "retransmitWindowRange"
  | "transmitDelayRange"
  | "helloMultiplierDeadInterval"
  | "areaIdRequired"
  | "areaIdInvalid"
  | "areaIdExists"
  | "networkExists"
  | "rangePrefixRequired"
  | "rangeDuplicate"
  | "virtualLinkAddressRequired"
  | "virtualLinkDuplicate"
  | "accessListRequired"
  | "accessListDuplicate"
  | "neighborAddressRequired"
  | "neighborDuplicate"
  | "summaryPrefixRequired"
  | "summaryDuplicate"
  | "srPrefixRequired"
  | "srPrefixDuplicate"
  | "summaryTagNoAdvertise"
  | "srIndexRequired"
  | "srBlockPair"
  | "srBlockOrder"
  | "srLocalNeedsGlobal";

/** A keyed error; min and max fill a range message, and `name` is the list row it belongs to. */
export interface OspfProblem extends SaveIssue<OspfProblemKey> {
  /** The segment-routing label block an `srBlock*` problem is about. */
  block?: "global" | "local";
}

type Caps = Pick<OspfCapabilities, "ranges"> | null | undefined;

/** The served range of a key (the generic lookup PIM, PIMv6, NHRP, OpenFabric and OSPFv3 share). */
export function ospfRange(caps: Caps, key: OspfRangeKey): NumberRange | null {
  return pimRange<OspfRangeKey>(caps, key);
}

/** The first of these numeric fields of a form or a list row that is outside its served range. */
function fieldsProblem<T>(
  caps: Caps, item: T, fields: [keyof T, OspfRangeKey, OspfProblemKey][], name?: string,
): OspfProblem | null {
  const issue = first(...fields.map(([field, key, problemKey]) =>
    rangeProblem<OspfRangeKey, OspfProblemKey>(caps, key, problemKey, item[field] as Scalar)));
  return issue && name !== undefined ? { ...issue, params: { ...issue.params, name } } : issue;
}

/** `fieldsProblem` of every row of a list, each named by its key. */
function rowsProblem<T>(
  caps: Caps, rows: T[], key: (row: T) => Scalar, fields: [keyof T, OspfRangeKey, OspfProblemKey][],
): OspfProblem | null {
  return first(...rows.map((row) => fieldsProblem(caps, row, fields, text(key(row)))));
}

/** The problem of a keyed list: a blank name or a name used twice. */
function listProblem<T>(
  items: T[], key: (item: T) => Scalar, blank: OspfProblemKey, duplicate: OspfProblemKey,
): OspfProblem | null {
  const seen = new Set<string>();
  for (const item of items) {
    const name = text(key(item));
    if (!name) return saveIssue(blank);
    if (seen.has(name)) return saveIssue(duplicate);
    seen.add(name);
  }
  return null;
}

// ============================================================================
// Authentication (interface and virtual link)
// ============================================================================

/** Longest md5 key and plaintext password in bytes (same on 1.4 and 1.5). */
const OSPF_MD5_KEY_MAX_BYTES = 16;
const OSPF_PASSWORD_MAX_BYTES = 8;

export type OspfAuthMode = "" | "plaintext-password" | "md5" | "null";

export interface OspfMd5Row {
  id: string;
  value: string;
  /** The id of the stored key the row was filled from; null for a new row or a key stored without a value. */
  loadedId: string | null;
}

export interface OspfAuthDraft {
  mode: OspfAuthMode;
  keys: OspfMd5Row[];
  password: string;
  /** The password field was filled with the mask of a stored password. */
  passwordLoaded: boolean;
}

export const EMPTY_AUTH: OspfAuthentication = { md5_key_ids: {}, plaintext_password: null, null: false };

export function ospfAuthMode(auth: OspfAuthentication | null | undefined): OspfAuthMode {
  if (!auth) return "";
  if (Object.keys(auth.md5_key_ids || {}).length > 0) return "md5";
  if (text(auth.plaintext_password)) return "plaintext-password";
  if (auth.null) return "null";
  return "";
}

/** Form state for a loaded node. Loaded secrets stay as the mask. */
export function ospfAuthDraft(auth: OspfAuthentication | null | undefined): OspfAuthDraft {
  return {
    mode: ospfAuthMode(auth),
    keys: Object.entries(auth?.md5_key_ids || {}).map(([id, value]) => ({ id, value, loadedId: value === "" ? null : wholeText(id) })),
    password: text(auth?.plaintext_password),
    passwordLoaded: !!text(auth?.plaintext_password),
  };
}

/** The key id is a whole number (`01` is key `1`); the key itself is text and stays as typed. */
function draftRows(draft: OspfAuthDraft): OspfMd5Row[] {
  return draft.keys
    .map((row) => ({ ...row, id: wholeText(row.id), value: secretText(row.value) }))
    .filter((row) => row.id !== "" || row.value !== "");
}

/** The payload for the selected mode only. A blank row the user never filled is dropped. */
export function ospfAuthFromDraft(draft: OspfAuthDraft): OspfAuthentication {
  if (draft.mode === "md5") {
    const md5: Record<string, string> = {};
    for (const row of draftRows(draft)) md5[row.id] = row.value;
    return { md5_key_ids: md5, plaintext_password: null, null: false };
  }
  if (draft.mode === "plaintext-password") {
    return { md5_key_ids: {}, plaintext_password: secretText(draft.password), null: false };
  }
  if (draft.mode === "null") return { md5_key_ids: {}, plaintext_password: null, null: true };
  return { ...EMPTY_AUTH };
}

/** The md5 keys of a node by key id, read as a whole number (a stored `007` is key `7`). */
function md5Keys(auth: OspfAuthentication | null | undefined): Map<string, string> {
  const keys = new Map<string, string>();
  for (const [id, value] of Object.entries(auth?.md5_key_ids || {})) keys.set(wholeText(id), value);
  return keys;
}

export type OspfAuthProblem =
  | "md5KeyRequired"
  | "md5KeyIdRequired"
  | "md5KeyIdRange"
  | "md5KeyIdDuplicate"
  | "md5KeyValueRequired"
  | "md5KeyInvalid"
  | "plaintextPasswordRequired"
  | "plaintextPasswordInvalid"
  | SecretMaskProblem;

/** Why the lab would reject a draft (a key under ``auth``), or null. A range or mask problem of an md5 key names its `id`. */
export function ospfAuthProblem(
  original: OspfAuthentication | null | undefined,
  draft: OspfAuthDraft,
  caps: Caps,
): SaveIssue<OspfAuthProblem> | null {
  const before = ospfAuthMode(original);
  if (draft.mode === "md5") {
    const rows = draftRows(draft);
    if (rows.length === 0) return saveIssue("md5KeyRequired");
    const storedKeys = md5Keys(before === "md5" ? original : null);
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row.id) return saveIssue("md5KeyIdRequired");
      const range = rangeProblem<OspfRangeKey, "md5KeyIdRange">(caps, "md5_key_id", "md5KeyIdRange", row.id);
      if (range) return saveIssue(range.problem, { ...range.params, id: row.id });
      if (seen.has(row.id)) return saveIssue("md5KeyIdDuplicate");
      seen.add(row.id);
      if (!row.value) return saveIssue("md5KeyValueRequired");
      const mask = rowMaskProblem(storedKeys.get(row.id), row.value, row.id, row.loadedId);
      if (mask) return saveIssue(mask, { id: row.id });
      if (!isSecretMask(row.value) && !isPasswordWord(row.value, OSPF_MD5_KEY_MAX_BYTES)) {
        return saveIssue("md5KeyInvalid", { max: OSPF_MD5_KEY_MAX_BYTES });
      }
    }
  }
  if (draft.mode === "plaintext-password") {
    const password = secretText(draft.password);
    if (!password) return saveIssue("plaintextPasswordRequired");
    const stored = before === "plaintext-password" ? original?.plaintext_password : null;
    const mask = secretMaskProblem(stored, password, draft.passwordLoaded);
    if (mask) return saveIssue(mask);
    if (!isSecretMask(password) && !isPasswordWord(password, OSPF_PASSWORD_MAX_BYTES)) {
      return saveIssue("plaintextPasswordInvalid", { max: OSPF_PASSWORD_MAX_BYTES });
    }
  }
  return null;
}

/**
 * Authentication ops for one interface (target ``eth0``) or virtual link
 * (target ``area,address``). A masked secret is neither set nor deleted while
 * the mode stays; leaving a mode deletes that mode's node.
 */
export function ospfAuthOps(
  scope: "interface" | "area_virtual_link",
  target: string,
  original: OspfAuthentication | null | undefined,
  updated: OspfAuthentication,
): Op[] {
  const ops: Op[] = [];
  const p = scope;
  const before = ospfAuthMode(original);
  const after = ospfAuthMode(updated);
  const beforeKeys = md5Keys(original);
  const afterKeys = md5Keys(updated);
  // A stored key keeps its spelling in the ops that name it (a stored `007` is deleted and set as `007`).
  const storedIds = new Map(Object.keys(original?.md5_key_ids || {}).map((id) => [wholeText(id), text(id)]));
  const setKey = (key: string, value: string) => {
    const id = storedIds.get(key) ?? key;
    if (scope === "interface") {
      ops.push({ op: "set_interface_authentication_md5_key_id", value: `${target},${id}` });
    }
    ops.push({ op: `set_${p}_authentication_md5_key_id_md5_key`, value: `${target},${id},${value}` });
  };

  if (after === "") {
    if (before !== "") ops.push({ op: `delete_${p}_authentication`, value: target });
    return ops;
  }
  // 1.4 commits several modes on one node; drop every stored mode except the target.
  if (after !== "md5" && beforeKeys.size > 0) {
    ops.push({ op: `delete_${p}_authentication_md5`, value: target });
  }
  if (after !== "plaintext-password" && text(original?.plaintext_password)) {
    ops.push({ op: `delete_${p}_authentication_plaintext_password`, value: target });
  }
  if (after !== "null" && original?.null) ops.push({ op: `delete_${p}_authentication_null`, value: target });
  if (after === "md5") {
    if (before === "md5") {
      for (const id of beforeKeys.keys()) {
        if (!afterKeys.has(id)) {
          ops.push({ op: `delete_${p}_authentication_md5_key_id`, value: `${target},${storedIds.get(id) ?? id}` });
        }
      }
    }
    for (const [id, raw] of afterKeys) {
      const value = secretText(raw);
      // A masked key is kept as stored; a mask on a new key is blocked by ospfAuthProblem.
      if (isSecretMask(value) || value === "") continue;
      setKey(id, value);
    }
  }
  if (after === "plaintext-password") {
    requiredSecretLeaf(ops, `set_${p}_authentication_plaintext_password`, secretText(updated.plaintext_password), target);
  }
  if (after === "null" && before !== "null") {
    ops.push({ op: `set_${p}_authentication_null`, value: target });
  }
  return ops;
}

// ============================================================================
// Interfaces
// ============================================================================

export type OspfPassiveMode = "" | "passive" | "disable";

export function ospfPassiveMode(iface: Pick<OspfInterface, "passive" | "passive_disable"> | null | undefined): OspfPassiveMode {
  if (!iface) return "";
  if (iface.passive_disable) return "disable";
  if (iface.passive) return "passive";
  return "";
}

/** Each leaf op is named after its field; `area` picks a stored ID and is sent as stored. */
const INTERFACE_LEAVES: [keyof OspfInterface, typeof leaf][] = [
  ["area", leaf],
  ["cost", wholeLeaf],
  ["priority", wholeLeaf],
  ["hello_interval", wholeLeaf],
  ["dead_interval", wholeLeaf],
  ["hello_multiplier", wholeLeaf],
  ["retransmit_interval", wholeLeaf],
  ["transmit_delay", wholeLeaf],
  ["network", leaf],
  ["bandwidth", wholeLeaf],
];

const INTERFACE_RANGES: [keyof OspfInterface, OspfRangeKey, OspfProblemKey][] = [
  ["cost", "cost", "costRange"],
  ["priority", "priority", "priorityRange"],
  ["bandwidth", "bandwidth", "bandwidthRange"],
  ["hello_interval", "hello_interval", "helloIntervalRange"],
  ["dead_interval", "dead_interval", "deadIntervalRange"],
  ["hello_multiplier", "hello_multiplier", "helloMultiplierRange"],
  ["retransmit_interval", "retransmit_interval", "retransmitIntervalRange"],
  ["transmit_delay", "transmit_delay", "transmitDelayRange"],
];

/** `opts` are the leaves the form shows on this tree; a hidden one is not checked. */
export function ospfInterfaceProblem(
  updated: OspfInterface,
  caps: Caps,
  opts: { retransmitWindow: boolean; ldpSync: boolean },
): OspfProblem | null {
  if (textOrNull(updated.hello_multiplier) !== null && textOrNull(updated.dead_interval) !== null) {
    return saveIssue("helloMultiplierDeadInterval");
  }
  return first(
    fieldsProblem(caps, updated, INTERFACE_RANGES),
    opts.retransmitWindow
      ? fieldsProblem(caps, updated, [["retransmit_window", "retransmit_window", "retransmitWindowRange"]]) : null,
    opts.ldpSync && updated.ldp_sync
      ? fieldsProblem(caps, updated, [["ldp_sync_holddown", "ldp_sync_holddown", "ldpSyncHolddownRange"]]) : null,
  );
}

export function ospfInterfaceOps(
  original: OspfInterface | null,
  updated: OspfInterface,
  opts: { retransmitWindow: boolean },
): Op[] {
  const ops: Op[] = [];
  const name = text(original?.name ?? updated.name);
  if (!original) ops.push({ op: "set_interface", value: name });

  for (const [field, write] of INTERFACE_LEAVES) {
    write(ops, `set_interface_${field}`, `delete_interface_${field}`,
      original?.[field] as Scalar, updated[field] as Scalar, name);
  }
  if (opts.retransmitWindow) {
    wholeLeaf(ops, "set_interface_retransmit_window", "delete_interface_retransmit_window",
      original?.retransmit_window, updated.retransmit_window, name);
  }

  const passiveBefore = ospfPassiveMode(original);
  const passiveAfter = ospfPassiveMode(updated);
  if (passiveBefore !== passiveAfter) {
    if (passiveAfter === "") ops.push({ op: "delete_interface_passive", value: name });
    else if (passiveAfter === "disable") ops.push({ op: "set_interface_passive_disable", value: name });
    else if (passiveBefore === "disable") ops.push({ op: "delete_interface_passive_disable", value: name });
    else ops.push({ op: "set_interface_passive", value: name });
  }

  if (!updated.bfd) {
    if (original?.bfd) ops.push({ op: "delete_interface_bfd", value: name });
  } else {
    if (!original?.bfd) ops.push({ op: "set_interface_bfd", value: name });
    leaf(ops, "set_interface_bfd_profile", "delete_interface_bfd_profile",
      original?.bfd ? original.bfd_profile : null, updated.bfd_profile, name);
  }
  flag(ops, "set_interface_mtu_ignore", "delete_interface_mtu_ignore", original?.mtu_ignore, updated.mtu_ignore, name);

  if (!updated.ldp_sync) {
    if (original?.ldp_sync) ops.push({ op: "delete_interface_ldp_sync", value: name });
  } else {
    if (!original?.ldp_sync) ops.push({ op: "set_interface_ldp_sync", value: name });
    const kept = original?.ldp_sync ? original : null;
    flag(ops, "set_interface_ldp_sync_disable", "delete_interface_ldp_sync_disable",
      kept?.ldp_sync_disable, updated.ldp_sync_disable, name);
    wholeLeaf(ops, "set_interface_ldp_sync_holddown", "delete_interface_ldp_sync_holddown",
      kept?.ldp_sync_holddown, updated.ldp_sync_holddown, name);
  }

  ops.push(...ospfAuthOps("interface", name, original?.authentication, updated.authentication));
  return ops;
}

// ============================================================================
// Areas, ranges, and virtual links
// ============================================================================

/** A typed network not yet added with "+": saved with the rest, or the reason it cannot be. */
export function ospfNetworksWithDraft(
  networks: string[],
  draft: string,
): { networks: string[]; problem: "networkExists" | null } {
  const net = text(draft);
  if (!net) return { networks, problem: null };
  if (networks.map(text).includes(net)) return { networks, problem: "networkExists" };
  return { networks: [...networks, net], problem: null };
}

/**
 * `area <id> network` and `interface <if> area` cannot be used in one OSPF
 * instance (the commit is refused). Pass the areas and interfaces as they
 * would be after the save.
 */
export function ospfAreaModeProblem(
  areas: Pick<OspfArea, "networks">[],
  interfaces: Pick<OspfInterface, "area">[],
): "areaNetworkWithInterfaceArea" | null {
  const networks = areas.some((a) => a.networks.some((n) => text(n) !== ""));
  const interfaceArea = interfaces.some((i) => text(i.area) !== "");
  return networks && interfaceArea ? "areaNetworkWithInterfaceArea" : null;
}

const VIRTUAL_LINK_RANGES: [keyof OspfVirtualLink, OspfRangeKey, OspfProblemKey][] = [
  ["dead_interval", "dead_interval", "deadIntervalRange"],
  ["hello_interval", "hello_interval", "helloIntervalRange"],
  ["retransmit_interval", "retransmit_interval", "retransmitIntervalRange"],
  ["transmit_delay", "transmit_delay", "transmitDelayRange"],
];

/** The area types with a default cost; the form shows it, and the emit sends it, only on these. */
function hasDefaultCost(areaType: Scalar): boolean {
  return text(areaType) === "stub" || text(areaType) === "nssa";
}

export function ospfAreaProblem(
  updated: OspfArea,
  caps: Caps,
  opts: { retransmitWindow: boolean; existingIds?: string[] },
): OspfProblem | null {
  const id = wholeText(updated.area_id);
  if (!id) return saveIssue("areaIdRequired");
  const idRange = ospfRange(caps, "area_id");
  if (!isOspfAreaId(id, idRange)) return saveIssue("areaIdInvalid", { min: idRange?.min ?? "", max: idRange?.max ?? "" });
  // `01` is area `1`: an all-digit ID that pads a loaded one exists. Dotted IDs compare as typed.
  if (opts.existingIds?.some((existing) => wholeText(existing) === id)) return saveIssue("areaIdExists");
  if (firstDuplicate(updated.networks) !== null) return saveIssue("networkExists");
  const linkRanges: typeof VIRTUAL_LINK_RANGES = opts.retransmitWindow
    ? [...VIRTUAL_LINK_RANGES, ["retransmit_window", "retransmit_window", "retransmitWindowRange"]]
    : VIRTUAL_LINK_RANGES;
  return first(
    hasDefaultCost(updated.area_type)
      ? fieldsProblem(caps, updated, [["area_type_default_cost", "area_cost", "defaultCostRange"]]) : null,
    listProblem(updated.ranges, (r) => r.prefix, "rangePrefixRequired", "rangeDuplicate"),
    rowsProblem(caps, updated.ranges, (r) => r.prefix, [["cost", "area_cost", "costRange"]]),
    listProblem(updated.virtual_links, (v) => v.address, "virtualLinkAddressRequired", "virtualLinkDuplicate"),
    rowsProblem(caps, updated.virtual_links, (v) => v.address, linkRanges),
  );
}

function rangeOps(ops: Op[], id: string, original: OspfAreaRange | null, updated: OspfAreaRange): void {
  const target = `${id},${text(updated.prefix)}`;
  if (!original) ops.push({ op: "set_area_range", value: target });
  wholeLeaf(ops, "set_area_range_cost", "delete_area_range_cost", original?.cost, updated.cost, target);
  flag(ops, "set_area_range_not_advertise", "delete_area_range_not_advertise",
    original?.not_advertise, updated.not_advertise, target);
  leaf(ops, "set_area_range_substitute", "delete_area_range_substitute", original?.substitute, updated.substitute, target);
}

function virtualLinkOps(
  ops: Op[],
  id: string,
  original: OspfVirtualLink | null,
  updated: OspfVirtualLink,
  opts: { retransmitWindow: boolean },
): void {
  const target = `${id},${text(updated.address)}`;
  if (!original) ops.push({ op: "set_area_virtual_link", value: target });
  for (const [field] of VIRTUAL_LINK_RANGES) {
    wholeLeaf(ops, `set_area_virtual_link_${field}`, `delete_area_virtual_link_${field}`,
      original?.[field] as Scalar, updated[field] as Scalar, target);
  }
  if (opts.retransmitWindow) {
    wholeLeaf(ops, "set_area_virtual_link_retransmit_window", "delete_area_virtual_link_retransmit_window",
      original?.retransmit_window, updated.retransmit_window, target);
  }
  ops.push(...ospfAuthOps("area_virtual_link", target, original?.authentication, updated.authentication));
}

export function ospfAreaOps(original: OspfArea | null, updated: OspfArea, opts: { retransmitWindow: boolean }): Op[] {
  const ops: Op[] = [];
  // A loaded area is addressed by its stored ID; a new one is sent as the number the check read.
  const id = original ? text(original.area_id) : wholeText(updated.area_id);
  if (!original) ops.push({ op: "set_area", value: id });

  const typeBefore = text(original?.area_type);
  const typeAfter = text(updated.area_type);
  const kept = typeBefore === typeAfter ? original : null;
  if (typeBefore !== typeAfter) {
    if (typeBefore) ops.push({ op: "delete_area_type", value: id });
    if (typeAfter) ops.push({ op: `set_area_type_${typeAfter}`, value: id });
  }
  if (hasDefaultCost(typeAfter)) {
    flag(ops, `set_area_type_${typeAfter}_no_summary`, `delete_area_type_${typeAfter}_no_summary`,
      kept?.area_type_no_summary, updated.area_type_no_summary, id);
    wholeLeaf(ops, `set_area_type_${typeAfter}_default_cost`, `delete_area_type_${typeAfter}_default_cost`,
      kept?.area_type_default_cost, updated.area_type_default_cost, id);
  }
  if (typeAfter === "nssa") {
    leaf(ops, "set_area_type_nssa_translate", "delete_area_type_nssa_translate",
      kept?.area_type_translate, updated.area_type_translate, id);
  }

  multi(ops, "set_area_network", "delete_area_network", original?.networks, updated.networks, { target: id });

  const rangesBefore = byKey(original?.ranges || [], (r) => r.prefix);
  const rangesAfter = byKey(updated.ranges, (r) => r.prefix);
  for (const prefix of rangesBefore.keys()) {
    if (!rangesAfter.has(prefix)) ops.push({ op: "delete_area_range", value: `${id},${prefix}` });
  }
  for (const [prefix, range] of rangesAfter) rangeOps(ops, id, rangesBefore.get(prefix) ?? null, range);

  leaf(ops, "set_area_authentication", "delete_area_authentication", original?.authentication, updated.authentication, id);
  leaf(ops, "set_area_shortcut", "delete_area_shortcut", original?.shortcut, updated.shortcut, id);
  leaf(ops, "set_area_export_list", "delete_area_export_list", original?.export_list, updated.export_list, id);
  leaf(ops, "set_area_import_list", "delete_area_import_list", original?.import_list, updated.import_list, id);

  const linksBefore = byKey(original?.virtual_links || [], (v) => v.address);
  const linksAfter = byKey(updated.virtual_links, (v) => v.address);
  for (const address of linksBefore.keys()) {
    if (!linksAfter.has(address)) ops.push({ op: "delete_area_virtual_link", value: `${id},${address}` });
  }
  for (const [address, link] of linksAfter) virtualLinkOps(ops, id, linksBefore.get(address) ?? null, link, opts);
  return ops;
}

// ============================================================================
// Redistribute
// ============================================================================

export function ospfRedistributeProblem(updated: OspfRedistribute, caps: Caps): OspfProblem | null {
  return fieldsProblem(caps, updated, [["metric", "metric", "metricRange"]]);
}

/** The static table IDs a new redistribution can take: not one already redistributed, however it is padded. */
export function ospfFreeTableIds(tableIds: string[], redistribute: OspfRedistribute[]): string[] {
  const used = new Set(redistribute.filter((r) => r.protocol === "table").map((r) => wholeText(r.table)));
  return tableIds.filter((id) => !used.has(wholeText(id)));
}

export function ospfRedistributeOps(original: OspfRedistribute | null, updated: OspfRedistribute): Op[] {
  const ops: Op[] = [];
  const table = updated.protocol === "table";
  // A stored table is addressed by its stored ID; a new one is sent as its number.
  const target = table ? (original ? text(original.table) : wholeText(updated.table)) : updated.protocol;
  const p = table ? "redistribute_table" : "redistribute";
  if (!original) ops.push({ op: `set_${p}`, value: target });
  wholeLeaf(ops, `set_${p}_metric`, `delete_${p}_metric`, original?.metric, updated.metric, target);
  leaf(ops, `set_${p}_metric_type`, `delete_${p}_metric_type`, original?.metric_type, updated.metric_type, target);
  leaf(ops, `set_${p}_route_map`, `delete_${p}_route_map`, original?.route_map, updated.route_map, target);
  return ops;
}

// ============================================================================
// Global parameters (overview)
// ============================================================================

export interface OspfParametersDraft {
  router_id?: string | null;
  abr_type?: string | null;
  opaque_lsa: boolean;
  rfc1583_compatibility: boolean;
  passive_interface_default: boolean;
  log_adjacency_changes: boolean;
  log_adjacency_changes_detail: boolean;
  maximum_paths?: Scalar;
  auto_cost_reference_bandwidth?: Scalar;
  default_metric?: Scalar;
}

export function ospfParametersProblem(draft: OspfParametersDraft, caps: Caps): OspfProblem | null {
  return fieldsProblem(caps, draft, [
    ["maximum_paths", "maximum_paths", "maximumPathsRange"],
    ["auto_cost_reference_bandwidth", "reference_bandwidth", "referenceBandwidthRange"],
    ["default_metric", "metric", "defaultMetricRange"],
  ]);
}

export function ospfParametersOps(original: OspfConfig, updated: OspfParametersDraft): Op[] {
  const ops: Op[] = [];
  leaf(ops, "set_router_id", "delete_router_id", original.parameters.router_id, updated.router_id);
  leaf(ops, "set_abr_type", "delete_abr_type", original.parameters.abr_type, updated.abr_type);
  flag(ops, "set_opaque_lsa", "delete_opaque_lsa", original.parameters.opaque_lsa, updated.opaque_lsa);
  flag(ops, "set_rfc1583_compatibility", "delete_rfc1583_compatibility",
    original.parameters.rfc1583_compatibility, updated.rfc1583_compatibility);
  flag(ops, "set_passive_interface_default", "delete_passive_interface_default",
    original.passive_interface_default, updated.passive_interface_default);

  const logBefore = original.log_adjacency_changes === true;
  if (!updated.log_adjacency_changes) {
    if (logBefore) ops.push({ op: "delete_log_adjacency_changes" });
  } else {
    if (!logBefore) ops.push({ op: "set_log_adjacency_changes" });
    flag(ops, "set_log_adjacency_changes_detail", "delete_log_adjacency_changes_detail",
      logBefore && original.log_adjacency_changes_detail, updated.log_adjacency_changes_detail);
  }

  wholeLeaf(ops, "set_maximum_paths", "delete_maximum_paths", original.maximum_paths, updated.maximum_paths);
  wholeLeaf(ops, "set_auto_cost_reference_bandwidth", "delete_auto_cost_reference_bandwidth",
    original.auto_cost_reference_bandwidth, updated.auto_cost_reference_bandwidth);
  wholeLeaf(ops, "set_default_metric", "delete_default_metric", original.default_metric, updated.default_metric);
  return ops;
}

export function ospfDefaultInformationProblem(updated: OspfDefaultInformation, caps: Caps): OspfProblem | null {
  return updated.enabled ? fieldsProblem(caps, updated, [["metric", "metric", "metricRange"]]) : null;
}

export function ospfDefaultInformationOps(original: OspfDefaultInformation, updated: OspfDefaultInformation): Op[] {
  const ops: Op[] = [];
  if (!updated.enabled) {
    if (original.enabled) ops.push({ op: "delete_default_information_originate" });
    return ops;
  }
  const kept = original.enabled ? original : null;
  if (!kept) ops.push({ op: "set_default_information_originate" });
  flag(ops, "set_default_information_originate_always", "delete_default_information_originate_always",
    kept?.always, updated.always);
  wholeLeaf(ops, "set_default_information_originate_metric", "delete_default_information_originate_metric",
    kept?.metric, updated.metric);
  leaf(ops, "set_default_information_originate_metric_type", "delete_default_information_originate_metric_type",
    kept?.metric_type, updated.metric_type);
  leaf(ops, "set_default_information_originate_route_map", "delete_default_information_originate_route_map",
    kept?.route_map, updated.route_map);
  return ops;
}

// ============================================================================
// Advanced tab
// ============================================================================

function anyValue(values: Scalar[]): boolean {
  return values.some((v) => textOrNull(v) !== null);
}

export function ospfTimersOps(original: OspfTimersThrottleSpf, updated: OspfTimersThrottleSpf): Op[] {
  const ops: Op[] = [];
  const fields = ["delay", "initial_holdtime", "max_holdtime"] as const;
  if (!anyValue(fields.map((f) => updated[f]))) {
    if (anyValue(fields.map((f) => original[f]))) ops.push({ op: "delete_timers_throttle_spf" });
    return ops;
  }
  for (const f of fields) {
    wholeLeaf(ops, `set_timers_throttle_spf_${f}`, `delete_timers_throttle_spf_${f}`, original[f], updated[f]);
  }
  return ops;
}

export function ospfDistanceOps(original: OspfDistance, updated: OspfDistance): Op[] {
  const ops: Op[] = [];
  wholeLeaf(ops, "set_distance_global", "delete_distance_global", original.global_value, updated.global_value);
  const fields = ["external", "inter_area", "intra_area"] as const;
  if (!anyValue(fields.map((f) => updated.ospf[f]))) {
    if (anyValue(fields.map((f) => original.ospf?.[f]))) ops.push({ op: "delete_distance_ospf" });
    return ops;
  }
  for (const f of fields) {
    wholeLeaf(ops, `set_distance_ospf_${f}`, `delete_distance_ospf_${f}`, original.ospf?.[f], updated.ospf[f]);
  }
  return ops;
}

export function ospfMaxMetricOps(original: OspfMaxMetricRouterLsa, updated: OspfMaxMetricRouterLsa): Op[] {
  const ops: Op[] = [];
  const set = (m: OspfMaxMetricRouterLsa) => !!m.administrative || anyValue([m.on_shutdown, m.on_startup]);
  if (!set(updated)) {
    if (set(original)) ops.push({ op: "delete_max_metric_router_lsa" });
    return ops;
  }
  flag(ops, "set_max_metric_router_lsa_administrative", "delete_max_metric_router_lsa_administrative",
    original.administrative, updated.administrative);
  wholeLeaf(ops, "set_max_metric_router_lsa_on_shutdown", "delete_max_metric_router_lsa_on_shutdown",
    original.on_shutdown, updated.on_shutdown);
  wholeLeaf(ops, "set_max_metric_router_lsa_on_startup", "delete_max_metric_router_lsa_on_startup",
    original.on_startup, updated.on_startup);
  return ops;
}

/** A helper router ID typed but not added with "+": saved with the rest, or the reason it cannot be. */
export function ospfRouterIdsWithDraft(
  ids: string[],
  draft: string,
): { ids: string[]; problem: "routerIdInvalid" | "routerIdDuplicate" | null } {
  const id = text(draft);
  if (!id) return { ids, problem: null };
  if (!isIPv4Address(id)) return { ids, problem: "routerIdInvalid" };
  if (ids.map(text).includes(id)) return { ids, problem: "routerIdDuplicate" };
  return { ids: [...ids, id], problem: null };
}

export function ospfGracefulRestartOps(original: OspfGracefulRestart, updated: OspfGracefulRestart): Op[] {
  const ops: Op[] = [];
  if (!updated.enabled) {
    if (original.enabled) ops.push({ op: "delete_graceful_restart" });
    return ops;
  }
  const kept = original.enabled ? original : null;
  if (!kept) ops.push({ op: "set_graceful_restart" });
  wholeLeaf(ops, "set_graceful_restart_grace_period", "delete_graceful_restart_grace_period",
    kept?.grace_period, updated.grace_period);

  const h = updated.helper;
  const hb = kept?.helper;
  const helperSet = (x: OspfGracefulRestart["helper"] | undefined) =>
    !!x && (x.enable || x.no_strict_lsa_checking || x.planned_only || textOrNull(x.supported_grace_time) !== null);
  if (!helperSet(h)) {
    if (helperSet(hb)) ops.push({ op: "delete_graceful_restart_helper" });
    return ops;
  }
  if (!h.enable) {
    if (hb?.enable) ops.push({ op: "delete_graceful_restart_helper_enable" });
  } else {
    if (!hb?.enable) ops.push({ op: "set_graceful_restart_helper_enable" });
    multi(ops, "set_graceful_restart_helper_enable_router_id", "delete_graceful_restart_helper_enable_router_id",
      hb?.enable ? hb.router_ids : [], h.router_ids);
  }
  flag(ops, "set_graceful_restart_helper_no_strict_lsa_checking", "delete_graceful_restart_helper_no_strict_lsa_checking",
    hb?.no_strict_lsa_checking, h.no_strict_lsa_checking);
  flag(ops, "set_graceful_restart_helper_planned_only", "delete_graceful_restart_helper_planned_only",
    hb?.planned_only, h.planned_only);
  wholeLeaf(ops, "set_graceful_restart_helper_supported_grace_time", "delete_graceful_restart_helper_supported_grace_time",
    hb?.supported_grace_time, h.supported_grace_time);
  return ops;
}

/** enable and router-address are independent leaves; both cleared deletes mpls-te. */
export function ospfMplsTeOps(original: OspfMplsTe, updated: OspfMplsTe): Op[] {
  const ops: Op[] = [];
  const set = (m: OspfMplsTe) => !!m.enable || textOrNull(m.router_address) !== null;
  if (!set(updated)) {
    if (set(original)) ops.push({ op: "delete_mpls_te" });
    return ops;
  }
  flag(ops, "set_mpls_te_enable", "delete_mpls_te_enable", original.enable, updated.enable);
  leaf(ops, "set_mpls_te_router_address", "delete_mpls_te_router_address", original.router_address, updated.router_address);
  return ops;
}

export interface OspfMiscDraft {
  /** Router-level ldp-sync; its holddown is only kept while it is on. */
  ldp_sync: boolean;
  ldp_sync_holddown?: Scalar;
  refresh_timers?: Scalar;
  aggregation_timer?: Scalar;
  capability_opaque: boolean;
}

export function ospfMiscOps(original: OspfConfig, updated: OspfMiscDraft): Op[] {
  const ops: Op[] = [];
  // delete_ldp_sync drops the holddown with the node; set_ldp_sync goes before any holddown set.
  if (!updated.ldp_sync) {
    if (original.ldp_sync) ops.push({ op: "delete_ldp_sync" });
  } else {
    if (!original.ldp_sync) ops.push({ op: "set_ldp_sync" });
    wholeLeaf(ops, "set_ldp_sync_holddown", "delete_ldp_sync_holddown",
      original.ldp_sync ? original.ldp_sync_holddown : null, updated.ldp_sync_holddown);
  }
  wholeLeaf(ops, "set_refresh_timers", "delete_refresh_timers", original.refresh_timers, updated.refresh_timers);
  wholeLeaf(ops, "set_aggregation_timer", "delete_aggregation_timer", original.aggregation_timer, updated.aggregation_timer);
  flag(ops, "set_capability_opaque", "delete_capability_opaque", original.capability_opaque, updated.capability_opaque);
  return ops;
}

// ============================================================================
// Keyed lists on the advanced tab
// ============================================================================

export function ospfAccessListOps(original: OspfAccessList[], updated: OspfAccessList[]): Op[] {
  const ops: Op[] = [];
  const before = byKey(original, (a) => a.acl);
  const after = byKey(updated, (a) => a.acl);
  for (const acl of before.keys()) if (!after.has(acl)) ops.push({ op: "delete_access_list", value: acl });
  for (const [acl, entry] of after) {
    const prev = before.get(acl);
    if (!prev) ops.push({ op: "set_access_list", value: acl });
    multi(ops, "set_access_list_export", "delete_access_list_export", prev?.export, entry.export, { target: acl });
  }
  return ops;
}

export function ospfNeighborOps(original: OspfNeighbor[], updated: OspfNeighbor[]): Op[] {
  const ops: Op[] = [];
  const before = byKey(original, (n) => n.address);
  const after = byKey(updated, (n) => n.address);
  for (const address of before.keys()) if (!after.has(address)) ops.push({ op: "delete_neighbor", value: address });
  for (const [address, n] of after) {
    const prev = before.get(address) ?? null;
    if (!prev) ops.push({ op: "set_neighbor", value: address });
    wholeLeaf(ops, "set_neighbor_poll_interval", "delete_neighbor_poll_interval", prev?.poll_interval, n.poll_interval, address);
    wholeLeaf(ops, "set_neighbor_priority", "delete_neighbor_priority", prev?.priority, n.priority, address);
  }
  return ops;
}

export function ospfSummaryAddressOps(original: OspfSummaryAddress[], updated: OspfSummaryAddress[]): Op[] {
  const ops: Op[] = [];
  const before = byKey(original, (s) => s.prefix);
  const after = byKey(updated, (s) => s.prefix);
  for (const prefix of before.keys()) if (!after.has(prefix)) ops.push({ op: "delete_summary_address", value: prefix });
  for (const [prefix, s] of after) {
    const prev = before.get(prefix) ?? null;
    if (!prev) ops.push({ op: "set_summary_address", value: prefix });
    wholeLeaf(ops, "set_summary_address_tag", "delete_summary_address_tag", prev?.tag, s.tag, prefix);
    flag(ops, "set_summary_address_no_advertise", "delete_summary_address_no_advertise",
      prev?.no_advertise, s.no_advertise, prefix);
  }
  return ops;
}

export type OspfPrefixFlag = "" | "explicit-null" | "no-php-flag";

export function ospfPrefixFlag(p: Pick<OspfSegmentRoutingPrefix, "explicit_null" | "no_php_flag"> | null | undefined): OspfPrefixFlag {
  if (p?.explicit_null) return "explicit-null";
  if (p?.no_php_flag) return "no-php-flag";
  return "";
}

function flagOp(flagName: OspfPrefixFlag, action: "set" | "delete"): string {
  return `${action}_segment_routing_prefix_${flagName === "explicit-null" ? "explicit_null" : "no_php_flag"}`;
}

function srEmpty(sr: OspfSegmentRouting): boolean {
  return !anyValue([
    sr.global_block_low, sr.global_block_high, sr.local_block_low, sr.local_block_high, sr.maximum_label_depth,
  ]) && (sr.prefixes || []).length === 0;
}

/**
 * Segment routing ops in two commits. VyOS cannot remove a prefix SID that
 * still has explicit-null or no-php-flag in the same commit, so ``first``
 * drops those flags and ``second`` holds the rest.
 */
export function ospfSegmentRoutingOps(
  original: OspfSegmentRouting,
  updated: OspfSegmentRouting,
): { first: Op[]; second: Op[] } {
  const first: Op[] = [];
  const second: Op[] = [];
  const before = byKey(original.prefixes || [], (p) => p.prefix);
  const after = byKey(updated.prefixes || [], (p) => p.prefix);
  for (const [prefix, p] of before) {
    const f = ospfPrefixFlag(p);
    if (!after.has(prefix) && f) first.push({ op: flagOp(f, "delete"), value: prefix });
  }
  if (srEmpty(updated)) {
    if (!srEmpty(original)) second.push({ op: "delete_segment_routing" });
    return { first, second };
  }
  for (const block of ["global", "local"] as const) {
    const low = `${block}_block_low` as const;
    const high = `${block}_block_high` as const;
    if (!anyValue([updated[low], updated[high]])) {
      if (anyValue([original[low], original[high]])) second.push({ op: `delete_segment_routing_${block}_block` });
      continue;
    }
    wholeLeaf(second, `set_segment_routing_${block}_block_low`, `delete_segment_routing_${block}_block`,
      original[low], updated[low]);
    wholeLeaf(second, `set_segment_routing_${block}_block_high`, `delete_segment_routing_${block}_block`,
      original[high], updated[high]);
  }
  wholeLeaf(second, "set_segment_routing_maximum_label_depth", "delete_segment_routing_maximum_label_depth",
    original.maximum_label_depth, updated.maximum_label_depth);
  for (const prefix of before.keys()) {
    if (!after.has(prefix)) second.push({ op: "delete_segment_routing_prefix", value: prefix });
  }
  for (const [prefix, p] of after) {
    const prev = before.get(prefix) ?? null;
    requiredLeaf(second, "set_segment_routing_prefix", wholeText(prev?.index_value), wholeText(p.index_value), prefix);
    const was = ospfPrefixFlag(prev);
    const now = ospfPrefixFlag(p);
    if (was !== now) {
      if (was) second.push({ op: flagOp(was, "delete"), value: prefix });
      if (now) second.push({ op: flagOp(now, "set"), value: prefix });
    }
  }
  return { first, second };
}

const SR_RANGES: [keyof OspfSegmentRouting, OspfRangeKey, OspfProblemKey][] = [
  ["global_block_low", "sr_label", "globalBlockLowRange"],
  ["global_block_high", "sr_label", "globalBlockHighRange"],
  ["local_block_low", "sr_label", "localBlockLowRange"],
  ["local_block_high", "sr_label", "localBlockHighRange"],
  ["maximum_label_depth", "sr_label_depth", "labelDepthRange"],
];

function segmentRoutingProblem(sr: OspfSegmentRouting, caps: Caps): OspfProblem | null {
  const prefixes = sr.prefixes || [];
  const problem = first(
    fieldsProblem(caps, sr, SR_RANGES),
    listProblem(prefixes, (p) => p.prefix, "srPrefixRequired", "srPrefixDuplicate"),
    rowsProblem(caps, prefixes, (p) => p.prefix, [["index_value", "sr_prefix_index", "srIndexRange"]]),
  );
  if (problem) return problem;
  if (prefixes.some((p) => textOrNull(p.index_value) === null)) return saveIssue("srIndexRequired");
  for (const block of ["global", "local"] as const) {
    const low = textOrNull(sr[`${block}_block_low`]);
    const high = textOrNull(sr[`${block}_block_high`]);
    if ((low === null) !== (high === null)) return { ...saveIssue("srBlockPair"), block };
    // Both labs refuse a block of one label ("Invalid SRGB range"), so low equal to high fails too.
    if (low !== null && high !== null && Number(low) >= Number(high)) return { ...saveIssue("srBlockOrder"), block };
  }
  if (textOrNull(sr.local_block_low) !== null && textOrNull(sr.global_block_low) === null) return saveIssue("srLocalNeedsGlobal");
  return null;
}

/**
 * Why the lab would reject the advanced tab, read from the draft its one save sends. A section that is off is
 * not sent, and `shown` names the sections this tree has: neither can block the save with a field the user cannot edit.
 */
export function ospfAdvancedProblem(
  draft: OspfAdvancedDraft,
  caps: Caps,
  shown: { segmentRouting: boolean; ldpSync: boolean },
): OspfProblem | null {
  const { gracefulRestart: gr, misc } = draft;
  return first(
    fieldsProblem(caps, draft.timers, [
      ["delay", "spf_timer", "spfDelayRange"],
      ["initial_holdtime", "spf_timer", "spfInitialHoldtimeRange"],
      ["max_holdtime", "spf_timer", "spfMaxHoldtimeRange"],
    ]),
    fieldsProblem(caps, draft.distance, [["global_value", "distance", "distanceGlobalRange"]]),
    fieldsProblem(caps, draft.distance.ospf, [
      ["external", "distance", "distanceExternalRange"],
      ["inter_area", "distance", "distanceInterAreaRange"],
      ["intra_area", "distance", "distanceIntraAreaRange"],
    ]),
    fieldsProblem(caps, draft.maxMetric, [
      ["on_shutdown", "max_metric_on_shutdown", "onShutdownRange"],
      ["on_startup", "max_metric_on_startup", "onStartupRange"],
    ]),
    gr.enabled ? fieldsProblem(caps, gr, [["grace_period", "grace_period", "gracePeriodRange"]]) : null,
    gr.enabled
      ? fieldsProblem(caps, gr.helper, [["supported_grace_time", "supported_grace_time", "supportedGraceTimeRange"]]) : null,
    listProblem(draft.accessLists, (a) => a.acl, "accessListRequired", "accessListDuplicate"),
    listProblem(draft.neighbors, (n) => n.address, "neighborAddressRequired", "neighborDuplicate"),
    rowsProblem(caps, draft.neighbors, (n) => n.address, [
      ["poll_interval", "poll_interval", "pollIntervalRange"],
      ["priority", "priority", "priorityRange"],
    ]),
    listProblem(draft.summaryAddresses, (a) => a.prefix, "summaryPrefixRequired", "summaryDuplicate"),
    rowsProblem(caps, draft.summaryAddresses, (a) => a.prefix, [["tag", "summary_tag", "summaryTagRange"]]),
    draft.summaryAddresses.some((a) => a.no_advertise && textOrNull(a.tag) !== null)
      ? saveIssue("summaryTagNoAdvertise") : null,
    shown.segmentRouting ? segmentRoutingProblem(draft.segmentRouting, caps) : null,
    shown.ldpSync && misc.ldp_sync
      ? fieldsProblem(caps, misc, [["ldp_sync_holddown", "ldp_sync_holddown", "ldpSyncHolddownRange"]]) : null,
    fieldsProblem(caps, misc, [
      ["refresh_timers", "refresh_timers", "refreshTimersRange"],
      ["aggregation_timer", "aggregation_timer", "aggregationTimerRange"],
    ]),
  );
}

// ============================================================================
// Page deletes
// ============================================================================

/** What a page delete removes: the whole protocol, an area, an interface or one redistribution. */
export type OspfDeleteSubject =
  | { kind: "ospf" }
  | { kind: "area" | "interface"; name: string }
  | { kind: "redistribute"; entry: OspfRedistribute };

/** True while the loaded config still holds the subject, so its confirm may stay open. */
export function ospfDeleteSubjectPresent(config: OspfConfig, subject: OspfDeleteSubject): boolean {
  switch (subject.kind) {
    case "ospf": return config.configured;
    // An area only an interface names is not a node the delete could remove.
    case "area": return config.areas.some((area) => area.area_id === subject.name && area.configured !== false);
    case "interface": return config.interfaces.some((iface) => iface.name === subject.name);
    case "redistribute": {
      const { protocol, table } = subject.entry;
      return config.redistribute.some((entry) => entry.protocol === protocol && (entry.table ?? null) === (table ?? null));
    }
  }
}
