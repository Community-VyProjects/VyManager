import type {
  RipBatchOperation,
  RipConfig,
  RipDistributeListGlobal,
  RipDistributeListInterface,
  RipInterface,
  RipMd5Key,
  RipNetworkDistance,
  RipRanges,
  RipRedistribute,
} from "./rip";
import { firstRangeIssue, rangeIssue, saveIssue, type FieldRangeIssue, type SaveIssue } from "../save-issue";
import { hasWhitespaceOrControl, quoteIn } from "../validators/config-value";
import { isIPv4Prefix } from "../validators/ipv4-prefix";
import { firstFreeId, wholeText, type NumberRange } from "../validators/number-range";
import { utf8Length } from "../validators/utf8-length";
import {
  flag,
  isSecretMask,
  leaf,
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

/** Longest interface authentication password in bytes (same on 1.4 and 1.5). */
export const PASSWORD_MAX_BYTES = 16;

type Op = RipBatchOperation;

// ============================================================================
// Global settings and timers (one commit)
// ============================================================================

/** Timer fields as the overview form holds them (strings) or as GET /config returns them. */
export interface RipTimersDraft {
  update?: Scalar;
  timeout?: Scalar;
  garbage_collection?: Scalar;
}

export interface RipSettingsDraft {
  version: Scalar;
  default_distance: Scalar;
  default_metric: Scalar;
  route_map: Scalar;
  default_information_originate: boolean;
  timers: RipTimersDraft;
}

export type RipOverviewField = "default_distance" | "default_metric" | "update" | "timeout" | "garbage_collection";

/** The first overview number outside its served range, with the field it is in. */
export function ripOverviewProblem(
  values: Record<RipOverviewField, string>,
  ranges: RipRanges,
): FieldRangeIssue<RipOverviewField> | null {
  const whole = {
    default_distance: wholeText(values.default_distance),
    default_metric: wholeText(values.default_metric),
    update: wholeText(values.update),
    timeout: wholeText(values.timeout),
    garbage_collection: wholeText(values.garbage_collection),
  };
  return firstRangeIssue(whole, {
    default_distance: ranges.distance,
    default_metric: ranges.metric,
    update: ranges.timer,
    timeout: ranges.timer,
    garbage_collection: ranges.timer,
  });
}

export function ripTimersOps(original: RipTimersDraft, updated: RipTimersDraft): Op[] {
  const ops: Op[] = [];
  const before = [original.update, original.timeout, original.garbage_collection].map(textOrNull);
  const after = [updated.update, updated.timeout, updated.garbage_collection].map(textOrNull);
  // Clearing every timer drops the ``timers`` node instead of leaving it bare.
  if (after.every((v) => v === null)) {
    if (before.some((v) => v !== null)) ops.push({ op: "delete_timers" });
    return ops;
  }
  wholeLeaf(ops, "set_timers_update", "delete_timers_update", original.update, updated.update);
  wholeLeaf(ops, "set_timers_timeout", "delete_timers_timeout", original.timeout, updated.timeout);
  wholeLeaf(ops, "set_timers_garbage_collection", "delete_timers_garbage_collection",
    original.garbage_collection, updated.garbage_collection);
  return ops;
}

export function ripSettingsOps(original: RipConfig, updated: RipSettingsDraft): Op[] {
  const ops: Op[] = [];
  leaf(ops, "set_version", "delete_version", original.version, updated.version);
  wholeLeaf(ops, "set_default_distance", "delete_default_distance", original.default_distance, updated.default_distance);
  wholeLeaf(ops, "set_default_metric", "delete_default_metric", original.default_metric, updated.default_metric);
  leaf(ops, "set_route_map", "delete_route_map", original.route_map, updated.route_map);
  flag(
    ops,
    "set_default_information_originate",
    "delete_default_information_originate",
    original.default_information_originate,
    updated.default_information_originate,
  );
  ops.push(...ripTimersOps(original.timers, updated.timers));
  return ops;
}

// ============================================================================
// Interfaces
// ============================================================================

export type RipAuthMode = "" | "md5" | "plaintext";

/** A key row as the editor holds it. */
export interface RipMd5Row extends RipMd5Key {
  /** The id of the stored key the row was filled from; null for a new row or a key stored without a password. */
  loadedId: string | null;
}

/** An interface as the editor holds it. */
export type RipInterfaceDraft = Omit<RipInterface, "md5_keys"> & { md5_keys: RipMd5Row[] };

/** Rows with the id trimmed and the password as typed. A row the user never filled is dropped. */
export function ripMd5Rows<K extends RipMd5Key>(keys: K[] | null | undefined): K[] {
  return (keys || [])
    .map((key) => ({ ...key, key_id: text(key.key_id), password: secretText(key.password) }))
    .filter((key) => key.key_id !== "" || key.password !== "");
}

/**
 * The edited rows, each under the id the device has or gets: a stored id keeps its spelling (`01`),
 * another spelling of it means the same key, and a new id is its number (`01` is `1`).
 * The lab commits `01` as its own tag beside `1`, so two stored spellings stay two keys.
 */
function ripEditedKeys<K extends RipMd5Key>(original: RipInterface | null, keys: K[] | null | undefined): K[] {
  const stored = ripMd5Rows(original?.md5_keys).map((key) => key.key_id);
  return ripMd5Rows(keys).map((key) => {
    if (stored.includes(key.key_id)) return key;
    const number = wholeText(key.key_id);
    return { ...key, key_id: stored.find((id) => wholeText(id) === number) ?? number };
  });
}

/** Next key id used by neither a draft row nor a stored key. */
export function ripNextKeyId(rows: RipMd5Key[], stored: RipMd5Key[] | null | undefined, range: NumberRange): string {
  return firstFreeId([...rows, ...(stored || [])].map((key) => key.key_id), range.min, range);
}

export type RipInterfaceProblem =
  | "selectInterface"
  | "md5KeyRequired"
  | "md5KeyIdRequired"
  | "md5KeyIdRange"
  | "md5KeyIdDuplicate"
  | "md5PasswordRequired"
  | "md5PasswordInvalid"
  | "plaintextRequired"
  | "plaintextInvalid"
  | SecretMaskProblem;

function passwordInvalid(value: string): boolean {
  return hasWhitespaceOrControl(value) || quoteIn(value) !== null || utf8Length(value) > PASSWORD_MAX_BYTES;
}

/** Why the lab would reject an interface (a `validation.*` key), or null. A range or mask problem of an md5 key names its `id`. */
export function ripInterfaceProblem(
  original: RipInterface | null,
  updated: RipInterfaceDraft,
  ranges: RipRanges,
): SaveIssue<RipInterfaceProblem> | null {
  if (!text(updated.name)) return saveIssue("selectInterface");
  const mode = (updated.authentication_type || "") as RipAuthMode;
  if (mode === "md5") {
    const rows = ripEditedKeys(original, updated.md5_keys);
    if (rows.length === 0) return saveIssue("md5KeyRequired");
    const stored = new Map(ripMd5Rows(original?.md5_keys).map((key) => [key.key_id, key.password]));
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row.key_id) return saveIssue("md5KeyIdRequired");
      const range = rangeIssue("md5KeyIdRange", wholeText(row.key_id), ranges.md5_key_id, { id: row.key_id });
      if (range) return range;
      if (seen.has(row.key_id)) return saveIssue("md5KeyIdDuplicate");
      seen.add(row.key_id);
      if (!row.password) {
        // A key the device stores without a password stays as stored; a new key needs one.
        if (stored.get(row.key_id) !== "") return saveIssue("md5PasswordRequired");
        continue;
      }
      // The mask keeps a stored password; on any other key it is not a password.
      const mask = rowMaskProblem(stored.get(row.key_id), row.password, row.key_id, row.loadedId);
      if (mask) return saveIssue(mask, { id: row.key_id });
      if (!isSecretMask(row.password) && passwordInvalid(row.password)) {
        return saveIssue("md5PasswordInvalid");
      }
    }
  }
  if (mode === "plaintext") {
    const password = secretText(updated.plaintext_password);
    if (!password) return saveIssue("plaintextRequired");
    const mask = secretMaskProblem(original?.plaintext_password, password);
    if (mask) return saveIssue(mask);
    if (!isSecretMask(password) && passwordInvalid(password)) {
      return saveIssue("plaintextInvalid");
    }
  }
  return null;
}

