import type {
  BatchOperation,
  NAT64Prefix,
  NumericRange,
  RAPrefix,
  RARoute,
  RouterAdvertBatchGroup,
  RouterAdvertCapabilities,
  RouterAdvertFeatures,
  RouterAdvertInterface,
  RouterAdvertRangeKey,
} from "./router-advert";
import { outOfRange, parseWhole } from "./ndp-proxy-save-ops";
import { flag, leaf } from "./pim-save-ops";
import { canonicalPrefix } from "../validators/ip-address";
import { isIPv6Address } from "../validators/ipv6-address";
import { isIPv6Prefix } from "../validators/ipv6-prefix";

/** What `infinity` counts as when both labs compare lifetimes (the uint32 maximum). */
export const INFINITY_SECONDS = 4294967295;

/** The only prefix both labs accept `base-interface` on (1.5). */
export const BASE_INTERFACE_PREFIX = "::/64";

type Caps = Pick<RouterAdvertCapabilities, "features" | "values" | "ranges" | "defaults">;

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** A typed whole number as the text sent (leading zeros dropped); other text stays as typed so the check can reject it. */
function wholeText(value: string): string | null {
  const t = text(value);
  if (!t) return null;
  const n = parseWhole(t);
  return n === null || Number.isNaN(n) ? t : String(n);
}

function numberText(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : String(value);
}

/** A typed lifetime field: blank is unset, a whole number in range, or (when `keywords` is given) one of them. */
function lifetimeOutOfRange(value: string, range: NumericRange, keywords: readonly string[]): boolean {
  const t = text(value);
  if (!t || keywords.includes(t)) return false;
  return outOfRange(t, range);
}

/** Seconds a lifetime counts as in the lab's comparisons: unset is the default, a keyword is infinity. */
function lifetimeSeconds(value: string | null, fallback: string, keywords: readonly string[]): number {
  const t = value ?? fallback;
  return keywords.includes(t) ? INFINITY_SECONDS : Number(t);
}

/** The interval max the lab compares against: the typed value, else the default. NaN when the typed value is not a number. */
export function effectiveIntervalMax(intervalMax: string, caps: Pick<Caps, "defaults">): number {
  const n = parseWhole(intervalMax);
  return n === null ? Number(caps.defaults.interval_max) : n;
}

// ---------------------------------------------------------------------------
// Drafts (the modal's raw field values) and the one normalizer
// ---------------------------------------------------------------------------

export interface PrefixDraft {
  prefix: string;
  baseInterface: string;
  decrementLifetime: boolean;
  deprecatePrefix: boolean;
  noAutonomousFlag: boolean;
  noOnLinkFlag: boolean;
  validLifetime: string;
  preferredLifetime: string;
}

export interface RouteDraft {
  route: string;
  preference: string;
  validLifetime: string;
  noRemoveRoute: boolean;
}

export interface Nat64Draft {
  prefix: string;
  validLifetime: string;
}

export interface InterfaceDraft {
  name: string;
  defaultLifetime: string;
  defaultPreference: string;
  hopLimit: string;
  linkMtu: string;
  reachableTime: string;
  retransTimer: string;
  intervalMax: string;
  intervalMin: string;
  captivePortal: string;
  managedFlag: boolean;
  otherConfigFlag: boolean;
  noSendAdvert: boolean;
  noSendInterval: boolean;
  sourceAddress: string[];
  autoIgnore: string[];
  nameServer: string[];
  nameServerLifetime: string;
  dnssl: string[];
  prefixes: PrefixDraft[];
  routes: RouteDraft[];
  nat64Prefixes: Nat64Draft[];
}

/** The `multi:` leaves edited as chip lists. */
export type ListField = "sourceAddress" | "autoIgnore" | "nameServer" | "dnssl";
export const LIST_FIELDS: readonly ListField[] = ["sourceAddress", "autoIgnore", "nameServer", "dnssl"];

