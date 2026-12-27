import type {
  BatchOperation,
  DHCPv6ListenInterface,
  DHCPv6RelayCapabilities,
  DHCPv6RelayConfig,
  DHCPv6RelaySettings,
  DHCPv6UpstreamInterface,
} from "./dhcpv6-relay";
import { inRange, parseWhole, type NumberRange } from "../validators/number-range";
import { canonicalPrefix, keyed } from "../validators/ip-address";
import { isIPv6Address } from "../validators/ipv6-address";
import { withPendingValue } from "../multi-value-pending";

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

// ---------------------------------------------------------------------------
// Draft (the modal's raw field values) and the one normalizer
// ---------------------------------------------------------------------------

export interface DHCPv6ListenDraft {
  interface: string;
  /** "" listens on every address. */
  address: string;
}

export interface DHCPv6UpstreamDraft {
  interface: string;
  addresses: string[];
}

export interface DHCPv6RelayDraft {
  disabled: boolean;
  maxHopCount: string;
  useInterfaceIdOption: boolean;
  listen: DHCPv6ListenDraft[];
  upstream: DHCPv6UpstreamDraft[];
}

export function dhcpv6RelayDraft(config: DHCPv6RelayConfig): DHCPv6RelayDraft {
  return {
    disabled: config.disabled,
    maxHopCount: config.max_hop_count !== null ? String(config.max_hop_count) : "",
    useInterfaceIdOption: config.use_interface_id_option,
    listen: config.listen_interfaces.map((row) => ({ interface: row.interface, address: row.address ?? "" })),
    upstream: config.upstream_interfaces.map((row) => ({ interface: row.interface, addresses: [...row.addresses] })),
  };
}

/**
 * What the save check and the emit both read: trimmed names and addresses
 * (blank addresses dropped, a blank listen address is unset) and a whole
 * number hop count (blank is unset, anything that is not digits is NaN).
 * Rows with no interface name are dropped; the pickers never create one.
 */
export function normalizeDhcpv6RelayDraft(draft: DHCPv6RelayDraft): DHCPv6RelaySettings {
  return {
    disabled: draft.disabled,
    max_hop_count: parseWhole(draft.maxHopCount),
    use_interface_id_option: draft.useInterfaceIdOption,
    listen_interfaces: draft.listen
      .map((row) => ({ interface: text(row.interface), address: text(row.address) || null }))
      .filter((row) => row.interface),
    upstream_interfaces: draft.upstream
      .map((row) => ({ interface: text(row.interface), addresses: row.addresses.map(text).filter(Boolean) }))
      .filter((row) => row.interface),
  };
}

// ---------------------------------------------------------------------------
// Save check
// ---------------------------------------------------------------------------

export type DHCPv6RelayProblem =
  | { key: "listenInvalid"; values: { iface: string; addr: string } }
  | { key: "upstreamInvalid"; values: { iface: string; addr: string } }
  | { key: "duplicateAddress"; values: { iface: string; addr: string } }
  | { key: "hopCountRange"; values: NumberRange }
  | { key: "listenRequired"; values: Record<string, never> }
  | { key: "upstreamRequired"; values: Record<string, never> }
  | { key: "upstreamAddressRequired"; values: { iface: string } };

/**
 * The first reason the lab would reject this save, or null. An unchanged save
 * sends nothing, so it is never blocked. Address, duplicate and range checks
 * always run; the service checks run only while the draft is not disabled,
 * because the lab verifies `service dhcpv6-relay` only then. An upstream address equal to that
 * row's `unchecked` text (still being typed) counts as present, but its own checks wait.
 */
export function dhcpv6RelayProblem(
  original: DHCPv6RelayConfig,
  draft: DHCPv6RelayDraft,
  capabilities: Pick<DHCPv6RelayCapabilities, "features">,
  unchecked: Readonly<Record<string, string>> = {},
): DHCPv6RelayProblem | null {
  const updated = normalizeDhcpv6RelayDraft(draft);
  if (dhcpv6RelaySaveOps(original, updated).length === 0) return null;

  for (const row of updated.listen_interfaces) {
    if (row.address !== null && !isIPv6Address(row.address)) {
      return { key: "listenInvalid", values: { iface: row.interface, addr: row.address } };
    }
  }
  for (const row of updated.upstream_interfaces) {
    const seen = new Set<string>();
    const typed = unchecked[row.interface] ?? "";
    for (const addr of row.addresses) {
      if (typed !== "" && addr === typed) continue;
      if (!isIPv6Address(addr)) return { key: "upstreamInvalid", values: { iface: row.interface, addr } };
      if (seen.has(canonicalPrefix(addr))) return { key: "duplicateAddress", values: { iface: row.interface, addr } };
      seen.add(canonicalPrefix(addr));
    }
  }
  const range = capabilities.features.max_hop_count.range;
  if (!inRange(draft.maxHopCount, range)) return { key: "hopCountRange", values: range };

  if (updated.disabled) return null;
  if (updated.upstream_interfaces.length === 0) return { key: "upstreamRequired", values: {} };
  const bare = updated.upstream_interfaces.find((row) => row.addresses.length === 0);
  if (bare) return { key: "upstreamAddressRequired", values: { iface: bare.interface } };
  if (updated.listen_interfaces.length === 0) return { key: "listenRequired", values: {} };
  return null;
}

/**
 * The modal's check with the text still in each upstream row's add box (`typed`, by interface),
 * which is saved too.
 */
