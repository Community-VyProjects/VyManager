import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { text } from "@/lib/save-ops";
import {
  advancedOps,
  authOps,
  generalOps,
  GLOBAL_ITEM,
  ipPoolOps,
  ipsecOps,
  ipv6PoolOps,
  localUserOps,
  pppOptionsOps,
  radiusServerOps,
  radiusSettingsOps,
  type L2TPAdvancedDraft,
  type L2TPAuthDraft,
  type L2TPGeneralDraft,
  type L2TPIPSecDraft,
  type L2TPIPv6PoolDraft,
  type L2TPLocalUserDraft,
  type L2TPPppOptionsDraft,
  type L2TPRadiusServerDraft,
  type L2TPRadiusSettingsDraft,
} from "./l2tp-save-ops";
import type { AccelPppPoolDraft } from "./accel-ppp-rules";

// ============================================================================
// TypeScript Interfaces (the backend's config_parse, field for field)
// ============================================================================

export interface L2TPLocalUser {
  username: string;
  /** The mask when a password is stored. */
  password?: string | null;
  disabled: boolean;
  static_ip?: string | null;
  rate_limit: {
    download?: string | null;
    upload?: string | null;
  };
}

export interface L2TPRadiusServer {
  address: string;
  /** The mask when a key is stored. */
  key?: string | null;
  port?: string | null;
  acct_port?: string | null;
  priority?: string | null;
  fail_time?: string | null;
  disabled: boolean;
  backup: boolean;
  disable_accounting: boolean;
}

export interface L2TPRadiusDynamicAuthor {
  server?: string | null;
  port?: string | null;
  /** The mask when a key is stored. */
  key?: string | null;
}

export interface L2TPRadiusRateLimit {
  enable: boolean;
  attribute?: string | null;
  vendor?: string | null;
  multiplier?: string | null;
}

export interface L2TPRadiusSettings {
  servers: L2TPRadiusServer[];
  source_address?: string | null;
  timeout?: string | null;
  max_try?: string | null;
  nas_identifier?: string | null;
  nas_ip_address?: string | null;
  preallocate_vif: boolean;
  accounting_interim_interval?: string | null;
  acct_interim_jitter?: string | null;
  acct_timeout?: string | null;
  dynamic_author: L2TPRadiusDynamicAuthor;
  rate_limit: L2TPRadiusRateLimit;
}

export interface L2TPAuthentication {
  mode?: string | null;
  protocols: string[];
  local_users: L2TPLocalUser[];
  radius: L2TPRadiusSettings;
}

export interface L2TPIPSecSettings {
  /** The `ipsec-settings` node exists (any leaf under it makes verify demand a mode). */
  configured: boolean;
  authentication: {
    mode?: string | null;
    /** The mask when a secret is stored. */
    pre_shared_secret?: string | null;
    x509: {
      ca_certificates: string[];
      certificate?: string | null;
      /** The mask when a passphrase is stored. */
      passphrase?: string | null;
    };
  };
  ike_group?: string | null;
  esp_group?: string | null;
  ike_lifetime?: string | null;
  lifetime?: string | null;
}

export interface L2TPClientIPPool {
  name: string;
  ranges: string[];
  next_pool?: string | null;
}

export interface L2TPIPv6Prefix {
  prefix: string;
  mask?: string | null;
}

export interface L2TPIPv6Delegate {
  prefix: string;
  delegation_prefix?: string | null;
}

export interface L2TPClientIPv6Pool {
  name: string;
  prefixes: L2TPIPv6Prefix[];
  delegates: L2TPIPv6Delegate[];
}

export interface L2TPPPPOptions {
  disable_ccp: boolean;
  interface_cache?: string | null;
  ipv4?: string | null;
  ipv6?: string | null;
  ipv6_interface_id?: string | null;
  ipv6_peer_interface_id?: string | null;
  /** 1.5 only; the mask when stored. */
  ipv6_peer_interface_id_secret?: string | null;
  ipv6_accept_peer_interface_id: boolean;
  mppe?: string | null;
  lcp_echo_failure?: string | null;
  lcp_echo_interval?: string | null;
  lcp_echo_timeout?: string | null;
  min_mtu?: string | null;
  mru?: string | null;
}

export interface L2TPLNSSettings {
  host_name?: string | null;
  /** The mask when a secret is stored. */
  shared_secret?: string | null;
}

export interface L2TPConfigResponse {
  configured: boolean;
  description?: string | null;
  outside_address?: string | null;
  gateway_address?: string | null;
  mtu?: string | null;
  name_servers: string[];
  wins_servers: string[];
  default_pool?: string | null;
  default_ipv6_pool?: string | null;
  max_concurrent_sessions?: string | null;
  thread_count?: string | null;
  authentication: L2TPAuthentication;
  ipsec_settings: L2TPIPSecSettings;
  client_ip_pools: L2TPClientIPPool[];
  client_ipv6_pools: L2TPClientIPv6Pool[];
  ppp_options: L2TPPPPOptions;
  lns: L2TPLNSSettings;
  /** `enabled` is the node itself: a bare node commits and turns the module on. */
  limits: {
    enabled: boolean;
    connection_limit?: string | null;
    burst?: string | null;
    timeout?: string | null;
  };
  log: { level?: string | null };
  extended_scripts: {
    enabled: boolean;
    on_change?: string | null;
    on_down?: string | null;
    on_pre_up?: string | null;
    on_up?: string | null;
  };
  shaper: { enabled: boolean; fwmark?: string | null };
  snmp: { enabled: boolean; master_agent: boolean };
  totals: {
    local_users: number;
    radius_servers: number;
    client_ip_pools: number;
    client_ipv6_pools: number;
  };
}

