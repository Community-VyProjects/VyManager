import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import {
  snmpCommunitySaveOps,
  snmpDeleteCommunityOps,
  snmpDeleteListenAddressOps,
  snmpDeleteOps,
  snmpDeleteScriptExtensionOps,
  snmpDeleteTrapTargetOps,
  snmpDeleteV3GroupOps,
  snmpDeleteV3Ops,
  snmpDeleteV3TrapTargetOps,
  snmpDeleteV3UserOps,
  snmpDeleteV3ViewOps,
  snmpGeneralSaveOps,
  snmpListenAddressSaveOps,
  snmpScriptExtensionSaveOps,
  snmpTrapTargetSaveOps,
  snmpV3GroupSaveOps,
  snmpV3TrapTargetSaveOps,
  snmpV3UserSaveOps,
  snmpV3ViewSaveOps,
  type SNMPGeneralSettings,
  type SNMPv3TrapTargetSettings,
  type SNMPv3UserSettings,
} from "./snmp-save-ops";

// ============================================================================
// Config types (mirror backend Pydantic models)
// ============================================================================

export interface SNMPListenAddress {
  address: string;
  port: string | null;
}

export interface SNMPCommunity {
  name: string;
  /** ro | rw; null when unset (the lab default ro). */
  authorization: string | null;
  clients: string[];
  networks: string[];
}

export interface SNMPScriptExtension {
  name: string;
  script: string | null;
}

export interface SNMPTrapTarget {
  address: string;
  /** `"***"` when a community is stored; the secret itself is never returned. */
  community: string | null;
  port: string | null;
}

/** An SNMPv3 `auth` or `privacy` block; each password is `"***"` when stored. */
export interface SNMPv3Credential {
  type: string | null;
  plaintext_password: string | null;
  encrypted_password: string | null;
}

export interface SNMPv3Group {
  name: string;
  mode: string | null;
  seclevel: string | null;
  view: string | null;
}

export interface SNMPv3User {
  name: string;
  group: string | null;
  mode: string | null;
  auth: SNMPv3Credential | null;
  privacy: SNMPv3Credential | null;
}

export interface SNMPv3ViewOid {
  oid: string;
  mask: string | null;
  exclude: string[];
}

export interface SNMPv3View {
  name: string;
  oids: SNMPv3ViewOid[];
}

export interface SNMPv3TrapTarget {
  address: string;
  user: string | null;
  type: string | null;
  protocol: string | null;
  port: string | null;
  auth: SNMPv3Credential | null;
  privacy: SNMPv3Credential | null;
}

export interface SNMPv3 {
  /** `service snmp v3` exists (a bare node counts). */
  configured: boolean;
  engineid: string | null;
  groups: SNMPv3Group[];
  users: SNMPv3User[];
  views: SNMPv3View[];
  trap_targets: SNMPv3TrapTarget[];
}

export interface SNMPConfig {
  /** `service snmp` exists (a bare node counts). */
  configured: boolean;
  contact: string | null;
  description: string | null;
  location: string | null;
  protocol: string | null;
  trap_source: string | null;
  vrf: string | null;
  smux_peers: string[];
  oid_enable: string[];
  listen_addresses: SNMPListenAddress[];
  communities: SNMPCommunity[];
  mib_interfaces: string[];
  mib_interface_max: string | null;
  script_extensions: SNMPScriptExtension[];
  trap_targets: SNMPTrapTarget[];
  v3: SNMPv3;
}

/** A type alias (not an interface) so it passes as ICU message values. */
export type NumericRange = {
  min: number;
  max: number;
};

interface Feature {
  supported: boolean;
  description: string;
}

