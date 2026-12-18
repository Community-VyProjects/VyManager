import type {
  BatchOperation,
  DNSDynamicCapabilities,
  DNSDynamicConfig,
  DNSDynamicGlobalSettings,
  DynamicNameEntry,
  NumericRange,
} from "./dns-dynamic";
import { inRange, parseWhole } from "../validators/number-range";
import { isFqdn, isIPAddressOrFqdn } from "../validators/ip-address";
import { isIPv4Address } from "../validators/ipv4-address";
import { isIPv6Address } from "../validators/ipv6-address";
import { utf8Length } from "../validators/utf8-length";
import { withPendingValue } from "../multi-value-pending";

/** What GET /config returns for a stored password. Never sent back. */
export const MASKED_SECRET = "***";

/** The protocol that takes a key file instead of a password (lab verify). */
export const NSUPDATE = "nsupdate";

/** `ip-version` when unset (the lab default; not written to the config). */
export const IP_VERSION_DEFAULT = "ipv4";

/** `name <tag>` regex on both labs. */
const NAME_PATTERN = /^[-_a-zA-Z0-9]+$/;

/** `username` is `[[:ascii:]]{1,128}` on both labs. */
export const USERNAME_MAX_LENGTH = 128;

/** `[[:ascii:]]`: the lab regex for `username` and `password`. */
const ASCII_PATTERN = /^[\x00-\x7F]*$/;

/** `host-name` regex on both labs, matched whole: a host-name, or `@`/`*` and an optional suffix. */
const HOSTNAME_PATTERN = /^(?:[A-Za-z0-9][-.A-Za-z0-9]*[A-Za-z0-9]|[@*][-.A-Za-z0-9]*)$/;

/** `description` is `.{0,255}` on both labs, which counts UTF-8 bytes. */
export const DESCRIPTION_MAX_BYTES = 255;

/**
 * `http://` or `https://` in any case, optional non-empty user info, a host (bracketed IPv6, or
 * text up to `:`, `/`, `?`, `#`), an optional port, then an optional path that starts with `/`
 * (the lab refuses a query or fragment straight after the host).
 */
