import type {
  BatchOperation,
  NumericRange,
  SNMPCapabilities,
  SNMPCommunity,
  SNMPConfig,
  SNMPListenAddress,
  SNMPScriptExtension,
  SNMPTrapTarget,
  SNMPv3Credential,
  SNMPv3Group,
  SNMPv3TrapTarget,
  SNMPv3User,
  SNMPv3View,
  SNMPv3ViewOid,
} from "./snmp";
import { canonicalPrefix, isIPAddress, isIPPrefix } from "@/lib/validators/ip-address";
import { inRange } from "@/lib/validators/number-range";
import { utf8Length } from "@/lib/validators/utf8-length";
import { withPendingValue } from "@/lib/multi-value-pending";

/** What GET /config returns for a stored secret. Never sent back. */
export const MASKED_SECRET = "***";

// Tag-name regexes from the lab node.def, minus the comma the batch splits on.
/** `community <name>`: `[[:alnum:]-_!@*#]{1,100}` (the length comes from capabilities). */
const COMMUNITY_NAME = /^[A-Za-z0-9\-_!@*#]+$/;
/** `script-extensions extension-name <name>`. */
const EXTENSION_NAME = /^[a-z0-9.\-_]+$/;
/** `script-extensions extension-name <n> script`: a bare file name in /config/user-data (no `/`, no leading dot). */
const EXTENSION_SCRIPT = /^[a-z0-9_-][a-z0-9._-]*$/;
/** `v3 user <name>` and `v3 view <name>`: `[^()|-]+` (no `-`). */
const V3_USER_VIEW_NAME = /^[^(),|-]+$/;
/** `v3 group <name>`: free text. */
const V3_GROUP_NAME = /^[^,]+$/;
/** `v3 engineid`: an even count of 2-36 lowercase hex digits. */
const ENGINE_ID = /^([0-9a-f][0-9a-f]){1,18}$/;
/** `v3 view <v> oid <oid>`. */
const OID = /^[0-9]+(\.[0-9]+)*$/;
/** `v3 view <v> oid <oid> mask`. */
const OID_MASK = /^[0-9a-f]{2}([.:][0-9a-f]{2})*$/;
/** `encrypted-password`: lowercase hex (blank is "keep", never sent). */
const ENCRYPTED_KEY = /^[0-9a-f]+$/;

export type SecretMode = "plaintext" | "encrypted";
export const SECRET_MODES: readonly SecretMode[] = ["plaintext", "encrypted"];

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function orNull(value: string): string | null {
  return value === "" ? null : value;
}

/** A typed secret: blank is null ("keep" when one is stored); not trimmed. */
function secret(value: string): string | null {
  return text(value) === "" ? null : value;
}

/** A port or count: digits are canonical (`0161` is `161`), anything else stays for the check to reject. */
function whole(value: string): string | null {
  const trimmed = text(value);
  if (!trimmed) return null;
  return /^\d+$/.test(trimmed) ? String(Number(trimmed)) : trimmed;
}

/** Trimmed, blank-free values, de-duplicated by `key` (the first spelling wins). */
function uniqueValues(values: readonly string[], key: (value: string) => string = (value) => value): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = text(raw);
    if (!value || seen.has(key(value))) continue;
    seen.add(key(value));
    out.push(value);
  }
  return out;
}

function codePoints(value: string): number {
  return [...value].length;
}

/** Which password leaf is stored for a credential, if any. */
export function storedSecretMode(credential: SNMPv3Credential | null | undefined): SecretMode | null {
  if (credential?.encrypted_password) return "encrypted";
  if (credential?.plaintext_password) return "plaintext";
  return null;
}

// ---------------------------------------------------------------------------
// Drafts (the modals' raw field values) and the one normalizer each
// ---------------------------------------------------------------------------

/** One password field: the mode toggle and the typed text ("" keeps a stored one). */
export interface SecretDraft {
  mode: SecretMode;
  value: string;
}

/** A typed secret; `value` null keeps the stored one. */
export interface SecretSetting {
  mode: SecretMode;
  value: string | null;
}

function secretDraft(credential: SNMPv3Credential | null | undefined): SecretDraft {
  return { mode: storedSecretMode(credential) ?? "plaintext", value: "" };
}

function normalizeSecret(draft: SecretDraft): SecretSetting {
  return { mode: draft.mode, value: secret(draft.value) };
}

/** New keys for one user while the engine id changes (the stored keys were derived from the old one). */
export interface SNMPUserRekeyDraft {
  name: string;
  auth: SecretDraft;
  privacy: SecretDraft;
}

export interface SNMPUserRekey {
  name: string;
  auth: SecretSetting;
  privacy: SecretSetting;
}

export interface SNMPGeneralDraft {
  contact: string;
  description: string;
  location: string;
  /** "" is unset (the lab default). */
  protocol: string;
  trapSource: string;
  vrf: string;
  engineid: string;
  smuxPeers: string[];
  oidEnable: string[];
  mibInterfaces: string[];
  mibInterfaceMax: string;
  /** One row per configured user, in the config order. */
  rekeys: SNMPUserRekeyDraft[];
}

/** What the general settings modal saves. */
export interface SNMPGeneralSettings {
  contact: string | null;
  description: string | null;
  location: string | null;
  protocol: string | null;
  trap_source: string | null;
  vrf: string | null;
  engineid: string | null;
  smux_peers: string[];
  oid_enable: string[];
  mib_interfaces: string[];
  mib_interface_max: string | null;
  rekeys: SNMPUserRekey[];
}

export function snmpGeneralDraft(config: SNMPConfig): SNMPGeneralDraft {
  return {
    contact: config.contact ?? "",
    description: config.description ?? "",
    location: config.location ?? "",
    protocol: config.protocol ?? "",
    trapSource: config.trap_source ?? "",
    vrf: config.vrf ?? "",
    engineid: config.v3.engineid ?? "",
    smuxPeers: [...config.smux_peers],
    oidEnable: [...config.oid_enable],
    mibInterfaces: [...config.mib_interfaces],
    mibInterfaceMax: config.mib_interface_max ?? "",
    rekeys: config.v3.users.map((user) => ({
      name: user.name,
      auth: { mode: "plaintext", value: "" },
      privacy: { mode: "plaintext", value: "" },
    })),
  };
}

/**
 * What the save check and the emit both read: trimmed text with blanks as
 * unset, lists trimmed and de-duplicated, a canonical interface-max, and the
 * typed re-keys (secrets are not trimmed).
 */
