/**
 * Batch ops and save checks for the OpenVPN interface screens. The create
 * wizard and the edit dialog share one form; a create diffs it against
 * nothing, an edit against the loaded interface. A changed leaf is set, a
 * cleared leaf is deleted, an untouched leaf emits nothing. A `multi:` leaf is
 * diffed value by value and its node is deleted only when the list ends empty;
 * a tag (local address, push route, server client) is diffed by its key and
 * never deleted and re-created. A section the edit empties is deleted as one
 * node, because deleting its last leaf leaves the bare node behind. The save
 * check and the emit read every value through the same normalizer.
 *
 * A control the current mode, security kind or device hides keeps its stored
 * value; when the save itself leaves the state the control was valid in, the
 * stored value is deleted in the same batch.
 *
 * The router binds the interface from the request. An op with one extra
 * argument sends it as `value`; an op with two packs them colon-separated with
 * the one that may hold colons last (`<mask>:<address>`, `<metric>:<route>`,
 * `<client>:<value>`).
 */
import type { OpenvpnBatchOperation, OpenvpnCapabilities, OpenvpnInterface } from "./openvpn";
import {
  MASKED_SECRET,
  authenticationOps,
  authenticationProblem,
  type AuthenticationProblemKey,
} from "./authentication-save-ops";
import { withPendingValue } from "../multi-value-pending";
import { isEui64Prefix } from "../validators/eui64-prefix";
import { isInterfaceIdentifier } from "../validators/interface-identifier";
import { ipv4ToNumber, isIPv4Address } from "../validators/ipv4-address";
import { inRange, type NumberRange } from "../validators/number-range";
import { canonicalPrefix } from "../validators/ip-address";

export { MASKED_SECRET } from "./authentication-save-ops";

// ============================================================================
// CLI words the rules below read
// ============================================================================

export const MODE_SITE_TO_SITE = "site-to-site";
export const MODE_CLIENT = "client";
export const MODE_SERVER = "server";
export const DEVICE_TAP = "tap";
const PROTOCOL_TCP_PASSIVE = "tcp-passive";
const PROTOCOL_TCP_ACTIVE = "tcp-active";
const TLS_ROLE_ACTIVE = "active";
const IP_VERSION_IPV6 = "ipv6";
const IP_VERSION_DUAL_STACK = "dual-stack";
/** The smallest IPv4 server subnet a `tun` server takes is a /29. */
const TUN_SUBNET_MAX_PREFIX = 29;

export const DESCRIPTION_MAX = 255;

