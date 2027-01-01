import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { parseWhole, wholeText, type NumberRange } from "@/lib/validators/number-range";
import { flag, leaf, multi, requiredLeaf, requiredSecretLeaf, secretLeaf, secretText } from "@/lib/save-ops";

// ============================================================================
// Interfaces
// ============================================================================

export interface TelegrafInfluxDBAuth {
  token?: string | null;
  organization?: string | null;
}

export interface TelegrafInfluxDB {
  url?: string | null;
  port?: number | null;
  bucket?: string | null;
  authentication: TelegrafInfluxDBAuth;
}

export interface TelegrafLokiAuth {
  username?: string | null;
  password?: string | null;
}

export interface TelegrafLoki {
  url?: string | null;
  port?: number | null;
  metric_name_label?: string | null;
  authentication: TelegrafLokiAuth;
}

export interface TelegrafSplunkAuth {
  token?: string | null;
  insecure: boolean;
}

export interface TelegrafSplunk {
  url?: string | null;
  authentication: TelegrafSplunkAuth;
}

export interface TelegrafAzureAuth {
  client_id?: string | null;
  client_secret?: string | null;
  tenant_id?: string | null;
}

export interface TelegrafAzure {
  url?: string | null;
  database?: string | null;
  table?: string | null;
  group_metrics?: string | null;
  authentication: TelegrafAzureAuth;
}

export interface TelegrafPrometheusClientAuth {
  username?: string | null;
  password?: string | null;
}

export interface TelegrafPrometheusClient {
  port?: number | null;
  listen_address?: string | null;
  metric_version?: number | null;
  allow_from: string[];
  authentication: TelegrafPrometheusClientAuth;
}

export interface TelegrafGlobalTag {
  name: string;
  value?: string | null;
}

export interface TelegrafConfig {
  sources: string[];
  vrf?: string | null;
  /** 1.5 only: relay frr-exporter metrics through Telegraf. */
  frr_metrics: boolean;
  /** 1.5 only: `global-tag <name> value <value>`. */
  global_tags: TelegrafGlobalTag[];
  influxdb?: TelegrafInfluxDB | null;
  loki?: TelegrafLoki | null;
  splunk?: TelegrafSplunk | null;
  azure_data_explorer?: TelegrafAzure | null;
  prometheus_client?: TelegrafPrometheusClient | null;
}

export interface ZabbixAuth {
  mode?: string | null;
  psk_id?: string | null;
  psk_secret?: string | null;
}

export interface ZabbixLimits {
  buffer_flush_interval?: number | null;
  buffer_size?: number | null;
}

export interface ZabbixLog {
  debug_level?: string | null;
  size?: number | null;
  remote_commands: boolean;
}

export interface ZabbixServerActive {
  address: string;
  port?: number | null;
}

/**
 * The active servers with the typed address (and optional port) appended once; a blank address changes
 * nothing, and a port typed for a listed address becomes that server's port.
 */
export function activeServersWithDraft(list: ZabbixServerActive[], addressDraft: string, portDraft: string): ZabbixServerActive[] {
  const addr = addressDraft.trim();
  if (!addr) return list;
  const port = parseWhole(portDraft);
  if (!list.some((s) => s.address === addr)) return [...list, { address: addr, port }];
  return port === null ? list : list.map((s) => (s.address === addr ? { ...s, port } : s));
}

export interface ZabbixConfig {
  host_name?: string | null;
  port?: number | null;
  vrf?: string | null;
  listen_addresses: string[];
  directory?: string | null;
  timeout?: number | null;
  servers: string[];
  servers_active: ZabbixServerActive[];
  authentication: ZabbixAuth;
  limits: ZabbixLimits;
  log: ZabbixLog;
}

export interface PrometheusExporterBase {
  port?: number | null;
  listen_addresses: string[];
  vrf?: string | null;
}

export interface PrometheusNodeExporter extends PrometheusExporterBase {
  textfile_collector: boolean;
}

export interface PrometheusFrrExporter extends PrometheusExporterBase {
  /** Valueless `collector <name>` nodes that are set. */
  collectors: string[];
  /** Valueless `collector bgp <option>` nodes that are set. */
  bgp_options: string[];
  bgp_peer_description?: string | null;
  ospf_instances: string[];
}