const SPLIT_HORIZON_SET: Record<string, string> = {
  disable: "set_interface_split_horizon_disable",
  "poison-reverse": "set_interface_split_horizon_poison_reverse",
};

/**
 * Ops for one interface; ``original`` is null on create. A masked secret is
 * neither set nor deleted while the mode stays; leaving a mode deletes every
 * stored leaf of that mode.
 */
export function ripInterfaceOps(original: RipInterface | null, updated: RipInterface): Op[] {
  const ops: Op[] = [];
  const name = text(updated.name);
  if (original === null) ops.push({ op: "set_interface", value: name });

  const mode = (updated.authentication_type || "") as RipAuthMode;
  const storedKeys = ripMd5Rows(original?.md5_keys);
  const storedPlaintext = text(original?.plaintext_password);
  if (mode === "") {
    if (storedKeys.length > 0 || storedPlaintext) ops.push({ op: "delete_interface_authentication", value: name });
  } else {
    if (mode !== "plaintext" && storedPlaintext) {
      ops.push({ op: "delete_interface_authentication_plaintext", value: name });
    }
    const rows = mode === "md5" ? ripEditedKeys(original, updated.md5_keys) : [];
    const kept = new Set(rows.map((row) => row.key_id));
    for (const key of storedKeys) {
      if (!kept.has(key.key_id)) {
        ops.push({ op: "delete_interface_authentication_md5", value: `${name},${key.key_id}` });
      }
    }
    for (const row of rows) {
      // A masked key, or a stored key with no password, stays as stored; ripInterfaceProblem blocks both on a new key.
      requiredSecretLeaf(ops, "set_interface_authentication_md5_key", row.password, [name, row.key_id]);
    }
    if (mode === "plaintext") {
      requiredSecretLeaf(ops, "set_interface_authentication_plaintext", secretText(updated.plaintext_password), name);
    }
  }

  leaf(ops, "set_interface_send_version", "delete_interface_send_version",
    original?.send_version, updated.send_version, name);
  leaf(ops, "set_interface_receive_version", "delete_interface_receive_version",
    original?.receive_version, updated.receive_version, name);

  // disable and poison-reverse cannot both be set, so a switch deletes the old one in the same commit.
  const beforeSplit = text(original?.split_horizon);
  const afterSplit = text(updated.split_horizon);
  if (beforeSplit !== afterSplit) {
    if (beforeSplit) ops.push({ op: "delete_interface_split_horizon", value: name });
    if (afterSplit && SPLIT_HORIZON_SET[afterSplit]) ops.push({ op: SPLIT_HORIZON_SET[afterSplit], value: name });
  }
  return ops;
}

