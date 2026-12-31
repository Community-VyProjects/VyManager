import type {
  BatchOperation,
  HACapabilities,
  HAConfig,
  HARangeKey,
  HARanges,
  HAV15RangeKey,
  VirtualServer,
  VrrpGarp,
  VrrpGroup,
  VrrpGroupHealthCheck,
  VrrpGroupTransitionScript,
  VrrpSyncGroup,
} from "./high-availability";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { isLimitedText } from "../validators/config-value";
import { isVirtualAddress } from "../validators/interface-address";
import { canonicalAddress, canonicalPrefix, isFamilyAddress, isIPAddress } from "../validators/ip-address";
import { decimalInRange, inRange, wholeText, type NumberRange } from "../validators/number-range";
import { saveIssue, type SaveIssue } from "../save-issue";
import {
  addedValues,
  firstDuplicate,
  flag,
  leaf,
  multi,
  requiredLeaf,
  requiredSecretLeaf,
  secretMaskProblem,
  secretText,
  type SecretMaskProblem,
  text,
  textList,
  texts,
} from "../save-ops";

type Op = BatchOperation;

/** The fields an out-of-range problem names; ha-field-labels.ts maps each to its label key. */
export type HAField = HARangeKey | HAV15RangeKey;

/** Longest VRRP password in bytes (same on 1.4 and 1.5). */
const PASSWORD_MAX_BYTES = 8;

export interface HAProblem<K extends string> extends SaveIssue<K | "outOfRange"> {
  field?: HAField;
}

/** The out-of-range problem of one field, or null. A blank value is unset and passes. */
function rangeProblem(field: HAField, value: string, range: NumberRange): HAProblem<never> | null {
  // `garp-interval` is the one decimal leaf.
  const ok = field === "garp_interval" ? decimalInRange(value, range) : inRange(value, range);
  return ok ? null : { ...saveIssue("outOfRange", { min: range.min, max: range.max }), field };
}

type RangeCheck = [field: HAField, value: string, range: NumberRange];

function firstRange(checks: RangeCheck[]): HAProblem<never> | null {
  for (const [field, value, range] of checks) {
    const problem = rangeProblem(field, value, range);
    if (problem) return problem;
  }
  return null;
}

/** The health-check problems both dialogs share; their keys are at the top of the catalog. */
type HealthCheckProblemKey = "healthCheckPingAndScript" | "pingTargetInvalid";

export function isHealthCheckProblem(problem: string): problem is HealthCheckProblemKey {
  return problem === "healthCheckPingAndScript" || problem === "pingTargetInvalid";
}

function healthCheckProblem({ ping, script }: HAHealthCheckDraft): SaveIssue<HealthCheckProblemKey> | null {
  if (ping && script) return saveIssue("healthCheckPingAndScript");
  return ping && !isIPAddress(ping) ? saveIssue("pingTargetInvalid", { address: ping }) : null;
}

/** Where the script timeout has no bounds the save keeps the stored one (`keepHiddenTimeout`), so there is nothing to check. */
function healthCheckRanges(value: HAHealthCheckDraft, ranges: HARanges): RangeCheck[] {
  return [
    ["health_check_failure_count", value.failure_count, ranges.health_check_failure_count],
    ["health_check_interval", value.interval, ranges.health_check_interval],
    ...(ranges.health_check_timeout ? [["health_check_timeout", value.timeout, ranges.health_check_timeout] satisfies RangeCheck] : []),
  ];
}

function garpRanges(value: HAGarpDraft, ranges: HARanges): RangeCheck[] {
  return [
    ["garp_interval", value.interval, ranges.garp_interval],
    ["garp_master_delay", value.master_delay, ranges.garp_master_delay],
    ["garp_master_refresh", value.master_refresh, ranges.garp_master_refresh],
    ["garp_master_refresh_repeat", value.master_refresh_repeat, ranges.garp_master_refresh_repeat],
    ["garp_master_repeat", value.master_repeat, ranges.garp_master_repeat],
  ];
}

// ============================================================================
// Emit helpers
// ============================================================================

type SectionLeaf = { set: string; del: string; before: string; after: string };

/**
 * Leaves under a plain node. Deleting the last leaf leaves the empty node on
 * both labs, so a section the edit empties is removed with its own delete.
 */
