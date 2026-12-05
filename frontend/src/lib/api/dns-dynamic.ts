import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import {
  dnsDynamicDeleteEntryOps,
  dnsDynamicDeleteOps,
  dnsDynamicEntrySaveOps,
  dnsDynamicGlobalSaveOps,
} from "./dns-dynamic-save-ops";

export interface DynamicAddressConfig {
  interface: string | null;
  /** `address web` exists (a bare node counts: ddclient's default lookup). */
  web: boolean;
  web_url: string | null;
  web_skip: string | null;
}

export interface DynamicNameEntry {
  name: string;
  protocol: string | null;
  server: string | null;
  username: string | null;
  /** `"***"` when a password is stored; the secret itself is never returned. */
  password: string | null;
  /** `host-name` (multi). */
  hostnames: string[];
  ip_version: string | null;
  address: DynamicAddressConfig;
  description: string | null;
  ttl: number | null;
  key: string | null;
  expiry_time: number | null;
  wait_time: number | null;
  zone: string | null;
}

export interface DynamicDnsHostStatus {
  host: string;
  ipv4?: string | null;
  ipv6?: string | null;
  status_ipv4?: string | null;
  status_ipv6?: string | null;
}

export interface DynamicDnsStatus {
  available: boolean;
  hosts: DynamicDnsHostStatus[];
}

/** What the global settings modal saves. */
export interface DNSDynamicGlobalSettings {
  interval: number | null;
  vrf: string | null;
}

export interface DNSDynamicConfig extends DNSDynamicGlobalSettings {
  /** `service dns dynamic` exists (a bare node counts). */
  configured: boolean;
  /** Sorted by name. */
  entries: DynamicNameEntry[];
}

/** A type alias (not an interface) so it passes as ICU message values. */
export type NumericRange = {
  min: number;
  max: number;
};

export interface DNSDynamicCapabilities {
  version: string;
  /** The lab `numeric --range` bounds. */
  ranges: {
    interval: NumericRange & { default: number };
    ttl: NumericRange;
    expiry_time: NumericRange;
    wait_time: NumericRange;
  };
  /** The lab `allowed:` values for this version. */
  values: {
    protocols: string[];
    ip_versions: string[];
    password_max_length: number;
  };
}

export interface BatchOperation {
  op: string;
  value?: string | null;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class DNSDynamicService {
  async getCapabilities(): Promise<DNSDynamicCapabilities> {
    return apiClient.get<DNSDynamicCapabilities>("/vyos/dns-dynamic/capabilities");
  }

  async getConfig(refresh = false): Promise<DNSDynamicConfig> {
    return apiClient.get<DNSDynamicConfig>("/vyos/dns-dynamic/config", {
      refresh: refresh.toString(),
    });
  }

  async getStatus(): Promise<DynamicDnsStatus> {
    return apiClient.get<DynamicDnsStatus>("/vyos/dns-dynamic/status");
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/dns-dynamic/batch", { operations });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async saveGlobal(original: DNSDynamicConfig, updated: DNSDynamicGlobalSettings): Promise<VyOSResponse> {
    return this.batchConfigure(dnsDynamicGlobalSaveOps(original, updated));
  }

  /** `original` is null for a new entry. */
  async saveEntry(original: DynamicNameEntry | null, updated: DynamicNameEntry): Promise<VyOSResponse> {
    return this.batchConfigure(dnsDynamicEntrySaveOps(original, updated));
  }

  async deleteEntry(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(dnsDynamicDeleteEntryOps(name));
  }

  /** `delete service dns dynamic`. */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(dnsDynamicDeleteOps());
  }
}

export const dnsDynamicService = new DNSDynamicService();
