import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { text } from "@/lib/save-ops";
import {
  espGroupOps,
  ikeGroupOps,
  ppkOps,
  profileOps,
  pskOps,
  raConnectionOps,
  radiusServerOps,
  raPoolOps,
  s2sPeerOps,
  settingsOps,
  SETTINGS_ITEM,
  type AuthKeyDraft,
  type ESPGroupDraft,
  type IKEGroupDraft,
  type ProfileDraft,
  type RAConnectionDraft,
  type RadiusServerDraft,
  type RAPoolDraft,
  type S2SPeerDraft,
  type SettingsCurrent,
  type SettingsDraft,
} from "./ipsec-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface IPSecProposal {
  number: string;
  encryption?: string | null;
  hash?: string | null;
  dh_group?: string | null;
  prf?: string | null;
  esn?: string | null;
}

// ---- Live operational status (dashboard SSE + page refresh) ----

export interface IPSecNegotiatedProposal {
  cipher?: string | null;     // e.g. "AES"
  mode?: string | null;       // e.g. "CBC"
  key_size?: string | null;   // e.g. "256"
  hash?: string | null;       // e.g. "HMAC_SHA2_256_128"
  dh?: string | null;         // e.g. "MODP_2048"
}

export interface IPSecTunnelStatus {
  name: string | null;        // e.g. "peer5-tunnel-0"
  state: string | null;       // "up" / "down"
  local_ts: string[];
  remote_ts: string[];
  bytes_in?: string | null;
  bytes_out?: string | null;
  packets_in?: string | null;
  packets_out?: string | null;
  esp_proposal?: IPSecNegotiatedProposal | null;
}

export interface IPSecStatus {
  tunnels: IPSecTunnelStatus[];
  total: number;
  up: number;
  down: number;
}

export interface IKEGroup {
  name: string;
  close_action?: string | null;
  dpd_action?: string | null;
  dpd_interval?: string | null;
  dpd_timeout?: string | null;
  disable_mobike?: boolean;
  ikev2_reauth?: boolean;
  key_exchange?: string | null;
  lifetime?: string | null;
  mode?: string | null;
  proposals: IPSecProposal[];
}

export interface ESPGroup {
  name: string;
  compression?: boolean;
  disable_rekey?: boolean;
  life_bytes?: string | null;
  life_packets?: string | null;
  lifetime?: string | null;
  mode?: string | null;
  pfs?: string | null;
  proposals: IPSecProposal[];
}

export interface S2STunnel {
  number: string;
  disabled?: boolean;
  esp_group?: string | null;
  local_prefix?: string[];
  remote_prefix?: string[];
  local_port?: string | null;
  remote_port?: string | null;
  priority?: string | null;
  protocol?: string | null;
}

export interface S2SPeerAuth {
  mode?: string | null;
  local_id?: string | null;
  remote_id?: string | null;
  use_x509_id?: boolean;
  ppk_id?: string | null;
  ppk_required?: boolean;
  x509?: {
    ca_certificate?: string[];
    certificate?: string | null;
    passphrase?: string | null;
  };
  rsa?: {
    local_key?: string | null;
    remote_key?: string | null;
    passphrase?: string | null;
  };
}

export interface S2SPeerVti {
  bind?: string | null;
  esp_group?: string | null;
  traffic_selector?: {
    local_prefix?: string[];
    remote_prefix?: string[];
  };
}

export interface SiteToSitePeer {
  name: string;
  description?: string | null;
  disabled?: boolean;
  ike_group?: string | null;
  default_esp_group?: string | null;
  local_address?: string | null;
  remote_address?: string[];
  dhcp_interface?: string | null;
  connection_type?: string | null;
  force_udp_encapsulation?: boolean;
  ikev2_reauth?: string | null;
  replay_window?: string | null;
  virtual_address?: string[];
  unique?: string | null;
  childless?: string | null;
  authentication?: S2SPeerAuth;
  tunnels: S2STunnel[];
  vti?: S2SPeerVti;
}

export interface RALocalUser {
  username: string;
  password?: string | null;
  disabled?: boolean;
}

export interface RAConnection {
  name: string;
  description?: string | null;
  esp_group?: string | null;
  ike_group?: string | null;
  local_address?: string | null;
  pools?: string[];
  auth_server_mode?: string | null;
  auth_client_mode?: string | null;
  auth_local_id?: string | null;
  auth_psk?: string | null;
  auth_always_send_cert?: boolean;
  auth_x509_ca_cert?: string[];
  auth_x509_cert?: string | null;
  auth_x509_passphrase?: string | null;
  auth_eap_id?: string | null;
  auth_ppk_id?: string | null;
  auth_ppk_required?: boolean;
  disabled?: boolean;
  dhcp_interface?: string | null;
  replay_window?: string | null;
  timeout?: string | null;
  unique?: string | null;
  local_prefix?: string[];
  local_port?: string | null;
  bind?: string | null;
  childless?: string | null;
  local_users: RALocalUser[];
}

