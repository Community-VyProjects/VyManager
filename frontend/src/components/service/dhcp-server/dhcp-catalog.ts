import type {
  DHCPBatchOperation,
  DhcpCatalogLeaf,
  DhcpCatalogToken,
  DhcpCatalogValue,
  DhcpRoute,
} from "@/lib/api/dhcp-server";
import { flag, leaf, multi, requiredLeaf, texts, wholeLeaf } from "@/lib/save-ops";
import { rangeIssue } from "@/lib/save-issue";

export type CatalogDraft = Record<string, DhcpCatalogValue>;

function prefix(childId: string | undefined, spec: string): string {
  return childId ? `${childId}|${spec}` : spec;
}

function asText(value: DhcpCatalogValue | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function asList(value: DhcpCatalogValue | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return texts(value.filter((item): item is string => typeof item === "string"));
}

function asRoutes(value: DhcpCatalogValue | undefined): DhcpRoute[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is DhcpRoute => typeof item === "object" && item !== null && "prefix" in item);
}

function asFlag(value: DhcpCatalogValue | undefined): boolean {
  return value === true;
}

export function emptyCatalogDraft(leaves: DhcpCatalogLeaf[]): CatalogDraft {
  const draft: CatalogDraft = {};
  for (const leaf of leaves) {
    if (leaf.kind === "flag") draft[leaf.token] = false;
    else if (leaf.kind === "multi" || leaf.kind === "route") draft[leaf.token] = [];
    else draft[leaf.token] = "";
  }
  return draft;
}

export function catalogDraftFrom(
  leaves: DhcpCatalogLeaf[],
  stored: Record<string, DhcpCatalogValue> | undefined,
): CatalogDraft {
  const draft = emptyCatalogDraft(leaves);
  if (!stored) return draft;
  for (const leaf of leaves) {
    const value = stored[leaf.token];
    if (value === undefined) continue;
    draft[leaf.token] = value;
  }
  return draft;
}

export function keptListValues(value: DhcpCatalogValue | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function editMultiRow(values: string[], index: number, nextValue: string): string[] {
  const rows = values.length === 0 ? [""] : values;
  const next = [...rows];
  next[index] = nextValue;
  return next;
}

/** The first number outside the range its leaf carries: the leaf's token and that range. */
export function catalogRangeProblem(
  leaves: DhcpCatalogLeaf[],
  draft: CatalogDraft,
): { token: DhcpCatalogToken; min: number; max: number } | null {
  for (const { token, range } of leaves) {
    if (range && rangeIssue("rangeError", asText(draft[token]), range)) return { token, ...range };
  }
  return null;
}

export function catalogOps(
  setOp: string,
  deleteOp: string,
  leaves: DhcpCatalogLeaf[],
  original: CatalogDraft,
  draft: CatalogDraft,
  childId?: string,
): DHCPBatchOperation[] {
  const operations: DHCPBatchOperation[] = [];
  for (const field of leaves) {
    const before = original[field.token];
    const after = draft[field.token];
    const target = childId ? [childId, field.token] : [field.token];
    if (field.kind === "flag") {
      flag(operations, setOp, deleteOp, asFlag(before), asFlag(after), target, "|");
      continue;
    }
    if (field.kind === "multi") {
      multi(operations, setOp, deleteOp, asList(before), asList(after), { target, separator: "|" });
      continue;
    }
    if (field.kind === "route") {
      const prev = asRoutes(before);
      const next = asRoutes(after).filter((route) => route.prefix.trim() && route.next_hop.trim());
      const nextByPrefix = new Map(next.map((route) => [route.prefix.trim(), route.next_hop.trim()]));
      for (const route of prev) {
        const prefixKey = route.prefix.trim();
        if (!nextByPrefix.has(prefixKey)) {
          operations.push({ op: deleteOp, value: prefix(childId, `${field.token}|${prefixKey}`) });
        }
      }
      for (const route of next) {
        const prefixKey = route.prefix.trim();
        const previous = prev.find((item) => item.prefix.trim() === prefixKey);
        requiredLeaf(operations, setOp, previous?.next_hop, route.next_hop, [...target, prefixKey], "|");
      }
      continue;
    }
    const scalar = field.range ? wholeLeaf : leaf;
    scalar(operations, setOp, deleteOp, asText(before), asText(after), target, "|");
  }
  return operations;
}

export function catalogCreateOps(
  setOp: string,
  leaves: DhcpCatalogLeaf[],
  draft: CatalogDraft,
  childId?: string,
): DHCPBatchOperation[] {
  return catalogOps(setOp, setOp, leaves, emptyCatalogDraft(leaves), draft, childId).filter(
    (op) => op.op === setOp,
  );
}
