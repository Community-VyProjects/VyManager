/**
 * Suricata config model, save checks, and batch ops.
 *
 * VyOS only exposes interfaces, named address/port groups, and EVE logging.
 * Group names become Suricata variables (home-net -> $HOME_NET). The generated
 * capture config references $GENEVE_PORTS, $VXLAN_PORTS, and $TEREDO_PORTS, so
 * a setup that omits them will not start. Downloaded rules expect $HOME_NET
 * and $EXTERNAL_NET. This module keeps those facts out of the components.
 */

import { isIPv4Address } from "../validators/ipv4-address";
import { isIPv4Prefix } from "../validators/ipv4-prefix";

export interface SuricataMember {
  value: string;
  exclude: boolean;
}

export interface SuricataGroup {
  name: string;
  members: SuricataMember[];
  groups: SuricataMember[];
}

export interface SuricataLog {
  enabled: boolean;
  filename: string | null;
  filetype: string | null;
  types: string[];
  types_set: boolean;
}

export interface SuricataConfig {
  configured: boolean;
  interfaces: string[];
  address_groups: SuricataGroup[];
  port_groups: SuricataGroup[];
  log: SuricataLog;
}

export interface SuricataOp {
  op: string;
  value?: string;
}

/** The `log eve filetype` and `log eve type` values the device takes, from capabilities. */
export interface EveValues {
  filetypes: string[];
  types: string[];
}

/** Message keys under `suricata.issues`. */
export type SuricataIssueKey =
  | "noInterface"
  | "badInterface"
  | "noAddressGroup"
  | "noPortGroup"
  | "addressGroupNameInvalid"
  | "portGroupNameInvalid"
  | "addressGroupListedTwice"
  | "portGroupListedTwice"
  | "badAddress"
  | "badPort"
  | "badGroupRef"
  | "emptyGroup"
  | "groupCycle"
  | "missingGroupRef"
  | "noHomeNet"
  | "noExternalNet"
  | "missingCapturePorts"
  | "badFiletype"
  | "badFilename"
  | "badLogType"
  | "noLogType";

export interface SuricataIssue {
  level: "block" | "warn";
  key: SuricataIssueKey;
  values?: Record<string, string>;
}

/** Warnings the "add the missing standard groups" button fixes. */
export const STANDARD_GROUP_ISSUES: readonly SuricataIssueKey[] = [
  "noHomeNet",
  "noExternalNet",
  "missingCapturePorts",
];

export const REQUIRED_PORT_GROUPS = ["geneve-ports", "vxlan-ports", "teredo-ports"] as const;