const INTERFACE_NAME_RE = /^vtun[0-9]+$/;
/** A SHA256 digest: 32 hex byte pairs separated by colons. */
const FINGERPRINT_RE = /^([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}$/;
/** One host token, as the client-export route takes it. */
const EXPORT_HOST_RE = /^[0-9A-Za-z:][0-9A-Za-z._:-]{0,252}$/;

/** True for a remote host the client-export route takes (blank keeps the device's own line). */
export function isExportRemoteHost(value: string): boolean {
  const host = value.trim();
  return host === "" || EXPORT_HOST_RE.test(host);
}

// ============================================================================
// Capabilities
// ============================================================================

type Caps = OpenvpnCapabilities | null | undefined;

/** The leaves only one of the two versions has. */
export type OpenvpnVersionedFeature =
  | "encryption_ncp_ciphers"
  | "encryption_data_ciphers"
  | "encryption_data_ciphers_fallback"
  | "ipv6_address_interface_identifier"
  | "ip_version";

export function openvpnSupports(caps: Caps, flag: OpenvpnVersionedFeature): boolean {
  return caps?.features?.[flag]?.supported === true;
}

/** An enumerated leaf's values on this device (empty until capabilities load). */
export function openvpnValues(caps: Caps, leaf: keyof OpenvpnCapabilities["values"]): string[] {
  return caps?.values?.[leaf] || [];
}

/** The value the device uses while the leaf is unset (empty until capabilities load). */
export function openvpnDefault(caps: Caps, leaf: keyof OpenvpnCapabilities["defaults"]): string {
  return caps?.defaults?.[leaf] || "";
}

/** The longest value the leaf takes on this device (null until capabilities load). */
export function openvpnLimit(caps: Caps, leaf: keyof OpenvpnCapabilities["limits"]): number | null {
  return caps?.limits?.[leaf] ?? null;
}

/** The bounds of a numeric leaf on this device (null until capabilities load). */
export function openvpnRange(caps: Caps, leaf: keyof OpenvpnCapabilities["ranges"]): NumberRange | null {
  return caps?.ranges?.[leaf] ?? null;
}

// ============================================================================
// Form (what the dialogs edit)
// ============================================================================

export type OpenvpnSecurityKind = "psk" | "tls";
/** Which of the mutually exclusive `tls auth-key` / `tls crypt-key` leaves is set. */
export type OpenvpnTlsKeyMode = "" | "auth" | "crypt";

export interface OpenvpnLocalAddressForm {
  address: string;
  subnet_mask: string;
}

export interface OpenvpnPushRouteForm {
  route: string;
  metric: string;
}

export interface OpenvpnClientForm {
  name: string;
  disable: boolean;
  /** The device takes one address per client. */
  ip: string;
  subnet: string[];
  push_route: string[];
  /** Text typed into the add boxes and not added yet. */
  subnet_draft: string;
  push_route_draft: string;
}

/** Text typed into each list's add box and not added yet; it is saved with the list. */
export interface OpenvpnDrafts {
  openvpn_options: string;
  remote_address: string;
  remote_host: string;
  tls_peer_fingerprints: string;
  server_subnets: string;
  server_name_servers: string;
  ipv6_address_eui64: string;
}

export const NO_OPENVPN_DRAFTS: OpenvpnDrafts = {
  openvpn_options: "",
  remote_address: "",
  remote_host: "",
  tls_peer_fingerprints: "",
  server_subnets: "",
  server_name_servers: "",
  ipv6_address_eui64: "",
};

export interface OpenvpnForm {
  // Basic
  name: string;
  description: string;
  disabled: boolean;
  mode: string;
  device_type: string;
  protocol: string;
  vrf: string;
  ip_version: string;
  persistent_tunnel: boolean;
  use_lzo_compression: boolean;
  redirect: string;
  replace_default_route: boolean;
  replace_default_route_local: string;
  offload_dco: boolean;
  openvpn_options: string[];
  // Network
  local_addresses: OpenvpnLocalAddressForm[];
  local_host: string;
  local_port: string;
  remote_address: string[];
  remote_host: string[];
  remote_port: string;
  keep_alive_interval: string;
  keep_alive_failure_count: string;
  // Encryption
  cipher: string;
  ncp_ciphers: string[];
  data_ciphers: string[];
  data_ciphers_fallback: string;
  hash: string;
  // TLS / shared secret
  /** Site-to-site picks one; a client or server always uses TLS. */
  security: OpenvpnSecurityKind;
  shared_secret_key: string;
  tls_key_mode: OpenvpnTlsKeyMode;
  tls_key: string;
  tls_ca_certificates: string[];
  tls_certificate: string;
  tls_dh_params: string;
  tls_peer_fingerprints: string[];
  tls_role: string;
  tls_version_min: string;
  // Authentication
  username: string;
  /** Blank keeps the stored password. */
  password: string;
  /** True when the device holds a password (the response carries only the mask). */
  password_stored: boolean;
  // Server
  server_subnets: string[];
  server_topology: string;
  server_domain_name: string;
  server_max_connections: string;
  server_name_servers: string[];
  server_reject_unconfigured_clients: boolean;
  server_push_routes: OpenvpnPushRouteForm[];
  bridge_gateway: string;
  bridge_start: string;
  bridge_stop: string;
  bridge_subnet_mask: string;
  bridge_disable: boolean;
  pool_start: string;
  pool_stop: string;
  pool_subnet_mask: string;
  pool_disable: boolean;
  pool6_base: string;
  pool6_disable: boolean;
  server_clients: OpenvpnClientForm[];
  mfa_totp: boolean;
  mfa_challenge: string;
  mfa_digits: string;
  mfa_drift: string;
  mfa_slop: string;
  mfa_step: string;
  // IP
  /** A number, or an `adjust_mss_keywords` value. */
  ip_adjust_mss: string;
  ip_arp_cache_timeout: string;
  ip_disable_arp_filter: boolean;
  ip_disable_forwarding: boolean;
  ip_enable_arp_accept: boolean;
  ip_enable_arp_announce: boolean;
  ip_enable_arp_ignore: boolean;
  ip_enable_directed_broadcast: boolean;
  ip_enable_proxy_arp: boolean;
  ip_proxy_arp_pvlan: boolean;
  ip_source_validation: string;
  // IPv6
  ipv6_accept_dad: string;
  ipv6_address_autoconf: boolean;
  ipv6_address_eui64: string[];
  ipv6_address_no_default_link_local: boolean;
  ipv6_address_interface_identifier: string;
  /** A number, or an `adjust_mss_keywords` value. */
  ipv6_adjust_mss: string;
  ipv6_base_reachable_time: string;
  ipv6_disable_forwarding: boolean;
  ipv6_dup_addr_detect_transmits: string;
  ipv6_source_validation: string;
  // Mirror
  mirror_ingress: string;
  mirror_egress: string;
  drafts: OpenvpnDrafts;
}

export const NEW_LOCAL_ADDRESS: OpenvpnLocalAddressForm = { address: "", subnet_mask: "" };
export const NEW_PUSH_ROUTE: OpenvpnPushRouteForm = { route: "", metric: "" };
export const NEW_CLIENT: OpenvpnClientForm = {
  name: "",
  disable: false,
  ip: "",
  subnet: [],
  push_route: [],
  subnet_draft: "",
  push_route_draft: "",
};

/**
 * A change to the form: the fields to set, or a function of the latest form
 * returning them. A handler that derives its patch from the form (a row of a
 * list, the drafts) passes the function, so two patches sent in one event
 * (a chip editor adds a value, then clears its add box) both land.
 */
export type OpenvpnPatch = Partial<OpenvpnForm> | ((form: OpenvpnForm) => Partial<OpenvpnForm>);

export function applyOpenvpnPatch(form: OpenvpnForm, patch: OpenvpnPatch): OpenvpnForm {
  return { ...form, ...(typeof patch === "function" ? patch(form) : patch) };
}

/** The form's lists of rows (tags on the device). */
type OpenvpnRowList = "local_addresses" | "server_push_routes" | "server_clients";

/** Sets fields of one row. */
export function openvpnRowPatch<K extends OpenvpnRowList>(
  list: K,
  index: number,
  patch: Partial<OpenvpnForm[K][number]>,
): OpenvpnPatch {
  return (form) =>
    ({ [list]: form[list].map((row, i) => (i === index ? { ...row, ...patch } : row)) }) as Partial<OpenvpnForm>;
}

/** Appends a row. */
export function openvpnRowAdd<K extends OpenvpnRowList>(list: K, row: OpenvpnForm[K][number]): OpenvpnPatch {
  return (form) => ({ [list]: [...form[list], { ...row }] }) as Partial<OpenvpnForm>;
}

/** Removes one row. */
export function openvpnRowRemove(list: OpenvpnRowList, index: number): OpenvpnPatch {
  return (form) => ({ [list]: form[list].filter((_, i) => i !== index) }) as Partial<OpenvpnForm>;
}

/** Sets the text typed into one list's add box. */
export function openvpnDraftPatch(list: keyof OpenvpnDrafts, typed: string): OpenvpnPatch {
  return (form) => ({ drafts: { ...form.drafts, [list]: typed } });
}

/** First `vtunN` that no configured interface uses. */
export function nextOpenvpnName(existingNames: string[]): string {
  let n = 0;
  while (existingNames.includes(`vtun${n}`)) n += 1;
  return `vtun${n}`;
}

const s = (value: string | null | undefined): string => value ?? "";

/** The dialog's starting form: the loaded interface, or a new one. */
export function openvpnForm(existing: OpenvpnInterface | null, existingNames: string[] = []): OpenvpnForm {
  const tls = existing?.tls;
  const enc = existing?.encryption;
  const server = existing?.server;
  const ip = existing?.ip;
  const ipv6 = existing?.ipv6;
  return {
    name: existing ? existing.name : nextOpenvpnName(existingNames),
    description: s(existing?.description),
    disabled: existing?.disabled ?? false,
    mode: s(existing?.mode),
    device_type: s(existing?.device_type),
    protocol: s(existing?.protocol),
    vrf: s(existing?.vrf),
    ip_version: s(existing?.ip_version),
    persistent_tunnel: existing?.persistent_tunnel ?? false,
    use_lzo_compression: existing?.use_lzo_compression ?? false,
    redirect: s(existing?.redirect),
    // The node is on when it exists, even bare.
    replace_default_route: existing?.replace_default_route != null,
    replace_default_route_local: s(existing?.replace_default_route?.local),
    offload_dco: existing?.offload_dco ?? false,
    openvpn_options: [...(existing?.openvpn_options ?? [])],
    local_addresses: (existing?.local_addresses ?? []).map((a) => ({
      address: a.address,
      subnet_mask: s(a.subnet_mask),
    })),
    local_host: s(existing?.local_host),
    local_port: s(existing?.local_port),
    remote_address: [...(existing?.remote_address ?? [])],
    remote_host: [...(existing?.remote_host ?? [])],
    remote_port: s(existing?.remote_port),
    keep_alive_interval: s(existing?.keep_alive?.interval),
    keep_alive_failure_count: s(existing?.keep_alive?.failure_count),
    cipher: s(enc?.cipher),
    ncp_ciphers: [...(enc?.ncp_ciphers ?? [])],
    data_ciphers: [...(enc?.data_ciphers ?? [])],
    data_ciphers_fallback: s(enc?.data_ciphers_fallback),
    hash: s(existing?.hash),
    security: existing?.shared_secret_key ? "psk" : "tls",
    shared_secret_key: s(existing?.shared_secret_key),
    tls_key_mode: tls?.auth_key ? "auth" : tls?.crypt_key ? "crypt" : "",
    tls_key: s(tls?.auth_key) || s(tls?.crypt_key),
    tls_ca_certificates: [...(tls?.ca_certificates ?? [])],
    tls_certificate: s(tls?.certificate),
    tls_dh_params: s(tls?.dh_params),
    tls_peer_fingerprints: [...(tls?.peer_fingerprints ?? [])],
    tls_role: s(tls?.role),
    tls_version_min: s(tls?.tls_version_min),
    username: s(existing?.authentication?.username),
    password: "",
    password_stored: existing?.authentication?.password === MASKED_SECRET,
    server_subnets: [...(server?.subnet ?? [])],
    server_topology: s(server?.topology),
    server_domain_name: s(server?.domain_name),
    server_max_connections: s(server?.max_connections),
    server_name_servers: [...(server?.name_server ?? [])],
    server_reject_unconfigured_clients: server?.reject_unconfigured_clients ?? false,
    server_push_routes: (server?.push_route ?? []).map((r) => ({ route: r.route, metric: s(r.metric) })),
    bridge_gateway: s(server?.bridge?.gateway),
    bridge_start: s(server?.bridge?.start),
    bridge_stop: s(server?.bridge?.stop),
    bridge_subnet_mask: s(server?.bridge?.subnet_mask),
    bridge_disable: server?.bridge?.disable ?? false,
    pool_start: s(server?.client_ip_pool?.start),
    pool_stop: s(server?.client_ip_pool?.stop),
    pool_subnet_mask: s(server?.client_ip_pool?.subnet_mask),
    pool_disable: server?.client_ip_pool?.disable ?? false,
    pool6_base: s(server?.client_ipv6_pool?.base),
    pool6_disable: server?.client_ipv6_pool?.disable ?? false,
    server_clients: (server?.clients ?? []).map((c) => ({
      name: c.name,
      disable: c.disable,
      ip: c.ip[0] ?? "",
      subnet: [...c.subnet],
      push_route: [...c.push_route],
      subnet_draft: "",
      push_route_draft: "",
    })),
    // The node is on when it exists, even bare.
    mfa_totp: server?.mfa_totp != null,
    mfa_challenge: s(server?.mfa_totp?.challenge),
    mfa_digits: s(server?.mfa_totp?.digits),
    mfa_drift: s(server?.mfa_totp?.drift),
    mfa_slop: s(server?.mfa_totp?.slop),
    mfa_step: s(server?.mfa_totp?.step),
    ip_adjust_mss: s(ip?.adjust_mss),
    ip_arp_cache_timeout: s(ip?.arp_cache_timeout),
    ip_disable_arp_filter: ip?.disable_arp_filter ?? false,
    ip_disable_forwarding: ip?.disable_forwarding ?? false,
    ip_enable_arp_accept: ip?.enable_arp_accept ?? false,
    ip_enable_arp_announce: ip?.enable_arp_announce ?? false,
    ip_enable_arp_ignore: ip?.enable_arp_ignore ?? false,
    ip_enable_directed_broadcast: ip?.enable_directed_broadcast ?? false,
    ip_enable_proxy_arp: ip?.enable_proxy_arp ?? false,
    ip_proxy_arp_pvlan: ip?.proxy_arp_pvlan ?? false,
    ip_source_validation: s(ip?.source_validation),
    ipv6_accept_dad: s(ipv6?.accept_dad),
    ipv6_address_autoconf: ipv6?.address_autoconf ?? false,
    ipv6_address_eui64: [...(ipv6?.address_eui64 ?? [])],
    ipv6_address_no_default_link_local: ipv6?.address_no_default_link_local ?? false,
    ipv6_address_interface_identifier: s(ipv6?.address_interface_identifier),
    ipv6_adjust_mss: s(ipv6?.adjust_mss),
    ipv6_base_reachable_time: s(ipv6?.base_reachable_time),
    ipv6_disable_forwarding: ipv6?.disable_forwarding ?? false,
    ipv6_dup_addr_detect_transmits: s(ipv6?.dup_addr_detect_transmits),
    ipv6_source_validation: s(ipv6?.source_validation),
    mirror_ingress: s(existing?.mirror_ingress),
    mirror_egress: s(existing?.mirror_egress),
    drafts: { ...NO_OPENVPN_DRAFTS },
  };
}

// ============================================================================
// Which controls the current mode, security kind and device show
// ============================================================================

export interface OpenvpnShows {
  /** The PSK | TLS pick (site-to-site only; a client or server always uses TLS). */
  security: boolean;
  sharedSecret: boolean;
  tls: boolean;
  dhParams: boolean;
  tlsRole: boolean;
  cipher: boolean;
  ncpCiphers: boolean;
  dataCiphers: boolean;
  dataCiphersFallback: boolean;
  ipVersion: boolean;
  /** `local-address` and `remote-address`. */
  tunnelAddresses: boolean;
  /** `local-host` and `local-port`. */
  localEndpoint: boolean;
  /** `remote-host` and `remote-port`. */
  remoteEndpoint: boolean;
  authentication: boolean;
  server: boolean;
  bridge: boolean;
  interfaceIdentifier: boolean;
}

type ShowsInput = Pick<OpenvpnForm, "mode" | "security" | "device_type" | "tls_key_mode">;

/** The security kind in effect: the pick in site-to-site, TLS otherwise. */
export function openvpnSecurityKind(form: Pick<OpenvpnForm, "mode" | "security">): OpenvpnSecurityKind {
  return form.mode.trim() === MODE_SITE_TO_SITE ? form.security : "tls";
}

/** The device type in effect: the field, or the device default while unset. */
function effectiveDeviceType(form: Pick<OpenvpnForm, "device_type">, caps: Caps): string {
  return form.device_type.trim() || openvpnDefault(caps, "device_type");
}

/**
 * The controls valid for the form's mode, security kind and device. The
 * dialogs render on these flags and the normalizer gates on them, so a hidden
 * control can never hold a value the emit drops.
 */
export function openvpnShows(form: ShowsInput, caps: Caps): OpenvpnShows {
  const mode = form.mode.trim();
  const s2s = mode === MODE_SITE_TO_SITE;
  const client = mode === MODE_CLIENT;
  const server = mode === MODE_SERVER;
  const picked = s2s || client || server;
  const tls = picked && openvpnSecurityKind(form) === "tls";
  const psk = s2s && !tls;
  // Where the device negotiates data ciphers, `encryption cipher` is refused on a TLS interface.
  const cipherPskOnly = openvpnSupports(caps, "encryption_data_ciphers");
  return {
    security: s2s,
    sharedSecret: psk,
    tls,
    dhParams: tls && !client,
    tlsRole: tls && (s2s || form.tls_key_mode === "auth"),
    cipher: picked && (!cipherPskOnly || psk),
    ncpCiphers: openvpnSupports(caps, "encryption_ncp_ciphers") && (client || server),
    dataCiphers: openvpnSupports(caps, "encryption_data_ciphers") && (client || server),
    dataCiphersFallback: openvpnSupports(caps, "encryption_data_ciphers_fallback") && s2s,
    ipVersion: openvpnSupports(caps, "ip_version"),
    tunnelAddresses: s2s,
    localEndpoint: s2s || server,
    remoteEndpoint: s2s || client,
    authentication: s2s || client,
    server,
    bridge: server && effectiveDeviceType(form, caps) === DEVICE_TAP,
    interfaceIdentifier: openvpnSupports(caps, "ipv6_address_interface_identifier"),
  };
}

// ============================================================================
// Normalizer (read by both the save check and the emit)
// ============================================================================

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

const same = (value: string): string => value;

/** The chip lists that hold addresses or prefixes. */
const ADDRESS_LISTS: readonly (keyof OpenvpnDrafts)[] = [
  "remote_address",
  "remote_host",
  "server_subnets",
  "server_name_servers",
  "ipv6_address_eui64",
];

/** The compare key of a chip list: an address or prefix by `canonicalPrefix`, free text as typed. */
export function openvpnListKey(name: keyof OpenvpnDrafts): (value: string) => string {
  return ADDRESS_LISTS.includes(name) ? canonicalPrefix : same;
}

/** Trimmed, non-empty list in input order with the add-box text merged; one entry per `key`. */
function list(values: string[], typed = "", key: (value: string) => string = same): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of withPendingValue(values, typed, key)) {
    const v = text(value);
    if (!v || seen.has(key(v))) continue;
    seen.add(key(v));
    out.push(v);
  }
  return out;
}

