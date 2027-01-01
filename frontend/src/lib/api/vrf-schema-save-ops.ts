import type { VrfBatchOperation } from "./vrf";
import type { ClientClassProblemKey } from "./dhcp-client-class";
import { valueKey, type DHCPv6ProblemKey } from "./dhcpv6-server-save-ops";
import { withDraftValue } from "../multi-value-drafts";
import { rangeIssue, saveIssue, type SaveIssue } from "../save-issue";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { ANY_WHOLE, inRange, wholeText, type NumberRange } from "../validators/number-range";
import { deletesFirst, flag, leaf, multi, op, requiredLeaf, text, texts } from "../save-ops";

/** What a field holds. `K` names the served bounds of the schema's service. */
export type SchemaFieldKind<K extends string> =
  /** A `list` op has one delete, for the whole leaf: a changed list is cleared and set again. */
  | { type: "text" | "select" | "toggle" | "list" }
  /** A whole number inside the served bounds of `rangeKey`. */
  | { type: "number"; rangeKey: K }
  /** A whole number that takes a minus sign and has no bounds on the device (the DHCP time offset). */
  | { type: "signed" };

/** The parts of a schema field (components/vrf/schema FieldSpec) the save reads. */
export type SchemaField<K extends string> = SchemaFieldKind<K> & {
  /** Base op name; the save prefixes `set_`/`delete_`. e.g. "vrf_dhcp_subnet_id". */
  op: string;
  /** Keys into the feature raw_config to read the current value/presence. */
  path: string[];
  /** Fixed args inserted after the context and before the value (e.g. ["name-server"] for a DHCP option). */
  args?: string[];
  /** The commit refuses the entity without this leaf: the save asks for a value and never deletes it. */
  required?: true;
  /** The whole op that clears a `list`, where the device refuses the empty parent its own delete would leave. */
  clearOp?: string;
};

/** What a schema's save check found: a key of `dhcpv6Server.problems`, the certificate pair of `dhcpServer.failover`, or a client-class key of `dhcpServer`. */
export type SchemaProblemKey =
  | Extract<
      DHCPv6ProblemKey,
      | "required"
      | "startNeedsStop"
      | "stopNeedsStart"
      | "rangeEmpty"
      | "excludedPair"
      | "addressRequired"
      | "mappingIdentity"
      | "tftpMax"
    >
  | "certificatePair"
  | ClientClassProblemKey;

export type SchemaCheckIssue = SaveIssue<SchemaProblemKey> & {
  /** The config path of the field the text names. */
  path?: string[];
};

/**
 * Which leaves the commit wants together. `read` gives the values an edit leaves at a config path, none when unset
 * (a toggle that is on has one); `siblings` are the stored entities beside the edited one.
 */
export type SchemaCheck = (read: (...path: string[]) => string[], siblings: SchemaRaw[]) => SchemaCheckIssue | null;

/** The parts of a schema section (components/vrf/schema SectionSpec) the save reads. */
export interface SchemaSection<K extends string> {
  fields: SchemaField<K>[];
  check?: SchemaCheck;
}

export type SchemaRaw = Record<string, unknown> | null | undefined;
export type SchemaValue = string | boolean | string[];

// Unique state key per field: fields can share an `op` but differ by `args`
// (the per-option generic DHCP setters).
export function schemaFieldKey(f: SchemaField<string>): string {
  return f.args && f.args.length ? `${f.op}::${f.args.join(",")}` : f.op;
}

