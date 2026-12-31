import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { tunnelCreateOps, tunnelDeleteOps, tunnelUpdateOps, type TunnelForm } from "./tunnel-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface TunnelInterface {
  name: string;
  type: string;
  encapsulation: string | null;
  remote: string | null;
  source_address: string | null;
  source_interface: string | null;
  addresses: string[];
  description: string | null;
  mtu: string | null;
  disable: boolean;
  disable_link_detect: boolean;
  enable_multicast: boolean;
  vrf: string | null;
  sixrd_prefix: string | null;
  sixrd_relay_prefix: string | null;
  redirect: string | null;
  // Mirror
  /** True when the `mirror` node exists, even with no leaf under it. */
  mirror_configured: boolean;
  mirror_ingress: string | null;
  mirror_egress: string | null;
  // IP settings
  ip_adjust_mss: string | null;
  ip_arp_cache_timeout: string | null;
  ip_disable_arp_filter: boolean;
  ip_disable_forwarding: boolean;
  ip_enable_arp_accept: boolean;
  ip_enable_arp_announce: boolean;
  ip_enable_arp_ignore: boolean;
  ip_enable_directed_broadcast: boolean;
  ip_enable_proxy_arp: boolean;
  ip_proxy_arp_pvlan: boolean;
  ip_source_validation: string | null;
  // IPv6 settings
  ipv6_accept_dad: string | null;
  ipv6_address_autoconf: boolean;
  ipv6_address_eui64: string[];
  ipv6_address_no_default_link_local: boolean;
  ipv6_adjust_mss: string | null;
  ipv6_base_reachable_time: string | null;
  ipv6_disable_forwarding: boolean;
  ipv6_dup_addr_detect_transmits: string | null;
  ipv6_source_validation: string | null;
  // Tunnel parameters
  parameters_erspan_direction: string | null;
  parameters_erspan_hw_id: string | null;
  parameters_erspan_index: string | null;
  parameters_erspan_version: string | null;
  parameters_ip_ignore_df: boolean;
  parameters_ip_key: string | null;
  parameters_ip_no_pmtu_discovery: boolean;
  parameters_ip_tos: string | null;
  parameters_ip_ttl: string | null;
  parameters_ipv6_encaplimit: string | null;
  parameters_ipv6_flowlabel: string | null;
  parameters_ipv6_hoplimit: string | null;
  parameters_ipv6_tclass: string | null;
}

export interface TunnelConfigResponse {
  interfaces: TunnelInterface[];
  total: number;
}

/** The numeric leaves whose bounds the capabilities serve. */
export type TunnelRangeKey =
  | "mtu"
  | "parameters_ip_tos"
  | "parameters_ip_ttl"
  | "parameters_ip_key"
  | "parameters_ipv6_encaplimit"
  | "parameters_ipv6_hoplimit"
  | "parameters_erspan_index"
  | "parameters_erspan_hw_id"
  | "adjust_mss"
  | "arp_cache_timeout"
  | "base_reachable_time"
  | "dup_addr_detect_transmits";

export type TunnelRanges = Record<TunnelRangeKey, NumberRange>;

export interface TunnelCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  /** The values each enumerated leaf takes on this device. */
  values: {
    encapsulation: string[];
    source_validation: string[];
    ipv6_accept_dad: string[];
    erspan_direction: string[];
    erspan_version: string[];
    adjust_mss_keywords: string[];
    encaplimit_keywords: string[];
    flowlabel_keywords: string[];
  };
  /** The value the device uses while a leaf is unset. */
  defaults: {
    mtu: string;
    parameters_erspan_version: string;
    parameters_ip_ttl: string;
    parameters_ipv6_encaplimit: string;
    parameters_ipv6_hoplimit: string;
  };
  ranges: TunnelRanges;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface TunnelBatchOperation {
  op: string;
  value?: string;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class TunnelService {
  async getCapabilities(): Promise<TunnelCapabilities> {
    return apiClient.get<TunnelCapabilities>("/vyos/tunnel/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<TunnelConfigResponse> {
    return apiClient.get<TunnelConfigResponse>("/vyos/tunnel/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a rejected commit throws `rejectedCommit`, whose detail is the device's text. An
   * empty op list has nothing to send, so no POST is made. The page reloads
   * the config after every save.
   */
  async batchConfigure(
    interfaceName: string,
    operations: TunnelBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/tunnel/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  /** Create a tunnel from the form in one batch (encapsulation, source and remote included). */
  async createInterface(form: TunnelForm): Promise<VyOSResponse> {
    return this.batchConfigure(form.name.trim(), tunnelCreateOps(form));
  }

  /** Edit a tunnel: only the leaves the form changed are sent. */
  async updateInterface(original: TunnelInterface, form: TunnelForm): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, tunnelUpdateOps(original, form));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, tunnelDeleteOps());
  }
}

export const tunnelService = new TunnelService();
