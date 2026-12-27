import type { VrfBatchOperation } from "./vrf";
import { withPendingValue } from "../multi-value-pending";
import { ANY_WHOLE, inRange, wholeText } from "../validators/number-range";

/** The parts of a schema field (components/vrf/schema FieldSpec) the save reads. */
export interface SchemaField {
  op: string;
  type: "text" | "number" | "select" | "toggle" | "list";
  path: string[];
  args?: string[];
  listClearAll?: boolean;
  signed?: boolean;
}

export type SchemaRaw = Record<string, unknown> | null | undefined;
export type SchemaValue = string | boolean | string[];

// Unique state key per field: fields can share an `op` but differ by `args`
// (the per-option generic DHCP setters).
export function schemaFieldKey(f: SchemaField): string {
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

export function initialSchemaValue(field: SchemaField, raw: SchemaRaw): SchemaValue {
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

/** The values with each list field's add-box text (held by field key) merged into its list. */
export function schemaValuesWithDrafts(
  fields: SchemaField[],
  values: Record<string, SchemaValue>,
  drafts: Record<string, string>,
): Record<string, SchemaValue> {
  const merged = { ...values };
  for (const f of fields) {
    if (f.type !== "list") continue;
    const key = schemaFieldKey(f);
    const list = values[key];
    merged[key] = withPendingValue(Array.isArray(list) ? list : [], drafts[key] ?? "");
  }
  return merged;
}

/** The one normaliser the change check and the emit read a value field through. */
function schemaText(f: SchemaField, value: SchemaValue | undefined): string {
  const text = String(value ?? "").trim();
  if (f.type !== "number") return text;
  if (!f.signed || !/^-\d+$/.test(text)) return wholeText(text);
  const digits = wholeText(text.slice(1));
  return digits === "0" ? digits : `-${digits}`;
}

/** First number field whose text is not a whole number, or null. */
export function schemaNumberProblem<F extends SchemaField>(fields: F[], values: Record<string, SchemaValue>): F | null {
  const refused = (f: F) => {
    const text = schemaText(f, values[schemaFieldKey(f)]);
    return !inRange(f.signed ? text.replace(/^-(?=\d)/, "") : text, ANY_WHOLE);
  };
  return fields.find((f) => f.type === "number" && refused(f)) ?? null;
}

function schemaList(value: SchemaValue | undefined): string[] {
  return Array.isArray(value) ? value.map((v) => v.trim()).filter(Boolean) : [];
}

function unchanged(f: SchemaField, cur: SchemaValue | undefined, orig: SchemaValue | undefined): boolean {
  if (f.type === "toggle") return Boolean(cur) === Boolean(orig);
  if (f.type === "list") {
    const a = schemaList(cur);
    const b = schemaList(orig);
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return schemaText(f, cur) === schemaText(f, orig);
}

/**
 * The op that creates an entity the device does not have yet (`target` ends in its id), so one saved
 * with no field filled is created too; none for a loaded entity.
 */
export function schemaCreateOps(createOp: string | undefined, target: string[]): VrfBatchOperation[] {
  return createOp ? [{ op: `set_${createOp}`, value: target.join(",") }] : [];
}

/**
 * Batch ops for every field whose value differs from the loaded one. Deletes
 * come first: a clear-all list delete removes the whole leaf, and running it
 * after the re-adds would remove the values just set.
 */
export function buildSchemaOps(
  fields: SchemaField[],
  prefix: string[],
  initial: Record<string, SchemaValue>,
  values: Record<string, SchemaValue>,
): VrfBatchOperation[] {
  const deletes: VrfBatchOperation[] = [];
  const sets: VrfBatchOperation[] = [];
  for (const f of fields) {
    const key = schemaFieldKey(f);
    const cur = values[key];
    const orig = initial[key];
    if (unchanged(f, cur, orig)) continue;
    const argv = [...prefix, ...(f.args ?? [])];
    if (f.type === "toggle") {
      if (cur) sets.push({ op: `set_${f.op}`, value: argv.join(",") });
      else deletes.push({ op: `delete_${f.op}`, value: argv.join(",") });
    } else if (f.type === "list") {
      const list = schemaList(cur);
      const origList = schemaList(orig);
      if (f.listClearAll) {
        // Delete clears the whole leaf → clear then re-add.
        deletes.push({ op: `delete_${f.op}`, value: argv.join(",") });
        for (const v of list) sets.push({ op: `set_${f.op}`, value: [...argv, v].join(",") });
      } else {
        // Per-value add/remove.
        for (const v of origList) {
          if (!list.includes(v)) deletes.push({ op: `delete_${f.op}`, value: [...argv, v].join(",") });
        }
        for (const v of list) {
          if (!origList.includes(v)) sets.push({ op: `set_${f.op}`, value: [...argv, v].join(",") });
        }
      }
    } else {
      const str = schemaText(f, cur);
      if (str) sets.push({ op: `set_${f.op}`, value: [...argv, str].join(",") });
      else deletes.push({ op: `delete_${f.op}`, value: argv.join(",") });
    }
  }
  return [...deletes, ...sets];
}
