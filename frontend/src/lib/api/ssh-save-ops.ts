import type { BatchOperation, SSHCapabilities, SSHConfig } from "./ssh";
import { canonicalAddress, canonicalPrefix, isIPAddress, isIPPrefix } from "../validators/ip-address";
import { isIPv6LinkLocal } from "../validators/ipv6-link-local";
import { inRange, wholeOrNull, wholeText, type NumberRange } from "../validators/number-range";

export type SSHRangeField =
  | "port"
  | "client_keepalive_interval"
  | "dynamic_protection_block_time"
  | "dynamic_protection_detect_time"
  | "dynamic_protection_threshold"
  | "rekey_data"
  | "rekey_time";

export type SSHRanges = Record<SSHRangeField, NumberRange>;

const RANGE_FIELDS: SSHRangeField[] = [
  "port",
  "client_keepalive_interval",
  "dynamic_protection_block_time",
  "dynamic_protection_detect_time",
  "dynamic_protection_threshold",
  "rekey_data",
  "rekey_time",
];

/** The value ranges from capabilities, or null when any is missing. */
export function sshRanges(capabilities: Pick<SSHCapabilities, "ranges"> | null | undefined): SSHRanges | null {
  const ranges = capabilities?.ranges;
  if (!ranges) return null;
  const out = {} as SSHRanges;
  for (const field of RANGE_FIELDS) {
    const range = ranges[field];
    if (typeof range?.min !== "number" || typeof range?.max !== "number") return null;
    out[field] = { min: range.min, max: range.max };
  }
  return out;
}

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function list(values: string[]): string[] {
  return values.map(text).filter(Boolean);
}

/** The one normalizer the save check and the emit both read. Ports and the numeric leaves are read as `wholeText`. */
export function normalizeConfig(config: SSHConfig): SSHConfig {
  return {
    ...config,
    ports: list(config.ports).map(wholeText),
    listen_addresses: list(config.listen_addresses),
    vrfs: list(config.vrfs),
    loglevel: text(config.loglevel) || null,
    client_keepalive_interval: wholeOrNull(config.client_keepalive_interval),
    ciphers: list(config.ciphers),
    macs: list(config.macs),
    key_exchanges: list(config.key_exchanges),
    hostkey_algorithms: list(config.hostkey_algorithms),
    pubkey_accepted_algorithms: list(config.pubkey_accepted_algorithms),
    trusted_user_ca: text(config.trusted_user_ca) || null,
    access_control: {
      allow_users: list(config.access_control.allow_users),
      allow_groups: list(config.access_control.allow_groups),
      deny_users: list(config.access_control.deny_users),
      deny_groups: list(config.access_control.deny_groups),
    },
    dynamic_protection: {
      enabled: config.dynamic_protection.enabled,
      allow_from: list(config.dynamic_protection.allow_from),
      block_time: wholeOrNull(config.dynamic_protection.block_time),
      detect_time: wholeOrNull(config.dynamic_protection.detect_time),
      threshold: wholeOrNull(config.dynamic_protection.threshold),
    },
    fido: { ...config.fido },
    rekey: {
      data: wholeOrNull(config.rekey.data),
      time: wholeOrNull(config.rekey.time),
    },
  };
}

// Lab validators.
const USER = /^[-_a-zA-Z0-9.]{1,100}$/;
const GROUP = /^[a-z_][a-z0-9_-]{1,31}[$]?$/;

/** A `listen-address`: `ip-address`, or an `ipv6-link-local` address (optional zone). */
export function isListenAddress(value: string): boolean {
  return isIPAddress(value) || isIPv6LinkLocal(value);
}

/** An `allow-from`: `ip-address` or `ip-prefix` with no host bits. */
export function isAllowFrom(value: string): boolean {
  if (!value.includes("/")) return isIPAddress(value);
  return isIPPrefix(value);
}

type RangeKey =
  | "keepaliveRange"
  | "blockTimeRange"
  | "detectTimeRange"
  | "thresholdRange"
  | "rekeyDataRange"
  | "rekeyTimeRange";

