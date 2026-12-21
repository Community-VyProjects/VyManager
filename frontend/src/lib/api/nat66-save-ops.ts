import type {
  NAT66BatchOperation,
  NAT66DestinationRule,
  NAT66RuleGroup,
  NAT66RuleMatch,
  NAT66SourceRule,
} from "./nat66";
import { isPortProtocol } from "../validators/port-protocol";
import { isPortMulti, isPortOrRange } from "../validators/port-multi";
import { utf8Length } from "../validators/utf8-length";
import { firstFreeNumber, type NumberRange } from "../validators/number-range";

/** `description` is `.{0,255}`, counted in UTF-8 bytes. */
export const NAT66_DESCRIPTION_MAX = 255;

/** `nat66 source|destination rule <n>`: u32 1-999999 on both labs. */
export const NAT66_RULE_RANGE: NumberRange = { min: 1, max: 999999 };
/** First number a new rule gets (rules compact to 100, 101, ... on delete). */
export const NAT66_FIRST_RULE = 100;

/** First free rule number from 100 upward; null when every number up to the lab maximum is used. */
export function nextNAT66RuleNumber(rules: readonly { rule_number: number }[]): number | null {
  return firstFreeNumber(rules.map((rule) => rule.rule_number), NAT66_FIRST_RULE, NAT66_RULE_RANGE);
}

export type NAT66RuleType = "source" | "destination";
export type NAT66Side = "source" | "destination";

/** Group matches of which 1.5 verify allows one per side. */
const EXCLUSIVE_GROUPS: readonly (keyof NAT66RuleGroup)[] = ["address_group", "domain_group", "network_group"];

/** One side (source or destination) of a rule as the dialog edits it. */
export interface NAT66SideFields {
  /** ``prefix`` on source rules, ``address`` on destination rules. */
  match: string;
  port: string;
  /** Group name per group match; "" for none, absent when the dialog never loaded it. */
  groups: NAT66RuleGroup;
}

export interface NAT66RuleFields {
  description: string;
  /** "" leaves the protocol unset (the lab default, all). */
  protocol: string;
  interfaceName: string;
  source: NAT66SideFields;
  destination: NAT66SideFields;
  /** ``masquerade`` or an IPv6 address/prefix. */
  translationAddress: string;
  translationPort: string;
  disable: boolean;
  exclude: boolean;
  log: boolean;
}

export type NAT66RuleProblem =
  | "translationRequired"
  | "oneAddressGroup"
  | "descriptionTooLong"
  | "portListInvalid"
  | "portInvalid";

/** Text leaf as both the save check and the emit read it. */
function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** Client key of a CLI group type: ``address-group`` -> ``address_group``. */
export function groupKey(groupType: string): keyof NAT66RuleGroup {
  return groupType.replace(/-/g, "_") as keyof NAT66RuleGroup;
}

/** Port values the emit sends: blank when the protocol has no ports. */
function effectivePort(fields: NAT66RuleFields, value: string): string {
  return isPortProtocol(fields.protocol) ? text(value) : "";
}

function effectiveGroup(fields: NAT66RuleFields, key: keyof NAT66RuleGroup, value: string | null | undefined): string {
  if (key === "port_group" && !isPortProtocol(fields.protocol)) return "";
  return text(value);
}

/** Optional value leaf: a set replaces it, a cleared field deletes it. */
function leaf(
  ops: NAT66BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string | null | undefined,
  after: string,
): void {
  const value = text(after);
  if (value === text(before)) return;
  ops.push(value ? { op: setOp, value } : { op: deleteOp });
}

function flag(
  ops: NAT66BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: boolean,
  after: boolean,
): void {
  if (after && !before) ops.push({ op: setOp });
  else if (!after && before) ops.push({ op: deleteOp });
}

/** Blank side fields: no group match is touched until the user picks one. */
export function emptySide(): NAT66SideFields {
  return { match: "", port: "", groups: {} };
}

/** Side fields loaded from a parsed rule side. */
export function sideFields(
  side: NAT66RuleMatch | null | undefined,
  matchKey: "prefix" | "address",
): NAT66SideFields {
  return {
    match: side?.[matchKey] ?? "",
    port: side?.port ?? "",
    groups: { ...(side?.group ?? {}) },
  };
}

/** The value the save sends when it differs from the stored one; null when unchanged or cleared. */
function changed(before: string | null | undefined, after: string): string | null {
  const value = text(after);
  return value && value !== text(before) ? value : null;
}

/**
 * A rule the lab commit would reject: both rule types need a translation
 * address unless they are exclude rules (1.4 and 1.5), and 1.5 allows one
 * address, domain or network group per side. A description takes 255 bytes,
 * a match port is a `port-multi` list and the translation port a port or range;
 * only values the save adds or changes are checked.
 */
