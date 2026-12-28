import type {
  BabelBatchOperation,
  BabelCapabilities,
  BabelConfig,
  BabelInterface,
  BabelParameters,
  BabelRangeKey,
  BabelRedistribute,
  DistributeListFilter,
  DistributeListInterfaceFilter,
} from "./babel";
import { inRange, wholeOrNull, type NumberRange } from "../validators/number-range";
import { hasWhitespaceOrControl } from "../validators/config-value";
import { isPlainName } from "../validators/tag-name";
import { flag, leaf, text, textOrNull } from "../save-ops";

type Op = BabelBatchOperation;
type Scalar = string | number | null | undefined;

export type BabelAddressFamily = "ipv4" | "ipv6";

// ============================================================================
// Normalizers. The save checks and the emit read values through these.
// ============================================================================

/** A stored number as form text; unset is empty. */
export function babelFormText(value: number | null | undefined): string {
  return value != null ? String(value) : "";
}

// ============================================================================
// Save checks. Bounds and value lists come from capabilities; without them the
// mapper's own check answers. A value the edit did not change is never checked,
// so a stored value never blocks an unrelated edit.
// ============================================================================

export type BabelProblemKey =
  | "selectInterface"
  | "interfaceExists"
  | "selectList"
  | "typeInvalid"
  | "splitHorizonInvalid"
  | "channelRange"
  | "helloIntervalRange"
  | "updateIntervalRange"
  | "rxcostRange"
  | "maxRttPenaltyRange"
  | "rttDecayRange"
  | "rttMinRange"
  | "rttMaxRange"
  | "diversityFactorRange"
  | "resendDelayRange"
  | "smoothingHalfLifeRange"
  | "protocolInvalid"
  | "accessListInvalid"
  | "accessList6Invalid"
  | "prefixListInvalid";

/** A keyed error under ``validation``; min and max fill a range message, value names the rejected text. */
export interface BabelProblem {
  key: BabelProblemKey;
  min?: number;
  max?: number;
  value?: string;
}

/** Values for a ``validation.*`` message. */
export function babelProblemArgs(problem: BabelProblem): { min: string; max: string; value: string } {
  return { min: String(problem.min ?? ""), max: String(problem.max ?? ""), value: problem.value ?? "" };
}

type Caps = Pick<BabelCapabilities, "ranges" | "features"> | null | undefined;

export function babelRange(caps: Pick<BabelCapabilities, "ranges"> | null | undefined, key: BabelRangeKey): NumberRange | null {
  const range = caps?.ranges?.[key];
  return range && typeof range.min === "number" && typeof range.max === "number" ? range : null;
}

function first(...problems: (BabelProblem | null)[]): BabelProblem | null {
  return problems.find((p) => p !== null) ?? null;
}

/** A changed numeric value outside its served range. Blank passes (that clears the leaf). */
function rangeProblem(caps: Caps, key: BabelRangeKey, problem: BabelProblemKey, before: Scalar, after: Scalar): BabelProblem | null {
  const trimmed = wholeOrNull(after);
  const range = babelRange(caps, key);
  if (trimmed === null || trimmed === wholeOrNull(before) || !range || inRange(trimmed, range)) return null;
  return { key: problem, min: range.min, max: range.max };
}

/** A changed value not in the capability list. */
function choiceProblem(allowed: string[] | undefined, problem: BabelProblemKey, before: Scalar, after: Scalar): BabelProblem | null {
  const trimmed = textOrNull(after);
  if (trimmed === null || trimmed === textOrNull(before) || !allowed || allowed.includes(trimmed)) return null;
  return { key: problem, value: trimmed };
}

// ============================================================================
// Interfaces
// ============================================================================

/** The interface form: numbers as typed text or as GET /config returns them. */
export interface BabelInterfaceDraft {
  name: string;
  type?: Scalar;
  channel?: Scalar;
  hello_interval?: Scalar;
  update_interval?: Scalar;
  rxcost?: Scalar;
  split_horizon?: Scalar;
  enable_timestamps: boolean;
  max_rtt_penalty?: Scalar;
  rtt_decay?: Scalar;
  rtt_min?: Scalar;
  rtt_max?: Scalar;
}