export interface PrometheusBlackboxICMPModule {
  name: string;
  preferred_ip_protocol?: string | null;
  ip_protocol_fallback: boolean;
  timeout?: number | null;
}

export interface PrometheusBlackboxDNSModule {
  name: string;
  preferred_ip_protocol?: string | null;
  ip_protocol_fallback: boolean;
  timeout?: number | null;
  query_name?: string | null;
  query_type?: string | null;
}

export interface PrometheusBlackboxExporter extends PrometheusExporterBase {
  icmp_modules: PrometheusBlackboxICMPModule[];
  dns_modules: PrometheusBlackboxDNSModule[];
}

export interface PrometheusConfig {
  node_exporter?: PrometheusNodeExporter | null;
  frr_exporter?: PrometheusFrrExporter | null;
  blackbox_exporter?: PrometheusBlackboxExporter | null;
}

export interface NetworkEventConfig {
  log_level?: string | null;
  queue_size?: number | null;
  events: string[];
}

export interface ServiceMonitoringConfig {
  /** `service monitoring` is on the device, even with no children left. */
  configured: boolean;
  telegraf?: TelegrafConfig | null;
  zabbix_agent?: ZabbixConfig | null;
  prometheus?: PrometheusConfig | null;
  network_event?: NetworkEventConfig | null;
}

/** The numeric leaves whose bounds the capabilities serve. */
export type ServiceMonitoringRangeKey =
  | "telegraf_influxdb_port"
  | "telegraf_loki_port"
  | "telegraf_prometheus_client_port"
  | "zabbix_port"
  | "zabbix_server_active_port"
  | "zabbix_timeout"
  | "zabbix_buffer_flush_interval"
  | "zabbix_buffer_size"
  | "zabbix_log_size";

/** The ones of leaves 1.4 lacks; a device without the leaf serves no bounds for it. */
export type ServiceMonitoringV15RangeKey =
  | "node_exporter_port"
  | "frr_exporter_port"
  | "frr_exporter_ospf_instance"
  | "blackbox_exporter_port"
  | "blackbox_module_timeout"
  | "network_event_queue_size";

export type ServiceMonitoringRanges = Record<ServiceMonitoringRangeKey, NumberRange> &
  Partial<Record<ServiceMonitoringV15RangeKey, NumberRange>>;

export interface ServiceMonitoringCapabilities {
  features: {
    telegraf: {
      supported: boolean;
      outputs: {
        influxdb: { supported: boolean; default_port: number };
        loki: { supported: boolean; default_port: number };
        splunk: { supported: boolean };
        azure_data_explorer: { supported: boolean; group_metrics_values: string[] };
        prometheus_client: { supported: boolean; default_port: number; metric_version_values: number[] };
      };
      source_values: string[];
      vrf: { supported: boolean };
      frr_metrics: { supported: boolean };
      global_tag: { supported: boolean };
    };
    zabbix_agent: {
      supported: boolean;
      default_port: number;
      /** Empty when this version has no `zabbix-agent authentication` node. */
      auth_modes: string[];
      vrf: { supported: boolean };
      log_debug_levels: string[];
      defaults: { timeout: number; buffer_flush_interval: number; buffer_size: number };
    };
    prometheus: {
      supported: boolean;
      exporters: {
        node_exporter: { default_port: number };
        frr_exporter: {
          default_port: number;
          collectors: string[];
          bgp_options: string[];
          peer_description_values: string[];
        };
        blackbox_exporter: {
          default_port: number;
          preferred_ip_protocol_values: string[];
          dns_query_types: string[];
        };
      };
    };
    network_event: {
      supported: boolean;
      log_level_values: string[];
      event_types: string[];
    };
  };
  /** What the Telegraf and Prometheus exporter `vrf` takes beside a VRF name. */
  values: { vrf_keywords: string[] };
  ranges: ServiceMonitoringRanges;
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

// ============================================================================
// Service
// ============================================================================

class ServiceMonitoringService {
  async getCapabilities(): Promise<ServiceMonitoringCapabilities> {
    return apiClient.get<ServiceMonitoringCapabilities>("/vyos/service-monitoring/capabilities");
  }

