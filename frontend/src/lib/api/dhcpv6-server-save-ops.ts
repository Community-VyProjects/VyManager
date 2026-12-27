import type {
  BatchOperation,
  DHCPv6AddressRange,
  DHCPv6FeatureKey,
  DHCPv6Options,
  DHCPv6OptionScope,
  DHCPv6PrefixDelegation,
  DHCPv6ServerCapabilities,
  DHCPv6ServerConfig,
  DHCPv6SharedNetwork,
  DHCPv6StaticMapping,
  DHCPv6Subnet,
} from "./dhcpv6-server";
import { inRange, wholeText, type NumberRange } from "../validators/number-range";
import { canonicalPrefix } from "../validators/ip-address";
import { withPendingValue } from "../multi-value-pending";

// ============================================================================
// Core helpers
// ============================================================================

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function numberText(value: number | null | undefined): string {
  return value == null ? "" : String(value);
}

/** Batch values are comma-joined in parameter order; the last part keeps its commas. */
function push(ops: BatchOperation[], op: string, parts: string[]): void {
  ops.push(parts.length > 0 ? { op, value: parts.join(",") } : { op });
}

/** A single-value leaf: a set replaces the value, a delete only when it is cleared. */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  parts: string[],
  before: string,
  after: string,
): void {
  if (before === after) return;
  if (after) push(ops, setOp, [...parts, after]);
  else push(ops, deleteOp, parts);
}

/** A leaf the lab requires: it is only ever replaced, never deleted alone. */
function requiredLeaf(ops: BatchOperation[], setOp: string, parts: string[], before: string, after: string): void {
  if (after && after !== before) push(ops, setOp, [...parts, after]);
}

/** A valueless leaf: set when turned on, delete when turned off. */
function flag(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  parts: string[],
  before: boolean,
  after: boolean,
): void {
  if (before !== after) push(ops, after ? setOp : deleteOp, parts);
}

/** A `multi:` leaf: removed values are deleted one by one and new ones set. */
function multi(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  parts: string[],
  before: string[],
  after: string[],
  key: (value: string) => string = valueKey,
): void {
  const stored = new Map(before.map((value) => [key(value), value]));
  const wanted = new Map(after.map((value) => [key(value), value]));
  for (const [k, value] of stored) if (!wanted.has(k)) push(ops, deleteOp, [...parts, value]);
  for (const [k, value] of wanted) if (!stored.has(k)) push(ops, setOp, [...parts, value]);
}

/** Trimmed, non-empty values; `pending` is add-box text typed but not added, compared by `valueKey`. */
function list(values: string[], pending = ""): string[] {
  return withPendingValue(values, pending, valueKey).map(text).filter(Boolean);
}

/** One spelling per address, prefix or name: IPv6 lowercased and expanded, names lowercased. */
export function valueKey(value: string): string {
  return canonicalPrefix(text(value));
}

/** Tag names compare exactly: VyOS tag names are case-sensitive. */
function exact(value: string): string {
  return value;
}

function supported(capabilities: DHCPv6ServerCapabilities, key: DHCPv6FeatureKey): boolean {
  return capabilities.features[key]?.supported === true;
}

/** Shared-network, range and NIS domain names (lab `--regex`, the builder checks the same). */
const NAME_PATTERN = /^[-_a-zA-Z0-9][\w\-.+]*$/;
/** Shared-network description: one line of at most this many UTF-8 bytes (the builder checks the same). */
const DESCRIPTION_MAX = 255;
/** Cisco TFTP servers one subnet may list (lab verify, both versions). */
const CISCO_TFTP_MAX = 2;

// ============================================================================
// Save checks
// ============================================================================

/** Field labels the save checks name (`labels.<key>` in the catalog). */
export type DHCPv6Label =
  | "preference"
  | "globalNameServers"
  | "networkName"
  | "subnet"
  | "subnetId"
  | "leaseDefault"
  | "leaseMinimum"
  | "leaseMaximum"
  | "rangeName"
  | "start"
  | "stop"
  | "prefix"
  | "delegatedLength"
  | "prefixLength"
  | "excludedPrefix"
  | "excludedPrefixLength"
  | "mappingName"
  | "mac"
  | "duid"
  | "ipv6Addresses"
  | "ipv6Prefixes"
  | OptionLabel;

type OptionLabel =
  | "captivePortal"
  | "capwapController"
  | "domainSearch"
  | "infoRefreshTime"
  | "nameServers"
  | "nisDomain"
  | "nisplusDomain"
  | "nisServers"
  | "nisplusServers"
  | "sipServers"
  | "sntpServers"
  | "timeZone"
  | "ciscoTftpServers";

export type DHCPv6ProblemKey =
  | "required"
  | "range"
  | "comma"
  | "invalidName"
  | "exists"
  | "duplicate"
  | "descriptionTooLong"
  | "descriptionOneLine"
  | "networkRequired"
  | "lastNetwork"
  | "lastSubnet"
  | "networkNeedsSubnet"
  | "subnetIdMissing"
  | "subnetIdUsed"
  | "startNeedsStop"
  | "stopNeedsStart"
  | "rangeEmpty"
  | "excludedPair"
  | "addressRequired"
  | "mappingIdentity"
  | "tftpMax";

export interface DHCPv6Problem {
  key: DHCPv6ProblemKey;
  label?: DHCPv6Label;
  values: Record<string, string | number>;
  /** The modal tab holding the field. */
  tab?: "basic" | "options";
  /** The object a server-wide check found the problem on (the modals leave it out). */
  where?: string;
}

function problem(
  key: DHCPv6ProblemKey,
  label?: DHCPv6Label,
  values: Record<string, string | number> = {},
  tab?: DHCPv6Problem["tab"],
): DHCPv6Problem {
  return { key, label, values, tab };
}

function first(...problems: (DHCPv6Problem | null)[]): DHCPv6Problem | null {
  return problems.find((p) => p !== null) ?? null;
}

/**
 * A numeric field: empty is fine (the caller checks required ones), anything else must be in range. A leaf
 * with no served range is absent on this version, so its field is not on the screen and is not checked.
 */
function numberProblem(
  value: string,
  range: NumberRange | undefined,
  label: DHCPv6Label,
  tab?: DHCPv6Problem["tab"],
): DHCPv6Problem | null {
  if (!range || inRange(value, range)) return null;
  return problem("range", label, { min: range.min, max: range.max }, tab);
}

