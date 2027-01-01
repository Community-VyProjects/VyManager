import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { sshOps, sshServiceOps } from "./ssh-save-ops";
import type { NumberRange } from "../validators/number-range";

// ============================================================================
// Config types (mirror backend Pydantic models)
// ============================================================================

export interface SSHAccessControl {
  allow_users: string[];
  allow_groups: string[];
  deny_users: string[];
  deny_groups: string[];
}

export interface SSHDynamicProtection {
  /** `dynamic-protection` exists (a bare node runs sshguard with its defaults). */
  enabled: boolean;
  allow_from: string[];
  block_time: string | null;
  detect_time: string | null;
  threshold: string | null;
}

export interface SSHFido {
  pin_required: boolean;
  touch_required: boolean;
}

export interface SSHRekey {
  data: string | null;
  time: string | null;
}

export interface SSHConfig {
  /** `service ssh` exists (a bare node runs sshd on port 22). */
  configured: boolean;
  ports: string[];
  listen_addresses: string[];
  vrfs: string[];
  disable_host_validation: boolean;
  disable_password_authentication: boolean;
  loglevel: string | null;
  client_keepalive_interval: string | null;
  /** Device order: sshd reads the algorithm lists in preference order. */
  ciphers: string[];
  macs: string[];
  key_exchanges: string[];
  hostkey_algorithms: string[];
  pubkey_accepted_algorithms: string[];
  trusted_user_ca: string | null;
  access_control: SSHAccessControl;
  dynamic_protection: SSHDynamicProtection;
  fido: SSHFido;
  rekey: SSHRekey;
}

export interface SSHCapabilities {
  version: string;
  features: {
    /** 1.5 `fido`. */
    fido: boolean;
    /** 1.5 `trusted-user-ca`. */
    trusted_user_ca: boolean;
  };
  values: {
    /** What the VRF leaf takes beside a VRF name. */
    vrf_keywords: string[];
    loglevels: string[];
    ciphers: string[];
    macs: string[];
    key_exchanges: string[];
    hostkey_algorithms: string[];
    pubkey_accepted_algorithms: string[];
  };
  ranges: Record<string, NumberRange>;
  /** Values sshd applies to an unset leaf. */
  defaults: Record<string, string>;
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

// ============================================================================
// Service
// ============================================================================

class SSHService {
  async getCapabilities(): Promise<SSHCapabilities> {
    return apiClient.get<SSHCapabilities>("/vyos/ssh/capabilities");
  }

  async getConfig(refresh = false): Promise<SSHConfig> {
    return apiClient.get<SSHConfig>("/vyos/ssh/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/ssh/batch", {
      operations,
    });
    return throwIfFailed(result);
  }

  /** Diff the whole config: each modal edits a copy, so untouched sections emit nothing. */
  async updateConfig(
    original: SSHConfig,
    next: SSHConfig,
    capabilities: SSHCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(sshOps(original, next, capabilities.features));
  }

  /** `set service ssh` (enable) or `delete service ssh` (stops sshd). */
  async setService(enable: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(sshServiceOps(enable));
  }
}

export const sshService = new SSHService();
