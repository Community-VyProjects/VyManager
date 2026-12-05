import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import { dhcpv6RelayDeleteOps, dhcpv6RelayDisableOps, dhcpv6RelaySaveOps } from "./dhcpv6-relay-save-ops";

export interface DHCPv6ListenInterface {
  interface: string;
  /** One address per listen interface (a set replaces it). */
  address: string | null;
}

export interface DHCPv6UpstreamInterface {
  interface: string;
  addresses: string[];
}

/** What the modal saves. */
export interface DHCPv6RelaySettings {
  disabled: boolean;
  max_hop_count: number | null;
  use_interface_id_option: boolean;
  listen_interfaces: DHCPv6ListenInterface[];
  upstream_interfaces: DHCPv6UpstreamInterface[];
}

export interface DHCPv6RelayConfig extends DHCPv6RelaySettings {
  /** `service dhcpv6-relay` exists (a bare node counts). */
  configured: boolean;
}

/** A type alias (not an interface) so it passes as ICU message values. */
export type NumericRange = {
  min: number;
  max: number;
};

interface FeatureFlag {
  supported: boolean;
  description: string;
}

export interface DHCPv6RelayCapabilities {
  version: string;
  features: {
    dhcpv6_relay: FeatureFlag;
    disable: FeatureFlag;
    /** The lab `numeric --range` bounds and the value the lab uses when unset. */
    max_hop_count: FeatureFlag & { range: NumericRange; default: number };
    use_interface_id_option: FeatureFlag;
    listen_interface: FeatureFlag;
    listen_interface_address: FeatureFlag;
    upstream_interface: FeatureFlag;
    upstream_interface_address: FeatureFlag;
  };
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

const NO_CHANGES: VyOSResponse = { success: true };

class DHCPv6RelayService {
  async getCapabilities(): Promise<DHCPv6RelayCapabilities> {
    return apiClient.get<DHCPv6RelayCapabilities>("/vyos/dhcpv6-relay/capabilities");
  }

  async getConfig(refresh = false): Promise<DHCPv6RelayConfig> {
    return apiClient.get<DHCPv6RelayConfig>("/vyos/dhcpv6-relay/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/dhcpv6-relay/batch", { operations });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async updateConfig(original: DHCPv6RelayConfig, updated: DHCPv6RelaySettings): Promise<VyOSResponse> {
    return this.batchConfigure(dhcpv6RelaySaveOps(original, updated));
  }

  async setDisabled(disabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(dhcpv6RelayDisableOps(disabled));
  }

  /** `delete service dhcpv6-relay`. */
  async deleteRelay(): Promise<VyOSResponse> {
    return this.batchConfigure(dhcpv6RelayDeleteOps());
  }
}

export const dhcpv6RelayService = new DHCPv6RelayService();
