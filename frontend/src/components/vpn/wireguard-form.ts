/**
 * Draft-to-request logic for the unified WireGuard interface and peer modals.
 *
 * Create and update stay separate builders: create sends the fields the
 * operator filled in, update diffs the draft against the stored record so a
 * cleared field emits a delete (null) and an untouched one is not rewritten.
 * Keeping them here, outside the React components, makes the create-vs-edit
 * behaviour testable without rendering.
 */

import type { WireGuardInterface, WireGuardPeer } from "@/lib/api/wireguard";
import { inRange, type NumberRange } from "@/lib/validators/number-range";

/** Placeholder the API returns instead of a stored secret. */
export const MASKED_SECRET = "***";

const splitList = (value: string): string[] =>
  value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

/** Narrows a validation key to one of the range keys of `ranges`. */
function isKeyOf<T extends object>(ranges: T, key: string): key is Extract<keyof T, string> {
  return Object.hasOwn(ranges, key);
}

// ============================================================================
// Interface
// ============================================================================

export interface InterfaceDraft {
  name: string;
  description: string;
  addresses: string;
  port: string;
  privateKey: string;
  mtu: string;
  fwmark: string;
  perClientThread: boolean;
  /** "off" | "auto" | "custom" */
  mssClamping: string;
  mssCustomValue: string;
  disabled: boolean;
}

export interface InterfaceCreateConfig {
  name: string;
  description?: string;
  addresses?: string[];
  port?: string;
  private_key?: string;
  mtu?: string;
  fwmark?: string;
  per_client_thread?: boolean;
  mss_clamping?: string | null;
}

export interface InterfaceUpdateConfig {
  description?: string | null;
  addresses?: string[];
  port?: string | null;
  private_key?: string | null;
  mtu?: string | null;
  fwmark?: string | null;
  per_client_thread?: boolean;
  mss_clamping?: string | null;
  disabled?: boolean;
}

/** Lab node.def ranges of the numeric interface leaves (the same on 1.4 and 1.5). */
export const INTERFACE_RANGES = {
  portRange: { min: 1, max: 65535 },
  mtuRange: { min: 68, max: 16000 },
  fwmarkRange: { min: 0, max: 4294967295 },
  mssRange: { min: 536, max: 65535 },
} as const satisfies Record<string, NumberRange>;

export type InterfaceRangeError = keyof typeof INTERFACE_RANGES;

const mssValue = (draft: InterfaceDraft): string | null => {
  if (draft.mssClamping === "auto") return "clamp-mss-to-pmtu";
  if (draft.mssClamping === "custom") return draft.mssCustomValue.trim() || null;
  return null;
};

/**
 * Validation failures are message keys. interfaceNameRequired is shared chrome
 * (common.interfaceNameRequired). The other keys live under wireguard.validation;
 * the modal passes the draft name (the "already exists" message) and
 * interfaceErrorValues (a range key's {min}/{max}).
 */
export type InterfaceValidationError =
  | "interfaceNameRequired"
  | "interfaceNameFormat"
  | "interfaceExists"
  | "privateKeyRequired"
  | InterfaceRangeError;

/** The {min}/{max} of a range error; no values for the other keys. */
export function interfaceErrorValues(error: InterfaceValidationError): Partial<NumberRange> {
  return isKeyOf(INTERFACE_RANGES, error) ? { ...INTERFACE_RANGES[error] } : {};
}

/** Field checks that apply on create and on edit: a filled number outside its lab range. */
export function validateInterfaceFields(draft: InterfaceDraft): InterfaceRangeError | null {
  const fields: [string, InterfaceRangeError][] = [
    [draft.port, "portRange"],
    [draft.mtu, "mtuRange"],
    [draft.fwmark, "fwmarkRange"],
    [draft.mssClamping === "custom" ? draft.mssCustomValue : "", "mssRange"],
  ];
  for (const [value, key] of fields) {
    if (!inRange(value, INTERFACE_RANGES[key])) return key;
  }
  return null;
}

/**
 * Create checks. The name is the interface identity and cannot change after
 * create, so the pattern and uniqueness rules never run on an edit; the field
 * checks run last.
 */
export function validateInterfaceCreate(
  draft: InterfaceDraft,
  existingInterfaces: string[],
): InterfaceValidationError | null {
  const name = draft.name.trim();
  if (!name) {
    return "interfaceNameRequired";
  }
  if (!/^wg\d+$/.test(name)) {
    return "interfaceNameFormat";
  }
  if (existingInterfaces.includes(name)) {
    return "interfaceExists";
  }
  if (!draft.privateKey.trim()) {
    return "privateKeyRequired";
  }
  return validateInterfaceFields(draft);
}

