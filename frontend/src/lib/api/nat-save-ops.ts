import type {
  DestinationNATRule,
  NATBatchOperation,
  NATRuleDestination,
  NATRuleSource,
  NATRuleTranslationRedirect,
  SourceNATRule,
  StaticNATRule,
} from "./nat";
import { saveIssue, type SaveIssue } from "../save-issue";
import { firstFreeNumber, inRange, type NumberRange } from "../validators/number-range";
import { isIPv4Address, isIPv4Range } from "../validators/ipv4-address";
import { isIPv4Prefix } from "../validators/ipv4-prefix";
import { isFqdn } from "../validators/ip-address";
import { isPortMulti, isPortOrRange } from "../validators/port-multi";
import { isPortProtocol } from "../validators/port-protocol";
import { utf8Length } from "../validators/utf8-length";

/** Lab `val_help` bounds read by the save checks and the inputs. */
export const NAT_RANGES = {
  /** `nat source|destination|static rule <n>`: u32 1-999999. */
  rule: { min: 1, max: 999999 },
  /** `load-balance backend <ip> weight`: 1-100. */
  weight: { min: 1, max: 100 },
} as const satisfies Record<string, NumberRange>;

/** First number a new rule gets, as the NAT rule lists start. */
export const NAT_FIRST_RULE = 100;

/** `description` is `.{0,255}`, counted in UTF-8 bytes. */
export const NAT_DESCRIPTION_MAX = 255;

/** A source or destination rule, and the source or destination side of a rule. */
export type NATRuleKind = "source" | "destination";

/** `port-group` goes with the port; every other served group type is one choice of the side's match. */
export const PORT_GROUP = "port-group";

/** Hash words that need the protocol to be exactly tcp or udp (the commit fails otherwise). */
const PORT_HASHES = ["source-port", "destination-port"];
const PORT_HASH_PROTOCOLS_ALLOWED = ["tcp", "udp"];

/** The group types a side's match picks one of: the served `values.group_types` without `port-group`. */
export function matchGroupTypes(groupTypes: readonly string[] | null | undefined): string[] {
  return (groupTypes ?? []).filter((type) => type !== PORT_GROUP);
}

/** One side of a source or destination rule, each value as the leaf holds it (with a `!` inversion). */
export interface NATSideFields {
  address: string;
  port: string;
  fqdn: string;
  /** Group name per CLI group type (`address-group`); "" for none. Loaded groups the form does not show stay as they are. */
  groups: Record<string, string>;
}

export interface NATBackendRow {
  name: string;
  weight: string;
}

/** A source or destination rule as its dialog edits it. */
export interface NATRuleFields {
  description: string;
  disable: boolean;
  exclude: boolean;
  log: boolean;
  /** "" leaves the leaf unset. */
  packetType: string;
  /** "" leaves the protocol unset (the lab default, all). */
  protocol: string;
  /** Which of `outbound-interface` (source) / `inbound-interface` (destination) `name` or `group` is set. */
  interfaceKind: "name" | "group";
  interfaceName: string;
  interfaceGroup: string;
  source: NATSideFields;
  destination: NATSideFields;
  /** Source rules: `masquerade` or an address. */
  translationAddress: string;
  translationPort: string;
  /** Destination rules only: `translation redirect` sends the match to the router itself, with or without a port. */
  redirect: boolean;
  /** The port of that redirect; "" keeps the matched port. */
  redirectPort: string;
  addressMapping: string;
  portMapping: string;
  hashes: string[];
  backends: NATBackendRow[];
}

export interface StaticRuleFields {
  description: string;
  destinationAddress: string;
  /** An interface name or `any`; required by the commit. */
  inboundInterface: string;
  translationAddress: string;
  log: boolean;
}

/** What the version offers: `fqdn` matches exist only where the capability says so. */
export interface NATRuleOptions {
  fqdnSupported: boolean;
}

export type NATProblem =
  | "descriptionTooLong"
  | "addressInvalid"
  | "portListInvalid"
  | "portInvalid"
  | "fqdnInvalid"
  | "translationAddressInvalid"
  | "translationRequired"
  | "backendInvalid"
  | "backendDuplicate"
  | "weightRequired"
  | "weightRange"
  | "hashPortsNeedProtocol"
  | "staticDestinationRequired"
  | "staticInterfaceRequired"
  | "staticAddressInvalid";

