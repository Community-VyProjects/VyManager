import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { pppoeCreateOps, pppoeDeleteOps, pppoeUpdateOps, type PppoeForm } from "./pppoe-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface PppoeAuthentication {
  username: string | null;
  /** `***` when a password is stored (never the stored value), null when none. */
  password: string | null;
}

export interface PppoeDhcpv6PdInterface {
  name: string;
  address: string | null;
  sla_id: string | null;
}

export interface PppoeDhcpv6PdInstance {
  instance: string;
  length: string | null;
  interfaces: PppoeDhcpv6PdInterface[];
}

export interface PppoeDhcpv6Options {
  duid: string | null;
  no_release: boolean;
  no_request_dns: boolean;
  no_request_domain_name: boolean;
  parameters_only: boolean;
  rapid_commit: boolean;
  temporary: boolean;
  pd: PppoeDhcpv6PdInstance[];
}

export interface PppoeIpConfig {
  /** A number, or the keyword `clamp-mss-to-pmtu`. */
  adjust_mss: string | null;
  disable_forwarding: boolean;
  source_validation: string | null;
}

export interface PppoeIpv6Config {
  /** A number, or the keyword `clamp-mss-to-pmtu`. */
  adjust_mss: string | null;
  disable_forwarding: boolean;
  address_autoconf: boolean;
  address_interface_identifier: string | null;
}

export interface PppoeInterface {
  name: string;
  type: string;
  description: string | null;
  disabled: boolean;
  access_concentrator: string | null;
  service_name: string | null;
  source_interface: string | null;
  vrf: string | null;
  redirect: string | null;
  connect_on_demand: boolean;
  default_route_distance: string | null;
  no_default_route: boolean;
  no_peer_dns: boolean;
  holdoff: string | null;
  idle_timeout: string | null;
  host_uniq: string | null;
  mtu: string | null;
  mru: string | null;
  local_address: string | null;
  remote_address: string | null;
  addresses: string[];
  authentication: PppoeAuthentication | null;
  dhcpv6_options: PppoeDhcpv6Options | null;
  ip: PppoeIpConfig | null;
  ipv6: PppoeIpv6Config | null;
  /** True when the device holds a `mirror` node, even a bare one. */
  mirror_configured: boolean;
  mirror_ingress: string | null;
  mirror_egress: string | null;
}

export interface PppoeConfigResponse {
  interfaces: PppoeInterface[];
  total: number;
}

/** Numeric leaves whose bounds the backend serves. */
export type PppoeRangeKey =
  | "mtu"
  | "mru"
  | "default_route_distance"
  | "holdoff"
  | "idle_timeout"
  | "adjust_mss"
  | "pd_id"
  | "pd_length"
  | "pd_interface_address"
  | "pd_sla_id";

export type PppoeRanges = Record<PppoeRangeKey, NumberRange>;

export interface PppoeCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  /** The values each enumerated leaf takes on this device. */
  values: {
    address: string[];
    source_validation: string[];
    /** `ip adjust-mss` / `ipv6 adjust-mss` keywords beside a number. */
    adjust_mss_keywords: string[];
  };
  ranges: PppoeRanges;
  /** The value the device uses while the leaf is unset. */
  defaults: {
    mtu: string;
    default_route_distance: string;
    dhcpv6_pd_length: string;
  };
  /** The longest value each leaf takes on this device, in characters. */
  limits: {
    authentication_username: number;
    authentication_password: number;
  };
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface PppoeBatchOperation {
  op: string;
  value?: string;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class PppoeService {
  async getCapabilities(): Promise<PppoeCapabilities> {
    return apiClient.get<PppoeCapabilities>("/vyos/pppoe/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<PppoeConfigResponse> {
    return apiClient.get<PppoeConfigResponse>("/vyos/pppoe/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a rejected commit throws `rejectedCommit`, whose detail is the device's text. An
   * empty op list has nothing to send, so no POST is made. The page reloads
   * the config after every save.
   */
  async batchConfigure(
    interfaceName: string,
    operations: PppoeBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/pppoe/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  /** Create an interface from the form in one batch. */
  async createInterface(form: PppoeForm, caps: PppoeCapabilities | null): Promise<VyOSResponse> {
    return this.batchConfigure(form.name.trim(), pppoeCreateOps(form, caps));
  }

  /** Edit an interface: only the leaves the form changed are sent. */
  async updateInterface(
    original: PppoeInterface,
    form: PppoeForm,
    caps: PppoeCapabilities | null
  ): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, pppoeUpdateOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, pppoeDeleteOps());
  }
}

export const pppoeService = new PppoeService();
