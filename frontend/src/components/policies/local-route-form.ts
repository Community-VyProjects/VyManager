/**
 * Form-only helpers of the local-route screen. Every emit and save check
 * lives in `@/lib/api/local-route-save-ops`.
 */

import type { LocalRouteCapabilitiesResponse, LocalRouteRule } from "@/lib/api/local-route";
import { emptyRuleForm, type LocalRouteRuleForm } from "@/lib/api/local-route-save-ops";
import { listedNames } from "@/lib/named-list-select-options";
import { nextRuleNumber } from "@/lib/rule-list";

/** The form of a new rule: a free number of the served range. */
export function startingRuleForm(ruleNumbers: number[], caps: LocalRouteCapabilitiesResponse): LocalRouteRuleForm {
  return emptyRuleForm(nextRuleNumber(ruleNumbers, caps.ranges.rule));
}

/** One item of the route target choice; `table` is the name a `tableName` item sets. */
interface TargetOption {
  id: string;
  target: "tableName" | "tableNumber" | "vrf";
  table: string;
}

/**
 * The targets this device offers: each served table name, a table number, and a VRF where the
 * device has one. A stored table name the device does not serve keeps its item.
 */
export function targetOptions(caps: LocalRouteCapabilitiesResponse, original: LocalRouteRule | null): TargetOption[] {
  const stored = original?.table && !/^\d+$/.test(original.table) ? original.table : "";
  const options: TargetOption[] = listedNames(caps.values.tables, stored).map((table) => ({
    id: `table-${table}`,
    target: "tableName",
    table,
  }));
  options.push({ id: "number", target: "tableNumber", table: "" });
  if (caps.features.vrf_support.supported) options.push({ id: "vrf", target: "vrf", table: "" });
  return options;
}

/** The id of the option the form holds, or "" while none is chosen. */
export function targetOptionId(form: LocalRouteRuleForm): string {
  if (form.target === "tableName") return `table-${form.table}`;
  if (form.target === "tableNumber") return "number";
  return form.target;
}

/** What the rule search reads: every value the table shows. */
export function ruleSearchText(rule: LocalRouteRule): string {
  return [
    String(rule.rule_number),
    ...rule.source_addresses,
    rule.source_port,
    ...rule.destination_addresses,
    rule.destination_port,
    rule.protocol,
    rule.fwmark,
    rule.inbound_interface,
    rule.table,
    rule.vrf,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}