const addresses = (values: string[]): string[] => list(values, "", canonicalPrefix);

const localAddressBlank = (row: OpenvpnLocalAddressForm) => !row.address && !row.subnet_mask;
const pushRouteBlank = (row: OpenvpnPushRouteForm) => !row.route && !row.metric;
const clientBlank = (row: OpenvpnClientForm) =>
  !row.name && !row.disable && !row.ip && row.subnet.length === 0 && row.push_route.length === 0;

function localAddressRow(row: OpenvpnLocalAddressForm): OpenvpnLocalAddressForm {
  return { address: text(row.address), subnet_mask: text(row.subnet_mask) };
}

function pushRouteRow(row: OpenvpnPushRouteForm): OpenvpnPushRouteForm {
  return { route: text(row.route), metric: text(row.metric) };
}

function clientRow(row: OpenvpnClientForm): OpenvpnClientForm {
  return {
    name: text(row.name),
    disable: row.disable,
    ip: text(row.ip),
    subnet: list(row.subnet, row.subnet_draft, canonicalPrefix),
    push_route: list(row.push_route, row.push_route_draft, canonicalPrefix),
    subnet_draft: "",
    push_route_draft: "",
  };
}

/**
 * Every text value trimmed and every add-box text merged into its list. A row
 * left entirely blank is dropped; a row that holds data keeps its blank key,
 * so the save check can refuse it. The password is kept as typed: a blank one
 * beside a username with a stored password becomes MASKED_SECRET (keep).
 *
 * A control the form's state hides keeps its `stored` value, unless the stored
 * state showed it: then this save left that state and the value is cleared.
 */
function normalize(f: OpenvpnForm, caps: Caps, stored: OpenvpnForm): OpenvpnForm {
  const shows = openvpnShows(f, caps);
  const showed = openvpnShows(stored, caps);
  const gate = <T,>(key: keyof OpenvpnShows, value: T, kept: T, empty: T): T =>
    shows[key] ? value : showed[key] ? empty : kept;
  const gateText = (key: keyof OpenvpnShows, field: StringField): string =>
    gate(key, text(f[field]), text(stored[field]), "");
  const gateFlag = (key: keyof OpenvpnShows, field: BooleanField): boolean =>
    gate(key, f[field], stored[field], false);
  /** A chip list with its add-box text, one entry per the list's compare key. */
  const chips = (name: keyof OpenvpnDrafts): string[] => list(f[name], f.drafts[name], openvpnListKey(name));

  const username = gateText("authentication", "username");
  const typed = gate("authentication", f.password, "", "");
  const mfa = gateFlag("server", "mfa_totp");
  const mfaText = (field: StringField): string => (mfa ? gateText("server", field) : "");
  const replace = f.replace_default_route;
  const keyMode = gate<OpenvpnTlsKeyMode>("tls", f.tls_key_mode, stored.tls_key_mode, "");

  return {
    name: text(f.name),
    description: text(f.description),
    disabled: f.disabled,
    mode: text(f.mode),
    device_type: text(f.device_type),
    protocol: text(f.protocol),
    vrf: text(f.vrf),
    ip_version: gateText("ipVersion", "ip_version"),
    persistent_tunnel: f.persistent_tunnel,
    use_lzo_compression: f.use_lzo_compression,
    redirect: text(f.redirect),
    replace_default_route: replace,
    replace_default_route_local: replace ? text(f.replace_default_route_local) : "",
    offload_dco: f.offload_dco,
    openvpn_options: chips("openvpn_options"),
    local_addresses: gate(
      "tunnelAddresses",
      f.local_addresses.map(localAddressRow).filter((row) => !localAddressBlank(row)),
      stored.local_addresses.map(localAddressRow),
      [],
    ),
    local_host: gateText("localEndpoint", "local_host"),
    local_port: gateText("localEndpoint", "local_port"),
    remote_address: gate(
      "tunnelAddresses",
      chips("remote_address"),
      addresses(stored.remote_address),
      [],
    ),
    remote_host: gate(
      "remoteEndpoint",
      chips("remote_host"),
      addresses(stored.remote_host),
      [],
    ),
    remote_port: gateText("remoteEndpoint", "remote_port"),
    keep_alive_interval: text(f.keep_alive_interval),
    keep_alive_failure_count: text(f.keep_alive_failure_count),
    cipher: gateText("cipher", "cipher"),
    ncp_ciphers: gate("ncpCiphers", list(f.ncp_ciphers), list(stored.ncp_ciphers), []),
    data_ciphers: gate("dataCiphers", list(f.data_ciphers), list(stored.data_ciphers), []),
    data_ciphers_fallback: gateText("dataCiphersFallback", "data_ciphers_fallback"),
    hash: text(f.hash),
    security: openvpnSecurityKind(f),
    shared_secret_key: gateText("sharedSecret", "shared_secret_key"),
    tls_key_mode: keyMode,
    tls_key: keyMode ? gateText("tls", "tls_key") : "",
    tls_ca_certificates: gate("tls", list(f.tls_ca_certificates), list(stored.tls_ca_certificates), []),
    tls_certificate: gateText("tls", "tls_certificate"),
    tls_dh_params: gateText("dhParams", "tls_dh_params"),
    tls_peer_fingerprints: gate(
      "tls",
      chips("tls_peer_fingerprints"),
      list(stored.tls_peer_fingerprints),
      [],
    ),
    tls_role: gateText("tlsRole", "tls_role"),
    tls_version_min: gateText("tls", "tls_version_min"),
    username,
    password: typed || (username && gate("authentication", f.password_stored, stored.password_stored, false) ? MASKED_SECRET : ""),
    password_stored: stored.password_stored,
    server_subnets: gate("server", chips("server_subnets"), addresses(stored.server_subnets), []),
    server_topology: gateText("server", "server_topology"),
    server_domain_name: gateText("server", "server_domain_name"),
    server_max_connections: gateText("server", "server_max_connections"),
    server_name_servers: gate(
      "server",
      chips("server_name_servers"),
      addresses(stored.server_name_servers),
      [],
    ),
    server_reject_unconfigured_clients: gateFlag("server", "server_reject_unconfigured_clients"),
    server_push_routes: gate(
      "server",
      f.server_push_routes.map(pushRouteRow).filter((row) => !pushRouteBlank(row)),
      stored.server_push_routes.map(pushRouteRow),
      [],
    ),
    bridge_gateway: gateText("bridge", "bridge_gateway"),
    bridge_start: gateText("bridge", "bridge_start"),
    bridge_stop: gateText("bridge", "bridge_stop"),
    bridge_subnet_mask: gateText("bridge", "bridge_subnet_mask"),
    bridge_disable: gateFlag("bridge", "bridge_disable"),
    pool_start: gateText("server", "pool_start"),
    pool_stop: gateText("server", "pool_stop"),
    pool_subnet_mask: gateText("server", "pool_subnet_mask"),
    pool_disable: gateFlag("server", "pool_disable"),
    pool6_base: gateText("server", "pool6_base"),
    pool6_disable: gateFlag("server", "pool6_disable"),
    server_clients: gate(
      "server",
      f.server_clients.map(clientRow).filter((row) => !clientBlank(row)),
      stored.server_clients.map(clientRow),
      [],
    ),
    mfa_totp: mfa,
    mfa_challenge: mfaText("mfa_challenge"),
    mfa_digits: mfaText("mfa_digits"),
    mfa_drift: mfaText("mfa_drift"),
    mfa_slop: mfaText("mfa_slop"),
    mfa_step: mfaText("mfa_step"),
    ip_adjust_mss: text(f.ip_adjust_mss),
    ip_arp_cache_timeout: text(f.ip_arp_cache_timeout),
    ip_disable_arp_filter: f.ip_disable_arp_filter,
    ip_disable_forwarding: f.ip_disable_forwarding,
    ip_enable_arp_accept: f.ip_enable_arp_accept,
    ip_enable_arp_announce: f.ip_enable_arp_announce,
    ip_enable_arp_ignore: f.ip_enable_arp_ignore,
    ip_enable_directed_broadcast: f.ip_enable_directed_broadcast,
    ip_enable_proxy_arp: f.ip_enable_proxy_arp,
    ip_proxy_arp_pvlan: f.ip_proxy_arp_pvlan,
    ip_source_validation: text(f.ip_source_validation),
    ipv6_accept_dad: text(f.ipv6_accept_dad),
    ipv6_address_autoconf: f.ipv6_address_autoconf,
    ipv6_address_eui64: chips("ipv6_address_eui64"),
    ipv6_address_no_default_link_local: f.ipv6_address_no_default_link_local,
    ipv6_address_interface_identifier: gateText("interfaceIdentifier", "ipv6_address_interface_identifier"),
    ipv6_adjust_mss: text(f.ipv6_adjust_mss),
    ipv6_base_reachable_time: text(f.ipv6_base_reachable_time),
    ipv6_disable_forwarding: f.ipv6_disable_forwarding,
    ipv6_dup_addr_detect_transmits: text(f.ipv6_dup_addr_detect_transmits),
    ipv6_source_validation: text(f.ipv6_source_validation),
    mirror_ingress: text(f.mirror_ingress),
    mirror_egress: text(f.mirror_egress),
    drafts: { ...NO_OPENVPN_DRAFTS },
  };
}