/** Text typed in a chip list's add box and not added yet. */
export type PendingText = Record<ListField, string>;

export function emptyPending(): PendingText {
  return { sourceAddress: "", autoIgnore: "", nameServer: "", dnssl: "" };
}

/** Compare key of a list value: IPv6 lists by `canonicalPrefix` (lowercased and expanded), DNSSL lowercased. */
export function listKey(field: ListField, value: string): string {
  return field === "dnssl" ? text(value).toLowerCase() : canonicalPrefix(value);
}

/** The draft with every add box's typed text added to its list (trimmed; a value already listed is not added twice). */
export function withPending(draft: InterfaceDraft, pending: PendingText): InterfaceDraft {
  const next = { ...draft };
  for (const field of LIST_FIELDS) {
    const value = text(pending[field]);
    if (!value) continue;
    const key = listKey(field, value);
    if (draft[field].some((v) => listKey(field, v) === key)) continue;
    next[field] = [...draft[field], value];
  }
  return next;
}

export function prefixDraft(prefix: RAPrefix | null): PrefixDraft {
  return {
    prefix: prefix?.prefix ?? "",
    baseInterface: prefix?.base_interface ?? "",
    decrementLifetime: prefix?.decrement_lifetime ?? false,
    deprecatePrefix: prefix?.deprecate_prefix ?? false,
    noAutonomousFlag: prefix?.no_autonomous_flag ?? false,
    noOnLinkFlag: prefix?.no_on_link_flag ?? false,
    validLifetime: prefix?.valid_lifetime ?? "",
    preferredLifetime: prefix?.preferred_lifetime ?? "",
  };
}

export function routeDraft(route: RARoute | null): RouteDraft {
  return {
    route: route?.route ?? "",
    preference: route?.route_preference ?? "",
    validLifetime: route?.valid_lifetime ?? "",
    noRemoveRoute: route?.no_remove_route ?? false,
  };
}

export function nat64Draft(nat64: NAT64Prefix | null): Nat64Draft {
  return { prefix: nat64?.prefix ?? "", validLifetime: nat64?.valid_lifetime ?? "" };
}

export function interfaceDraft(iface: RouterAdvertInterface | null): InterfaceDraft {
  return {
    name: iface?.name ?? "",
    defaultLifetime: iface?.default_lifetime ?? "",
    defaultPreference: iface?.default_preference ?? "",
    hopLimit: numberText(iface?.hop_limit) ?? "",
    linkMtu: numberText(iface?.link_mtu) ?? "",
    reachableTime: numberText(iface?.reachable_time) ?? "",
    retransTimer: numberText(iface?.retrans_timer) ?? "",
    intervalMax: numberText(iface?.interval_max) ?? "",
    intervalMin: numberText(iface?.interval_min) ?? "",
    captivePortal: iface?.captive_portal ?? "",
    managedFlag: iface?.managed_flag ?? false,
    otherConfigFlag: iface?.other_config_flag ?? false,
    noSendAdvert: iface?.no_send_advert ?? false,
    noSendInterval: iface?.no_send_interval ?? false,
    sourceAddress: [...(iface?.source_address ?? [])],
    autoIgnore: [...(iface?.auto_ignore ?? [])],
    nameServer: [...(iface?.name_server ?? [])],
    nameServerLifetime: numberText(iface?.name_server_lifetime) ?? "",
    dnssl: [...(iface?.dnssl ?? [])],
    prefixes: (iface?.prefixes ?? []).map(prefixDraft),
    routes: (iface?.routes ?? []).map(routeDraft),
    nat64Prefixes: (iface?.nat64_prefixes ?? []).map(nat64Draft),
  };
}

/** Trimmed, blank-free values, first text kept per compare key. */
function dedupe(field: ListField, values: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const value of values) {
    const t = text(value);
    if (t && !seen.has(listKey(field, t))) seen.set(listKey(field, t), t);
  }
  return [...seen.values()];
}