function duplicateProblem(values: string[], label: DHCPv6Label, tab?: DHCPv6Problem["tab"]): DHCPv6Problem | null {
  const seen = new Set<string>();
  for (const value of values) {
    const k = valueKey(value);
    if (seen.has(k)) return problem("duplicate", label, { value }, tab);
    seen.add(k);
  }
  return null;
}

/**
 * The id of a new tag node: required, no comma (it is not the last op part),
 * the lab name syntax when `pattern` is given, and not already configured
 * (names exact, as VyOS tags are case-sensitive; addresses by `valueKey`).
 */
function idProblem(
  value: string,
  label: DHCPv6Label,
  existing: string[],
  pattern: RegExp | null = null,
  key: (value: string) => string = valueKey,
): DHCPv6Problem | null {
  if (!value) return problem("required", label);
  if (value.includes(",")) return problem("comma", label);
  if (pattern && !pattern.test(value)) return problem("invalidName", label, { value });
  if (existing.some((name) => key(text(name)) === key(value))) return problem("exists", label, { value });
  return null;
}

// ============================================================================
// Options (every scope)
// ============================================================================

interface OptionLeaf {
  field: keyof DHCPv6Options;
  label: OptionLabel;
  /** Op-name suffix: `set_<prefix>_<op>`. */
  op: string;
}

/** Option leaves (CLI names) the screen knows; capabilities say which a scope has. */
export const OPTION_LEAVES: Record<string, OptionLeaf> = {
  "name-server": { field: "name_servers", label: "nameServers", op: "name_server" },
  "domain-search": { field: "domain_search", label: "domainSearch", op: "domain_search" },
  "info-refresh-time": { field: "info_refresh_time", label: "infoRefreshTime", op: "info_refresh_time" },
  "capwap-controller": { field: "capwap_controller", label: "capwapController", op: "capwap_controller" },
  "captive-portal": { field: "captive_portal", label: "captivePortal", op: "captive_portal" },
  "time-zone": { field: "time_zone", label: "timeZone", op: "time_zone" },
  "nis-domain": { field: "nis_domain", label: "nisDomain", op: "nis_domain" },
  "nisplus-domain": { field: "nisplus_domain", label: "nisplusDomain", op: "nisplus_domain" },
  "nis-server": { field: "nis_servers", label: "nisServers", op: "nis_server" },
  "nisplus-server": { field: "nisplus_servers", label: "nisplusServers", op: "nisplus_server" },
  "sip-server": { field: "sip_servers", label: "sipServers", op: "sip_server" },
  "sntp-server": { field: "sntp_servers", label: "sntpServers", op: "sntp_server" },
  "vendor-option cisco tftp-server": {
    field: "cisco_tftp_servers",
    label: "ciscoTftpServers",
    op: "cisco_tftp_server",
  },
};

/** The op-name prefix of each option scope. */
const OPTION_OP_PREFIX: Record<DHCPv6OptionScope, string> = {
  shared_network: "network",
  subnet: "subnet",
  range: "subnet_range",
  static_mapping: "static_mapping",
};

/** Option leaves this device has below `scope` (empty: no option editor), in capability order. */
export function scopeOptionLeaves(capabilities: DHCPv6ServerCapabilities, scope: DHCPv6OptionScope): string[] {
  return (capabilities.options[scope] ?? []).filter((name) => name in OPTION_LEAVES);
}

export function isMultiOption(capabilities: DHCPv6ServerCapabilities, name: string): boolean {
  return capabilities.multi_options.includes(name);
}

/** The option editor's raw values, keyed by CLI leaf name. */
export interface OptionsDraft {
  /** Single-value leaves; "" = unset. */
  values: Record<string, string>;
  /** `multi:` leaves. */
  lists: Record<string, string[]>;
  /** Add-box text typed but not added. */
  pending: Record<string, string>;
}

/**
 * An edit of the option editor, applied to the options as they are when it lands: a chip editor
 * sends a list and its cleared add box in one event, and neither may undo the other.
 */
export type OptionsEdit = (options: OptionsDraft) => OptionsDraft;

export function optionValueEdit(name: string, value: string): OptionsEdit {
  return (options) => ({ ...options, values: { ...options.values, [name]: value } });
}

export function optionListEdit(name: string, values: string[]): OptionsEdit {
  return (options) => ({ ...options, lists: { ...options.lists, [name]: values } });
}

export function optionPendingEdit(name: string, text: string): OptionsEdit {
  return (options) => ({ ...options, pending: { ...options.pending, [name]: text } });
}

function storedList(options: DHCPv6Options | null, field: keyof DHCPv6Options): string[] {
  const raw = options?.[field];
  if (raw == null) return [];
  return Array.isArray(raw) ? [...raw] : [String(raw)];
}

function storedValue(options: DHCPv6Options | null, field: keyof DHCPv6Options): string {
  const raw = options?.[field];
  if (raw == null) return "";
  return Array.isArray(raw) ? (raw[0] ?? "") : String(raw);
}

export function optionsDraftFromConfig(
  options: DHCPv6Options | null,
  capabilities: DHCPv6ServerCapabilities,
  scope: DHCPv6OptionScope,
): OptionsDraft {
  const draft: OptionsDraft = { values: {}, lists: {}, pending: {} };
  for (const name of scopeOptionLeaves(capabilities, scope)) {
    const { field } = OPTION_LEAVES[name];
    if (isMultiOption(capabilities, name)) draft.lists[name] = storedList(options, field);
    else draft.values[name] = storedValue(options, field);
  }
  return draft;
}

/** The one normalizer the option save check and emit both read. */
function normalizeOptions(draft: OptionsDraft): OptionsDraft {
  const values = Object.fromEntries(
    Object.entries(draft.values).map(([name, value]) => [
      name,
      OPTION_LEAVES[name]?.field === "info_refresh_time" ? wholeText(value) : text(value),
    ]),
  );
  const lists = Object.fromEntries(
    Object.entries(draft.lists).map(([name, values]) => [name, list(values, draft.pending[name])]),
  );
  return { values, lists, pending: {} };
}