const WEB_URL = /^https?:\/\/(?:[^@/?#[\]]+@)?(\[[^\]]*\]|[^:/?#[\]@]+)(?::(\d{1,5}))?(?:\/.*)?$/i;

/** One host name label as the lab's URL check takes it: letters and digits, single `-` or `_` between them. */
const HOST_LABEL = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/;

/** A bracketed host: an IPv6 address, also with an IPv4 tail (`::ffff:192.0.2.1`). */
function isBracketedIPv6(host: string): boolean {
  const tail = host.lastIndexOf(":");
  if (host.includes(".")) {
    return isIPv4Address(host.slice(tail + 1)) && isIPv6Address(`${host.slice(0, tail + 1)}0:0`);
  }
  return isIPv6Address(host);
}

/**
 * `key`: the lab runs `file-path --strict --parent-dir /config/auth`, so the path names a file under
 * /config/auth. The client cannot see whether the file exists; the device refuses a missing one.
 */
function isAuthKeyPath(value: string): boolean {
  if (!value.startsWith("/config/auth/") || value.endsWith("/")) return false;
  return !value.split("/").includes("..");
}

/**
 * `address web url`, as the lab's compiled `url --scheme http --scheme https` validator takes it
 * (each rule probed on 1.4 and 1.5): `new URL` alone also takes `http:x.example`, `http://-x/`,
 * `http://x.example?q` and port 0, which the lab refuses.
 */
function isWebUrl(value: string): boolean {
  const m = WEB_URL.exec(value);
  if (!m) return false;
  const [, host, port] = m;
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) return false;
  if (host.startsWith("[")) return isBracketedIPv6(host.slice(1, -1));
  if (/^\d+(?:\.\d+){3}$/.test(host)) return isIPv4Address(host);
  return host.split(".").every((label) => HOST_LABEL.test(label));
}

export type AddressSource = "interface" | "web";

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function orNull(value: string): string | null {
  return value === "" ? null : value;
}

// ---------------------------------------------------------------------------
// Drafts (the modals' raw field values) and the one normalizer each
// ---------------------------------------------------------------------------

export interface DNSDynamicGlobalDraft {
  interval: string;
  vrf: string;
}

export function dnsDynamicGlobalDraft(config: DNSDynamicConfig): DNSDynamicGlobalDraft {
  return {
    interval: config.interval !== null ? String(config.interval) : "",
    vrf: config.vrf ?? "",
  };
}

export function normalizeGlobalDraft(draft: DNSDynamicGlobalDraft): DNSDynamicGlobalSettings {
  return { interval: parseWhole(draft.interval), vrf: orNull(text(draft.vrf)) };
}

export interface DNSDynamicEntryDraft {
  name: string;
  protocol: string;
  server: string;
  username: string;
  /** The mask when a password is stored and untouched. */
  password: string;
  hostnames: string[];
  /** "" is unset (the lab default). */
  ipVersion: string;
  addressSource: AddressSource;
  addressInterface: string;
  webUrl: string;
  webSkip: string;
  description: string;
  ttl: string;
  key: string;
  expiryTime: string;
  waitTime: string;
  zone: string;
}

function numberText(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

export function dnsDynamicEntryDraft(entry: DynamicNameEntry | null): DNSDynamicEntryDraft {
  const address = entry?.address;
  // A bare `address web` (no url) is web. Both sources at once fails the lab verify; web wins.
  const web = !!address?.web;
  return {
    name: entry?.name ?? "",
    protocol: entry?.protocol ?? "",
    server: entry?.server ?? "",
    username: entry?.username ?? "",
    password: entry?.password ? MASKED_SECRET : "",
    hostnames: [...(entry?.hostnames ?? [])],
    ipVersion: entry?.ip_version ?? "",
    addressSource: web ? "web" : "interface",
    addressInterface: address?.interface ?? "",
    webUrl: address?.web_url ?? "",
    webSkip: address?.web_skip ?? "",
    description: entry?.description ?? "",
    ttl: numberText(entry?.ttl),
    key: entry?.key ?? "",
    expiryTime: numberText(entry?.expiry_time),
    waitTime: numberText(entry?.wait_time),
    zone: entry?.zone ?? "",
  };
}

/**
 * What the save check and the emit both read: trimmed non-secret fields with
 * blanks as unset, host-names trimmed and de-duplicated, whole numbers (blank
 * is unset, anything else that is not digits is NaN), only the chosen address
 * source (web with no URL is a bare `address web`), and no password under nsupdate (the lab rejects it there). The
 * password is not trimmed; a blank one is unset and the mask means "keep".
 */
export function normalizeEntryDraft(draft: DNSDynamicEntryDraft): DynamicNameEntry {
  const protocol = orNull(text(draft.protocol));
  const web = draft.addressSource === "web";
  const password = protocol === NSUPDATE || text(draft.password) === "" ? null : draft.password;
  return {
    name: text(draft.name),
    protocol,
    server: orNull(text(draft.server)),
    username: orNull(text(draft.username)),
    password,
    hostnames: [...new Set(draft.hostnames.map(text).filter(Boolean))],
    ip_version: orNull(text(draft.ipVersion)),
    address: {
      interface: web ? null : orNull(text(draft.addressInterface)),
      web,
      web_url: web ? orNull(text(draft.webUrl)) : null,
      web_skip: web ? orNull(text(draft.webSkip)) : null,
    },
    description: orNull(text(draft.description)),
    ttl: parseWhole(draft.ttl),
    key: orNull(text(draft.key)),
    expiry_time: parseWhole(draft.expiryTime),
    wait_time: parseWhole(draft.waitTime),
    zone: orNull(text(draft.zone)),
  };
}

// ---------------------------------------------------------------------------
// Save checks
// ---------------------------------------------------------------------------

export type DNSDynamicGlobalProblem = { key: "intervalRange"; values: NumericRange };

export function dnsDynamicGlobalProblem(
  draft: DNSDynamicGlobalDraft,
  capabilities: Pick<DNSDynamicCapabilities, "ranges">,
): DNSDynamicGlobalProblem | null {
  const { min, max } = capabilities.ranges.interval;
  if (!inRange(draft.interval, { min, max })) return { key: "intervalRange", values: { min, max } };
  return null;
}

type NoValues = Record<string, never>;

export type DNSDynamicEntryProblem =
  | { key: "nameRequired"; values: NoValues }
  | { key: "nameInvalid"; values: { value: string } }
  | { key: "nameExists"; values: { name: string } }
  | { key: "protocolRequired"; values: NoValues }
  | { key: "hostnameRequired"; values: NoValues }
  | { key: "hostnameInvalid"; values: { value: string } }
  | { key: "addressRequired"; values: NoValues }
  | { key: "skipNeedsUrl"; values: NoValues }
  | { key: "webUrlInvalid"; values: { value: string } }
  | { key: "usernameNotAscii"; values: { value: string } }
  | { key: "usernameTooLong"; values: { max: number } }
  | { key: "passwordRequired"; values: NoValues }
  | { key: "passwordMasked"; values: NoValues }
  | { key: "passwordNotAscii"; values: NoValues }
  | { key: "passwordTooLong"; values: { max: number } }
  | { key: "serverRequired"; values: NoValues }
  | { key: "serverInvalid"; values: { value: string } }
  | { key: "keyRequired"; values: NoValues }
  | { key: "keyInvalid"; values: { value: string } }
  | { key: "zoneInvalid"; values: { value: string } }
  | { key: "descriptionTooLong"; values: { max: number } }
  | { key: "ttlRange"; values: NumericRange }
  | { key: "expiryTimeRange"; values: NumericRange }
  | { key: "waitTimeRange"; values: NumericRange }
  | { key: "expiryBeforeWait"; values: NoValues };

/**
 * The first reason the lab would reject this entry, or null. An untouched
 * edit (or an Add with nothing typed) sends nothing and is never blocked.
 * `existingNames` are the configured entries (for Add). `unchecked` is a
 * host-name still being typed: it counts as present but its own validity is
 * not checked (see `dnsDynamicEntryTypedCheck`).
 */
export function dnsDynamicEntryProblem(
  original: DynamicNameEntry | null,
  draft: DNSDynamicEntryDraft,
  existingNames: readonly string[],
  capabilities: Pick<DNSDynamicCapabilities, "ranges" | "values">,
  unchecked = "",
): DNSDynamicEntryProblem | null {
  const updated = normalizeEntryDraft(draft);
  // A blank name emits nothing, so diff the leaves under a stand-in name to tell an empty Add.
  const leaves = dnsDynamicEntrySaveOps(original, { ...updated, name: updated.name || "_" });
  if (leaves.length === 0 && (original !== null || updated.name === "")) return null;

  if (!updated.name) return { key: "nameRequired", values: {} };
  if (!NAME_PATTERN.test(updated.name)) return { key: "nameInvalid", values: { value: updated.name } };
  if (original === null && existingNames.includes(updated.name)) {
    return { key: "nameExists", values: { name: updated.name } };
  }
  if (!updated.protocol) return { key: "protocolRequired", values: {} };
  if (updated.hostnames.length === 0) return { key: "hostnameRequired", values: {} };
  const hostname = updated.hostnames.find((value) => value !== unchecked && !HOSTNAME_PATTERN.test(value));
  if (hostname !== undefined) return { key: "hostnameInvalid", values: { value: hostname } };
  // A web source with no URL is a bare `address web` (ddclient's default lookup).
  if (!updated.address.web && !updated.address.interface) return { key: "addressRequired", values: {} };
  if (updated.address.web_skip && !updated.address.web_url) return { key: "skipNeedsUrl", values: {} };
  if (updated.address.web_url && !isWebUrl(updated.address.web_url)) {
    return { key: "webUrlInvalid", values: { value: updated.address.web_url } };
  }
  if (updated.username !== null) {
    if (!ASCII_PATTERN.test(updated.username)) return { key: "usernameNotAscii", values: { value: updated.username } };
    if (updated.username.length > USERNAME_MAX_LENGTH) {
      return { key: "usernameTooLong", values: { max: USERNAME_MAX_LENGTH } };
    }
  }

  const nsupdate = updated.protocol === NSUPDATE;
  if (!nsupdate) {
    const stored = original?.password === MASKED_SECRET && original.protocol !== NSUPDATE;
    if (updated.password === null) return { key: "passwordRequired", values: {} };
    if (updated.password === MASKED_SECRET && !stored) return { key: "passwordMasked", values: {} };
    const max = capabilities.values.password_max_length;
    if (updated.password !== MASKED_SECRET) {
      if (!ASCII_PATTERN.test(updated.password)) return { key: "passwordNotAscii", values: {} };
      if (updated.password.length > max) return { key: "passwordTooLong", values: { max } };
    }
  } else {
    if (!updated.server) return { key: "serverRequired", values: {} };
    if (!updated.key) return { key: "keyRequired", values: {} };
  }
  if (updated.server && !isIPAddressOrFqdn(updated.server)) return { key: "serverInvalid", values: { value: updated.server } };
  if (updated.key && !isAuthKeyPath(updated.key)) return { key: "keyInvalid", values: { value: updated.key } };
  if (updated.zone && !isFqdn(updated.zone)) return { key: "zoneInvalid", values: { value: updated.zone } };
  if (updated.description && utf8Length(updated.description) > DESCRIPTION_MAX_BYTES) {
    return { key: "descriptionTooLong", values: { max: DESCRIPTION_MAX_BYTES } };
  }

  const { ttl, expiry_time, wait_time } = capabilities.ranges;
  if (!inRange(draft.ttl, ttl)) return { key: "ttlRange", values: { min: ttl.min, max: ttl.max } };
  if (!inRange(draft.expiryTime, expiry_time)) {
    return { key: "expiryTimeRange", values: { min: expiry_time.min, max: expiry_time.max } };
  }
  if (!inRange(draft.waitTime, wait_time)) {
    return { key: "waitTimeRange", values: { min: wait_time.min, max: wait_time.max } };
  }
  if (updated.expiry_time !== null && updated.wait_time !== null && updated.expiry_time < updated.wait_time) {
    return { key: "expiryBeforeWait", values: {} };
  }
  return null;
}

interface DNSDynamicEntryTypedCheck {
  /** The draft with the typed host-name joined, as Save sends it. */
  submitted: DNSDynamicEntryDraft;
  /** What Save refuses. */
  onSave: DNSDynamicEntryProblem | null;
  /** What the dialog shows while editing: an error caused only by unfinished typed text waits for Save. */
  shown: DNSDynamicEntryProblem | null;
}

/** The entry check with the host-name still in the add box (`typed`), which is saved too. */
export function dnsDynamicEntryTypedCheck(
  original: DynamicNameEntry | null,
  draft: DNSDynamicEntryDraft,
  typed: string,
  existingNames: readonly string[],
  capabilities: Pick<DNSDynamicCapabilities, "ranges" | "values">,
): DNSDynamicEntryTypedCheck {
  const submitted: DNSDynamicEntryDraft = { ...draft, hostnames: withPendingValue(draft.hostnames, typed) };
  // Text equal to a host-name already listed adds nothing, so that value is checked as usual.
  const trimmed = typed.trim();
  const unchecked = draft.hostnames.some((value) => text(value) === trimmed) ? "" : trimmed;
  return {
    submitted,
    onSave: dnsDynamicEntryProblem(original, submitted, existingNames, capabilities),
    shown: dnsDynamicEntryProblem(original, submitted, existingNames, capabilities, unchecked),
  };
}

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

/**
 * A single-value leaf: a set replaces the stored value, a cleared leaf is
 * deleted (only when one is stored). `target` is the op's leading argument
 * (the entry name), or null for a global leaf.
 */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  target: string | null,
  before: string | null,
  after: string | null,
): void {
  if (before === after) return;
  if (after !== null) ops.push({ op: setOp, value: target === null ? after : `${target},${after}` });
  else if (target === null) ops.push({ op: deleteOp });
  else ops.push({ op: deleteOp, value: target });
}

/** A `multi:` leaf: removed values deleted one by one (bulk when emptied), added values set. */
function listOps(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  deleteAllOp: string,
  target: string,
  before: readonly string[],
  after: readonly string[],
): void {
  const kept = new Set(after);
  const had = new Set(before);
  if (before.length > 0 && after.length === 0) {
    ops.push({ op: deleteAllOp, value: target });
  } else {
    for (const value of before) if (!kept.has(value)) ops.push({ op: deleteOp, value: `${target},${value}` });
  }
  for (const value of after) if (!had.has(value)) ops.push({ op: setOp, value: `${target},${value}` });
}

function num(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : String(value);
}

type LeafKey =
  | "protocol"
  | "server"
  | "username"
  | "ip_version"
  | "description"
  | "ttl"
  | "key"
  | "expiry_time"
  | "wait_time"
  | "zone";

type Leaves = [LeafKey, (entry: DynamicNameEntry) => string | null][];

/** Builder ops per single-value entry leaf emitted before the address ops, in order. */
const LEAVES_BEFORE_ADDRESS: Leaves = [
  ["protocol", (e) => e.protocol ?? null],
  ["server", (e) => e.server ?? null],
  ["username", (e) => e.username ?? null],
  ["ip_version", (e) => e.ip_version ?? null],
];

/** The single-value entry leaves emitted after the address ops, in order. */
const LEAVES_AFTER_ADDRESS: Leaves = [
  ["description", (e) => e.description ?? null],
  ["ttl", (e) => num(e.ttl)],
  ["key", (e) => e.key ?? null],
  ["expiry_time", (e) => num(e.expiry_time)],
  ["wait_time", (e) => num(e.wait_time)],
  ["zone", (e) => e.zone ?? null],
];

const EMPTY_ENTRY: Omit<DynamicNameEntry, "name"> = {
  protocol: null,
  server: null,
  username: null,
  password: null,
  hostnames: [],
  ip_version: null,
  address: { interface: null, web: false, web_url: null, web_skip: null },
  description: null,
  ttl: null,
  key: null,
  expiry_time: null,
  wait_time: null,
  zone: null,
};

/**
 * `address`: one source at a time (lab verify). Going to web deletes the
 * interface; a new web node is set by its URL (and skip), or bare when there
 * is no URL. Going to interface deletes the whole `address web` node:
 * deleting url and skip leaves an empty node behind and the commit fails with
 * both sources set. Within web, url and skip are leaf diffs; deleting the url
 * leaves a valid bare node.
 */
function addressOps(ops: BatchOperation[], name: string, before: DynamicNameEntry, after: DynamicNameEntry): void {
  const was = before.address;
  const now = after.address;
  if (now.web) {
    if (was.interface) ops.push({ op: "delete_name_address_interface", value: name });
    if (!was.web) {
      if (now.web_url) {
        ops.push({ op: "set_name_address_web_url", value: `${name},${now.web_url}` });
        if (now.web_skip) ops.push({ op: "set_name_address_web_skip", value: `${name},${now.web_skip}` });
      } else {
        ops.push({ op: "set_name_address_web", value: name });
      }
      return;
    }
    leaf(ops, "set_name_address_web_url", "delete_name_address_web_url", name, was.web_url, now.web_url);
    leaf(ops, "set_name_address_web_skip", "delete_name_address_web_skip", name, was.web_skip, now.web_skip);
    return;
  }
  if (was.web) ops.push({ op: "delete_name_address_web", value: name });
  leaf(ops, "set_name_address_interface", "delete_name_address_interface", name, was.interface, now.interface);
}

/**
 * password: the loaded mask unchanged sends nothing, cleared deletes, new
 * text sets. Leaving for nsupdate nulls it in the normalizer, so a stored
 * (masked) password is deleted then.
 */
function passwordOps(ops: BatchOperation[], name: string, before: string | null, after: string | null): void {
  if (after === MASKED_SECRET) return;
  if (after !== null) ops.push({ op: "set_name_password", value: `${name},${after}` });
  else if (before !== null) ops.push({ op: "delete_name_password", value: name });
}

/**
 * Every op that turns the stored entry (null for Add) into the saved one;
 * empty when nothing changed. One batch of leaf diffs: the entry is never
 * deleted and re-set.
 */
export function dnsDynamicEntrySaveOps(original: DynamicNameEntry | null, updated: DynamicNameEntry): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = updated.name;
  if (!name) return ops;
  const before: DynamicNameEntry = original ?? { name, ...EMPTY_ENTRY };
  for (const [key, read] of LEAVES_BEFORE_ADDRESS) {
    leaf(ops, `set_name_${key}`, `delete_name_${key}`, name, read(before), read(updated));
  }
  addressOps(ops, name, before, updated);
  for (const [key, read] of LEAVES_AFTER_ADDRESS) {
    leaf(ops, `set_name_${key}`, `delete_name_${key}`, name, read(before), read(updated));
  }
  passwordOps(ops, name, before.password ?? null, updated.password ?? null);
  listOps(
    ops,
    "set_name_hostname",
    "delete_name_hostname",
    "delete_name_hostnames",
    name,
    before.hostnames,
    updated.hostnames,
  );
  return ops;
}

/** interval and vrf: set when changed, deleted when cleared. */
export function dnsDynamicGlobalSaveOps(original: DNSDynamicConfig, updated: DNSDynamicGlobalSettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_interval", "delete_interval", null, num(original.interval), num(updated.interval));
  leaf(ops, "set_vrf", "delete_vrf", null, original.vrf ?? null, updated.vrf);
  return ops;
}

/** `delete service dns dynamic name <name>`. */
export function dnsDynamicDeleteEntryOps(name: string): BatchOperation[] {
  return [{ op: "delete_name", value: name }];
}

/** `delete service dns dynamic`, bare node included. */
export function dnsDynamicDeleteOps(): BatchOperation[] {
  return [{ op: "delete_dynamic" }];
}
