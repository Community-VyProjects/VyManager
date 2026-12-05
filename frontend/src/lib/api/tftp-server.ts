import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import {
  tftpDeleteListenOps,
  tftpDeleteOps,
  tftpGeneralOps,
  tftpListenOps,
  tftpSetupOps,
  type TFTPServerGeneral,
} from "./tftp-server-save-ops";

// ============================================================================
// Config types (mirror backend Pydantic models)
// ============================================================================

export interface TFTPServerListenAddress {
  address: string;
  vrf: string | null;
}

export interface TFTPServerConfig {
  /** `service tftp-server` exists on the device. */
  configured: boolean;
  directory: string | null;
  allow_upload: boolean;
  port: string | null;
  listen_addresses: TFTPServerListenAddress[];
}

export interface TFTPServerCapabilities {
  version: string;
  features: {
    tftp_server: { supported: boolean; description: string };
    directory: { supported: boolean; description: string };
    allow_upload: { supported: boolean; description: string };
    port: { supported: boolean; description: string; default: string; min: number; max: number };
    listen_address: { supported: boolean; description: string };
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

// ============================================================================
// Service
// ============================================================================

class TFTPServerService {
  async getCapabilities(): Promise<TFTPServerCapabilities> {
    return apiClient.get<TFTPServerCapabilities>("/vyos/tftp-server/capabilities");
  }

  async getConfig(refresh = false): Promise<TFTPServerConfig> {
    return apiClient.get<TFTPServerConfig>("/vyos/tftp-server/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/tftp-server/batch", {
      operations,
    });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  /** The first commit: the settings and one listen address together (see save-ops). */
  async setup(general: TFTPServerGeneral, listen: TFTPServerListenAddress): Promise<VyOSResponse> {
    return this.batchConfigure(tftpSetupOps(general, listen));
  }

  async updateGeneral(original: TFTPServerConfig, updated: TFTPServerGeneral): Promise<VyOSResponse> {
    return this.batchConfigure(tftpGeneralOps(original, updated));
  }

  async saveListenAddress(
    original: TFTPServerListenAddress | null,
    updated: TFTPServerListenAddress,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(tftpListenOps(original, updated));
  }

  async deleteListenAddress(address: string): Promise<VyOSResponse> {
    return this.batchConfigure(tftpDeleteListenOps(address));
  }

  /** `delete service tftp-server`: settings and every listen address. */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(tftpDeleteOps());
  }
}

export const tftpServerService = new TFTPServerService();