function optionsProblem(
  draft: OptionsDraft,
  capabilities: DHCPv6ServerCapabilities,
  scope: DHCPv6OptionScope,
): DHCPv6Problem | null {
  const updated = normalizeOptions(draft);
  for (const name of scopeOptionLeaves(capabilities, scope)) {
    const { field, label } = OPTION_LEAVES[name];
    if (name in updated.lists) {
      const values = updated.lists[name];
      const p = duplicateProblem(values, label, "options");
      if (p) return p;
      if (field === "cisco_tftp_servers" && scope === "subnet" && values.length > CISCO_TFTP_MAX) {
        return problem("tftpMax", label, { max: CISCO_TFTP_MAX }, "options");
      }
      continue;
    }
    const value = updated.values[name] ?? "";
    if (field === "info_refresh_time") {
      const p = numberProblem(value, capabilities.ranges.info_refresh_time, label, "options");
      if (p) return p;
    }
    if ((field === "nis_domain" || field === "nisplus_domain") && value && !NAME_PATTERN.test(value)) {
      return problem("invalidName", label, { value }, "options");
    }
  }
  return null;
}

function optionOps(
  ops: BatchOperation[],
  scope: DHCPv6OptionScope,
  parts: string[],
  before: DHCPv6Options | null,
  draft: OptionsDraft,
  capabilities: DHCPv6ServerCapabilities,
): void {
  const updated = normalizeOptions(draft);
  const prefix = OPTION_OP_PREFIX[scope];
  for (const name of scopeOptionLeaves(capabilities, scope)) {
    const { field, op } = OPTION_LEAVES[name];
    if (name in updated.lists) {
      multi(ops, `set_${prefix}_${op}`, `delete_${prefix}_${op}`, parts, storedList(before, field), updated.lists[name]);
    } else if (name in updated.values) {
      leaf(ops, `set_${prefix}_${op}`, `delete_${prefix}_${op}`, parts, storedValue(before, field), updated.values[name]);
    }
  }
}

// ============================================================================
// Whole server
// ============================================================================

/** `delete service dhcpv6-server` (the page's Remove control). */
export function removeServerOps(): BatchOperation[] {
  return [{ op: "delete_dhcpv6_server" }];
}

/**
 * What the lab's verify demands of a running server (it skips verify while
 * `disable` is set, so the modals skip these rules then too): a shared
 * network, a subnet in every network, no subnet in two places, on 1.5 a
 * unique subnet-id on every subnet, complete 1.5 ranges, excluded prefixes
 * with their length and static mappings with one identifier and an address,
 * and at most two Cisco TFTP servers per subnet.
 */
export function serverProblem(
  config: DHCPv6ServerConfig,
  capabilities: DHCPv6ServerCapabilities,
): DHCPv6Problem | null {
  if (config.shared_networks.length === 0) return problem("networkRequired");
  const ids = new Map<number, string>();
  const seen = new Set<string>();
  for (const network of config.shared_networks) {
    if (network.subnets.length === 0) return problem("networkNeedsSubnet", undefined, { name: network.name });
    for (const subnet of network.subnets) {
      const key = valueKey(subnet.subnet);
      if (seen.has(key)) return problem("exists", "subnet", { value: subnet.subnet });
      seen.add(key);
      if (supported(capabilities, "subnet_id")) {
        if (subnet.subnet_id == null) return problem("subnetIdMissing", "subnetId", { name: subnet.subnet });
        const other = ids.get(subnet.subnet_id);
        if (other !== undefined) {
          return problem("subnetIdUsed", "subnetId", { value: subnet.subnet_id, name: other });
        }
        ids.set(subnet.subnet_id, subnet.subnet);
      }
      if (subnet.options.cisco_tftp_servers.length > CISCO_TFTP_MAX) {
        return { ...problem("tftpMax", "ciscoTftpServers", { max: CISCO_TFTP_MAX }), where: subnet.subnet };
      }
      if (namedRanges(capabilities)) {
        for (const range of subnet.address_ranges) {
          const p = namedRangeShapeProblem(range.start ?? "", range.stop ?? "", range.prefix ?? "");
          if (p) return { ...p, where: `${subnet.subnet} ${range.range_id}` };
        }
      }
      if (pdByPrefix(capabilities)) {
        for (const entry of subnet.prefix_delegations) {
          if (entry.excluded_prefix && entry.excluded_prefix_length == null) {
            return { ...problem("excludedPair"), where: `${subnet.subnet} ${entry.prefix ?? ""}` };
          }
        }
      }
      if (mappingNeedsIdentity(capabilities)) {
        for (const mapping of subnet.static_mappings) {
          const p = mappingShapeProblem(
            mapping.mac ?? "",
            mapping.duid ?? "",
            mapping.ipv6_addresses.length + mapping.ipv6_prefixes.length,
          );
          if (p) return { ...p, where: `${subnet.subnet} ${mapping.name}` };
        }
      }
    }
  }
  return null;
}

/** Enabling runs verify on the whole stored config; disabling never fails it. */
export function serverDisableProblem(
  original: DHCPv6ServerConfig,
  disabled: boolean,
  capabilities: DHCPv6ServerCapabilities,
): DHCPv6Problem | null {
  if (disabled || !original.disabled) return null;
  return serverProblem(original, capabilities);
}

/** `set|delete service dhcpv6-server disable`. */
export function serverDisableOps(original: DHCPv6ServerConfig, disabled: boolean): BatchOperation[] {
  const ops: BatchOperation[] = [];
  flag(ops, "set_disable", "delete_disable", [], original.disabled, disabled);
  return ops;
}

// ============================================================================
// Global settings
// ============================================================================

/** The global settings modal's raw values; numbers are text, "" = unset. */
export interface GlobalDraft {
  preference: string;
  nameServers: string[];
  /** Name-server add-box text typed but not added. */
  pendingNameServer: string;
  listenInterfaces: string[];
  logLevel: string;
  disableRouteAutoinstall: boolean;
}

export function globalDraftFromConfig(config: DHCPv6ServerConfig): GlobalDraft {
  return {
    preference: numberText(config.preference),
    nameServers: [...config.global_name_servers],
    pendingNameServer: "",
    listenInterfaces: [...config.listen_interfaces],
    logLevel: config.log_level ?? "",
    disableRouteAutoinstall: config.disable_route_autoinstall,
  };
}

function normalizeGlobal(draft: GlobalDraft): GlobalDraft {
  return {
    preference: wholeText(draft.preference),
    nameServers: list(draft.nameServers, draft.pendingNameServer),
    pendingNameServer: "",
    listenInterfaces: list(draft.listenInterfaces),
    logLevel: text(draft.logLevel),
    disableRouteAutoinstall: draft.disableRouteAutoinstall,
  };
}