export type SSHProblem =
  | { key: "portInvalid"; values: { port: string; min: number; max: number } }
  | { key: "listenAddressInvalid"; values: { address: string } }
  | { key: "userInvalid"; values: { name: string } }
  | { key: "groupInvalid"; values: { name: string } }
  | { key: "allowFromInvalid"; values: { value: string } }
  | { key: "duplicate"; values: { value: string } }
  | { key: RangeKey; values: NumberRange }
  | { key: "rekeyDataRequired" };

function firstDuplicate(values: string[], canonical: (value: string) => string = (v) => v): string | null {
  const seen = new Set<string>();
  for (const value of values) {
    const key = canonical(value);
    if (seen.has(key)) return value;
    seen.add(key);
  }
  return null;
}

/** Blocks a save the lab validators or verify would reject. */
export function sshProblem(config: SSHConfig, ranges: SSHRanges): SSHProblem | null {
  const c = normalizeConfig(config);
  for (const port of c.ports) {
    if (!inRange(port, ranges.port)) return { key: "portInvalid", values: { port, ...ranges.port } };
  }
  for (const address of c.listen_addresses) {
    if (!isListenAddress(address)) return { key: "listenAddressInvalid", values: { address } };
  }
  const ac = c.access_control;
  for (const name of [...ac.allow_users, ...ac.deny_users]) {
    if (!USER.test(name)) return { key: "userInvalid", values: { name } };
  }
  for (const name of [...ac.allow_groups, ...ac.deny_groups]) {
    if (!GROUP.test(name)) return { key: "groupInvalid", values: { name } };
  }
  const dp = c.dynamic_protection;
  if (dp.enabled) {
    for (const value of dp.allow_from) {
      if (!isAllowFrom(value)) return { key: "allowFromInvalid", values: { value } };
    }
  }
  const numbers: [string | null, NumberRange, RangeKey][] = [
    [c.client_keepalive_interval, ranges.client_keepalive_interval, "keepaliveRange"],
    [dp.enabled ? dp.block_time : null, ranges.dynamic_protection_block_time, "blockTimeRange"],
    [dp.enabled ? dp.detect_time : null, ranges.dynamic_protection_detect_time, "detectTimeRange"],
    [dp.enabled ? dp.threshold : null, ranges.dynamic_protection_threshold, "thresholdRange"],
    [c.rekey.data, ranges.rekey_data, "rekeyDataRange"],
    [c.rekey.time, ranges.rekey_time, "rekeyTimeRange"],
  ];
  for (const [value, range, key] of numbers) {
    if (value && !inRange(value, range)) return { key, values: { ...range } };
  }
  // verify: `rekey` needs `data`.
  if (c.rekey.time && !c.rekey.data) return { key: "rekeyDataRequired" };

  const lists: [string[], (value: string) => string][] = [
    // Already `wholeText` from the normalizer: `022` and `22` are one port.
    [c.ports, (v) => v],
    [c.listen_addresses, canonicalAddress],
    [c.vrfs, (v) => v],
    [ac.allow_users, (v) => v],
    [ac.allow_groups, (v) => v],
    [ac.deny_users, (v) => v],
    [ac.deny_groups, (v) => v],
    [dp.enabled ? dp.allow_from : [], canonicalPrefix],
  ];
  for (const [values, canonical] of lists) {
    const duplicate = firstDuplicate(values, canonical);
    if (duplicate !== null) return { key: "duplicate", values: { value: duplicate } };
  }
  return null;
}

// ============================================================================
// Emit
// ============================================================================

/**
 * A multi-value leaf: delete removed values, append new ones. An emptied list
 * deletes the leaf with `deleteAllOp` when given (a list under a parent the
 * caller deletes as a whole passes null). `key` is what a stored value is compared by; a delete
 * names the value as stored (`before` is the loaded list), so it addresses the stored node.
 */