function section(ops: Op[], sectionDelete: string, leaves: SectionLeaf[]): void {
  const hadAny = leaves.some((item) => item.before);
  const hasAny = leaves.some((item) => item.after);
  if (hadAny && !hasAny) {
    ops.push({ op: sectionDelete });
    return;
  }
  for (const item of leaves) leaf(ops, item.set, item.del, item.before, item.after);
}

// ============================================================================
// Shared drafts
// ============================================================================

export interface HAHealthCheckDraft {
  failure_count: string;
  interval: string;
  ping: string;
  script: string;
  timeout: string;
}

export interface HATransitionScriptDraft {
  backup: string;
  fault: string;
  master: string;
  stop: string;
}

export interface HAGarpDraft {
  interval: string;
  master_delay: string;
  master_refresh: string;
  master_refresh_repeat: string;
  master_repeat: string;
}

const HEALTH_CHECK_KEYS = ["failure_count", "interval", "ping", "script", "timeout"] as const;
const TRANSITION_KEYS = ["backup", "fault", "master", "stop"] as const;
const GARP_KEYS = ["interval", "master_delay", "master_refresh", "master_refresh_repeat", "master_repeat"] as const;
const NUMERIC_HEALTH_CHECK = new Set(["failure_count", "interval", "timeout"]);

function healthCheckDraft(value: VrrpGroupHealthCheck | null | undefined): HAHealthCheckDraft {
  return {
    failure_count: text(value?.failure_count),
    interval: text(value?.interval),
    ping: text(value?.ping),
    script: text(value?.script),
    timeout: text(value?.timeout),
  };
}

function transitionDraft(value: VrrpGroupTransitionScript | null | undefined): HATransitionScriptDraft {
  return {
    backup: text(value?.backup),
    fault: text(value?.fault),
    master: text(value?.master),
    stop: text(value?.stop),
  };
}

function garpDraft(value: VrrpGarp | null | undefined): HAGarpDraft {
  return {
    interval: text(value?.interval),
    master_delay: text(value?.master_delay),
    master_refresh: text(value?.master_refresh),
    master_refresh_repeat: text(value?.master_refresh_repeat),
    master_repeat: text(value?.master_repeat),
  };
}

function normalizeHealthCheck(value: HAHealthCheckDraft): HAHealthCheckDraft {
  const out = { ...value };
  for (const key of HEALTH_CHECK_KEYS) {
    out[key] = NUMERIC_HEALTH_CHECK.has(key) ? wholeText(value[key]) : text(value[key]);
  }
  return out;
}

/**
 * Where timeout is not offered (1.4, or capabilities not loaded) the draft
 * keeps the stored value, so it is neither set nor deleted and the section
 * still counts it when the other leaves are cleared.
 */
function keepHiddenTimeout(before: HAHealthCheckDraft, after: HAHealthCheckDraft, supported: boolean): void {
  if (!supported) after.timeout = before.timeout;
}

function normalizeTransition(value: HATransitionScriptDraft): HATransitionScriptDraft {
  return {
    backup: text(value.backup),
    fault: text(value.fault),
    master: text(value.master),
    stop: text(value.stop),
  };
}

function normalizeGarp(value: HAGarpDraft): HAGarpDraft {
  return {
    interval: text(value.interval),
    master_delay: wholeText(value.master_delay),
    master_refresh: wholeText(value.master_refresh),
    master_refresh_repeat: wholeText(value.master_refresh_repeat),
    master_repeat: wholeText(value.master_repeat),
  };
}

function healthCheckLeaves(prefix: string, before: HAHealthCheckDraft, after: HAHealthCheckDraft): SectionLeaf[] {
  return HEALTH_CHECK_KEYS.map((key) => ({
    set: `set_${prefix}_health_check_${key}`,
    del: `delete_${prefix}_health_check_${key}`,
    before: before[key],
    after: after[key],
  }));
}

function transitionLeaves(prefix: string, before: HATransitionScriptDraft, after: HATransitionScriptDraft): SectionLeaf[] {
  return TRANSITION_KEYS.map((key) => ({
    set: `set_${prefix}_transition_script_${key}`,
    del: `delete_${prefix}_transition_script_${key}`,
    before: before[key],
    after: after[key],
  }));
}

function garpLeaves(prefix: string, before: HAGarpDraft, after: HAGarpDraft): SectionLeaf[] {
  return GARP_KEYS.map((key) => ({
    set: `set_${prefix}_garp_${key}`,
    del: `delete_${prefix}_garp_${key}`,
    before: before[key],
    after: after[key],
  }));
}