  async getConfig(refresh = false): Promise<ServiceMonitoringConfig> {
    return apiClient.get<ServiceMonitoringConfig>("/vyos/service-monitoring/config", {
      refresh: refresh.toString(),
    });
  }

  /** Commit one batch. A rejected commit throws an ApiError carrying the device error. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/service-monitoring/batch", {
      operations,
    });
    return throwIfFailed(result);
  }

  private async batch(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return { success: true };
    return this.batchConfigure(operations);
  }

  async deleteServiceMonitoring(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_service_monitoring" }]);
  }

  // --------------------------------------------------------------------------
  // Telegraf general
  // --------------------------------------------------------------------------

  async deleteTelegraf(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_telegraf" }]);
  }

  async saveTelegrafSources(
    original: TelegrafConfig | null | undefined,
    data: Pick<TelegrafConfig, "sources" | "vrf" | "frr_metrics" | "global_tags">
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    multi(ops, "set_telegraf_source", "delete_telegraf_source",
      original?.sources, data.sources, { clearOp: "delete_telegraf_all_sources" });
    leaf(ops, "set_telegraf_vrf", "delete_telegraf_vrf", original?.vrf, data.vrf);
    flag(ops, "set_telegraf_frr_metrics", "delete_telegraf_frr_metrics", original?.frr_metrics, data.frr_metrics);

    // A set replaces the value of an existing tag, so only removed names are deleted.
    const origTags = new Map((original?.global_tags ?? []).map((g) => [g.name, g.value ?? ""]));
    const newTags = new Map(data.global_tags.map((g) => [g.name, g.value ?? ""]));
    if (origTags.size > 0 && newTags.size === 0) {
      ops.push({ op: "delete_telegraf_all_global_tags" });
    } else {
      for (const name of origTags.keys()) {
        if (!newTags.has(name)) ops.push({ op: "delete_telegraf_global_tag", value: name });
      }
    }
    for (const [name, value] of newTags) {
      if (origTags.get(name) !== value) ops.push({ op: "set_telegraf_global_tag", value: `${name},${value}` });
    }

    return this.batch(ops);
  }

  // --------------------------------------------------------------------------
  // Telegraf InfluxDB
  // --------------------------------------------------------------------------

  async saveTelegrafInfluxDB(
    original: TelegrafInfluxDB | null | undefined,
    data: TelegrafInfluxDB
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    const orig = original;

    // url, token and organization are required by the lab's verify: the modal
    // requires them, a set replaces them, and the output delete clears them.
    requiredLeaf(ops, "set_telegraf_influxdb_url", orig?.url, data.url);
    leaf(ops, "set_telegraf_influxdb_port", "delete_telegraf_influxdb_port", orig?.port, data.port);
    leaf(ops, "set_telegraf_influxdb_bucket", "delete_telegraf_influxdb_bucket", orig?.bucket, data.bucket);
    requiredSecretLeaf(ops, "set_telegraf_influxdb_auth_token", secretText(data.authentication.token));
    const organization = data.authentication.organization;
    requiredLeaf(ops, "set_telegraf_influxdb_auth_organization", orig?.authentication?.organization, organization);

    return this.batch(ops);
  }

  async deleteTelegrafInfluxDB(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_telegraf_influxdb" }]);
  }

  // --------------------------------------------------------------------------
  // Telegraf Loki
  // --------------------------------------------------------------------------

  async saveTelegrafLoki(
    original: TelegrafLoki | null | undefined,
    data: TelegrafLoki
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    const orig = original;

    // url is required by the lab's verify: the modal requires it and a set replaces it.
    requiredLeaf(ops, "set_telegraf_loki_url", orig?.url, data.url);
    leaf(ops, "set_telegraf_loki_port", "delete_telegraf_loki_port", orig?.port, data.port);
    leaf(ops, "set_telegraf_loki_metric_name_label", "delete_telegraf_loki_metric_name_label",
      orig?.metric_name_label, data.metric_name_label);
    // Verify needs username and password together, so the password is a required
    // secret (blank keeps the stored one) and clearing the username removes the
    // authentication node rather than leaving one leaf behind.
    const username = data.authentication.username ?? null;
    if (!username) {
      if (orig?.authentication?.username || orig?.authentication?.password) {
        ops.push({ op: "delete_telegraf_loki_auth" });
      }
    } else {
      requiredLeaf(ops, "set_telegraf_loki_auth_username", orig?.authentication?.username, username);
      requiredSecretLeaf(ops, "set_telegraf_loki_auth_password", secretText(data.authentication.password));
    }

    return this.batch(ops);
  }

  async deleteTelegrafLoki(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_telegraf_loki" }]);
  }

  // --------------------------------------------------------------------------
  // Telegraf Splunk
  // --------------------------------------------------------------------------

  async saveTelegrafSplunk(
    original: TelegrafSplunk | null | undefined,
    data: TelegrafSplunk
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    const orig = original;

    // url and token are required by the lab's verify: a set replaces them and
    // the output delete clears them.
    requiredLeaf(ops, "set_telegraf_splunk_url", orig?.url, data.url);
    requiredSecretLeaf(ops, "set_telegraf_splunk_auth_token", secretText(data.authentication.token));
    flag(ops, "set_telegraf_splunk_auth_insecure", "delete_telegraf_splunk_auth_insecure",
      orig?.authentication?.insecure, data.authentication.insecure);

    return this.batch(ops);
  }

  async deleteTelegrafSplunk(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_telegraf_splunk" }]);
  }

  // --------------------------------------------------------------------------
  // Telegraf Azure
  // --------------------------------------------------------------------------

  async saveTelegrafAzure(
    original: TelegrafAzure | null | undefined,
    data: TelegrafAzure
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    const orig = original;

    // url, database, client-id, client-secret and tenant-id are required by the
    // lab's verify: a set replaces them and the output delete clears them.
    const auth = data.authentication;
    const origAuth = orig?.authentication;
    requiredLeaf(ops, "set_telegraf_azure_url", orig?.url, data.url);
    requiredLeaf(ops, "set_telegraf_azure_database", orig?.database, data.database);
    leaf(ops, "set_telegraf_azure_table", "delete_telegraf_azure_table", orig?.table, data.table);
    leaf(ops, "set_telegraf_azure_group_metrics", "delete_telegraf_azure_group_metrics",
      orig?.group_metrics, data.group_metrics);
    requiredLeaf(ops, "set_telegraf_azure_auth_client_id", origAuth?.client_id, auth.client_id);
    requiredSecretLeaf(ops, "set_telegraf_azure_auth_client_secret", secretText(auth.client_secret));
    requiredLeaf(ops, "set_telegraf_azure_auth_tenant_id", origAuth?.tenant_id, auth.tenant_id);

    return this.batch(ops);
  }

  async deleteTelegrafAzure(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_telegraf_azure" }]);
  }

  // --------------------------------------------------------------------------
  // Telegraf Prometheus Client
  // --------------------------------------------------------------------------

  async saveTelegrafPrometheusClient(
    original: TelegrafPrometheusClient | null | undefined,
    data: TelegrafPrometheusClient
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    const orig = original;

    // Every leaf is optional, so a create with none set still writes the node.
    if (!orig) ops.push({ op: "set_telegraf_prometheus_client" });
    leaf(ops, "set_telegraf_prometheus_client_port", "delete_telegraf_prometheus_client_port", orig?.port, data.port);
    leaf(ops, "set_telegraf_prometheus_client_listen_address", "delete_telegraf_prometheus_client_listen_address",
      orig?.listen_address, data.listen_address);
    leaf(ops, "set_telegraf_prometheus_client_metric_version", "delete_telegraf_prometheus_client_metric_version",
      orig?.metric_version, data.metric_version);
    leaf(ops, "set_telegraf_prometheus_client_auth_username", "delete_telegraf_prometheus_client_auth_username",
      orig?.authentication?.username, data.authentication.username);
    secretLeaf(ops, "set_telegraf_prometheus_client_auth_password", "delete_telegraf_prometheus_client_auth_password",
      orig?.authentication?.password, secretText(data.authentication.password));

    multi(ops, "set_telegraf_prometheus_client_allow_from", "delete_telegraf_prometheus_client_allow_from",
      orig?.allow_from, data.allow_from, { clearOp: "delete_telegraf_prometheus_client_all_allow_from" });

    return this.batch(ops);
  }

  async deleteTelegrafPrometheusClient(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_telegraf_prometheus_client" }]);
  }

  // --------------------------------------------------------------------------
  // Zabbix
  // --------------------------------------------------------------------------

  async saveZabbix(
    original: ZabbixConfig | null | undefined,
    data: ZabbixConfig
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    const orig = original;

    leaf(ops, "set_zabbix_host_name", "delete_zabbix_host_name", orig?.host_name, data.host_name);
    leaf(ops, "set_zabbix_port", "delete_zabbix_port", orig?.port, data.port);
    leaf(ops, "set_zabbix_vrf", "delete_zabbix_vrf", orig?.vrf, data.vrf);
    leaf(ops, "set_zabbix_directory", "delete_zabbix_directory", orig?.directory, data.directory);
    leaf(ops, "set_zabbix_timeout", "delete_zabbix_timeout", orig?.timeout, data.timeout);

    multi(ops, "set_zabbix_listen_address", "delete_zabbix_listen_address",
      orig?.listen_addresses, data.listen_addresses, { clearOp: "delete_zabbix_all_listen_addresses" });

    // At least one server is required by the lab's verify: the modal requires
    // one, and the agent delete clears them all.
    multi(ops, "set_zabbix_server", "delete_zabbix_server", orig?.servers, data.servers);

    const origActiveMap = new Map((orig?.servers_active ?? []).map((s) => [s.address, s]));
    const newActiveMap = new Map(data.servers_active.map((s) => [s.address, s]));
    if (origActiveMap.size > 0 && newActiveMap.size === 0) {
      ops.push({ op: "delete_zabbix_all_server_active" });
    } else {
      for (const addr of origActiveMap.keys()) {
        if (!newActiveMap.has(addr)) {
          ops.push({ op: "delete_zabbix_server_active", value: addr });
        }
      }
    }
    for (const [addr, newEntry] of newActiveMap) {
      if (!origActiveMap.has(addr)) {
        ops.push({ op: "set_zabbix_server_active", value: addr });
        if (newEntry.port) ops.push({ op: "set_zabbix_server_active_port", value: `${addr},${newEntry.port}` });
      } else {
        const origEntry = origActiveMap.get(addr)!;
        leaf(ops, "set_zabbix_server_active_port", "delete_zabbix_server_active_port", origEntry.port, newEntry.port, addr);
      }
    }

    // Each leaf is set or deleted on its own (the lab commits each alone).
    // Clearing every leaf removes the node, so no empty `psk` is left.
    const origAuth = orig?.authentication;
    const mode = data.authentication.mode ?? null;
    const pskId = data.authentication.psk_id ?? null;
    const pskSecret = secretText(data.authentication.psk_secret);
    if (!mode && !pskId && !pskSecret) {
      if (origAuth?.mode || origAuth?.psk_id || origAuth?.psk_secret) {
        ops.push({ op: "delete_zabbix_auth" });
      }
    } else {
      leaf(ops, "set_zabbix_auth_mode", "delete_zabbix_auth_mode", origAuth?.mode, mode);
      leaf(ops, "set_zabbix_auth_psk_id", "delete_zabbix_auth_psk_id", origAuth?.psk_id, pskId);
      secretLeaf(ops, "set_zabbix_auth_psk_secret", "delete_zabbix_auth_psk_secret", origAuth?.psk_secret, pskSecret);
    }

    leaf(ops, "set_zabbix_limits_buffer_flush_interval", "delete_zabbix_limits_buffer_flush_interval",
      orig?.limits?.buffer_flush_interval, data.limits.buffer_flush_interval);
    leaf(ops, "set_zabbix_limits_buffer_size", "delete_zabbix_limits_buffer_size",
      orig?.limits?.buffer_size, data.limits.buffer_size);

    leaf(ops, "set_zabbix_log_debug_level", "delete_zabbix_log_debug_level", orig?.log?.debug_level, data.log.debug_level);
    leaf(ops, "set_zabbix_log_size", "delete_zabbix_log_size", orig?.log?.size, data.log.size);
    flag(ops, "set_zabbix_log_remote_commands", "delete_zabbix_log_remote_commands",
      orig?.log?.remote_commands, data.log.remote_commands);

    return this.batch(ops);
  }

  async deleteZabbix(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_zabbix" }]);
  }

  // --------------------------------------------------------------------------
  // Prometheus
  // --------------------------------------------------------------------------

  /** `telegraf frr-metrics` needs frr-exporter, so it goes in the same batch first. */
  async deletePrometheus(telegrafFrrMetrics = false): Promise<VyOSResponse> {
    return this.batch([
      ...(telegrafFrrMetrics ? [{ op: "delete_telegraf_frr_metrics" }] : []),
      { op: "delete_prometheus" },
    ]);
  }

