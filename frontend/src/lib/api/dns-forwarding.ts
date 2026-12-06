import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import {
  authDomainOps,
  deleteAuthDomainOps,
  deleteDomainOps,
  deleteNameServerOps,
  deleteZoneCacheOps,
  domainOps,
  nameServerOps,
  removeForwardingOps,
  settingsOps,
  zoneCacheOps,
  type AuthDomainDraft,
  type DomainDraft,
  type NameServerDraft,
  type SettingsDraft,
  type SettingsListKey,
  type ZoneCacheDraft,
} from "./dns-forwarding-save-ops";

export interface NameServerEntry {
  ip: string;
  port: number | null;
}

export interface DomainForwarder {
  domain: string;
  name_servers: NameServerEntry[];
  addnta: boolean;
  recursion_desired: boolean;
}

export interface ARecord {
  hostname: string;
  addresses: string[];
  ttl: number | null;
  disabled: boolean;
}

export interface AAAARecord {
  hostname: string;
  addresses: string[];
  ttl: number | null;
  disabled: boolean;
}

export interface CNAMERecord {
  hostname: string;
  target: string | null;
  ttl: number | null;
  disabled: boolean;
}

export interface MXServer {
  server: string;
  priority: number | null;
}

export interface MXRecord {
  hostname: string;
  servers: MXServer[];
  ttl: number | null;
  disabled: boolean;
}

export interface TXTRecord {
  hostname: string;
  values: string[];
  ttl: number | null;
  disabled: boolean;
}

export interface NSRecord {
  hostname: string;
  targets: string[];
  ttl: number | null;
  disabled: boolean;
}

export interface PTRRecord {
  hostname: string;
  target: string | null;
  ttl: number | null;
  disabled: boolean;
}

export interface NAPTRRule {
  rule: string;
  order: number | null;
  preference: number | null;
  lookup_a: boolean;
  lookup_srv: boolean;
  protocol_specific: boolean;
  resolve_uri: boolean;
  regexp: string | null;
  replacement: string | null;
  service: string | null;
}

export interface NAPTRRecord {
  hostname: string;
  rules: NAPTRRule[];
  ttl: number | null;
  disabled: boolean;
}

export interface SPFRecord {
  hostname: string;
  value: string | null;
  ttl: number | null;
  disabled: boolean;
}

export interface SRVEntry {
  entry: string;
  hostname: string | null;
  port: number | null;
  priority: number | null;
  weight: number | null;
}

export interface SRVRecord {
  hostname: string;
  entries: SRVEntry[];
  ttl: number | null;
  disabled: boolean;
}

export interface AuthDomainRecords {
  a: ARecord[];
  aaaa: AAAARecord[];
  cname: CNAMERecord[];
  mx: MXRecord[];
  txt: TXTRecord[];
  ns: NSRecord[];
  ptr: PTRRecord[];
  naptr: NAPTRRecord[];
  spf: SPFRecord[];
  srv: SRVRecord[];
}

export interface AuthoritativeDomain {
  domain: string;
  disabled: boolean;
  records: AuthDomainRecords;
}

export interface ZoneCacheOptions {
  dnssec: string | null;
  max_zone_size: number | null;
  refresh_interval: number | null;
  refresh_on_reload: boolean;
  retry_interval: number | null;
  timeout: number | null;
  zonemd: string | null;
}

export interface ZoneCache {
  zone: string;
  source_url: string | null;
  source_axfr: string | null;
  options: ZoneCacheOptions;
}

export interface ECSOptions {
  ecs_add_for: string[];
  ecs_ipv4_bits: number | null;
  edns_subnet_allow_list: string[];
}

export interface DNSForwardingConfig {
  /** `service dns forwarding` exists on the device. */
  configured: boolean;
  listen_addresses: string[];
  allow_from: string[];
  name_servers: NameServerEntry[];
  port: number | null;
  cache_size: number | null;
  dnssec: string | null;
  system: boolean;
  negative_ttl: number | null;
  timeout: number | null;
  dhcp_interfaces: string[];
  ignore_hosts_file: boolean;
  no_serve_rfc1918: boolean;
  source_addresses: string[];
  serve_stale_extension: number | null;
  dns64_prefix: string | null;
  exclude_throttle_addresses: string[];
  /** 1.5 only. */
  minimum_ttl_override: number | null;
  /** 1.5 only. */
  nothing_below_nxdomain: string | null;
  /** 1.5 only; values may carry a leading `!`. */
  recursion_exclude_addresses: string[];
  /** 1.5 only. */
  ttl_percent: number | null;
  domain_forwarders: DomainForwarder[];
  authoritative_domains: AuthoritativeDomain[];
  zone_caches: ZoneCache[];
  ecs_options: ECSOptions;
}