export type NATIssue = SaveIssue<NATProblem>;

/** Text of a leaf as both the save check and the emit read it: trimmed, and a bare `!` is nothing. */
export function text(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  return trimmed === "!" ? "" : trimmed;
}

/** Whether a stored value carries the `!` inversion. */
export function inverted(value: string): boolean {
  return value.trim().startsWith("!");
}

/** A value without its `!` inversion, trimmed, as the inputs show it. */
export function plain(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith("!") ? trimmed.slice(1).trim() : trimmed;
}

/** `value` with the inversion turned on or off; the typed text stays. */
export function withInvert(value: string, on: boolean): string {
  const bare = plain(value);
  return on ? `!${bare}` : bare;
}

function sideFields(side: NATRuleSource | NATRuleDestination | null | undefined): NATSideFields {
  return {
    address: side?.address ?? "",
    port: side?.port ?? "",
    fqdn: side?.fqdn ?? "",
    groups: { ...(side?.group ?? {}) },
  };
}

/** The dialog's fields of a loaded rule; null gives a new rule (masquerade on a source rule). */
export function ruleFields(kind: NATRuleKind, rule: SourceNATRule | DestinationNATRule | null): NATRuleFields {
  const iface = kind === "source"
    ? (rule as SourceNATRule | null)?.outbound_interface
    : (rule as DestinationNATRule | null)?.inbound_interface;
  return {
    description: rule?.description ?? "",
    disable: rule?.disable ?? false,
    exclude: rule?.exclude ?? false,
    log: rule?.log ?? false,
    packetType: rule?.packet_type ?? "",
    protocol: rule?.protocol ?? "",
    interfaceKind: iface?.group !== undefined && iface?.name === undefined ? "group" : "name",
    interfaceName: iface?.name ?? "",
    interfaceGroup: iface?.group ?? "",
    source: sideFields(rule?.source),
    destination: sideFields(rule?.destination),
    translationAddress: rule ? rule.translation?.address ?? "" : kind === "source" ? "masquerade" : "",
    translationPort: rule?.translation?.port ?? "",
    redirect: kind === "destination" && rule?.translation?.redirect != null,
    redirectPort: rule?.translation?.redirect?.port ?? "",
    addressMapping: rule?.translation?.options?.address_mapping ?? "",
    portMapping: rule?.translation?.options?.port_mapping ?? "",
    hashes: [...(rule?.load_balance?.hash ?? [])],
    backends: (rule?.load_balance?.backends ?? []).map((b) => ({ name: b.name, weight: b.weight ?? "" })),
  };
}

export function staticRuleFields(rule: StaticNATRule | null): StaticRuleFields {
  return {
    description: rule?.description ?? "",
    destinationAddress: rule?.destination?.address ?? "",
    inboundInterface: rule?.inbound_interface ?? "",
    translationAddress: rule?.translation?.address ?? "",
    log: rule?.log ?? false,
  };
}

/**
 * The match a side shows: its address, else its group of one of `groupTypes` (the served types
 * without `port-group`), else its FQDN.
 */
export function sideMatch(
  side: NATSideFields,
  groupTypes: readonly string[],
): { type: "address" | "group" | "fqdn"; groupType: string } {
  const groupType = groupTypes.find((type) => text(side.groups[type])) ?? groupTypes[0] ?? "";
  if (text(side.address)) return { type: "address", groupType };
  if (text(side.groups[groupType])) return { type: "group", groupType };
  if (text(side.fqdn)) return { type: "fqdn", groupType };
  return { type: "address", groupType };
}

/**
 * The side after the user picked another match: the shown address, group or FQDN that is not the
 * new match is cleared. Groups the form does not show stay.
 */
export function withMatchType(
  side: NATSideFields,
  type: "address" | "group" | "fqdn",
  groupType: string,
): NATSideFields {
  return {
    ...side,
    address: type === "address" ? side.address : "",
    fqdn: type === "fqdn" ? side.fqdn : "",
    groups: type === "group" ? side.groups : { ...side.groups, [groupType]: "" },
  };
}

/**
 * The side after the user picked another group type: the old type's group is cleared and the new
 * type keeps the group it already holds ("" when none).
 */
