import type {
  FirewallGroup,
  FirewallGroupsCapabilities,
  GroupBatchOperation,
  GroupsConfigResponse,
  GroupType,
} from "./types/firewall-groups";
import { withPendingValue } from "../multi-value-pending";
import { saveIssue, type SaveIssue } from "../save-issue";
import { hasWhitespaceOrControl, quoteIn } from "../validators/config-value";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { canonicalAddress, canonicalPrefix, isFqdn } from "../validators/ip-address";
import { isIPv4Address, isIPv4Range } from "../validators/ipv4-address";
import { isIPv4Prefix } from "../validators/ipv4-prefix";
import { isIPv6Address, isIPv6Range } from "../validators/ipv6-address";
import { isIPv6Prefix } from "../validators/ipv6-prefix";
import { isMacAddress } from "../validators/mac-address";
import { wholeText, type NumberRange } from "../validators/number-range";
import { isPortOrRange, isServiceName } from "../validators/port-multi";

type Caps = FirewallGroupsCapabilities;
type Op = GroupBatchOperation;

// ============================================================================
// Group types
// ============================================================================

/** The member list of a group type. */
interface MemberSpec {
  /** Suffix of the member ops: `set_address_group_address`. */
  op: string;
  problem: GroupProblemKey;
  valid: (value: string) => boolean;
  /** Compare key: two spellings of one member have the same key. */
  key: (value: string) => string;
}

interface GroupTypeSpec {
  type: GroupType;
  /** Key in the capabilities, and the stem of the type's batch ops. */
  key: keyof Caps["group_types"];
  /** The type's list in the config response. */
  list: Exclude<keyof GroupsConfigResponse, "total" | "by_type">;
  /** Key of the type's texts in the `firewallGroups` catalog. */
  message: string;
  /** Null for a remote group (one URL) and a dynamic group (firewall rules fill it). */
  members: MemberSpec | null;
}

const asTyped = (value: string) => value;
const lowerCase = (value: string) => value.toLowerCase();

/** A name or, where the device takes them, a pattern such as `eth*`. */
function isInterfaceMember(value: string): boolean {
  return value !== "" && !value.startsWith("!") && quoteIn(value) === null && !hasWhitespaceOrControl(value);
}

/** Every firewall group type, in the order the screen lists them. */
export const GROUP_TYPES = [
  {
    type: "address-group",
    key: "address_group",
    list: "address_groups",
    message: "addressGroup",
    members: {
      op: "address",
      problem: "addressInvalid",
      valid: (value: string) => isIPv4Address(value) || isIPv4Range(value),
      key: asTyped,
    },
  },
  {
    type: "ipv6-address-group",
    key: "ipv6_address_group",
    list: "ipv6_address_groups",
    message: "ipv6AddressGroup",
    members: {
      op: "address",
      problem: "ipv6AddressInvalid",
      valid: (value: string) => isIPv6Address(value) || isIPv6Range(value),
      key: (value: string) => value.split("-").map(canonicalAddress).join("-"),
    },
  },
  {
    type: "network-group",
    key: "network_group",
    list: "network_groups",
    message: "networkGroup",
    members: { op: "network", problem: "networkInvalid", valid: isIPv4Prefix, key: asTyped },
  },
  {
    type: "ipv6-network-group",
    key: "ipv6_network_group",
    list: "ipv6_network_groups",
    message: "ipv6NetworkGroup",
    members: { op: "network", problem: "ipv6NetworkInvalid", valid: isIPv6Prefix, key: canonicalPrefix },
  },
  {
    type: "port-group",
    key: "port_group",
    list: "port_groups",
    message: "portGroup",
    members: {
      op: "port",
      problem: "portInvalid",
      valid: (value: string) => isPortOrRange(value) || isServiceName(value),
      key: asTyped,
    },
  },
  {
    type: "interface-group",
    key: "interface_group",
    list: "interface_groups",
    message: "interfaceGroup",
    members: { op: "interface", problem: "interfaceInvalid", valid: isInterfaceMember, key: asTyped },
  },
  {
    type: "mac-group",
    key: "mac_group",
    list: "mac_groups",
    message: "macGroup",
    members: { op: "mac", problem: "macInvalid", valid: isMacAddress, key: lowerCase },
  },
  {
    type: "domain-group",
    key: "domain_group",
    list: "domain_groups",
    message: "domainGroup",
    members: { op: "address", problem: "domainInvalid", valid: isFqdn, key: lowerCase },
  },
  { type: "remote-group", key: "remote_group", list: "remote_groups", message: "remoteGroup", members: null },
  {
    type: "dynamic-address-group",
    key: "dynamic_address_group",
    list: "dynamic_address_groups",
    message: "dynamicAddressGroup",
    members: null,
  },
  {
    type: "dynamic-ipv6-address-group",
    key: "dynamic_ipv6_address_group",
    list: "dynamic_ipv6_address_groups",
    message: "dynamicIpv6AddressGroup",
    members: null,
  },
] as const satisfies readonly GroupTypeSpec[];

