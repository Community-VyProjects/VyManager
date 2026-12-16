import { apiClient } from "./client";
import type { ApiError } from "../types/api";
import type { NumberRange } from "../validators/number-range";
import {
  openvpnCreateOps,
  openvpnDeleteOps,
  openvpnUpdateOps,
  type OpenvpnForm,
} from "./openvpn-save-ops";

// ============================================================================
// TypeScript Interfaces (GET /vyos/openvpn/config)
//
// A section that is null is absent on the device; a section object with empty
// values is a bare node that still exists.
// ============================================================================

export interface OpenvpnAuthentication {
  username: string | null;
  /** `***` when a password is stored (never the stored value), null when none. */
  password: string | null;
}

export interface OpenvpnLocalAddress {
  address: string;
  subnet_mask: string | null;
}

export interface OpenvpnReplaceDefaultRoute {
  local: string | null;
}

export interface OpenvpnKeepAlive {
  failure_count: string | null;
  interval: string | null;
}

export interface OpenvpnEncryption {
  cipher: string | null;
  ncp_ciphers: string[];
  data_ciphers: string[];
  data_ciphers_fallback: string | null;
}

export interface OpenvpnTls {
  auth_key: string | null;
  ca_certificates: string[];
  certificate: string | null;
  crypt_key: string | null;
  dh_params: string | null;
  peer_fingerprints: string[];
  role: string | null;
  tls_version_min: string | null;
}

export interface OpenvpnServerBridge {
  gateway: string | null;
  start: string | null;
  stop: string | null;
  subnet_mask: string | null;
  disable: boolean;
}

export interface OpenvpnClientIpPool {
  start: string | null;
  stop: string | null;
  subnet_mask: string | null;
  disable: boolean;
}

export interface OpenvpnClientIpv6Pool {
  base: string | null;
  disable: boolean;
}

export interface OpenvpnServerClient {
  name: string;
  disable: boolean;
  ip: string[];
  push_route: string[];
  subnet: string[];
}

export interface OpenvpnServerPushRoute {
  route: string;
  metric: string | null;
}

export interface OpenvpnServerMfaTotp {
  challenge: string | null;
  digits: string | null;
  drift: string | null;
  slop: string | null;
  step: string | null;
}

export interface OpenvpnServer {
  subnet: string[];
  topology: string | null;
  domain_name: string | null;
  max_connections: string | null;
  name_server: string[];
  reject_unconfigured_clients: boolean;
  push_route: OpenvpnServerPushRoute[];
  bridge: OpenvpnServerBridge | null;
  client_ip_pool: OpenvpnClientIpPool | null;
  client_ipv6_pool: OpenvpnClientIpv6Pool | null;
  clients: OpenvpnServerClient[];
  mfa_totp: OpenvpnServerMfaTotp | null;
}

export interface OpenvpnIpConfig {
  /** A number, or the keyword `clamp-mss-to-pmtu`. */
  adjust_mss: string | null;
  arp_cache_timeout: string | null;
  disable_arp_filter: boolean;
  disable_forwarding: boolean;
  enable_arp_accept: boolean;
  enable_arp_announce: boolean;
  enable_arp_ignore: boolean;
  enable_directed_broadcast: boolean;
  enable_proxy_arp: boolean;
  proxy_arp_pvlan: boolean;
  source_validation: string | null;
}

export interface OpenvpnIpv6Config {
  accept_dad: string | null;
  address_autoconf: boolean;
  address_eui64: string[];
  address_no_default_link_local: boolean;
  address_interface_identifier: string | null;
  /** A number, or the keyword `clamp-mss-to-pmtu`. */
  adjust_mss: string | null;
  base_reachable_time: string | null;
  disable_forwarding: boolean;
  dup_addr_detect_transmits: string | null;
  source_validation: string | null;
}

export interface OpenvpnInterface {
  name: string;
  type: string;
  description: string | null;
  disabled: boolean;
  device_type: string | null;
  mode: string | null;
  protocol: string | null;
  vrf: string | null;
  ip_version: string | null;
  persistent_tunnel: boolean;
  use_lzo_compression: boolean;
  redirect: string | null;
  replace_default_route: OpenvpnReplaceDefaultRoute | null;
  offload_dco: boolean;
  openvpn_options: string[];
  authentication: OpenvpnAuthentication | null;
  local_addresses: OpenvpnLocalAddress[];
  local_host: string | null;
  local_port: string | null;
  remote_address: string[];
  remote_host: string[];
  remote_port: string | null;
  keep_alive: OpenvpnKeepAlive | null;
  shared_secret_key: string | null;
  encryption: OpenvpnEncryption | null;
  hash: string | null;
  tls: OpenvpnTls | null;
  server: OpenvpnServer | null;
  ip: OpenvpnIpConfig | null;
  ipv6: OpenvpnIpv6Config | null;
  /** True when the device holds a `mirror` node, even a bare one. */
  mirror_configured: boolean;
  mirror_ingress: string | null;
  mirror_egress: string | null;
}

export interface OpenvpnConfigResponse {
  interfaces: OpenvpnInterface[];
  total: number;
}