  // --------------------------------------------------------------------------
  // Prometheus Node Exporter
  // --------------------------------------------------------------------------

  async savePrometheusNodeExporter(
    original: PrometheusNodeExporter | null | undefined,
    data: PrometheusNodeExporter
  ): Promise<VyOSResponse> {
    const ops = this._exporterBaseOps("node_exporter", original, data);

    flag(ops, "set_prometheus_node_exporter_textfile_collector", "delete_prometheus_node_exporter_textfile_collector",
      original?.textfile_collector, data.textfile_collector);

    return this.batch(ops);
  }

  async deletePrometheusNodeExporter(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_prometheus_node_exporter" }]);
  }

  // --------------------------------------------------------------------------
  // Prometheus FRR Exporter
  // --------------------------------------------------------------------------

  async savePrometheusFrrExporter(
    original: PrometheusFrrExporter | null | undefined,
    data: PrometheusFrrExporter
  ): Promise<VyOSResponse> {
    const ops = this._exporterBaseOps("frr_exporter", original, data);

    multi(ops, "set_prometheus_frr_exporter_collector", "delete_prometheus_frr_exporter_collector",
      original?.collectors, data.collectors);

    multi(ops, "set_prometheus_frr_exporter_bgp_option", "delete_prometheus_frr_exporter_bgp_option",
      original?.bgp_options, data.bgp_options);

    leaf(ops, "set_prometheus_frr_exporter_bgp_peer_description", "delete_prometheus_frr_exporter_bgp_peer_description",
      original?.bgp_peer_description, data.bgp_peer_description);

    multi(ops, "set_prometheus_frr_exporter_ospf_instance", "delete_prometheus_frr_exporter_ospf_instance",
      original?.ospf_instances, data.ospf_instances,
      { clearOp: "delete_prometheus_frr_exporter_all_ospf_instances", key: wholeText });

    return this.batch(ops);
  }