type GroupTypeEntry = (typeof GROUP_TYPES)[number];

const BY_TYPE = new Map<GroupType, GroupTypeEntry>(GROUP_TYPES.map((entry) => [entry.type, entry]));

/** The table row of a group type. */
export function groupTypeEntry(type: GroupType): GroupTypeEntry {
  const entry = BY_TYPE.get(type);
  if (!entry) throw new Error(`Unknown firewall group type ${type}`);
  return entry;
}

/** A group firewall rules fill on the router: its config holds a name and a description only. */
export function isDynamicGroup(type: GroupType): boolean {
  return type === "dynamic-address-group" || type === "dynamic-ipv6-address-group";
}

/** The group types this device has. */
export function supportedGroupTypes(caps: Caps): GroupTypeEntry[] {
  return GROUP_TYPES.filter(({ key }) => caps.group_types[key].supported);
}

/** Every group of every type, in table order. */
export function allFirewallGroups(config: GroupsConfigResponse): FirewallGroup[] {
  return GROUP_TYPES.flatMap(({ list }) => config[list]);
}

/** A group the include list offers; one the config no longer has carries no description. */
type IncludeOption = Pick<FirewallGroup, "name" | "description">;

/**
 * The groups of a type that group `name` can include: all but itself and any that reaches it
 * through includes at any depth (the device refuses a cycle, and an interface group cycle crashes
 * its config script). What the group already includes is always listed, so it can be removed.
 */
export function includableGroups(config: GroupsConfigResponse, type: GroupType, name: string): IncludeOption[] {
  const groups: FirewallGroup[] = config[groupTypeEntry(type).list];
  const reaching = new Set([name]);
  for (let size = 0; size !== reaching.size; ) {
    size = reaching.size;
    for (const group of groups) {
      if (group.included_groups.some((included) => reaching.has(included))) reaching.add(group.name);
    }
  }
  const stored = groups.find((group) => group.name === name)?.included_groups ?? [];
  const listed: IncludeOption[] = groups.filter((group) => !reaching.has(group.name) || stored.includes(group.name));
  const absent = stored.filter((included) => !listed.some((option) => option.name === included));
  return [...listed, ...absent.map((included) => ({ name: included }))];
}

// ============================================================================
// Draft
// ============================================================================

export interface GroupDraft {
  type: GroupType;
  name: string;
  description: string;
  /** Empty for a remote or dynamic group. */
  members: string[];
  /** Remote group only. */
  url: string;
  interval: string;
  included_groups: string[];
}

/** The editable form of a loaded group, or the start of a new one. */
export function groupDraft(group: FirewallGroup | null): GroupDraft {
  const type = group?.type ?? "address-group";
  const members = group?.members ?? [];
  return {
    type,
    name: group?.name ?? "",
    description: group?.description ?? "",
    members: groupTypeEntry(type).members ? members : [],
    url: type === "remote-group" ? (members[0] ?? "") : "",
    interval: group?.interval ?? "",
    included_groups: group?.included_groups ?? [],
  };
}

/** A new group's draft after its type changed: only the name and description carry over. */
export function draftOfType(draft: GroupDraft, type: GroupType): GroupDraft {
  return { ...groupDraft(null), type, name: draft.name, description: draft.description };
}

/** Text typed in the member add box but not added yet. */
export interface GroupDrafts {
  members: string;
}

export const NO_DRAFTS: GroupDrafts = { members: "" };

/** The draft with the pending add-box text appended to the members, once whatever its spelling. */
export function withDrafts(draft: GroupDraft, drafts: GroupDrafts): GroupDraft {
  const members = groupTypeEntry(draft.type).members;
  return members ? { ...draft, members: withPendingValue(draft.members, drafts.members, members.key) } : draft;
}

