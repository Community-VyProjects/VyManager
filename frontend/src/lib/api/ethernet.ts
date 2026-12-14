/**
 * Ethernet interface API service: capabilities, config, transceiver
 * diagnostics and the batch write. Every save goes through `batchConfigure`,
 * which posts nothing for an empty diff and throws a rejected commit's error.
 */

import { apiClient } from "./client";
import type { ApiError } from "../types/api";
import { ethernetDeleteOps, ethernetSaveOps, wireOperations, type EthernetForm } from "./ethernet-save-ops";
import type {
  EthernetCapabilities,
  EthernetConfigResponse,
  EthernetInterface,
  EthernetOp,
  TransceiverStatus,
  VlanBatchService,
  VyOSResponse,
} from "./types/ethernet";

const NO_CHANGES: VyOSResponse = { success: true };

/**
 * The error a rejected commit (HTTP 200, `success: false`) throws: an ApiError
 * whose `details.detail` is the device's text, the field the network screens'
 * `caughtMessage` shows (an empty one falls back to their translated text).
 */
export function rejectedCommit(result: VyOSResponse): ApiError {
  const text = result.error || "";
  return { message: text, status: 200, details: { detail: text } };
}

class EthernetService implements VlanBatchService {
  async getCapabilities(): Promise<EthernetCapabilities> {
    return apiClient.get<EthernetCapabilities>("/vyos/ethernet/capabilities");
  }

  /** Every ethernet interface; `refresh` re-reads the device instead of the cached config. */
  async getConfig(refresh = false): Promise<EthernetConfigResponse> {
    return apiClient.get<EthernetConfigResponse>("/vyos/ethernet/config", {
      refresh: refresh.toString(),
    });
  }

  async getTransceiver(interfaceName: string): Promise<TransceiverStatus> {
    return apiClient.get<TransceiverStatus>(
      `/vyos/ethernet/${encodeURIComponent(interfaceName)}/transceiver`,
    );
  }

  /**
   * Commit one batch on `interfaceName`; each op's arguments are joined with
   * `:` as the router splits them. An empty list posts nothing. A rejected
   * commit (HTTP 200 with `success: false`) throws its error as an ApiError.
   */
  async batchConfigure(interfaceName: string, operations: EthernetOp[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/ethernet/batch", {
      interface: interfaceName,
      operations: wireOperations(operations, ":"),
    });
    if (!result.success) throw rejectedCommit(result);
    return result;
  }

  /** Create (`original` null) or edit an interface: only the changed leaves are sent. */
  async saveInterface(original: EthernetInterface | null, form: EthernetForm): Promise<VyOSResponse> {
    const name = original ? original.name : form.name.trim();
    return this.batchConfigure(name, ethernetSaveOps(original, form));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, ethernetDeleteOps());
  }
}

export const ethernetService = new EthernetService();