export function globalOps(
  original: DHCPv6ServerConfig,
  draft: GlobalDraft,
  capabilities: DHCPv6ServerCapabilities,
): BatchOperation[] {
  const updated = normalizeGlobal(draft);
  const ops: BatchOperation[] = [];
  leaf(ops, "set_preference", "delete_preference", [], numberText(original.preference), updated.preference);
  multi(ops, "set_global_name_server", "delete_global_name_server", [], original.global_name_servers, updated.nameServers);
  if (supported(capabilities, "listen_interface")) {
    multi(ops, "set_listen_interface", "delete_listen_interface", [], original.listen_interfaces,
      updated.listenInterfaces, (v) => v);
  }
  if (supported(capabilities, "log_level")) {
    leaf(ops, "set_log_level", "delete_log_level", [], original.log_level ?? "", updated.logLevel);
  }
  if (supported(capabilities, "disable_route_autoinstall")) {
    flag(ops, "set_disable_route_autoinstall", "delete_disable_route_autoinstall", [],
      original.disable_route_autoinstall, updated.disableRouteAutoinstall);
  }
  return ops;
}

export function globalProblem(
  original: DHCPv6ServerConfig,
  draft: GlobalDraft,
  capabilities: DHCPv6ServerCapabilities,
): DHCPv6Problem | null {
  const updated = normalizeGlobal(draft);
  const p = first(
    numberProblem(updated.preference, capabilities.ranges.preference, "preference"),
    duplicateProblem(updated.nameServers, "globalNameServers"),
  );
  if (p) return p;
  if (!original.disabled && original.shared_networks.length === 0 && globalOps(original, draft, capabilities).length > 0) {
    return problem("networkRequired");
  }
  return null;
}

// ============================================================================
// Shared networks
// ============================================================================

export interface NetworkDraft {
  name: string;
  description: string;
  /** One interface (1.5); "" = none. */
  interface: string;
  options: OptionsDraft;
}

/** A new network carries its first subnet in the same batch (the lab needs one). */
export interface NetworkCreateDraft extends NetworkDraft {
  subnet: SubnetDraft;
}

export function networkDraftFromConfig(
  network: DHCPv6SharedNetwork | null,
  capabilities: DHCPv6ServerCapabilities,
): NetworkDraft {
  return {
    name: network?.name ?? "",
    description: network?.description ?? "",
    interface: network?.interface ?? "",
    options: optionsDraftFromConfig(network?.options ?? null, capabilities, "shared_network"),
  };
}

export function networkCreateDraft(capabilities: DHCPv6ServerCapabilities): NetworkCreateDraft {
  return { ...networkDraftFromConfig(null, capabilities), subnet: subnetDraftFromConfig(null, capabilities) };
}

function normalizeNetwork<T extends NetworkDraft>(draft: T): T {
  return { ...draft, name: text(draft.name), description: text(draft.description), interface: text(draft.interface) };
}

function descriptionProblem(description: string): DHCPv6Problem | null {
  if (/[\r\n]/.test(description)) return problem("descriptionOneLine");
  // The lab validator counts UTF-8 bytes.
  if (new TextEncoder().encode(description).length > DESCRIPTION_MAX) {
    return problem("descriptionTooLong", undefined, { max: DESCRIPTION_MAX });
  }
  return null;
}

/** The ops that turn `original` into `draft` (an edit; the name is the stored one). */
export function networkOps(
  original: DHCPv6SharedNetwork,
  draft: NetworkDraft,
  capabilities: DHCPv6ServerCapabilities,
): BatchOperation[] {
  const updated = normalizeNetwork(draft);
  const ops: BatchOperation[] = [];
  const parts = [original.name];
  leaf(ops, "set_network_description", "delete_network_description", parts, original.description ?? "", updated.description);
  if (supported(capabilities, "shared_network_interface")) {
    leaf(ops, "set_network_interface", "delete_network_interface", parts, original.interface ?? "", updated.interface);
  }
  optionOps(ops, "shared_network", parts, original.options, updated.options, capabilities);
  return ops;
}

export function networkProblem(draft: NetworkDraft, capabilities: DHCPv6ServerCapabilities): DHCPv6Problem | null {
  const updated = normalizeNetwork(draft);
  return first(descriptionProblem(updated.description), optionsProblem(updated.options, capabilities, "shared_network"));
}

export function networkCreateOps(
  config: DHCPv6ServerConfig,
  draft: NetworkCreateDraft,
  capabilities: DHCPv6ServerCapabilities,
): BatchOperation[] {
  const updated = normalizeNetwork(draft);
  const ops: BatchOperation[] = [];
  const parts = [updated.name];
  push(ops, "set_shared_network", parts);
  leaf(ops, "set_network_description", "delete_network_description", parts, "", updated.description);
  if (supported(capabilities, "shared_network_interface")) {
    leaf(ops, "set_network_interface", "delete_network_interface", parts, "", updated.interface);
  }
  optionOps(ops, "shared_network", parts, null, updated.options, capabilities);
  ops.push(...subnetOps(config, updated.name, null, updated.subnet, capabilities));
  return ops;
}

export function networkCreateProblem(
  config: DHCPv6ServerConfig,
  draft: NetworkCreateDraft,
  capabilities: DHCPv6ServerCapabilities,
): DHCPv6Problem | null {
  const updated = normalizeNetwork(draft);
  return first(
    idProblem(updated.name, "networkName", config.shared_networks.map((n) => n.name), NAME_PATTERN, exact),
    networkProblem(updated, capabilities),
    subnetProblem(config, null, null, updated.subnet, capabilities),
  );
}

/** `set|delete ... shared-network-name <n> disable` (the sidebar toggle). */
export function networkDisableOps(original: DHCPv6SharedNetwork, disabled: boolean): BatchOperation[] {
  const ops: BatchOperation[] = [];
  flag(ops, "set_network_disable", "delete_network_disable", [original.name], original.disabled, disabled);
  return ops;
}

export function deleteNetworkOps(name: string): BatchOperation[] {
  return [{ op: "delete_shared_network", value: name }];
}

