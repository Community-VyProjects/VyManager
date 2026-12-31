import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { dhcpv6RelayDeleteOps, dhcpv6RelayDisableOps, dhcpv6RelaySaveOps } from "./dhcpv6-relay-save-ops";
import type { NumberRange } from "../validators/number-range";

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

interface FeatureFlag {
  supported: boolean;
  description: string;
}

export type DHCPv6RelayRangeKey = "max_hop_count";

export type DHCPv6RelayRanges = Record<DHCPv6RelayRangeKey, NumberRange>;

export interface DHCPv6RelayCapabilities {
  version: string;
  ranges: DHCPv6RelayRanges;
  features: {
    dhcpv6_relay: FeatureFlag;
    disable: FeatureFlag;
    /** `default`: the value the lab uses when unset. */
    max_hop_count: FeatureFlag & { default: number };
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
    return throwIfFailed(result);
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