// ============================================================================
// Redistribute
// ============================================================================

export type RipRedistributeProblem = "selectProtocol" | "metricRange";

/** Why a redistribute entry cannot be saved, or null. */
export function ripRedistributeProblem(updated: RipRedistribute, ranges: RipRanges): SaveIssue<RipRedistributeProblem> | null {
  if (!text(updated.protocol)) return saveIssue("selectProtocol");
  return rangeIssue("metricRange", wholeText(updated.metric), ranges.metric);
}

export function ripRedistributeOps(original: RipRedistribute | null, updated: RipRedistribute): Op[] {
  const ops: Op[] = [];
  const proto = text(updated.protocol);
  if (original === null) ops.push({ op: "set_redistribute", value: proto });
  wholeLeaf(ops, "set_redistribute_metric", "delete_redistribute_metric", original?.metric, updated.metric, proto);
  leaf(ops, "set_redistribute_route_map", "delete_redistribute_route_map", original?.route_map, updated.route_map, proto);
  return ops;
}

// ============================================================================
// Network distance
// ============================================================================

export type RipNetworkDistanceProblem =
  | "prefixRequired"
  | "prefixInvalid"
  | "prefixExists"
  | "distanceRequired"
  | "distanceRange";

/** Why a network distance cannot be saved, or null. `configured` holds the stored prefixes. */
export function ripNetworkDistanceProblem(
  original: RipNetworkDistance | null,
  updated: RipNetworkDistance,
  ranges: RipRanges,
  configured: string[],
): SaveIssue<RipNetworkDistanceProblem> | null {
  const prefix = text(updated.prefix);
  if (!prefix) return saveIssue("prefixRequired");
  if (original === null) {
    if (!isIPv4Prefix(prefix)) return saveIssue("prefixInvalid");
    if (configured.includes(prefix)) return saveIssue("prefixExists");
  }
  const distance = wholeText(updated.distance);
  if (!distance) return saveIssue("distanceRequired");
  return rangeIssue("distanceRange", distance, ranges.distance);
}

