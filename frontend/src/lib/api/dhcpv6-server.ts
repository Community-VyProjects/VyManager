import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  addressRangeOps,
  deleteAddressRangeOps,
  deleteNetworkOps,
  deletePrefixDelegationOps,
  deleteStaticMappingOps,
  deleteSubnetOps,
  globalOps,
  networkCreateOps,
  networkDisableOps,
  networkOps,
  prefixDelegationOps,
  removeServerOps,
  serverDisableOps,
  staticMappingOps,
  subnetOps,
  type AddressRangeDraft,
  type GlobalDraft,
  type NetworkCreateDraft,
  type NetworkDraft,
  type PrefixDelegationDraft,
  type StaticMappingDraft,
  type SubnetDraft,
} from "./dhcpv6-server-save-ops";

/** Options of one scope (shared network, subnet, range, static mapping). */
export interface DHCPv6Options {
  name_servers: string[];
  domain_search: string[];
  info_refresh_time: number | null;
  capwap_controller: string | null;
  captive_portal: string | null;
  time_zone: string | null;
  nis_domain: string | null;
  nisplus_domain: string | null;
  nis_servers: string[];
  nisplus_servers: string[];
  sip_servers: string[];
  sntp_servers: string[];
  cisco_tftp_servers: string[];
}

/** A 1.5 named range, or a 1.4 `address-range` start or prefix entry. */
export interface DHCPv6AddressRange {
  /** The range name (1.5); `start_<ip>` / `prefix_<net>` on 1.4. */
  range_id: string;
  start: string | null;
  stop: string | null;
  prefix: string | null;
  /** 1.4 `address-range prefix <p> temporary`. */
  temporary: boolean;
  options: DHCPv6Options;
}

/** A 1.5 `prefix` entry, or a 1.4 `start` entry. */
export interface DHCPv6PrefixDelegation {
  prefix: string | null;
  delegated_length: number | null;
  prefix_length: number | null;
  excluded_prefix: string | null;
  excluded_prefix_length: number | null;
  start: string | null;
  stop: string | null;
}

export interface DHCPv6StaticMapping {
  name: string;
  disabled: boolean;
  /** 1.4 `identifier`, 1.5 `duid`. */
  duid: string | null;
  mac: string | null;
  /** At most one on 1.4. */
  ipv6_addresses: string[];
  /** At most one on 1.4. */
  ipv6_prefixes: string[];
  options: DHCPv6Options;
}

export interface DHCPv6Subnet {
  subnet: string;
  subnet_id: number | null;
  interface: string | null;
  lease_default: number | null;
  lease_minimum: number | null;
  lease_maximum: number | null;
  options: DHCPv6Options;
  address_ranges: DHCPv6AddressRange[];
  prefix_delegations: DHCPv6PrefixDelegation[];
  static_mappings: DHCPv6StaticMapping[];
}

export interface DHCPv6SharedNetwork {
  name: string;
  description: string | null;
  disabled: boolean;
  interface: string | null;
  options: DHCPv6Options;
  subnets: DHCPv6Subnet[];
}

export interface DHCPv6ServerConfig {
  /** `service dhcpv6-server` exists on the device. */
  configured: boolean;
  disabled: boolean;
  disable_route_autoinstall: boolean;
  preference: number | null;
  log_level: string | null;
  global_name_servers: string[];
  listen_interfaces: string[];
  shared_networks: DHCPv6SharedNetwork[];
  total_subnets: number;
  total_static_mappings: number;
}

/** The leaves only one version has. */
export type DHCPv6FeatureKey =
  | "listen_interface"
  | "log_level"
  | "disable_route_autoinstall"
  | "shared_network_interface"
  | "subnet_interface"
  | "subnet_id"
  | "address_ranges_named"
  | "address_ranges_classic"
  | "prefix_delegation_v15"
  | "prefix_delegation_v14"
  | "static_mapping_mac"
  | "static_mapping_multi_ipv6";

/** Option scopes; each lists the option leaves (CLI names) it has on this device. */
export type DHCPv6OptionScope = "shared_network" | "subnet" | "range" | "static_mapping";