type StringField = { [K in keyof OpenvpnForm]: OpenvpnForm[K] extends string ? K : never }[keyof OpenvpnForm];
type BooleanField = { [K in keyof OpenvpnForm]: OpenvpnForm[K] extends boolean ? K : never }[keyof OpenvpnForm];

/** The normalized loaded interface (an empty form on create) and the normalized form. */
function sides(original: OpenvpnInterface | null, form: OpenvpnForm, caps: Caps): { before: OpenvpnForm; after: OpenvpnForm } {
  const stored = openvpnForm(original);
  return { before: normalize(stored, caps, stored), after: normalize(form, caps, stored) };
}

// ============================================================================
// Emit helpers
// ============================================================================

type Ops = OpenvpnBatchOperation[];

/** One op; `value` carries the extra arguments (none for a name-only op). */
function op(name: string, value?: string): OpenvpnBatchOperation {
  return value === undefined ? { op: name } : { op: name, value };
}

/** Single-value leaf: set when changed, delete when cleared. */
function leaf(ops: Ops, setOp: string, deleteOp: string, before: string, after: string): void {
  if (before === after) return;
  ops.push(after ? op(setOp, after) : op(deleteOp));
}

/** Valueless leaf: set when turned on, delete when turned off. */
function flag(ops: Ops, setOp: string, deleteOp: string, before: boolean, after: boolean, scope?: string): void {
  if (before !== after) ops.push(op(after ? setOp : deleteOp, scope));
}

/** A leaf the device requires: deleting it fails the commit, so it is only ever set. */
function required(ops: Ops, setOp: string, before: string, after: string): void {
  if (after && before !== after) ops.push(op(setOp, after));
}

/**
 * A `multi:` leaf, value by value: a removed value is deleted by its own path,
 * an added one is set, and the node goes only when the stored list ends empty
 * (`deleteAllOp` null: the list is required and never ends empty). `scope` is
 * the tag the leaf sits under (`<client>`).
 */
function multi(
  ops: Ops,
  setOp: string,
  deleteOp: string,
  deleteAllOp: string | null,
  before: string[],
  after: string[],
  key: (value: string) => string = same,
  scope?: string,
): void {
  if (deleteAllOp && before.length > 0 && after.length === 0) {
    ops.push(op(deleteAllOp, scope));
    return;
  }
  const pack = (value: string) => (scope === undefined ? value : `${scope}:${value}`);
  const kept = new Set(after.map(key));
  const had = new Set(before.map(key));
  for (const value of before) if (!kept.has(key(value))) ops.push(op(deleteOp, pack(value)));
  for (const value of after) if (!had.has(key(value))) ops.push(op(setOp, pack(value)));
}

function replaceDefaultRouteOps(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  if (!a.replace_default_route) {
    if (b.replace_default_route) ops.push(op("delete_replace_default_route"));
    return;
  }
  // Turned on with no value under it: the bare node is set. A value set creates the node itself.
  if (!b.replace_default_route && !a.replace_default_route_local) ops.push(op("set_replace_default_route"));
  leaf(ops, "set_replace_default_route_local", "delete_replace_default_route_local",
    b.replace_default_route_local, a.replace_default_route_local);
}

/** `local-address` tags by address: a kept address is never deleted and re-created. */
function localAddressOps(ops: Ops, before: OpenvpnLocalAddressForm[], after: OpenvpnLocalAddressForm[]): void {
  const stored = new Map(before.map((row) => [canonicalPrefix(row.address), row]));
  const kept = new Set(after.map((row) => canonicalPrefix(row.address)));
  for (const [key, row] of stored) if (!kept.has(key)) ops.push(op("delete_local_address", row.address));
  for (const row of after) {
    const was = stored.get(canonicalPrefix(row.address));
    // A delete names the stored node, so a kept address goes out in its stored spelling.
    const address = was ? was.address : row.address;
    if (!was && !row.subnet_mask) {
      ops.push(op("set_local_address", address));
      continue;
    }
    const mask = was ? was.subnet_mask : "";
    if (mask === row.subnet_mask) continue;
    if (row.subnet_mask) ops.push(op("set_local_address_subnet_mask", `${row.subnet_mask}:${address}`));
    else ops.push(op("delete_local_address_subnet_mask", address));
  }
}

const keepAliveEmpty = (f: OpenvpnForm) => !f.keep_alive_interval && !f.keep_alive_failure_count;

function keepAliveOps(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  if (!keepAliveEmpty(b) && keepAliveEmpty(a)) {
    ops.push(op("delete_keep_alive"));
    return;
  }
  leaf(ops, "set_keep_alive_interval", "delete_keep_alive_interval", b.keep_alive_interval, a.keep_alive_interval);
  leaf(ops, "set_keep_alive_failure_count", "delete_keep_alive_failure_count",
    b.keep_alive_failure_count, a.keep_alive_failure_count);
}

const encryptionEmpty = (f: OpenvpnForm) =>
  !f.cipher && f.ncp_ciphers.length === 0 && f.data_ciphers.length === 0 && !f.data_ciphers_fallback;

function encryptionOps(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  if (!encryptionEmpty(b) && encryptionEmpty(a)) {
    ops.push(op("delete_encryption"));
    return;
  }
  leaf(ops, "set_encryption_cipher", "delete_encryption_cipher", b.cipher, a.cipher);
  multi(ops, "set_encryption_ncp_cipher", "delete_encryption_ncp_cipher", "delete_encryption_ncp_ciphers",
    b.ncp_ciphers, a.ncp_ciphers);
  multi(ops, "set_encryption_data_cipher", "delete_encryption_data_cipher", "delete_encryption_data_ciphers",
    b.data_ciphers, a.data_ciphers);
  leaf(ops, "set_encryption_data_ciphers_fallback", "delete_encryption_data_ciphers_fallback",
    b.data_ciphers_fallback, a.data_ciphers_fallback);
}