export function withGroupType(side: NATSideFields, from: string, to: string): NATSideFields {
  if (from === to) return side;
  return { ...side, groups: { ...side.groups, [from]: "", [to]: side.groups[to] ?? "" } };
}

/** The backend rows with the backend still typed in the add row, once. */
export function withPendingBackend(rows: NATBackendRow[], name: string, weight: string): NATBackendRow[] {
  const typed = text(name);
  if (!typed || rows.some((row) => text(row.name) === typed)) return rows;
  return [...rows, { name: typed, weight }];
}

/** First free rule number from 100 upward, or null when none is free up to the lab maximum. */
export function nextNATRuleNumber(rules: readonly { rule_number: number }[]): number | null {
  return firstFreeNumber(rules.map((rule) => rule.rule_number), NAT_FIRST_RULE, NAT_RANGES.rule);
}

// ==================== Value checks ====================

/** A source/destination `address`: an IPv4 address, prefix or range, optionally inverted with `!`. */
export function isNATMatchAddress(value: string): boolean {
  const bare = value.startsWith("!") ? value.slice(1) : value;
  return isIPv4Address(bare) || isIPv4Prefix(bare) || isIPv4Range(bare);
}

/** A `translation address`: an IPv4 address, prefix or range; `masquerade` on source rules. */
function isTranslationAddress(kind: NATRuleKind, value: string): boolean {
  if (kind === "source" && value === "masquerade") return true;
  return isIPv4Address(value) || isIPv4Prefix(value) || isIPv4Range(value);
}

/** A static rule address: an IPv4 address or prefix. */
function isStaticAddress(value: string): boolean {
  return isIPv4Address(value) || isIPv4Prefix(value);
}

/** The value the save sends when it differs from the stored one; null when the leaf is unchanged or cleared. */
function changed(before: string | null | undefined, after: string): string | null {
  const value = text(after);
  return value && value !== text(before) ? value : null;
}

function descriptionIssue(before: string | null | undefined, after: string): NATIssue | null {
  const value = changed(before, after);
  return value !== null && utf8Length(value) > NAT_DESCRIPTION_MAX
    ? saveIssue("descriptionTooLong", { max: NAT_DESCRIPTION_MAX })
    : null;
}

/** Port values the emit sends: blank when the protocol has no ports. */
function effectivePort(fields: NATRuleFields, value: string): string {
  return isPortProtocol(fields.protocol) ? text(value) : "";
}

/** The redirect port the emit sends: blank while the redirect is off or the protocol has no ports. */
function effectiveRedirectPort(fields: NATRuleFields): string {
  return fields.redirect ? effectivePort(fields, fields.redirectPort) : "";
}

function effectiveGroup(fields: NATRuleFields, type: string, value: string | null | undefined): string {
  return type === PORT_GROUP && !isPortProtocol(fields.protocol) ? "" : text(value);
}

function sideIssue(
  fields: NATRuleFields,
  before: NATRuleSource | NATRuleDestination | null | undefined,
  after: NATSideFields,
  options: NATRuleOptions,
): NATIssue | null {
  const address = changed(before?.address, after.address);
  if (address !== null && !isNATMatchAddress(address)) return saveIssue("addressInvalid", { value: address });
  const port = changed(before?.port, effectivePort(fields, after.port));
  if (port !== null && !isPortMulti(port)) return saveIssue("portListInvalid", { value: port });
  const fqdn = options.fqdnSupported ? changed(before?.fqdn, after.fqdn) : null;
  if (fqdn !== null && !isFqdn(fqdn)) return saveIssue("fqdnInvalid", { value: fqdn });
  return null;
}

/** A ported value the save adds, checked as a port number or `a-b` range. */
function portIssue(before: string | null | undefined, after: string): NATIssue | null {
  const value = changed(before, after);
  return value !== null && !isPortOrRange(value) ? saveIssue("portInvalid", { value }) : null;
}

/** Backend rows as the check and the emit read them: trimmed, a blank row dropped. */
export function backendRows(rows: readonly NATBackendRow[]): NATBackendRow[] {
  return rows
    .map((row) => ({ name: text(row.name), weight: text(row.weight) }))
    .filter((row) => row.name || row.weight);
}