export function normalizeGeneralDraft(draft: SNMPGeneralDraft): SNMPGeneralSettings {
  return {
    contact: orNull(text(draft.contact)),
    description: orNull(text(draft.description)),
    location: orNull(text(draft.location)),
    protocol: orNull(text(draft.protocol)),
    trap_source: orNull(text(draft.trapSource)),
    vrf: orNull(text(draft.vrf)),
    engineid: orNull(text(draft.engineid)),
    smux_peers: uniqueValues(draft.smuxPeers),
    oid_enable: uniqueValues(draft.oidEnable),
    mib_interfaces: uniqueValues(draft.mibInterfaces),
    mib_interface_max: whole(draft.mibInterfaceMax),
    rekeys: draft.rekeys.map((row) => ({
      name: row.name,
      auth: normalizeSecret(row.auth),
      privacy: normalizeSecret(row.privacy),
    })),
  };
}

/** The engine id changes while users exist: their stored keys must be set again. */
export function snmpEngineIdRekeyed(original: SNMPConfig, engineid: string | null): boolean {
  return original.v3.users.length > 0 && engineid !== null && engineid !== (original.v3.engineid ?? null);
}

export interface SNMPListenAddressDraft {
  address: string;
  port: string;
}

export function snmpListenAddressDraft(entry: SNMPListenAddress | null): SNMPListenAddressDraft {
  return { address: entry?.address ?? "", port: entry?.port ?? "" };
}

export function normalizeListenAddressDraft(draft: SNMPListenAddressDraft): SNMPListenAddress {
  return { address: text(draft.address), port: whole(draft.port) };
}

export interface SNMPCommunityDraft {
  name: string;
  /** "" is unset (the lab default). */
  authorization: string;
  clients: string[];
  networks: string[];
}

export function snmpCommunityDraft(entry: SNMPCommunity | null): SNMPCommunityDraft {
  return {
    name: entry?.name ?? "",
    authorization: entry?.authorization ?? "",
    clients: [...(entry?.clients ?? [])],
    networks: [...(entry?.networks ?? [])],
  };
}

export function normalizeCommunityDraft(draft: SNMPCommunityDraft): SNMPCommunity {
  return {
    name: text(draft.name),
    authorization: orNull(text(draft.authorization)),
    clients: uniqueValues(draft.clients, canonicalPrefix),
    networks: uniqueValues(draft.networks, canonicalPrefix),
  };
}

export interface SNMPTrapTargetDraft {
  address: string;
  /** Loads blank when one is stored: blank keeps it, typed text replaces it. */
  community: string;
  port: string;
}

export function snmpTrapTargetDraft(entry: SNMPTrapTarget | null): SNMPTrapTargetDraft {
  return { address: entry?.address ?? "", community: "", port: entry?.port ?? "" };
}

/** `community` null keeps the stored one. */
export function normalizeTrapTargetDraft(draft: SNMPTrapTargetDraft): SNMPTrapTarget {
  return { address: text(draft.address), community: secret(draft.community), port: whole(draft.port) };
}

export interface SNMPScriptExtensionDraft {
  name: string;
  script: string;
}

export function snmpScriptExtensionDraft(entry: SNMPScriptExtension | null): SNMPScriptExtensionDraft {
  return { name: entry?.name ?? "", script: entry?.script ?? "" };
}

export function normalizeScriptExtensionDraft(draft: SNMPScriptExtensionDraft): SNMPScriptExtension {
  return { name: text(draft.name), script: orNull(text(draft.script)) };
}

export interface SNMPv3GroupDraft {
  name: string;
  /** "" is unset (the lab default). */
  mode: string;
  /** "" is unset (the lab default). */
  seclevel: string;
  view: string;
}

export function snmpV3GroupDraft(entry: SNMPv3Group | null): SNMPv3GroupDraft {
  return {
    name: entry?.name ?? "",
    mode: entry?.mode ?? "",
    seclevel: entry?.seclevel ?? "",
    view: entry?.view ?? "",
  };
}

export function normalizeV3GroupDraft(draft: SNMPv3GroupDraft): SNMPv3Group {
  return {
    name: text(draft.name),
    mode: orNull(text(draft.mode)),
    seclevel: orNull(text(draft.seclevel)),
    view: orNull(text(draft.view)),
  };
}

export interface SNMPv3ViewOidDraft {
  oid: string;
  mask: string;
  exclude: string[];
  /** The row's exclude add-box text: saved too when it was typed but not added. */
  pendingExclude?: string;
}

export interface SNMPv3ViewDraft {
  name: string;
  oids: SNMPv3ViewOidDraft[];
}

export function snmpV3ViewDraft(entry: SNMPv3View | null): SNMPv3ViewDraft {
  return {
    name: entry?.name ?? "",
    oids: (entry?.oids ?? []).map((row) => ({ oid: row.oid, mask: row.mask ?? "", exclude: [...row.exclude] })),
  };
}

/** A row's excluded OIDs with the text still in its add box. */
function viewRowExcludes(row: SNMPv3ViewOidDraft): string[] {
  return uniqueValues(withPendingValue(row.exclude, row.pendingExclude ?? ""));
}

function viewRowBlank(row: SNMPv3ViewOidDraft): boolean {
  return !text(row.oid) && !text(row.mask) && viewRowExcludes(row).length === 0;
}

/** Fully blank rows (just added, never filled) are dropped; a row with data keeps a blank OID for the check. */
export function normalizeV3ViewDraft(draft: SNMPv3ViewDraft): SNMPv3View {
  return {
    name: text(draft.name),
    oids: draft.oids
      .filter((row) => !viewRowBlank(row))
      .map((row) => ({ oid: text(row.oid), mask: orNull(text(row.mask)), exclude: viewRowExcludes(row) })),
  };
}

/** `auth` or `privacy` of a user or v3 trap target. */
export interface CredentialDraft {
  /** "" is unset (the lab default). */
  type: string;
  secret: SecretDraft;
}

export interface CredentialSetting {
  type: string | null;
  secret: SecretSetting;
}

function credentialDraft(credential: SNMPv3Credential | null | undefined): CredentialDraft {
  return { type: credential?.type ?? "", secret: secretDraft(credential) };
}

function normalizeCredential(draft: CredentialDraft): CredentialSetting {
  return { type: orNull(text(draft.type)), secret: normalizeSecret(draft.secret) };
}