export function buildInterfaceCreateConfig(
  draft: InterfaceDraft,
  perClientThreadSupported: boolean,
): InterfaceCreateConfig {
  const config: InterfaceCreateConfig = {
    name: draft.name.trim(),
    private_key: draft.privateKey.trim(),
  };

  if (draft.description.trim()) config.description = draft.description.trim();
  if (draft.addresses.trim()) config.addresses = splitList(draft.addresses);
  if (draft.port.trim()) config.port = draft.port.trim();
  if (draft.mtu.trim()) config.mtu = draft.mtu.trim();
  if (draft.fwmark.trim()) config.fwmark = draft.fwmark.trim();
  if (draft.perClientThread && perClientThreadSupported) config.per_client_thread = true;

  const mss = mssValue(draft);
  if (mss) config.mss_clamping = mss;

  return config;
}

/**
 * Fields the operator actually changed. Returns null when nothing changed, so
 * the caller can close without sending a write.
 */
export function buildInterfaceUpdateConfig(
  draft: InterfaceDraft,
  current: WireGuardInterface,
): InterfaceUpdateConfig | null {
  const updated: InterfaceUpdateConfig = {};

  if (draft.description.trim() !== (current.description || "")) {
    updated.description = draft.description.trim() || null;
  }

  const newAddresses = splitList(draft.addresses);
  if (JSON.stringify(newAddresses) !== JSON.stringify(current.addresses || [])) {
    updated.addresses = newAddresses;
  }

  if (draft.port.trim() !== (current.port || "")) {
    updated.port = draft.port.trim() || null;
  }

  // A masked key was never shown to the operator, so it is never resent.
  if (draft.privateKey !== MASKED_SECRET && draft.privateKey.trim() !== "") {
    updated.private_key = draft.privateKey.trim();
  }

  if (draft.mtu.trim() !== (current.mtu || "")) {
    updated.mtu = draft.mtu.trim() || null;
  }

  if (draft.fwmark.trim() !== (current.fwmark || "")) {
    updated.fwmark = draft.fwmark.trim() || null;
  }

  if (draft.perClientThread !== current.per_client_thread) {
    updated.per_client_thread = draft.perClientThread;
  }

  const newMss = mssValue(draft);
  if (newMss !== (current.mss_clamping || null)) {
    updated.mss_clamping = newMss;
  }

  if (draft.disabled !== (current.disabled || false)) {
    updated.disabled = draft.disabled;
  }

  return Object.keys(updated).length === 0 ? null : updated;
}

/** Form state for an interface being edited, read off the stored record. */
export function interfaceDraftFrom(current: WireGuardInterface): InterfaceDraft {
  const mss = current.mss_clamping || "";
  const isPreset = !mss || mss === "clamp-mss-to-pmtu";
  return {
    name: current.name,
    description: current.description || "",
    addresses: current.addresses.join(", "),
    port: current.port || "",
    privateKey: current.private_key || "",
    mtu: current.mtu || "",
    fwmark: current.fwmark || "",
    perClientThread: current.per_client_thread,
    mssClamping: isPreset ? (mss ? "auto" : "off") : "custom",
    mssCustomValue: isPreset ? "" : mss,
    disabled: current.disabled || false,
  };
}

// ============================================================================
// Peer
// ============================================================================

export interface PeerDraft {
  name: string;
  publicKey: string;
  allowedIps: string;
  presharedKey: string;
  address: string;
  port: string;
  persistentKeepalive: string;
  description: string;
  disabled: boolean;
  hostName: string;
}

export interface PeerCreateConfig {
  name: string;
  public_key: string;
  allowed_ips: string[];
  preshared_key?: string;
  address?: string;
  port?: string;
  persistent_keepalive?: string;
  description?: string;
  disabled?: boolean;
  host_name?: string;
}

export interface PeerUpdateConfig {
  public_key?: string;
  allowed_ips?: string[];
  preshared_key?: string | null;
  address?: string | null;
  port?: string | null;
  persistent_keepalive?: string | null;
  description?: string | null;
  disabled?: boolean;
  host_name?: string | null;
}

/**
 * Public key and allowed IPs are required in both modes. The name rules are
 * create-only: on edit the name is locked to the stored peer, so checking it
 * against the interface's peers would reject the peer for being itself. The
 * range keys take {min}/{max} from peerErrorValues.
 */
export type PeerValidationError =
  | "peerNameRequired"
  | "peerNameSpaces"
  | "publicKeyRequired"
  | "allowedIpsRequired"
  | "peerExists"
  | PeerRangeError;

