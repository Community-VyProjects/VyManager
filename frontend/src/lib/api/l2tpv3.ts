import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { l2tpv3CreateOps, l2tpv3DeleteOps, l2tpv3UpdateOps, type L2TPv3Form } from "./l2tpv3-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface L2TPv3Interface {
  name: string;
  type: string;
  addresses: string[];
  description: string | null;
  vrf: string | null;
  mtu: string | null;
  disable: boolean;
  // L2TPv3-specific tunnel settings
  remote: string | null;
  source_address: string | null;
  tunnel_id: string | null;
  peer_tunnel_id: string | null;
  session_id: string | null;
  peer_session_id: string | null;
  encapsulation: string | null;
  destination_port: string | null;
  source_port: string | null;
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
  ipv6_address_interface_identifier: string | null;
  ipv6_address_no_default_link_local: boolean;
  ipv6_adjust_mss: string | null;
  ipv6_base_reachable_time: string | null;
  ipv6_disable_forwarding: boolean;
  ipv6_dup_addr_detect_transmits: string | null;
  ipv6_source_validation: string | null;
  // Mirror
  mirror_ingress: string | null;
  mirror_egress: string | null;
}

export interface L2TPv3ConfigResponse {
  interfaces: L2TPv3Interface[];
  total: number;
  by_type: Record<string, number>;
  by_vrf: Record<string, number>;
}

/** The numeric leaves whose bounds the capabilities serve. */
export type L2TPv3RangeKey =
  | "mtu"
  | "tunnel_id"
  | "peer_tunnel_id"
  | "session_id"
  | "peer_session_id"
  | "destination_port"
  | "source_port"
  | "adjust_mss"
  | "arp_cache_timeout"
  | "base_reachable_time"
  | "dup_addr_detect_transmits";

export type L2TPv3Ranges = Record<L2TPv3RangeKey, NumberRange>;

export interface L2TPv3Capabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  /** The values each enumerated leaf takes on this device. */
  values: {
    encapsulation: string[];
    source_validation: string[];
    ipv6_accept_dad: string[];
    adjust_mss_keywords: string[];
  };
  /** The value the device uses while the leaf is unset. */
  defaults: {
    mtu: string;
    encapsulation: string;
    destination_port: string;
    source_port: string;
  };
  ranges: L2TPv3Ranges;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface L2TPv3BatchOperation {
  op: string;
  value?: string;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class L2TPv3Service {
  async getCapabilities(): Promise<L2TPv3Capabilities> {
    return apiClient.get<L2TPv3Capabilities>("/vyos/l2tpv3/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<L2TPv3ConfigResponse> {
    return apiClient.get<L2TPv3ConfigResponse>("/vyos/l2tpv3/config", {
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
    operations: L2TPv3BatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/l2tpv3/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  /** Create an interface from the form in one batch. */
  async createInterface(form: L2TPv3Form, caps: L2TPv3Capabilities | null): Promise<VyOSResponse> {
    return this.batchConfigure(form.name.trim(), l2tpv3CreateOps(form, caps));
  }

  /** Edit an interface: only the leaves the form changed are sent. */
  async updateInterface(
    original: L2TPv3Interface,
    form: L2TPv3Form,
    caps: L2TPv3Capabilities | null
  ): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, l2tpv3UpdateOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, l2tpv3DeleteOps());
  }
}

export const l2tpv3Service = new L2TPv3Service();