export type DNSForwardingFeatureKey =
  | "listen_address"
  | "allow_from"
  | "name_server"
  | "port"
  | "cache_size"
  | "dnssec"
  | "system"
  | "negative_ttl"
  | "timeout"
  | "dhcp"
  | "ignore_hosts_file"
  | "no_serve_rfc1918"
  | "source_address"
  | "serve_stale_extension"
  | "dns64_prefix"
  | "exclude_throttle_address"
  | "domain"
  | "authoritative_domain"
  | "auth_naptr"
  | "auth_spf"
  | "auth_srv"
  | "options_ecs"
  | "zone_cache"
  | "minimum_ttl_override"
  | "nothing_below_nxdomain"
  | "recursion_exclude_address"
  | "ttl_percent";

export type DNSForwardingRangeKey =
  | "port"
  | "cache_size"
  | "negative_ttl"
  | "timeout"
  | "serve_stale_extension"
  | "name_server_port"
  | "ecs_ipv4_bits"
  | "record_ttl"
  | "mx_priority"
  | "naptr_rule"
  | "naptr_order"
  | "naptr_preference"
  | "srv_entry"
  | "srv_port"
  | "srv_priority"
  | "srv_weight"
  | "minimum_ttl_override"
  | "ttl_percent"
  | "zone_cache_max_zone_size"
  | "zone_cache_refresh_interval"
  | "zone_cache_retry_interval"
  | "zone_cache_timeout";

export interface DNSForwardingRange {
  min: number;
  max: number;
}

export interface DNSForwardingCapabilities {
  version: string;
  features: Record<DNSForwardingFeatureKey, { supported: boolean; description: string }>;
  /** Lab `allowed:` values; empty for a leaf this version lacks. */
  values: {
    dnssec: string[];
    nothing_below_nxdomain: string[];
    zone_cache_dnssec: string[];
    zone_cache_zonemd: string[];
  };
  /** Lab numeric ranges; the 1.5-only leaves are absent on 1.4. */
  ranges: Partial<Record<DNSForwardingRangeKey, DNSForwardingRange>>;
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

class DNSForwardingService {
  async getCapabilities(): Promise<DNSForwardingCapabilities> {
    return apiClient.get<DNSForwardingCapabilities>("/vyos/dns-forwarding/capabilities");
  }

  async getConfig(refresh = false): Promise<DNSForwardingConfig> {
    return apiClient.get<DNSForwardingConfig>("/vyos/dns-forwarding/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/dns-forwarding/batch", {
      operations,
    });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async saveSettings(
    original: DNSForwardingConfig,
    draft: SettingsDraft,
    capabilities: DNSForwardingCapabilities,
    pending: Partial<Record<SettingsListKey, string>> = {},
  ): Promise<VyOSResponse> {
    return this.batchConfigure(settingsOps(original, draft, capabilities, pending));
  }

  async saveNameServer(original: NameServerEntry | null, draft: NameServerDraft): Promise<VyOSResponse> {
    return this.batchConfigure(nameServerOps(original, draft));
  }

  async deleteNameServer(config: DNSForwardingConfig, ip: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteNameServerOps(config, ip));
  }

  async saveDomain(original: DomainForwarder | null, draft: DomainDraft): Promise<VyOSResponse> {
    return this.batchConfigure(domainOps(original, draft));
  }

  async deleteDomain(config: DNSForwardingConfig, domain: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteDomainOps(config, domain));
  }

  async saveAuthDomain(original: AuthoritativeDomain | null, draft: AuthDomainDraft): Promise<VyOSResponse> {
    return this.batchConfigure(authDomainOps(original, draft));
  }

  async deleteAuthDomain(config: DNSForwardingConfig, domain: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteAuthDomainOps(config, domain));
  }

  async saveZoneCache(original: ZoneCache | null, draft: ZoneCacheDraft): Promise<VyOSResponse> {
    return this.batchConfigure(zoneCacheOps(original, draft));
  }

  async deleteZoneCache(config: DNSForwardingConfig, zone: string): Promise<VyOSResponse> {
    return this.batchConfigure(deleteZoneCacheOps(config, zone));
  }

  /** `delete service dns forwarding`. */
  async removeForwarding(): Promise<VyOSResponse> {
    return this.batchConfigure(removeForwardingOps());
  }
}

export const dnsForwardingService = new DNSForwardingService();