export interface RAPool {
  name: string;
  prefix?: string | null;
  name_servers?: string[];
  exclude?: string[];
  range_start?: string | null;
  range_stop?: string | null;
}

export interface IPSecProfile {
  name: string;
  disabled?: boolean;
  ike_group?: string | null;
  esp_group?: string | null;
  auth_mode?: string | null;
  auth_psk?: string | null;
  bind_tunnels?: string[];
}

export interface RARadiusServer {
  address: string;
  key?: string | null;
  port?: string | null;
  disabled?: boolean;
  disable_accounting?: boolean;
}

export interface RADhcp {
  interface?: string | null;
  server?: string | null;
}

export interface RARadius {
  nas_identifier?: string | null;
  timeout?: string | null;
  servers?: RARadiusServer[];
}

export interface AuthPPK {
  name: string;
  identities?: string[];
  secret?: string | null;
  secret_type?: string | null;
}

export interface AuthPSK {
  name: string;
  identities?: string[];
  secret?: string | null;
  secret_type?: string | null;
  dhcp_interface?: string[];
}

export interface IPSecOptions {
  disable_route_autoinstall?: boolean;
  flexvpn?: boolean;
  virtual_ip?: boolean;
  interface?: string | null;
  retransmission_attempts?: string | null;
  retransmission_base?: string | null;
  retransmission_timeout?: string | null;
}

export interface IPSecLog {
  level?: string | null;
  subsystems?: string[];
}

export interface IPSecConfigResponse {
  ike_groups: IKEGroup[];
  esp_groups: ESPGroup[];
  site_to_site_peers: SiteToSitePeer[];
  remote_access: {
    connections: RAConnection[];
    pools: RAPool[];
    dhcp: RADhcp;
    radius: RARadius;
  };
  profiles: IPSecProfile[];
  authentication: {
    psk: AuthPSK[];
    ppk: AuthPPK[];
  };
  options: IPSecOptions;
  log: IPSecLog;
  interfaces: string[];
  disable_uniqreqids: boolean;
  totals: {
    ike_groups: number;
    esp_groups: number;
    site_to_site_peers: number;
    remote_access_connections: number;
    remote_access_pools: number;
    profiles: number;
  };
}

/** The numeric leaves whose bounds the capabilities serve. */
export type IPSecRangeKey =
  | "ike_lifetime"
  | "esp_lifetime"
  | "dpd_interval"
  | "dpd_timeout"
  | "life_bytes"
  | "life_packets"
  | "proposal"
  | "tunnel"
  | "replay_window"
  | "ra_timeout"
  | "port"
  | "tunnel_priority"
  | "radius_timeout";

export type IPSecRanges = Record<IPSecRangeKey, NumberRange> & {
  /** 1.5 only. */
  retransmission_attempts?: NumberRange;
  /** 1.5 only. */
  retransmission_base?: NumberRange;
  /** 1.5 only. */
  retransmission_timeout?: NumberRange;
};

export interface IPSecCapabilities {
  features: {
    ipsec: { supported: boolean; description: string; psk_secret_types: string[]; log_levels: string[]; log_subsystems: string[]; ppk: boolean };
    site_to_site: {
      supported: boolean;
      description: string;
      connection_types: string[];
      unique: boolean;
      unique_values: string[];
      childless: boolean;
      childless_values: string[];
      ikev2_reauth_values: string[];
      tunnel_protocols: string[];
      auth_modes: string[];
      ppk: boolean;
    };
    remote_access: { supported: boolean; description: string; server_modes: string[]; client_modes: string[]; pool_values: string[]; unique_values: string[]; bind: boolean; childless: boolean; childless_values: string[]; ppk: boolean };
    ike_groups: {
      supported: boolean;
      description: string;
      key_exchange: string[];
      mode: string[];
      close_action: string[];
      dpd_action: string[];
      encryption: string[];
      hash: string[];
      dh_group: string[];
      prf: string[];
      esn: string[];
    };
    esp_groups: {
      supported: boolean;
      description: string;
      mode: string[];
      pfs: string[];
      encryption: string[];
      hash: string[];
      esn: string[];
    };
    profiles: { supported: boolean; description: string; auth_modes: string[] };
    retransmission_options: { supported: boolean; description: string };
    pool_range: { supported: boolean; description: string };
    always_send_cert: { supported: boolean; description: string };
  };
  ranges: IPSecRanges;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface BatchOperation {
  op: string;
  value?: string | null;
  /** Overrides the request item for this op (a global leaf's value). */
  item_name?: string;
}

// ============================================================================
// API Service
// ============================================================================

class IPSecService {
  async getCapabilities(): Promise<IPSecCapabilities> {
    return apiClient.get<IPSecCapabilities>("/vyos/vpn/ipsec/capabilities");
  }

