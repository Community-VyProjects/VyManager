/**
 * Load Balancing API Service
 * Covers HAProxy (reverse proxy) and WAN load balancing for VyOS
 */

import { throwIfFailed } from "@/lib/api-error";
import { op, text } from "@/lib/save-ops";
import { wholeText, type NumberRange } from "@/lib/validators/number-range";
import { apiClient } from "./client";
import {
  haproxyBackendSaveOps,
  haproxyGlobalsSaveOps,
  haproxyQuickSetupOps,
  haproxyRuleSaveOps,
  haproxyServiceSaveOps,
  type HaproxyBackendDraft,
  type HaproxyGlobalsDraft,
  type HaproxyQuickSetupDraft,
  type HaproxyRule,
  type HaproxyRuleDraft,
  type HaproxyRuleKind,
  type HaproxyServiceDraft,
} from "./load-balancing-save-ops";
import {
  wanGlobalsSaveOps,
  wanHealthSaveOps,
  wanRuleSaveOps,
  type WanGlobalsDraft,
  type WanHealthDraft,
  type WanRuleDraft,
} from "./load-balancing-wan-ops";

// ============================================================================
// Shared
// ============================================================================

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface BatchOperation {
  op: string;
  value?: string | null;
  /** Per-operation entity name override — takes precedence over the request-level item_name */
  item_name?: string | null;
}

// ============================================================================
// Capabilities
// ============================================================================

/** The numeric leaves whose bounds the capabilities serve. */
export type LBRangeKey =
  | "rp_max_connections"
  | "rp_timeout"
  | "rp_inspect_delay"
  | "rp_rule_id"
  | "rp_server_port"
  | "rp_expect_status"
  | "rp_service_port"
  | "wan_failure_count"
  | "wan_success_count"
  | "wan_test_id"
  | "wan_resp_time"
  | "wan_ttl_limit"
  | "wan_rule_id"
  | "wan_protocol"
  | "wan_weight"
  | "wan_burst"
  | "wan_rate";

/** Those of leaves 1.4 lacks; a device without the leaf serves no bounds for it. */
export type LBV15RangeKey = "rp_server_check_port" | "rp_timeout_tunnel";

export type LBRanges = Record<LBRangeKey, NumberRange> & Partial<Record<LBV15RangeKey, NumberRange>>;

/** The parts of the screens only some VyOS versions have, and the two sections themselves. */
export type LBFeatureKey =
  | "reverse_proxy"
  | "wan"
  | "http_compression"
  | "server_check_port"
  | "listen_address_accept_proxy"
  | "backend_rule_wildcard_domain"
  | "wan_rule_groups"
  | "global_timeout"
  | "service_timeout"
  | "http_server_close"
  | "backend_tunnel_timeout"
  | "wan_only_default_route";

/** The fixed value lists of the CLI, in its order. A list of a leaf the device lacks is empty. */
export type LBValueKey =
  | "proxy_modes"
  | "balance_algorithms"
  | "health_checks"
  | "http_check_methods"
  | "ssl_matches"
  | "log_facilities"
  | "log_levels"
  | "tls_versions"
  | "ssl_bind_ciphers"
  | "compression_algorithms"
  /** What a response header value may name after `%`. */
  | "log_format_variables"
  | "wan_test_types"
  | "wan_limit_periods"
  | "wan_limit_thresholds"
  /** What a rule's `inbound-interface` takes beside an interface name. */
  | "wan_inbound_interface_keywords"
  /** What a health check's next hop takes beside an address. */
  | "wan_nexthop_keywords"
  | "wan_protocols"
  | "wan_port_protocols";

/** The leaves whose default the capabilities serve: what the router applies while the leaf is unset. */
export type LBDefaultKey =
  | "rp_mode"
  | "rp_balance"
  | "rp_tls_version_min"
  | "rp_log_level"
  | "wan_failure_count"
  | "wan_success_count"
  | "wan_test_type"
  | "wan_resp_time"
  | "wan_ttl_limit"
  | "wan_weight"
  | "wan_burst"
  | "wan_rate"
  | "wan_limit_period"
  | "wan_limit_threshold"
  | "wan_protocol";

/** 1.4 has no global timeouts, so it serves no default for one. */
export type LBV15DefaultKey =
  | "rp_timeout_check"
  | "rp_timeout_client"
  | "rp_timeout_connect"
  | "rp_timeout_server"
  | "rp_timeout_tunnel";

export type LBDefaults = Record<LBDefaultKey, string> & Partial<Record<LBV15DefaultKey, string>>;