// ============================================================================
// VRRP group
// ============================================================================

export interface HAAddressDraft {
  address: string;
  interface: string;
}

export interface VrrpGroupDraft {
  name: string;
  vrid: string;
  interface: string;
  description: string;
  priority: string;
  advertise_interval: string;
  addresses: HAAddressDraft[];
  excluded_addresses: HAAddressDraft[];
  auth_type: string;
  /** Blank (also only spaces, which the lab refuses) keeps the stored password; the lab requires one with a type. */
  auth_password: string;
  preempt_delay: string;
  no_preempt: boolean;
  peer_addresses: string[];
  hello_source_address: string;
  rfc3768_compatibility: boolean;
  track_interfaces: string[];
  track_exclude_vrrp_interface: boolean;
  health_check: HAHealthCheckDraft;
  garp: HAGarpDraft;
  transition_script: HATransitionScriptDraft;
}

export function vrrpGroupDraft(group: VrrpGroup | null | undefined): VrrpGroupDraft {
  const addresses = (items: VrrpGroup["addresses"] | undefined) =>
    (items ?? []).map((item) => ({ address: item.address, interface: item.interface ?? "" }));
  return {
    name: group?.name ?? "",
    vrid: text(group?.vrid),
    interface: text(group?.interface),
    description: text(group?.description),
    priority: text(group?.priority),
    advertise_interval: text(group?.advertise_interval),
    addresses: addresses(group?.addresses),
    excluded_addresses: addresses(group?.excluded_addresses),
    auth_type: text(group?.authentication?.type),
    auth_password: "",
    preempt_delay: text(group?.preempt_delay),
    no_preempt: group?.no_preempt ?? false,
    peer_addresses: [...(group?.peer_addresses ?? [])],
    hello_source_address: text(group?.hello_source_address),
    rfc3768_compatibility: group?.rfc3768_compatibility ?? false,
    track_interfaces: [...(group?.track.interfaces ?? [])],
    track_exclude_vrrp_interface: group?.track.exclude_vrrp_interface ?? false,
    health_check: healthCheckDraft(group?.health_check),
    garp: garpDraft(group?.garp),
    transition_script: transitionDraft(group?.transition_script),
  };
}

/**
 * The rows of an address-keyed list an edit removes, and each row it keeps or adds beside the stored
 * one it edits. An address typed again in another spelling is the stored one; of two stored spellings
 * of one address, the one taken off is removed.
 */
function matchRows<T extends { address: string }>(
  before: T[], after: T[], key: (address: string) => string,
): { removed: T[]; rows: { row: T; stored: T | undefined }[] } {
  const wanted = new Map<string, T>();
  for (const row of after) if (row.address && !wanted.has(key(row.address))) wanted.set(key(row.address), row);
  const staying = new Map<string, T>();
  for (const sameSpelling of [true, false]) {
    for (const row of before) {
      const next = wanted.get(key(row.address));
      if (next && !staying.has(key(row.address)) && (!sameSpelling || next.address === row.address)) {
        staying.set(key(row.address), row);
      }
    }
  }
  return {
    removed: before.filter((row) => staying.get(key(row.address)) !== row),
    rows: [...wanted].map(([address, row]) => ({ row, stored: staying.get(address) })),
  };
}

function normalizeAddress(item: HAAddressDraft): HAAddressDraft {
  return { address: text(item.address), interface: text(item.interface) };
}

function normalizeVrrpGroup(draft: VrrpGroupDraft): VrrpGroupDraft {
  return {
    ...draft,
    name: text(draft.name),
    vrid: wholeText(draft.vrid),
    interface: text(draft.interface),
    description: text(draft.description),
    priority: wholeText(draft.priority),
    advertise_interval: wholeText(draft.advertise_interval),
    addresses: draft.addresses.map(normalizeAddress),
    excluded_addresses: draft.excluded_addresses.map(normalizeAddress),
    auth_type: text(draft.auth_type),
    auth_password: secretText(draft.auth_password),
    preempt_delay: wholeText(draft.preempt_delay),
    peer_addresses: textList(draft.peer_addresses),
    hello_source_address: text(draft.hello_source_address),
    track_interfaces: textList(draft.track_interfaces),
    health_check: normalizeHealthCheck(draft.health_check),
    garp: normalizeGarp(draft.garp),
    transition_script: normalizeTransition(draft.transition_script),
  };
}