export function nat66RuleProblem(
  fields: NAT66RuleFields,
  current: NAT66SourceRule | NAT66DestinationRule | null = null,
): NAT66RuleProblem | null {
  if (!fields.exclude && !text(fields.translationAddress)) {
    return "translationRequired";
  }
  for (const side of [fields.source, fields.destination]) {
    const exclusive = EXCLUSIVE_GROUPS.filter((key) => effectiveGroup(fields, key, side.groups[key]));
    if (exclusive.length > 1) return "oneAddressGroup";
  }
  const description = changed(current?.description, fields.description);
  if (description !== null && utf8Length(description) > NAT66_DESCRIPTION_MAX) return "descriptionTooLong";
  for (const side of ["source", "destination"] as const) {
    const port = changed(current?.[side]?.port, effectivePort(fields, fields[side].port));
    if (port !== null && !isPortMulti(port)) return "portListInvalid";
  }
  const translationPort = changed(current?.translation?.port, effectivePort(fields, fields.translationPort));
  if (translationPort !== null && !isPortOrRange(translationPort)) return "portInvalid";
  return null;
}

function sideOps(
  ops: NAT66BatchOperation[],
  ruleType: NAT66RuleType,
  side: NAT66Side,
  before: NAT66RuleMatch | null | undefined,
  fields: NAT66RuleFields,
  groupTypes: readonly string[],
): void {
  const prefix = `${ruleType}_rule_${side}`;
  const matchKey = ruleType === "source" ? "prefix" : "address";
  const after = fields[side];
  leaf(ops, `set_${prefix}_${matchKey}`, `delete_${prefix}_${matchKey}`, before?.[matchKey], after.match);
  leaf(ops, `set_${prefix}_port`, `delete_${prefix}_port`, before?.port, effectivePort(fields, after.port));
  for (const type of groupTypes) {
    const key = groupKey(type);
    const raw = after.groups[key];
    if (raw === undefined) continue; // never loaded or picked in the dialog: leave it as it is
    const was = text(before?.group?.[key]);
    const now = effectiveGroup(fields, key, raw);
    if (now === was) continue;
    ops.push(
      now
        ? { op: `set_${prefix}_group`, value: `${type}:${now}` }
        : { op: `delete_${prefix}_group`, value: type },
    );
  }
}

/** Ops that turn `current` (null for a new rule) into `fields`. */
export function buildRuleUpdateOps(
  ruleType: NAT66RuleType,
  current: NAT66SourceRule | NAT66DestinationRule | null,
  fields: NAT66RuleFields,
  groupTypes: readonly string[],
): NAT66BatchOperation[] {
  const r = `${ruleType}_rule`;
  const ops: NAT66BatchOperation[] = [];
  const iface = ruleType === "source" ? "outbound" : "inbound";
  const currentIface =
    ruleType === "source"
      ? (current as NAT66SourceRule | null)?.outbound_interface
      : (current as NAT66DestinationRule | null)?.inbound_interface;
  leaf(ops, `set_${r}_description`, `delete_${r}_description`, current?.description, fields.description);
  leaf(ops, `set_${r}_protocol`, `delete_${r}_protocol`, current?.protocol, fields.protocol);
  leaf(ops, `set_${r}_${iface}_interface_name`, `delete_${r}_${iface}_interface_name`, currentIface, fields.interfaceName);
  sideOps(ops, ruleType, "source", current?.source, fields, groupTypes);
  sideOps(ops, ruleType, "destination", current?.destination, fields, groupTypes);
  leaf(
    ops,
    `set_${r}_translation_address`,
    `delete_${r}_translation_address`,
    current?.translation?.address,
    fields.translationAddress,
  );
  leaf(
    ops,
    `set_${r}_translation_port`,
    `delete_${r}_translation_port`,
    current?.translation?.port,
    effectivePort(fields, fields.translationPort),
  );
  flag(ops, `set_${r}_exclude`, `delete_${r}_exclude`, current?.exclude ?? false, fields.exclude);
  flag(ops, `set_${r}_log`, `delete_${r}_log`, current?.log ?? false, fields.log);
  flag(ops, `set_${r}_disable`, `delete_${r}_disable`, current?.disable ?? false, fields.disable);
  return ops;
}

export function buildRuleCreateOps(
  ruleType: NAT66RuleType,
  fields: NAT66RuleFields,
  groupTypes: readonly string[],
): NAT66BatchOperation[] {
  return [{ op: `set_${ruleType}_rule` }, ...buildRuleUpdateOps(ruleType, null, fields, groupTypes)];
}