/** Hash values as the check and the emit read them: trimmed, once each. */
function hashValues(values: readonly string[] | null | undefined): string[] {
  return [...new Set((values ?? []).map(text).filter(Boolean))];
}

/**
 * A source or destination rule the lab commit would reject. Only values the save adds or changes are
 * checked, so a stored value never blocks an unrelated edit.
 */
export function natRuleProblem(
  kind: NATRuleKind,
  original: SourceNATRule | DestinationNATRule | null,
  fields: NATRuleFields,
  options: NATRuleOptions,
): NATIssue | null {
  const description = descriptionIssue(original?.description, fields.description);
  if (description) return description;
  for (const side of ["source", "destination"] as const) {
    const issue = sideIssue(fields, original?.[side], fields[side], options);
    if (issue) return issue;
  }
  const translation = changed(original?.translation?.address, fields.translationAddress);
  if (translation !== null && !isTranslationAddress(kind, translation)) {
    return saveIssue("translationAddressInvalid", { value: translation });
  }
  const port = portIssue(original?.translation?.port, effectivePort(fields, fields.translationPort));
  if (port) return port;
  if (kind === "destination") {
    const redirect = portIssue(original?.translation?.redirect?.port, effectiveRedirectPort(fields));
    if (redirect) return redirect;
  }
  const stored = new Map((original?.load_balance?.backends ?? []).map((b) => [text(b.name), text(b.weight)]));
  const seen = new Set<string>();
  for (const row of backendRows(fields.backends)) {
    if (seen.has(row.name)) return saveIssue("backendDuplicate", { value: row.name });
    seen.add(row.name);
    if (!stored.has(row.name) && !isIPv4Address(row.name)) return saveIssue("backendInvalid", { value: row.name });
    // Every backend needs a weight: the commit fails on a backend without one.
    if (!row.weight) return saveIssue("weightRequired", { name: row.name, ...NAT_RANGES.weight });
    if (row.weight !== stored.get(row.name) && !inRange(row.weight, NAT_RANGES.weight)) {
      return saveIssue("weightRange", { name: row.name, ...NAT_RANGES.weight });
    }
  }
  const protocol = text(fields.protocol);
  const portHash = hashValues(fields.hashes).find((hash) => PORT_HASHES.includes(hash));
  if (portHash && !PORT_HASH_PROTOCOLS_ALLOWED.includes(protocol)) {
    return saveIssue("hashPortsNeedProtocol", { value: portHash });
  }
  const translates =
    text(fields.translationAddress) ||
    effectivePort(fields, fields.translationPort) ||
    (kind === "destination" && fields.redirect) ||
    seen.size > 0;
  if (!fields.exclude && !translates) return saveIssue("translationRequired");
  return null;
}

export function staticRuleProblem(original: StaticNATRule | null, fields: StaticRuleFields): NATIssue | null {
  const description = descriptionIssue(original?.description, fields.description);
  if (description) return description;
  if (!text(fields.destinationAddress)) return saveIssue("staticDestinationRequired");
  if (!text(fields.inboundInterface)) return saveIssue("staticInterfaceRequired");
  for (const [before, after] of [
    [original?.destination?.address, fields.destinationAddress],
    [original?.translation?.address, fields.translationAddress],
  ] as const) {
    const value = changed(before, after);
    if (value !== null && !isStaticAddress(value)) return saveIssue("staticAddressInvalid", { value });
  }
  return null;
}

// ==================== Emit ====================

/** Optional value leaf: a set replaces it, a cleared field deletes it. */
function leaf(
  ops: NATBatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string | null | undefined,
  after: string,
): void {
  const value = text(after);
  if (value === text(before)) return;
  ops.push(value ? { op: setOp, value } : { op: deleteOp });
}

function flag(ops: NATBatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (after && !before) ops.push({ op: setOp });
  else if (!after && before) ops.push({ op: deleteOp });
}