export type VrrpGroupProblemKey =
  | "nameRequired"
  | "nameExists"
  | DescriptionProblemKey
  | "vridRequired"
  | "interfaceRequired"
  | "addressRequired"
  | "addressMissing"
  | "addressInvalid"
  | "duplicateAddress"
  | "peerAddressInvalid"
  | "helloSourceAddressInvalid"
  | "addressFamily"
  | "passwordRequired"
  | "passwordInvalid"
  | SecretMaskProblem
  | HealthCheckProblemKey
  | "syncMemberHealthCheck";

/**
 * The virtual, excluded, peer and hello source addresses. The lab takes one address family for a
 * group's virtual, peer and hello source addresses; an excluded address may be of the other.
 */
function groupAddressProblem(next: VrrpGroupDraft, ipv6Networks: boolean): SaveIssue<VrrpGroupProblemKey> | null {
  const unaddressed = [...next.addresses, ...next.excluded_addresses].find((item) => item.interface && !item.address);
  if (unaddressed) return saveIssue("addressMissing", { iface: unaddressed.interface });
  const addresses = texts(next.addresses.map((item) => item.address));
  if (addresses.length === 0) return saveIssue("addressRequired");
  for (const list of [addresses, texts(next.excluded_addresses.map((item) => item.address))]) {
    const invalid = list.find((address) => !isVirtualAddress(address, ipv6Networks));
    if (invalid) return saveIssue("addressInvalid", { address: invalid });
    const repeated = firstDuplicate(list, canonicalPrefix);
    if (repeated) return saveIssue("duplicateAddress", { address: repeated });
  }
  const peer = next.peer_addresses.find((address) => !isIPAddress(address));
  if (peer) return saveIssue("peerAddressInvalid", { address: peer });
  const source = next.hello_source_address;
  if (source && !isIPAddress(source)) return saveIssue("helloSourceAddressInvalid", { address: source });
  const family = addresses[0].includes(":") ? "ipv6" : "ipv4";
  const other = texts([...addresses, ...next.peer_addresses, source]).find(
    (address) => !isFamilyAddress(address.split("/")[0], family),
  );
  return other ? saveIssue("addressFamily", { address: other, family: family === "ipv6" ? "IPv6" : "IPv4" }) : null;
}

/** syncGroups: the configured sync groups (a member must not have its own health-check). */
export function vrrpGroupProblem(
  original: VrrpGroup | null,
  draft: VrrpGroupDraft,
  existingNames: string[],
  syncGroups: VrrpSyncGroup[],
  { ranges, features }: Pick<HACapabilities, "ranges" | "features">,
): HAProblem<VrrpGroupProblemKey> | null {
  const next = normalizeVrrpGroup(draft);
  if (!next.name) return saveIssue("nameRequired");
  if (!original && existingNames.includes(next.name)) return saveIssue("nameExists");
  const described = descriptionIssue(next.description);
  if (described) return described;
  if (!next.vrid) return saveIssue("vridRequired");
  if (!next.interface) return saveIssue("interfaceRequired");
  const address = groupAddressProblem(next, features.address_ipv6_network.supported);
  if (address) return address;
  // Without a type the form hides the password and the save does not send it.
  if (next.auth_type) {
    const mask = secretMaskProblem(null, next.auth_password);
    if (mask) return saveIssue(mask);
    if (!next.auth_password && !original?.authentication) return saveIssue("passwordRequired");
    if (next.auth_password && !isLimitedText(next.auth_password, PASSWORD_MAX_BYTES)) {
      return saveIssue("passwordInvalid", { max: PASSWORD_MAX_BYTES });
    }
  }
  const healthCheck = healthCheckProblem(next.health_check);
  if (healthCheck) return healthCheck;
  const syncGroup = syncGroups.find((group) => group.members.includes(next.name));
  if (syncGroup && HEALTH_CHECK_KEYS.some((key) => next.health_check[key])) {
    return saveIssue("syncMemberHealthCheck", { name: syncGroup.name });
  }
  return firstRange([
    ["vrid", next.vrid, ranges.vrid],
    ["priority", next.priority, ranges.priority],
    ["advertise_interval", next.advertise_interval, ranges.advertise_interval],
    ["preempt_delay", next.preempt_delay, ranges.preempt_delay],
    ...healthCheckRanges(next.health_check, ranges),
    ...garpRanges(next.garp, ranges),
  ]);
}