export function normalizePrefixDraft(draft: PrefixDraft): RAPrefix {
  return {
    prefix: text(draft.prefix),
    base_interface: text(draft.baseInterface) || null,
    decrement_lifetime: draft.decrementLifetime,
    deprecate_prefix: draft.deprecatePrefix,
    no_autonomous_flag: draft.noAutonomousFlag,
    no_on_link_flag: draft.noOnLinkFlag,
    valid_lifetime: wholeText(draft.validLifetime),
    preferred_lifetime: wholeText(draft.preferredLifetime),
  };
}

export function normalizeRouteDraft(draft: RouteDraft): RARoute {
  return {
    route: text(draft.route),
    route_preference: text(draft.preference) || null,
    valid_lifetime: wholeText(draft.validLifetime),
    no_remove_route: draft.noRemoveRoute,
  };
}

export function normalizeNat64Draft(draft: Nat64Draft): NAT64Prefix {
  return { prefix: text(draft.prefix), valid_lifetime: wholeText(draft.validLifetime) };
}

/** What the save check and the emit both read: trimmed text, whole numbers (blank is unset), deduplicated lists. */
export function normalizeInterfaceDraft(draft: InterfaceDraft): RouterAdvertInterface {
  return {
    name: text(draft.name),
    auto_ignore: dedupe("autoIgnore", draft.autoIgnore),
    captive_portal: text(draft.captivePortal) || null,
    default_lifetime: wholeText(draft.defaultLifetime),
    default_preference: text(draft.defaultPreference) || null,
    dnssl: dedupe("dnssl", draft.dnssl),
    hop_limit: parseWhole(draft.hopLimit),
    interval_max: parseWhole(draft.intervalMax),
    interval_min: parseWhole(draft.intervalMin),
    link_mtu: parseWhole(draft.linkMtu),
    managed_flag: draft.managedFlag,
    name_server: dedupe("nameServer", draft.nameServer),
    name_server_lifetime: parseWhole(draft.nameServerLifetime),
    nat64_prefixes: draft.nat64Prefixes.map(normalizeNat64Draft),
    no_send_advert: draft.noSendAdvert,
    no_send_interval: draft.noSendInterval,
    other_config_flag: draft.otherConfigFlag,
    prefixes: draft.prefixes.map(normalizePrefixDraft),
    reachable_time: parseWhole(draft.reachableTime),
    retrans_timer: parseWhole(draft.retransTimer),
    routes: draft.routes.map(normalizeRouteDraft),
    source_address: dedupe("sourceAddress", draft.sourceAddress),
  };
}

// ---------------------------------------------------------------------------
// Save checks (keys under `validation.` in the routerAdvert catalog)
// ---------------------------------------------------------------------------

export type RouterAdvertProblemKey =
  | "interfaceRequired"
  | "defaultLifetimeRange"
  | "hopLimitRange"
  | "intervalMaxRange"
  | "intervalMinRange"
  | "linkMtuRange"
  | "reachableTimeRange"
  | "retransTimerRange"
  | "sourceAddressInvalid"
  | "sourceAddressDuplicate"
  | "autoIgnoreInvalid"
  | "autoIgnoreDuplicate"
  | "nameServerInvalid"
  | "nameServerDuplicate"
  | "nameServerLimit"
  | "nameServerLifetimeRange"
  | "nameServerLifetimeBelowInterval"
  | "dnsslDuplicate"
  | "prefixRequired"
  | "prefixInvalid"
  | "prefixDuplicate"
  | "prefixValidLifetimeRange"
  | "prefixPreferredLifetimeRange"
  | "prefixLifetimeOrder"
  | "baseInterfacePrefix"
  | "routeRequired"
  | "routeInvalid"
  | "routeDuplicate"
  | "routeValidLifetimeRange"
  | "nat64Required"
  | "nat64Invalid"
  | "nat64Duplicate"
  | "nat64Length"
  | "nat64ValidLifetimeRange"
  | "nat64LifetimeBelowInterval";