function sideOps(
  ops: NATBatchOperation[],
  prefix: string,
  before: NATRuleSource | NATRuleDestination | null | undefined,
  fields: NATRuleFields,
  after: NATSideFields,
  options: NATRuleOptions,
): void {
  leaf(ops, `set_${prefix}_address`, `delete_${prefix}_address`, before?.address, after.address);
  leaf(ops, `set_${prefix}_port`, `delete_${prefix}_port`, before?.port, effectivePort(fields, after.port));
  if (options.fqdnSupported) leaf(ops, `set_${prefix}_fqdn`, `delete_${prefix}_fqdn`, before?.fqdn, after.fqdn);
  const types = new Set([...Object.keys(before?.group ?? {}), ...Object.keys(after.groups)]);
  for (const type of types) {
    const was = text(before?.group?.[type]);
    const now = effectiveGroup(fields, type, after.groups[type] ?? before?.group?.[type]);
    if (now === was) continue;
    ops.push(now ? { op: `set_${prefix}_group`, value: `${type}|${now}` } : { op: `delete_${prefix}_group`, value: type });
  }
}

/**
 * `outbound-interface` / `inbound-interface` holds a `name` or a `group`. Clearing it or switching
 * between them deletes the whole node (deleting only the old leaf fails on both labs), then sets the
 * new one in the same batch; an untouched choice sends nothing.
 */
function interfaceOps(
  ops: NATBatchOperation[],
  prefix: string,
  before: Record<string, string> | null | undefined,
  fields: NATRuleFields,
): void {
  const kind = fields.interfaceKind;
  const value = text(kind === "name" ? fields.interfaceName : fields.interfaceGroup);
  const stored = Object.entries(before ?? {}).filter(([, v]) => text(v));
  const same = stored.length === 1 && stored[0][0] === kind && text(stored[0][1]) === value;
  if (same || (stored.length === 0 && !value)) return;
  if (stored.length > 0 && (!value || stored.some(([k]) => k !== kind))) ops.push({ op: `delete_${prefix}` });
  if (value) ops.push({ op: `set_${prefix}_${kind}`, value });
}

/**
 * `translation redirect` is a redirect with or without its `port`: deleting only the port leaves the
 * node, which still redirects (lab commit), so turning the redirect off deletes the node. Turning it on
 * without a port sets the bare node; a port set creates the node with it.
 */
function redirectOps(
  ops: NATBatchOperation[],
  r: string,
  before: NATRuleTranslationRedirect | null | undefined,
  fields: NATRuleFields,
): void {
  const stored = before !== null && before !== undefined;
  if (!fields.redirect) {
    if (stored) ops.push({ op: `delete_${r}_translation_redirect` });
    return;
  }
  const wasPort = text(before?.port);
  const port = effectiveRedirectPort(fields);
  if (port) {
    if (port !== wasPort) ops.push({ op: `set_${r}_translation_redirect_port`, value: port });
  } else if (wasPort) {
    ops.push({ op: `delete_${r}_translation_redirect_port` });
  } else if (!stored) {
    ops.push({ op: `set_${r}_translation_redirect` });
  }
}

function loadBalanceOps(
  ops: NATBatchOperation[],
  r: string,
  before: SourceNATRule["load_balance"] | null | undefined,
  fields: NATRuleFields,
): void {
  const wasHashes = hashValues(before?.hash);
  const nowHashes = hashValues(fields.hashes);
  if (nowHashes.length === 0) {
    if (wasHashes.length > 0) ops.push({ op: `delete_${r}_load_balance_hash` });
  } else {
    for (const value of wasHashes) {
      if (!nowHashes.includes(value)) ops.push({ op: `delete_${r}_load_balance_hash_value`, value });
    }
    for (const value of nowHashes) {
      if (!wasHashes.includes(value)) ops.push({ op: `set_${r}_load_balance_hash`, value });
    }
  }
  const was = new Map((before?.backends ?? []).map((b) => [text(b.name), text(b.weight)]));
  const now = new Map(backendRows(fields.backends).filter((row) => row.name).map((row) => [row.name, row.weight]));
  for (const name of was.keys()) {
    if (!now.has(name)) ops.push({ op: `delete_${r}_load_balance_backend`, value: name });
  }
  // A weight is never deleted alone (a backend without one fails the commit); the save check requires it.
  for (const [name, weight] of now) {
    const stored = was.get(name);
    if (stored === undefined) ops.push({ op: `set_${r}_load_balance_backend`, value: name });
    if (weight && weight !== stored) ops.push({ op: `set_${r}_load_balance_backend_weight`, value: `${name}|${weight}` });
  }
}