export interface SNMPv3UserDraft {
  name: string;
  group: string;
  /** "" is unset (the lab default). */
  mode: string;
  auth: CredentialDraft;
  privacy: CredentialDraft;
}

/** What the user modal saves. */
export interface SNMPv3UserSettings {
  name: string;
  group: string | null;
  mode: string | null;
  auth: CredentialSetting;
  privacy: CredentialSetting;
}

export function snmpV3UserDraft(entry: SNMPv3User | null): SNMPv3UserDraft {
  return {
    name: entry?.name ?? "",
    group: entry?.group ?? "",
    mode: entry?.mode ?? "",
    auth: credentialDraft(entry?.auth),
    privacy: credentialDraft(entry?.privacy),
  };
}

export function normalizeV3UserDraft(draft: SNMPv3UserDraft): SNMPv3UserSettings {
  return {
    name: text(draft.name),
    group: orNull(text(draft.group)),
    mode: orNull(text(draft.mode)),
    auth: normalizeCredential(draft.auth),
    privacy: normalizeCredential(draft.privacy),
  };
}

export interface SNMPv3TrapTargetDraft {
  address: string;
  /** "" is unset. */
  user: string;
  /** "" is unset (the lab default). */
  type: string;
  /** "" is unset (the lab default). */
  protocol: string;
  port: string;
  auth: CredentialDraft;
  privacy: CredentialDraft;
}

/** What the v3 trap-target modal saves. */
export interface SNMPv3TrapTargetSettings {
  address: string;
  user: string | null;
  type: string | null;
  protocol: string | null;
  port: string | null;
  auth: CredentialSetting;
  privacy: CredentialSetting;
}

export function snmpV3TrapTargetDraft(entry: SNMPv3TrapTarget | null): SNMPv3TrapTargetDraft {
  return {
    address: entry?.address ?? "",
    user: entry?.user ?? "",
    type: entry?.type ?? "",
    protocol: entry?.protocol ?? "",
    port: entry?.port ?? "",
    auth: credentialDraft(entry?.auth),
    privacy: credentialDraft(entry?.privacy),
  };
}

export function normalizeV3TrapTargetDraft(draft: SNMPv3TrapTargetDraft): SNMPv3TrapTargetSettings {
  return {
    address: text(draft.address),
    user: orNull(text(draft.user)),
    type: orNull(text(draft.type)),
    protocol: orNull(text(draft.protocol)),
    port: whole(draft.port),
    auth: normalizeCredential(draft.auth),
    privacy: normalizeCredential(draft.privacy),
  };
}

// ---------------------------------------------------------------------------
// Save checks
// ---------------------------------------------------------------------------

type NoValues = Record<string, never>;

/**
 * Nothing to check: an edit that sends nothing, or an Add with nothing typed
 * (the modal keeps Save disabled for both).
 */
function untouched<S, U>(
  original: S | null,
  updated: U,
  blank: U,
  saveOps: (original: S | null, updated: U) => BatchOperation[],
): boolean {
  if (original === null) return JSON.stringify(updated) === JSON.stringify(blank);
  return saveOps(original, updated).length === 0;
}

/** Why a typed secret cannot be sent. */
export type SecretIssue = "Required" | "Masked" | "TooShort" | "KeyInvalid";

/**
 * `required`: a value must be typed (nothing stored, or the stored leaf no
 * longer fits). The lab takes `plaintext-password` `.{min,}`, which counts UTF-8
 * bytes, and `encrypted-password` as lowercase hex.
 */
function secretIssue(setting: SecretSetting, required: boolean, min: number): SecretIssue | null {
  const value = setting.value;
  if (value === null) return required ? "Required" : null;
  if (value === MASKED_SECRET) return "Masked";
  if (setting.mode === "plaintext") return utf8Length(value) < min ? "TooShort" : null;
  return ENCRYPTED_KEY.test(value) ? null : "KeyInvalid";
}

function effectiveType(type: string | null | undefined, fallback: string): string {
  return type ?? fallback;
}

/** The effective auth type (unset is the default) differs between the stored and the typed one. */
function authTypeChanged(stored: string | null | undefined, typed: string | null, capabilities: SNMPCapabilities): boolean {
  const fallback = capabilities.features.v3.default_auth_type;
  return effectiveType(stored, fallback) !== effectiveType(typed, fallback);
}

/**
 * An edit changes the user's effective auth type (unset is the default).
 * VyOS derives both stored keys from it, so neither can be kept.
 */
export function snmpV3UserAuthRetyped(
  original: SNMPv3User | null,
  authType: string | null,
  capabilities: SNMPCapabilities,
): boolean {
  return original !== null && authTypeChanged(original.auth?.type, authType, capabilities);
}

/**
 * Which stored keys of a v3 trap target must be typed again. snmpd uses a
 * stored encrypted key as the master key of the auth hash it was derived with,
 * so a changed effective auth type leaves it wrong (the commit passes, the
 * traps fail). A stored plaintext key is derived with the current type.
 */
export function snmpV3TrapTargetRekeys(
  original: SNMPv3TrapTarget | null,
  authType: string | null,
  capabilities: SNMPCapabilities,
): { auth: boolean; privacy: boolean } {
  if (original === null || !authTypeChanged(original.auth?.type, authType, capabilities)) {
    return { auth: false, privacy: false };
  }
  return {
    auth: storedSecretMode(original.auth) === "encrypted",
    privacy: storedSecretMode(original.privacy) === "encrypted",
  };
}

export type SNMPGeneralProblem =
  | { key: "contactTooLong"; values: { max: number } }
  | { key: "locationTooLong"; values: { max: number } }
  | { key: "descriptionTooLong"; values: { max: number } }
  | { key: "trapSourceInvalid"; values: { value: string } }
  | { key: "engineIdInvalid"; values: { value: string } }
  | { key: "engineIdInUse"; values: NoValues }
  | { key: "mibInterfaceMaxRange"; values: NumericRange }
  | { key: `rekeyAuth${SecretIssue}`; values: { name: string; min: number } }
  | { key: `rekeyPrivacy${SecretIssue}`; values: { name: string; min: number } };