const tlsKey = (f: OpenvpnForm, mode: OpenvpnTlsKeyMode) => (f.tls_key_mode === mode ? f.tls_key : "");

const tlsEmpty = (f: OpenvpnForm) =>
  !f.tls_key &&
  f.tls_ca_certificates.length === 0 &&
  !f.tls_certificate &&
  !f.tls_dh_params &&
  f.tls_peer_fingerprints.length === 0 &&
  !f.tls_role &&
  !f.tls_version_min;

function tlsOps(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  if (!tlsEmpty(b) && tlsEmpty(a)) {
    ops.push(op("delete_tls"));
    return;
  }
  // The two keys exclude each other: the one left goes in the same batch as the one set.
  leaf(ops, "set_tls_auth_key", "delete_tls_auth_key", tlsKey(b, "auth"), tlsKey(a, "auth"));
  leaf(ops, "set_tls_crypt_key", "delete_tls_crypt_key", tlsKey(b, "crypt"), tlsKey(a, "crypt"));
  multi(ops, "set_tls_ca_certificate", "delete_tls_ca_certificate", "delete_tls_ca_certificates",
    b.tls_ca_certificates, a.tls_ca_certificates);
  leaf(ops, "set_tls_certificate", "delete_tls_certificate", b.tls_certificate, a.tls_certificate);
  leaf(ops, "set_tls_dh_params", "delete_tls_dh_params", b.tls_dh_params, a.tls_dh_params);
  multi(ops, "set_tls_peer_fingerprint", "delete_tls_peer_fingerprint", "delete_tls_peer_fingerprints",
    b.tls_peer_fingerprints, a.tls_peer_fingerprints);
  leaf(ops, "set_tls_role", "delete_tls_role", b.tls_role, a.tls_role);
  leaf(ops, "set_tls_version_min", "delete_tls_version_min", b.tls_version_min, a.tls_version_min);
}

/** `server push-route` tags by route: only the changed metric of a kept route is sent. */
function pushRouteOps(ops: Ops, before: OpenvpnPushRouteForm[], after: OpenvpnPushRouteForm[]): void {
  const stored = new Map(before.map((row) => [canonicalPrefix(row.route), row]));
  const kept = new Set(after.map((row) => canonicalPrefix(row.route)));
  for (const [key, row] of stored) if (!kept.has(key)) ops.push(op("delete_server_push_route", row.route));
  for (const row of after) {
    const was = stored.get(canonicalPrefix(row.route));
    const route = was ? was.route : row.route;
    if (!was && !row.metric) {
      ops.push(op("set_server_push_route", route));
      continue;
    }
    const metric = was ? was.metric : "";
    if (metric === row.metric) continue;
    if (row.metric) ops.push(op("set_server_push_route_metric", `${row.metric}:${route}`));
    else ops.push(op("delete_server_push_route_metric", route));
  }
}

const bridgeEmpty = (f: OpenvpnForm) =>
  !f.bridge_gateway && !f.bridge_start && !f.bridge_stop && !f.bridge_subnet_mask && !f.bridge_disable;

function bridgeOps(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  if (bridgeEmpty(a)) {
    if (!bridgeEmpty(b)) ops.push(op("delete_server_bridge"));
    return;
  }
  leaf(ops, "set_server_bridge_gateway", "delete_server_bridge_gateway", b.bridge_gateway, a.bridge_gateway);
  // A bridge needs both ends of its range, so neither is ever deleted alone.
  required(ops, "set_server_bridge_start", b.bridge_start, a.bridge_start);
  required(ops, "set_server_bridge_stop", b.bridge_stop, a.bridge_stop);
  leaf(ops, "set_server_bridge_subnet_mask", "delete_server_bridge_subnet_mask",
    b.bridge_subnet_mask, a.bridge_subnet_mask);
  flag(ops, "set_server_bridge_disable", "delete_server_bridge_disable", b.bridge_disable, a.bridge_disable);
}

const poolEmpty = (f: OpenvpnForm) => !f.pool_start && !f.pool_stop && !f.pool_subnet_mask && !f.pool_disable;

function poolOps(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  if (poolEmpty(a)) {
    if (!poolEmpty(b)) ops.push(op("delete_server_client_ip_pool"));
    return;
  }
  // A pool needs both ends of its range, so neither is ever deleted alone.
  required(ops, "set_server_client_ip_pool_start", b.pool_start, a.pool_start);
  required(ops, "set_server_client_ip_pool_stop", b.pool_stop, a.pool_stop);
  leaf(ops, "set_server_client_ip_pool_subnet_mask", "delete_server_client_ip_pool_subnet_mask",
    b.pool_subnet_mask, a.pool_subnet_mask);
  flag(ops, "set_server_client_ip_pool_disable", "delete_server_client_ip_pool_disable", b.pool_disable, a.pool_disable);
}

const pool6Empty = (f: OpenvpnForm) => !f.pool6_base && !f.pool6_disable;

function pool6Ops(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  if (pool6Empty(a)) {
    if (!pool6Empty(b)) ops.push(op("delete_server_client_ipv6_pool"));
    return;
  }
  leaf(ops, "set_server_client_ipv6_pool_base", "delete_server_client_ipv6_pool_base", b.pool6_base, a.pool6_base);
  flag(ops, "set_server_client_ipv6_pool_disable", "delete_server_client_ipv6_pool_disable",
    b.pool6_disable, a.pool6_disable);
}

const one = (value: string): string[] => (value ? [value] : []);

/** One `server client`: only its changed leaves; a kept client is never deleted and re-created. */
function clientOps(ops: Ops, before: OpenvpnClientForm | undefined, after: OpenvpnClientForm): void {
  const name = after.name;
  if (!before && !after.disable && !after.ip && after.subnet.length === 0 && after.push_route.length === 0) {
    ops.push(op("set_server_client", name));
    return;
  }
  flag(ops, "set_server_client_disable", "delete_server_client_disable", before?.disable ?? false, after.disable, name);
  multi(ops, "set_server_client_ip", "delete_server_client_ip", "delete_server_client_ips",
    one(before?.ip ?? ""), one(after.ip), canonicalPrefix, name);
  multi(ops, "set_server_client_subnet", "delete_server_client_subnet", "delete_server_client_subnets",
    before?.subnet ?? [], after.subnet, canonicalPrefix, name);
  multi(ops, "set_server_client_push_route", "delete_server_client_push_route", "delete_server_client_push_routes",
    before?.push_route ?? [], after.push_route, canonicalPrefix, name);
}

function clientsOps(ops: Ops, before: OpenvpnClientForm[], after: OpenvpnClientForm[]): void {
  const stored = new Map(before.map((row) => [row.name, row]));
  const kept = new Set(after.map((row) => row.name));
  for (const name of stored.keys()) if (!kept.has(name)) ops.push(op("delete_server_client", name));
  for (const row of after) clientOps(ops, stored.get(row.name), row);
}

const mfaLeavesEmpty = (f: OpenvpnForm) =>
  !f.mfa_challenge && !f.mfa_digits && !f.mfa_drift && !f.mfa_slop && !f.mfa_step;

function mfaOps(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  if (!a.mfa_totp) {
    // Deleting `totp` alone leaves a bare `mfa`, so the parent goes.
    if (b.mfa_totp) ops.push(op("delete_server_mfa"));
    return;
  }
  // Turned on with every leaf at its default: the bare node is set. A leaf set creates the node itself.
  if (!b.mfa_totp && mfaLeavesEmpty(a)) ops.push(op("set_server_mfa_totp"));
  leaf(ops, "set_server_mfa_totp_challenge", "delete_server_mfa_totp_challenge", b.mfa_challenge, a.mfa_challenge);
  leaf(ops, "set_server_mfa_totp_digits", "delete_server_mfa_totp_digits", b.mfa_digits, a.mfa_digits);
  leaf(ops, "set_server_mfa_totp_drift", "delete_server_mfa_totp_drift", b.mfa_drift, a.mfa_drift);
  leaf(ops, "set_server_mfa_totp_slop", "delete_server_mfa_totp_slop", b.mfa_slop, a.mfa_slop);
  leaf(ops, "set_server_mfa_totp_step", "delete_server_mfa_totp_step", b.mfa_step, a.mfa_step);
}

const serverEmpty = (f: OpenvpnForm) =>
  f.server_subnets.length === 0 &&
  !f.server_topology &&
  !f.server_domain_name &&
  !f.server_max_connections &&
  f.server_name_servers.length === 0 &&
  !f.server_reject_unconfigured_clients &&
  f.server_push_routes.length === 0 &&
  bridgeEmpty(f) &&
  poolEmpty(f) &&
  pool6Empty(f) &&
  f.server_clients.length === 0 &&
  !f.mfa_totp;

