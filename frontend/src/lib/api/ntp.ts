import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  ntpDeleteServerOps,
  ntpDeleteServiceOps,
  ntpServerOps,
  ntpSettingsOps,
  type NTPServerDraft,
  type NTPSettingsDraft,
} from "./ntp-save-ops";

export interface NTPServer {
  name: string;
  /** 1.5 `interleave`. */
  interleave: boolean;
  noselect: boolean;
  nts: boolean;
  pool: boolean;
  prefer: boolean;
  /** 1.5 `ptp`. */
  ptp: boolean;
}

export interface NTPTimestampInterface {
  interface: string;
  /** null when unset (the NIC default). */
  receive_filter: string | null;
}

export interface NTPConfig {
  /** `service ntp` exists (a bare node counts). */
  configured: boolean;
  allow_clients: string[];
  interface: string | null;
  leap_second: string | null;
  listen_addresses: string[];
  /** 1.5 `local-stratum`. */
  local_stratum: string | null;
  /** 1.5 `ptp` node present. */
  ptp: boolean;
  ptp_port: string | null;
  servers: NTPServer[];
  /** 1.5 `source-address`. */
  source_addresses: string[];
  /** 1.5 `source-interface`. */
  source_interface: string | null;
  /** 1.5 `timestamp` node present (a bare node stays after the last interface delete). */
  timestamp: boolean;
  timestamp_interfaces: NTPTimestampInterface[];
  vrf: string | null;
}

export interface NTPFeature {
  supported: boolean;
  description: string;
}

export interface NTPCapabilities {
  version: string;
  features: {
    ntp: NTPFeature;
    allow_client: NTPFeature & { multi_value: boolean };
    interface: NTPFeature & { multi_value: boolean };
    leap_second: NTPFeature & { values: string[]; default: string };
    listen_address: NTPFeature & { multi_value: boolean };
    local_stratum: NTPFeature;
    ptp: NTPFeature;
    server: NTPFeature;
    server_interleave: NTPFeature;
    server_ptp: NTPFeature;
    source_address: NTPFeature & { multi_value: boolean };
    source_interface: NTPFeature;
    vrf: NTPFeature;
    /** `values`: the receive-filter values. */
    timestamp: NTPFeature & { values: string[] };
  };
  values: {
    /** What `vrf` takes beside a VRF name. */
    vrf_keywords: string[];
    /** What `timestamp interface` takes beside an interface name; empty on 1.4. */
    timestamp_interface_keywords: string[];
  };
  /** Bounds of the numeric leaves this device has (none on 1.4). */
  ranges: { local_stratum?: NumberRange; ptp_port?: NumberRange };
}

export interface BatchOperation {
  op: string;
  value?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class NTPService {
  async getCapabilities(): Promise<NTPCapabilities> {
    return apiClient.get<NTPCapabilities>("/vyos/ntp/capabilities");
  }

  async getConfig(refresh = false): Promise<NTPConfig> {
    return apiClient.get<NTPConfig>("/vyos/ntp/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/ntp/batch", {
      operations,
    });
    return throwIfFailed(result);
  }

  async updateGlobalSettings(
    original: NTPConfig,
    draft: NTPSettingsDraft,
    capabilities: NTPCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(ntpSettingsOps(original, draft, capabilities));
  }

  async saveServer(
    original: NTPServer | null,
    draft: NTPServerDraft,
    capabilities: NTPCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(ntpServerOps(original, draft, capabilities.features));
  }

  async deleteServer(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(ntpDeleteServerOps(name));
  }

  /** `delete service ntp` (every leaf and the node). */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(ntpDeleteServiceOps());
  }
}

export const ntpService = new NTPService();