/** A running server needs a shared network: the last one goes with the server. */
export function deleteNetworkProblem(config: DHCPv6ServerConfig, name: string): DHCPv6Problem | null {
  if (config.disabled) return null;
  return config.shared_networks.some((n) => n.name !== name) ? null : problem("lastNetwork");
}

// ============================================================================
// Subnets
// ============================================================================

export interface SubnetDraft {
  subnet: string;
  subnetId: string;
  /** One interface (1.5); "" = none. */
  interface: string;
  leaseDefault: string;
  leaseMinimum: string;
  leaseMaximum: string;
  options: OptionsDraft;
}

export function subnetDraftFromConfig(
  subnet: DHCPv6Subnet | null,
  capabilities: DHCPv6ServerCapabilities,
): SubnetDraft {
  return {
    subnet: subnet?.subnet ?? "",
    subnetId: numberText(subnet?.subnet_id),
    interface: subnet?.interface ?? "",
    leaseDefault: numberText(subnet?.lease_default),
    leaseMinimum: numberText(subnet?.lease_minimum),
    leaseMaximum: numberText(subnet?.lease_maximum),
    options: optionsDraftFromConfig(subnet?.options ?? null, capabilities, "subnet"),
  };
}

function normalizeSubnet(draft: SubnetDraft): SubnetDraft {
  return {
    ...draft,
    subnet: text(draft.subnet),
    subnetId: wholeText(draft.subnetId),
    interface: text(draft.interface),
    leaseDefault: wholeText(draft.leaseDefault),
    leaseMinimum: wholeText(draft.leaseMinimum),
    leaseMaximum: wholeText(draft.leaseMaximum),
  };
}

/** The next subnet-id no stored subnet uses (a suggestion for a new subnet). */
export function nextSubnetId(config: DHCPv6ServerConfig): string {
  const used = new Set(config.shared_networks.flatMap((n) => n.subnets.map((s) => s.subnet_id)));
  let id = 1;
  while (used.has(id)) id += 1;
  return String(id);
}

/**
 * `network` is the stored network (null while the Add-network modal creates
 * it); `original` the stored subnet (null on create). A new subnet must not
 * exist in any shared network (the lab rejects a subnet in two networks).
 */
export function subnetProblem(
  config: DHCPv6ServerConfig,
  network: DHCPv6SharedNetwork | null,
  original: DHCPv6Subnet | null,
  draft: SubnetDraft,
  capabilities: DHCPv6ServerCapabilities,
): DHCPv6Problem | null {
  const updated = normalizeSubnet(draft);
  const { ranges } = capabilities;
  if (!original) {
    const existing = config.shared_networks.flatMap((n) => n.subnets.map((s) => s.subnet));
    const p = idProblem(updated.subnet, "subnet", existing);
    if (p) return { ...p, tab: "basic" };
  }
  if (supported(capabilities, "subnet_id")) {
    if (!updated.subnetId && !config.disabled) return problem("required", "subnetId", {}, "basic");
    const p = numberProblem(updated.subnetId, ranges.subnet_id, "subnetId", "basic");
    if (p) return p;
    const self = original ? valueKey(original.subnet) : null;
    for (const net of config.shared_networks) {
      for (const other of net.subnets) {
        if (net.name === network?.name && valueKey(other.subnet) === self) continue;
        if (updated.subnetId && other.subnet_id === Number(updated.subnetId) && !config.disabled) {
          return problem("subnetIdUsed", "subnetId", { value: updated.subnetId, name: other.subnet }, "basic");
        }
      }
    }
  }
  return first(
    numberProblem(updated.leaseDefault, ranges.lease_time, "leaseDefault", "basic"),
    numberProblem(updated.leaseMinimum, ranges.lease_time, "leaseMinimum", "basic"),
    numberProblem(updated.leaseMaximum, ranges.lease_time, "leaseMaximum", "basic"),
    optionsProblem(updated.options, capabilities, "subnet"),
  );
}

export function subnetOps(
  config: DHCPv6ServerConfig,
  network: string,
  original: DHCPv6Subnet | null,
  draft: SubnetDraft,
  capabilities: DHCPv6ServerCapabilities,
): BatchOperation[] {
  const updated = normalizeSubnet(draft);
  const ops: BatchOperation[] = [];
  const parts = [network, original ? original.subnet : updated.subnet];
  if (!original) push(ops, "set_subnet", parts);
  if (supported(capabilities, "subnet_interface")) {
    leaf(ops, "set_subnet_interface", "delete_subnet_interface", parts, original?.interface ?? "", updated.interface);
  }
  if (supported(capabilities, "subnet_id")) {
    const before = numberText(original?.subnet_id);
    // A running server rejects a subnet without an id: the delete only goes out while disabled.
    if (config.disabled) leaf(ops, "set_subnet_id", "delete_subnet_id", parts, before, updated.subnetId);
    else requiredLeaf(ops, "set_subnet_id", parts, before, updated.subnetId);
  }
  leaf(ops, "set_subnet_lease_default", "delete_subnet_lease_default", parts,
    numberText(original?.lease_default), updated.leaseDefault);
  leaf(ops, "set_subnet_lease_minimum", "delete_subnet_lease_minimum", parts,
    numberText(original?.lease_minimum), updated.leaseMinimum);
  leaf(ops, "set_subnet_lease_maximum", "delete_subnet_lease_maximum", parts,
    numberText(original?.lease_maximum), updated.leaseMaximum);
  optionOps(ops, "subnet", parts, original?.options ?? null, updated.options, capabilities);
  return ops;
}

export function deleteSubnetOps(network: string, subnet: string): BatchOperation[] {
  return [{ op: "delete_subnet", value: `${network},${subnet}` }];
}

/** A running server needs a subnet in every network: the last one goes with the network. */
export function deleteSubnetProblem(config: DHCPv6ServerConfig, network: DHCPv6SharedNetwork): DHCPv6Problem | null {
  if (config.disabled || network.subnets.length > 1) return null;
  return problem("lastSubnet", undefined, { name: network.name });
}

// ============================================================================
// Address ranges (1.5 named range, 1.4 address-range start or prefix)
// ============================================================================

export type ClassicRangeKind = "start" | "prefix";

export interface AddressRangeDraft {
  /** The subnet the range sits in (picked on create). */
  subnet: string;
  /** 1.5 range name. */
  rangeId: string;
  /** 1.4: which `address-range` entry this is. */
  kind: ClassicRangeKind;
  start: string;
  stop: string;
  prefix: string;
  /** 1.4 `address-range prefix <p> temporary`. */
  temporary: boolean;
  options: OptionsDraft;
}

