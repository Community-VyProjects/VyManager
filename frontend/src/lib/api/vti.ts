import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { vtiCreateOps, vtiDeleteOps, vtiUpdateOps, type VtiForm } from "./vti-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface VtiInterface {
  name: string;
  type: string;
  addresses: string[];
  description: string | null;
  mtu: string | null;
  disable: boolean;
  vrf: string | null;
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
}

export interface VtiConfigResponse {
  interfaces: VtiInterface[];
  total: number;
  by_type: Record<string, number>;
  by_vrf: Record<string, number>;
}

/** The numeric leaves whose bounds the capabilities serve. */
export type VtiRangeKey =
  | "mtu"
  | "adjust_mss"
  | "arp_cache_timeout"
  | "base_reachable_time"
  | "dup_addr_detect_transmits";

export type VtiRanges = Record<VtiRangeKey, NumberRange>;

export interface VtiCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  /** The values each enumerated leaf takes on this device. */
  values: {
    source_validation: string[];
    ipv6_accept_dad: string[];
    adjust_mss_keywords: string[];
  };
  /** The value the device uses while a leaf is unset. */
  defaults: {
    mtu: string;
  };
  ranges: VtiRanges;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface VtiBatchOperation {
  op: string;
  value?: string;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class VtiService {
  async getCapabilities(): Promise<VtiCapabilities> {
    return apiClient.get<VtiCapabilities>("/vyos/vti/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<VtiConfigResponse> {
    return apiClient.get<VtiConfigResponse>("/vyos/vti/config", {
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
    operations: VtiBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/vti/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  /** Create an interface from the form in one batch. */
  async createInterface(form: VtiForm): Promise<VyOSResponse> {
    return this.batchConfigure(form.name.trim(), vtiCreateOps(form));
  }

  /** Edit an interface: only the leaves the form changed are sent. */
  async updateInterface(original: VtiInterface, form: VtiForm): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, vtiUpdateOps(original, form));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, vtiDeleteOps());
  }
}

export const vtiService = new VtiService();
