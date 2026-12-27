/**
 * Batch ops and save checks for the wireless (WiFi) interface.
 *
 * The interface has ethernet's shared interface-level leaves without `mtu`,
 * so the form, the normalizer, the emit and the checks of those leaves are
 * the ethernet ones (`ethernet-save-ops.ts`). Only the leaves of its own (the
 * radio, `security` and `capabilities` trees) and its own rules live here. It
 * has no VLAN levels.
 *
 * The device returns every stored secret (WPA passphrase, RADIUS keys, WEP
 * keys) as the mask, and the mask is never sent back. The passphrase loads as
 * the mask (unchanged: no op, cleared: its delete). A RADIUS key loads blank
 * (blank: the stored key stays). The stored WEP keys cannot be told apart, so
 * they are kept or dropped together.
 */
import {
  Emitter,
  NO_DRAFTS,
  SHARED_SLA_ID_SUB_RULES,
  normalizeSub,
  problem as sharedProblem,
  subForm,
  subOps,
  subProblem,
  withDrafts,
  withoutSubLeaves,
  type EthernetProblem,
  type SubDrafts,
  type SubForm,
  type SubLeafCapabilities,
  type SubLeafGroup,
} from "./ethernet-save-ops";
import { MASKED_SECRET, isAscii } from "./authentication-save-ops";
import { inRange, type NumberRange } from "../validators/number-range";
import { isIPv4Address } from "../validators/ipv4-address";
import { withPendingValue } from "../multi-value-pending";
import type { EthernetOp } from "./types/ethernet";
import type {
  WirelessCapabilities,
  WirelessFeature,
  WirelessInterface,
  WirelessValueKey,
} from "./wireless";
import { isMacAddress } from "../validators/mac-address";

/** The lab tag regex of `interfaces wireless`. */
const NAME_RE = /^wlan[0-9]+$/;

/** The shared leaf the interface lacks. */
const INTERFACE_LACKS: readonly SubLeafGroup[] = ["mtu"];

// CLI values the device's verify rules name.
const ACCESS_POINT = "access-point";
const STATION = "station";
const MONITOR = "monitor";
const WPA3 = "wpa3";
const MFP_REQUIRED = "required";
/** The lowest 6 GHz HE operating class; from it on, WPA3 needs required frame protection. */
const HE_6GHZ_FIRST_CLASS = 131;

type Caps = WirelessCapabilities | null | undefined;

/** True only when the device reports the version-only leaf or value. */
export function wirelessSupports(caps: Caps, feature: WirelessFeature): boolean {
  return caps?.features?.[feature]?.supported === true;
}

/** The value the device uses while the leaf is unset (empty until capabilities load). */
export function wirelessDefault(caps: Caps, leaf: keyof WirelessCapabilities["defaults"]): string {
  return caps?.defaults?.[leaf] || "";
}

/** The fixed values of a leaf (none until capabilities load). */
export function wirelessValues(caps: Caps, leaf: WirelessValueKey): string[] {
  return caps?.values?.[leaf] || [];
}

/** What the shared address, IP, DHCP and mirror fields read for a wireless interface. */
export function wirelessSubCapabilities(caps: Caps): SubLeafCapabilities | null {
  if (!caps) return null;
  return {
    supports: {
      dhcpv6_no_request_dns: wirelessSupports(caps, "dhcpv6_no_request_dns"),
      dhcpv6_no_request_domain_name: wirelessSupports(caps, "dhcpv6_no_request_domain_name"),
      ipv6_interface_identifier: wirelessSupports(caps, "ipv6_interface_identifier"),
      ipv6_address_node: true,
      prefix_delegation: true,
    },
    values: caps.values,
    ranges: caps.ranges,
    separator: ":",
    addressIpv6Network: wirelessSupports(caps, "address_ipv6_network"),
  };
}

// ============================================================================
// Leaf lists
// ============================================================================

export const AP_FLAGS = [
  "disable_broadcast_ssid",
  "expunge_failing_stations",
  "isolate_stations",
  "per_client_thread",
  "stationary_ap",
  "enable_bf_protection",
] as const;
const AP_VALUES = ["max_stations", "mgmt_frame_protection", "reduce_transmit_power"] as const;

export const HT_FLAGS = [
  "mhz_incapable_40",
  "auto_powersave",
  "delayed_block_ack",
  "dsss_cck_40",
  "greenfield",
  "ldpc",
  "lsig_protection",
] as const;
const HT_VALUES = ["max_amsdu", "smps"] as const;
const HT_LISTS = ["channel_set_width", "short_gi"] as const;

export const VHT_FLAGS = ["antenna_pattern_fixed", "ldpc", "tx_powersave", "vht_cf"] as const;
const VHT_VALUES = ["antenna_count", "channel_set_width", "link_adaptation", "max_mpdu_exp", "max_mpdu"] as const;
const VHT_LISTS = ["beamform", "short_gi"] as const;

const HE_FLAGS = ["antenna_pattern_fixed"] as const;
const HE_VALUES = ["bss_color", "channel_set_width", "coding_scheme"] as const;
const HE_LISTS = ["beamform"] as const;

type ApFlag = (typeof AP_FLAGS)[number];
type ApValue = (typeof AP_VALUES)[number];

/** The builder names `ht 40mhz-incapable` by its CLI word order. */
const opLeaf = (key: string): string => (key === "mhz_incapable_40" ? "40mhz_incapable" : key);

// ============================================================================
// Form
// ============================================================================

interface StbcForm {
  stbc_rx: string;
  stbc_tx: boolean;
}