export type BabelInterfaceNumberField =
  | "hello_interval"
  | "update_interval"
  | "rxcost"
  | "max_rtt_penalty"
  | "rtt_decay"
  | "rtt_min"
  | "rtt_max";

/** Each numeric interface leaf, its served range and its range message. */
export const BABEL_INTERFACE_NUMBERS: readonly { field: BabelInterfaceNumberField; range: BabelRangeKey; problem: BabelProblemKey }[] = [
  { field: "hello_interval", range: "interval", problem: "helloIntervalRange" },
  { field: "update_interval", range: "interval", problem: "updateIntervalRange" },
  { field: "rxcost", range: "rxcost", problem: "rxcostRange" },
  { field: "max_rtt_penalty", range: "max_rtt_penalty", problem: "maxRttPenaltyRange" },
  { field: "rtt_decay", range: "decay", problem: "rttDecayRange" },
  { field: "rtt_min", range: "rtt", problem: "rttMinRange" },
  { field: "rtt_max", range: "rtt", problem: "rttMaxRange" },
];

/** A channel keyword, or a number inside the served channel range. */
function channelProblem(caps: Caps, before: Scalar, after: Scalar): BabelProblem | null {
  const trimmed = wholeOrNull(after);
  if (trimmed === null || trimmed === wholeOrNull(before) || !caps) return null;
  if (caps.features?.interfaces?.channel_keywords?.includes(trimmed)) return null;
  const range = babelRange(caps, "channel");
  if (!range || inRange(trimmed, range)) return null;
  return { key: "channelRange", min: range.min, max: range.max };
}

export function babelInterfaceProblem(
  original: BabelInterface | null,
  updated: BabelInterfaceDraft,
  caps: Caps,
  configured: string[] = [],
): BabelProblem | null {
  const name = text(updated.name);
  if (!name) return { key: "selectInterface" };
  if (original === null && configured.map(text).includes(name)) return { key: "interfaceExists", value: name };
  const values = caps?.features?.interfaces;
  return first(
    choiceProblem(values?.type_values, "typeInvalid", original?.type, updated.type),
    channelProblem(caps, original?.channel, updated.channel),
    choiceProblem(values?.split_horizon_values, "splitHorizonInvalid", original?.split_horizon, updated.split_horizon),
    ...BABEL_INTERFACE_NUMBERS.map(({ field, range, problem }) =>
      rangeProblem(caps, range, problem, original?.[field], updated[field])),
  );
}

/** Ops for one interface; ``original`` is null on create. The interface node itself is never re-created. */
export function babelInterfaceOps(original: BabelInterface | null, updated: BabelInterfaceDraft): Op[] {
  const ops: Op[] = [];
  const name = text(original?.name ?? updated.name);
  if (original === null) ops.push({ op: "set_interface", value: name });
  const choice = (field: "type" | "split_horizon") =>
    leaf(ops, `set_interface_${field}`, `delete_interface_${field}`,
      textOrNull(original?.[field]), textOrNull(updated[field]), name);
  const number = (field: BabelInterfaceNumberField | "channel") =>
    leaf(ops, `set_interface_${field}`, `delete_interface_${field}`,
      wholeOrNull(original?.[field]), wholeOrNull(updated[field]), name);
  choice("type");
  number("channel");
  number("hello_interval");
  number("update_interval");
  number("rxcost");
  choice("split_horizon");
  flag(ops, "set_interface_enable_timestamps", "delete_interface_enable_timestamps",
    original?.enable_timestamps, updated.enable_timestamps, name);
  number("max_rtt_penalty");
  number("rtt_decay");
  number("rtt_min");
  number("rtt_max");
  return ops;
}

// ============================================================================
// Parameters
// ============================================================================

export interface BabelParametersDraft {
  diversity: boolean;
  diversity_factor?: Scalar;
  resend_delay?: Scalar;
  smoothing_half_life?: Scalar;
}

export function babelParametersProblem(original: BabelParameters, updated: BabelParametersDraft, caps: Caps): BabelProblem | null {
  return first(
    rangeProblem(caps, "decay", "diversityFactorRange", original.diversity_factor, updated.diversity_factor),
    rangeProblem(caps, "interval", "resendDelayRange", original.resend_delay, updated.resend_delay),
    rangeProblem(caps, "smoothing_half_life", "smoothingHalfLifeRange", original.smoothing_half_life, updated.smoothing_half_life),
  );
}