function serverOps(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  // Leaving server mode empties the section: it goes as one node.
  if (serverEmpty(a)) {
    if (!serverEmpty(b)) ops.push(op("delete_server"));
    return;
  }
  // A server needs a subnet, so the node is never deleted on its own.
  multi(ops, "set_server_subnet", "delete_server_subnet", null, b.server_subnets, a.server_subnets, canonicalPrefix);
  leaf(ops, "set_server_topology", "delete_server_topology", b.server_topology, a.server_topology);
  leaf(ops, "set_server_domain_name", "delete_server_domain_name", b.server_domain_name, a.server_domain_name);
  leaf(ops, "set_server_max_connections", "delete_server_max_connections",
    b.server_max_connections, a.server_max_connections);
  multi(ops, "set_server_name_server", "delete_server_name_server", "delete_server_name_servers",
    b.server_name_servers, a.server_name_servers, canonicalPrefix);
  flag(ops, "set_server_reject_unconfigured_clients", "delete_server_reject_unconfigured_clients",
    b.server_reject_unconfigured_clients, a.server_reject_unconfigured_clients);
  pushRouteOps(ops, b.server_push_routes, a.server_push_routes);
  bridgeOps(ops, b, a);
  poolOps(ops, b, a);
  pool6Ops(ops, b, a);
  clientsOps(ops, b.server_clients, a.server_clients);
  mfaOps(ops, b, a);
}

const IP_FLAGS = [
  "disable_arp_filter",
  "disable_forwarding",
  "enable_arp_accept",
  "enable_arp_announce",
  "enable_arp_ignore",
  "enable_directed_broadcast",
  "enable_proxy_arp",
  "proxy_arp_pvlan",
] as const;

const ipEmpty = (f: OpenvpnForm) =>
  !f.ip_adjust_mss && !f.ip_arp_cache_timeout && !f.ip_source_validation && IP_FLAGS.every((name) => !f[`ip_${name}`]);

function ipOps(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  // Deleting the last leaf leaves a bare `ip {}`, so an emptied section goes as one node.
  if (!ipEmpty(b) && ipEmpty(a)) {
    ops.push(op("delete_ip_settings"));
    return;
  }
  leaf(ops, "set_ip_adjust_mss", "delete_ip_adjust_mss", b.ip_adjust_mss, a.ip_adjust_mss);
  leaf(ops, "set_ip_arp_cache_timeout", "delete_ip_arp_cache_timeout", b.ip_arp_cache_timeout, a.ip_arp_cache_timeout);
  for (const name of IP_FLAGS) flag(ops, `set_ip_${name}`, `delete_ip_${name}`, b[`ip_${name}`], a[`ip_${name}`]);
  leaf(ops, "set_ip_source_validation", "delete_ip_source_validation", b.ip_source_validation, a.ip_source_validation);
}

const ipv6AddressEmpty = (f: OpenvpnForm) =>
  !f.ipv6_address_autoconf &&
  f.ipv6_address_eui64.length === 0 &&
  !f.ipv6_address_no_default_link_local &&
  !f.ipv6_address_interface_identifier;

const ipv6Empty = (f: OpenvpnForm) =>
  !f.ipv6_accept_dad &&
  !f.ipv6_adjust_mss &&
  !f.ipv6_base_reachable_time &&
  !f.ipv6_disable_forwarding &&
  !f.ipv6_dup_addr_detect_transmits &&
  !f.ipv6_source_validation &&
  ipv6AddressEmpty(f);

function ipv6Ops(ops: Ops, b: OpenvpnForm, a: OpenvpnForm): void {
  // The highest emptied container is deleted: `ipv6`, else `ipv6 address`.
  if (!ipv6Empty(b) && ipv6Empty(a)) {
    ops.push(op("delete_ipv6_settings"));
    return;
  }
  leaf(ops, "set_ipv6_accept_dad", "delete_ipv6_accept_dad", b.ipv6_accept_dad, a.ipv6_accept_dad);
  leaf(ops, "set_ipv6_adjust_mss", "delete_ipv6_adjust_mss", b.ipv6_adjust_mss, a.ipv6_adjust_mss);
  leaf(ops, "set_ipv6_base_reachable_time", "delete_ipv6_base_reachable_time",
    b.ipv6_base_reachable_time, a.ipv6_base_reachable_time);
  flag(ops, "set_ipv6_disable_forwarding", "delete_ipv6_disable_forwarding",
    b.ipv6_disable_forwarding, a.ipv6_disable_forwarding);
  leaf(ops, "set_ipv6_dup_addr_detect_transmits", "delete_ipv6_dup_addr_detect_transmits",
    b.ipv6_dup_addr_detect_transmits, a.ipv6_dup_addr_detect_transmits);
  leaf(ops, "set_ipv6_source_validation", "delete_ipv6_source_validation",
    b.ipv6_source_validation, a.ipv6_source_validation);
  if (!ipv6AddressEmpty(b) && ipv6AddressEmpty(a)) {
    ops.push(op("delete_ipv6_address"));
    return;
  }
  flag(ops, "set_ipv6_address_autoconf", "delete_ipv6_address_autoconf", b.ipv6_address_autoconf, a.ipv6_address_autoconf);
  multi(ops, "set_ipv6_address_eui64", "delete_ipv6_address_eui64", "delete_ipv6_address_eui64s",
    b.ipv6_address_eui64, a.ipv6_address_eui64, canonicalPrefix);
  flag(ops, "set_ipv6_address_no_default_link_local", "delete_ipv6_address_no_default_link_local",
    b.ipv6_address_no_default_link_local, a.ipv6_address_no_default_link_local);
  leaf(ops, "set_ipv6_address_interface_identifier", "delete_ipv6_address_interface_identifier",
    b.ipv6_address_interface_identifier, a.ipv6_address_interface_identifier);
}

/** Diff the mirror leaves; `mirrorNode` is true when the device holds a `mirror` node (maybe bare). */
function mirrorOps(ops: Ops, before: OpenvpnForm, after: OpenvpnForm, mirrorNode: boolean): void {
  const leavesBefore = Boolean(before.mirror_ingress || before.mirror_egress);
  const leavesAfter = Boolean(after.mirror_ingress || after.mirror_egress);
  // Deleting both leaves leaves a bare `mirror {}` that still blocks redirect,
  // so a mirror that ends empty is removed as one node.
  if (mirrorNode && !leavesAfter && (leavesBefore || after.redirect)) {
    ops.push(op("delete_mirror"));
    return;
  }
  leaf(ops, "set_mirror_ingress", "delete_mirror_ingress", before.mirror_ingress, after.mirror_ingress);
  leaf(ops, "set_mirror_egress", "delete_mirror_egress", before.mirror_egress, after.mirror_egress);
}

function diffOps(b: OpenvpnForm, a: OpenvpnForm, mirrorNode: boolean): Ops {
  const ops: Ops = [];
  // `mode` is required and can change on a stored interface, together with
  // the deletes of the leaves the new mode forbids, in this one batch.
  required(ops, "set_mode", b.mode, a.mode);
  leaf(ops, "set_interface_description", "delete_interface_description", b.description, a.description);
  flag(ops, "set_interface_disable", "delete_interface_disable", b.disabled, a.disabled);
  leaf(ops, "set_device_type", "delete_device_type", b.device_type, a.device_type);
  leaf(ops, "set_protocol", "delete_protocol", b.protocol, a.protocol);
  leaf(ops, "set_vrf", "delete_vrf", b.vrf, a.vrf);
  leaf(ops, "set_ip_version", "delete_ip_version", b.ip_version, a.ip_version);
  flag(ops, "set_persistent_tunnel", "delete_persistent_tunnel", b.persistent_tunnel, a.persistent_tunnel);
  flag(ops, "set_use_lzo_compression", "delete_use_lzo_compression", b.use_lzo_compression, a.use_lzo_compression);
  replaceDefaultRouteOps(ops, b, a);
  // Deleting `dco` alone leaves a bare `offload`, so the parent goes.
  flag(ops, "set_offload_dco", "delete_offload", b.offload_dco, a.offload_dco);
  multi(ops, "set_openvpn_option", "delete_openvpn_option", "delete_openvpn_options",
    b.openvpn_options, a.openvpn_options);
  localAddressOps(ops, b.local_addresses, a.local_addresses);
  leaf(ops, "set_local_host", "delete_local_host", b.local_host, a.local_host);
  leaf(ops, "set_local_port", "delete_local_port", b.local_port, a.local_port);
  multi(ops, "set_remote_address", "delete_remote_address", "delete_remote_addresses",
    b.remote_address, a.remote_address, canonicalPrefix);
  multi(ops, "set_remote_host", "delete_remote_host", "delete_remote_hosts", b.remote_host, a.remote_host, canonicalPrefix);
  leaf(ops, "set_remote_port", "delete_remote_port", b.remote_port, a.remote_port);
  keepAliveOps(ops, b, a);
  encryptionOps(ops, b, a);
  leaf(ops, "set_hash", "delete_hash", b.hash, a.hash);
  leaf(ops, "set_shared_secret_key", "delete_shared_secret_key", b.shared_secret_key, a.shared_secret_key);
  tlsOps(ops, b, a);
  ops.push(...authenticationOps(b, a));
  serverOps(ops, b, a);
  ipOps(ops, b, a);
  ipv6Ops(ops, b, a);
  mirrorOps(ops, b, a, mirrorNode);
  leaf(ops, "set_redirect", "delete_redirect", b.redirect, a.redirect);
  return ops;
}

/** Ops that create the interface from the form. Run `openvpnProblem` first. */
export function openvpnCreateOps(form: OpenvpnForm, caps: Caps): OpenvpnBatchOperation[] {
  const { before, after } = sides(null, form, caps);
  return diffOps(before, after, false);
}

/** Ops that turn the loaded interface into the form. Run `openvpnProblem` first. */
export function openvpnUpdateOps(original: OpenvpnInterface, form: OpenvpnForm, caps: Caps): OpenvpnBatchOperation[] {
  const { before, after } = sides(original, form, caps);
  return diffOps(before, after, original.mirror_configured);
}

