import type { BatchOperation, NTPCapabilities, NTPConfig, NTPServer } from "./ntp";
import { inRange, type NumberRange } from "@/lib/validators/number-range";
import { canonicalPrefix, isIPAddress, isIPAddressOrFqdn } from "@/lib/validators/ip-address";
import { isIPv6LinkLocal } from "@/lib/validators/ipv6-link-local";
import { withPendingValue } from "@/lib/multi-value-pending";

type Caps = Pick<NTPCapabilities, "features" | "ranges">;
type Features = NTPCapabilities["features"];

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** A `listen-address`: `ip-address | ipv6-link-local` (both labs commit `fe80::1%eth2`). */
export function isListenAddress(value: string): boolean {
  const v = text(value);
  return isIPAddress(v) || isIPv6LinkLocal(v);
}

/** A single-value leaf: set when changed to a value (a set replaces), delete when cleared. */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string | null | undefined,
  after: string,
): void {
  if (after === text(before)) return;
  ops.push(after ? { op: setOp, value: after } : { op: deleteOp });
}

/** A valueless leaf: set when turned on, delete when turned off. */
function flag(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: boolean,
  after: boolean,
  value?: string,
): void {
  if (before === after) return;
  const op = after ? setOp : deleteOp;
  ops.push(value === undefined ? { op } : { op, value });
}

/**
 * A `multi:` leaf diffed by address key: removed values are deleted one by one
 * and new ones appended; emptying the list deletes the whole leaf. Ops carry the
 * loaded or typed text, so a delete names the stored node.
 */
function multi(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  deleteAllOp: string,
  stored: string[],
  wanted: string[],
): void {
  const before = new Map(stored.map((value) => [canonicalPrefix(value), value]));
  const after = new Map<string, string>();
  for (const value of wanted) if (!after.has(canonicalPrefix(value))) after.set(canonicalPrefix(value), value);
  if (after.size === 0) {
    if (before.size > 0) ops.push({ op: deleteAllOp });
    return;
  }
  for (const [key, value] of before) if (!after.has(key)) ops.push({ op: deleteOp, value });
  for (const [key, value] of after) if (!before.has(key)) ops.push({ op: setOp, value });
}

/** A served range for a version-only numeric leaf, or null when this device lacks the leaf. */
export function ntpRange(caps: Caps, field: "local_stratum" | "ptp_port"): NumberRange | null {
  const feature = field === "local_stratum" ? caps.features.local_stratum : caps.features.ptp;
  const range = caps.ranges?.[field];
  return feature.supported && range && typeof range.min === "number" && typeof range.max === "number"
    ? range
    : null;
}

// ============================================================================
// Global settings
// ============================================================================

/** One `timestamp interface` row; `receiveFilter` "" = the NIC default. */
export interface NTPTimestampRow {
  interface: string;
  receiveFilter: string;
}

/** The settings modal's raw field values. Single values "" = unset. */
export interface NTPSettingsDraft {
  listenAddresses: string[];
  allowClients: string[];
  interface: string;
  leapSecond: string;
  vrf: string;
  localStratum: string;
  ptp: boolean;
  ptpPort: string;
  sourceAddresses: string[];
  sourceInterface: string;
  timestampInterfaces: NTPTimestampRow[];
}

export function settingsDraftFromConfig(config: NTPConfig): NTPSettingsDraft {
  return {
    listenAddresses: [...config.listen_addresses],
    allowClients: [...config.allow_clients],
    interface: config.interface ?? "",
    leapSecond: config.leap_second ?? "",
    vrf: config.vrf ?? "",
    localStratum: config.local_stratum ?? "",
    ptp: config.ptp,
    ptpPort: config.ptp_port ?? "",
    sourceAddresses: [...config.source_addresses],
    sourceInterface: config.source_interface ?? "",
    timestampInterfaces: config.timestamp_interfaces.map((row) => ({
      interface: row.interface,
      receiveFilter: row.receive_filter ?? "",
    })),
  };
}

/** The add-box text of the settings' address lists. */
export type NTPSettingsDrafts = Record<"listenAddresses" | "allowClients" | "sourceAddresses", string>;

/**
 * The settings with each add-box text merged into its list, by the key the save check and the
 * diff compare an address by. The source addresses are merged only where the device has the leaf.
 */