function multi(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  deleteAllOp: string | null,
  before: string[],
  after: string[],
  key: (value: string) => string = (value) => value,
): void {
  const stored = list(before);
  const wanted = [...new Set(after)];
  if (deleteAllOp && wanted.length === 0 && stored.length > 0) {
    ops.push({ op: deleteAllOp });
    return;
  }
  // One stored spelling is kept per wanted key; a second spelling of it (`022` beside `22`) is deleted.
  const kept = new Set<string>();
  for (const value of stored) {
    if (wanted.includes(key(value)) && !kept.has(key(value))) kept.add(key(value));
    else ops.push({ op: deleteOp, value });
  }
  for (const value of wanted) {
    if (!kept.has(value)) ops.push({ op: setOp, value });
  }
}

/**
 * An algorithm list sshd reads in preference order. VyOS appends a new value,
 * so when the kept values change order (or a pick lands before a kept one) the
 * list is deleted and set again in the wanted order.
 */
function ordered(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  deleteAllOp: string,
  before: string[],
  after: string[],
): void {
  const stored = list(before);
  const wanted = [...new Set(after)];
  const appended = [
    ...stored.filter((value) => wanted.includes(value)),
    ...wanted.filter((value) => !stored.includes(value)),
  ];
  if (wanted.length === 0 || appended.every((value, i) => value === wanted[i])) {
    multi(ops, setOp, deleteOp, deleteAllOp, before, after);
    return;
  }
  ops.push({ op: deleteAllOp });
  for (const value of wanted) ops.push({ op: setOp, value });
}

/** A single-value leaf: set when changed to a value, delete when cleared. */
function leaf(ops: BatchOperation[], setOp: string, deleteOp: string, before: string | null, after: string | null): void {
  const stored = text(before);
  const wanted = after ?? "";
  if (wanted === stored) return;
  if (wanted) ops.push({ op: setOp, value: wanted });
  else ops.push({ op: deleteOp });
}