export interface LBCapabilities {
  version: string;
  rp_key: string;
  features: Record<LBFeatureKey, { supported: boolean; description: string }>;
  values: Record<LBValueKey, string[]>;
  defaults: LBDefaults;
  ranges: LBRanges;
}

/** Response header name to its value; null for a header stored without one. */
export type LBHeaders = Record<string, string | null>;

/** Syslog facility to the level it logs; a null level is unset. */
export type LBLogging = Record<string, { level: string | null }>;

// ============================================================================
// HAProxy — Backend types
// ============================================================================

export interface LBServer {
  name: string;
  address: string | null;
  port: string | null;
  backup: boolean;
  check: boolean;
  check_port: string | null;
  send_proxy: boolean;
  send_proxy_v2: boolean;
}

export interface LBBackendRule {
  rule_id: string;
  domain_name: string[];
  wildcard_domain: boolean;
  ssl: string | null;
  url_path: { begin: string[]; end: string[]; exact: string[] };
  set: { redirect_location: string | null; server: string | null };
}

export interface LBBackend {
  name: string;
  description: string | null;
  balance: string | null;
  mode: string | null;
  health_check: string | null;
  http_check: {
    method: string | null;
    uri: string | null;
    expect: { status: string | null; string: string | null };
  } | null;
  http_response_headers: LBHeaders;
  http_server_close: boolean;
  logging: LBLogging;
  ssl: { ca_certificate: string | null; no_verify: boolean } | null;
  timeout: { check: string | null; connect: string | null; server: string | null; tunnel: string | null };
  servers: LBServer[];
  rules: LBBackendRule[];
}

// ============================================================================
// HAProxy — Service types
// ============================================================================

export interface LBListenAddress {
  address: string;
  accept_proxy: boolean;
}

export interface LBServiceRule {
  rule_id: string;
  domain_name: string[];
  wildcard_domain: boolean;
  ssl: string | null;
  url_path: { begin: string[]; end: string[]; exact: string[] };
  set: { redirect_location: string | null; backend: string | null };
}

export interface LBService {
  name: string;
  description: string | null;
  mode: string | null;
  port: string | null;
  listen_addresses: LBListenAddress[];
  backends: string[];
  redirect_http_to_https: boolean;
  ssl: { certificates: string[] } | null;
  http_compression: { algorithm: string | null; mime_types: string[] } | null;
  http_response_headers: LBHeaders;
  logging: LBLogging;
  tcp_request: { inspect_delay: string | null } | null;
  timeout: { client: string | null };
  rules: LBServiceRule[];
}

// ============================================================================
// HAProxy — Reverse Proxy config
// ============================================================================

export interface LBReverseProxy {
  /** The section's node is on the router, with nothing under it too. */
  configured: boolean;
  global_parameters: {
    max_connections: string | null;
    ssl_bind_ciphers: string[];
    tls_version_min: string | null;
    logging: LBLogging;
  };
  timeout: {
    check: string | null;
    client: string | null;
    connect: string | null;
    server: string | null;
    tunnel: string | null;
  };
  vrf: string | null;
  backends: LBBackend[];
  services: LBService[];
}

// ============================================================================
// WAN types
// ============================================================================

export interface WANHealthTest {
  test_id: string;
  type: string | null;
  target: string | null;
  resp_time: string | null;
  ttl_limit: string | null;
  test_script: string | null;
}

export interface WANInterfaceHealth {
  interface: string;
  nexthop: string | null;
  failure_count: string | null;
  success_count: string | null;
  tests: WANHealthTest[];
}

export interface WANRuleInterface {
  interface: string;
  weight: string | null;
}

export interface WANRuleGroup {
  address_group: string | null;
  network_group: string | null;
  domain_group: string | null;
  port_group: string | null;
}

export interface WANRuleEndpoint {
  address: string | null;
  port: string | null;
  group: WANRuleGroup | null;
}

export interface WANRule {
  rule_id: string;
  description: string | null;
  inbound_interface: string | null;
  exclude: boolean;
  failover: boolean;
  per_packet_balancing: boolean;
  protocol: string | null;
  interfaces: WANRuleInterface[];
  limit: {
    burst: string | null;
    period: string | null;
    rate: string | null;
    threshold: string | null;
  } | null;
  source: WANRuleEndpoint | null;
  destination: WANRuleEndpoint | null;
}