export type DHCPv6RangeKey =
  | "preference"
  | "lease_time"
  | "info_refresh_time"
  | "subnet_id"
  | "pd_delegated_length"
  | "pd_prefix_length"
  | "pd_excluded_prefix_length"
  | "pd_start_prefix_length";

export interface DHCPv6ServerCapabilities {
  version: string;
  features: Record<DHCPv6FeatureKey, { supported: boolean; description: string }>;
  /** Option leaves (CLI names) per scope; an empty list means the scope has no options. */
  options: Record<DHCPv6OptionScope, string[]>;
  /** Option leaves that hold a list. */
  multi_options: string[];
  /** Lab `allowed:` values; empty for a leaf this version lacks. */
  values: { log_level: string[] };
  /** Lab numeric ranges; a version-only leaf is absent on the other version. */
  ranges: Partial<Record<DHCPv6RangeKey, NumberRange>>;
  /** Lab regexes (full match) for tag names this version checks. */
  patterns: { static_mapping_name: string };
  instance_name?: string | null;
  instance_id?: string | null;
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

class DHCPv6ServerService {
  async getCapabilities(): Promise<DHCPv6ServerCapabilities> {
    return apiClient.get<DHCPv6ServerCapabilities>("/vyos/dhcpv6-server/capabilities");
  }

  async getConfig(refresh = false): Promise<DHCPv6ServerConfig> {
    return apiClient.get<DHCPv6ServerConfig>("/vyos/dhcpv6-server/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/dhcpv6-server/batch", { operations });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async saveGlobal(
    original: DHCPv6ServerConfig,
    draft: GlobalDraft,
    capabilities: DHCPv6ServerCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(globalOps(original, draft, capabilities));
  }

  /** `set|delete service dhcpv6-server disable`. */
  async setServerDisabled(original: DHCPv6ServerConfig, disabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(serverDisableOps(original, disabled));
  }

  /** `delete service dhcpv6-server`. */
  async removeServer(): Promise<VyOSResponse> {
    return this.batchConfigure(removeServerOps());
  }

  async createNetwork(
    config: DHCPv6ServerConfig,
    draft: NetworkCreateDraft,
    capabilities: DHCPv6ServerCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(networkCreateOps(config, draft, capabilities));
  }

  async saveNetwork(
    original: DHCPv6SharedNetwork,
    draft: NetworkDraft,
    capabilities: DHCPv6ServerCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(networkOps(original, draft, capabilities));
  }

  async setNetworkDisabled(original: DHCPv6SharedNetwork, disabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(networkDisableOps(original, disabled));
  }

  async deleteNetwork(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteNetworkOps(name));
  }

  async saveSubnet(
    config: DHCPv6ServerConfig,
    network: string,
    original: DHCPv6Subnet | null,
    draft: SubnetDraft,
    capabilities: DHCPv6ServerCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(subnetOps(config, network, original, draft, capabilities));
  }

  async deleteSubnet(network: string, subnet: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteSubnetOps(network, subnet));
  }

  async saveAddressRange(
    network: string,
    original: DHCPv6AddressRange | null,
    draft: AddressRangeDraft,
    capabilities: DHCPv6ServerCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(addressRangeOps(network, original, draft, capabilities));
  }

  async deleteAddressRange(
    network: string,
    subnet: string,
    range: DHCPv6AddressRange,
    capabilities: DHCPv6ServerCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(deleteAddressRangeOps(network, subnet, range, capabilities));
  }

  async savePrefixDelegation(
    network: string,
    original: DHCPv6PrefixDelegation | null,
    draft: PrefixDelegationDraft,
    capabilities: DHCPv6ServerCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(prefixDelegationOps(network, original, draft, capabilities));
  }

  async deletePrefixDelegation(
    network: string,
    subnet: DHCPv6Subnet,
    entry: DHCPv6PrefixDelegation,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(deletePrefixDelegationOps(network, subnet, entry));
  }

  async saveStaticMapping(
    network: string,
    original: DHCPv6StaticMapping | null,
    draft: StaticMappingDraft,
    capabilities: DHCPv6ServerCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(staticMappingOps(network, original, draft, capabilities));
  }

  async deleteStaticMapping(network: string, subnet: string, mapping: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteStaticMappingOps(network, subnet, mapping));
  }
}

export const dhcpv6ServerService = new DHCPv6ServerService();