/**
 * A keyed error; `values` fill the message (`{min}`/`{max}` come from the
 * capability ranges). `lists` are message values the component joins with the
 * catalog's separator, so this module stays free of display text.
 */
export interface RouterAdvertProblem {
  key: RouterAdvertProblemKey;
  values: Record<string, string | number>;
  lists?: Record<string, readonly (string | number)[]>;
}

function problem(key: RouterAdvertProblemKey, values: Record<string, string | number> = {}): RouterAdvertProblem {
  return { key, values };
}

/** The message values of a problem, each list joined with `separator`. */
export function problemValues(p: RouterAdvertProblem, separator: string): Record<string, string | number> {
  const joined = Object.fromEntries(Object.entries(p.lists ?? {}).map(([name, list]) => [name, list.join(separator)]));
  return { ...p.values, ...joined };
}

function rangeCheck(
  caps: Caps,
  value: string,
  rangeKey: RouterAdvertRangeKey,
  key: RouterAdvertProblemKey,
  extra: Record<string, string | number> = {}
): RouterAdvertProblem | null {
  const range = caps.ranges[rangeKey];
  return outOfRange(value, range) ? problem(key, { ...extra, min: range.min, max: range.max }) : null;
}

function lifetimeCheck(
  caps: Caps,
  value: string,
  rangeKey: RouterAdvertRangeKey,
  key: RouterAdvertProblemKey,
  extra: Record<string, string | number>
): RouterAdvertProblem | null {
  const range = caps.ranges[rangeKey];
  const keywords = caps.values.lifetime_keywords;
  return lifetimeOutOfRange(value, range, keywords)
    ? { key, values: { ...extra, min: range.min, max: range.max }, lists: { keywords } }
    : null;
}

/** Why a prefix row cannot be saved, or null. `others` are the interface's other prefixes. */
export function prefixProblem(row: PrefixDraft, others: readonly string[], caps: Caps): RouterAdvertProblem | null {
  const p = normalizePrefixDraft(row);
  if (!p.prefix) return problem("prefixRequired");
  if (!isIPv6Prefix(p.prefix)) return problem("prefixInvalid", { prefix: p.prefix });
  if (others.some((o) => canonicalPrefix(o) === canonicalPrefix(p.prefix))) return problem("prefixDuplicate", { prefix: p.prefix });
  const extra = { prefix: p.prefix };
  const range =
    lifetimeCheck(caps, row.validLifetime, "prefix_valid_lifetime", "prefixValidLifetimeRange", extra) ??
    lifetimeCheck(caps, row.preferredLifetime, "prefix_preferred_lifetime", "prefixPreferredLifetimeRange", extra);
  if (range) return range;
  const keywords = caps.values.lifetime_keywords;
  const valid = lifetimeSeconds(p.valid_lifetime, caps.defaults.prefix_valid_lifetime, keywords);
  const preferred = lifetimeSeconds(p.preferred_lifetime, caps.defaults.prefix_preferred_lifetime, keywords);
  if (valid < preferred) return problem("prefixLifetimeOrder", { prefix: p.prefix, valid, preferred });
  if (caps.features.prefix_base_interface && p.base_interface && p.prefix !== BASE_INTERFACE_PREFIX) {
    return problem("baseInterfacePrefix", { prefix: p.prefix, required: BASE_INTERFACE_PREFIX });
  }
  return null;
}

/** Why a route row cannot be saved, or null. `others` are the interface's other routes. */
export function routeProblem(row: RouteDraft, others: readonly string[], caps: Caps): RouterAdvertProblem | null {
  const r = normalizeRouteDraft(row);
  if (!r.route) return problem("routeRequired");
  if (!isIPv6Prefix(r.route)) return problem("routeInvalid", { route: r.route });
  if (others.some((o) => canonicalPrefix(o) === canonicalPrefix(r.route))) return problem("routeDuplicate", { route: r.route });
  return lifetimeCheck(caps, row.validLifetime, "route_valid_lifetime", "routeValidLifetimeRange", { route: r.route });
}