/** The first reason the lab would reject the general settings, or null. An untouched save is never blocked. */
export function snmpGeneralProblem(
  original: SNMPConfig,
  draft: SNMPGeneralDraft,
  capabilities: SNMPCapabilities,
): SNMPGeneralProblem | null {
  const updated = normalizeGeneralDraft(draft);
  if (snmpGeneralSaveOps(original, updated).length === 0) return null;
  const max = capabilities.features.snmp.text_max_length;
  // `.{1,255}` / `.{0,255}` on the lab count UTF-8 bytes.
  if (updated.contact !== null && utf8Length(updated.contact) > max) return { key: "contactTooLong", values: { max } };
  if (updated.location !== null && utf8Length(updated.location) > max) return { key: "locationTooLong", values: { max } };
  if (updated.description !== null && utf8Length(updated.description) > max) {
    return { key: "descriptionTooLong", values: { max } };
  }
  if (updated.trap_source !== null && !isIPAddress(updated.trap_source)) {
    return { key: "trapSourceInvalid", values: { value: updated.trap_source } };
  }
  if (updated.engineid !== null && !ENGINE_ID.test(updated.engineid)) {
    return { key: "engineIdInvalid", values: { value: updated.engineid } };
  }
  if (updated.engineid === null && original.v3.engineid !== null && original.v3.users.length > 0) {
    return { key: "engineIdInUse", values: {} };
  }
  const range = capabilities.features.mib.interface_max_range;
  if (!inRange(draft.mibInterfaceMax, range)) {
    return { key: "mibInterfaceMaxRange", values: { min: range.min, max: range.max } };
  }
  if (snmpEngineIdRekeyed(original, updated.engineid)) {
    const min = capabilities.features.v3.password_min_length;
    for (const user of original.v3.users) {
      const row = updated.rekeys.find((rekey) => rekey.name === user.name);
      const auth = row ? secretIssue(row.auth, true, min) : "Required";
      if (auth) return { key: `rekeyAuth${auth}`, values: { name: user.name, min } };
      const privacy = row ? secretIssue(row.privacy, true, min) : "Required";
      if (privacy) return { key: `rekeyPrivacy${privacy}`, values: { name: user.name, min } };
    }
  }
  return null;
}

export type SNMPListenAddressProblem =
  | { key: "addressRequired"; values: NoValues }
  | { key: "addressInvalid"; values: { value: string } }
  | { key: "addressExists"; values: { address: string } }
  | { key: "portRange"; values: NumericRange };

/** `existing` are the configured listen addresses (Add rejects a taken one). */
export function snmpListenAddressProblem(
  original: SNMPListenAddress | null,
  draft: SNMPListenAddressDraft,
  existing: readonly string[],
  capabilities: SNMPCapabilities,
): SNMPListenAddressProblem | null {
  const updated = normalizeListenAddressDraft(draft);
  if (untouched(original, updated, normalizeListenAddressDraft(snmpListenAddressDraft(null)), snmpListenAddressSaveOps)) {
    return null;
  }
  if (!updated.address) return { key: "addressRequired", values: {} };
  if (!isIPAddress(updated.address)) return { key: "addressInvalid", values: { value: updated.address } };
  if (original === null && existing.some((address) => canonicalPrefix(address) === canonicalPrefix(updated.address))) {
    return { key: "addressExists", values: { address: updated.address } };
  }
  const range = capabilities.features.listen_address.port_range;
  if (!inRange(draft.port, range)) return { key: "portRange", values: { min: range.min, max: range.max } };
  return null;
}

export type SNMPCommunityProblem =
  | { key: "nameRequired"; values: NoValues }
  | { key: "nameInvalid"; values: { value: string } }
  | { key: "nameTooLong"; values: { max: number } }
  | { key: "nameExists"; values: { name: string } }
  | { key: "clientInvalid"; values: { value: string } }
  | { key: "networkInvalid"; values: { value: string } };

/** The text still in the community's add boxes. */
export interface SNMPCommunityTyped {
  clients: string;
  networks: string;
}

/**
 * The first reason the lab would reject this community, or null. A client or network equal to its
 * `unchecked` text (still being typed) counts as present, but its own address check waits for Save.
 */
export function snmpCommunityProblem(
  original: SNMPCommunity | null,
  draft: SNMPCommunityDraft,
  existing: readonly string[],
  capabilities: SNMPCapabilities,
  unchecked: Partial<SNMPCommunityTyped> = {},
): SNMPCommunityProblem | null {
  const updated = normalizeCommunityDraft(draft);
  if (untouched(original, updated, normalizeCommunityDraft(snmpCommunityDraft(null)), snmpCommunitySaveOps)) return null;
  if (!updated.name) return { key: "nameRequired", values: {} };
  if (!COMMUNITY_NAME.test(updated.name)) return { key: "nameInvalid", values: { value: updated.name } };
  const max = capabilities.features.community.name_max_length;
  if (codePoints(updated.name) > max) return { key: "nameTooLong", values: { max } };
  if (original === null && existing.includes(updated.name)) return { key: "nameExists", values: { name: updated.name } };
  const client = updated.clients.find((value) => value !== unchecked.clients && !isIPAddress(value));
  if (client !== undefined) return { key: "clientInvalid", values: { value: client } };
  const network = updated.networks.find((value) => value !== unchecked.networks && !isIPPrefix(value));
  if (network !== undefined) return { key: "networkInvalid", values: { value: network } };
  return null;
}

/** The community modal's check with the text still in its add boxes (`typed`), which is saved too. */
interface SNMPCommunityTypedCheck {
  /** The draft with the typed client and network joined, as Save sends it. */
  submitted: SNMPCommunityDraft;
  /** What Save refuses. */
  onSave: SNMPCommunityProblem | null;
  /** What the dialog shows while editing: an error caused only by unfinished typed text waits for Save. */
  shown: SNMPCommunityProblem | null;
}

export function snmpCommunityTypedCheck(
  original: SNMPCommunity | null,
  draft: SNMPCommunityDraft,
  typed: SNMPCommunityTyped,
  existing: readonly string[],
  capabilities: SNMPCapabilities,
): SNMPCommunityTypedCheck {
  // Both lists are de-duplicated by canonicalPrefix, so typed text is compared by it too.
  const submitted: SNMPCommunityDraft = {
    ...draft,
    clients: withPendingValue(draft.clients, typed.clients, canonicalPrefix),
    networks: withPendingValue(draft.networks, typed.networks, canonicalPrefix),
  };
  // Text equal to a value already in the list adds nothing, so that value is checked as usual.
  const unfinished = (listed: readonly string[], value: string) => {
    const trimmed = value.trim();
    return listed.some((item) => canonicalPrefix(text(item)) === canonicalPrefix(trimmed)) ? "" : trimmed;
  };
  return {
    submitted,
    onSave: snmpCommunityProblem(original, submitted, existing, capabilities),
    shown: snmpCommunityProblem(original, submitted, existing, capabilities, {
      clients: unfinished(draft.clients, typed.clients),
      networks: unfinished(draft.networks, typed.networks),
    }),
  };
}