// The interface leaf passes when either its node.def regex or interface-exists
// passes, so any existing interface (QinQ, host names) is accepted. Only a
// shape that cannot reach the CLI as one word is refused, as the mapper does:
// printable ASCII without a comma or a quote.
const INTERFACE_NAME = /^(?:(?![,'"])[\x21-\x7e])+$/;

const GROUP_NAME = /^[a-z0-9-]+$/;
// Lab port-range validator: a range is 1-5 digits on each side; any other
// non-numeric value is an /etc/services name.
const PORT_RANGE = /^[0-9]{1,5}-[0-9]{1,5}$/;
const SERVICE_NAME = /^(?=[a-z0-9-]*[a-z])[a-z0-9][a-z0-9-]*$/;
// Control characters and line separators the mapper refuses in a log file name.
const LOG_FILENAME_CONTROL = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/;

function portNumber(text: string): number | null {
  // The device takes leading zeros (080 is port 80).
  if (!/^[0-9]+$/.test(text)) return null;
  const number = Number(text);
  return number >= 1 && number <= 65535 ? number : null;
}

function member(value: string, exclude = false): SuricataMember {
  return { value, exclude };
}

function group(
  name: string,
  members: SuricataMember[] = [],
  groups: SuricataMember[] = [],
): SuricataGroup {
  return { name, members, groups };
}

const HOME = group("home-net", [
  member("10.0.0.0/8"),
  member("172.16.0.0/12"),
  member("192.168.0.0/16"),
]);

function refHome(exclude = false): SuricataMember[] {
  return [member("home-net", exclude)];
}

const STANDARD_ADDRESS_GROUPS: SuricataGroup[] = [
  HOME,
  group("external-net", [], refHome(true)),
  group("http-servers", [], refHome()),
  group("smtp-servers", [], refHome()),
  group("sql-servers", [], refHome()),
  group("dns-servers", [], refHome()),
  group("telnet-servers", [], refHome()),
  group("aim-servers", [], [member("external-net")]),
  group("dc-servers", [], refHome()),
  group("dnp3-server", [], refHome()),
  group("dnp3-client", [], refHome()),
  group("modbus-client", [], refHome()),
  group("modbus-server", [], refHome()),
  group("enip-client", [], refHome()),
  group("enip-server", [], refHome()),
];

const STANDARD_PORT_GROUPS: SuricataGroup[] = [
  group("http-ports", [member("80")]),
  group("shellcode-ports", [member("80", true)]),
  group("oracle-ports", [member("1521")]),
  group("ssh-ports", [member("22")]),
  group("dnp3-ports", [member("20000")]),
  group("modbus-ports", [member("502")]),
  group("file-data-ports", [member("110"), member("143")], [member("http-ports")]),
  group("ftp-ports", [member("21")]),
  group("geneve-ports", [member("6081")]),
  group("vxlan-ports", [member("4789")]),
  group("teredo-ports", [member("3544")]),
];

export function emptyConfig(): SuricataConfig {
  return {
    configured: false,
    interfaces: [],
    address_groups: [],
    port_groups: [],
    log: { enabled: false, filename: null, filetype: null, types: [], types_set: false },
  };
}

export function cloneConfig(config: SuricataConfig): SuricataConfig {
  return structuredClone(config);
}

export function variableName(groupName: string): string {
  return groupName.replace(/-/g, "_").toUpperCase();
}

export function slugGroupName(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-")
    .replace(/[^a-z0-9-]+/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function isSuricataInterfaceName(name: string): boolean {
  return INTERFACE_NAME.test(name);
}

export function isGroupName(name: string): boolean {
  return GROUP_NAME.test(name);
}

export function isAddress(value: string): boolean {
  if (!value || value.includes(",") || value.includes("%") || /\s/.test(value)) return false;
  if (value.includes(":")) return isIPv6(value);
  return value.includes("/") ? isIPv4Prefix(value) : isIPv4Address(value);
}

/** A port, a start-end range, or an /etc/services name, as the lab port-range validator takes. */
export function isPort(value: string): boolean {
  if (PORT_RANGE.test(value)) {
    const [startText, endText] = value.split("-");
    const start = portNumber(startText);
    const end = portNumber(endText);
    return start !== null && end !== null && start <= end;
  }
  if (/^[0-9]+$/.test(value)) return portNumber(value) !== null;
  return SERVICE_NAME.test(value);
}

function isIPv6(value: string): boolean {
  const [addr, prefix, extra] = value.split("/");
  if (extra !== undefined || !addr || !addr.includes(":")) return false;
  const ip = ipv6ToBigInt(addr);
  if (ip === null) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix) || (prefix.length > 1 && prefix.startsWith("0"))) return false;
  const bits = Number(prefix);
  if (bits > 128) return false;
  const hostBits = 128 - bits;
  if (hostBits === 0) return true;
  const hostMask = (BigInt(1) << BigInt(hostBits)) - BigInt(1);
  return (ip & hostMask) === BigInt(0);
}

function ipv6ToBigInt(addr: string): bigint | null {
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 ? (halves[1] ? halves[1].split(":") : []) : [];
  if (halves.length === 1 && head.length !== 8) return null;
  if (halves.length === 2 && head.length + tail.length > 7) return null;
  const groups = halves.length === 1
    ? head
    : [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  let value = BigInt(0);
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    value = (value << BigInt(16)) + BigInt(Number.parseInt(group, 16));
  }
  return value;
}

export function memberToken(item: SuricataMember): string {
  return item.exclude ? `!${item.value}` : item.value;
}

export function previewValue(item: SuricataMember, nested: boolean): string {
  if (!nested) return memberToken(item);
  const variable = `$${variableName(item.value)}`;
  return item.exclude ? `!${variable}` : variable;
}

export function groupPreview(item: SuricataGroup): string {
  const parts = [
    ...item.members.map((member) => previewValue(member, false)),
    ...item.groups.map((member) => previewValue(member, true)),
  ];
  return `$${variableName(item.name)} = [${parts.join(", ")}]`;
}

function byName(groups: SuricataGroup[]): Map<string, SuricataGroup> {
  return new Map(groups.map((group) => [group.name, group]));
}

/** The name of a group that refers to itself through other groups, else null. */
export function findCycle(groups: SuricataGroup[]): string | null {
  const source = byName(groups);
  const permanent = new Set<string>();
  const temporary = new Set<string>();

  function visit(name: string): string | null {
    if (permanent.has(name)) return null;
    if (temporary.has(name)) return name;
    temporary.add(name);
    for (const ref of source.get(name)?.groups ?? []) {
      if (!source.has(ref.value)) continue;
      const cycle = visit(ref.value);
      if (cycle) return cycle;
    }
    temporary.delete(name);
    permanent.add(name);
    return null;
  }

  for (const name of source.keys()) {
    const cycle = visit(name);
    if (cycle) return cycle;
  }
  return null;
}

export function referrers(groups: SuricataGroup[], name: string): string[] {
  return groups
    .filter((group) => group.name !== name && group.groups.some((ref) => ref.value === name))
    .map((group) => group.name);
}

function missingRefs(groups: SuricataGroup[]): string[] {
  const names = new Set(groups.map((group) => group.name));
  const missing = new Set<string>();
  for (const group of groups) {
    for (const ref of group.groups) {
      if (!names.has(ref.value)) missing.add(ref.value);
    }
  }
  return [...missing];
}

export function reviewConfig(config: SuricataConfig, eve: EveValues): SuricataIssue[] {
  const issues: SuricataIssue[] = [];
  const block = (key: SuricataIssueKey, values?: Record<string, string>) =>
    issues.push({ level: "block", key, values });
  const warn = (key: SuricataIssueKey, values?: Record<string, string>) =>
    issues.push({ level: "warn", key, values });

  if (config.interfaces.length === 0) block("noInterface");
  for (const name of config.interfaces) {
    if (!isSuricataInterfaceName(name)) block("badInterface", { name });
  }
  if (config.address_groups.length === 0) block("noAddressGroup");
  if (config.port_groups.length === 0) block("noPortGroup");

  for (const kind of ["address", "port"] as const) {
    const groups = kind === "address" ? config.address_groups : config.port_groups;
    const seen = new Set<string>();
    for (const group of groups) {
      if (!isGroupName(group.name)) {
        block(kind === "address" ? "addressGroupNameInvalid" : "portGroupNameInvalid", { name: group.name });
      }
      if (seen.has(group.name)) {
        block(kind === "address" ? "addressGroupListedTwice" : "portGroupListedTwice", { name: group.name });
      }
      seen.add(group.name);
      const check = kind === "address" ? isAddress : isPort;
      for (const item of group.members) {
        if (!check(item.value)) {
          block(kind === "address" ? "badAddress" : "badPort", { group: group.name, value: item.value });
        }
      }
      for (const ref of group.groups) {
        if (!isGroupName(ref.value)) block("badGroupRef", { group: group.name, value: ref.value });
      }
      if (group.members.length === 0 && group.groups.length === 0) {
        warn("emptyGroup", { name: group.name, variable: `$${variableName(group.name)}` });
      }
    }
    const cycle = findCycle(groups);
    if (cycle) block("groupCycle", { name: cycle });
    for (const name of missingRefs(groups)) block("missingGroupRef", { name });
  }

  if (!config.address_groups.some((group) => group.name === "home-net")) warn("noHomeNet");
  if (!config.address_groups.some((group) => group.name === "external-net")) warn("noExternalNet");
  const missingPorts = REQUIRED_PORT_GROUPS.filter(
    (name) => !config.port_groups.some((group) => group.name === name),
  );
  if (missingPorts.length > 0) {
    warn("missingCapturePorts", {
      variables: missingPorts.map((name) => `$${variableName(name)}`).join(", "),
    });
  }

  if (config.log.enabled) {
    const filetype = logFiletype(config.log);
    if (filetype && !eve.filetypes.includes(filetype)) block("badFiletype");
    const filename = logFilename(config.log);
    if (filename && (filename.includes(",") || LOG_FILENAME_CONTROL.test(filename))) block("badFilename");
    const selected = effectiveTypes(config.log);
    for (const eventType of selected) {
      if (!eve.types.includes(eventType)) block("badLogType", { type: eventType });
    }
    if (selected.length === 0) block("noLogType");
  }

  return issues;
}

export function blockers(config: SuricataConfig, eve: EveValues): SuricataIssue[] {
  return reviewConfig(config, eve).filter((issue) => issue.level === "block");
}

/** The file name the check and the emit read: trimmed; blank is the device default (eve.json). */
function logFilename(log: SuricataLog): string | null {
  return log.filename?.trim() || null;
}

/** The destination the check and the emit read; blank is the device default (regular). */
function logFiletype(log: SuricataLog): string | null {
  return log.filetype || null;
}

function effectiveTypes(log: SuricataLog): string[] {
  if (!log.enabled) return [];
  // The device logs alerts when no type is set.
  if (!log.types_set && log.types.length === 0) return ["alert"];
  return [...log.types];
}

export function displayedLogTypes(log: SuricataLog): string[] {
  return effectiveTypes(log);
}

export function withLogTypes(log: SuricataLog, types: string[]): SuricataLog {
  return { ...log, types: [...types], types_set: true };
}

function tokenSet(items: SuricataMember[]): Set<string> {
  return new Set(items.map(memberToken));
}

function diffTokens(
  ops: SuricataOp[],
  setOp: string,
  deleteOp: string,
  name: string,
  before: SuricataMember[],
  after: SuricataMember[],
) {
  const oldTokens = tokenSet(before);
  const nextTokens = tokenSet(after);
  for (const token of oldTokens) {
    if (!nextTokens.has(token)) ops.push({ op: deleteOp, value: `${name},${token}` });
  }
  for (const token of nextTokens) {
    if (!oldTokens.has(token)) ops.push({ op: setOp, value: `${name},${token}` });
  }
}

function diffGroups(
  ops: SuricataOp[],
  kind: "address" | "port",
  before: SuricataGroup[],
  after: SuricataGroup[],
) {
  const setGroup = kind === "address" ? "set_address_group" : "set_port_group";
  const deleteGroup = kind === "address" ? "delete_address_group" : "delete_port_group";
  const setMember = kind === "address" ? "set_address" : "set_port";
  const deleteMember = kind === "address" ? "delete_address" : "delete_port";
  const setRef = kind === "address" ? "set_address_group_ref" : "set_port_group_ref";
  const deleteRef = kind === "address" ? "delete_address_group_ref" : "delete_port_group_ref";
  const oldGroups = byName(before);
  const nextGroups = byName(after);

  for (const name of oldGroups.keys()) {
    if (!nextGroups.has(name)) ops.push({ op: deleteGroup, value: name });
  }
  for (const [name, next] of nextGroups) {
    const previous = oldGroups.get(name);
    if (!previous) {
      if (next.members.length === 0 && next.groups.length === 0) {
        ops.push({ op: setGroup, value: name });
        continue;
      }
      diffTokens(ops, setMember, deleteMember, name, [], next.members);
      diffTokens(ops, setRef, deleteRef, name, [], next.groups);
      continue;
    }
    diffTokens(ops, setMember, deleteMember, name, previous.members, next.members);
    diffTokens(ops, setRef, deleteRef, name, previous.groups, next.groups);
  }
}

/** A single-value leaf: set a new value, delete when cleared, nothing when unchanged. */
function leaf(
  ops: SuricataOp[],
  setOp: string,
  deleteOp: string,
  before: string | null,
  after: string | null,
) {
  if (after && after !== before) ops.push({ op: setOp, value: after });
  else if (!after && before) ops.push({ op: deleteOp });
}

function diffLog(ops: SuricataOp[], before: SuricataLog, after: SuricataLog) {
  if (!after.enabled) {
    if (before.enabled) ops.push({ op: "delete_log" });
    return;
  }
  const stored = before.enabled ? before : emptyConfig().log;
  leaf(ops, "set_log_eve_filename", "delete_log_eve_filename", logFilename(stored), logFilename(after));
  leaf(ops, "set_log_eve_filetype", "delete_log_eve_filetype", logFiletype(stored), logFiletype(after));

  const nextTypes = effectiveTypes(after);
  // An unset type list already logs alerts; alert alone keeps it unset.
  if (before.enabled && !before.types_set && nextTypes.length === 1 && nextTypes[0] === "alert") return;
  const oldTypes = new Set(stored.types_set ? stored.types : []);
  const nextSet = new Set(nextTypes);
  for (const eventType of oldTypes) {
    if (!nextSet.has(eventType)) ops.push({ op: "delete_log_eve_type", value: eventType });
  }
  for (const eventType of nextSet) {
    if (!oldTypes.has(eventType)) ops.push({ op: "set_log_eve_type", value: eventType });
  }
}

export function buildOps(original: SuricataConfig, updated: SuricataConfig): SuricataOp[] {
  const ops: SuricataOp[] = [];
  const oldIfaces = new Set(original.interfaces);
  const nextIfaces = new Set(updated.interfaces);
  for (const name of oldIfaces) {
    if (!nextIfaces.has(name)) ops.push({ op: "delete_interface", value: name });
  }
  for (const name of nextIfaces) {
    if (!oldIfaces.has(name)) ops.push({ op: "set_interface", value: name });
  }
  diffGroups(ops, "address", original.address_groups, updated.address_groups);
  diffGroups(ops, "port", original.port_groups, updated.port_groups);
  diffLog(ops, original.log, updated.log);
  return ops;
}

export function configsEqual(left: SuricataConfig, right: SuricataConfig): boolean {
  return JSON.stringify(normalizeForCompare(left)) === JSON.stringify(normalizeForCompare(right));
}

function normalizeForCompare(config: SuricataConfig): SuricataConfig {
  const sortGroups = (groups: SuricataGroup[]) =>
    [...groups]
      .map((group) => ({
        ...group,
        members: [...group.members].sort((a, b) => memberToken(a).localeCompare(memberToken(b))),
        groups: [...group.groups].sort((a, b) => memberToken(a).localeCompare(memberToken(b))),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  return {
    configured: config.configured,
    interfaces: [...config.interfaces].sort(),
    address_groups: sortGroups(config.address_groups),
    port_groups: sortGroups(config.port_groups),
    log: comparableLog(config.log),
  };
}

function comparableLog(log: SuricataLog): SuricataLog {
  if (!log.enabled) {
    return { enabled: false, filename: null, filetype: null, types: [], types_set: false };
  }
  return {
    enabled: true,
    filename: logFilename(log),
    filetype: logFiletype(log),
    types: effectiveTypes(log).sort(),
    types_set: true,
  };
}

export function buildSetupConfig(input: {
  interfaces: string[];
  homeNet: string[];
  includeStandardVariables: boolean;
  logAlerts: boolean;
}): SuricataConfig {
  const home = group(
    "home-net",
    input.homeNet.map((value) => member(value)),
  );
  const addressGroups = input.includeStandardVariables
    ? STANDARD_ADDRESS_GROUPS.map((item) => (item.name === "home-net" ? home : structuredClone(item)))
    : [home, group("external-net", [], refHome(true))];
  const portGroups = input.includeStandardVariables
    ? STANDARD_PORT_GROUPS.map((item) => structuredClone(item))
    : STANDARD_PORT_GROUPS.filter((item) =>
        REQUIRED_PORT_GROUPS.includes(item.name as (typeof REQUIRED_PORT_GROUPS)[number]),
      ).map((item) => structuredClone(item));
  return {
    configured: true,
    interfaces: [...input.interfaces],
    address_groups: addressGroups,
    port_groups: portGroups,
    // File name and destination stay unset: the device defaults are eve.json and regular.
    log: input.logAlerts
      ? { enabled: true, filename: null, filetype: null, types: ["alert"], types_set: true }
      : { enabled: false, filename: null, filetype: null, types: [], types_set: false },
  };
}

export function mergeMissingStandardGroups(config: SuricataConfig): SuricataConfig {
  const next = cloneConfig(config);
  const addressNames = new Set(next.address_groups.map((group) => group.name));
  const portNames = new Set(next.port_groups.map((group) => group.name));
  for (const group of STANDARD_ADDRESS_GROUPS) {
    if (!addressNames.has(group.name)) next.address_groups.push(structuredClone(group));
  }
  for (const group of STANDARD_PORT_GROUPS) {
    if (!portNames.has(group.name)) next.port_groups.push(structuredClone(group));
  }
  return next;
}

export function setLoggingEnabled(config: SuricataConfig, enabled: boolean): SuricataConfig {
  return { ...config, log: { ...config.log, enabled } };
}