export function babelParametersOps(original: BabelParameters, updated: BabelParametersDraft): Op[] {
  const ops: Op[] = [];
  flag(ops, "set_parameters_diversity", "delete_parameters_diversity", original.diversity, updated.diversity);
  for (const field of ["diversity_factor", "resend_delay", "smoothing_half_life"] as const) {
    leaf(ops, `set_parameters_${field}`, `delete_parameters_${field}`,
      wholeOrNull(original[field]), wholeOrNull(updated[field]));
  }
  return ops;
}

// ============================================================================
// Redistribute
// ============================================================================

const FAMILIES: readonly BabelAddressFamily[] = ["ipv4", "ipv6"];

function protocolSet(values: string[]): Set<string> {
  return new Set(values.map(text).filter(Boolean));
}

export function babelRedistributeProblem(original: BabelRedistribute, updated: BabelRedistribute, caps: Caps): BabelProblem | null {
  const protocols = caps?.features?.redistribute?.protocols;
  if (!protocols) return null;
  for (const af of FAMILIES) {
    const before = protocolSet(original[af]);
    for (const proto of protocolSet(updated[af])) {
      if (!before.has(proto) && !protocols[af].includes(proto)) return { key: "protocolInvalid", value: proto };
    }
  }
  return null;
}

/** Delete the sources that were unticked and set the new ones; kept sources send nothing. */
export function babelRedistributeOps(original: BabelRedistribute, updated: BabelRedistribute): Op[] {
  const ops: Op[] = [];
  for (const af of FAMILIES) {
    const before = protocolSet(original[af]);
    const after = protocolSet(updated[af]);
    for (const proto of before) {
      if (!after.has(proto)) ops.push({ op: `delete_redistribute_${af}`, value: proto });
    }
    for (const proto of after) {
      if (!before.has(proto)) ops.push({ op: `set_redistribute_${af}`, value: proto });
    }
  }
  return ops;
}

// ============================================================================
// Distribute lists
// ============================================================================

const LIST_FIELDS = ["access_list_in", "access_list_out", "prefix_list_in", "prefix_list_out"] as const;
type ListField = (typeof LIST_FIELDS)[number];

/** A changed list name the mapper would refuse for this family and direction. */
function listNameProblem(af: BabelAddressFamily, field: ListField, caps: Caps, before: Scalar, after: Scalar): BabelProblem | null {
  const trimmed = field.startsWith("access") && af === "ipv4" ? wholeOrNull(after) : textOrNull(after);
  const stored = field.startsWith("access") && af === "ipv4" ? wholeOrNull(before) : textOrNull(before);
  if (trimmed === null || trimmed === stored) return null;
  if (field.startsWith("prefix")) return isPlainName(trimmed) ? null : { key: "prefixListInvalid", value: trimmed };
  // access-list6 is a free text tag, sent as one CLI word.
  if (af === "ipv6") return hasWhitespaceOrControl(trimmed) ? { key: "accessList6Invalid", value: trimmed } : null;
  const range = babelRange(caps, "access_list");
  if (!range || inRange(trimmed, range)) return null;
  return { key: "accessListInvalid", value: trimmed, min: range.min, max: range.max };
}

function listValue(af: BabelAddressFamily, field: ListField, value: Scalar): string | null {
  return field.startsWith("access") && af === "ipv4" ? wholeOrNull(value) : textOrNull(value);
}

function filterProblem(af: BabelAddressFamily, original: DistributeListFilter | null, updated: DistributeListFilter, caps: Caps) {
  return first(...LIST_FIELDS.map((field) => listNameProblem(af, field, caps, original?.[field], updated[field])));
}

export interface BabelDistributeListGlobalsDraft {
  ipv4: DistributeListFilter;
  ipv6: DistributeListFilter;
}