export function ntpSettingsWithDrafts(draft: NTPSettingsDraft, drafts: NTPSettingsDrafts, caps: Caps): NTPSettingsDraft {
  return {
    ...draft,
    listenAddresses: withPendingValue(draft.listenAddresses, drafts.listenAddresses, canonicalPrefix),
    allowClients: withPendingValue(draft.allowClients, drafts.allowClients, canonicalPrefix),
    sourceAddresses: caps.features.source_address.supported
      ? withPendingValue(draft.sourceAddresses, drafts.sourceAddresses, canonicalPrefix)
      : draft.sourceAddresses,
  };
}

/** The one normalizer the save check and the emit both read. */
export function normalizeSettings(draft: NTPSettingsDraft): NTPSettingsDraft {
  return {
    listenAddresses: draft.listenAddresses.map(text).filter(Boolean),
    allowClients: draft.allowClients.map(text).filter(Boolean),
    interface: text(draft.interface),
    leapSecond: text(draft.leapSecond),
    vrf: text(draft.vrf),
    localStratum: text(draft.localStratum),
    ptp: draft.ptp,
    ptpPort: text(draft.ptpPort),
    sourceAddresses: draft.sourceAddresses.map(text).filter(Boolean),
    sourceInterface: text(draft.sourceInterface),
    timestampInterfaces: draft.timestampInterfaces
      .map((row) => ({ interface: text(row.interface), receiveFilter: text(row.receiveFilter) }))
      .filter((row) => row.interface),
  };
}

/** Prefix length digits with no leading zero. */
const PREFIX_LENGTH = /^(0|[1-9]\d{0,2})$/;

/**
 * An `allow-client address`: an IPv4/IPv6 address or prefix. The lab `ip-cidr`
 * validator accepts host bits (`10.0.0.1/8` commits), so they pass here too.
 */
export function isAllowClient(value: string): boolean {
  const v = text(value);
  const slash = v.indexOf("/");
  if (slash < 0) return isIPAddress(v);
  const ip = v.slice(0, slash);
  const length = v.slice(slash + 1);
  if (!isIPAddress(ip) || !PREFIX_LENGTH.test(length)) return false;
  return Number(length) <= (ip.includes(":") ? 128 : 32);
}

export type NTPSettingsProblem =
  | { key: "listenAddressInvalid"; values: { address: string } }
  | { key: "allowClientInvalid"; values: { address: string } }
  | { key: "sourceAddressInvalid"; values: { address: string } }
  | { key: "addressDuplicate"; values: { address: string } }
  | { key: "listenAddressFamily"; values: { first: string; second: string } }
  | { key: "range"; field: "localStratum" | "ptpPort"; values: NumberRange }
  | { key: "ptpInUse"; servers: string[] };

function listProblem(
  values: string[],
  valid: (value: string) => boolean,
  invalidKey: "listenAddressInvalid" | "allowClientInvalid" | "sourceAddressInvalid",
): NTPSettingsProblem | null {
  const seen = new Set<string>();
  for (const address of values) {
    if (!valid(address)) return { key: invalidKey, values: { address } };
    const key = canonicalPrefix(address);
    if (seen.has(key)) return { key: "addressDuplicate", values: { address } };
    seen.add(key);
  }
  return null;
}

/** Both labs commit at most one IPv4 and one IPv6 `listen-address` ("NTP Only admits one ipv4 value"). */
function listenFamilyProblem(values: string[]): NTPSettingsProblem | null {
  const first = new Map<boolean, string>();
  for (const address of values) {
    const v6 = address.includes(":");
    const other = first.get(v6);
    if (other !== undefined) return { key: "listenAddressFamily", values: { first: other, second: address } };
    first.set(v6, address);
  }
  return null;
}

/**
 * Blocks a settings save the lab would reject: bad addresses, more than one
 * listen address per family, numbers outside
 * the served ranges, and PTP turned off while a server still uses it.
 * Fields this device lacks are not checked (the emit ignores them).
 */