export interface OpenvpnCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  /** The values each enumerated leaf takes on this device. */
  values: {
    device_type: string[];
    mode: string[];
    protocol: string[];
    ip_version: string[];
    cipher: string[];
    ncp_cipher: string[];
    data_cipher: string[];
    data_cipher_fallback: string[];
    hash: string[];
    tls_role: string[];
    tls_version_min: string[];
    server_topology: string[];
    mfa_totp_challenge: string[];
    source_validation: string[];
    accept_dad: string[];
    adjust_mss_keywords: string[];
  };
  /** The value the device uses while the leaf is unset (null when this device has no such leaf). */
  defaults: {
    device_type: string | null;
    protocol: string | null;
    ip_version: string | null;
    keep_alive_interval: string | null;
    keep_alive_failure_count: string | null;
    server_topology: string | null;
    server_mfa_totp_challenge: string | null;
    server_mfa_totp_digits: string | null;
    server_mfa_totp_drift: string | null;
    server_mfa_totp_slop: string | null;
    server_mfa_totp_step: string | null;
    server_push_route_metric: string | null;
    ip_arp_cache_timeout: string | null;
    ipv6_accept_dad: string | null;
    ipv6_base_reachable_time: string | null;
    ipv6_dup_addr_detect_transmits: string | null;
  };
  /** The longest value each leaf takes on this device, in characters. */
  limits: {
    authentication_username: number;
    authentication_password: number;
  };
  /** The bounds of each numeric leaf. */
  ranges: {
    local_port: NumberRange;
    remote_port: NumberRange;
    keep_alive_interval: NumberRange;
    keep_alive_failure_count: NumberRange;
    server_max_connections: NumberRange;
    server_mfa_totp_digits: NumberRange;
    server_mfa_totp_drift: NumberRange;
    server_mfa_totp_slop: NumberRange;
    server_mfa_totp_step: NumberRange;
    server_push_route_metric: NumberRange;
    adjust_mss: NumberRange;
    arp_cache_timeout: NumberRange;
    base_reachable_time: NumberRange;
    dup_addr_detect_transmits: NumberRange;
  };
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

// ----- Live status (from ShowOpenvpn; delivered over the dashboard SSE stream) -----
// rx_bytes/tx_bytes are pre-formatted strings (e.g. "2.8 MB"), not raw bytes.

export interface OpenVpnStatusClient {
  name: string | null;
  remote_host: string | null;
  remote_port: string | null;
  tunnel: string | null;        // VPN-assigned IP
  rx_bytes: string | null;
  tx_bytes: string | null;
  online_since: string | null;
}

export interface OpenVpnTunnel {
  mode: string;                 // server / client / site_to_site
  interface: string;
  local_host: string | null;
  local_port: string | null;
  state: string | null;         // UP / DOWN
  description: string | null;
  date: string | null;
  configured_clients: string[];
  clients: OpenVpnStatusClient[];
}

export interface OpenVpnStatus {
  servers: OpenVpnTunnel[];
  clients: OpenVpnTunnel[];
  site_to_site: OpenVpnTunnel[];
}

export interface OpenvpnBatchOperation {
  op: string;
  value?: string;
}

export interface OpenvpnClientExportRequest {
  interface: string;
  ca?: string;
  certificate: string;
  key?: string;
  remote_host?: string;
}

export interface OpenvpnClientExportResponse {
  success: boolean;
  filename?: string | null;
  config?: string | null;
  error?: string | null;
}

export interface OpenvpnExportCertificate {
  name: string;
  cn: string | null;
}

export interface OpenvpnExportOptions {
  cas: string[];
  certificates: OpenvpnExportCertificate[];
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class OpenvpnService {
  async getCapabilities(): Promise<OpenvpnCapabilities> {
    return apiClient.get<OpenvpnCapabilities>("/vyos/openvpn/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<OpenvpnConfigResponse> {
    return apiClient.get<OpenvpnConfigResponse>("/vyos/openvpn/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a rejected commit throws its error as an ApiError. An
   * empty op list has nothing to send, so no POST is made. The page reloads
   * the config after every save.
   */
  async batchConfigure(
    interfaceName: string,
    operations: OpenvpnBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/openvpn/batch", {
      interface: interfaceName,
      operations,
    });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  /** Create an interface from the form in one batch. */
  async createInterface(form: OpenvpnForm, caps: OpenvpnCapabilities | null): Promise<VyOSResponse> {
    return this.batchConfigure(form.name.trim(), openvpnCreateOps(form, caps));
  }

  /** Edit an interface: only the leaves the form changed are sent. */
  async updateInterface(
    original: OpenvpnInterface,
    form: OpenvpnForm,
    caps: OpenvpnCapabilities | null
  ): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, openvpnUpdateOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, openvpnDeleteOps());
  }

  /** Build a client profile; a refused request throws, a failed build answers `success: false`. */
  async exportClientConfig(
    request: OpenvpnClientExportRequest
  ): Promise<OpenvpnClientExportResponse> {
    return apiClient.post<OpenvpnClientExportResponse>(
      "/vyos/openvpn/client-export",
      request
    );
  }

  async getExportOptions(): Promise<OpenvpnExportOptions> {
    return apiClient.get<OpenvpnExportOptions>("/vyos/openvpn/export-options");
  }
}

export const openvpnService = new OpenvpnService();