export function openvpnDeleteOps(): OpenvpnBatchOperation[] {
  return [op("delete_interface")];
}

// ============================================================================
// Save checks
// ============================================================================

export type OpenvpnTab = "basic" | "network" | "encryption" | "tls" | "server" | "auth" | "ip" | "mirror";

/** The tab holding the field each save problem names. */
export const OPENVPN_PROBLEM_TAB = {
  capabilitiesMissing: "basic",
  nameRequired: "basic",
  namePattern: "basic",
  nameExists: "basic",
  descriptionTooLong: "basic",
  modeRequired: "basic",
  protocolForbidden: "basic",
  ipVersionIpv6RemoteHost: "basic",
  ipVersionDualStack: "basic",
  localAddressBlank: "network",
  localAddressDuplicate: "network",
  localAddressRequired: "network",
  localAddressOneIpv4: "network",
  localAddressMaskRequired: "network",
  localAddressIpv6NeedsRemote: "network",
  remoteAddressRequired: "network",
  localRemoteSame: "network",
  remoteHostRequired: "network",
  localPortRange: "network",
  remotePortRange: "network",
  keepAliveIntervalRange: "network",
  keepAliveFailureCountRange: "network",
  gcmWithSharedSecret: "encryption",
  encryptionRequired: "encryption",
  sharedSecretRequired: "tls",
  caRequired: "tls",
  certificateRequired: "tls",
  caOrFingerprintRequired: "tls",
  tlsRoleRequired: "tls",
  dhWithActiveRole: "tls",
  tlsKeyRequired: "tls",
  fingerprintInvalid: "tls",
  authenticationIncomplete: "auth",
  usernameNotAscii: "auth",
  usernameTooLong: "auth",
  passwordMask: "auth",
  passwordContainsMask: "auth",
  passwordNotAscii: "auth",
  passwordTooLong: "auth",
  serverSubnetRequired: "server",
  serverSubnetOnePerFamily: "server",
  serverSubnetTooSmall: "server",
  maxConnectionsRange: "server",
  pushRouteBlank: "server",
  pushRouteDuplicate: "server",
  pushRouteMetricRange: "server",
  bridgeRangeRequired: "server",
  poolRangeRequired: "server",
  poolStartAfterStop: "server",
  poolWithIpv6Subnet: "server",
  clientNameBlank: "server",
  clientNameDuplicate: "server",
  clientNameColon: "server",
  mfaDigitsRange: "server",
  mfaDriftRange: "server",
  mfaSlopRange: "server",
  mfaStepRange: "server",
  ipAdjustMssInvalid: "ip",
  arpCacheTimeoutRange: "ip",
  ipv6AdjustMssInvalid: "ip",
  baseReachableTimeRange: "ip",
  dupAddrDetectTransmitsRange: "ip",
  eui64Invalid: "ip",
  interfaceIdentifierInvalid: "ip",
  mirrorSelf: "mirror",
  mirrorWithRedirect: "mirror",
} as const satisfies Record<string, OpenvpnTab> & Record<AuthenticationProblemKey, OpenvpnTab>;

export type OpenvpnProblemKey = keyof typeof OPENVPN_PROBLEM_TAB;

export interface OpenvpnProblem {
  key: OpenvpnProblemKey;
  values?: Record<string, string | number>;
}

function problem(key: OpenvpnProblemKey, values?: Record<string, string | number>): OpenvpnProblem {
  return values ? { key, values } : { key };
}

function first(...checks: (OpenvpnProblem | null)[]): OpenvpnProblem | null {
  return checks.find((c) => c !== null) ?? null;
}

/** An optional numeric leaf: blank passes, anything else must be digits inside the device's range. */
function rangeProblem(
  value: string,
  range: NumberRange | null,
  key: OpenvpnProblemKey,
  values: Record<string, string> = {},
): OpenvpnProblem | null {
  if (!range || inRange(value, range)) return null;
  return problem(key, { ...values, min: range.min, max: range.max });
}

/** `adjust-mss`: one of the device's keywords, or a number in its range. */
function adjustMssProblem(value: string, caps: Caps, key: OpenvpnProblemKey): OpenvpnProblem | null {
  const keywords = openvpnValues(caps, "adjust_mss_keywords");
  if (keywords.includes(value)) return null;
  return rangeProblem(value, openvpnRange(caps, "adjust_mss"), key, { keywords: keywords.join(", ") });
}

const isIpv6 = (value: string) => value.includes(":");

/** The 1-based row of the first entry whose key was cleared while it still holds data, or 0. */
function blankKeyRow<T>(rows: T[], key: (row: T) => string, blank: (row: T) => boolean): number {
  return rows.findIndex((row) => !key(row) && !blank(row)) + 1;
}

/** Local-address rows: a cleared address that still holds a mask is refused, never dropped. */
function localAddressRowsProblem(rows: OpenvpnLocalAddressForm[]): OpenvpnProblem | null {
  const trimmed = rows.map(localAddressRow);
  const row = blankKeyRow(trimmed, (r) => r.address, localAddressBlank);
  if (row) return problem("localAddressBlank", { row });
  const seen = new Set<string>();
  for (const r of trimmed) {
    if (!r.address) continue;
    if (seen.has(canonicalPrefix(r.address))) return problem("localAddressDuplicate", { address: r.address });
    seen.add(canonicalPrefix(r.address));
  }
  return null;
}

/** The site-to-site tunnel addresses the device verifies. */
function tunnelAddressProblem(n: OpenvpnForm, tap: boolean): OpenvpnProblem | null {
  const local = n.local_addresses;
  if (local.length === 0) return problem("localAddressRequired");
  const ipv4 = local.filter((row) => !isIpv6(row.address));
  if (ipv4.length > 1) return problem("localAddressOneIpv4");
  if (tap) {
    const bare = ipv4.find((row) => !row.subnet_mask);
    if (bare) return problem("localAddressMaskRequired", { address: bare.address });
  } else if (n.remote_address.length === 0) {
    return problem("remoteAddressRequired");
  }
  if (local.some((row) => isIpv6(row.address)) && !n.remote_address.some(isIpv6)) {
    return problem("localAddressIpv6NeedsRemote");
  }
  const remote = new Set(n.remote_address.map(canonicalPrefix));
  const shared = local.find((row) => remote.has(canonicalPrefix(row.address)));
  return shared ? problem("localRemoteSame", { address: shared.address }) : null;
}

function pushRouteProblem(rows: OpenvpnPushRouteForm[], caps: Caps): OpenvpnProblem | null {
  const trimmed = rows.map(pushRouteRow);
  const row = blankKeyRow(trimmed, (r) => r.route, pushRouteBlank);
  if (row) return problem("pushRouteBlank", { row });
  const seen = new Set<string>();
  for (const r of trimmed) {
    if (!r.route) continue;
    if (seen.has(canonicalPrefix(r.route))) return problem("pushRouteDuplicate", { route: r.route });
    seen.add(canonicalPrefix(r.route));
    const metric = rangeProblem(r.metric, openvpnRange(caps, "server_push_route_metric"), "pushRouteMetricRange", {
      route: r.route,
    });
    if (metric) return metric;
  }
  return null;
}

function clientsProblem(rows: OpenvpnClientForm[], stored: OpenvpnClientForm[]): OpenvpnProblem | null {
  const trimmed = rows.map(clientRow);
  const before = new Map(stored.map((r) => [r.name, r]));
  /** A new client, or a stored one this save sends a `<client>:<value>` op for. */
  const packsName = (r: OpenvpnClientForm): boolean => {
    const was = before.get(r.name);
    if (!was) return true;
    const ops: Ops = [];
    clientOps(ops, was, r);
    return ops.some((sent) => sent.value !== r.name);
  };
  const row = blankKeyRow(trimmed, (r) => r.name, clientBlank);
  if (row) return problem("clientNameBlank", { row });
  const seen = new Set<string>();
  for (const r of trimmed) {
    if (!r.name) continue;
    // The client rides first in a colon-packed value, so there it cannot hold a colon itself.
    if (r.name.includes(":") && packsName(r)) return problem("clientNameColon", { name: r.name });
    if (seen.has(r.name)) return problem("clientNameDuplicate", { name: r.name });
    seen.add(r.name);
  }
  return null;
}

/** The device state a save is checked against, beyond the interface itself. */
export interface OpenvpnSaveContext {
  /** Names of the configured OpenVPN interfaces, for the create-mode duplicate check. */
  existingNames?: string[];
}

/**
 * Every reason the lab would reject this save. A rule that reads several fields applies only when this save changes
 * one of them, so a stored state that already breaks it does not block an
 * unrelated edit.
 */