  /** `telegraf frr-metrics` needs frr-exporter, so it goes in the same batch first. */
  async deletePrometheusFrrExporter(telegrafFrrMetrics = false): Promise<VyOSResponse> {
    return this.batch([
      ...(telegrafFrrMetrics ? [{ op: "delete_telegraf_frr_metrics" }] : []),
      { op: "delete_prometheus_frr_exporter" },
    ]);
  }

  // --------------------------------------------------------------------------
  // Prometheus Blackbox Exporter
  // --------------------------------------------------------------------------

  async savePrometheusBlackboxExporter(
    original: PrometheusBlackboxExporter | null | undefined,
    data: PrometheusBlackboxExporter
  ): Promise<VyOSResponse> {
    const ops = this._exporterBaseOps("blackbox_exporter", original, data);
    return this.batch(ops);
  }

  async deletePrometheusBlackboxExporter(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_prometheus_blackbox_exporter" }]);
  }

  // --------------------------------------------------------------------------
  // Prometheus Blackbox ICMP Module
  // --------------------------------------------------------------------------

  async saveBlackboxICMPModule(
    original: PrometheusBlackboxICMPModule | null | undefined,
    data: PrometheusBlackboxICMPModule
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    const orig = original;
    const name = data.name;

    // Every leaf is optional, so a create with none set still writes the module.
    if (!orig) ops.push({ op: "set_prometheus_blackbox_icmp_module", value: name });
    leaf(ops, "set_prometheus_blackbox_icmp_preferred_ip_protocol", "delete_prometheus_blackbox_icmp_preferred_ip_protocol",
      orig?.preferred_ip_protocol, data.preferred_ip_protocol, name);
    flag(ops, "set_prometheus_blackbox_icmp_ip_protocol_fallback", "delete_prometheus_blackbox_icmp_ip_protocol_fallback",
      orig?.ip_protocol_fallback, data.ip_protocol_fallback, name);
    leaf(ops, "set_prometheus_blackbox_icmp_timeout", "delete_prometheus_blackbox_icmp_timeout",
      orig?.timeout, data.timeout, name);

    return this.batch(ops);
  }