function addressOps(
  ops: Op[],
  kind: "address" | "excluded_address",
  before: HAAddressDraft[],
  after: HAAddressDraft[],
): void {
  const { removed, rows } = matchRows(before, after, canonicalPrefix);
  for (const { address } of removed) ops.push({ op: `delete_vrrp_group_${kind}`, value: address });
  for (const { row, stored } of rows) {
    if (!stored) ops.push({ op: `set_vrrp_group_${kind}`, value: row.address });
    leaf(
      ops, `set_vrrp_group_${kind}_interface`, `delete_vrrp_group_${kind}_interface`,
      stored?.interface, row.interface, (stored ?? row).address, "|",
    );
  }
}

export interface VrrpGroupSaveOptions {
  healthCheckTimeout: boolean;
}

export function vrrpGroupSaveOps(
  original: VrrpGroup | null,
  draft: VrrpGroupDraft,
  options: VrrpGroupSaveOptions,
): Op[] {
  const before = normalizeVrrpGroup(vrrpGroupDraft(original));
  const after = normalizeVrrpGroup(draft);
  keepHiddenTimeout(before.health_check, after.health_check, options.healthCheckTimeout);
  const ops: Op[] = [];
  if (!original) ops.push({ op: "create_vrrp_group" });

  requiredLeaf(ops, "set_vrrp_group_vrid", before.vrid, after.vrid);
  requiredLeaf(ops, "set_vrrp_group_interface", before.interface, after.interface);
  leaf(ops, "set_vrrp_group_description", "delete_vrrp_group_description", before.description, after.description);
  leaf(ops, "set_vrrp_group_priority", "delete_vrrp_group_priority", before.priority, after.priority);
  leaf(
    ops, "set_vrrp_group_advertise_interval", "delete_vrrp_group_advertise_interval",
    before.advertise_interval, after.advertise_interval,
  );

  addressOps(ops, "address", before.addresses, after.addresses);
  addressOps(ops, "excluded_address", before.excluded_addresses, after.excluded_addresses);

  if (!after.auth_type) {
    if (original?.authentication) ops.push({ op: "delete_vrrp_group_auth" });
  } else {
    requiredLeaf(ops, "set_vrrp_group_auth_type", before.auth_type, after.auth_type);
    requiredSecretLeaf(ops, "set_vrrp_group_auth_password", after.auth_password);
  }

  leaf(ops, "set_vrrp_group_preempt_delay", "delete_vrrp_group_preempt_delay", before.preempt_delay, after.preempt_delay);
  flag(ops, "set_vrrp_group_no_preempt", "delete_vrrp_group_no_preempt", before.no_preempt, after.no_preempt);
  multi(
    ops, "set_vrrp_group_peer_address", "delete_vrrp_group_peer_address",
    before.peer_addresses, after.peer_addresses, { key: canonicalAddress },
  );
  leaf(
    ops, "set_vrrp_group_hello_source_address", "delete_vrrp_group_hello_source_address",
    before.hello_source_address, after.hello_source_address,
  );
  flag(
    ops, "set_vrrp_group_rfc3768_compatibility", "delete_vrrp_group_rfc3768_compatibility",
    before.rfc3768_compatibility, after.rfc3768_compatibility,
  );

  const hadTrack = before.track_interfaces.length > 0 || before.track_exclude_vrrp_interface;
  const hasTrack = after.track_interfaces.length > 0 || after.track_exclude_vrrp_interface;
  if (hadTrack && !hasTrack) {
    ops.push({ op: "delete_vrrp_group_track" });
  } else {
    multi(
      ops, "set_vrrp_group_track_interface", "delete_vrrp_group_track_interface",
      before.track_interfaces, after.track_interfaces,
    );
    flag(
      ops, "set_vrrp_group_track_exclude_vrrp_interface", "delete_vrrp_group_track_exclude_vrrp_interface",
      before.track_exclude_vrrp_interface, after.track_exclude_vrrp_interface,
    );
  }

  section(ops, "delete_vrrp_group_health_check", healthCheckLeaves("vrrp_group", before.health_check, after.health_check));
  section(ops, "delete_vrrp_group_garp", garpLeaves("vrrp_group", before.garp, after.garp));
  section(
    ops, "delete_vrrp_group_transition_script",
    transitionLeaves("vrrp_group", before.transition_script, after.transition_script),
  );
  return ops;
}

// ============================================================================
// VRRP sync group
// ============================================================================