export type SNMPTrapTargetProblem =
  | { key: "addressRequired"; values: NoValues }
  | { key: "addressInvalid"; values: { value: string } }
  | { key: "addressExists"; values: { address: string } }
  | { key: "communityRequired"; values: NoValues }
  | { key: "communityMasked"; values: NoValues }
  | { key: "portRange"; values: NumericRange };

export function snmpTrapTargetProblem(
  original: SNMPTrapTarget | null,
  draft: SNMPTrapTargetDraft,
  existing: readonly string[],
  capabilities: SNMPCapabilities,
): SNMPTrapTargetProblem | null {
  const updated = normalizeTrapTargetDraft(draft);
  const blank = normalizeTrapTargetDraft(snmpTrapTargetDraft(null));
  // A typed mask sends nothing but is still an edit to reject.
  if (updated.community !== MASKED_SECRET && untouched(original, updated, blank, snmpTrapTargetSaveOps)) return null;
  if (!updated.address) return { key: "addressRequired", values: {} };
  if (!isIPAddress(updated.address)) return { key: "addressInvalid", values: { value: updated.address } };
  if (original === null && existing.some((address) => canonicalPrefix(address) === canonicalPrefix(updated.address))) {
    return { key: "addressExists", values: { address: updated.address } };
  }
  // The lab needs a community on every v1/v2c trap target.
  if (updated.community === null && original?.community !== MASKED_SECRET) return { key: "communityRequired", values: {} };
  if (updated.community === MASKED_SECRET) return { key: "communityMasked", values: {} };
  const range = capabilities.features.trap_target.port_range;
  if (!inRange(draft.port, range)) return { key: "portRange", values: { min: range.min, max: range.max } };
  return null;
}

export type SNMPScriptExtensionProblem =
  | { key: "nameRequired"; values: NoValues }
  | { key: "nameInvalid"; values: { value: string } }
  | { key: "nameExists"; values: { name: string } }
  | { key: "scriptRequired"; values: NoValues }
  | { key: "scriptInvalid"; values: { value: string } };

export function snmpScriptExtensionProblem(
  original: SNMPScriptExtension | null,
  draft: SNMPScriptExtensionDraft,
  existing: readonly string[],
): SNMPScriptExtensionProblem | null {
  const updated = normalizeScriptExtensionDraft(draft);
  const blank = normalizeScriptExtensionDraft(snmpScriptExtensionDraft(null));
  if (untouched(original, updated, blank, snmpScriptExtensionSaveOps)) return null;
  if (!updated.name) return { key: "nameRequired", values: {} };
  if (!EXTENSION_NAME.test(updated.name)) return { key: "nameInvalid", values: { value: updated.name } };
  if (original === null && existing.includes(updated.name)) return { key: "nameExists", values: { name: updated.name } };
  // The lab needs a script on every extension.
  if (updated.script === null) return { key: "scriptRequired", values: {} };
  if (!EXTENSION_SCRIPT.test(updated.script)) return { key: "scriptInvalid", values: { value: updated.script } };
  return null;
}

export type SNMPv3GroupProblem =
  | { key: "nameRequired"; values: NoValues }
  | { key: "nameInvalid"; values: { value: string } }
  | { key: "nameExists"; values: { name: string } }
  | { key: "viewRequired"; values: NoValues };

export function snmpV3GroupProblem(
  original: SNMPv3Group | null,
  draft: SNMPv3GroupDraft,
  existing: readonly string[],
): SNMPv3GroupProblem | null {
  const updated = normalizeV3GroupDraft(draft);
  if (untouched(original, updated, normalizeV3GroupDraft(snmpV3GroupDraft(null)), snmpV3GroupSaveOps)) return null;
  if (!updated.name) return { key: "nameRequired", values: {} };
  if (!V3_GROUP_NAME.test(updated.name)) return { key: "nameInvalid", values: { value: updated.name } };
  if (original === null && existing.includes(updated.name)) return { key: "nameExists", values: { name: updated.name } };
  // The lab needs a view on every group.
  if (updated.view === null) return { key: "viewRequired", values: {} };
  return null;
}

export type SNMPv3ViewProblem =
  | { key: "nameRequired"; values: NoValues }
  | { key: "nameInvalid"; values: { value: string } }
  | { key: "nameExists"; values: { name: string } }
  | { key: "oidRequired"; values: NoValues }
  | { key: "oidBlank"; values: { row: number } }
  | { key: "oidInvalid"; values: { oid: string } }
  | { key: "oidDuplicate"; values: { oid: string } }
  | { key: "maskInvalid"; values: { oid: string; mask: string } };

export function snmpV3ViewProblem(
  original: SNMPv3View | null,
  draft: SNMPv3ViewDraft,
  existing: readonly string[],
): SNMPv3ViewProblem | null {
  const updated = normalizeV3ViewDraft(draft);
  // A row with data but no OID sends nothing but is still an edit to reject.
  const blankOid = updated.oids.some((row) => !row.oid);
  if (!blankOid && untouched(original, updated, normalizeV3ViewDraft(snmpV3ViewDraft(null)), snmpV3ViewSaveOps)) {
    return null;
  }
  if (!updated.name) return { key: "nameRequired", values: {} };
  if (!V3_USER_VIEW_NAME.test(updated.name)) return { key: "nameInvalid", values: { value: updated.name } };
  if (original === null && existing.includes(updated.name)) return { key: "nameExists", values: { name: updated.name } };
  // The lab needs at least one OID per view; to remove them all, delete the view.
  if (updated.oids.length === 0) return { key: "oidRequired", values: {} };
  const seen = new Set<string>();
  const rows = draft.oids.filter((row) => !viewRowBlank(row));
  for (const [index, row] of updated.oids.entries()) {
    if (!row.oid) return { key: "oidBlank", values: { row: draft.oids.indexOf(rows[index]) + 1 } };
    if (!OID.test(row.oid)) return { key: "oidInvalid", values: { oid: row.oid } };
    if (seen.has(row.oid)) return { key: "oidDuplicate", values: { oid: row.oid } };
    seen.add(row.oid);
    if (row.mask !== null && !OID_MASK.test(row.mask)) return { key: "maskInvalid", values: { oid: row.oid, mask: row.mask } };
  }
  return null;
}