/** Ops that turn `original` (null for a new rule) into `fields`, in one batch. */
export function natRuleOps(
  kind: NATRuleKind,
  original: SourceNATRule | DestinationNATRule | null,
  fields: NATRuleFields,
  options: NATRuleOptions,
): NATBatchOperation[] {
  const r = `${kind}_rule`;
  const ops: NATBatchOperation[] = original ? [] : [{ op: `set_${r}` }];
  leaf(ops, `set_${r}_description`, `delete_${r}_description`, original?.description, fields.description);
  leaf(ops, `set_${r}_protocol`, `delete_${r}_protocol`, original?.protocol, fields.protocol);
  leaf(ops, `set_${r}_packet_type`, `delete_${r}_packet_type`, original?.packet_type, fields.packetType);
  const iface = kind === "source"
    ? (original as SourceNATRule | null)?.outbound_interface
    : (original as DestinationNATRule | null)?.inbound_interface;
  interfaceOps(ops, `${r}_${kind === "source" ? "outbound" : "inbound"}_interface`, iface, fields);
  sideOps(ops, `${r}_source`, original?.source, fields, fields.source, options);
  sideOps(ops, `${r}_destination`, original?.destination, fields, fields.destination, options);
  const translation = original?.translation;
  leaf(ops, `set_${r}_translation_address`, `delete_${r}_translation_address`, translation?.address, fields.translationAddress);
  leaf(
    ops,
    `set_${r}_translation_port`,
    `delete_${r}_translation_port`,
    translation?.port,
    effectivePort(fields, fields.translationPort),
  );
  if (kind === "destination") redirectOps(ops, r, translation?.redirect, fields);
  leaf(
    ops,
    `set_${r}_translation_options_address_mapping`,
    `delete_${r}_translation_options_address_mapping`,
    translation?.options?.address_mapping,
    fields.addressMapping,
  );
  leaf(
    ops,
    `set_${r}_translation_options_port_mapping`,
    `delete_${r}_translation_options_port_mapping`,
    translation?.options?.port_mapping,
    fields.portMapping,
  );
  loadBalanceOps(ops, r, original?.load_balance, fields);
  flag(ops, `set_${r}_disable`, `delete_${r}_disable`, original?.disable ?? false, fields.disable);
  flag(ops, `set_${r}_exclude`, `delete_${r}_exclude`, original?.exclude ?? false, fields.exclude);
  flag(ops, `set_${r}_log`, `delete_${r}_log`, original?.log ?? false, fields.log);
  return ops;
}

export function sourceRuleOps(
  original: SourceNATRule | null,
  fields: NATRuleFields,
  options: NATRuleOptions,
): NATBatchOperation[] {
  return natRuleOps("source", original, fields, options);
}

export function destinationRuleOps(
  original: DestinationNATRule | null,
  fields: NATRuleFields,
  options: NATRuleOptions,
): NATBatchOperation[] {
  return natRuleOps("destination", original, fields, options);
}

export function staticRuleOps(original: StaticNATRule | null, fields: StaticRuleFields): NATBatchOperation[] {
  const ops: NATBatchOperation[] = original ? [] : [{ op: "set_static_rule" }];
  leaf(ops, "set_static_rule_description", "delete_static_rule_description", original?.description, fields.description);
  // Set only: a static rule without a destination address or an inbound interface fails the commit,
  // and the save check requires both.
  const destinationAddress = text(fields.destinationAddress);
  if (destinationAddress && destinationAddress !== text(original?.destination?.address)) {
    ops.push({ op: "set_static_rule_destination_address", value: destinationAddress });
  }
  const inboundInterface = text(fields.inboundInterface);
  if (inboundInterface && inboundInterface !== text(original?.inbound_interface)) {
    ops.push({ op: "set_static_rule_inbound_interface", value: inboundInterface });
  }
  // The translation is optional. Clearing it deletes the node: deleting only the address leaves an
  // empty `translation` the commit rejects.
  leaf(
    ops,
    "set_static_rule_translation_address",
    "delete_static_rule_translation",
    original?.translation?.address,
    fields.translationAddress,
  );
  flag(ops, "set_static_rule_log", "delete_static_rule_log", original?.log ?? false, fields.log);
  return ops;
}
