/**
 * WWAN (cellular modem) interface API service: capabilities, config and the
 * batch write. The interface has ethernet's shared interface-level leaves
 * without `mac`, and the builder takes the ethernet op names for them; it has
 * no VLAN levels. Every save goes through `batchConfigure`, which posts
 * nothing for an empty diff and throws a rejected commit's error.
 */

import { apiClient } from "./client";
import { rejectedCommit } from "./ethernet";
import { wireOperations } from "./ethernet-save-ops";
import { wwanDeleteOps, wwanSaveOps, type WwanForm } from "./wwan-save-ops";
import type {
  EthernetOp,
  SubInterfaceConfig,
  SubLeafRangeKey,
  SubLeafValueLists,
  VyOSResponse,
} from "./types/ethernet";
import type { NumberRange } from "../validators/number-range";

// ============================================================================
// Config (GET /vyos/wwan/config)
// ============================================================================

export interface WwanAuthentication {
  username: string | null;
  /** `"***"` when the device holds a password; the value is never returned. */
  password: string | null;
}

export interface WwanInterface extends Omit<SubInterfaceConfig, "mac"> {
  name: string;
  type: string;
  apn: string | null;
  connect_on_demand: boolean;
  authentication: WwanAuthentication | null;
}

export interface WwanConfigResponse {
  interfaces: WwanInterface[];
  total: number;
}

// ============================================================================
// Capabilities (GET /vyos/wwan/capabilities)
// ============================================================================

/** Leaves and values only some VyOS versions have; every other leaf exists on both. */
export type WwanFeature =
  | "address_ipv6_network"
  | "dhcpv6_no_request_dns"
  | "dhcpv6_no_request_domain_name"
  | "ipv6_interface_identifier";

export interface WwanCapabilities {
  version: string;
  features: Record<WwanFeature, { supported: boolean; description: string }>;
  values: SubLeafValueLists;
  ranges: Record<SubLeafRangeKey, NumberRange>;
  /** The value the device uses while the leaf is unset. */
  defaults: { mtu: string; dhcpv6_pd_length: string };
  /** The longest value each leaf takes. */
  limits: { authentication_username: number; authentication_password: number };
}

// ============================================================================
// API Service
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true };

class WwanService {
  async getCapabilities(): Promise<WwanCapabilities> {
    return apiClient.get<WwanCapabilities>("/vyos/wwan/capabilities");
  }

  /** Every WWAN interface; `refresh` re-reads the device instead of the cached config. */
  async getConfig(refresh = false): Promise<WwanConfigResponse> {
    return apiClient.get<WwanConfigResponse>("/vyos/wwan/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch on `interfaceName`; each op's arguments are joined with
   * `:` as the router splits them. An empty list posts nothing. A rejected
   * commit (HTTP 200 with `success: false`) throws its error as an ApiError.
   */
  async batchConfigure(interfaceName: string, operations: EthernetOp[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/wwan/batch", {
      interface: interfaceName,
      operations: wireOperations(operations, ":"),
    });
    if (!result.success) throw rejectedCommit(result);
    return result;
  }

  /** Create (`original` null) or edit an interface: only the changed leaves are sent. */
  async saveInterface(
    original: WwanInterface | null,
    form: WwanForm,
    caps: WwanCapabilities | null,
  ): Promise<VyOSResponse> {
    const name = original ? original.name : form.name.trim();
    return this.batchConfigure(name, wwanSaveOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, wwanDeleteOps());
  }
}

export const wwanService = new WwanService();