export type CredentialProblem =
  | { key: `auth${SecretIssue}`; values: { min: number } }
  | { key: `privacy${SecretIssue}`; values: { min: number } };

export type SNMPv3UserProblem =
  | { key: "nameRequired"; values: NoValues }
  | { key: "nameInvalid"; values: { value: string } }
  | { key: "nameExists"; values: { name: string } }
  | { key: "engineIdRequired"; values: NoValues }
  | { key: "groupRequired"; values: NoValues }
  | { key: "authTypeNeedsKeys"; values: NoValues }
  | CredentialProblem;

/**
 * `engineid` is the configured engine id: the lab rejects any user without
 * one. A user needs a group, an auth key and a privacy key. VyOS derives the
 * stored keys from the auth type, so changing it on an edit needs both keys
 * typed again.
 */
export function snmpV3UserProblem(
  original: SNMPv3User | null,
  draft: SNMPv3UserDraft,
  existing: readonly string[],
  engineid: string | null,
  capabilities: SNMPCapabilities,
): SNMPv3UserProblem | null {
  const updated = normalizeV3UserDraft(draft);
  const blank = normalizeV3UserDraft(snmpV3UserDraft(null));
  // A typed mask sends nothing but is still an edit to reject.
  const masked = updated.auth.secret.value === MASKED_SECRET || updated.privacy.secret.value === MASKED_SECRET;
  if (!masked && untouched(original, updated, blank, snmpV3UserSaveOps)) return null;
  if (!updated.name) return { key: "nameRequired", values: {} };
  if (!V3_USER_VIEW_NAME.test(updated.name)) return { key: "nameInvalid", values: { value: updated.name } };
  if (original === null && existing.includes(updated.name)) return { key: "nameExists", values: { name: updated.name } };
  if (!engineid) return { key: "engineIdRequired", values: {} };
  if (updated.group === null) return { key: "groupRequired", values: {} };
  const v3 = capabilities.features.v3;
  const min = v3.password_min_length;
  const retype = snmpV3UserAuthRetyped(original, updated.auth.type, capabilities);
  if (retype && (updated.auth.secret.value === null || updated.privacy.secret.value === null)) {
    return { key: "authTypeNeedsKeys", values: {} };
  }
  const auth = secretIssue(updated.auth.secret, storedSecretMode(original?.auth) === null, min);
  if (auth) return { key: `auth${auth}`, values: { min } };
  const privacy = secretIssue(updated.privacy.secret, storedSecretMode(original?.privacy) === null, min);
  if (privacy) return { key: `privacy${privacy}`, values: { min } };
  return null;
}

export type SNMPv3TrapTargetProblem =
  | { key: "addressRequired"; values: NoValues }
  | { key: "addressInvalid"; values: { value: string } }
  | { key: "addressExists"; values: { address: string } }
  | { key: "portRange"; values: NumericRange }
  | { key: "authRekeyRequired"; values: { address: string } }
  | { key: "privacyRekeyRequired"; values: { address: string } }
  | CredentialProblem;

/**
 * A v3 trap target needs an auth and a privacy password, one leaf each. A
 * mode switch replaces the stored leaf, so it needs the new value typed, and
 * so does a stored encrypted key when the auth type changes.
 */
export function snmpV3TrapTargetProblem(
  original: SNMPv3TrapTarget | null,
  draft: SNMPv3TrapTargetDraft,
  existing: readonly string[],
  capabilities: SNMPCapabilities,
): SNMPv3TrapTargetProblem | null {
  const updated = normalizeV3TrapTargetDraft(draft);
  const blank = normalizeV3TrapTargetDraft(snmpV3TrapTargetDraft(null));
  // A typed mask, or a mode switch with no new value, sends nothing but is still an edit to reject.
  const pending = (credential: CredentialSetting, stored: SNMPv3Credential | null | undefined) =>
    credential.secret.value === MASKED_SECRET ||
    (storedSecretMode(stored) !== null && storedSecretMode(stored) !== credential.secret.mode);
  const edited = pending(updated.auth, original?.auth) || pending(updated.privacy, original?.privacy);
  if (!edited && untouched(original, updated, blank, snmpV3TrapTargetSaveOps)) return null;
  if (!updated.address) return { key: "addressRequired", values: {} };
  if (!isIPAddress(updated.address)) return { key: "addressInvalid", values: { value: updated.address } };
  if (original === null && existing.some((address) => canonicalPrefix(address) === canonicalPrefix(updated.address))) {
    return { key: "addressExists", values: { address: updated.address } };
  }
  const v3 = capabilities.features.v3;
  if (!inRange(draft.port, v3.port_range)) {
    return { key: "portRange", values: { min: v3.port_range.min, max: v3.port_range.max } };
  }
  const min = v3.password_min_length;
  // A changed auth type invalidates a stored encrypted key: it must be typed again.
  const rekeys = snmpV3TrapTargetRekeys(original, updated.auth.type, capabilities);
  if (rekeys.auth && updated.auth.secret.value === null) {
    return { key: "authRekeyRequired", values: { address: updated.address } };
  }
  if (rekeys.privacy && updated.privacy.secret.value === null) {
    return { key: "privacyRekeyRequired", values: { address: updated.address } };
  }
  const auth = secretIssue(updated.auth.secret, storedSecretMode(original?.auth) !== updated.auth.secret.mode, min);
  if (auth) return { key: `auth${auth}`, values: { min } };
  const privacy = secretIssue(
    updated.privacy.secret,
    storedSecretMode(original?.privacy) !== updated.privacy.secret.mode,
    min,
  );
  if (privacy) return { key: `privacy${privacy}`, values: { min } };
  return null;
}

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

/**
 * A single-value leaf: a set replaces the stored value, a cleared leaf is
 * deleted (only when one is stored). `target` is the op's leading arguments
 * (`name` or `view,oid`), or null for a global leaf.
 */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  target: string | null,
  before: string | null | undefined,
  after: string | null,
): void {
  const was = before ?? null;
  if (was === after) return;
  if (after !== null) ops.push({ op: setOp, value: target === null ? after : `${target},${after}` });
  else if (target === null) ops.push({ op: deleteOp });
  else ops.push({ op: deleteOp, value: target });
}

/**
 * A `multi:` leaf diffed by `key`: removed values deleted one by one (the bulk
 * delete when the list is emptied), added values set. Deletes name the stored
 * text.
 */