export function addressRangeDraftFromConfig(
  subnet: string,
  range: DHCPv6AddressRange | null,
  capabilities: DHCPv6ServerCapabilities,
): AddressRangeDraft {
  return {
    subnet,
    rangeId: range?.range_id ?? "",
    kind: range && range.start == null && range.prefix != null ? "prefix" : "start",
    start: range?.start ?? "",
    stop: range?.stop ?? "",
    prefix: range?.prefix ?? "",
    temporary: range?.temporary ?? false,
    options: optionsDraftFromConfig(range?.options ?? null, capabilities, "range"),
  };
}

function normalizeRange(draft: AddressRangeDraft): AddressRangeDraft {
  return {
    ...draft,
    subnet: text(draft.subnet),
    rangeId: text(draft.rangeId),
    start: text(draft.start),
    stop: text(draft.stop),
    prefix: text(draft.prefix),
  };
}

/** 1.5 has named ranges. */
function namedRanges(capabilities: DHCPv6ServerCapabilities): boolean {
  return supported(capabilities, "address_ranges_named");
}

/** 1.4 has the classic `address-range` start and prefix entries. */
function classicRanges(capabilities: DHCPv6ServerCapabilities): boolean {
  return supported(capabilities, "address_ranges_classic");
}

/** A 1.5 named range the lab commits: start with stop, or a prefix (a stop beside a prefix is accepted). */
function namedRangeShapeProblem(start: string, stop: string, prefix: string): DHCPv6Problem | null {
  if (start && !stop) return problem("startNeedsStop", undefined, {}, "basic");
  if (stop && !start && !prefix) return problem("stopNeedsStart", undefined, {}, "basic");
  if (!start && !prefix) return problem("rangeEmpty", undefined, {}, "basic");
  return null;
}

export function addressRangeProblem(
  config: DHCPv6ServerConfig,
  subnet: DHCPv6Subnet | null,
  original: DHCPv6AddressRange | null,
  draft: AddressRangeDraft,
  capabilities: DHCPv6ServerCapabilities,
): DHCPv6Problem | null {
  const updated = normalizeRange(draft);
  if (!original && !subnet) return problem("required", "subnet", {}, "basic");
  const stored = subnet?.address_ranges ?? [];
  if (namedRanges(capabilities)) {
    if (!original) {
      const p = idProblem(updated.rangeId, "rangeName", stored.map((r) => r.range_id), NAME_PATTERN, exact);
      if (p) return { ...p, tab: "basic" };
    }
    if (!config.disabled) {
      const p = namedRangeShapeProblem(updated.start, updated.stop, updated.prefix);
      if (p) return p;
    }
    return optionsProblem(updated.options, capabilities, "range");
  }
  if (!classicRanges(capabilities)) return null;
  if (updated.kind === "start") {
    if (!original) {
      const p = idProblem(updated.start, "start", stored.map((r) => r.start ?? "").filter(Boolean));
      if (p) return { ...p, tab: "basic" };
    }
    // `address-range start` takes its stop in the same set and never loses it.
    if (!updated.stop) return problem("required", "stop", {}, "basic");
    return null;
  }
  if (!original) {
    const p = idProblem(updated.prefix, "prefix", stored.map((r) => r.prefix ?? "").filter(Boolean));
    if (p) return { ...p, tab: "basic" };
  }
  return null;
}

export function addressRangeOps(
  network: string,
  original: DHCPv6AddressRange | null,
  draft: AddressRangeDraft,
  capabilities: DHCPv6ServerCapabilities,
): BatchOperation[] {
  const updated = normalizeRange(draft);
  const ops: BatchOperation[] = [];
  const base = [network, updated.subnet];
  if (namedRanges(capabilities)) {
    const parts = [...base, original ? original.range_id : updated.rangeId];
    if (!original) push(ops, "set_subnet_range", parts);
    leaf(ops, "set_subnet_range_start", "delete_subnet_range_start", parts, original?.start ?? "", updated.start);
    leaf(ops, "set_subnet_range_stop", "delete_subnet_range_stop", parts, original?.stop ?? "", updated.stop);
    leaf(ops, "set_subnet_range_prefix", "delete_subnet_range_prefix", parts, original?.prefix ?? "", updated.prefix);
    optionOps(ops, "range", parts, original?.options ?? null, updated.options, capabilities);
    return ops;
  }
  if (!classicRanges(capabilities)) return ops;
  const kind = original ? (original.start != null ? "start" : "prefix") : updated.kind;
  if (kind === "start") {
    const start = original?.start ?? updated.start;
    requiredLeaf(ops, "set_subnet_addr_range_start_stop", [...base, start], original?.stop ?? "", updated.stop);
    return ops;
  }
  const prefix = original?.prefix ?? updated.prefix;
  if (!original) push(ops, "set_subnet_addr_range_prefix", [...base, prefix]);
  flag(ops, "set_subnet_addr_range_prefix_temporary", "delete_subnet_addr_range_prefix_temporary",
    [...base, prefix], original?.temporary ?? false, updated.temporary);
  return ops;
}

export function deleteAddressRangeOps(
  network: string,
  subnet: string,
  range: DHCPv6AddressRange,
  capabilities: DHCPv6ServerCapabilities,
): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (namedRanges(capabilities)) push(ops, "delete_subnet_range", [network, subnet, range.range_id]);
  else if (!classicRanges(capabilities)) return ops;
  else if (range.start != null) push(ops, "delete_subnet_addr_range_start", [network, subnet, range.start]);
  else if (range.prefix != null) push(ops, "delete_subnet_addr_range_prefix", [network, subnet, range.prefix]);
  return ops;
}

// ============================================================================
// Prefix delegation (1.5 prefix entry, 1.4 start entry)
// ============================================================================

export interface PrefixDelegationDraft {
  subnet: string;
  prefix: string;
  delegatedLength: string;
  prefixLength: string;
  excludedPrefix: string;
  excludedPrefixLength: string;
  start: string;
  stop: string;
}

