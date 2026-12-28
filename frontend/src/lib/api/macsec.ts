import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { macsecDeleteOps, macsecSaveOps, type MacsecDraft } from "./macsec-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface MacsecMkaConfig {
  /** `***` when set: the config response never returns key material. */
  cak: string | null;
  ckn: string | null;
  priority: string | null;
}

export interface MacsecStaticPeer {
  name: string;
  /** `***` when set. */
  key: string | null;
  mac: string | null;
  disable: boolean;
}

export interface MacsecStaticConfig {
  /** `***` when set. */
  key: string | null;
  peers: MacsecStaticPeer[];
}

export interface MacsecSecurityConfig {
  cipher: string | null;
  encrypt: boolean;
  replay_window: string | null;
  /** Null when the `mka` node is absent; an object (maybe all null) when present. */
  mka: MacsecMkaConfig | null;
  /** Null when the `static` node is absent. */
  static: MacsecStaticConfig | null;
}

export interface MacsecIpSettings {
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

export interface MacsecIpv6Settings {
  accept_dad: string | null;
  address_autoconf: boolean;
  address_eui64: string[];
  address_no_default_link_local: boolean;
  address_interface_identifier: string | null;
  adjust_mss: string | null;
  base_reachable_time: string | null;
  disable_forwarding: boolean;
  dup_addr_detect_transmits: string | null;
  source_validation: string | null;
}

export interface MacsecDhcpOptions {
  client_id: string | null;
  default_route_distance: string | null;
  host_name: string | null;
  mtu: boolean;
  no_default_route: boolean;
  reject: string[];
  user_class: string | null;
  vendor_class_id: string | null;
}

export interface MacsecDhcpv6PdInterface {
  address: string | null;
  sla_id: string | null;
}

export interface MacsecDhcpv6Pd {
  length: string | null;
  interfaces: Record<string, MacsecDhcpv6PdInterface>;
}

export interface MacsecDhcpv6Options {
  duid: string | null;
  no_release: boolean;
  no_request_dns: boolean;
  no_request_domain_name: boolean;
  parameters_only: boolean;
  rapid_commit: boolean;
  temporary: boolean;
  pd: Record<string, MacsecDhcpv6Pd>;
}

export interface MacsecInterface {
  name: string;
  type: string;
  addresses: string[];
  description: string | null;
  disabled: boolean;
  mtu: string | null;
  source_interface: string | null;
  vrf: string | null;
  security: MacsecSecurityConfig | null;
  ip: MacsecIpSettings | null;
  ipv6: MacsecIpv6Settings | null;
  /** Null when the `dhcp-options` node is absent. */
  dhcp_options: MacsecDhcpOptions | null;
  /** Null when the `dhcpv6-options` node is absent. */
  dhcpv6_options: MacsecDhcpv6Options | null;
  mirror_ingress: string | null;
  mirror_egress: string | null;
  /** True when the `mirror` node exists, even with no leaf under it. */
  mirror_configured: boolean;
  redirect: string | null;
}

export interface MacsecConfigResponse {
  interfaces: MacsecInterface[];
  total: number;
}

/** Numeric leaves whose bounds the backend serves. */
export type MacsecRangeKey =
  | "mtu"
  | "replay_window"
  | "mka_priority"
  | "adjust_mss"
  | "arp_cache_timeout"
  | "base_reachable_time"
  | "dup_addr_detect_transmits"
  | "dhcp_default_route_distance"
  | "pd_id"
  | "pd_length"
  | "pd_interface_address"
  | "pd_sla_id";

export type MacsecRanges = Record<MacsecRangeKey, NumberRange>;

export interface MacsecCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  values: {
    cipher: string[];
    source_validation: string[];
    ipv6_accept_dad: string[];
    /** `ip adjust-mss` / `ipv6 adjust-mss` keywords beside a number. */
    adjust_mss_keywords: string[];
  };
  ranges: MacsecRanges;
  /** Lab `node.def` defaults: the value the device uses while the leaf is unset. */
  defaults: {
    mtu: string;
    mka_priority: string;
  };
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface MacsecBatchOperation {
  op: string;
  value?: string;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class MacsecService {
  async getCapabilities(): Promise<MacsecCapabilities> {
    return apiClient.get<MacsecCapabilities>("/vyos/macsec/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<MacsecConfigResponse> {
    return apiClient.get<MacsecConfigResponse>("/vyos/macsec/config", {
      refresh: refresh.toString(),
    });
  }

  async refreshConfig(): Promise<VyOSResponse> {
    return apiClient.post("/vyos/config/refresh");
  }

  /**
   * Commit one batch; a rejected commit throws `rejectedCommit`, whose detail is the device's text. An
   * empty op list has nothing to send, so no POST is made.
   */
  async batchConfigure(
    interfaceName: string,
    operations: MacsecBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/macsec/batch", {
      interface: interfaceName,
      operations,
    });
    throwIfFailed(result);
    // The commit landed; a failed cache refresh must not report it as failed.
    // The page reloads the config after every save anyway.
    try {
      await this.refreshConfig();
    } catch {
      // ignored on purpose
    }
    return result;
  }

  /** Create an interface from the draft in one batch. */
  async createInterface(draft: MacsecDraft, caps: MacsecCapabilities | null): Promise<VyOSResponse> {
    return this.batchConfigure(draft.name.trim(), macsecSaveOps(null, draft, caps));
  }

  /** Edit an interface: only the leaves the draft changed are sent. */
  async updateInterface(
    original: MacsecInterface,
    draft: MacsecDraft,
    caps: MacsecCapabilities | null
  ): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, macsecSaveOps(original, draft, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, macsecDeleteOps());
  }
}

export const macsecService = new MacsecService();