interface CenterFreqForm {
  center_channel_freq_1: string;
  center_channel_freq_2: string;
}

export type HtForm = { enabled: boolean } & StbcForm &
  Record<(typeof HT_FLAGS)[number], boolean> &
  Record<(typeof HT_VALUES)[number], string> &
  Record<(typeof HT_LISTS)[number], string[]>;

export type VhtForm = { enabled: boolean } & StbcForm &
  CenterFreqForm &
  Record<(typeof VHT_FLAGS)[number], boolean> &
  Record<(typeof VHT_VALUES)[number], string> &
  Record<(typeof VHT_LISTS)[number], string[]>;

export type HeForm = { enabled: boolean } & CenterFreqForm &
  Record<(typeof HE_FLAGS)[number], boolean> &
  Record<(typeof HE_VALUES)[number], string> &
  Record<(typeof HE_LISTS)[number], string[]>;

export interface RadioCapabilitiesForm {
  require_ht: boolean;
  require_vht: boolean;
  require_he: boolean;
  ht: HtForm;
  vht: VhtForm;
  he: HeForm;
}

export interface RadiusServerForm {
  server: string;
  /** Blank keeps the stored key; the stored key is never loaded. */
  key: string;
  port: string;
  accounting: boolean;
  disable: boolean;
}

export interface WpaForm {
  mode: string;
  /** MASKED_SECRET while the stored passphrase is kept. */
  passphrase: string;
  username: string;
  cipher: string[];
  group_cipher: string;
  group_mgmt_cipher: string;
  radius_source_address: string;
  radius_servers: RadiusServerForm[];
}

export interface WepForm {
  /** The stored keys stay (they are masked, so all or none). */
  keep_stored: boolean;
  /** Keys typed in this edit. */
  keys: string[];
}

export interface StationAddressForm {
  mode: string;
  accept_mac: string[];
  deny_mac: string[];
}

/** WPA and WEP exclude each other on the device. */
export type SecurityKind = "" | "wpa" | "wep";

export interface WirelessForm extends SubForm, Record<ApFlag, boolean>, Record<ApValue, string> {
  name: string;
  wireless_type: string;
  mode: string;
  ssid: string;
  channel: string;
  hw_id: string;
  physical_device: string;
  country_code: string;
  bssid: string;
  security_kind: SecurityKind;
  wpa: WpaForm;
  wep: WepForm;
  station: StationAddressForm;
  capabilities: RadioCapabilitiesForm;
}

const s = (value: string | null | undefined): string => value ?? "";

function pick<K extends string, V>(keys: readonly K[], read: (key: K) => V): Record<K, V> {
  return Object.fromEntries(keys.map((k) => [k, read(k)])) as Record<K, V>;
}

const EMPTY_WPA: WpaForm = {
  mode: "",
  passphrase: "",
  username: "",
  cipher: [],
  group_cipher: "",
  group_mgmt_cipher: "",
  radius_source_address: "",
  radius_servers: [],
};
const EMPTY_WEP: WepForm = { keep_stored: false, keys: [] };

/** A new RADIUS server row. */
export const NEW_RADIUS_SERVER: RadiusServerForm = { server: "", key: "", port: "", accounting: false, disable: false };

/** The dialog's starting form: the loaded interface, or a new one. */
export function wirelessForm(existing: WirelessInterface | null): WirelessForm {
  const wpa = existing?.security.wpa;
  const storedWepKeys = existing?.security.wep.keys.length ?? 0;
  const station = existing?.security.station_address;
  const caps = existing?.capabilities;
  return {
    ...subForm(existing),
    name: existing?.name ?? "",
    wireless_type: s(existing?.wireless_type),
    mode: s(existing?.mode),
    ssid: s(existing?.ssid),
    channel: s(existing?.channel),
    hw_id: s(existing?.hw_id),
    physical_device: s(existing?.physical_device),
    country_code: s(existing?.country_code),
    bssid: s(existing?.bssid),
    ...pick(AP_FLAGS, (k) => existing?.[k] ?? false),
    ...pick(AP_VALUES, (k) => s(existing?.[k])),
    security_kind: wpa?.configured ? "wpa" : storedWepKeys > 0 ? "wep" : "",
    wpa: {
      mode: s(wpa?.mode),
      passphrase: s(wpa?.passphrase),
      username: s(wpa?.username),
      cipher: [...(wpa?.cipher ?? [])],
      group_cipher: s(wpa?.group_cipher),
      group_mgmt_cipher: s(wpa?.group_mgmt_cipher),
      radius_source_address: s(wpa?.radius.source_address),
      radius_servers: (wpa?.radius.servers ?? []).map((r) => ({
        server: r.server,
        key: "",
        port: s(r.port),
        accounting: r.accounting,
        disable: r.disable,
      })),
    },
    wep: { keep_stored: storedWepKeys > 0, keys: [] },
    station: {
      mode: s(station?.mode),
      accept_mac: [...(station?.accept_mac ?? [])],
      deny_mac: [...(station?.deny_mac ?? [])],
    },
    capabilities: {
      require_ht: caps?.require_ht ?? false,
      require_vht: caps?.require_vht ?? false,
      require_he: caps?.require_he ?? false,
      ht: {
        enabled: caps?.ht.configured ?? false,
        ...pick(HT_FLAGS, (k) => caps?.ht[k] ?? false),
        ...pick(HT_VALUES, (k) => s(caps?.ht[k])),
        ...pick(HT_LISTS, (k) => [...(caps?.ht[k] ?? [])]),
        stbc_rx: s(caps?.ht.stbc_rx),
        stbc_tx: caps?.ht.stbc_tx ?? false,
      },
      vht: {
        enabled: caps?.vht.configured ?? false,
        ...pick(VHT_FLAGS, (k) => caps?.vht[k] ?? false),
        ...pick(VHT_VALUES, (k) => s(caps?.vht[k])),
        ...pick(VHT_LISTS, (k) => [...(caps?.vht[k] ?? [])]),
        stbc_rx: s(caps?.vht.stbc_rx),
        stbc_tx: caps?.vht.stbc_tx ?? false,
        center_channel_freq_1: s(caps?.vht.center_channel_freq_1),
        center_channel_freq_2: s(caps?.vht.center_channel_freq_2),
      },
      he: {
        enabled: caps?.he.configured ?? false,
        ...pick(HE_FLAGS, (k) => caps?.he[k] ?? false),
        ...pick(HE_VALUES, (k) => s(caps?.he[k])),
        ...pick(HE_LISTS, (k) => [...(caps?.he[k] ?? [])]),
        center_channel_freq_1: s(caps?.he.center_channel_freq_1),
        center_channel_freq_2: s(caps?.he.center_channel_freq_2),
      },
    },
  };
}