export interface VrrpSyncGroupDraft {
  name: string;
  members: string[];
  health_check: HAHealthCheckDraft;
  transition_script: HATransitionScriptDraft;
}

export function vrrpSyncGroupDraft(group: VrrpSyncGroup | null | undefined): VrrpSyncGroupDraft {
  return {
    name: group?.name ?? "",
    members: [...(group?.members ?? [])],
    health_check: healthCheckDraft(group?.health_check),
    transition_script: transitionDraft(group?.transition_script),
  };
}

function normalizeSyncGroup(draft: VrrpSyncGroupDraft): VrrpSyncGroupDraft {
  return {
    name: text(draft.name),
    members: textList(draft.members),
    health_check: normalizeHealthCheck(draft.health_check),
    transition_script: normalizeTransition(draft.transition_script),
  };
}

export type VrrpSyncGroupProblemKey =
  | "nameRequired"
  | "nameExists"
  | "membersRequired"
  | HealthCheckProblemKey
  | "memberHasHealthCheck";

/** groupsWithHealthCheck: VRRP groups that keep their own health-check (the lab rejects them as members). */
export function vrrpSyncGroupProblem(
  original: VrrpSyncGroup | null,
  draft: VrrpSyncGroupDraft,
  existingNames: string[],
  groupsWithHealthCheck: string[],
  ranges: HARanges,
): HAProblem<VrrpSyncGroupProblemKey> | null {
  const next = normalizeSyncGroup(draft);
  if (!next.name) return saveIssue("nameRequired");
  if (!original && existingNames.includes(next.name)) return saveIssue("nameExists");
  if (next.members.length === 0) return saveIssue("membersRequired");
  const healthCheck = healthCheckProblem(next.health_check);
  if (healthCheck) return healthCheck;
  const blocked = next.members.find((member) => groupsWithHealthCheck.includes(member));
  if (blocked) return saveIssue("memberHasHealthCheck", { name: blocked });
  return firstRange(healthCheckRanges(next.health_check, ranges));
}

export interface VrrpSyncGroupSaveOptions {
  healthCheckTimeout: boolean;
}

export function vrrpSyncGroupSaveOps(
  original: VrrpSyncGroup | null,
  draft: VrrpSyncGroupDraft,
  options: VrrpSyncGroupSaveOptions,
): Op[] {
  const before = normalizeSyncGroup(vrrpSyncGroupDraft(original));
  const after = normalizeSyncGroup(draft);
  keepHiddenTimeout(before.health_check, after.health_check, options.healthCheckTimeout);
  const ops: Op[] = [];
  if (!original) ops.push({ op: "create_vrrp_sync_group" });
  multi(ops, "set_vrrp_sync_group_member", "delete_vrrp_sync_group_member", before.members, after.members);
  section(
    ops, "delete_vrrp_sync_group_health_check",
    healthCheckLeaves("vrrp_sync_group", before.health_check, after.health_check),
  );
  section(
    ops, "delete_vrrp_sync_group_transition_script",
    transitionLeaves("vrrp_sync_group", before.transition_script, after.transition_script),
  );
  return ops;
}

// ============================================================================
// Virtual server
// ============================================================================

export interface HARealServerDraft {
  address: string;
  port: string;
  connection_timeout: string;
  health_check_script: string;
}

export interface VirtualServerDraft {
  name: string;
  address: string;
  port: string;
  fwmark: string;
  protocol: string;
  algorithm: string;
  forward_method: string;
  delay_loop: string;
  persistence_timeout: string;
  real_servers: HARealServerDraft[];
}

export function virtualServerDraft(server: VirtualServer | null | undefined): VirtualServerDraft {
  return {
    name: server?.name ?? "",
    address: text(server?.address),
    port: text(server?.port),
    fwmark: text(server?.fwmark),
    protocol: text(server?.protocol),
    algorithm: text(server?.algorithm),
    forward_method: text(server?.forward_method),
    delay_loop: text(server?.delay_loop),
    persistence_timeout: text(server?.persistence_timeout),
    real_servers: (server?.real_servers ?? []).map((item) => ({
      address: item.address,
      port: text(item.port),
      connection_timeout: text(item.connection_timeout),
      health_check_script: text(item.health_check_script),
    })),
  };
}

function normalizeRealServer(item: HARealServerDraft): HARealServerDraft {
  return {
    address: text(item.address),
    port: wholeText(item.port),
    connection_timeout: wholeText(item.connection_timeout),
    health_check_script: text(item.health_check_script),
  };
}