/** The numeric leaves whose bounds the capabilities serve. */
export type L2TPRangeKey =
  | "mtu"
  | "max_concurrent_sessions"
  | "thread_count"
  | "interface_cache"
  | "ppp_min_mtu"
  | "ppp_mru"
  | "shaper_fwmark"
  | "ipsec_lifetime"
  | "ipv6_prefix_mask"
  | "ipv6_delegation_prefix"
  | "radius_timeout"
  | "radius_max_try"
  | "radius_acct_interim_interval"
  | "radius_acct_interim_jitter"
  | "radius_acct_timeout"
  | "radius_rate_limit_multiplier"
  | "port"
  | "radius_fail_time"
  | "radius_priority"
  | "rate_limit"
  | "lcp_echo";

export type L2TPRanges = Record<L2TPRangeKey, NumberRange>;

export interface L2TPCapabilities {
  version: string;
  features: {
    /** 1.5 only. */
    ipv6_peer_interface_id_secret: boolean;
  };
  /** Lab `allowed:` values for the enumerated leaves. */
  values: {
    auth_modes: string[];
    auth_protocols: string[];
    ipsec_auth_modes: string[];
    /** `ppp-options ipv4` and `ipv6`. */
    ppp_negotiation_modes: string[];
    mppe_modes: string[];
    /** Keywords besides x:x:x:x. */
    ipv6_interface_id_keywords: string[];
    /** Keywords besides x:x:x:x. */
    ipv6_peer_interface_id_keywords: string[];
    /** Keywords besides a number. */
    thread_count_keywords: string[];
    log_levels: string[];
  };
  ranges: L2TPRanges;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface BatchOperation {
  op: string;
  value?: string | null;
}

// ============================================================================
// API Service
// ============================================================================

class L2TPService {
  async getCapabilities(): Promise<L2TPCapabilities> {
    return apiClient.get<L2TPCapabilities>("/vyos/vpn/l2tp/capabilities");
  }

  async getConfig(refresh = false): Promise<L2TPConfigResponse> {
    return apiClient.get<L2TPConfigResponse>("/vyos/vpn/l2tp/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a rejected commit throws its error as an ApiError. A draft that changed
   * nothing has nothing to send, so no POST is made. The page reloads the config with
   * `getConfig(true)` after every save, so no cache refresh here.
   */
  async batchConfigure(itemName: string, operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return { success: true };
    const result = await apiClient.post<VyOSResponse>("/vyos/vpn/l2tp/batch", {
      item_name: itemName,
      operations,
    });
    return throwIfFailed(result);
  }

  async updateGeneralSettings(current: L2TPConfigResponse, draft: L2TPGeneralDraft): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, generalOps(current, draft));
  }

  async updateAuthSettings(current: L2TPAuthentication, draft: L2TPAuthDraft): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, authOps(current, draft));
  }

  async saveLocalUser(current: L2TPLocalUser | null, draft: L2TPLocalUserDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.username : text(draft.username), localUserOps(current, draft));
  }

  async deleteLocalUser(username: string): Promise<VyOSResponse> {
    return this.batchConfigure(username, [{ op: "delete_local_user" }]);
  }

  /** RADIUS server ops name the server in their value; the item is the placeholder. */
  async saveRadiusServer(current: L2TPRadiusServer | null, draft: L2TPRadiusServerDraft): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, radiusServerOps(current, draft));
  }

  async deleteRadiusServer(address: string): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, [{ op: "delete_radius_server", value: address }]);
  }

  async updateRadiusSettings(current: L2TPRadiusSettings, draft: L2TPRadiusSettingsDraft): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, radiusSettingsOps(current, draft));
  }

  async updateIPSecSettings(current: L2TPIPSecSettings, draft: L2TPIPSecDraft): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, ipsecOps(current, draft));
  }

  async deleteIPSecSettings(): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, [{ op: "delete_ipsec_settings" }]);
  }

  async saveIPPool(current: L2TPClientIPPool | null, draft: AccelPppPoolDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), ipPoolOps(current, draft));
  }

  async deleteIPPool(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_client_ip_pool" }]);
  }

  async saveIPv6Pool(current: L2TPClientIPv6Pool | null, draft: L2TPIPv6PoolDraft): Promise<VyOSResponse> {
    return this.batchConfigure(current ? current.name : text(draft.name), ipv6PoolOps(current, draft));
  }

  async deleteIPv6Pool(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_client_ipv6_pool" }]);
  }

  async updatePPPOptions(
    current: L2TPPPPOptions,
    draft: L2TPPppOptionsDraft,
    secretSupported: boolean,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, pppOptionsOps(current, draft, secretSupported));
  }

  async updateAdvancedSettings(current: L2TPConfigResponse, draft: L2TPAdvancedDraft): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, advancedOps(current, draft));
  }

  async deleteL2TP(): Promise<VyOSResponse> {
    return this.batchConfigure(GLOBAL_ITEM, [{ op: "delete_l2tp" }]);
  }
}

export const l2tpService = new L2TPService();