function readPath(raw: SchemaRaw, path: string[]): unknown {
  let cur: unknown = raw;
  for (const key of path) {
    if (cur && typeof cur === "object" && key in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function initialSchemaValue(field: SchemaField<string>, raw: SchemaRaw): SchemaValue {
  const node = readPath(raw, field.path);
  if (field.type === "toggle") {
    return node !== undefined;
  }
  if (field.type === "list") {
    if (Array.isArray(node)) return node.map(String);
    if (typeof node === "string" || typeof node === "number") return [String(node)];
    return [];
  }
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  return "";
}

/** The compare key of every list field: another spelling of a listed address or domain is the same value. */
export const schemaListKey = valueKey;

/** The values with each list field's add-box text (held by field key) merged into its list. */
export function withDrafts(
  fields: SchemaField<string>[],
  values: Record<string, SchemaValue>,
  drafts: Record<string, string>,
): Record<string, SchemaValue> {
  const merged = { ...values };
  for (const f of fields) {
    if (f.type !== "list") continue;
    const key = schemaFieldKey(f);
    const list = values[key];
    merged[key] = withDraftValue(Array.isArray(list) ? list : [], drafts[key] ?? "", schemaListKey);
  }
  return merged;
}

/** The one normaliser the change check and the emit read a value field through. */
function schemaText(f: SchemaField<string>, value: SchemaValue | undefined): string {
  const typed = text(String(value ?? ""));
  if (f.type !== "number" && f.type !== "signed") return typed;
  if (f.type === "number" || !/^-\d+$/.test(typed)) return wholeText(typed);
  const digits = wholeText(typed.slice(1));
  return digits === "0" ? digits : `-${digits}`;
}

/** The first number field the device would refuse, as a keyed issue of the `common` catalog; null when all pass. */
export function schemaNumberProblem<K extends string, F extends SchemaField<K>>(
  fields: F[],
  values: Record<string, SchemaValue>,
  ranges: Record<K, NumberRange>,
): (SaveIssue<"rangeError" | "wholeNumber"> & { field: F }) | null {
  for (const field of fields) {
    const typed = schemaText(field, values[schemaFieldKey(field)]);
    if (field.type === "number") {
      const issue = rangeIssue("rangeError", typed, ranges[field.rangeKey]);
      if (issue) return { ...issue, field };
    } else if (field.type === "signed" && !inRange(typed.replace(/^-(?=\d)/, ""), ANY_WHOLE)) {
      return { ...saveIssue("wholeNumber"), field };
    }
  }
  return null;
}

/** The first `description` leaf the device would refuse, as a keyed issue of the `common` catalog; null when all pass. */
export function schemaDescriptionProblem(
  fields: SchemaField<string>[],
  values: Record<string, SchemaValue>,
): SaveIssue<DescriptionProblemKey> | null {
  for (const field of fields) {
    if (field.type !== "text" || field.path.at(-1) !== "description") continue;
    const issue = descriptionIssue(schemaText(field, values[schemaFieldKey(field)]));
    if (issue) return issue;
  }
  return null;
}

function schemaList(value: SchemaValue | undefined): string[] {
  return Array.isArray(value) ? texts(value) : [];
}

/** The values the save leaves a field with, as the emit reads them. */
function fieldValues(f: SchemaField<string>, value: SchemaValue | undefined): string[] {
  if (f.type === "toggle") return value ? ["true"] : [];
  return f.type === "list" ? schemaList(value) : texts([schemaText(f, value)]);
}

/** The first leaf the commit would miss, or the first set of leaves it refuses together; null when all pass. */
export function schemaLeavesProblem(
  sections: SchemaSection<string>[],
  values: Record<string, SchemaValue>,
  siblings: SchemaRaw[] = [],
): SchemaCheckIssue | null {
  for (const { fields, check } of sections) {
    const empty = fields.find((f) => f.required && fieldValues(f, values[schemaFieldKey(f)]).length === 0);
    if (empty) return { ...saveIssue("required"), path: empty.path };
    const issue = check?.((...path) => {
      const field = fields.find((f) => f.path.join(" ") === path.join(" "));
      if (!field) throw new Error(`no field for ${path.join(" ")}`);
      return fieldValues(field, values[schemaFieldKey(field)]);
    }, siblings);
    if (issue) return issue;
  }
  return null;
}

/**
 * The op that creates an entity the device does not have yet (`target` ends in its id), so one saved
 * with no field filled is created too; none for a loaded entity.
 */
export function schemaCreateOps(createOp: string | undefined, target: string[]): VrfBatchOperation[] {
  return createOp ? [{ op: `set_${createOp}`, value: target.join(",") }] : [];
}

/** The op that deletes one of the stored entities (`ids`) under `prefix`. */
export function schemaDeleteOps(
  group: { createOp: string; lastDeleteOp?: string },
  prefix: string[],
  id: string,
  ids: string[],
): VrfBatchOperation[] {
  return group.lastDeleteOp && ids.every((stored) => stored === id)
    ? [op(group.lastDeleteOp, prefix)]
    : [op(`delete_${group.createOp}`, [...prefix, id])];
}

/**
 * Batch ops for every field whose value differs from the loaded one. Deletes come first: a list has
 * one delete for the whole leaf, so a changed list is cleared and its values set again.
 */
export function buildSchemaOps(
  fields: SchemaField<string>[],
  prefix: string[],
  initial: Record<string, SchemaValue>,
  values: Record<string, SchemaValue>,
): VrfBatchOperation[] {
  const ops: VrfBatchOperation[] = [];
  for (const f of fields) {
    const key = schemaFieldKey(f);
    const cur = values[key];
    const orig = initial[key];
    const target = [...prefix, ...(f.args ?? [])];
    if (f.type === "toggle") {
      flag(ops, `set_${f.op}`, `delete_${f.op}`, Boolean(orig), Boolean(cur), target);
    } else if (f.type === "list") {
      const stored = schemaList(orig);
      const wanted = schemaList(cur);
      if (stored.length === wanted.length && wanted.every((v, i) => v === stored[i])) continue;
      if (stored.length > 0) ops.push(op(f.clearOp ?? `delete_${f.op}`, target));
      multi(ops, `set_${f.op}`, `delete_${f.op}`, [], wanted, { target });
    } else if (f.required) {
      requiredLeaf(ops, `set_${f.op}`, schemaText(f, orig), schemaText(f, cur), target);
    } else {
      leaf(ops, `set_${f.op}`, `delete_${f.op}`, schemaText(f, orig), schemaText(f, cur), target);
    }
  }
  return deletesFirst(ops);
}
