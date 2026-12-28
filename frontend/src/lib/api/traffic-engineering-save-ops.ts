import type {
  AdminGroup,
  TeBatchOperation,
  TeInterface,
  TrafficEngineeringCapabilities,
  TrafficEngineeringConfig,
} from "./traffic-engineering";
import { ANY_WHOLE, inRange, parseWhole, wholeText, type NumberRange } from "../validators/number-range";
import { multi, text, textList, wholeLeaf } from "../save-ops";

// ============================================================================
// Form fields. Every value the save check and the emit read goes through
// teText (names) or wholeText (numbers), so a padded value is checked and sent the same way.
// ============================================================================

export type TeRangeKey = "bit_position" | "max_bandwidth" | "max_reservable_bandwidth" | "metric";
export type TeInterfaceNumberKey = "max_bandwidth" | "max_reservable_bandwidth" | "metric";

export const TE_INTERFACE_NUMBER_KEYS: readonly TeInterfaceNumberKey[] = [
  "max_bandwidth",
  "max_reservable_bandwidth",
  "metric",
];

export interface AdminGroupFields {
  name: string;
  bitPosition: string;
}

export interface TeInterfaceFields extends Record<TeInterfaceNumberKey, string> {
  name: string;
  adminGroups: string[];
}

type Caps = Pick<TrafficEngineeringCapabilities, "ranges"> | null | undefined;

export type TeProblem =
  | { key: "nameRequired" }
  | { key: "nameInvalid" }
  | { key: "groupExists"; name: string }
  | { key: "bitRequired" }
  | { key: "bitTaken"; name: string }
  | { key: "interfaceRequired" }
  | { key: "interfaceExists"; name: string }
  | { key: "numberInvalid"; field: TeRangeKey }
  | { key: "range"; field: TeRangeKey; min: number; max: number };

export function adminGroupFields(group: AdminGroup | null | undefined): AdminGroupFields {
  return { name: text(group?.name), bitPosition: text(group?.bit_position) };
}

export function teInterfaceFields(iface: TeInterface | null | undefined): TeInterfaceFields {
  return {
    name: text(iface?.name),
    adminGroups: textList(iface?.admin_groups ?? []),
    max_bandwidth: text(iface?.max_bandwidth),
    max_reservable_bandwidth: text(iface?.max_reservable_bandwidth),
    metric: text(iface?.metric),
  };
}

// ============================================================================
// Save checks: what the lab commit would reject (proven on 1.5)
// ============================================================================

export function teRange(caps: Caps, key: TeRangeKey): NumberRange | null {
  const range = caps?.ranges?.[key];
  return range && typeof range.min === "number" && typeof range.max === "number" ? range : null;
}

/** `value` is the `wholeText` the emit sends; a leaf with no served range takes any whole number. */
function rangeProblem(caps: Caps, field: TeRangeKey, value: string): TeProblem | null {
  const range = teRange(caps, field);
  if (inRange(value, range ?? ANY_WHOLE)) return null;
  // parseWhole is NaN for anything that is not digits.
  return range && !Number.isNaN(parseWhole(value))
    ? { key: "range", field, min: range.min, max: range.max }
    : { key: "numberInvalid", field };
}

/**
 * An admin-group save the lab would reject: the name is `[-a-zA-Z0-9]+`,
 * every group needs a bit position, and no two groups share one.
 */
export function adminGroupProblem(
  fields: AdminGroupFields,
  original: AdminGroup | null,
  groups: AdminGroup[],
  caps: Caps,
): TeProblem | null {
  const name = original ? original.name : text(fields.name);
  if (!original) {
    if (!name) return { key: "nameRequired" };
    if (!/^[-a-zA-Z0-9]+$/.test(name)) return { key: "nameInvalid" };
    if (groups.some((g) => g.name === name)) return { key: "groupExists", name };
  }
  const bit = wholeText(fields.bitPosition);
  if (!bit) return { key: "bitRequired" };
  const range = rangeProblem(caps, "bit_position", bit);
  if (range) return range;
  const taken = groups.find((g) => g.name !== name && g.bit_position != null && g.bit_position === Number(bit));
  if (taken) return { key: "bitTaken", name: taken.name };
  return null;
}