/** An interface group's members as its two editors show them: names in the picker, `eth*` in the add box. */
export function splitInterfaceMembers(members: string[]): { names: string[]; patterns: string[] } {
  return {
    names: members.filter((value) => !value.includes("*")),
    patterns: members.filter((value) => value.includes("*")),
  };
}

/** The one member list behind both editors; a name typed in the pattern box is listed once. */
export function joinInterfaceMembers(names: string[], patterns: string[]): string[] {
  return [...new Set([...names, ...patterns])];
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

export function normalizeGroupDraft(draft: GroupDraft): GroupDraft {
  const trimmed = (values: string[]) => values.map((value) => value.trim()).filter(Boolean);
  return {
    type: draft.type,
    name: draft.name.trim(),
    description: draft.description.trim(),
    members: trimmed(draft.members),
    url: draft.url.trim(),
    interval: wholeText(draft.interval),
    included_groups: trimmed(draft.included_groups),
  };
}

/**
 * What an edit adds to and removes from a list. Typing a stored value again in another spelling is
 * no change; of two stored spellings of one value, the one taken off the list is removed.
 */
function listChanges(before: string[], after: string[], key: (value: string) => string) {
  const stored = new Set(before.map(key));
  const kept = new Set(before.filter((value) => after.includes(value)).map(key));
  const wanted = new Map<string, string>();
  for (const value of after) if (!wanted.has(key(value))) wanted.set(key(value), value);
  return {
    removed: before.filter((value) => !after.includes(value) && (kept.has(key(value)) || !wanted.has(key(value)))),
    added: [...wanted].filter(([k]) => !stored.has(k)).map(([, value]) => value),
  };
}

// ============================================================================
// Emits
// ============================================================================

/** Single-value leaf: change = one set (replaces), clear = delete with no value. */
function leaf(name: string, before: string, after: string): Op[] {
  if (after && after !== before) return [{ op: `set_${name}`, value: after }];
  if (!after && before) return [{ op: `delete_${name}` }];
  return [];
}

function listOps(name: string, before: string[], after: string[], key: (value: string) => string): Op[] {
  const { removed, added } = listChanges(before, after, key);
  return [
    ...removed.map((value) => ({ op: `delete_${name}`, value })),
    ...added.map((value) => ({ op: `set_${name}`, value })),
  ];
}

/** Ops for one group: create (original null) or the diff of an edit. */
export function groupSaveOps(original: FirewallGroup | null, draft: GroupDraft): Op[] {
  const { type, key, members } = groupTypeEntry(original?.type ?? draft.type);
  const b = normalizeGroupDraft(groupDraft(original));
  const a = normalizeGroupDraft(draft);
  return [
    ...(original ? [] : [{ op: `set_${key}` }]),
    ...leaf(`${key}_description`, b.description, a.description),
    ...(members ? listOps(`${key}_${members.op}`, b.members, a.members, members.key) : []),
    ...(type === "remote-group"
      ? [
          // The device needs a URL, so an emptied one is a problem of the save check, never a delete.
          ...(a.url ? leaf(`${key}_url`, b.url, a.url) : []),
          ...leaf(`${key}_interval`, b.interval, a.interval),
        ]
      : []),
    ...listOps(`${key}_include`, b.included_groups, a.included_groups, asTyped),
  ];
}

export function groupDeleteOps(type: GroupType): Op[] {
  return [{ op: `delete_${groupTypeEntry(type).key}` }];
}

// ============================================================================
// Save check
// ============================================================================

/** Lab `description` syntax `.{0,255}`, counted in bytes. */
const DESCRIPTION_MAX = 255;

export type GroupProblemKey =
  | "nameRequired"
  | "nameInvalid"
  | "alreadyConfigured"
  | DescriptionProblemKey
  | "addressInvalid"
  | "ipv6AddressInvalid"
  | "networkInvalid"
  | "ipv6NetworkInvalid"
  | "portInvalid"
  | "interfaceInvalid"
  | "macInvalid"
  | "domainInvalid"
  | "urlRequired"
  | "urlInvalid"
  | "urlMasked"
  | "intervalInvalid";

/** The form field the dialog shows each problem under. */
export const PROBLEM_FIELD: Record<GroupProblemKey, "name" | "description" | "members" | "url" | "interval"> = {
  nameRequired: "name",
  nameInvalid: "name",
  alreadyConfigured: "name",
  descriptionQuote: "description",
  descriptionTooLong: "description",
  descriptionMultiline: "description",
  addressInvalid: "members",
  ipv6AddressInvalid: "members",
  networkInvalid: "members",
  ipv6NetworkInvalid: "members",
  portInvalid: "members",
  interfaceInvalid: "members",
  macInvalid: "members",
  domainInvalid: "members",
  urlRequired: "url",
  urlInvalid: "url",
  urlMasked: "url",
  intervalInvalid: "interval",
};

/** What the config response shows in place of a URL's password or token. */
const MASK = "***";

/** The user part of an HTTP(S) URL: up to the last `@` before the path, query or fragment. */
const USER_PART = /^https?:\/\/([^/?#]*)@/i;

/** An HTTP(S) URL that names a host, as one CLI word. */
function isGroupUrl(value: string): boolean {
  if (quoteIn(value) !== null || hasWhitespaceOrControl(value)) return false;
  const authority = /^https?:\/\/([^/?#]*)/i.exec(value)?.[1] ?? "";
  return /^[^:]/.test(authority.slice(authority.lastIndexOf("@") + 1));
}

/** The password, or the bare token, is still the mask. */
function hasMaskedCredentials(url: string): boolean {
  const user = USER_PART.exec(url)?.[1];
  if (user === undefined) return false;
  const colon = user.indexOf(":");
  return user.slice(colon + 1) === MASK;
}

const UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

/** An interval in seconds: a whole number, or numbers with units (`4h`, `1d12h`). Null for any other text. */
function intervalSeconds(text: string): number | null {
  if (/^\d+$/.test(text)) return Number(text);
  if (!/^(?:\d+[smhdw])+$/.test(text)) return null;
  return [...text.matchAll(/(\d+)([smhdw])/g)].reduce((sum, [, count, unit]) => sum + Number(count) * UNIT_SECONDS[unit], 0);
}

function intervalIssue(value: string, range: NumberRange): SaveIssue<GroupProblemKey> | null {
  const seconds = intervalSeconds(value);
  if (seconds !== null && seconds >= range.min && seconds <= range.max) return null;
  return saveIssue("intervalInvalid", { value, min: range.min, max: range.max });
}

function nameIssue(name: string, type: GroupType, caps: Caps, config: GroupsConfigResponse): SaveIssue<GroupProblemKey> | null {
  const { key, list } = groupTypeEntry(type);
  if (!name) return saveIssue("nameRequired");
  if (!new RegExp(`^(?:${caps.group_types[key].name_pattern})$`).test(name)) return saveIssue("nameInvalid", { name });
  return config[list].some((group) => group.name === name) ? saveIssue("alreadyConfigured", { name }) : null;
}

/**
 * A group the device would refuse, or null. Only what the save adds or changes is checked, so a
 * stored value the check would refuse never blocks another edit.
 */
export function groupProblem(
  original: FirewallGroup | null,
  draft: GroupDraft,
  caps: Caps,
  config: GroupsConfigResponse,
): SaveIssue<GroupProblemKey> | null {
  const { type, members } = groupTypeEntry(original?.type ?? draft.type);
  const b = normalizeGroupDraft(groupDraft(original));
  const a = normalizeGroupDraft(draft);

  if (!original) {
    const name = nameIssue(a.name, type, caps, config);
    if (name) return name;
  }
  if (a.description !== b.description) {
    const description = descriptionIssue(a.description, DESCRIPTION_MAX);
    if (description) return description;
  }
  if (members) {
    const refused = listChanges(b.members, a.members, members.key).added.find((value) => !members.valid(value));
    if (refused !== undefined) return saveIssue(members.problem, { value: refused });
  }
  if (type === "remote-group") {
    if (!a.url) return saveIssue("urlRequired");
    if (a.url !== b.url) {
      if (hasMaskedCredentials(a.url)) return saveIssue("urlMasked");
      if (!isGroupUrl(a.url)) return saveIssue("urlInvalid", { value: a.url });
    }
    const range = caps.ranges.remote_group_interval;
    if (range && a.interval && a.interval !== b.interval) return intervalIssue(a.interval, range);
  }
  return null;
}