/** Lab node.def ranges of the numeric peer leaves (the same on 1.4 and 1.5). */
export const PEER_RANGES = {
  portRange: { min: 1, max: 65535 },
  persistentKeepaliveRange: { min: 1, max: 65535 },
} as const satisfies Record<string, NumberRange>;

export type PeerRangeError = keyof typeof PEER_RANGES;

/** The {min}/{max} of a range error; no values for the other keys. */
export function peerErrorValues(error: PeerValidationError): Partial<NumberRange> {
  return isKeyOf(PEER_RANGES, error) ? { ...PEER_RANGES[error] } : {};
}

export function validatePeer(
  draft: PeerDraft,
  options: { isCreate: boolean; existingPeerNames: string[] },
): PeerValidationError | null {
  const name = draft.name.trim();
  if (options.isCreate) {
    if (!name) {
      return "peerNameRequired";
    }
    if (/\s/.test(name)) {
      return "peerNameSpaces";
    }
  }
  if (!draft.publicKey.trim()) {
    return "publicKeyRequired";
  }
  if (!draft.allowedIps.trim()) {
    return "allowedIpsRequired";
  }
  if (options.isCreate && options.existingPeerNames.includes(name)) {
    return "peerExists";
  }
  if (!inRange(draft.port, PEER_RANGES.portRange)) {
    return "portRange";
  }
  if (!inRange(draft.persistentKeepalive, PEER_RANGES.persistentKeepaliveRange)) {
    return "persistentKeepaliveRange";
  }
  return null;
}

export function buildPeerCreateConfig(
  draft: PeerDraft,
  hostNameSupported = true,
): PeerCreateConfig {
  const config: PeerCreateConfig = {
    name: draft.name.trim(),
    public_key: draft.publicKey.trim(),
    allowed_ips: splitList(draft.allowedIps),
  };

  if (draft.presharedKey.trim()) config.preshared_key = draft.presharedKey.trim();
  if (draft.address.trim()) config.address = draft.address.trim();
  if (draft.port.trim()) config.port = draft.port.trim();
  if (draft.persistentKeepalive.trim()) {
    config.persistent_keepalive = draft.persistentKeepalive.trim();
  }
  if (draft.description.trim()) config.description = draft.description.trim();
  if (draft.disabled) config.disabled = true;
  if (hostNameSupported && draft.hostName.trim()) config.host_name = draft.hostName.trim();

  return config;
}

/**
 * Fields the operator actually changed. Returns null when nothing changed, so
 * the caller can close without sending a write.
 */
export function buildPeerUpdateConfig(
  draft: PeerDraft,
  current: WireGuardPeer,
  hostNameSupported = true,
): PeerUpdateConfig | null {
  const updated: PeerUpdateConfig = {};

  if (draft.publicKey.trim() !== (current.public_key || "")) {
    updated.public_key = draft.publicKey.trim();
  }

  const newAllowedIps = splitList(draft.allowedIps);
  if (JSON.stringify(newAllowedIps) !== JSON.stringify(current.allowed_ips)) {
    updated.allowed_ips = newAllowedIps;
  }

  // A masked key was never shown to the operator, so it is never resent.
  if (draft.presharedKey !== MASKED_SECRET) {
    const storedPsk =
      current.preshared_key === MASKED_SECRET ? MASKED_SECRET : current.preshared_key || "";
    if (draft.presharedKey.trim() !== storedPsk) {
      updated.preshared_key = draft.presharedKey.trim() || null;
    }
  }

  if (draft.address.trim() !== (current.address || "")) {
    updated.address = draft.address.trim() || null;
  }

  if (draft.port.trim() !== (current.port || "")) {
    updated.port = draft.port.trim() || null;
  }

  if (draft.persistentKeepalive.trim() !== (current.persistent_keepalive || "")) {
    updated.persistent_keepalive = draft.persistentKeepalive.trim() || null;
  }

  if (draft.description.trim() !== (current.description || "")) {
    updated.description = draft.description.trim() || null;
  }

  if (draft.disabled !== (current.disabled || false)) {
    updated.disabled = draft.disabled;
  }

  if (hostNameSupported && draft.hostName.trim() !== (current.host_name || "")) {
    updated.host_name = draft.hostName.trim() || null;
  }

  return Object.keys(updated).length === 0 ? null : updated;
}

/** Form state for a peer being edited, read off the stored record. */
export function peerDraftFrom(current: WireGuardPeer): PeerDraft {
  return {
    name: current.name,
    publicKey: current.public_key || "",
    allowedIps: current.allowed_ips.join(", "),
    presharedKey: current.preshared_key || "",
    address: current.address || "",
    port: current.port || "",
    persistentKeepalive: current.persistent_keepalive || "",
    description: current.description || "",
    disabled: current.disabled || false,
    hostName: current.host_name || "",
  };
}
