import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import { dhcpRelayDeleteOps, dhcpRelayDisableOps, dhcpRelaySaveOps } from "./dhcp-relay-save-ops";

export interface DHCPRelayOptionValues {
  hop_count: number | null;
  max_size: number | null;
  relay_agents_packets: string | null;
}

export interface DHCPRelayOptions extends DHCPRelayOptionValues {
  /** `relay-options` exists (a bare node left after its last leaf counts). */
  configured: boolean;
}

/** What the modal saves. */
export interface DHCPRelaySettings {
  disabled: boolean;
  /** Broadcast `interface` (multi). */
  interfaces: string[];
  listen_interfaces: string[];
  upstream_interfaces: string[];
  servers: string[];
  relay_options: DHCPRelayOptionValues;
}

export interface DHCPRelayConfig extends DHCPRelaySettings {
  /** `service dhcp-relay` exists (a bare node counts). */
  configured: boolean;
  relay_options: DHCPRelayOptions;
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

/** A numeric leaf: the lab `numeric --range` bounds and the value the lab uses when unset. */
export interface DHCPRelayNumericFeature extends FeatureFlag {
  range: NumericRange;
  default: number;
}

export interface DHCPRelayCapabilities {
  version: string;
  features: {
    dhcp_relay: FeatureFlag;
    disable: FeatureFlag;
    interface: FeatureFlag;
    listen_interface: FeatureFlag;
    upstream_interface: FeatureFlag;
    server: FeatureFlag;
    hop_count: DHCPRelayNumericFeature;
    max_size: DHCPRelayNumericFeature;
    relay_agents_packets: FeatureFlag & { options: string[]; default: string };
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

class DHCPRelayService {
  async getCapabilities(): Promise<DHCPRelayCapabilities> {
    return apiClient.get<DHCPRelayCapabilities>("/vyos/dhcp-relay/capabilities");
  }

  async getConfig(refresh = false): Promise<DHCPRelayConfig> {
    return apiClient.get<DHCPRelayConfig>("/vyos/dhcp-relay/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/dhcp-relay/batch", { operations });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async updateConfig(original: DHCPRelayConfig, updated: DHCPRelaySettings): Promise<VyOSResponse> {
    return this.batchConfigure(dhcpRelaySaveOps(original, updated));
  }

  async setDisabled(disabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(dhcpRelayDisableOps(disabled));
  }

  /** `delete service dhcp-relay`. */
  async deleteRelay(): Promise<VyOSResponse> {
    return this.batchConfigure(dhcpRelayDeleteOps());
  }
}

export const dhcpRelayService = new DHCPRelayService();