export interface SNMPCapabilities {
  version: string;
  features: {
    snmp: Feature & { text_max_length: number };
    protocol: Feature & { values: string[]; default: string };
    oid_enable: Feature & { multi_value: boolean; values: string[] };
    smux_peer: Feature & { multi_value: boolean };
    listen_address: Feature & { default_port: string; port_range: NumericRange };
    community: Feature & {
      authorization_values: string[];
      default_authorization: string;
      name_max_length: number;
    };
    mib: Feature & { interface_prefixes: string[]; interface_max_range: NumericRange };
    script_extensions: Feature;
    trap_target: Feature & { default_port: string; port_range: NumericRange };
    v3: Feature & {
      auth_types: string[];
      default_auth_type: string;
      privacy_types: string[];
      default_privacy_type: string;
      mode_values: string[];
      default_mode: string;
      seclevel_values: string[];
      default_seclevel: string;
      trap_type_values: string[];
      default_trap_type: string;
      trap_protocol_values: string[];
      default_trap_protocol: string;
      default_trap_port: string;
      port_range: NumericRange;
      password_min_length: number;
    };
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

class SNMPService {
  async getCapabilities(): Promise<SNMPCapabilities> {
    return apiClient.get<SNMPCapabilities>("/vyos/snmp/capabilities");
  }

  async getConfig(refresh = false): Promise<SNMPConfig> {
    return apiClient.get<SNMPConfig>("/vyos/snmp/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/snmp/batch", { operations });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async saveGeneral(original: SNMPConfig, updated: SNMPGeneralSettings): Promise<VyOSResponse> {
    return this.batchConfigure(snmpGeneralSaveOps(original, updated));
  }

  /** `original` is null for a new listen address. */
  async saveListenAddress(original: SNMPListenAddress | null, updated: SNMPListenAddress): Promise<VyOSResponse> {
    return this.batchConfigure(snmpListenAddressSaveOps(original, updated));
  }

  async deleteListenAddress(address: string): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteListenAddressOps(address));
  }

  async saveCommunity(original: SNMPCommunity | null, updated: SNMPCommunity): Promise<VyOSResponse> {
    return this.batchConfigure(snmpCommunitySaveOps(original, updated));
  }

  async deleteCommunity(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteCommunityOps(name));
  }

  async saveTrapTarget(original: SNMPTrapTarget | null, updated: SNMPTrapTarget): Promise<VyOSResponse> {
    return this.batchConfigure(snmpTrapTargetSaveOps(original, updated));
  }

  async deleteTrapTarget(address: string): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteTrapTargetOps(address));
  }

  async saveScriptExtension(
    original: SNMPScriptExtension | null,
    updated: SNMPScriptExtension,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(snmpScriptExtensionSaveOps(original, updated));
  }

  /** `configured` is every stored extension (the last one goes with its section). */
  async deleteScriptExtension(name: string, configured: readonly SNMPScriptExtension[]): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteScriptExtensionOps(name, configured));
  }

  async saveV3User(original: SNMPv3User | null, updated: SNMPv3UserSettings): Promise<VyOSResponse> {
    return this.batchConfigure(snmpV3UserSaveOps(original, updated));
  }

  async deleteV3User(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteV3UserOps(name));
  }

  async saveV3Group(original: SNMPv3Group | null, updated: SNMPv3Group): Promise<VyOSResponse> {
    return this.batchConfigure(snmpV3GroupSaveOps(original, updated));
  }

  async deleteV3Group(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteV3GroupOps(name));
  }

  async saveV3View(original: SNMPv3View | null, updated: SNMPv3View): Promise<VyOSResponse> {
    return this.batchConfigure(snmpV3ViewSaveOps(original, updated));
  }

  async deleteV3View(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteV3ViewOps(name));
  }

  async saveV3TrapTarget(
    original: SNMPv3TrapTarget | null,
    updated: SNMPv3TrapTargetSettings,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(snmpV3TrapTargetSaveOps(original, updated));
  }

  async deleteV3TrapTarget(address: string): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteV3TrapTargetOps(address));
  }

  /** `delete service snmp v3`, bare node included. */
  async deleteV3(): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteV3Ops());
  }

  /** `delete service snmp`, bare node included. */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(snmpDeleteOps());
  }
}

export const snmpService = new SNMPService();
