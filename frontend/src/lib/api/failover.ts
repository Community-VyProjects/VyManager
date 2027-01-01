import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { createRouteOps, deleteRouteOps, updateRouteOps, type FailoverForm } from "./failover-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface FailoverCheckTarget {
  address: string;
  interface?: string | null;
  vrf?: string | null;
}

export interface FailoverCheck {
  policy?: string | null;
  port?: number | null;
  targets: FailoverCheckTarget[];
  timeout?: number | null;
  type?: string | null;
}

export interface FailoverNextHop {
  address: string;
  check: FailoverCheck;
  interface?: string | null;
  metric?: number | null;
  onlink: boolean;
}

export interface FailoverDhcpInterface {
  name: string;
  check: FailoverCheck;
  interface?: string | null;
  metric?: number | null;
  onlink: boolean;
}

export interface FailoverRoute {
  destination: string;
  next_hops: FailoverNextHop[];
  dhcp_interfaces: FailoverDhcpInterface[];
}

export interface FailoverConfig {
  routes: FailoverRoute[];
}

export interface FailoverFeatureFlag {
  supported: boolean;
}

export interface FailoverValuesFeature extends FailoverFeatureFlag {
  values: string[];
}

export type FailoverRangeKey = "check_port" | "check_timeout" | "metric";

export type FailoverRanges = Record<FailoverRangeKey, NumberRange>;

export interface FailoverCapabilities {
  version: string;
  /** What a check target's `vrf` takes beside a VRF name; empty on 1.4. */
  values: { target_vrf_keywords: string[] };
  ranges: FailoverRanges;
  features: {
    routes: FailoverFeatureFlag;
    next_hop: FailoverFeatureFlag;
    /** 1.5 only. */
    dhcp_interface: FailoverFeatureFlag;
    /** 1.5 only. */
    check_target_interface: FailoverFeatureFlag;
    /** 1.5 only. */
    check_target_vrf: FailoverFeatureFlag;
    check_policy: FailoverValuesFeature;
    check_type: FailoverValuesFeature;
    check_port: FailoverFeatureFlag;
    check_timeout: FailoverFeatureFlag;
    metric: FailoverFeatureFlag;
  };
  instance_name?: string;
  instance_id?: string;
}

export interface FailoverBatchOperation {
  op: string;
  value?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

/** Posts one non-empty batch for a route; a refused commit throws the device error. */
type FailoverBatchSender = (destination: string, operations: FailoverBatchOperation[]) => Promise<VyOSResponse>;

const sendGlobalBatch: FailoverBatchSender = async (destination, operations) => {
  const result = throwIfFailed(
    await apiClient.post<VyOSResponse>("/vyos/failover/batch", { destination, operations }),
  );
  // The commit landed; a failed cache refresh must not report it as failed.
  // The page reloads the config after every save anyway.
  await apiClient.post<VyOSResponse>("/vyos/config/refresh").catch(() => undefined);
  return result;
};

/**
 * The saves alone. A service with its own sender (a VRF) is handed out as
 * this type: its two reads are the global routes.
 */
export type FailoverWriteService = Omit<FailoverService, "getConfig" | "getCapabilities">;

export class FailoverService {
  /** ``send`` is the global batch route unless a VRF passes its own (vrfService.failover). */
  constructor(private readonly send: FailoverBatchSender = sendGlobalBatch) {}

  async getCapabilities(): Promise<FailoverCapabilities> {
    return apiClient.get<FailoverCapabilities>("/vyos/failover/capabilities");
  }

  async getConfig(refresh = false): Promise<FailoverConfig> {
    return apiClient.get<FailoverConfig>("/vyos/failover/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch for a route; a rejected commit throws its error as an
   * ApiError. An empty op list has nothing to send, so no POST is made.
   */
  async batchConfigure(destination: string, operations: FailoverBatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    return this.send(destination, operations);
  }

  /** Create a route from the form in one batch. */
  async createRoute(form: FailoverForm, caps: FailoverCapabilities | null): Promise<VyOSResponse> {
    return this.batchConfigure(form.destination.trim(), createRouteOps(form, caps));
  }

  /** Edit a route: only the leaves the form changed are sent. */
  async updateRoute(
    original: FailoverRoute,
    form: FailoverForm,
    caps: FailoverCapabilities | null
  ): Promise<VyOSResponse> {
    return this.batchConfigure(original.destination, updateRouteOps(original, form, caps));
  }

  async deleteRoute(destination: string): Promise<VyOSResponse> {
    return this.batchConfigure(destination, deleteRouteOps());
  }
}

export const failoverService = new FailoverService();