export function babelDistributeListGlobalsProblem(
  original: BabelDistributeListGlobalsDraft,
  updated: BabelDistributeListGlobalsDraft,
  caps: Caps,
): BabelProblem | null {
  return first(...FAMILIES.map((af) => filterProblem(af, original[af], updated[af], caps)));
}

function babelDistributeListGlobalOps(
  af: BabelAddressFamily,
  original: DistributeListFilter,
  updated: DistributeListFilter,
): Op[] {
  const ops: Op[] = [];
  for (const field of LIST_FIELDS) {
    leaf(ops, `set_distribute_list_${af}_${field}`, `delete_distribute_list_${af}_${field}`,
      listValue(af, field, original[field]), listValue(af, field, updated[field]));
  }
  return ops;
}

/** IPv4 and IPv6 global filters, one commit. */
export function babelDistributeListGlobalsOps(
  original: BabelDistributeListGlobalsDraft,
  updated: BabelDistributeListGlobalsDraft,
): Op[] {
  return FAMILIES.flatMap((af) => babelDistributeListGlobalOps(af, original[af], updated[af]));
}

/** True when the per-interface filter names no list, so a save would emit nothing. */
export function babelDistributeListInterfaceEmpty(entry: DistributeListFilter): boolean {
  return LIST_FIELDS.every((field) => textOrNull(entry[field]) === null);
}

export function babelDistributeListInterfaceProblem(
  af: BabelAddressFamily,
  original: DistributeListInterfaceFilter | null,
  updated: DistributeListInterfaceFilter,
  caps: Caps,
  configured: string[] = [],
): BabelProblem | null {
  const iface = text(updated.interface);
  if (!iface) return { key: "selectInterface" };
  if (original === null) {
    if (configured.map(text).includes(iface)) return { key: "interfaceExists", value: iface };
    // An edit may clear every list (that deletes the entry); a new entry must name one.
    if (babelDistributeListInterfaceEmpty(updated)) return { key: "selectList" };
  }
  return filterProblem(af, original, updated, caps);
}

/**
 * Ops for one interface filter; ``original`` is null on create. The interface
 * tag is never re-created. An edit that clears all four lists deletes the
 * ``distribute-list <af> interface <if>`` node, which VyOS would otherwise leave bare.
 */
export function babelDistributeListInterfaceOps(
  af: BabelAddressFamily,
  original: DistributeListInterfaceFilter | null,
  updated: DistributeListInterfaceFilter,
): Op[] {
  const iface = text(original?.interface ?? updated.interface);
  if (original !== null && babelDistributeListInterfaceEmpty(updated)) {
    return babelDeleteOps.interfaceFilter(af, iface);
  }
  const ops: Op[] = [];
  for (const field of LIST_FIELDS) {
    leaf(ops, `set_distribute_list_${af}_iface_${field}`, `delete_distribute_list_${af}_iface_${field}`,
      listValue(af, field, original?.[field]), listValue(af, field, updated[field]), iface);
  }
  return ops;
}

// ============================================================================
// Whole-object deletes
// ============================================================================

export const babelDeleteOps = {
  interface: (name: string): Op[] => [{ op: "delete_interface", value: name }],
  interfaceFilter: (af: BabelAddressFamily, iface: string): Op[] => [
    { op: `delete_distribute_list_${af}_iface`, value: iface },
  ],
  all: (): Op[] => [{ op: "delete_babel" }],
};

// ============================================================================
// Page deletes
// ============================================================================

export type BabelDeleteKind = "interface" | "ipv4Filter" | "ipv6Filter" | "babel";

/** What a page delete removes; `name` is empty for the whole-protocol delete. */
export interface BabelDeleteSubject {
  kind: BabelDeleteKind;
  name: string;
}

/** True while the loaded config still holds the subject, so its confirm may stay open. */
export function babelDeleteSubjectPresent(config: BabelConfig, subject: BabelDeleteSubject): boolean {
  const { name } = subject;
  switch (subject.kind) {
    case "interface": return config.interfaces.some((iface) => iface.name === name);
    case "ipv4Filter": return config.distribute_list.ipv4_interfaces.some((entry) => entry.interface === name);
    case "ipv6Filter": return config.distribute_list.ipv6_interfaces.some((entry) => entry.interface === name);
    case "babel": return config.configured;
  }
}