function normalizeVirtualServer(draft: VirtualServerDraft): VirtualServerDraft {
  return {
    name: text(draft.name),
    address: text(draft.address),
    port: wholeText(draft.port),
    fwmark: wholeText(draft.fwmark),
    protocol: text(draft.protocol),
    algorithm: text(draft.algorithm),
    forward_method: text(draft.forward_method),
    delay_loop: wholeText(draft.delay_loop),
    persistence_timeout: wholeText(draft.persistence_timeout),
    real_servers: draft.real_servers.map(normalizeRealServer),
  };
}

export type VirtualServerProblemKey =
  | "nameRequired"
  | "nameExists"
  | "addressInvalid"
  | "addressOrFwmarkRequired"
  | "portOrFwmarkRequired"
  | "portAndFwmark"
  | "realServerRequired"
  | "realServerAddressRequired"
  | "realServerAddressInvalid"
  | "realServerPortRequired"
  | "duplicateRealServer";

/** The compare key of a real server. The router may store a name there, and `web1` and `WEB1` are two. */
function realServerKey(address: string): string {
  return isIPAddress(address) ? canonicalAddress(address) : address;
}

export function virtualServerProblem(
  original: VirtualServer | null,
  draft: VirtualServerDraft,
  existingNames: string[],
  ranges: HARanges,
): HAProblem<VirtualServerProblemKey> | null {
  const next = normalizeVirtualServer(draft);
  if (!next.name) return saveIssue("nameRequired");
  if (!original && existingNames.includes(next.name)) return saveIssue("nameExists");
  if (next.address && !isIPAddress(next.address)) return saveIssue("addressInvalid", { address: next.address });
  if (!next.address && !next.fwmark) return saveIssue("addressOrFwmarkRequired");
  if (!next.port && !next.fwmark) return saveIssue("portOrFwmarkRequired");
  if (next.port && next.fwmark) return saveIssue("portAndFwmark");
  if (next.real_servers.length === 0) return saveIssue("realServerRequired");
  // The lab commits a name or a prefix here and keepalived skips the server, so only an added one is checked.
  const added = new Set(
    addedValues(original?.real_servers.map((item) => item.address), next.real_servers.map((item) => item.address), realServerKey),
  );
  const seen = new Set<string>();
  for (const item of next.real_servers) {
    if (!item.address) return saveIssue("realServerAddressRequired");
    if (added.has(item.address) && !isIPAddress(item.address)) {
      return saveIssue("realServerAddressInvalid", { address: item.address });
    }
    if (!item.port) return saveIssue("realServerPortRequired", { address: item.address });
    if (seen.has(realServerKey(item.address))) return saveIssue("duplicateRealServer", { address: item.address });
    seen.add(realServerKey(item.address));
  }
  const serverRange = firstRange([
    ["port", next.port, ranges.port],
    ["fwmark", next.fwmark, ranges.fwmark],
    ["delay_loop", next.delay_loop, ranges.delay_loop],
    ["persistence_timeout", next.persistence_timeout, ranges.persistence_timeout],
  ]);
  if (serverRange) return serverRange;
  for (const item of next.real_servers) {
    const issue = firstRange([
      ["port", item.port, ranges.port],
      ["connection_timeout", item.connection_timeout, ranges.connection_timeout],
    ]);
    if (issue) return { ...issue, params: { ...issue.params, address: item.address } };
  }
  return null;
}