/**
 * Why a NAT64 prefix row cannot be saved, or null. `others` are the interface's
 * other NAT64 prefixes; `intervalMax` is the interface's typed interval max
 * (blank is the default). The valid lifetime takes a number only.
 */
export function nat64Problem(
  row: Nat64Draft,
  others: readonly string[],
  caps: Caps,
  intervalMax: string
): RouterAdvertProblem | null {
  const n = normalizeNat64Draft(row);
  if (!n.prefix) return problem("nat64Required");
  if (!isIPv6Prefix(n.prefix)) return problem("nat64Invalid", { prefix: n.prefix });
  const lengths = caps.values.nat64_prefix_lengths;
  if (!lengths.includes(Number(n.prefix.split("/")[1]))) {
    return { key: "nat64Length", values: { prefix: n.prefix }, lists: { lengths } };
  }
  if (others.some((o) => canonicalPrefix(o) === canonicalPrefix(n.prefix))) return problem("nat64Duplicate", { prefix: n.prefix });
  const range = rangeCheck(caps, row.validLifetime, "nat64prefix_valid_lifetime", "nat64ValidLifetimeRange", {
    prefix: n.prefix,
  });
  if (range) return range;
  const valid = Number(n.valid_lifetime ?? caps.defaults.nat64prefix_valid_lifetime);
  const interval = effectiveIntervalMax(intervalMax, caps);
  if (valid < interval) return problem("nat64LifetimeBelowInterval", { prefix: n.prefix, interval });
  return null;
}

function listProblem(
  field: ListField,
  values: readonly string[],
  valid: ((value: string) => boolean) | null,
  invalidKey: RouterAdvertProblemKey | null,
  duplicateKey: RouterAdvertProblemKey
): RouterAdvertProblem | null {
  const seen = new Set<string>();
  for (const raw of values) {
    const value = text(raw);
    if (!value) continue;
    if (valid && invalidKey && !valid(value)) return problem(invalidKey, { value });
    const key = listKey(field, value);
    if (seen.has(key)) return problem(duplicateKey, { value });
    seen.add(key);
  }
  return null;
}

/** Every row's tag text except the one at `index` (null: an add row, so every row). */
export function othersOf<T>(rows: readonly T[], index: number | null, pick: (row: T) => string): string[] {
  return rows.filter((_, i) => i !== index).map(pick);
}

/**
 * The first reason the interface cannot be saved, or null. Run it on
 * `withPending(draft, pending)` so text left in an add box is checked too.
 * Order follows the modal tabs: General, Prefixes, DNS, Routes & NAT64.
 */