export interface DHCPv6RelayTypedCheck {
  /** The draft with each row's typed address joined, as Save sends it. */
  submitted: DHCPv6RelayDraft;
  /** What Save refuses. */
  onSave: DHCPv6RelayProblem | null;
  /** What the dialog shows while editing: an error caused only by an unfinished typed address waits for Save. */
  shown: DHCPv6RelayProblem | null;
}

export function dhcpv6RelayTypedCheck(
  original: DHCPv6RelayConfig,
  draft: DHCPv6RelayDraft,
  typed: Readonly<Record<string, string>>,
  capabilities: Pick<DHCPv6RelayCapabilities, "features">,
): DHCPv6RelayTypedCheck {
  const submitted: DHCPv6RelayDraft = {
    ...draft,
    upstream: draft.upstream.map((row) => ({
      ...row,
      addresses: withPendingValue(row.addresses, typed[row.interface] ?? "", canonicalPrefix),
    })),
  };
  // Text the merge did not add (blank, or an address its row lists in any spelling) is no unfinished
  // address: the listed one is checked as usual.
  const unfinished = Object.fromEntries(
    draft.upstream.map((row, index) => [
      row.interface,
      submitted.upstream[index].addresses === row.addresses ? "" : (typed[row.interface] ?? "").trim(),
    ]),
  );
  return {
    submitted,
    onSave: dhcpv6RelayProblem(original, submitted, capabilities),
    shown: dhcpv6RelayProblem(original, submitted, capabilities, unfinished),
  };
}

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

function pair(iface: string, addr: string): string {
  return `${iface},${addr}`;
}

function flag(ops: BatchOperation[], set: string, del: string, before: boolean, after: boolean): void {
  if (after && !before) ops.push({ op: set });
  else if (!after && before) ops.push({ op: del });
}

function listenOps(
  ops: BatchOperation[],
  before: readonly DHCPv6ListenInterface[],
  after: readonly DHCPv6ListenInterface[],
): void {
  const stored = new Map(before.map((row) => [row.interface, row]));
  const kept = new Set(after.map((row) => row.interface));
  if (before.length > 0 && after.length === 0) {
    ops.push({ op: "delete_listen_interfaces" });
  } else {
    for (const row of before) {
      if (!kept.has(row.interface)) ops.push({ op: "delete_listen_interface", value: row.interface });
    }
  }
  for (const row of after) {
    const old = stored.get(row.interface);
    if (!old) ops.push({ op: "set_listen_interface", value: row.interface });
    // One address per listen interface: a set replaces it, clearing deletes it.
    if (canonicalPrefix(old?.address ?? "") === canonicalPrefix(row.address ?? "")) continue;
    if (row.address !== null) {
      ops.push({ op: "set_listen_interface_address", value: pair(row.interface, row.address) });
    } else {
      ops.push({ op: "delete_listen_interface_address", value: row.interface });
    }
  }
}

function upstreamOps(
  ops: BatchOperation[],
  before: readonly DHCPv6UpstreamInterface[],
  after: readonly DHCPv6UpstreamInterface[],
): void {
  const stored = new Map(before.map((row) => [row.interface, row]));
  const kept = new Set(after.map((row) => row.interface));
  if (before.length > 0 && after.length === 0) {
    ops.push({ op: "delete_upstream_interfaces" });
  } else {
    for (const row of before) {
      if (!kept.has(row.interface)) ops.push({ op: "delete_upstream_interface", value: row.interface });
    }
  }
  for (const row of after) {
    const old = stored.get(row.interface);
    if (!old) ops.push({ op: "set_upstream_interface", value: row.interface });
    const had = keyed(old?.addresses ?? []);
    const has = keyed(row.addresses);
    if (had.size > 0 && has.size === 0) {
      ops.push({ op: "delete_upstream_interface_addresses", value: row.interface });
    } else {
      // A delete names the stored text, so the device finds the node it has.
      for (const [key, addr] of had) {
        if (!has.has(key)) ops.push({ op: "delete_upstream_interface_address", value: pair(row.interface, addr) });
      }
    }
    for (const [key, addr] of has) {
      if (!had.has(key)) ops.push({ op: "set_upstream_interface_address", value: pair(row.interface, addr) });
    }
  }
}

/**
 * Every op that turns the stored config into the saved one; empty when
 * nothing changed. Only changed leaves are sent: the service is never deleted
 * and re-set on save.
 */
export function dhcpv6RelaySaveOps(original: DHCPv6RelayConfig, updated: DHCPv6RelaySettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  listenOps(ops, original.listen_interfaces, updated.listen_interfaces);
  upstreamOps(ops, original.upstream_interfaces, updated.upstream_interfaces);
  if (updated.max_hop_count !== original.max_hop_count) {
    if (updated.max_hop_count !== null) ops.push({ op: "set_max_hop_count", value: String(updated.max_hop_count) });
    else ops.push({ op: "delete_max_hop_count" });
  }
  flag(
    ops,
    "set_use_interface_id_option",
    "delete_use_interface_id_option",
    original.use_interface_id_option,
    updated.use_interface_id_option,
  );
  if (updated.disabled !== original.disabled) ops.push(...dhcpv6RelayDisableOps(updated.disabled));
  return ops;
}

/** The page's Disable / Enable toggle. */
export function dhcpv6RelayDisableOps(disabled: boolean): BatchOperation[] {
  return [{ op: disabled ? "set_disable" : "delete_disable" }];
}

/** `delete service dhcpv6-relay`, bare node included. */
export function dhcpv6RelayDeleteOps(): BatchOperation[] {
  return [{ op: "delete_dhcpv6_relay" }];
}