function* problems(
  original: OpenvpnInterface | null,
  form: OpenvpnForm,
  caps: Caps,
  ctx: OpenvpnSaveContext,
): Generator<OpenvpnProblem> {
  // Without capabilities no value list, range or version flag is known.
  if (!caps) {
    yield problem("capabilitiesMissing");
    return;
  }
  const { before: stored, after: n } = sides(original, form, caps);
  const shows = openvpnShows(n, caps);
  const ownName = original ? original.name : n.name;
  const changed = (...fields: (keyof OpenvpnForm)[]) =>
    fields.some((field) => JSON.stringify(n[field]) !== JSON.stringify(stored[field]));
  const added = (now: string[], was: string[]) => now.filter((value) => !was.includes(value));
  const range = (leaf: keyof OpenvpnCapabilities["ranges"]) => openvpnRange(caps, leaf);
  const tap = effectiveDeviceType(n, caps) === DEVICE_TAP;

  // Basic
  if (!original) {
    if (!n.name) yield problem("nameRequired");
    else if (!INTERFACE_NAME_RE.test(n.name)) yield problem("namePattern");
    else if ((ctx.existingNames ?? []).includes(n.name)) yield problem("nameExists", { name: n.name });
  }
  if (n.description.length > DESCRIPTION_MAX) yield problem("descriptionTooLong", { max: DESCRIPTION_MAX });
  if (!n.mode) yield problem("modeRequired");
  if (changed("mode", "protocol")) {
    const forbidden = n.mode === MODE_CLIENT ? PROTOCOL_TCP_PASSIVE : n.mode === MODE_SERVER ? PROTOCOL_TCP_ACTIVE : "";
    if (forbidden && n.protocol === forbidden) yield problem("protocolForbidden", { protocol: n.protocol, mode: n.mode });
  }
  if (shows.ipVersion && changed("ip_version", "mode", "remote_host", "local_host")) {
    if (n.ip_version === IP_VERSION_IPV6 && n.remote_host.some(isIPv4Address)) yield problem("ipVersionIpv6RemoteHost");
    if (n.ip_version === IP_VERSION_DUAL_STACK && (n.mode !== MODE_SERVER || n.local_host)) {
      yield problem("ipVersionDualStack");
    }
  }

  // Network
  if (shows.tunnelAddresses) {
    const rows = localAddressRowsProblem(form.local_addresses);
    if (rows) yield rows;
    if (changed("mode", "device_type", "local_addresses", "remote_address")) {
      const tunnel = tunnelAddressProblem(n, tap);
      if (tunnel) yield tunnel;
    }
  }
  if (n.mode === MODE_CLIENT && n.remote_host.length === 0 && changed("mode", "remote_host")) {
    yield problem("remoteHostRequired");
  }
  const network = first(
    rangeProblem(n.local_port, range("local_port"), "localPortRange"),
    rangeProblem(n.remote_port, range("remote_port"), "remotePortRange"),
    rangeProblem(n.keep_alive_interval, range("keep_alive_interval"), "keepAliveIntervalRange"),
    rangeProblem(n.keep_alive_failure_count, range("keep_alive_failure_count"), "keepAliveFailureCountRange"),
  );
  if (network) yield network;

  // Encryption
  if (shows.sharedSecret && n.cipher.endsWith("gcm") && changed("mode", "security", "cipher")) {
    yield problem("gcmWithSharedSecret", { cipher: n.cipher });
  }
  if (
    shows.dataCiphersFallback &&
    !n.cipher &&
    !n.data_ciphers_fallback &&
    changed("mode", "security", "cipher", "data_ciphers_fallback")
  ) {
    yield problem("encryptionRequired");
  }

  // Shared secret / TLS
  if (shows.sharedSecret && !n.shared_secret_key && changed("mode", "security", "shared_secret_key")) {
    yield problem("sharedSecretRequired");
  }
  if (shows.tls) {
    if (n.tls_key_mode && !n.tls_key) yield problem("tlsKeyRequired");
    const bad = added(n.tls_peer_fingerprints, stored.tls_peer_fingerprints).find((v) => !FINGERPRINT_RE.test(v));
    if (bad) yield problem("fingerprintInvalid", { value: bad });
    if (
      changed("mode", "security", "tls_key_mode", "tls_ca_certificates", "tls_certificate", "tls_dh_params",
        "tls_peer_fingerprints", "tls_role")
    ) {
      const s2s = n.mode === MODE_SITE_TO_SITE;
      if (!s2s && n.tls_ca_certificates.length === 0) yield problem("caRequired");
      if (n.mode === MODE_SERVER && !n.tls_certificate) yield problem("certificateRequired");
      if (s2s && n.tls_ca_certificates.length === 0 && n.tls_peer_fingerprints.length === 0) {
        yield problem("caOrFingerprintRequired");
      }
      if (s2s && !n.tls_role) yield problem("tlsRoleRequired");
      if (n.tls_dh_params && n.tls_role === TLS_ROLE_ACTIVE) yield problem("dhWithActiveRole");
    }
  }

  // Authentication
  if (shows.authentication) {
    // Blank keeps the stored password, so the mask itself is never a way to keep it.
    if (form.password === MASKED_SECRET) yield problem("passwordMask", { mask: MASKED_SECRET });
    if (changed("username", "password")) {
      const auth = authenticationProblem(n, stored, {
        username: openvpnLimit(caps, "authentication_username"),
        password: openvpnLimit(caps, "authentication_password"),
      });
      if (auth) yield auth;
    }
  }

  // Server
  if (shows.server) {
    if (changed("mode", "device_type", "server_subnets")) {
      if (n.server_subnets.length === 0) yield problem("serverSubnetRequired");
      const ipv4 = n.server_subnets.filter((subnet) => !isIpv6(subnet));
      if (ipv4.length > 1 || n.server_subnets.length - ipv4.length > 1) yield problem("serverSubnetOnePerFamily");
      const small = ipv4.find((subnet) => Number(subnet.split("/")[1]) > TUN_SUBNET_MAX_PREFIX);
      if (small && !tap) yield problem("serverSubnetTooSmall", { subnet: small, prefix: TUN_SUBNET_MAX_PREFIX });
    }
    const serverRows = first(
      rangeProblem(n.server_max_connections, range("server_max_connections"), "maxConnectionsRange"),
      pushRouteProblem(form.server_push_routes, caps),
    );
    if (serverRows) yield serverRows;
    if (shows.bridge && !bridgeEmpty(n) && (!n.bridge_start || !n.bridge_stop)
      && changed("bridge_gateway", "bridge_start", "bridge_stop", "bridge_subnet_mask", "bridge_disable")) {
      yield problem("bridgeRangeRequired");
    }
    if (!poolEmpty(n) && changed("server_subnets", "pool_start", "pool_stop", "pool_subnet_mask", "pool_disable")) {
      if (!n.pool_start || !n.pool_stop) yield problem("poolRangeRequired");
      if (isIPv4Address(n.pool_start) && isIPv4Address(n.pool_stop) && ipv4ToNumber(n.pool_start) > ipv4ToNumber(n.pool_stop)) {
        yield problem("poolStartAfterStop");
      }
      if (n.server_subnets.some(isIpv6)) yield problem("poolWithIpv6Subnet");
    }
    const rest = first(
      clientsProblem(form.server_clients, stored.server_clients),
      rangeProblem(n.mfa_digits, range("server_mfa_totp_digits"), "mfaDigitsRange"),
      rangeProblem(n.mfa_drift, range("server_mfa_totp_drift"), "mfaDriftRange"),
      rangeProblem(n.mfa_slop, range("server_mfa_totp_slop"), "mfaSlopRange"),
      rangeProblem(n.mfa_step, range("server_mfa_totp_step"), "mfaStepRange"),
    );
    if (rest) yield rest;
  }

  // IP / IPv6
  const ip = first(
    adjustMssProblem(n.ip_adjust_mss, caps, "ipAdjustMssInvalid"),
    rangeProblem(n.ip_arp_cache_timeout, range("arp_cache_timeout"), "arpCacheTimeoutRange"),
    adjustMssProblem(n.ipv6_adjust_mss, caps, "ipv6AdjustMssInvalid"),
    rangeProblem(n.ipv6_base_reachable_time, range("base_reachable_time"), "baseReachableTimeRange"),
    rangeProblem(n.ipv6_dup_addr_detect_transmits, range("dup_addr_detect_transmits"), "dupAddrDetectTransmitsRange"),
  );
  if (ip) yield ip;
  // Stricter than one lab's validator, so only a prefix this save adds is checked.
  const eui64 = added(n.ipv6_address_eui64, stored.ipv6_address_eui64).find((prefix) => !isEui64Prefix(prefix));
  if (eui64) yield problem("eui64Invalid", { value: eui64 });
  if (
    shows.interfaceIdentifier &&
    n.ipv6_address_interface_identifier &&
    changed("ipv6_address_interface_identifier") &&
    !isInterfaceIdentifier(n.ipv6_address_interface_identifier)
  ) {
    yield problem("interfaceIdentifierInvalid");
  }

  // Mirror / redirect
  if (changed("mirror_ingress", "mirror_egress", "redirect")) {
    if (n.mirror_ingress === ownName || n.mirror_egress === ownName) yield problem("mirrorSelf");
    if ((n.mirror_ingress || n.mirror_egress) && n.redirect) yield problem("mirrorWithRedirect");
  }
}

/** The first reason the lab would reject this save, or null. */
export function openvpnProblem(
  original: OpenvpnInterface | null,
  form: OpenvpnForm,
  caps: Caps,
  ctx: OpenvpnSaveContext = {},
): OpenvpnProblem | null {
  return problems(original, form, caps, ctx).next().value ?? null;
}

/** Every such reason, for a screen that checks one part of the form at a time (the wizard's steps). */
export function openvpnProblems(
  original: OpenvpnInterface | null,
  form: OpenvpnForm,
  caps: Caps,
  ctx: OpenvpnSaveContext = {},
): OpenvpnProblem[] {
  return [...problems(original, form, caps, ctx)];
}