  async deleteBlackboxICMPModule(name: string): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_prometheus_blackbox_icmp_module", value: name }]);
  }

  // --------------------------------------------------------------------------
  // Prometheus Blackbox DNS Module
  // --------------------------------------------------------------------------

  async saveBlackboxDNSModule(
    original: PrometheusBlackboxDNSModule | null | undefined,
    data: PrometheusBlackboxDNSModule
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    const orig = original;
    const name = data.name;

    leaf(ops, "set_prometheus_blackbox_dns_preferred_ip_protocol", "delete_prometheus_blackbox_dns_preferred_ip_protocol",
      orig?.preferred_ip_protocol, data.preferred_ip_protocol, name);
    flag(ops, "set_prometheus_blackbox_dns_ip_protocol_fallback", "delete_prometheus_blackbox_dns_ip_protocol_fallback",
      orig?.ip_protocol_fallback, data.ip_protocol_fallback, name);
    leaf(ops, "set_prometheus_blackbox_dns_timeout", "delete_prometheus_blackbox_dns_timeout",
      orig?.timeout, data.timeout, name);
    // query-name is required by the lab's verify: the modal requires it, its set
    // creates the module, and the module delete clears it.
    requiredLeaf(ops, "set_prometheus_blackbox_dns_query_name", orig?.query_name, data.query_name, name);
    leaf(ops, "set_prometheus_blackbox_dns_query_type", "delete_prometheus_blackbox_dns_query_type",
      orig?.query_type, data.query_type, name);

    return this.batch(ops);
  }