export function interfaceProblem(draft: InterfaceDraft, caps: Caps): RouterAdvertProblem | null {
  if (!text(draft.name)) return problem("interfaceRequired");

  // default-lifetime: 0 (not a default router) or the range.
  if (parseWhole(draft.defaultLifetime) !== 0) {
    const range = rangeCheck(caps, draft.defaultLifetime, "default_lifetime", "defaultLifetimeRange");
    if (range) return range;
  }
  const numeric =
    rangeCheck(caps, draft.hopLimit, "hop_limit", "hopLimitRange") ??
    rangeCheck(caps, draft.linkMtu, "link_mtu", "linkMtuRange") ??
    rangeCheck(caps, draft.reachableTime, "reachable_time", "reachableTimeRange") ??
    rangeCheck(caps, draft.retransTimer, "retrans_timer", "retransTimerRange") ??
    rangeCheck(caps, draft.intervalMax, "interval_max", "intervalMaxRange") ??
    rangeCheck(caps, draft.intervalMin, "interval_min", "intervalMinRange");
  if (numeric) return numeric;

  const general =
    listProblem("sourceAddress", draft.sourceAddress, isIPv6Address, "sourceAddressInvalid", "sourceAddressDuplicate") ??
    listProblem("autoIgnore", draft.autoIgnore, isIPv6Prefix, "autoIgnoreInvalid", "autoIgnoreDuplicate");
  if (general) return general;

  for (let i = 0; i < draft.prefixes.length; i++) {
    const p = prefixProblem(draft.prefixes[i], othersOf(draft.prefixes, i, (r) => r.prefix), caps);
    if (p) return p;
  }

  const dns = listProblem("nameServer", draft.nameServer, isIPv6Address, "nameServerInvalid", "nameServerDuplicate");
  if (dns) return dns;
  const max = caps.values.max_name_servers;
  if (dedupe("nameServer", draft.nameServer).length > max) return problem("nameServerLimit", { max });
  const lifetime = rangeCheck(caps, draft.nameServerLifetime, "name_server_lifetime", "nameServerLifetimeRange");
  if (lifetime) return lifetime;
  const nsLifetime = parseWhole(draft.nameServerLifetime);
  const interval = effectiveIntervalMax(draft.intervalMax, caps);
  if (nsLifetime !== null && nsLifetime > 0 && nsLifetime < interval) {
    return problem("nameServerLifetimeBelowInterval", { interval });
  }
  const dnssl = listProblem("dnssl", draft.dnssl, null, null, "dnsslDuplicate");
  if (dnssl) return dnssl;

  for (let i = 0; i < draft.routes.length; i++) {
    const p = routeProblem(draft.routes[i], othersOf(draft.routes, i, (r) => r.route), caps);
    if (p) return p;
  }
  for (let i = 0; i < draft.nat64Prefixes.length; i++) {
    const others = othersOf(draft.nat64Prefixes, i, (r) => r.prefix);
    const p = nat64Problem(draft.nat64Prefixes[i], others, caps, draft.intervalMax);
    if (p) return p;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

/** Deletes for removed values (stored text) and sets for added ones (typed text), compared on the list key. */
function listOps(
  ops: BatchOperation[],
  field: ListField,
  set: string,
  del: string,
  before: readonly string[],
  after: readonly string[]
) {
  const beforeKeys = new Set(before.map((v) => listKey(field, v)));
  const afterKeys = new Set(after.map((v) => listKey(field, v)));
  for (const value of before) if (!afterKeys.has(listKey(field, value))) ops.push({ op: del, value });
  for (const value of after) if (!beforeKeys.has(listKey(field, value))) ops.push({ op: set, value });
}

function interfaceOps(
  original: RouterAdvertInterface | null,
  updated: RouterAdvertInterface,
  features: RouterAdvertFeatures
): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const o = original;
  const u = updated;
  if (!o) ops.push({ op: "set_interface" });
  listOps(ops, "autoIgnore", "set_interface_auto_ignore", "delete_interface_auto_ignore", o?.auto_ignore ?? [], u.auto_ignore);
  // 1.5 only: a stored value on a device without the leaf is left alone.
  if (features.captive_portal) {
    leaf(ops, "set_interface_captive_portal", "delete_interface_captive_portal", undefined, o?.captive_portal ?? null, u.captive_portal);
  }
  leaf(ops, "set_interface_default_lifetime", "delete_interface_default_lifetime", undefined, o?.default_lifetime ?? null, u.default_lifetime);
  leaf(ops, "set_interface_default_preference", "delete_interface_default_preference", undefined, o?.default_preference ?? null, u.default_preference);
  listOps(ops, "dnssl", "set_interface_dnssl", "delete_interface_dnssl", o?.dnssl ?? [], u.dnssl);
  leaf(ops, "set_interface_hop_limit", "delete_interface_hop_limit", undefined, numberText(o?.hop_limit), numberText(u.hop_limit));

  // Deleting both interval leaves leaves a bare `interval` node on both labs: delete the node instead.
  const maxBefore = numberText(o?.interval_max);
  const minBefore = numberText(o?.interval_min);
  const maxAfter = numberText(u.interval_max);
  const minAfter = numberText(u.interval_min);
  if (maxAfter === null && minAfter === null && (maxBefore !== null || minBefore !== null)) {
    ops.push({ op: "delete_interface_interval" });
  } else {
    leaf(ops, "set_interface_interval_max", "delete_interface_interval_max", undefined, maxBefore, maxAfter);
    leaf(ops, "set_interface_interval_min", "delete_interface_interval_min", undefined, minBefore, minAfter);
  }

  leaf(ops, "set_interface_link_mtu", "delete_interface_link_mtu", undefined, numberText(o?.link_mtu), numberText(u.link_mtu));
  flag(ops, "set_interface_managed_flag", "delete_interface_managed_flag", undefined, o?.managed_flag, u.managed_flag);
  listOps(ops, "nameServer", "set_interface_name_server", "delete_interface_name_server", o?.name_server ?? [], u.name_server);
  leaf(
    ops,
    "set_interface_name_server_lifetime",
    "delete_interface_name_server_lifetime",
    undefined,
    numberText(o?.name_server_lifetime),
    numberText(u.name_server_lifetime)
  );
  flag(ops, "set_interface_no_send_advert", "delete_interface_no_send_advert", undefined, o?.no_send_advert, u.no_send_advert);
  flag(ops, "set_interface_no_send_interval", "delete_interface_no_send_interval", undefined, o?.no_send_interval, u.no_send_interval);
  flag(ops, "set_interface_other_config_flag", "delete_interface_other_config_flag", undefined, o?.other_config_flag, u.other_config_flag);
  leaf(ops, "set_interface_reachable_time", "delete_interface_reachable_time", undefined, numberText(o?.reachable_time), numberText(u.reachable_time));
  leaf(ops, "set_interface_retrans_timer", "delete_interface_retrans_timer", undefined, numberText(o?.retrans_timer), numberText(u.retrans_timer));
  listOps(ops, "sourceAddress", "set_interface_source_address", "delete_interface_source_address", o?.source_address ?? [], u.source_address);
  return ops;
}

function prefixOps(before: RAPrefix | null, after: RAPrefix, features: RouterAdvertFeatures): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!before) ops.push({ op: "set_prefix" });
  if (features.prefix_base_interface) {
    leaf(ops, "set_prefix_base_interface", "delete_prefix_base_interface", undefined, before?.base_interface ?? null, after.base_interface);
  }
  flag(ops, "set_prefix_decrement_lifetime", "delete_prefix_decrement_lifetime", undefined, before?.decrement_lifetime, after.decrement_lifetime);
  flag(ops, "set_prefix_deprecate_prefix", "delete_prefix_deprecate_prefix", undefined, before?.deprecate_prefix, after.deprecate_prefix);
  flag(ops, "set_prefix_no_autonomous_flag", "delete_prefix_no_autonomous_flag", undefined, before?.no_autonomous_flag, after.no_autonomous_flag);
  flag(ops, "set_prefix_no_on_link_flag", "delete_prefix_no_on_link_flag", undefined, before?.no_on_link_flag, after.no_on_link_flag);
  leaf(ops, "set_prefix_preferred_lifetime", "delete_prefix_preferred_lifetime", undefined, before?.preferred_lifetime ?? null, after.preferred_lifetime);
  leaf(ops, "set_prefix_valid_lifetime", "delete_prefix_valid_lifetime", undefined, before?.valid_lifetime ?? null, after.valid_lifetime);
  return ops;
}