function listOps(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  deleteAllOp: string,
  target: string | null,
  before: readonly string[],
  after: readonly string[],
  key: (value: string) => string = (value) => value,
): void {
  const arg = (value: string) => (target === null ? value : `${target},${value}`);
  const kept = new Set(after.map(key));
  const had = new Set(before.map(key));
  if (before.length > 0 && after.length === 0) {
    ops.push(target === null ? { op: deleteAllOp } : { op: deleteAllOp, value: target });
  } else {
    for (const value of before) if (!kept.has(key(value))) ops.push({ op: deleteOp, value: arg(value) });
  }
  for (const value of after) if (!had.has(key(value))) ops.push({ op: setOp, value: arg(value) });
}

/**
 * The general settings. `mib` goes as one section delete when the save leaves
 * it with no interface and no interface-max (deleting the last leaf leaves a
 * bare node). A changed engine id while users exist re-sets every user's keys
 * in the same batch.
 */
export function snmpGeneralSaveOps(original: SNMPConfig, updated: SNMPGeneralSettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  leaf(ops, "set_contact", "delete_contact", null, original.contact, updated.contact);
  leaf(ops, "set_description", "delete_description", null, original.description, updated.description);
  leaf(ops, "set_location", "delete_location", null, original.location, updated.location);
  leaf(ops, "set_protocol", "delete_protocol", null, original.protocol, updated.protocol);
  leaf(ops, "set_trap_source", "delete_trap_source", null, original.trap_source, updated.trap_source);
  leaf(ops, "set_vrf", "delete_vrf", null, original.vrf, updated.vrf);
  leaf(ops, "set_v3_engineid", "delete_v3_engineid", null, original.v3.engineid, updated.engineid);
  if (snmpEngineIdRekeyed(original, updated.engineid)) {
    for (const user of original.v3.users) {
      const row = updated.rekeys.find((rekey) => rekey.name === user.name);
      if (!row) continue;
      userSecretOps(ops, "v3_user_auth", user.name, user.auth, row.auth);
      userSecretOps(ops, "v3_user_privacy", user.name, user.privacy, row.privacy);
    }
  }
  listOps(ops, "set_smux_peer", "delete_smux_peer", "delete_all_smux_peers", null, original.smux_peers, updated.smux_peers);
  listOps(
    ops,
    "set_oid_enable",
    "delete_oid_enable",
    "delete_all_oid_enable",
    null,
    original.oid_enable,
    updated.oid_enable,
  );
  const hadMib = original.mib_interfaces.length > 0 || original.mib_interface_max !== null;
  const hasMib = updated.mib_interfaces.length > 0 || updated.mib_interface_max !== null;
  if (hadMib && !hasMib) {
    ops.push({ op: "delete_mib" });
  } else {
    listOps(
      ops,
      "set_mib_interface",
      "delete_mib_interface",
      "delete_all_mib_interfaces",
      null,
      original.mib_interfaces,
      updated.mib_interfaces,
    );
    leaf(
      ops,
      "set_mib_interface_max",
      "delete_mib_interface_max",
      null,
      original.mib_interface_max,
      updated.mib_interface_max,
    );
  }
  return ops;
}

export function snmpListenAddressSaveOps(
  original: SNMPListenAddress | null,
  updated: SNMPListenAddress,
): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const address = updated.address;
  if (!address) return ops;
  if (original === null) ops.push({ op: "set_listen_address", value: address });
  leaf(ops, "set_listen_address_port", "delete_listen_address_port", address, original?.port, updated.port);
  return ops;
}

export function snmpCommunitySaveOps(original: SNMPCommunity | null, updated: SNMPCommunity): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = updated.name;
  if (!name) return ops;
  if (original === null) ops.push({ op: "set_community", value: name });
  leaf(
    ops,
    "set_community_authorization",
    "delete_community_authorization",
    name,
    original?.authorization,
    updated.authorization,
  );
  listOps(
    ops,
    "set_community_client",
    "delete_community_client",
    "delete_all_community_clients",
    name,
    original?.clients ?? [],
    updated.clients,
    canonicalPrefix,
  );
  listOps(
    ops,
    "set_community_network",
    "delete_community_network",
    "delete_all_community_networks",
    name,
    original?.networks ?? [],
    updated.networks,
    canonicalPrefix,
  );
  return ops;
}

/** `community` null (blank) or the mask keeps the stored one; typed text replaces it. */
export function snmpTrapTargetSaveOps(original: SNMPTrapTarget | null, updated: SNMPTrapTarget): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const address = updated.address;
  if (!address) return ops;
  if (original === null) ops.push({ op: "set_trap_target", value: address });
  if (updated.community !== null && updated.community !== MASKED_SECRET) {
    ops.push({ op: "set_trap_target_community", value: `${address},${updated.community}` });
  }
  leaf(ops, "set_trap_target_port", "delete_trap_target_port", address, original?.port, updated.port);
  return ops;
}

export function snmpScriptExtensionSaveOps(
  original: SNMPScriptExtension | null,
  updated: SNMPScriptExtension,
): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = updated.name;
  if (!name) return ops;
  if (original === null) ops.push({ op: "set_script_extension", value: name });
  leaf(ops, "set_script_extension_script", "delete_script_extension_script", name, original?.script, updated.script);
  return ops;
}

export function snmpV3GroupSaveOps(original: SNMPv3Group | null, updated: SNMPv3Group): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = updated.name;
  if (!name) return ops;
  if (original === null) ops.push({ op: "set_v3_group", value: name });
  leaf(ops, "set_v3_group_mode", "delete_v3_group_mode", name, original?.mode, updated.mode);
  leaf(ops, "set_v3_group_seclevel", "delete_v3_group_seclevel", name, original?.seclevel, updated.seclevel);
  leaf(ops, "set_v3_group_view", "delete_v3_group_view", name, original?.view, updated.view);
  return ops;
}

/**
 * OIDs are diffed by value: a removed OID is deleted with its mask and
 * excludes, a new one is set, a kept one diffs its mask and excludes.
 */
