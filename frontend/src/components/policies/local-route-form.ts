/**
 * Draft, validation and submit logic for the unified local-route modal.
 *
 * Create sends the fields the operator filled in. Update diffs the draft
 * against the stored record so a cleared field emits null (delete) and an
 * untouched one is not rewritten. The write target is the stored rule
 * number, never the draft. __none__ on the interface select is empty.
 */

import {
  localRouteService,
  LocalRouteService,
  type LocalRouteRule,
} from "@/lib/api/local-route";
import type { VyOSResponse } from "@/lib/types/api";
import { isIPv4Address } from "@/lib/validators/ipv4-address";
import { isIPv4Prefix } from "@/lib/validators/ipv4-prefix";
import { isIPv6Address } from "@/lib/validators/ipv6-address";
import { isIPv6Prefix } from "@/lib/validators/ipv6-prefix";
import { inRange } from "@/lib/validators/number-range";

export interface LocalRouteDraft {
  ruleNumber: number;
  source: string;
  destination: string;
  inboundInterface: string;
  fwmark: string;
  protocol: string;
  sourcePort: string;
  destinationPort: string;
  routingType: "table" | "vrf";
  table: string;
  vrf: string;
}

export const emptyLocalRouteDraft = (): LocalRouteDraft => ({
  ruleNumber: 100,
  source: "",
  destination: "",
  inboundInterface: "",
  fwmark: "",
  protocol: "",
  sourcePort: "",
  destinationPort: "",
  routingType: "table",
  table: "",
  vrf: "",
});

const ifaceValue = (value: string): string =>
  value === "__none__" ? "" : value;

export function localRouteDraftFrom(current: LocalRouteRule): LocalRouteDraft {
  const draft = emptyLocalRouteDraft();
  draft.ruleNumber = current.rule_number;
  draft.source = current.source ?? "";
  draft.destination = current.destination ?? "";
  draft.inboundInterface = current.inbound_interface ?? "";
  draft.fwmark = current.fwmark ?? "";
  draft.protocol = current.protocol ?? "";
  draft.sourcePort = current.source_port ?? "";
  draft.destinationPort = current.destination_port ?? "";
  if (current.vrf) {
    draft.routingType = "vrf";
    draft.vrf = current.vrf;
  } else {
    draft.routingType = "table";
    draft.table = current.table ?? "";
  }
  return draft;
}

export function nextRuleNumber(rules: { rule_number: number }[]): number {
  if (rules.length === 0) return 100;
  return Math.max(...rules.map((r) => r.rule_number)) + 1;
}

/**
 * A `source address` / `destination address` the lab takes: an address or a prefix with no host
 * bits of the rule's family (`ipv4-address | ipv4-prefix`, `ipv6-address | ipv6-prefix`). The
 * value is checked trimmed, as the emit sends it.
 */
function isRuleAddress(text: string, ruleType: "ipv4" | "ipv6"): boolean {
  if (ruleType === "ipv4") return text.includes("/") ? isIPv4Prefix(text) : isIPv4Address(text);
  return text.includes("/") ? isIPv6Prefix(text) : isIPv6Address(text);
}

/** Message key (under `localRoute.validation`) plus its values. */
export type LocalRouteError =
  | {
      key:
        | "tableRequired"
        | "tableRange"
        | "vrfRequired"
        | "matchRequired"
        | "fwmarkRange"
        | "sourcePortRange"
        | "destinationPortRange";
    }
  | { key: "invalidSource" | "invalidDestination"; values: { type: string } };