export function virtualServerSaveOps(original: VirtualServer | null, draft: VirtualServerDraft): Op[] {
  const before = normalizeVirtualServer(virtualServerDraft(original));
  const after = normalizeVirtualServer(draft);
  const ops: Op[] = [];
  if (!original) ops.push({ op: "create_virtual_server" });

  leaf(ops, "set_virtual_server_address", "delete_virtual_server_address", before.address, after.address);
  leaf(ops, "set_virtual_server_port", "delete_virtual_server_port", before.port, after.port);
  leaf(ops, "set_virtual_server_fwmark", "delete_virtual_server_fwmark", before.fwmark, after.fwmark);
  leaf(ops, "set_virtual_server_protocol", "delete_virtual_server_protocol", before.protocol, after.protocol);
  leaf(ops, "set_virtual_server_algorithm", "delete_virtual_server_algorithm", before.algorithm, after.algorithm);
  leaf(
    ops, "set_virtual_server_forward_method", "delete_virtual_server_forward_method",
    before.forward_method, after.forward_method,
  );
  leaf(ops, "set_virtual_server_delay_loop", "delete_virtual_server_delay_loop", before.delay_loop, after.delay_loop);
  leaf(
    ops, "set_virtual_server_persistence_timeout", "delete_virtual_server_persistence_timeout",
    before.persistence_timeout, after.persistence_timeout,
  );

  const { removed, rows } = matchRows(before.real_servers, after.real_servers, realServerKey);
  for (const { address } of removed) ops.push({ op: "delete_virtual_server_real_server", value: address });
  for (const { row: item, stored: old } of rows) {
    const { address } = old ?? item;
    if (!old) ops.push({ op: "set_virtual_server_real_server", value: address });
    // port is required on a real server: it is replaced, never deleted.
    requiredLeaf(ops, "set_virtual_server_real_server_port", old?.port, item.port, address, "|");
    leaf(
      ops, "set_virtual_server_real_server_connection_timeout", "delete_virtual_server_real_server_connection_timeout",
      old?.connection_timeout, item.connection_timeout, address, "|",
    );
    leaf(
      ops, "set_virtual_server_real_server_health_check_script", "delete_virtual_server_real_server_health_check",
      old?.health_check_script, item.health_check_script, address, "|",
    );
  }
  return ops;
}

// ============================================================================
// Global settings
// ============================================================================

export interface HAGlobalsDraft {
  startup_delay: string;
  version: string;
  garp: HAGarpDraft;
  snmp: boolean;
  snmp_trap: boolean;
}

export function haGlobalsDraft(config: HAConfig | null | undefined): HAGlobalsDraft {
  return {
    startup_delay: text(config?.vrrp.global_parameters.startup_delay),
    version: text(config?.vrrp.global_parameters.version),
    garp: garpDraft(config?.vrrp.global_parameters.garp),
    snmp: config?.vrrp.snmp ?? false,
    snmp_trap: config?.vrrp.snmp_trap ?? false,
  };
}

export interface HAGlobalsSaveOptions {
  snmpTrap: boolean;
}

export function haGlobalsProblem(draft: HAGlobalsDraft, ranges: HARanges): HAProblem<never> | null {
  return firstRange([
    ["startup_delay", wholeText(draft.startup_delay), ranges.startup_delay],
    ...garpRanges(normalizeGarp(draft.garp), ranges),
  ]);
}

function normalizeGlobals(draft: HAGlobalsDraft, options: HAGlobalsSaveOptions): HAGlobalsDraft {
  return {
    startup_delay: wholeText(draft.startup_delay),
    version: text(draft.version),
    garp: normalizeGarp(draft.garp),
    snmp: draft.snmp,
    // trap is a child of snmp and exists only where capabilities say so.
    snmp_trap: options.snmpTrap && draft.snmp && draft.snmp_trap,
  };
}

export function haGlobalsSaveOps(config: HAConfig, draft: HAGlobalsDraft, options: HAGlobalsSaveOptions): Op[] {
  const before = normalizeGlobals(haGlobalsDraft(config), options);
  const after = normalizeGlobals(draft, options);
  const ops: Op[] = [];
  const garpBefore = GARP_KEYS.some((key) => before.garp[key]);
  const paramsAfter = !!after.startup_delay || !!after.version || GARP_KEYS.some((key) => after.garp[key]);
  const paramsBefore = !!before.startup_delay || !!before.version || garpBefore;
  if (paramsBefore && !paramsAfter) {
    ops.push({ op: "delete_vrrp_global_parameters" });
  } else {
    leaf(ops, "set_vrrp_global_startup_delay", "delete_vrrp_global_startup_delay", before.startup_delay, after.startup_delay);
    leaf(ops, "set_vrrp_global_version", "delete_vrrp_global_version", before.version, after.version);
    section(ops, "delete_vrrp_global_garp", garpLeaves("vrrp_global", before.garp, after.garp));
  }
  if (before.snmp && !after.snmp) {
    // Deleting snmp also removes trap.
    ops.push({ op: "delete_vrrp_snmp" });
  } else {
    flag(ops, "set_vrrp_snmp", "delete_vrrp_snmp", before.snmp, after.snmp);
    flag(ops, "set_vrrp_snmp_trap", "delete_vrrp_snmp_trap", before.snmp_trap, after.snmp_trap);
  }
  return ops;
}