/** A valueless leaf. */
function flag(ops: BatchOperation[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (before !== after) ops.push({ op: after ? setOp : deleteOp });
}

type SSHFeatures = SSHCapabilities["features"];

/**
 * The ops that turn `original` into `updated`. Each modal edits a copy of the
 * config, so untouched sections emit nothing. Emptying every entry of a plain
 * parent (`access-control`, its `allow` / `deny`, `fido`, `rekey`) deletes the
 * parent, so no bare node is left behind; `rekey` cannot stay without `data`.
 */
export function sshOps(original: SSHConfig, updated: SSHConfig, features: SSHFeatures): BatchOperation[] {
  const before = normalizeConfig(original);
  const after = normalizeConfig(updated);
  const ops: BatchOperation[] = [];

  // A stored port is compared as a number and deleted as stored (`022` is port 22, deleted as `022`).
  multi(ops, "set_port", "delete_port", "delete_all_ports", original.ports, after.ports, wholeText);
  multi(
    ops,
    "set_listen_address",
    "delete_listen_address",
    "delete_all_listen_addresses",
    before.listen_addresses,
    after.listen_addresses,
  );
  multi(ops, "set_vrf", "delete_vrf", "delete_all_vrfs", before.vrfs, after.vrfs);
  leaf(ops, "set_loglevel", "delete_loglevel", before.loglevel, after.loglevel);
  leaf(
    ops,
    "set_client_keepalive_interval",
    "delete_client_keepalive_interval",
    before.client_keepalive_interval,
    after.client_keepalive_interval,
  );

  // rekey
  const rekeyBefore = Boolean(before.rekey.data || before.rekey.time);
  if (!after.rekey.data && !after.rekey.time) {
    if (rekeyBefore) ops.push({ op: "delete_rekey" });
  } else {
    leaf(ops, "set_rekey_data", "delete_rekey_data", before.rekey.data, after.rekey.data);
    leaf(ops, "set_rekey_time", "delete_rekey_time", before.rekey.time, after.rekey.time);
  }

  // Algorithms
  ordered(ops, "set_cipher", "delete_cipher", "delete_all_ciphers", before.ciphers, after.ciphers);
  ordered(ops, "set_mac", "delete_mac", "delete_all_macs", before.macs, after.macs);
  ordered(
    ops,
    "set_key_exchange",
    "delete_key_exchange",
    "delete_all_key_exchanges",
    before.key_exchanges,
    after.key_exchanges,
  );
  ordered(
    ops,
    "set_hostkey_algorithm",
    "delete_hostkey_algorithm",
    "delete_all_hostkey_algorithms",
    before.hostkey_algorithms,
    after.hostkey_algorithms,
  );
  ordered(
    ops,
    "set_pubkey_accepted_algorithm",
    "delete_pubkey_accepted_algorithm",
    "delete_all_pubkey_accepted_algorithms",
    before.pubkey_accepted_algorithms,
    after.pubkey_accepted_algorithms,
  );

  // Authentication and access
  flag(
    ops,
    "set_disable_password_authentication",
    "delete_disable_password_authentication",
    before.disable_password_authentication,
    after.disable_password_authentication,
  );
  const b = before.access_control;
  const a = after.access_control;
  const allowBefore = b.allow_users.length + b.allow_groups.length > 0;
  const denyBefore = b.deny_users.length + b.deny_groups.length > 0;
  const allowAfter = a.allow_users.length + a.allow_groups.length > 0;
  const denyAfter = a.deny_users.length + a.deny_groups.length > 0;
  if ((allowBefore || denyBefore) && !allowAfter && !denyAfter) {
    ops.push({ op: "delete_access_control" });
  } else {
    if (allowBefore && !allowAfter) {
      ops.push({ op: "delete_access_control_allow" });
    } else {
      multi(ops, "set_access_control_allow_user", "delete_access_control_allow_user", null, b.allow_users, a.allow_users);
      multi(ops, "set_access_control_allow_group", "delete_access_control_allow_group", null, b.allow_groups, a.allow_groups);
    }
    if (denyBefore && !denyAfter) {
      ops.push({ op: "delete_access_control_deny" });
    } else {
      multi(ops, "set_access_control_deny_user", "delete_access_control_deny_user", null, b.deny_users, a.deny_users);
      multi(ops, "set_access_control_deny_group", "delete_access_control_deny_group", null, b.deny_groups, a.deny_groups);
    }
  }
  if (features.trusted_user_ca) {
    leaf(ops, "set_trusted_user_ca", "delete_trusted_user_ca", before.trusted_user_ca, after.trusted_user_ca);
  }
  if (features.fido) {
    const fidoBefore = before.fido.pin_required || before.fido.touch_required;
    if (fidoBefore && !after.fido.pin_required && !after.fido.touch_required) {
      ops.push({ op: "delete_fido" });
    } else {
      flag(ops, "set_fido_pin_required", "delete_fido_pin_required", before.fido.pin_required, after.fido.pin_required);
      flag(ops, "set_fido_touch_required", "delete_fido_touch_required", before.fido.touch_required, after.fido.touch_required);
    }
  }

  // Protection
  flag(
    ops,
    "set_disable_host_validation",
    "delete_disable_host_validation",
    before.disable_host_validation,
    after.disable_host_validation,
  );
  const db = before.dynamic_protection;
  const da = after.dynamic_protection;
  if (!da.enabled) {
    if (db.enabled) ops.push({ op: "delete_dynamic_protection" });
  } else {
    if (!db.enabled) ops.push({ op: "set_dynamic_protection" });
    multi(
      ops,
      "set_dynamic_protection_allow_from",
      "delete_dynamic_protection_allow_from",
      "delete_all_dynamic_protection_allow_from",
      db.allow_from,
      da.allow_from,
    );
    leaf(ops, "set_dynamic_protection_block_time", "delete_dynamic_protection_block_time", db.block_time, da.block_time);
    leaf(ops, "set_dynamic_protection_detect_time", "delete_dynamic_protection_detect_time", db.detect_time, da.detect_time);
    leaf(ops, "set_dynamic_protection_threshold", "delete_dynamic_protection_threshold", db.threshold, da.threshold);
  }
  return ops;
}

/** The bare `service ssh` node (sshd on port 22), or its delete (stops sshd). */
export function sshServiceOps(enable: boolean): BatchOperation[] {
  return [{ op: enable ? "set_ssh" : "delete_ssh" }];
}