/** An interface save the lab would reject: a configured interface again, or an out-of-range number. */
export function teInterfaceProblem(
  fields: TeInterfaceFields,
  original: TeInterface | null,
  interfaces: TeInterface[],
  caps: Caps,
): TeProblem | null {
  if (!original) {
    const name = text(fields.name);
    if (!name) return { key: "interfaceRequired" };
    if (interfaces.some((i) => i.name === name)) return { key: "interfaceExists", name };
  }
  for (const key of TE_INTERFACE_NUMBER_KEYS) {
    const problem = rangeProblem(caps, key, wholeText(fields[key]));
    if (problem) return problem;
  }
  return null;
}

// ============================================================================
// Emit
// ============================================================================

/**
 * Ops that turn the loaded group (null on create) into the edited one. The
 * name is fixed once the group exists, and bit-position is required, so an
 * edit only ever replaces it with a set.
 */
export function adminGroupOps(original: AdminGroup | null, fields: AdminGroupFields): TeBatchOperation[] {
  const name = original ? original.name : text(fields.name);
  const ops: TeBatchOperation[] = [];
  if (!original) ops.push({ op: "set_admin_group", value: name });
  const bit = wholeText(fields.bitPosition);
  if (bit && bit !== wholeText(original?.bit_position)) {
    ops.push({ op: "set_admin_group_bit_position", value: `${name},${bit}` });
  }
  return ops;
}

/**
 * Ops that turn the loaded interface (null on create) into the edited one, in
 * one batch: added and removed admin groups by value, each number leaf set or
 * deleted on its own. The bare interface node commits, so create sets it first.
 */
export function teInterfaceOps(original: TeInterface | null, fields: TeInterfaceFields): TeBatchOperation[] {
  const before = teInterfaceFields(original);
  const name = original ? original.name : text(fields.name);
  const ops: TeBatchOperation[] = [];
  if (!original) ops.push({ op: "set_interface", value: name });

  multi(ops, "set_interface_admin_group", "delete_interface_admin_group",
    before.adminGroups, fields.adminGroups, { target: name });

  for (const key of TE_INTERFACE_NUMBER_KEYS) {
    wholeLeaf(ops, `set_interface_${key}`, `delete_interface_${key}`, before[key], fields[key], name);
  }
  return ops;
}

export const teDeleteOps = {
  /** An interface still naming the group fails the commit, so its references go first. */
  adminGroup: (name: string, interfaces: TeInterface[]): TeBatchOperation[] => [
    ...interfaces
      .filter((iface) => iface.admin_groups.includes(name))
      .map((iface) => ({ op: "delete_interface_admin_group", value: `${iface.name},${name}` })),
    { op: "delete_admin_group", value: name },
  ],
  interface: (name: string): TeBatchOperation[] => [{ op: "delete_interface", value: name }],
  all: (): TeBatchOperation[] => [{ op: "delete_traffic_engineering" }],
};

// ============================================================================
// Page deletes
// ============================================================================

/** One admin group, one interface, or the whole `protocols traffic-engineering` tree. */
export type TeDeleteKind = "group" | "interface" | "all";

/** What a page delete removes; `name` is empty for the whole-tree delete. */
export interface TeDeleteSubject {
  kind: TeDeleteKind;
  name: string;
}

/** True while the loaded config still holds the subject, so its confirm may stay open. */
export function teDeleteSubjectPresent(config: TrafficEngineeringConfig, subject: TeDeleteSubject): boolean {
  const { name } = subject;
  switch (subject.kind) {
    case "group": return config.admin_groups.some((group) => group.name === name);
    case "interface": return config.interfaces.some((iface) => iface.name === name);
    case "all": return config.configured;
  }
}
