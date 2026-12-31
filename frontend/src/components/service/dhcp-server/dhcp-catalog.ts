import type {
  DHCPBatchOperation,
  DhcpCatalogLeaf,
  DhcpCatalogToken,
  DhcpCatalogValue,
  DhcpRoute,
} from "@/lib/api/dhcp-server";
import { flag, leaf, multi, requiredLeaf, texts, wholeLeaf } from "@/lib/save-ops";
import { rangeIssue, saveIssue, type SaveIssue } from "@/lib/save-issue";
import { isAsciiText, quoteIn } from "@/lib/validators/config-value";
import { isFqdn, isIPAddress, isIPv4AddressOrFqdn } from "@/lib/validators/ip-address";
import { isIPv4Address } from "@/lib/validators/ipv4-address";
import { isIPv4Prefix } from "@/lib/validators/ipv4-prefix";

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

/** What the lab validator of a leaf takes, the same on both versions and in every scope that has the leaf. */
const LEAF_SYNTAX: Partial<Record<DhcpCatalogToken, (value: string) => boolean>> = {
  "bootfile-name": (value) => isAsciiText(value, 253),
  "bootfile-server": isIPv4AddressOrFqdn,
  "capwap-controller": isIPv4Address,
  "default-router": isIPv4Address,
  "domain-name": isFqdn,
  "domain-search": isFqdn,
  "generated-prefix": isFqdn,
  "name-server": isIPv4Address,
  "ntp-server": isIPv4Address,
  "pop-server": isIPv4Address,
  "qualifying-suffix": isFqdn,
  "server-identifier": isIPv4Address,
  "smtp-server": isIPv4Address,
  "tftp-server-name": isIPv4AddressOrFqdn,
  "time-offset": (value) => /^-?[0-9]+$/.test(value),
  "time-server": isIPv4Address,
  "unifi-controller": isIPv4Address,
  "wins-server": isIPv4Address,
};

/** The first filled value its leaf refuses. A leaf with no validator takes any text without a quote. */
export function leafValueProblem(token: DhcpCatalogToken, values: string[]): CatalogValueProblem | null {
  const syntax = LEAF_SYNTAX[token];
  const value = texts(values).find((typed) => quoteIn(typed) !== null || (syntax && !syntax(typed)));
  return value === undefined ? null : { ...saveIssue("catalog.valueInvalid", { value }), token };
}

export type CatalogValueProblem = SaveIssue<"catalog.valueInvalid"> & { token: DhcpCatalogToken };

export type CatalogProblem =
  | SaveIssue<"catalog.routeIncomplete" | "catalog.routeTwice">
  | (SaveIssue<"rangeError"> & { token: DhcpCatalogToken })
  | CatalogValueProblem;

/** Why the device would refuse the catalog options, or null. A route row needs both parts; a blank one is nothing. */
export function catalogProblem(leaves: DhcpCatalogLeaf[], draft: CatalogDraft): CatalogProblem | null {
  for (const { token, kind, range } of leaves) {
    if (range) {
      const issue = rangeIssue("rangeError", asText(draft[token]), range);
      if (issue) return { ...issue, token };
    } else if (kind === "route") {
      const seen = new Set<string>();
      for (const route of asRoutes(draft[token])) {
        const [target, hop] = [route.prefix.trim(), route.next_hop.trim()];
        if (!target && !hop) continue;
        if (!target || !hop) return saveIssue("catalog.routeIncomplete");
        if (!isIPv4Prefix(target)) return { ...saveIssue("catalog.valueInvalid", { value: target }), token };
        if (!isIPAddress(hop)) return { ...saveIssue("catalog.valueInvalid", { value: hop }), token };
        if (seen.has(target)) return saveIssue("catalog.routeTwice", { value: target });
        seen.add(target);
      }
    } else if (kind !== "flag") {
      const bad = leafValueProblem(token, kind === "multi" ? asList(draft[token]) : [asText(draft[token])]);
      if (bad) return bad;
    }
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