export interface WANConfig {
  /** The section's node is on the router, with nothing under it too. */
  configured: boolean;
  disable_source_nat: boolean;
  enable_local_traffic: boolean;
  flush_connections: boolean;
  only_default_route: boolean;
  hook: string | null;
  sticky_connections: { inbound: boolean };
  interface_health: WANInterfaceHealth[];
  rules: WANRule[];
}

// ============================================================================
// Root config
// ============================================================================

export interface LBConfig {
  /** The static addresses of the router's own interfaces, which a service can listen on. */
  local_addresses: string[];
  reverse_proxy: LBReverseProxy;
  wan: WANConfig;
}

// ============================================================================
// Service
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true };

class LoadBalancingService {
  async getCapabilities(): Promise<LBCapabilities> {
    return apiClient.get<LBCapabilities>("/vyos/load-balancing/capabilities");
  }

  async getConfig(refresh = false): Promise<LBConfig> {
    return apiClient.get<LBConfig>("/vyos/load-balancing/config", {
      refresh: String(refresh),
    });
  }

  /** One commit. Global ops ignore itemName, and an op's own item_name wins over it. Throws ApiError on a rejected commit. */
  private async batchConfigure(itemName: string, operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/load-balancing/batch", { item_name: itemName, operations });
    return throwIfFailed(result);
  }

  // ---- HAProxy ----

  async deleteBackend(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [op("delete_rp_backend")]);
  }

  async deleteService(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [op("delete_rp_service")]);
  }

  /** `original` is null for a new backend. An edit sends only what it changed. */
  async saveBackend(original: LBBackend | null, draft: HaproxyBackendDraft, caps: LBCapabilities): Promise<VyOSResponse> {
    return this.batchConfigure(original?.name ?? text(draft.name), haproxyBackendSaveOps(original, draft, caps));
  }

  async saveService(original: LBService | null, draft: HaproxyServiceDraft, caps: LBCapabilities): Promise<VyOSResponse> {
    return this.batchConfigure(original?.name ?? text(draft.name), haproxyServiceSaveOps(original, draft, caps));
  }

  /** A backend and the service that routes to it, in one commit. */
  async quickSetup(draft: HaproxyQuickSetupDraft, caps: LBCapabilities): Promise<VyOSResponse> {
    return this.batchConfigure("", haproxyQuickSetupOps(draft, caps));
  }

  /** `owner` is the service or the backend the rule is in. */
  async saveProxyRule(
    kind: HaproxyRuleKind, owner: string, original: HaproxyRule | null, draft: HaproxyRuleDraft, caps: LBCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(owner, haproxyRuleSaveOps(kind, original, draft, caps));
  }

  async deleteProxyRule(kind: HaproxyRuleKind, owner: string, ruleId: string): Promise<VyOSResponse> {
    return this.batchConfigure(owner, [op(`delete_rp_${kind}_rule`, ruleId)]);
  }

  async saveProxyGlobals(proxy: LBReverseProxy, draft: HaproxyGlobalsDraft, caps: LBCapabilities): Promise<VyOSResponse> {
    return this.batchConfigure("", haproxyGlobalsSaveOps(proxy, draft, caps));
  }

  async deleteReverseProxy(): Promise<VyOSResponse> {
    return this.batchConfigure("", [op("delete_rp")]);
  }

  // ---- WAN ----

  /** `original` is null for a new health check. An edit sends only what it changed. */
  async saveInterfaceHealth(original: WANInterfaceHealth | null, draft: WanHealthDraft, caps: LBCapabilities): Promise<VyOSResponse> {
    return this.batchConfigure(original?.interface ?? text(draft.interface), wanHealthSaveOps(original, draft, caps));
  }

  async saveWANRule(original: WANRule | null, draft: WanRuleDraft, caps: LBCapabilities): Promise<VyOSResponse> {
    return this.batchConfigure(original?.rule_id ?? wholeText(draft.rule_id), wanRuleSaveOps(original, draft, caps));
  }

  async saveWANGlobals(wan: WANConfig, draft: WanGlobalsDraft, caps: LBCapabilities): Promise<VyOSResponse> {
    return this.batchConfigure("", wanGlobalsSaveOps(wan, draft, caps));
  }

  async deleteInterfaceHealth(iface: string): Promise<VyOSResponse> {
    return this.batchConfigure(iface, [op("delete_wan_interface_health")]);
  }

  async deleteWANRule(ruleId: string): Promise<VyOSResponse> {
    return this.batchConfigure(ruleId, [op("delete_wan_rule")]);
  }

  async deleteWAN(): Promise<VyOSResponse> {
    return this.batchConfigure("", [op("delete_wan")]);
  }
}

export const lbService = new LoadBalancingService();