  async getConfig(refresh = false): Promise<IPSecConfigResponse> {
    return apiClient.get<IPSecConfigResponse>("/vyos/vpn/ipsec/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a rejected commit throws its error as an ApiError. A change with no ops has
   * nothing to send, so no POST is made. The page reloads the config with `getConfig(true)` after
   * every save, so no cache refresh here.
   */
  async batchConfigure(itemName: string, operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return { success: true };
    const result = await apiClient.post<VyOSResponse>("/vyos/vpn/ipsec/batch", {
      item_name: itemName,
      operations,
    });
    return throwIfFailed(result);
  }

  async saveIKEGroup(current: IKEGroup | null, draft: IKEGroupDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), ikeGroupOps(current, draft));
  }

  async deleteIKEGroup(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_ike_group" }]);
  }

  async saveESPGroup(current: ESPGroup | null, draft: ESPGroupDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), espGroupOps(current, draft));
  }

  async deleteESPGroup(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_esp_group" }]);
  }

  /** The peer and its tunnels go in one batch: a peer without a tunnel or VTI fails verify. */
  async saveS2SPeer(current: SiteToSitePeer | null, draft: S2SPeerDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), s2sPeerOps(current, draft));
  }

  async deleteS2SPeer(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_s2s_peer" }]);
  }

  async saveRAConnection(current: RAConnection | null, draft: RAConnectionDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), raConnectionOps(current, draft));
  }

  async deleteRAConnection(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_ra_connection" }]);
  }

  async saveRAPool(current: RAPool | null, draft: RAPoolDraft, rangeSupported: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), raPoolOps(current, draft, rangeSupported));
  }

  async deleteRAPool(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_ra_pool" }]);
  }

  async saveProfile(current: IPSecProfile | null, draft: ProfileDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), profileOps(current, draft));
  }

  async deleteProfile(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_profile" }]);
  }

  /** The item is the server address. */
  async saveRadiusServer(current: RARadiusServer | null, draft: RadiusServerDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.address : text(draft.address), radiusServerOps(current, draft));
  }

  async deleteRARadiusServer(address: string): Promise<VyOSResponse> {
    return this.batchConfigure(address, [{ op: "delete_ra_radius_server" }]);
  }

  async savePSK(current: AuthPSK | null, draft: AuthKeyDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), pskOps(current, draft));
  }

  async deleteAuthPSK(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_auth_psk" }]);
  }

  async savePPK(current: AuthPPK | null, draft: AuthKeyDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), ppkOps(current, draft));
  }

  async deleteAuthPPK(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_auth_ppk" }]);
  }

  /** Global leaves name their value in each op's `item_name`; the request item is a placeholder. */
  async updateSettings(
    current: SettingsCurrent,
    draft: SettingsDraft,
    retransmissionSupported: boolean,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(SETTINGS_ITEM, settingsOps(current, draft, retransmissionSupported));
  }

  // ==========================================================================
  // Operational commands (live status + reset/bounce)
  // ==========================================================================

  /** Live site-to-site tunnel status (on-demand refresh). */
  async getStatus(): Promise<IPSecStatus> {
    return apiClient.get<IPSecStatus>("/vyos/vpn/ipsec/status");
  }

  /** Bounce a single site-to-site peer, or just one of its tunnels. */
  async resetPeer(peer: string, tunnel?: string): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/vpn/ipsec/reset/peer", {
      peer,
      ...(tunnel !== undefined ? { tunnel } : {}),
    });
    return throwIfFailed(result);
  }

  /** Bounce every configured site-to-site peer at once. */
  async resetAllPeers(): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/vpn/ipsec/reset/all", {});
    return throwIfFailed(result);
  }

  /** Reset remote-access (IKEv2 road-warrior) sessions, optionally for one user. */
  async resetRemoteAccess(username?: string): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/vpn/ipsec/reset/remote-access", {
      ...(username !== undefined ? { username } : {}),
    });
    return throwIfFailed(result);
  }
}

export const ipsecService = new IPSecService();