// ============================================================================
// Add-box text typed but not added
// ============================================================================

export interface WirelessDrafts extends SubDrafts {
  wepKey: string;
  acceptMac: string;
  denyMac: string;
}

export const NO_WIRELESS_DRAFTS: WirelessDrafts = { ...NO_DRAFTS, wepKey: "", acceptMac: "", denyMac: "" };

/** The form with each list's pending add-box text merged in. */
export function withWirelessDrafts(form: WirelessForm, drafts: WirelessDrafts): WirelessForm {
  return {
    ...withDrafts(form, drafts),
    wep: { ...form.wep, keys: withPendingValue(form.wep.keys, drafts.wepKey) },
    station: {
      ...form.station,
      accept_mac: withPendingValue(form.station.accept_mac, drafts.acceptMac),
      deny_mac: withPendingValue(form.station.deny_mac, drafts.denyMac),
    },
  };
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

/** Trimmed, non-empty, de-duplicated list in input order. */
function list(values: string[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    const v = value.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

/** Every text of a section trimmed and every list cleaned; a section that is off holds nothing. */
function section<T extends { enabled: boolean }>(sec: T, empty: T): T {
  if (!sec.enabled) return empty;
  const out: Record<string, unknown> = { ...sec };
  for (const [k, v] of Object.entries(sec as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v.trim();
    else if (Array.isArray(v)) out[k] = list(v as string[]);
  }
  return out as T;
}

/** A RADIUS row as the check and the emit read it: the key as typed, the rest trimmed. */
function radiusRow(row: RadiusServerForm): RadiusServerForm {
  return { ...row, server: row.server.trim(), port: row.port.trim() };
}

/** A row the user added and never filled. */
function blankRadiusRow(row: RadiusServerForm): boolean {
  return !row.server && !row.key && !row.port && !row.accounting && !row.disable;
}

/**
 * The shared normalizer (it trims the own top-level text leaves too), with
 * every leaf the interface or the device lacks left unset, so it is neither
 * checked nor sent. Secrets are kept as typed. The leaves of the security
 * kind that is not chosen, and of a capabilities section that is off, are
 * unset.
 */
function normalize(form: WirelessForm, caps: Caps): WirelessForm {
  const n = withoutSubLeaves(normalizeSub(form), INTERFACE_LACKS);
  const has = (feature: WirelessFeature) => wirelessSupports(caps, feature);
  const empty = wirelessForm(null);
  const wpa: WpaForm =
    form.security_kind === "wpa"
      ? {
          mode: form.wpa.mode.trim(),
          passphrase: form.wpa.passphrase,
          username: has("wpa_username") ? form.wpa.username.trim() : "",
          cipher: list(form.wpa.cipher),
          group_cipher: form.wpa.group_cipher.trim(),
          group_mgmt_cipher: form.wpa.group_mgmt_cipher.trim(),
          radius_source_address: form.wpa.radius_source_address.trim(),
          radius_servers: form.wpa.radius_servers.map(radiusRow).filter((row) => !blankRadiusRow(row)),
        }
      : EMPTY_WPA;
  const wep: WepForm =
    form.security_kind === "wep"
      ? { keep_stored: form.wep.keep_stored, keys: form.wep.keys.map((k) => k.trim()).filter(Boolean) }
      : EMPTY_WEP;
  return {
    ...n,
    country_code: has("country_code") ? n.country_code : "",
    bssid: has("bssid") ? n.bssid : "",
    dhcpv6_options: {
      ...n.dhcpv6_options,
      no_request_dns: has("dhcpv6_no_request_dns") && n.dhcpv6_options.no_request_dns,
      no_request_domain_name: has("dhcpv6_no_request_domain_name") && n.dhcpv6_options.no_request_domain_name,
    },
    ipv6: {
      ...n.ipv6,
      address_interface_identifier: has("ipv6_interface_identifier") ? n.ipv6.address_interface_identifier : "",
    },
    wpa,
    wep,
    station: {
      mode: form.station.mode.trim(),
      accept_mac: list(form.station.accept_mac),
      deny_mac: list(form.station.deny_mac),
    },
    capabilities: {
      ...form.capabilities,
      ht: section(form.capabilities.ht, empty.capabilities.ht),
      vht: section(form.capabilities.vht, empty.capabilities.vht),
      he: section(form.capabilities.he, empty.capabilities.he),
    },
  };
}

// ============================================================================
// Emit
// ============================================================================

const stationEmpty = (st: StationAddressForm) => !st.mode && st.accept_mac.length === 0 && st.deny_mac.length === 0;
const securityEmpty = (f: WirelessForm) => f.security_kind === "" && stationEmpty(f.station);
const radiusEmpty = (w: WpaForm) => w.radius_servers.length === 0 && !w.radius_source_address;
const capabilitiesEmpty = (c: RadioCapabilitiesForm) =>
  !c.require_ht && !c.require_vht && !c.require_he && !c.ht.enabled && !c.vht.enabled && !c.he.enabled;

/** No leaf under a section that is on (the bare node). */
function sectionEmpty(sec: object): boolean {
  return Object.entries(sec).every(([k, v]) => k === "enabled" || (Array.isArray(v) ? v.length === 0 : !v));
}

/** The type the device runs the interface as. */
function effectiveType(f: WirelessForm, caps: Caps): string {
  return f.wireless_type || wirelessDefault(caps, "type");
}

/** An access point with WPA3 crashes the device's commit unless the `capabilities` node exists. */
function needsCapabilitiesNode(f: WirelessForm, caps: Caps): boolean {
  return effectiveType(f, caps) === ACCESS_POINT && f.security_kind === "wpa" && f.wpa.mode === WPA3;
}

/** `multi:` leaf diffed by value; a stored list that ends empty goes as one node. */
function listOps(e: Emitter, leaf: string, all: string, before: string[], after: string[]): void {
  if (before.length > 0 && after.length === 0) e.del(all);
  else e.multi(leaf, before, after);
}

/** A single-value leaf under a tag (`ids`). */
function leafAt(e: Emitter, leaf: string, ids: string[], before: string, after: string): void {
  if (before === after) return;
  if (after) e.set(leaf, ...ids, after);
  else e.del(leaf, ...ids);
}

/** A valueless leaf under a tag (`ids`). */
function flagAt(e: Emitter, leaf: string, ids: string[], before: boolean, after: boolean): void {
  if (before === after) return;
  if (after) e.set(leaf, ...ids);
  else e.del(leaf, ...ids);
}

/** `stbc rx` and `stbc tx`: clearing both removes the `stbc` node, so no bare one stays. */
function stbcOps(e: Emitter, prefix: string, b: StbcForm, a: StbcForm): void {
  if ((b.stbc_rx || b.stbc_tx) && !a.stbc_rx && !a.stbc_tx) {
    e.del(`${prefix}_stbc`);
    return;
  }
  e.leaf(`${prefix}_stbc_rx`, b.stbc_rx, a.stbc_rx);
  e.flag(`${prefix}_stbc_tx`, b.stbc_tx, a.stbc_tx);
}

/** `center-channel-freq freq-1` and `freq-2`: clearing both removes the node. */
function centerFreqOps(e: Emitter, prefix: string, b: CenterFreqForm, a: CenterFreqForm): void {
  if ((b.center_channel_freq_1 || b.center_channel_freq_2) && !a.center_channel_freq_1 && !a.center_channel_freq_2) {
    e.del(`${prefix}_center_channel_freq`);
    return;
  }
  e.leaf(`${prefix}_center_channel_freq_1`, b.center_channel_freq_1, a.center_channel_freq_1);
  e.leaf(`${prefix}_center_channel_freq_2`, b.center_channel_freq_2, a.center_channel_freq_2);
}

/**
 * One capabilities section. Turned off, its node is deleted; turned on with
 * no leaf, the bare node is set; otherwise its leaves are diffed (clearing
 * every leaf of a section that stays on leaves its bare node).
 */
function capabilitySectionOps<T extends { enabled: boolean }>(
  e: Emitter,
  node: string,
  b: T,
  a: T,
  leaves: () => void,
): void {
  if (!a.enabled) {
    if (b.enabled) e.del(node);
    return;
  }
  if (!b.enabled && sectionEmpty(a)) e.set(node);
  leaves();
}

function capabilityOps(e: Emitter, configured: boolean, b: WirelessForm, a: WirelessForm, caps: Caps): void {
  const cb = b.capabilities;
  const ca = a.capabilities;
  if (capabilitiesEmpty(ca)) {
    const needed = needsCapabilitiesNode(a, caps);
    if (!needed) {
      // Emptied, or no longer needed, in this save: the node goes.
      if (configured && (!capabilitiesEmpty(cb) || needsCapabilitiesNode(b, caps))) e.del("capabilities");
      return;
    }
    if (!configured) {
      e.set("capabilities");
      return;
    }
    // Needed and stored: the leaf deletes below leave the bare node.
  }
  e.flag("cap_require_ht", cb.require_ht, ca.require_ht);
  e.flag("cap_require_vht", cb.require_vht, ca.require_vht);
  e.flag("cap_require_he", cb.require_he, ca.require_he);
  capabilitySectionOps(e, "cap_ht", cb.ht, ca.ht, () => {
    for (const k of HT_VALUES) e.leaf(`cap_ht_${k}`, cb.ht[k], ca.ht[k]);
    for (const k of HT_FLAGS) e.flag(`cap_ht_${opLeaf(k)}`, cb.ht[k], ca.ht[k]);
    for (const k of HT_LISTS) listOps(e, `cap_ht_${k}`, `cap_ht_${k}_all`, cb.ht[k], ca.ht[k]);
    stbcOps(e, "cap_ht", cb.ht, ca.ht);
  });
  capabilitySectionOps(e, "cap_vht", cb.vht, ca.vht, () => {
    for (const k of VHT_VALUES) e.leaf(`cap_vht_${k}`, cb.vht[k], ca.vht[k]);
    for (const k of VHT_FLAGS) e.flag(`cap_vht_${k}`, cb.vht[k], ca.vht[k]);
    for (const k of VHT_LISTS) listOps(e, `cap_vht_${k}`, `cap_vht_${k}_all`, cb.vht[k], ca.vht[k]);
    stbcOps(e, "cap_vht", cb.vht, ca.vht);
    centerFreqOps(e, "cap_vht", cb.vht, ca.vht);
  });
  capabilitySectionOps(e, "cap_he", cb.he, ca.he, () => {
    for (const k of HE_VALUES) e.leaf(`cap_he_${k}`, cb.he[k], ca.he[k]);
    for (const k of HE_FLAGS) e.flag(`cap_he_${k}`, cb.he[k], ca.he[k]);
    for (const k of HE_LISTS) listOps(e, `cap_he_${k}`, `cap_he_${k}_all`, cb.he[k], ca.he[k]);
    centerFreqOps(e, "cap_he", cb.he, ca.he);
  });
}

function radiusOps(e: Emitter, b: WpaForm, a: WpaForm): void {
  // The servers and the source address all cleared in this save: the node goes.
  if (!radiusEmpty(b) && radiusEmpty(a)) {
    e.del("security_wpa_radius");
    return;
  }
  e.leaf("security_wpa_radius_source_address", b.radius_source_address, a.radius_source_address);
  const stored = new Map(b.radius_servers.map((r) => [r.server, r]));
  const kept = new Set(a.radius_servers.map((r) => r.server));
  for (const r of b.radius_servers) if (!kept.has(r.server)) e.del("security_wpa_radius_server", r.server);
  for (const r of a.radius_servers) {
    const old = stored.get(r.server);
    if (!old) e.set("security_wpa_radius_server", r.server);
    // A blank key keeps the stored one; the mask is never a key.
    if (r.key && r.key !== MASKED_SECRET) e.set("security_wpa_radius_server_key", r.server, r.key);
    leafAt(e, "security_wpa_radius_server_port", [r.server], old?.port ?? "", r.port);
    flagAt(e, "security_wpa_radius_server_accounting", [r.server], old?.accounting ?? false, r.accounting);
    flagAt(e, "security_wpa_radius_server_disable", [r.server], old?.disable ?? false, r.disable);
  }
}

function wpaOps(e: Emitter, b: WpaForm, a: WpaForm): void {
  e.leaf("security_wpa_mode", b.mode, a.mode);
  // The stored passphrase loads as the mask: unchanged it emits nothing.
  if (a.passphrase !== MASKED_SECRET) {
    if (a.passphrase) e.set("security_wpa_passphrase", a.passphrase);
    else if (b.passphrase) e.del("security_wpa_passphrase");
  }
  e.leaf("security_wpa_username", b.username, a.username);
  listOps(e, "security_wpa_cipher", "security_wpa_cipher_all", b.cipher, a.cipher);
  e.leaf("security_wpa_group_cipher", b.group_cipher, a.group_cipher);
  e.leaf("security_wpa_group_mgmt_cipher", b.group_mgmt_cipher, a.group_mgmt_cipher);
  radiusOps(e, b, a);
}

function securityOps(e: Emitter, b: WirelessForm, a: WirelessForm): void {
  if (!securityEmpty(b) && securityEmpty(a)) {
    e.del("security");
    return;
  }
  // The device takes WPA or WEP, never both: the kind left goes in the batch that sets the other.
  if (b.security_kind === "wpa" && a.security_kind !== "wpa") e.del("security_wpa");
  if (b.security_kind === "wep" && a.security_kind !== "wep") e.del("security_wep");
  if (a.security_kind === "wpa") wpaOps(e, b.wpa, a.wpa);
  if (a.security_kind === "wep") {
    // The stored keys are masked, so they go together, before the new ones are set.
    if (b.wep.keep_stored && !a.wep.keep_stored) e.del("security_wep_key_all");
    for (const key of a.wep.keys) e.set("security_wep_key", key);
  }
  if (!stationEmpty(b.station) && stationEmpty(a.station)) {
    e.del("security_station_address");
    return;
  }
  e.leaf("security_station_address_mode", b.station.mode, a.station.mode);
  for (const k of ["accept", "deny"] as const) {
    listOps(e, `security_station_${k}_mac`, `security_station_${k}`, b.station[`${k}_mac`], a.station[`${k}_mac`]);
  }
}

/**
 * Ops that turn the loaded interface (null: none) into the form. A create
 * starts with `set_interface_physical_device` when the field is filled, and
 * always sets the type; an edit never deletes and re-creates the interface, a
 * RADIUS server or a list. Run `wirelessProblem` first.
 */
export function wirelessSaveOps(original: WirelessInterface | null, form: WirelessForm, caps: Caps): EthernetOp[] {
  const b = normalize(wirelessForm(original), caps);
  const a = normalize(form, caps);
  const e = new Emitter("", []);
  e.leaf("interface_physical_device", b.physical_device, a.physical_device);
  e.leaf("interface_type", b.wireless_type, a.wireless_type);
  e.leaf("interface_mode", b.mode, a.mode);
  e.leaf("interface_ssid", b.ssid, a.ssid);
  e.leaf("interface_channel", b.channel, a.channel);
  e.leaf("hw_id", b.hw_id, a.hw_id);
  e.leaf("country_code", b.country_code, a.country_code);
  e.leaf("bssid", b.bssid, a.bssid);
  subOps(e, b, a, original?.mirror.configured ?? false, true, SHARED_SLA_ID_SUB_RULES);
  for (const k of AP_FLAGS) e.flag(k, b[k], a[k]);
  for (const k of AP_VALUES) e.leaf(k, b[k], a[k]);
  securityOps(e, b, a);
  capabilityOps(e, original?.capabilities.configured ?? false, b, a, caps);
  return e.ops;
}

export function wirelessDeleteOps(): EthernetOp[] {
  return [{ op: "delete_interface", args: [] }];
}

// ============================================================================
// Save checks
// ============================================================================

/** The dialog tab a problem's field sits on. */
export type WirelessTab = "basic" | "ap" | "security" | "capabilities" | "addresses" | "ip" | "dhcp" | "advanced";

/** Plain numeric fields whose message is the shared `{field} ... {min} to {max}` line. */
export type WirelessRangeField =
  | "channel"
  | "maxStations"
  | "reduceTransmitPower"
  | "antennaCount"
  | "centerFreq1"
  | "centerFreq2"
  | "maxMpduExponent"
  | "bssColor";

/** A capabilities section, named in the message of a field two sections have. */
export type WirelessSection = "ht" | "vht" | "he";

/** The lab validators count characters (code points), not UTF-16 units. */
const characters = (text: string) => [...text].length;

/** The stream digits an STBC RX pattern of the capabilities takes, for the error text and the placeholder. */
export const stbcRxDigits = (pattern: string | undefined): string[] => {
  if (!pattern) return [];
  const one = new RegExp(`^(?:${pattern})$`);
  return "123456789".split("").filter((digit) => one.test(digit));
};

export type WirelessOwnProblemKey =
  | "nameRequired"
  | "namePattern"
  | "alreadyConfigured"
  | "typeRequired"
  | "ssidRequired"
  | "ssidTooLong"
  | "bssidInvalid"
  | "countryCodeRequired"
  | "stationRadioTaken"
  | "passphraseMask"
  | "passphraseContainsMask"
  | "passphraseLength"
  | "usernameNeedsPassphrase"
  | "wpaNeedsKey"
  | "radiusSourceAddressInvalid"
  | "radiusServerRequired"
  | "radiusServerInvalid"
  | "radiusServerDuplicate"
  | "radiusKeyRequired"
  | "radiusKeyIsMask"
  | "radiusKeyMask"
  | "radiusKeyNotAscii"
  | "radiusKeyTooLong"
  | "radiusPortRange"
  | "wepKeyRequired"
  | "wepKeyInvalid"
  | "wepKeyDuplicate"
  | "stationMacInvalid"
  | "vhtNeedsHt"
  | "heNeedsChannelWidth"
  | "beamformNeedsAntennas"
  | "wpa3NeedsFrameProtection";

type Values = Record<string, string | number>;

/**
 * A problem that is not a shared leaf's own: one of the interface
 * (`wireless`), or of the WPA username, whose texts are the PPPoE username's.
 */
export type WirelessOwnProblem =
  | { source: "wireless"; area: WirelessTab; key: WirelessOwnProblemKey; values?: Values }
  | { source: "wireless"; area: WirelessTab; key: "range"; field: WirelessRangeField; section?: WirelessSection; values: Values }
  | { source: "wireless"; area: "capabilities"; key: "stbcRxInvalid"; section: "ht" | "vht"; values: Values }
  | { source: "authentication"; area: "security"; key: "usernameNotAscii" | "usernameTooLong"; values?: Values };

/** A problem of a shared leaf (texts in the `ethernet` catalog) or of an own leaf. */
export type WirelessProblem = EthernetProblem | WirelessOwnProblem;

/** True for a problem whose text is not in the `ethernet` catalog. */
export function isOwnProblem(p: WirelessProblem): p is WirelessOwnProblem {
  return "source" in p;
}

/** The tab holding the field a problem names (the addresses have a tab of their own here). */
export function wirelessProblemTab(p: WirelessProblem): WirelessTab {
  if (isOwnProblem(p)) return p.area;
  if (p.key === "addressInvalid") return "addresses";
  return p.area === "eapol" ? "basic" : p.area;
}

function own(key: WirelessOwnProblemKey, area: WirelessTab, values?: Values): WirelessOwnProblem {
  return values ? { source: "wireless", area, key, values } : { source: "wireless", area, key };
}

function range(
  field: WirelessRangeField,
  area: WirelessTab,
  bounds: NumberRange,
  sectionName?: WirelessSection,
): WirelessOwnProblem {
  const values = { min: bounds.min, max: bounds.max };
  return sectionName
    ? { source: "wireless", area, key: "range", field, section: sectionName, values }
    : { source: "wireless", area, key: "range", field, values };
}

/** Another configured wireless interface, as the one-station-per-radio rule reads it. */
export interface WirelessPeer {
  name: string;
  wireless_type: string | null;
  physical_device: string | null;
}

/** The RADIUS node the device holds after the save: a server, a source address, or the stored bare node. */
function radiusAfter(original: WirelessInterface | null, stored: WirelessForm | null, n: WirelessForm): boolean {
  if (!radiusEmpty(n.wpa)) return true;
  return Boolean(original?.security.wpa.radius.configured) && stored !== null && radiusEmpty(stored.wpa);
}

function radiusProblem(
  form: WirelessForm,
  stored: WirelessForm | null,
  caps: WirelessCapabilities,
): WirelessOwnProblem | null {
  const storedServers = new Set((stored?.wpa.radius_servers ?? []).map((r) => r.server));
  const seen = new Set<string>();
  // The rows as the dialog numbers them; one never filled is skipped, as the emit drops it.
  for (const [index, raw] of form.wpa.radius_servers.entries()) {
    const row = radiusRow(raw);
    if (blankRadiusRow(row)) continue;
    if (!row.server) return own("radiusServerRequired", "security", { position: index + 1 });
    const at = { server: row.server };
    if (!isIPv4Address(row.server)) return own("radiusServerInvalid", "security", { value: row.server });
    if (seen.has(row.server)) return own("radiusServerDuplicate", "security", at);
    seen.add(row.server);
    const isStored = storedServers.has(row.server);
    if (!row.key && !isStored) return own("radiusKeyRequired", "security", at);
    // The mask is never a key; around a stored key it is refused, never stripped.
    if (isStored && row.key.includes(MASKED_SECRET)) {
      return own("radiusKeyMask", "security", { ...at, mask: MASKED_SECRET });
    }
    if (row.key === MASKED_SECRET) return own("radiusKeyIsMask", "security", { ...at, mask: MASKED_SECRET });
    if (!isAscii(row.key)) return own("radiusKeyNotAscii", "security", at);
    if (row.key.length > caps.limits.radius_key) {
      return own("radiusKeyTooLong", "security", { ...at, max: caps.limits.radius_key });
    }
    if (!inRange(row.port, caps.ranges.radius_port)) {
      return own("radiusPortRange", "security", { ...at, ...caps.ranges.radius_port });
    }
  }
  return null;
}

/**
 * The first reason the lab would reject this save, or null. `others` are the
 * other configured wireless interfaces. A rule that reads several leaves is
 * checked only when this save changes one of them, so a stored state does not
 * hold an unrelated edit up.
 */
export function wirelessProblem(
  original: WirelessInterface | null,
  form: WirelessForm,
  caps: Caps,
  others: WirelessPeer[],
): WirelessProblem | null {
  const sub = wirelessSubCapabilities(caps);
  if (!caps || !sub) return sharedProblem("capabilitiesMissing", "basic");
  const n = normalize(form, caps);
  const stored = original ? normalize(wirelessForm(original), caps) : null;
  /** True on a create, or when this save changes what `read` returns. */
  const touched = (read: (f: WirelessForm) => unknown) =>
    !stored || JSON.stringify(read(stored)) !== JSON.stringify(read(n));
  const r = caps.ranges;

  if (!original) {
    if (!n.name) return own("nameRequired", "basic");
    if (!NAME_RE.test(n.name)) return own("namePattern", "basic");
    if (others.some((o) => o.name === n.name)) return own("alreadyConfigured", "basic", { name: n.name });
    // The device has no bare create: the type is the leaf every create sets.
    if (!n.wireless_type) return own("typeRequired", "basic");
  }
  const type = effectiveType(n, caps);
  const accessPoint = type === ACCESS_POINT;

  // Basic
  if (type !== MONITOR && !n.ssid && touched((f) => [f.wireless_type, f.ssid])) return own("ssidRequired", "basic");
  // The device counts the SSID in UTF-8 bytes, as it does the description.
  if (new TextEncoder().encode(n.ssid).length > caps.limits.ssid && touched((f) => f.ssid)) {
    return own("ssidTooLong", "basic", { max: caps.limits.ssid });
  }
  if (!inRange(n.channel, r.channel)) return range("channel", "basic", r.channel);
  if (n.hw_id && !isMacAddress(n.hw_id)) return sharedProblem("hwIdInvalid", "basic");
  if (n.bssid && !isMacAddress(n.bssid)) return own("bssidInvalid", "basic");
  if (
    wirelessSupports(caps, "country_code") &&
    accessPoint &&
    !n.country_code &&
    touched((f) => [f.wireless_type, f.country_code])
  ) {
    return own("countryCodeRequired", "basic");
  }
  // One station per radio; two stations that both name no radio commit.
  if (type === STATION && touched((f) => [f.wireless_type, f.physical_device])) {
    const fallback = wirelessDefault(caps, "physical_device");
    for (const other of others) {
      if ((other.wireless_type || wirelessDefault(caps, "type")) !== STATION) continue;
      const theirs = other.physical_device ?? "";
      if (!n.physical_device && !theirs) continue;
      if ((n.physical_device || fallback) === (theirs || fallback)) {
        return own("stationRadioTaken", "basic", { name: other.name, device: n.physical_device || fallback });
      }
    }
  }

  const shared = subProblem(stored, n, sub, SHARED_SLA_ID_SUB_RULES);
  if (shared) return shared;

  // Access point
  if (!inRange(n.max_stations, r.max_stations)) return range("maxStations", "ap", r.max_stations);
  if (!inRange(n.reduce_transmit_power, r.reduce_transmit_power)) {
    return range("reduceTransmitPower", "ap", r.reduce_transmit_power);
  }

  // Security
  if (n.security_kind === "wpa") {
    const w = n.wpa;
    const storedPassphrase = stored?.wpa.passphrase === MASKED_SECRET;
    if (w.passphrase === MASKED_SECRET && !storedPassphrase) {
      return own("passphraseMask", "security", { mask: MASKED_SECRET });
    }
    // Typed around the mask: refused, never stripped, and before the length check.
    if (storedPassphrase && w.passphrase !== MASKED_SECRET && w.passphrase.includes(MASKED_SECRET)) {
      return own("passphraseContainsMask", "security", { mask: MASKED_SECRET });
    }
    if (!isAscii(w.username)) return { source: "authentication", area: "security", key: "usernameNotAscii" };
    const usernameMax = caps.limits.wpa_username;
    if (usernameMax !== undefined && characters(w.username) > usernameMax) {
      return { source: "authentication", area: "security", key: "usernameTooLong", values: { max: usernameMax } };
    }
    // Only a passphrase typed in this save is measured; a stored one is the mask. Its characters
    // are left to the device: one version takes non-ASCII text, the other reports it.
    if (w.passphrase && w.passphrase !== MASKED_SECRET) {
      const bounds = (w.username && r.wpa_enterprise_passphrase) || r.wpa_passphrase;
      const length = characters(w.passphrase);
      if (length < bounds.min || length > bounds.max) {
        return own("passphraseLength", "security", { min: bounds.min, max: bounds.max });
      }
    }
    if (w.username && !w.passphrase && touched((f) => [f.wpa.username, f.wpa.passphrase])) {
      return own("usernameNeedsPassphrase", "security");
    }
    if (w.radius_source_address && !isIPv4Address(w.radius_source_address)) {
      return own("radiusSourceAddressInvalid", "security", { value: w.radius_source_address });
    }
    const radius = radiusProblem(form, stored, caps);
    if (radius) return radius;
    const wpaState = (f: WirelessForm) => [f.security_kind, f.wpa.passphrase, f.wpa.radius_source_address, f.wpa.radius_servers];
    if (!w.passphrase && !radiusAfter(original, stored, n) && touched(wpaState)) {
      return own("wpaNeedsKey", "security");
    }
  }
  if (n.security_kind === "wep") {
    const pattern = new RegExp(`^(?:${caps.patterns.wep_key})$`);
    for (const [index, key] of n.wep.keys.entries()) {
      if (!pattern.test(key)) return own("wepKeyInvalid", "security", { position: index + 1 });
      if (n.wep.keys.indexOf(key) !== index) return own("wepKeyDuplicate", "security", { position: index + 1 });
    }
    const keepsStored = Boolean(stored?.wep.keep_stored) && n.wep.keep_stored;
    if (!keepsStored && n.wep.keys.length === 0) return own("wepKeyRequired", "security");
  }
  for (const k of ["accept_mac", "deny_mac"] as const) {
    for (const value of n.station[k]) {
      if (!stored?.station[k].includes(value) && !isMacAddress(value)) {
        return own("stationMacInvalid", "security", { value });
      }
    }
  }

  // Capabilities
  const { ht, vht, he } = n.capabilities;
  for (const [name, sec, pattern] of [
    ["ht", ht, caps.patterns.ht_stbc_rx],
    ["vht", vht, caps.patterns.vht_stbc_rx],
  ] as const) {
    if (sec.stbc_rx && !new RegExp(`^(?:${pattern})$`).test(sec.stbc_rx)) {
      return { source: "wireless", area: "capabilities", key: "stbcRxInvalid", section: name, values: { digits: stbcRxDigits(pattern).join(", ") } };
    }
  }
  if (!inRange(vht.antenna_count, r.vht_antenna_count)) {
    return range("antennaCount", "capabilities", r.vht_antenna_count);
  }
  if (!inRange(vht.max_mpdu_exp, r.vht_max_mpdu_exp)) {
    return range("maxMpduExponent", "capabilities", r.vht_max_mpdu_exp);
  }
  if (!inRange(he.bss_color, r.he_bss_color)) return range("bssColor", "capabilities", r.he_bss_color);
  for (const [name, sec, bounds] of [
    ["vht", vht, r.vht_center_channel_freq],
    ["he", he, r.he_center_channel_freq],
  ] as const) {
    if (!inRange(sec.center_channel_freq_1, bounds)) return range("centerFreq1", "capabilities", bounds, name);
    if (!inRange(sec.center_channel_freq_2, bounds)) return range("centerFreq2", "capabilities", bounds, name);
  }
  // Any `vht` node, even a bare one, needs the `ht` node.
  if (vht.enabled && !ht.enabled && touched((f) => [f.capabilities.vht.enabled, f.capabilities.ht.enabled])) {
    return own("vhtNeedsHt", "capabilities");
  }
  if (
    vht.beamform.length > 0 &&
    Number(vht.antenna_count) === 1 &&
    touched((f) => [f.capabilities.vht.beamform, f.capabilities.vht.antenna_count])
  ) {
    return own("beamformNeedsAntennas", "capabilities");
  }
  // On an access point the `he` node, even a bare one, needs its channel width.
  const heState = (f: WirelessForm) => [f.wireless_type, f.capabilities.he.enabled, f.capabilities.he.channel_set_width];
  if (accessPoint && he.enabled && !he.channel_set_width && touched(heState)) {
    return own("heNeedsChannelWidth", "capabilities");
  }
  const wpa3State = (f: WirelessForm) => [...heState(f), f.security_kind, f.wpa.mode, f.mgmt_frame_protection];
  if (
    needsCapabilitiesNode(n, caps) &&
    Number(he.channel_set_width) >= HE_6GHZ_FIRST_CLASS &&
    n.mgmt_frame_protection !== MFP_REQUIRED &&
    touched(wpa3State)
  ) {
    return own("wpa3NeedsFrameProtection", "ap");
  }
  return null;
}