  async deleteBlackboxDNSModule(name: string): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_prometheus_blackbox_dns_module", value: name }]);
  }

  // --------------------------------------------------------------------------
  // Network Event
  // --------------------------------------------------------------------------

  async saveNetworkEvent(
    original: NetworkEventConfig | null | undefined,
    data: NetworkEventConfig
  ): Promise<VyOSResponse> {
    const ops: BatchOperation[] = [];
    const orig = original;

    // Every leaf is optional, so a create with none set still writes the node.
    if (!orig) ops.push({ op: "set_network_event" });
    leaf(ops, "set_network_event_log_level", "delete_network_event_log_level", orig?.log_level, data.log_level);
    leaf(ops, "set_network_event_queue_size", "delete_network_event_queue_size", orig?.queue_size, data.queue_size);

    multi(ops, "set_network_event_event", "delete_network_event_event",
      orig?.events, data.events, { clearOp: "delete_network_event_all_events" });

    return this.batch(ops);
  }

  async deleteNetworkEvent(): Promise<VyOSResponse> {
    return this.batch([{ op: "delete_network_event" }]);
  }

  // --------------------------------------------------------------------------
  // Private helpers
  // --------------------------------------------------------------------------

  private _exporterBaseOps(
    prefix: "node_exporter" | "frr_exporter" | "blackbox_exporter",
    original: PrometheusExporterBase | null | undefined,
    data: PrometheusExporterBase
  ): BatchOperation[] {
    const ops: BatchOperation[] = [];
    const node = `prometheus_${prefix}`;

    // Every leaf is optional, so a create with none set still writes the exporter.
    if (!original) ops.push({ op: `set_${node}` });
    leaf(ops, `set_${node}_port`, `delete_${node}_port`, original?.port, data.port);
    leaf(ops, `set_${node}_vrf`, `delete_${node}_vrf`, original?.vrf, data.vrf);
    multi(ops, `set_${node}_listen_address`, `delete_${node}_listen_address`,
      original?.listen_addresses, data.listen_addresses, { clearOp: `delete_${node}_all_listen_addresses` });

    return ops;
  }
}

export const serviceMonitoringService = new ServiceMonitoringService();