export function prefixDelegationDraftFromConfig(
  subnet: string,
  entry: DHCPv6PrefixDelegation | null,
): PrefixDelegationDraft {
  return {
    subnet,
    prefix: entry?.prefix ?? "",
    delegatedLength: numberText(entry?.delegated_length),
    prefixLength: numberText(entry?.prefix_length),
    excludedPrefix: entry?.excluded_prefix ?? "",
    excludedPrefixLength: numberText(entry?.excluded_prefix_length),
    start: entry?.start ?? "",
    stop: entry?.stop ?? "",
  };
}

function normalizePd(draft: PrefixDelegationDraft): PrefixDelegationDraft {
  return {
    subnet: text(draft.subnet),
    prefix: text(draft.prefix),
    delegatedLength: wholeText(draft.delegatedLength),
    prefixLength: wholeText(draft.prefixLength),
    excludedPrefix: text(draft.excludedPrefix),
    excludedPrefixLength: wholeText(draft.excludedPrefixLength),
    start: text(draft.start),
    stop: text(draft.stop),
  };
}

/** 1.5 delegates by `prefix`. */
function pdByPrefix(capabilities: DHCPv6ServerCapabilities): boolean {
  return supported(capabilities, "prefix_delegation_v15");
}

/** 1.4 delegates by `start`. */
function pdByStart(capabilities: DHCPv6ServerCapabilities): boolean {
  return supported(capabilities, "prefix_delegation_v14");
}

/**
 * The lengths of a 1.5 prefix and the stop and prefix-length of a 1.4 start
 * are required by the lab and have no reachable delete, so they are always
 * required here: a cleared box would otherwise be dropped silently.
 */
export function prefixDelegationProblem(
  config: DHCPv6ServerConfig,
  subnet: DHCPv6Subnet | null,
  original: DHCPv6PrefixDelegation | null,
  draft: PrefixDelegationDraft,
  capabilities: DHCPv6ServerCapabilities,
): DHCPv6Problem | null {
  const updated = normalizePd(draft);
  const { ranges } = capabilities;
  if (!original && !subnet) return problem("required", "subnet");
  const stored = subnet?.prefix_delegations ?? [];
  if (pdByPrefix(capabilities)) {
    if (!original) {
      const p = idProblem(updated.prefix, "prefix", stored.map((e) => e.prefix ?? "").filter(Boolean));
      if (p) return p;
    }
    if (!updated.delegatedLength) return problem("required", "delegatedLength");
    if (!updated.prefixLength) return problem("required", "prefixLength");
    const p = first(
      numberProblem(updated.delegatedLength, ranges.pd_delegated_length, "delegatedLength"),
      numberProblem(updated.prefixLength, ranges.pd_prefix_length, "prefixLength"),
      numberProblem(updated.excludedPrefixLength, ranges.pd_excluded_prefix_length, "excludedPrefixLength"),
    );
    if (p) return p;
    if (!config.disabled && updated.excludedPrefix && !updated.excludedPrefixLength) {
      return problem("excludedPair");
    }
    return null;
  }
  if (!pdByStart(capabilities)) return null;
  if (!original) {
    const p = idProblem(updated.start, "start", stored.map((e) => e.start ?? "").filter(Boolean));
    if (p) return p;
  }
  if (!updated.stop) return problem("required", "stop");
  if (!updated.prefixLength) return problem("required", "prefixLength");
  return numberProblem(updated.prefixLength, ranges.pd_start_prefix_length, "prefixLength");
}

export function prefixDelegationOps(
  network: string,
  original: DHCPv6PrefixDelegation | null,
  draft: PrefixDelegationDraft,
  capabilities: DHCPv6ServerCapabilities,
): BatchOperation[] {
  const updated = normalizePd(draft);
  const ops: BatchOperation[] = [];
  const base = [network, updated.subnet];
  if (pdByPrefix(capabilities)) {
    const parts = [...base, original?.prefix ?? updated.prefix];
    if (!original) push(ops, "set_subnet_pd_prefix", parts);
    requiredLeaf(ops, "set_subnet_pd_prefix_delegated_length", parts,
      numberText(original?.delegated_length), updated.delegatedLength);
    requiredLeaf(ops, "set_subnet_pd_prefix_length", parts, numberText(original?.prefix_length), updated.prefixLength);
    leaf(ops, "set_subnet_pd_prefix_excluded_prefix", "delete_subnet_pd_prefix_excluded_prefix", parts,
      original?.excluded_prefix ?? "", updated.excludedPrefix);
    leaf(ops, "set_subnet_pd_prefix_excluded_prefix_length", "delete_subnet_pd_prefix_excluded_prefix_length", parts,
      numberText(original?.excluded_prefix_length), updated.excludedPrefixLength);
    return ops;
  }
  if (!pdByStart(capabilities)) return ops;
  const parts = [...base, original?.start ?? updated.start];
  requiredLeaf(ops, "set_subnet_pd_start_stop", parts, original?.stop ?? "", updated.stop);
  requiredLeaf(ops, "set_subnet_pd_start_prefix_length", parts, numberText(original?.prefix_length), updated.prefixLength);
  return ops;
}

/** Deleting the last entry alone leaves an empty `prefix-delegation` both labs reject: delete the container. */
export function deletePrefixDelegationOps(
  network: string,
  subnet: DHCPv6Subnet,
  entry: DHCPv6PrefixDelegation,
): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const parts = [network, subnet.subnet];
  if (subnet.prefix_delegations.length <= 1) push(ops, "delete_subnet_prefix_delegation", parts);
  else if (entry.prefix != null) push(ops, "delete_subnet_pd_prefix", [...parts, entry.prefix]);
  else if (entry.start != null) push(ops, "delete_subnet_pd_start", [...parts, entry.start]);
  return ops;
}

// ============================================================================
// Static mappings
// ============================================================================

export type MappingIdentity = "mac" | "duid";

export interface StaticMappingDraft {
  subnet: string;
  name: string;
  disabled: boolean;
  /** 1.5: the one identifier the mapping uses. */
  identifyBy: MappingIdentity;
  mac: string;
  /** 1.5 `duid`, 1.4 `identifier`. */
  duid: string;
  /** One value on 1.4. */
  ipv6Addresses: string[];
  ipv6Prefixes: string[];
  pendingAddress: string;
  pendingPrefix: string;
  options: OptionsDraft;
}

/** 1.5 mappings carry exactly one of `mac` / `duid` and at least one address or prefix. */
function mappingNeedsIdentity(capabilities: DHCPv6ServerCapabilities): boolean {
  return supported(capabilities, "static_mapping_mac") && supported(capabilities, "static_mapping_multi_ipv6");
}