function routeOps(before: RARoute | null, after: RARoute): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!before) ops.push({ op: "set_route" });
  flag(ops, "set_route_no_remove_route", "delete_route_no_remove_route", undefined, before?.no_remove_route, after.no_remove_route);
  leaf(ops, "set_route_preference", "delete_route_preference", undefined, before?.route_preference ?? null, after.route_preference);
  leaf(ops, "set_route_valid_lifetime", "delete_route_valid_lifetime", undefined, before?.valid_lifetime ?? null, after.valid_lifetime);
  return ops;
}

function nat64Ops(before: NAT64Prefix | null, after: NAT64Prefix): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (!before) ops.push({ op: "set_nat64prefix" });
  leaf(ops, "set_nat64prefix_valid_lifetime", "delete_nat64prefix_valid_lifetime", undefined, before?.valid_lifetime ?? null, after.valid_lifetime);
  return ops;
}

/**
 * Groups for one tag list (prefix, route or NAT64 prefix): removed tags are one
 * delete each (stored text), kept tags send only their changed leaves (stored
 * text), new tags are created (typed text). Tags are matched on the IPv6 key,
 * so a tag is never deleted and re-set in one batch.
 */
function tagGroups<T>(
  name: string,
  context: "prefix" | "route" | "nat64prefix",
  deleteOp: string,
  before: readonly T[],
  after: readonly T[],
  id: (row: T) => string,
  ops: (before: T | null, after: T) => BatchOperation[]
): RouterAdvertBatchGroup[] {
  const groups: RouterAdvertBatchGroup[] = [];
  const group = (tag: string, operations: BatchOperation[]): RouterAdvertBatchGroup =>
    context === "prefix"
      ? { interface: name, prefix: tag, operations }
      : context === "route"
        ? { interface: name, route: tag, operations }
        : { interface: name, nat64prefix: tag, operations };
  const stored = new Map(before.map((row) => [canonicalPrefix(id(row)), row]));
  const kept = new Set(after.map((row) => canonicalPrefix(id(row))));
  for (const [key, row] of stored) {
    if (!kept.has(key)) groups.push(group(id(row), [{ op: deleteOp }]));
  }
  for (const row of after) {
    const old = stored.get(canonicalPrefix(id(row))) ?? null;
    const rowOps = ops(old, row);
    if (rowOps.length) groups.push(group(id(old ?? row), rowOps));
  }
  return groups;
}