export function validateLocalRoute(
  draft: LocalRouteDraft,
  ruleType: "ipv4" | "ipv6",
): LocalRouteError | null {
  // Read every field the way buildLocalRouteCreate/Update emit it (trimmed).
  const table = draft.table.trim();
  const vrf = draft.vrf.trim();
  const source = draft.source.trim();
  const destination = draft.destination.trim();
  const fwmark = draft.fwmark.trim();
  const protocol = draft.protocol.trim();
  const sourcePort = draft.sourcePort.trim();
  const destinationPort = draft.destinationPort.trim();

  if (draft.routingType === "table") {
    if (!table) {
      return { key: "tableRequired" };
    }
    if (table !== "main" && !inRange(table, { min: 1, max: 200 })) {
      return { key: "tableRange" };
    }
  } else if (!vrf) {
    return { key: "vrfRequired" };
  }

  const iface = ifaceValue(draft.inboundInterface).trim();
  if (!source && !destination && !iface && !fwmark && !protocol && !sourcePort && !destinationPort) {
    return { key: "matchRequired" };
  }

  if (source && !isRuleAddress(source, ruleType)) {
    return { key: "invalidSource", values: { type: ruleType.toUpperCase() } };
  }
  if (destination && !isRuleAddress(destination, ruleType)) {
    return { key: "invalidDestination", values: { type: ruleType.toUpperCase() } };
  }
  if (fwmark && !inRange(fwmark, { min: 1, max: 2147483647 })) {
    return { key: "fwmarkRange" };
  }
  if (sourcePort && !inRange(sourcePort, { min: 1, max: 65535 })) {
    return { key: "sourcePortRange" };
  }
  if (destinationPort && !inRange(destinationPort, { min: 1, max: 65535 })) {
    return { key: "destinationPortRange" };
  }
  return null;
}

const optional = (value: string): string | undefined => value.trim() || undefined;
const nullable = (value: string): string | null => value.trim() || null;

export function buildLocalRouteCreate(draft: LocalRouteDraft): Partial<LocalRouteRule> {
  const iface = ifaceValue(draft.inboundInterface);
  return {
    source: optional(draft.source),
    destination: optional(draft.destination),
    inbound_interface: optional(iface),
    fwmark: optional(draft.fwmark),
    protocol: optional(draft.protocol),
    source_port: optional(draft.sourcePort),
    destination_port: optional(draft.destinationPort),
    table: draft.routingType === "table" ? optional(draft.table) : undefined,
    vrf: draft.routingType === "vrf" ? optional(draft.vrf) : undefined,
  };
}

export function buildLocalRouteUpdate(
  draft: LocalRouteDraft,
  current: LocalRouteRule,
): Partial<LocalRouteRule> | null {
  const updated: Partial<LocalRouteRule> = {};
  const iface = ifaceValue(draft.inboundInterface);
  if (draft.source.trim() !== (current.source || "")) updated.source = nullable(draft.source);
  if (draft.destination.trim() !== (current.destination || "")) updated.destination = nullable(draft.destination);
  if (iface !== (current.inbound_interface || "")) updated.inbound_interface = nullable(iface);
  if (draft.fwmark.trim() !== (current.fwmark || "")) updated.fwmark = nullable(draft.fwmark);
  if (draft.protocol.trim() !== (current.protocol || "")) updated.protocol = nullable(draft.protocol);
  if (draft.sourcePort.trim() !== (current.source_port || "")) updated.source_port = nullable(draft.sourcePort);
  if (draft.destinationPort.trim() !== (current.destination_port || "")) {
    updated.destination_port = nullable(draft.destinationPort);
  }
  const nextTable = draft.routingType === "table" ? draft.table.trim() : "";
  const nextVrf = draft.routingType === "vrf" ? draft.vrf.trim() : "";
  if (nextTable !== (current.table || "")) updated.table = nextTable || null;
  if (nextVrf !== (current.vrf || "")) updated.vrf = nextVrf || null;
  return Object.keys(updated).length > 0 ? updated : null;
}

export function submitLocalRouteCreate(
  draft: LocalRouteDraft,
  ruleType: "ipv4" | "ipv6",
  service: LocalRouteService = localRouteService,
): Promise<VyOSResponse> {
  return service.createRule(draft.ruleNumber, ruleType, buildLocalRouteCreate(draft));
}

export async function submitLocalRouteUpdate(
  current: LocalRouteRule,
  draft: LocalRouteDraft,
  ruleType: "ipv4" | "ipv6",
  service: LocalRouteService = localRouteService,
): Promise<VyOSResponse | null> {
  const config = buildLocalRouteUpdate(draft, current);
  if (!config) return null;
  return service.updateRule(current.rule_number, ruleType, config);
}