export function snmpV3ViewSaveOps(original: SNMPv3View | null, updated: SNMPv3View): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = updated.name;
  if (!name) return ops;
  if (original === null) ops.push({ op: "set_v3_view", value: name });
  const before = new Map<string, SNMPv3ViewOid>((original?.oids ?? []).map((row) => [row.oid, row]));
  const after = new Set(updated.oids.map((row) => row.oid));
  for (const oid of before.keys()) if (!after.has(oid)) ops.push({ op: "delete_v3_view_oid", value: `${name},${oid}` });
  for (const row of updated.oids) {
    if (!row.oid) continue;
    const stored = before.get(row.oid);
    const target = `${name},${row.oid}`;
    if (!stored) ops.push({ op: "set_v3_view_oid", value: target });
    leaf(ops, "set_v3_view_oid_mask", "delete_v3_view_oid_mask", target, stored?.mask, row.mask);
    listOps(
      ops,
      "set_v3_view_oid_exclude",
      "delete_v3_view_oid_exclude",
      "delete_all_v3_view_oid_excludes",
      target,
      stored?.exclude ?? [],
      row.exclude,
    );
  }
  return ops;
}

/**
 * A typed password sets the leaf of its mode. `stored` is the mode of the
 * stored leaf for a v3 trap target (VyOS keeps it as typed, and both leaves at
 * once fail the commit), so a mode switch deletes the old leaf in the same
 * batch. Users pass null and go through `userSecretOps`: VyOS hashes a user's
 * password into its key. Blank or the mask sends nothing.
 */
function secretOps(
  ops: BatchOperation[],
  prefix: string,
  target: string,
  stored: SecretMode | null,
  setting: SecretSetting,
): void {
  if (setting.value === null || setting.value === MASKED_SECRET) return;
  if (stored !== null && stored !== setting.mode) ops.push({ op: `delete_${prefix}_${stored}_password`, value: target });
  ops.push({ op: `set_${prefix}_${setting.mode}_password`, value: `${target},${setting.value}` });
}

/**
 * A user's typed key. A stored `plaintext-password` (a user staged but not yet
 * committed) is hashed over a typed encrypted key at commit, so it goes in the
 * same batch. A typed plaintext over a stored encrypted key needs no delete:
 * VyOS replaces the encrypted key with the hash.
 */
function userSecretOps(
  ops: BatchOperation[],
  prefix: "v3_user_auth" | "v3_user_privacy",
  name: string,
  stored: SNMPv3Credential | null | undefined,
  setting: SecretSetting,
): void {
  if (setting.value === null || setting.value === MASKED_SECRET) return;
  if (setting.mode === "encrypted" && stored?.plaintext_password) {
    ops.push({ op: `delete_${prefix}_plaintext_password`, value: name });
  }
  secretOps(ops, prefix, name, null, setting);
}

export function snmpV3UserSaveOps(original: SNMPv3User | null, updated: SNMPv3UserSettings): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const name = updated.name;
  if (!name) return ops;
  if (original === null) ops.push({ op: "set_v3_user", value: name });
  leaf(ops, "set_v3_user_group", "delete_v3_user_group", name, original?.group, updated.group);
  leaf(ops, "set_v3_user_mode", "delete_v3_user_mode", name, original?.mode, updated.mode);
  leaf(ops, "set_v3_user_auth_type", "delete_v3_user_auth_type", name, original?.auth?.type, updated.auth.type);
  userSecretOps(ops, "v3_user_auth", name, original?.auth, updated.auth.secret);
  leaf(
    ops,
    "set_v3_user_privacy_type",
    "delete_v3_user_privacy_type",
    name,
    original?.privacy?.type,
    updated.privacy.type,
  );
  userSecretOps(ops, "v3_user_privacy", name, original?.privacy, updated.privacy.secret);
  return ops;
}

export function snmpV3TrapTargetSaveOps(
  original: SNMPv3TrapTarget | null,
  updated: SNMPv3TrapTargetSettings,
): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const address = updated.address;
  if (!address) return ops;
  if (original === null) ops.push({ op: "set_v3_trap_target", value: address });
  leaf(ops, "set_v3_trap_target_user", "delete_v3_trap_target_user", address, original?.user, updated.user);
  leaf(ops, "set_v3_trap_target_type", "delete_v3_trap_target_type", address, original?.type, updated.type);
  leaf(
    ops,
    "set_v3_trap_target_protocol",
    "delete_v3_trap_target_protocol",
    address,
    original?.protocol,
    updated.protocol,
  );
  leaf(ops, "set_v3_trap_target_port", "delete_v3_trap_target_port", address, original?.port, updated.port);
  leaf(
    ops,
    "set_v3_trap_target_auth_type",
    "delete_v3_trap_target_auth_type",
    address,
    original?.auth?.type,
    updated.auth.type,
  );
  secretOps(ops, "v3_trap_target_auth", address, storedSecretMode(original?.auth), updated.auth.secret);
  leaf(
    ops,
    "set_v3_trap_target_privacy_type",
    "delete_v3_trap_target_privacy_type",
    address,
    original?.privacy?.type,
    updated.privacy.type,
  );
  secretOps(ops, "v3_trap_target_privacy", address, storedSecretMode(original?.privacy), updated.privacy.secret);
  return ops;
}

export function snmpDeleteListenAddressOps(address: string): BatchOperation[] {
  return [{ op: "delete_listen_address", value: address }];
}

export function snmpDeleteCommunityOps(name: string): BatchOperation[] {
  return [{ op: "delete_community", value: name }];
}

export function snmpDeleteTrapTargetOps(address: string): BatchOperation[] {
  return [{ op: "delete_trap_target", value: address }];
}

/** The last extension goes with its section (deleting it alone leaves a bare `script-extensions`). */
export function snmpDeleteScriptExtensionOps(
  name: string,
  configured: readonly SNMPScriptExtension[],
): BatchOperation[] {
  if (configured.every((extension) => extension.name === name)) return [{ op: "delete_script_extensions" }];
  return [{ op: "delete_script_extension", value: name }];
}

export function snmpDeleteV3UserOps(name: string): BatchOperation[] {
  return [{ op: "delete_v3_user", value: name }];
}

export function snmpDeleteV3GroupOps(name: string): BatchOperation[] {
  return [{ op: "delete_v3_group", value: name }];
}

export function snmpDeleteV3ViewOps(name: string): BatchOperation[] {
  return [{ op: "delete_v3_view", value: name }];
}

export function snmpDeleteV3TrapTargetOps(address: string): BatchOperation[] {
  return [{ op: "delete_v3_trap_target", value: address }];
}

/** `delete service snmp v3`, bare node included. */
export function snmpDeleteV3Ops(): BatchOperation[] {
  return [{ op: "delete_v3" }];
}

/** `delete service snmp`, bare node included. */
export function snmpDeleteOps(): BatchOperation[] {
  return [{ op: "delete_snmp" }];
}
