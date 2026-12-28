import { throwIfFailed } from "@/lib/api-error";
import { apiClient } from "./client";
import { flag, leaf, requiredSecretLeaf, secretText, wholeLeaf } from "@/lib/save-ops";
import { firstRangeIssue, type FieldRangeIssue } from "@/lib/save-issue";
import { wholeText, type NumberRange } from "@/lib/validators/number-range";
import { PORT_RANGE } from "@/lib/validators/port-multi";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface SstpcAuthentication {
  username: string | null;
  password: string | null;
}

export interface SstpcSslConfig {
  ca_certificate: string | null;
}

export interface SstpcInterface {
  name: string;
  type: string;
  description: string | null;
  disabled: boolean;
  server: string | null;
  port: string | null;
  default_route_distance: string | null;
  no_default_route: boolean;
  no_peer_dns: boolean;
  mtu: string | null;
  vrf: string | null;
  authentication: SstpcAuthentication | null;
  ssl: SstpcSslConfig | null;
}

export interface SstpcConfigResponse {
  interfaces: SstpcInterface[];
  total: number;
}

export interface SstpcCapabilityFeature {
  supported: boolean;
  description: string;
}

export interface SstpcCapabilities {
  version: string;
  features: Record<string, SstpcCapabilityFeature>;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface SstpcBatchOperation {
  op: string;
  value?: string;
}

export interface SstpcCreateConfig {
  name: string;
  description?: string;
  disabled?: boolean;
  server?: string;
  port?: string;
  username?: string;
  password?: string;
  ssl_ca_certificate?: string;
  default_route_distance?: string;
  no_default_route?: boolean;
  no_peer_dns?: boolean;
  mtu?: string;
  vrf?: string;
}

// ============================================================================
// Numeric leaves
// ============================================================================

/** Lab `numeric` bounds, the same on 1.4 and 1.5. */
export const SSTPC_RANGES = {
  port: PORT_RANGE,
  default_route_distance: { min: 1, max: 255 },
  mtu: { min: 68, max: 1500 },
} as const satisfies Record<string, NumberRange>;

export type SstpcNumbers = Record<keyof typeof SSTPC_RANGES, string>;

/** The typed numbers as the save check reads them and the save sends them. */
export function sstpcNumbers(typed: SstpcNumbers): SstpcNumbers {
  return {
    port: wholeText(typed.port),
    default_route_distance: wholeText(typed.default_route_distance),
    mtu: wholeText(typed.mtu),
  };
}

export function sstpcRangeProblem(typed: SstpcNumbers): FieldRangeIssue<keyof typeof SSTPC_RANGES> | null {
  return firstRangeIssue(sstpcNumbers(typed), SSTPC_RANGES);
}

// ============================================================================
// Operation builder helpers
// ============================================================================

function buildInterfaceOps(config: SstpcCreateConfig): SstpcBatchOperation[] {
  const ops: SstpcBatchOperation[] = [];

  if (config.description) ops.push({ op: "set_interface_description", value: config.description });
  if (config.disabled) ops.push({ op: "set_interface_disable" });
  if (config.server) ops.push({ op: "set_server", value: config.server });
  if (config.port) ops.push({ op: "set_port", value: config.port });

  if (config.username) ops.push({ op: "set_authentication_username", value: config.username });
  requiredSecretLeaf(ops, "set_authentication_password", secretText(config.password));
  if (config.ssl_ca_certificate) ops.push({ op: "set_ssl_ca_certificate", value: config.ssl_ca_certificate });

  if (config.default_route_distance) ops.push({ op: "set_default_route_distance", value: config.default_route_distance });
  if (config.no_default_route) ops.push({ op: "set_no_default_route" });
  if (config.no_peer_dns) ops.push({ op: "set_no_peer_dns" });
  if (config.mtu) ops.push({ op: "set_mtu", value: config.mtu });
  if (config.vrf) ops.push({ op: "set_vrf", value: config.vrf });

  return ops;
}

// ============================================================================
// API Service
// ============================================================================

class SstpcService {
  async getCapabilities(): Promise<SstpcCapabilities> {
    return apiClient.get<SstpcCapabilities>("/vyos/sstpc/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<SstpcConfigResponse> {
    return apiClient.get<SstpcConfigResponse>("/vyos/sstpc/config", {
      refresh: refresh.toString(),
    });
  }

  /** Sends the ops in one commit. A refused commit throws its device error. */
  async batchConfigure(
    interfaceName: string,
    operations: SstpcBatchOperation[]
  ): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/sstpc/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  async createInterface(config: SstpcCreateConfig): Promise<VyOSResponse> {
    const ops = buildInterfaceOps(config);
    return this.batchConfigure(config.name, ops);
  }

  async updateInterface(
    name: string,
    current: SstpcInterface,
    updated: Partial<SstpcCreateConfig>
  ): Promise<VyOSResponse> {
    const ops: SstpcBatchOperation[] = [];

    // `updated` holds only the fields the form changed.
    const value = (setOp: string, deleteOp: string, before: string | null | undefined, after: string | undefined) => {
      if (after !== undefined) leaf(ops, setOp, deleteOp, before, after);
    };
    const number = (setOp: string, deleteOp: string, before: string | null, after: string | undefined) => {
      if (after !== undefined) wholeLeaf(ops, setOp, deleteOp, before, after);
    };
    const toggle = (setOp: string, deleteOp: string, before: boolean, after: boolean | undefined) => {
      if (after !== undefined) flag(ops, setOp, deleteOp, before, after);
    };

    value("set_interface_description", "delete_interface_description", current.description, updated.description);
    toggle("set_interface_disable", "delete_interface_disable", current.disabled, updated.disabled);
    value("set_server", "delete_server", current.server, updated.server);
    number("set_port", "delete_port", current.port, updated.port);
    value("set_authentication_username", "delete_authentication_username", current.authentication?.username, updated.username);
    // The form loads no password: typed text replaces the stored one, sent as typed.
    requiredSecretLeaf(ops, "set_authentication_password", secretText(updated.password));
    value("set_ssl_ca_certificate", "delete_ssl_ca_certificate", current.ssl?.ca_certificate, updated.ssl_ca_certificate);
    number("set_default_route_distance", "delete_default_route_distance",
      current.default_route_distance, updated.default_route_distance);
    toggle("set_no_default_route", "delete_no_default_route", current.no_default_route, updated.no_default_route);
    toggle("set_no_peer_dns", "delete_no_peer_dns", current.no_peer_dns, updated.no_peer_dns);
    number("set_mtu", "delete_mtu", current.mtu, updated.mtu);
    value("set_vrf", "delete_vrf", current.vrf, updated.vrf);

    if (ops.length === 0) {
      return { success: true };
    }

    return this.batchConfigure(name, ops);
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_interface" }]);
  }
}

export const sstpcService = new SstpcService();