export function ripNetworkDistanceOps(original: RipNetworkDistance | null, updated: RipNetworkDistance): Op[] {
  const ops: Op[] = [];
  const prefix = text(updated.prefix);
  if (original === null) ops.push({ op: "set_network_distance", value: prefix });
  // The screen requires a distance, so it is only ever replaced.
  requiredLeaf(ops, "set_network_distance_value", wholeText(original?.distance), wholeText(updated.distance), prefix);
  leaf(ops, "set_network_distance_access_list", "delete_network_distance_access_list",
    original?.access_list, updated.access_list, prefix);
  return ops;
}

// ============================================================================
// Distribute lists
// ============================================================================

const LIST_FIELDS = ["access_list_in", "access_list_out", "prefix_list_in", "prefix_list_out"] as const;

export function ripDistributeListGlobalOps(original: RipDistributeListGlobal, updated: RipDistributeListGlobal): Op[] {
  const ops: Op[] = [];
  for (const field of LIST_FIELDS) {
    leaf(ops, `set_distribute_list_${field}`, `delete_distribute_list_${field}`, original[field], updated[field]);
  }
  return ops;
}

export function ripDistributeListInterfaceOps(
  original: RipDistributeListInterface | null,
  updated: RipDistributeListInterface,
): Op[] {
  const ops: Op[] = [];
  const iface = text(updated.interface);
  for (const field of LIST_FIELDS) {
    leaf(ops, `set_distribute_list_interface_${field}`, `delete_distribute_list_interface_${field}`,
      original?.[field], updated[field], iface);
  }
  return ops;
}

/** True when the per-interface filter names no list, so a save would emit nothing. */
export function ripDistributeListInterfaceEmpty(entry: RipDistributeListInterface): boolean {
  return LIST_FIELDS.every((field) => textOrNull(entry[field]) === null);
}

// ============================================================================
// Page deletes
// ============================================================================

export type RipDeleteKind =
  | "interface"
  | "redistribution"
  | "networkDistance"
  | "interfaceFilter"
  | "network"
  | "neighbor"
  | "route"
  | "passiveInterface"
  | "rip";

/** What a page delete removes; `name` is empty for the whole-protocol delete. */
export interface RipDeleteSubject {
  kind: RipDeleteKind;
  name: string;
}

/** True while the loaded config still holds the subject, so its confirm may stay open. */
export function ripDeleteSubjectPresent(config: RipConfig, subject: RipDeleteSubject): boolean {
  const { name } = subject;
  switch (subject.kind) {
    case "interface": return config.interfaces.some((iface) => iface.name === name);
    case "redistribution": return config.redistribute.some((entry) => entry.protocol === name);
    case "networkDistance": return config.network_distances.some((entry) => entry.prefix === name);
    case "interfaceFilter": return config.distribute_list.interface_filters.some((entry) => entry.interface === name);
    case "network": return config.networks.includes(name);
    case "neighbor": return config.neighbors.includes(name);
    case "route": return config.routes.includes(name);
    case "passiveInterface": return config.passive_interfaces.includes(name);
    case "rip": return config.configured;
  }
}