function mappingShapeProblem(mac: string, duid: string, addresses: number): DHCPv6Problem | null {
  if (Boolean(mac) === Boolean(duid)) return problem("mappingIdentity", undefined, {}, "basic");
  if (addresses === 0) return problem("addressRequired", undefined, {}, "basic");
  return null;
}

/** The lab's full-match syntax for a static-mapping name, from capabilities. */
function mappingNamePattern(capabilities: DHCPv6ServerCapabilities): RegExp {
  return new RegExp(`^(?:${capabilities.patterns.static_mapping_name})$`);
}

function identityOf(mapping: DHCPv6StaticMapping | null): MappingIdentity {
  return mapping?.mac ? "mac" : "duid";
}

export function staticMappingDraftFromConfig(
  subnet: string,
  mapping: DHCPv6StaticMapping | null,
  capabilities: DHCPv6ServerCapabilities,
): StaticMappingDraft {
  return {
    subnet,
    name: mapping?.name ?? "",
    disabled: mapping?.disabled ?? false,
    identifyBy: supported(capabilities, "static_mapping_mac") && !mapping ? "mac" : identityOf(mapping),
    mac: mapping?.mac ?? "",
    duid: mapping?.duid ?? "",
    ipv6Addresses: [...(mapping?.ipv6_addresses ?? [])],
    ipv6Prefixes: [...(mapping?.ipv6_prefixes ?? [])],
    pendingAddress: "",
    pendingPrefix: "",
    options: optionsDraftFromConfig(mapping?.options ?? null, capabilities, "static_mapping"),
  };
}

function normalizeMapping(draft: StaticMappingDraft): StaticMappingDraft {
  return {
    ...draft,
    subnet: text(draft.subnet),
    name: text(draft.name),
    mac: text(draft.mac),
    duid: text(draft.duid),
    ipv6Addresses: list(draft.ipv6Addresses, draft.pendingAddress),
    ipv6Prefixes: list(draft.ipv6Prefixes, draft.pendingPrefix),
    pendingAddress: "",
    pendingPrefix: "",
  };
}

export function staticMappingProblem(
  config: DHCPv6ServerConfig,
  subnet: DHCPv6Subnet | null,
  original: DHCPv6StaticMapping | null,
  draft: StaticMappingDraft,
  capabilities: DHCPv6ServerCapabilities,
): DHCPv6Problem | null {
  const updated = normalizeMapping(draft);
  if (!original && !subnet) return problem("required", "subnet", {}, "basic");
  if (!original) {
    const p = idProblem(
      updated.name,
      "mappingName",
      subnet?.static_mappings.map((m) => m.name) ?? [],
      mappingNamePattern(capabilities),
      exact,
    );
    if (p) return { ...p, tab: "basic" };
  }
  const p = first(
    duplicateProblem(updated.ipv6Addresses, "ipv6Addresses", "basic"),
    duplicateProblem(updated.ipv6Prefixes, "ipv6Prefixes", "basic"),
  );
  if (p) return p;
  // 1.4 commits a mapping with only an identifier (or nothing set yet).
  // The save keeps the chosen identifier only (see `staticMappingOps`).
  if (!config.disabled && mappingNeedsIdentity(capabilities)) {
    const shape = mappingShapeProblem(
      updated.identifyBy === "mac" ? updated.mac : "",
      updated.identifyBy === "duid" ? updated.duid : "",
      updated.ipv6Addresses.length + updated.ipv6Prefixes.length,
    );
    if (shape) return shape;
  }
  return optionsProblem(updated.options, capabilities, "static_mapping");
}

export function staticMappingOps(
  network: string,
  original: DHCPv6StaticMapping | null,
  draft: StaticMappingDraft,
  capabilities: DHCPv6ServerCapabilities,
): BatchOperation[] {
  const updated = normalizeMapping(draft);
  const ops: BatchOperation[] = [];
  const parts = [network, updated.subnet, original?.name ?? updated.name];
  if (!original) push(ops, "set_static_mapping", parts);
  flag(ops, "set_static_mapping_disable", "delete_static_mapping_disable", parts,
    original?.disabled ?? false, updated.disabled);

  if (supported(capabilities, "static_mapping_mac")) {
    // One identifier (the lab rejects both): the other one the device holds
    // is deleted in the same batch.
    if (updated.identifyBy === "mac") {
      leaf(ops, "set_static_mapping_mac", "delete_static_mapping_mac", parts, original?.mac ?? "", updated.mac);
      if (original?.duid) push(ops, "delete_static_mapping_duid", parts);
    } else {
      leaf(ops, "set_static_mapping_duid", "delete_static_mapping_duid", parts, original?.duid ?? "", updated.duid);
      if (original?.mac) push(ops, "delete_static_mapping_mac", parts);
    }
  } else {
    leaf(ops, "set_static_mapping_duid", "delete_static_mapping_duid", parts, original?.duid ?? "", updated.duid);
  }

  if (supported(capabilities, "static_mapping_multi_ipv6")) {
    multi(ops, "set_static_mapping_ipv6_address", "delete_static_mapping_ipv6_address_value", parts,
      original?.ipv6_addresses ?? [], updated.ipv6Addresses);
    multi(ops, "set_static_mapping_ipv6_prefix", "delete_static_mapping_ipv6_prefix_value", parts,
      original?.ipv6_prefixes ?? [], updated.ipv6Prefixes);
  } else {
    // 1.4: one value each; a set replaces it, a clear deletes the leaf.
    leaf(ops, "set_static_mapping_ipv6_address", "delete_static_mapping_ipv6_address", parts,
      original?.ipv6_addresses[0] ?? "", updated.ipv6Addresses[0] ?? "");
    leaf(ops, "set_static_mapping_ipv6_prefix", "delete_static_mapping_ipv6_prefix", parts,
      original?.ipv6_prefixes[0] ?? "", updated.ipv6Prefixes[0] ?? "");
  }
  optionOps(ops, "static_mapping", parts, original?.options ?? null, updated.options, capabilities);
  return ops;
}

export function deleteStaticMappingOps(network: string, subnet: string, mapping: string): BatchOperation[] {
  return [{ op: "delete_static_mapping", value: `${network},${subnet},${mapping}` }];
}
