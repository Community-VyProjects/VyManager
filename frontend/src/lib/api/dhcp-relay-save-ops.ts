import type {
  BatchOperation,
  DHCPRelayCapabilities,
  DHCPRelayConfig,
  DHCPRelayOptionValues,
  DHCPRelaySettings,
  NumericRange,
} from "./dhcp-relay";
import { isIPv4Address } from "../validators/ipv4-address";
import { outOfRange, parseWhole } from "./ndp-proxy-save-ops";
import { withPendingValue } from "../multi-value-pending";

/** The lab rejects `interface lo` ("does not support the loopback interface"). */
export const DHCP_RELAY_LOOPBACK = "lo";

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function cleanList(values: readonly string[]): string[] {
  return values.map(text).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Draft (the modal's raw field values) and the one normalizer
// ---------------------------------------------------------------------------

export interface DHCPRelayDraft {
  disabled: boolean;
  servers: string[];
  interfaces: string[];
  listenInterfaces: string[];
  upstreamInterfaces: string[];
  hopCount: string;
  maxSize: string;
  /** "" is unset (the lab default). */
  relayAgentsPackets: string;
}

export function dhcpRelayDraft(config: DHCPRelayConfig): DHCPRelayDraft {
  const options = config.relay_options;
  return {
    disabled: config.disabled,
    servers: [...config.servers],
    interfaces: [...config.interfaces],
    listenInterfaces: [...config.listen_interfaces],
    upstreamInterfaces: [...config.upstream_interfaces],
    hopCount: options.hop_count !== null ? String(options.hop_count) : "",
    maxSize: options.max_size !== null ? String(options.max_size) : "",
    relayAgentsPackets: options.relay_agents_packets ?? "",
  };
}

/**
 * What the save check and the emit both read: trimmed values with blanks
 * dropped, whole numbers (blank is unset, anything else that is not digits is
 * NaN), and an empty policy as unset.
 */
export function normalizeDhcpRelayDraft(draft: DHCPRelayDraft): DHCPRelaySettings {
  return {
    disabled: draft.disabled,
    servers: cleanList(draft.servers),
    interfaces: cleanList(draft.interfaces),
    listen_interfaces: cleanList(draft.listenInterfaces),
    upstream_interfaces: cleanList(draft.upstreamInterfaces),
    relay_options: {
      hop_count: parseWhole(draft.hopCount),
      max_size: parseWhole(draft.maxSize),
      relay_agents_packets: text(draft.relayAgentsPackets) || null,
    },
  };
}

// ---------------------------------------------------------------------------
// Save check
// ---------------------------------------------------------------------------

export type DHCPRelayProblem =
  | { key: "serverInvalid"; values: { addr: string } }
  | { key: "serverDuplicate"; values: { addr: string } }
  | { key: "hopCountRange"; values: NumericRange }
  | { key: "maxSizeRange"; values: NumericRange }
  | { key: "serverRequired"; values: Record<string, never> }
  | { key: "listenUpstreamPair"; values: Record<string, never> }
  | { key: "broadcastExclusive"; values: Record<string, never> };

/**
 * The first reason the lab would reject this save, or null. An unchanged save
 * sends nothing, so it is never blocked. Address, duplicate and range checks
 * always run; the service checks run only while the draft is not disabled,
 * because the lab verifies `service dhcp-relay` only then. A server equal to `unchecked` (text the
 * user is still typing) counts as present, but its own address check waits.
 */
export function dhcpRelayProblem(
  original: DHCPRelayConfig,
  draft: DHCPRelayDraft,
  capabilities: Pick<DHCPRelayCapabilities, "features">,
  unchecked = "",
): DHCPRelayProblem | null {
  const updated = normalizeDhcpRelayDraft(draft);
  if (dhcpRelaySaveOps(original, updated).length === 0) return null;

  const seen = new Set<string>();
  for (const addr of updated.servers) {
    if (unchecked !== "" && addr === unchecked) continue;
    if (!isIPv4Address(addr)) return { key: "serverInvalid", values: { addr } };
    if (seen.has(addr)) return { key: "serverDuplicate", values: { addr } };
    seen.add(addr);
  }
  const { hop_count, max_size } = capabilities.features;
  if (outOfRange(draft.hopCount, hop_count.range)) {
    return { key: "hopCountRange", values: hop_count.range };
  }
  if (outOfRange(draft.maxSize, max_size.range)) {
    return { key: "maxSizeRange", values: max_size.range };
  }

  if (updated.disabled) return null;
  if (updated.servers.length === 0) return { key: "serverRequired", values: {} };
  const listen = updated.listen_interfaces.length > 0;
  const upstream = updated.upstream_interfaces.length > 0;
  if (listen !== upstream) return { key: "listenUpstreamPair", values: {} };
  if (updated.interfaces.length > 0 && (listen || upstream)) {
    return { key: "broadcastExclusive", values: {} };
  }
  return null;
}

/** The modal's check with the text still in the server add box (`typed`), which is saved too. */
export interface DHCPRelayTypedCheck {
  /** The draft with the typed server joined, as Save sends it. */
  submitted: DHCPRelayDraft;
  /** What Save refuses. */
  onSave: DHCPRelayProblem | null;
  /** What the dialog shows while editing: an error caused only by the unfinished typed server waits for Save. */
  shown: DHCPRelayProblem | null;
}

export function dhcpRelayTypedCheck(
  original: DHCPRelayConfig,
  draft: DHCPRelayDraft,
  typed: string,
  capabilities: Pick<DHCPRelayCapabilities, "features">,
): DHCPRelayTypedCheck {
  const submitted: DHCPRelayDraft = { ...draft, servers: withPendingValue(draft.servers, typed) };
  // Text equal to a server already in the list adds nothing, so that server is checked as usual.
  const unfinished = draft.servers.includes(typed.trim()) ? "" : typed.trim();
  return {
    submitted,
    onSave: dhcpRelayProblem(original, submitted, capabilities),
    shown: dhcpRelayProblem(original, submitted, capabilities, unfinished),
  };
}

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

/**
 * A `multi:` leaf: removed values are deleted one by one, or with the bulk
 * delete when the list is emptied; added values are set.
 */
function listOps(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  deleteAllOp: string,
  before: readonly string[],
  after: readonly string[],
): void {
  const kept = new Set(after);
  const had = new Set(before);
  if (before.length > 0 && after.length === 0) {
    ops.push({ op: deleteAllOp });
  } else {
    for (const value of before) if (!kept.has(value)) ops.push({ op: deleteOp, value });
  }
  for (const value of new Set(after)) if (!had.has(value)) ops.push({ op: setOp, value });
}

function numberText(value: number | null): string | null {
  return value === null ? null : String(value);
}

type OptionOps = { set: string; del: string };

const OPTION_OPS: Record<keyof DHCPRelayOptionValues, OptionOps> = {
  hop_count: { set: "set_hop_count", del: "delete_hop_count" },
  max_size: { set: "set_max_size", del: "delete_max_size" },
  relay_agents_packets: { set: "set_relay_agents_packets", del: "delete_relay_agents_packets" },
};

function optionValues(options: DHCPRelayOptionValues): Record<keyof DHCPRelayOptionValues, string | null> {
  return {
    hop_count: numberText(options.hop_count),
    max_size: numberText(options.max_size),
    relay_agents_packets: options.relay_agents_packets,
  };
}

/**
 * relay-options leaves are single values: a set replaces, a cleared leaf is
 * deleted. Clearing every leaf of a stored `relay-options` deletes the node
 * itself, because deleting the last leaf leaves a bare `relay-options`.
 */
function relayOptionOps(ops: BatchOperation[], original: DHCPRelayConfig, updated: DHCPRelaySettings): void {
  const before = optionValues(original.relay_options);
  const after = optionValues(updated.relay_options);
  const keys = Object.keys(OPTION_OPS) as (keyof DHCPRelayOptionValues)[];
  const changed = keys.filter((key) => before[key] !== after[key]);
  if (changed.length === 0) return;
  const allCleared = keys.every((key) => after[key] === null);
  if (allCleared && original.relay_options.configured) {
    ops.push({ op: "delete_relay_options" });
    return;
  }
  for (const key of changed) {
    const value = after[key];
    if (value !== null) ops.push({ op: OPTION_OPS[key].set, value });
    else ops.push({ op: OPTION_OPS[key].del });
  }
}

/**
 * Every op that turns the stored config into the saved one; empty when
 * nothing changed. Only changed leaves are sent: the service is never deleted
 * and re-set on save.
 */
export function dhcpRelaySaveOps(original: DHCPRelayConfig, updated: DHCPRelaySettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  listOps(ops, "set_interface", "delete_interface", "delete_interfaces", original.interfaces, updated.interfaces);
  listOps(
    ops,
    "set_listen_interface",
    "delete_listen_interface",
    "delete_listen_interfaces",
    original.listen_interfaces,
    updated.listen_interfaces,
  );
  listOps(
    ops,
    "set_upstream_interface",
    "delete_upstream_interface",
    "delete_upstream_interfaces",
    original.upstream_interfaces,
    updated.upstream_interfaces,
  );
  listOps(ops, "set_server", "delete_server", "delete_servers", original.servers, updated.servers);
  relayOptionOps(ops, original, updated);
  if (updated.disabled !== original.disabled) ops.push(...dhcpRelayDisableOps(updated.disabled));
  return ops;
}

/** The page's Disable / Enable toggle. */
export function dhcpRelayDisableOps(disabled: boolean): BatchOperation[] {
  return [{ op: disabled ? "set_disable" : "delete_disable" }];
}

/** `delete service dhcp-relay`, bare node included. */
export function dhcpRelayDeleteOps(): BatchOperation[] {
  return [{ op: "delete_dhcp_relay" }];
}