export function ntpSettingsProblem(
  original: NTPConfig,
  draft: NTPSettingsDraft,
  caps: Caps,
): NTPSettingsProblem | null {
  const d = normalizeSettings(draft);
  const f = caps.features;
  const problem =
    listProblem(d.listenAddresses, isListenAddress, "listenAddressInvalid") ??
    listenFamilyProblem(d.listenAddresses) ??
    listProblem(d.allowClients, isAllowClient, "allowClientInvalid") ??
    (f.source_address.supported
      ? listProblem(d.sourceAddresses, isIPAddress, "sourceAddressInvalid")
      : null);
  if (problem) return problem;

  const stratum = ntpRange(caps, "local_stratum");
  if (stratum && !inRange(d.localStratum, stratum)) {
    return { key: "range", field: "localStratum", values: stratum };
  }
  if (f.ptp.supported) {
    const port = ntpRange(caps, "ptp_port");
    if (d.ptp && port && !inRange(d.ptpPort, port)) {
      return { key: "range", field: "ptpPort", values: port };
    }
    const users = original.servers.filter((server) => server.ptp).map((server) => server.name);
    if (original.ptp && !d.ptp && users.length > 0) return { key: "ptpInUse", servers: users };
  }
  return null;
}

/**
 * The ops that turn the stored global settings into `draft`. Fields this
 * device lacks are never emitted. Turning PTP off deletes `ptp` (its port
 * goes with it); an empty timestamp list deletes `timestamp` whenever the
 * node exists, including the bare node a last interface delete leaves.
 */
export function ntpSettingsOps(original: NTPConfig, draft: NTPSettingsDraft, caps: Caps): BatchOperation[] {
  const d = normalizeSettings(draft);
  const f: Features = caps.features;
  const ops: BatchOperation[] = [];

  multi(
    ops,
    "set_listen_address",
    "delete_listen_address",
    "delete_all_listen_addresses",
    original.listen_addresses,
    d.listenAddresses,
  );
  multi(
    ops,
    "set_allow_client",
    "delete_allow_client",
    "delete_all_allow_clients",
    original.allow_clients,
    d.allowClients,
  );
  leaf(ops, "set_interface", "delete_interface", original.interface, d.interface);
  leaf(ops, "set_leap_second", "delete_leap_second", original.leap_second, d.leapSecond);
  leaf(ops, "set_vrf", "delete_vrf", original.vrf, d.vrf);

  if (ntpRange(caps, "local_stratum")) {
    leaf(ops, "set_local_stratum", "delete_local_stratum", original.local_stratum, d.localStratum);
  }

  if (f.ptp.supported) {
    if (!d.ptp) {
      if (original.ptp) ops.push({ op: "delete_ptp" });
    } else {
      if (!original.ptp) ops.push({ op: "set_ptp" });
      if (ntpRange(caps, "ptp_port")) {
        leaf(ops, "set_ptp_port", "delete_ptp_port", original.ptp ? original.ptp_port : null, d.ptpPort);
      }
    }
  }

  if (f.source_address.supported) {
    multi(
      ops,
      "set_source_address",
      "delete_source_address",
      "delete_all_source_addresses",
      original.source_addresses,
      d.sourceAddresses,
    );
  }
  if (f.source_interface.supported) {
    leaf(ops, "set_source_interface", "delete_source_interface", original.source_interface, d.sourceInterface);
  }

  if (f.timestamp.supported) {
    const stored = new Map(original.timestamp_interfaces.map((row) => [row.interface, text(row.receive_filter)]));
    const wanted = new Map(d.timestampInterfaces.map((row) => [row.interface, row.receiveFilter]));
    if (wanted.size === 0) {
      if (stored.size > 0 || original.timestamp) ops.push({ op: "delete_timestamp" });
    } else {
      for (const iface of stored.keys()) {
        if (!wanted.has(iface)) ops.push({ op: "delete_timestamp_interface", value: iface });
      }
      for (const [iface, filter] of wanted) {
        const before = stored.get(iface);
        if (before === undefined) {
          ops.push({ op: "set_timestamp_interface", value: iface });
          if (filter) ops.push({ op: "set_timestamp_interface_receive_filter", value: `${iface},${filter}` });
        } else if (filter !== before) {
          ops.push(
            filter
              ? { op: "set_timestamp_interface_receive_filter", value: `${iface},${filter}` }
              : { op: "delete_timestamp_interface_receive_filter", value: iface },
          );
        }
      }
    }
  }
  return ops;
}