/**
 * Every group for creating (`original` null) or editing one interface: only
 * changed leaves, one group per level. Version-only leaves are emitted only
 * when `features` says the device has them.
 */
export function interfaceSaveGroups(
  original: RouterAdvertInterface | null,
  updated: RouterAdvertInterface,
  features: RouterAdvertFeatures
): RouterAdvertBatchGroup[] {
  const name = original?.name ?? updated.name;
  const groups: RouterAdvertBatchGroup[] = [];
  const ifaceOps = interfaceOps(original, updated, features);
  if (ifaceOps.length) groups.push({ interface: name, operations: ifaceOps });
  groups.push(
    ...tagGroups(name, "prefix", "delete_prefix", original?.prefixes ?? [], updated.prefixes, (p) => p.prefix, (b, a) =>
      prefixOps(b, a, features)
    ),
    ...tagGroups(name, "route", "delete_route", original?.routes ?? [], updated.routes, (r) => r.route, routeOps),
    ...tagGroups(
      name,
      "nat64prefix",
      "delete_nat64prefix",
      original?.nat64_prefixes ?? [],
      updated.nat64_prefixes,
      (n) => n.prefix,
      nat64Ops
    )
  );
  return groups;
}

/** `delete service router-advert`, bare node included. */
export function routerAdvertDeleteGroups(): RouterAdvertBatchGroup[] {
  return [{ operations: [{ op: "delete_router_advert" }] }];
}

/**
 * Delete one interface. Deleting the last one leaves a bare `service
 * router-advert` on both labs, so the only configured interface removes the
 * whole service instead.
 */
export function interfaceDeleteGroups(name: string, configuredNames: readonly string[]): RouterAdvertBatchGroup[] {
  if (configuredNames.every((other) => other === name)) return routerAdvertDeleteGroups();
  return [{ interface: name, operations: [{ op: "delete_interface" }] }];
}
