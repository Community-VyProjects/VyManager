import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { geneveCreateOps, geneveDeleteOps, geneveUpdateOps, type GeneveForm } from "./geneve-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface GeneveInterface {
  name: string;
  type: string;
  addresses: string[];
  description: string | null;
  vrf: string | null;
  mtu: string | null;
  mac: string | null;
  disable: boolean;
  // GENEVE-specific
  remote: string | null;
  vni: string | null;
  port: string | null;
  // Parameters: IP
  parameters_ip_df: string | null;
  parameters_ip_tos: string | null;
  parameters_ip_ttl: string | null;
  parameters_ip_innerproto: boolean;
  // Parameters: IPv6
  parameters_ipv6_flowlabel: string | null;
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
  ipv6_adjust_mss: string | null;
  ipv6_base_reachable_time: string | null;
  ipv6_disable_forwarding: boolean;
  ipv6_dup_addr_detect_transmits: string | null;
  ipv6_source_validation: string | null;
  ipv6_address_autoconf: boolean;
  ipv6_address_eui64: string[];
  ipv6_address_no_default_link_local: boolean;
  ipv6_address_interface_identifier: string | null;
  // Mirror
  /** True when the `mirror` node exists, even with no leaf under it. */
  mirror_configured: boolean;
  mirror_ingress: string | null;
  mirror_egress: string | null;
  // Redirect
  redirect: string | null;
}

export interface GeneveConfigResponse {
  interfaces: GeneveInterface[];
  total: number;
  by_type: Record<string, number>;
  by_vrf: Record<string, number>;
}

/** The numeric leaves whose bounds the capabilities serve. */
export type GeneveRangeKey =
  | "mtu"
  | "vni"
  | "port"
  | "parameters_ip_tos"
  | "parameters_ip_ttl"
  | "adjust_mss"
  | "arp_cache_timeout"
  | "base_reachable_time"
  | "dup_addr_detect_transmits";

export type GeneveRanges = Record<GeneveRangeKey, NumberRange>;

export interface GeneveCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  /** The values each enumerated leaf takes on this device. */
  values: {
    source_validation: string[];
    parameters_ip_df: string[];
    ipv6_accept_dad: string[];
    adjust_mss_keywords: string[];
  };
  /** Lab `node.def` defaults: the value the device uses while the leaf is unset. */
  defaults: {
    port: string;
  };
  ranges: GeneveRanges;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface GeneveBatchOperation {
  op: string;
  value?: string;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class GeneveService {
  async getCapabilities(): Promise<GeneveCapabilities> {
    return apiClient.get<GeneveCapabilities>("/vyos/geneve/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<GeneveConfigResponse> {
    return apiClient.get<GeneveConfigResponse>("/vyos/geneve/config", {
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
    operations: GeneveBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/geneve/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  /** Create an interface from the form in one batch. */
  async createInterface(form: GeneveForm, caps: GeneveCapabilities | null): Promise<VyOSResponse> {
    return this.batchConfigure(form.name.trim(), geneveCreateOps(form, caps));
  }

  /** Edit an interface: only the leaves the form changed are sent. */
  async updateInterface(
    original: GeneveInterface,
    form: GeneveForm,
    caps: GeneveCapabilities | null
  ): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, geneveUpdateOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, geneveDeleteOps());
  }
}

export const geneveService = new GeneveService();