// ============================================================================
// Servers
// ============================================================================

/** The server modal's raw field values. */
export interface NTPServerDraft {
  name: string;
  interleave: boolean;
  noselect: boolean;
  nts: boolean;
  pool: boolean;
  prefer: boolean;
  ptp: boolean;
}

export function serverDraftFromConfig(server: NTPServer | null): NTPServerDraft {
  return {
    name: server?.name ?? "",
    interleave: server?.interleave ?? false,
    noselect: server?.noselect ?? false,
    nts: server?.nts ?? false,
    pool: server?.pool ?? false,
    prefer: server?.prefer ?? false,
    ptp: server?.ptp ?? false,
  };
}

/** The one normalizer the save check and the emit both read. */
export function normalizeServer(draft: NTPServerDraft): NTPServerDraft {
  return { ...draft, name: text(draft.name) };
}

type ServerFeatures = Pick<Features, "server_interleave" | "server_ptp">;

/** Each server flag with its ops; `feature` names the capability a version-only flag needs. */
const SERVER_FLAGS: {
  field: "interleave" | "noselect" | "nts" | "pool" | "prefer" | "ptp";
  setOp: string;
  deleteOp: string;
  feature?: keyof ServerFeatures;
}[] = [
  { field: "interleave", setOp: "set_server_interleave", deleteOp: "delete_server_interleave", feature: "server_interleave" },
  { field: "noselect", setOp: "set_server_noselect", deleteOp: "delete_server_noselect" },
  { field: "nts", setOp: "set_server_nts", deleteOp: "delete_server_nts" },
  { field: "pool", setOp: "set_server_pool", deleteOp: "delete_server_pool" },
  { field: "prefer", setOp: "set_server_prefer", deleteOp: "delete_server_prefer" },
  { field: "ptp", setOp: "set_server_ptp", deleteOp: "delete_server_ptp", feature: "server_ptp" },
];

export type NTPServerProblem =
  | { key: "nameRequired" }
  | { key: "nameInvalid"; values: { name: string } }
  | { key: "nameExists"; values: { name: string } }
  | { key: "ptpDisabled" };

/**
 * Blocks a server save the lab would reject: a name that is not an IP address
 * or FQDN, a name already configured, and `ptp` while the service has no `ptp`.
 */
export function ntpServerProblem(
  original: NTPServer | null,
  draft: NTPServerDraft,
  config: Pick<NTPConfig, "servers" | "ptp">,
  features: ServerFeatures,
): NTPServerProblem | null {
  const d = normalizeServer(draft);
  if (!original) {
    if (!d.name) return { key: "nameRequired" };
    if (!isIPAddressOrFqdn(d.name)) return { key: "nameInvalid", values: { name: d.name } };
    const key = canonicalPrefix(d.name);
    if (config.servers.some((server) => canonicalPrefix(server.name) === key)) {
      return { key: "nameExists", values: { name: d.name } };
    }
  }
  if (features.server_ptp.supported && d.ptp && !(original?.ptp ?? false) && !config.ptp) {
    return { key: "ptpDisabled" };
  }
  return null;
}

/** The ops that turn `original` (null for a create) into `draft`; an edit keeps the stored name. */
export function ntpServerOps(
  original: NTPServer | null,
  draft: NTPServerDraft,
  features: ServerFeatures,
): BatchOperation[] {
  const d = normalizeServer(draft);
  const name = original?.name ?? d.name;
  const before = serverDraftFromConfig(original);
  const ops: BatchOperation[] = [];
  if (!original) ops.push({ op: "set_server", value: name });
  for (const { field, setOp, deleteOp, feature } of SERVER_FLAGS) {
    if (feature && !features[feature].supported) continue;
    flag(ops, setOp, deleteOp, before[field], d[field], name);
  }
  return ops;
}

/** `delete service ntp server <name>`. */
export function ntpDeleteServerOps(name: string): BatchOperation[] {
  return [{ op: "delete_server", value: name }];
}

/** `delete service ntp`. */
export function ntpDeleteServiceOps(): BatchOperation[] {
  return [{ op: "delete_ntp" }];
}
