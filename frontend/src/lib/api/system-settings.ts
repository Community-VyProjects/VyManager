import { throwIfFailed } from "../api-error";
import { apiClient } from "./client";
import type { ConfigDiff } from "./config";
import type { NumberRange } from "../validators/number-range";
import {
  GLOBAL_ITEM,
  conntrackLogOps,
  conntrackRuleDeleteOps,
  conntrackRuleOps,
  conntrackSizesOps,
  conntrackTcpOps,
  conntrackTimeoutsOps,
  configManagementOps,
  exportRemoveOps,
  faSflowServerRemovesSflow,
  flowAccountingOps,
  flowAccountingSetupOps,
  flowAccountingSflowOps,
  flowAccountingSflowServerOps,
  frrOps,
  generalOps,
  ipOps,
  ipv6Ops,
  kernelOps,
  lcdOps,
  loginSettingsOps,
  logsOps,
  netflowOps,
  netflowServerOps,
  netflowServerRemoval,
  operatorGroupOps,
  proxyOps,
  radiusGlobalOps,
  radiusServerOps,
  sflowOps,
  sflowServerOps,
  sflowServerRemovesSflow,
  sflowSetupOps,
  sshKeyAddOps,
  sshKeyUpdateOps,
  staticHostOps,
  syslogLocalRemovesNode,
  syslogSettingsOps,
  syslogTargetOps,
  syslogTargetRemoveOps,
  systemOptionOps,
  tacacsGlobalOps,
  tacacsServerOps,
  taskOps,
  updateCheckOps,
  userCreateOps,
  userUpdateOps,
  watchdogOps,
  wirelessOps,
  type AuthServerValues,
  type BatchOp,
  type CollectorValues,
  type ConfigManagementValues,
  type ConntrackLogValues,
  type ConntrackRuleKind,
  type ConntrackRuleValues,
  type ConntrackSizesValues,
  type ConntrackTcpValues,
  type ConntrackTimeoutsValues,
  type FlowAccountingSflowValues,
  type FlowAccountingNodes,
  type FlowAccountingValues,
  type FrrValues,
  type GeneralValues,
  type IpValues,
  type Ipv6Values,
  type KernelValues,
  type LcdValues,
  type LoginSettingsValues,
  type LoginUserValues,
  type LogsValues,
  type NetflowNodes,
  type NetflowServerNodes,
  type NetflowValues,
  type ProxyValues,
  type RadiusGlobalValues,
  type SflowNodes,
  type SflowValues,
  type StaticHostValues,
  type SyslogFacilityTarget,
  type SyslogSettingsValues,
  type SyslogTargetKind,
  type SyslogTargetValues,
  type SystemOptionValues,
  type TacacsGlobalValues,
  type TaskValues,
  type UpdateCheckValues,
  type WatchdogValues,
} from "./system-save-ops";
import { deletesFirst } from "../save-ops";

// ============================================================================
// Response types
// ============================================================================

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

// ============================================================================
// Capabilities
// ============================================================================

/**
 * Bounds of each numeric leaf the builder range-checks on this device (lab val_help/syntax ranges);
 * a key is present only where the device has the leaf.
 */
export interface SystemRanges {
  commit_revisions: NumberRange;
  conntrack_expect_table_size: NumberRange;
  conntrack_hash_size: NumberRange;
  conntrack_log_queue_size: NumberRange;
  /** `conntrack ignore` and `conntrack timeout custom` rule numbers. */
  conntrack_rule: NumberRange;
  conntrack_table_size: NumberRange;
  conntrack_tcp_half_open: NumberRange;
  conntrack_tcp_max_retrans: NumberRange;
  /** Every `conntrack timeout` state value (custom rules; the 1.4 global leaves). */
  conntrack_timeout: NumberRange;
  frr_descriptors: NumberRange;
  ip_import_table: NumberRange;
  ip_tcp_mss_base: NumberRange;
  ip_tcp_mss_floor: NumberRange;
  /** `authentication otp` of a login user: attempts, per seconds, and valid codes at once. */
  login_otp_rate_limit: NumberRange;
  login_otp_rate_time: NumberRange;
  login_otp_window_size: NumberRange;
  login_timeout: NumberRange;
  logrotate_atop_max_size: NumberRange;
  logrotate_atop_rotate: NumberRange;
  logrotate_messages_max_size: NumberRange;
  logrotate_messages_rotate: NumberRange;
  max_login_session: NumberRange;
  /** `netflow engine-id` as one number. */
  netflow_engine_id: NumberRange;
  /** Each half of a `<a>:<b>` engine-id. */
  netflow_engine_id_part: NumberRange;
  netflow_max_flows: NumberRange;
  netflow_sampling_rate: NumberRange;
  netflow_server_port: NumberRange;
  proxy_port: NumberRange;
  radius_server_port: NumberRange;
  radius_server_priority: NumberRange;
  radius_server_timeout: NumberRange;
  sflow_sampling_rate: NumberRange;
  sflow_polling: NumberRange;
  sflow_drop_monitor_limit: NumberRange;
  sflow_server_port: NumberRange;
  syslog_marker_interval: NumberRange;
  syslog_remote_port: NumberRange;
  tacacs_server_port: NumberRange;
  tacacs_timeout: NumberRange;
  /** 1.4 only: MiB. */
  flow_accounting_buffer_size?: NumberRange;
  /** 1.4 only: bytes of each packet. */
  flow_accounting_packet_length?: NumberRange;
  /** 1.4 only: every `netflow timeout` leaf. */
  netflow_timeout?: NumberRange;
  /** 1.4 only */
  flow_accounting_sflow_sampling_rate?: NumberRange;
  /** 1.4 only */
  flow_accounting_sflow_server_port?: NumberRange;
  /** 1.4 only */
  syslog_file_archive_file?: NumberRange;
  /** 1.4 only */
  syslog_file_archive_size?: NumberRange;
  /** 1.5 only */
  hugepage_count?: NumberRange;
  /** 1.5 only: each CPU number of a CPU list. */
  kernel_cpu?: NumberRange;
  /** 1.5 only */
  netflow_active_timeout?: NumberRange;
  /** 1.5 only */
  netflow_inactive_timeout?: NumberRange;
  /** 1.5 only */
  reboot_on_upgrade_failure?: NumberRange;
  /** 1.5 only; the leaf also takes `auto`. */
  resource_limits_max_map_count?: NumberRange;
  /** 1.5 only; the leaf also takes `auto`. */
  resource_limits_shmmax?: NumberRange;
  /** 1.5 only */
  watchdog_reboot_timeout?: NumberRange;
  /** 1.5 only */
  watchdog_shutdown_timeout?: NumberRange;
  /** 1.5 only */
  watchdog_timeout?: NumberRange;
}

export interface SystemCapabilities {
  syslog: {
    local_target: string;
    remote_target: string;
    facilities: string[];
    levels: string[];
    protocols: string[];
    /** Empty where a remote host has no `tls` node (1.4). */
    tls_auth_modes: string[];
  };
  conntrack: {
    available_modules: string[];
    /** `source|destination group` leaves an ignore rule can match by, per family. */
    ignore_groups: Record<string, string[]>;
  };
  features: {
    /** ``frr profile`` values; empty on a version without the node. */
    frr_profile: { profiles: string[] };
  };
  /** Every version-only CLI node below ``system`` (e.g. "option kernel cpu") and whether this device has it. */
  versioned_nodes: Record<string, boolean>;
  /** Lab ``allowed:`` lists of the leaves the builder checks; an empty list on a version that lacks the leaf. */
  values: {
    security_modes: string[];
    ssh_key_types: string[];
    conntrack_log_events: string[];
    conntrack_log_protocols: string[];
    conntrack_log_levels: string[];
    conntrack_tcp_loose: string[];
    conntrack_rule_families: string[];
    /** What a rule's `inbound-interface` takes beside an interface name. */
    conntrack_inbound_interface_keywords: string[];
    /** `conntrack ignore` rule `tcp flags`; each also goes under `not`. */
    conntrack_tcp_flags: string[];
    conntrack_tcp_states: string[];
    conntrack_rule_udp_states: string[];
    conntrack_timeout_udp_states: string[];
    console_speeds: string[];
    frr_snmp_daemons: string[];
    table_sizes: string[];
    tcp_mss_probing: string[];
    lcd_models: string[];
    /** `conntrack ignore` rule protocols (1.5 adds `all`, `tcp_udp`). */
    conntrack_ignore_protocols: string[];
    keyboard_layouts: string[];
    time_formats: string[];
    /** `system time-zone` allowed: values (`timedatectl list-timezones` on the router). */
    time_zones: string[];
    ctrl_alt_delete_actions: string[];
    amd_pstate_drivers: string[];
    hugepage_sizes: string[];
    /** `flow-accounting syslog-facility` (1.4). */
    flow_syslog_facilities: string[];
    /** The CLI names under `flow-accounting netflow timeout` (1.4). */
    netflow_timeouts: string[];
    netflow_versions: string[];
    wireless_country_codes: string[];
    /** ``option performance`` CLI values (1.4: throughput, latency; 1.5: five others). */
    performance_profiles: string[];
  };
  ranges: SystemRanges;
  /** True where ``system option performance`` takes several profiles (1.5); false: one (1.4). */
  performance_multi: boolean;
  /** Regexes of the hashes an encrypted password may be; one matches the whole value. */
  password_hashes: string[];
  /** True where flow accounting commits without NetFlow (1.4); false: NetFlow holds the interfaces and needs a server (1.5). */
  netflow_optional: boolean;
}

// ============================================================================
// Config types
// ============================================================================

export interface LoginSshKey {
  key_name: string;
  key_type: string | null;
  /** As OpenSSH reads them, double quotes included. */
  options: string | null;
}

/** ``authentication otp`` of a login user; null where the user has none of it. */
export interface LoginOtp {
  /** "***" when the user has a key; never the secret. */
  key: string | null;
  rate_limit: number | null;
  /** Seconds */
  rate_time: number | null;
  window_size: number | null;
}

export interface LoginUser {
  username: string;
  full_name: string | null;
  has_password: boolean;
  ssh_keys: LoginSshKey[];
  disabled: boolean;
  home_directory: string | null;
  otp: LoginOtp | null;
  /** 1.5 only: names an SSH certificate may carry to sign in as this user. */
  principals: string[];
  /** 1.5 only: groups of the operational commands allowed to a user without administrator rights. */
  operator_groups: string[];
}

export interface LoginBanners {
  pre_login: string | null;
  post_login: string | null;
}

export interface OperatorGroup {
  name: string;
  allow: string[];
}

export interface LoginConfig {
  users: LoginUser[];
  timeout: number | null;
  banners: LoginBanners;
  operator_groups: OperatorGroup[];
}

export interface SyslogFacility {
  facility: string;
  level: string;
}

/** 1.5 only. Present whenever the `tls` node is: a bare one is TLS on with the default auth mode. */
export interface SyslogRemoteTls {
  auth_mode: string | null;
  ca_certificate: string | null;
  certificate: string | null;
  permitted_peers: string[];
}

export interface SyslogRemoteHost {
  host: string;
  facilities: SyslogFacility[];
  port: number | null;
  protocol: string | null;
  source_address: string | null;
  /** 1.5 only */
  vrf: string | null;
  tls: SyslogRemoteTls | null;
  format_include_timezone: boolean;
  format_octet_counted: boolean;
}

export interface SyslogFileEntry {
  filename: string;
  facilities: SyslogFacility[];
  archive_file: number | null;
  archive_size: number | null;
}

export interface SyslogUserEntry {
  username: string;
  facilities: SyslogFacility[];
}

export interface SyslogConfig {
  local_facilities: SyslogFacility[];
  preserve_fqdn: boolean;
  remote_hosts: SyslogRemoteHost[];
  console_facilities: SyslogFacility[];
  files: SyslogFileEntry[];
  users: SyslogUserEntry[];
  /** The VRF of every remote host (1.4 only). */
  vrf: string | null;
}

export interface SyslogMarker {
  interval: number | null;
  disabled: boolean;
}

/** The required server ``key`` is a secret and is never returned. */
export interface RadiusServer {
  server: string;
  port: number | null;
  priority: number | null;
  timeout: number | null;
  disable: boolean;
}

export interface RadiusConfig {
  servers: RadiusServer[];
  security_mode: string | null;
  source_addresses: string[];
  vrf: string | null;
}

/** The required server ``key`` is a secret and is never returned. */
export interface TacacsServer {
  server: string;
  port: number | null;
  disable: boolean;
}

export interface TacacsConfig {
  servers: TacacsServer[];
  security_mode: string | null;
  source_address: string | null;
  timeout: number | null;
  vrf: string | null;
}

export interface IpSettings {
  arp_ndp_table_size: number | null;
  disable_forwarding: boolean;
  import_tables: string[];
  multipath_ignore_unreachable: boolean;
  multipath_layer4_hashing: boolean;
  nht_no_resolve_via_default: boolean;
  tcp_mss_base: number | null;
  tcp_mss_floor: number | null;
  tcp_mss_probing: string | null;
}

export interface Ipv6Settings {
  disable_forwarding: boolean;
  multipath_layer4_hashing: boolean;
  nht_no_resolve_via_default: boolean;
  strict_dad: boolean;
  neighbor_table_size: number | null;
}

export interface ConntrackIgnoreRule {
  rule_id: string;
  ip_version: string;
  description: string | null;
  protocol: string | null;
  source_address: string | null;
  source_port: string | null;
  destination_address: string | null;
  destination_port: string | null;
  inbound_interface: string | null;
  /** Group name (a leading `!` inverts) by CLI leaf (`address-group`). */
  source_groups: Record<string, string>;
  destination_groups: Record<string, string>;
  /** `syn`, or `not syn` for a flag matched as not set. */
  tcp_flags: string[];
}

export interface ConntrackLogEntry {
  event: string;
  protocol: string;
}

export interface ConntrackLog {
  entries: ConntrackLogEntry[];
  level: string | null;
  queue_size: number | null;
  timestamp: boolean;
}

export interface ConntrackTcpTimeouts {
  close: number | null;
  close_wait: number | null;
  established: number | null;
  fin_wait: number | null;
  last_ack: number | null;
  syn_recv: number | null;
  syn_sent: number | null;
  time_wait: number | null;
}

export interface ConntrackUdpTimeouts {
  other: number | null;
  stream: number | null;
}

export interface ConntrackGlobalTimeouts {
  icmp: number | null;
  other: number | null;
  tcp: ConntrackTcpTimeouts;
  udp: ConntrackUdpTimeouts;
}

export interface ConntrackRuleUdpTimeouts {
  replied: number | null;
  unreplied: number | null;
}

export interface ConntrackTimeoutCustomRule {
  rule_id: string;
  ip_version: string;
  description: string | null;
  source_address: string | null;
  source_port: string | null;
  destination_address: string | null;
  destination_port: string | null;
  inbound_interface: string | null;
  tcp: ConntrackTcpTimeouts | null;
  udp: ConntrackRuleUdpTimeouts | null;
}

export interface NetflowServer {
  server: string;
  port: number | null;
  /** 1.5 only */
  source_address: string | null;
  /** 1.5 only */
  source_interface: string | null;
}

/** ``flow-accounting netflow timeout`` (1.4). */
export interface NetflowTimeouts {
  expiry_interval: number | null;
  flow_generic: number | null;
  icmp: number | null;
  max_active_life: number | null;
  tcp_fin: number | null;
  tcp_generic: number | null;
  tcp_rst: number | null;
  udp: number | null;
}

export interface NetflowConfig {
  /** ``0-255``, ``0-255:0-255`` or a u32. */
  engine_id: string | null;
  max_flows: number | null;
  sampling_rate: number | null;
  version: string | null;
  servers: NetflowServer[];
  /** 1.4 only */
  source_address: string | null;
  /** 1.4 only */
  timeouts: NetflowTimeouts | null;
  /** 1.5 only */
  active_timeout: number | null;
  /** 1.5 only */
  inactive_timeout: number | null;
}

export interface SflowServer {
  server: string;
  port: number | null;
}

/** ``flow-accounting sflow`` (1.4 only; null on 1.5): the leaves the ``flow_accounting_sflow_*`` ops write. */
export interface FlowAccountingSflow {
  agent_address: string | null;
  sampling_rate: number | null;
  source_address: string | null;
  servers: SflowServer[];
}

/** ``system sflow`` (both versions). */
export interface SflowConfig {
  agent_address: string | null;
  agent_interface: string | null;
  drop_monitor_limit: number | null;
  interfaces: string[];
  polling: number | null;
  sampling_rate: number | null;
  servers: SflowServer[];
  vrf: string | null;
  /** 1.5 only */
  enable_egress: boolean;
  /** 1.5 only */
  vpp: boolean;
}

export interface FlowAccountingConfig {
  interfaces: string[];
  enable_egress: boolean;
  vrf: string | null;
  netflow: NetflowConfig | null;
  /** 1.4 only: MiB. */
  buffer_size: number | null;
  /** 1.4 only: the in-memory table is off. */
  disable_imt: boolean;
  /** 1.4 only: bytes of each packet. */
  packet_length: number | null;
  /** 1.4 only */
  syslog_facility: string | null;
  /** 1.4 only */
  sflow: FlowAccountingSflow | null;
}

export interface TaskSchedulerTask {
  name: string;
  crontab_spec: string | null;
  interval: string | null;
  executable_path: string | null;
  executable_arguments: string | null;
}

export interface ConntrackConfig {
  modules: string[];
  table_size: number | null;
  hash_size: number | null;
  expect_table_size: number | null;
  tcp_loose: string | null;
  tcp_half_open_connections: number | null;
  tcp_max_retrans: number | null;
  flow_accounting: boolean;
}

export interface ConfigManagement {
  commit_revisions: number | null;
  /** A password is masked (`scheme://user:***@host/path`); send it back as is to name the location. */
  archive_locations: string[];
}

export interface StaticHostEntry {
  hostname: string;
  inet: string[];
  aliases: string[];
}

export interface ConsoleDevice {
  device: string;
  speed: string | null;
}

export interface SysctlParameter {
  parameter: string;
  value: string;
}

export interface WatchdogConfig {
  timeout: number | null;
  reboot_timeout: number | null;
  shutdown_timeout: number | null;
  module: string | null;
}

export interface FrrConfig {
  /** 1.5 only */
  profile: string | null;
  bmp: boolean;
  descriptors: number | null;
  irdp: boolean;
  snmp: string[];
}

export interface LcdConfig {
  device: string | null;
  model: string | null;
}

export interface AccelerationConfig {
  qat: boolean;
}

export interface KernelCpuOptions {
  disable_nmi_watchdog: boolean;
  isolate_cpus: string | null;
  nohz_full: string | null;
  rcu_no_cbs: string | null;
}

export interface HugepageSize {
  size: string;
  count: number | null;
}

export interface KernelMemoryOptions {
  default_hugepage_size: string | null;
  disable_numa_balancing: boolean;
  hugepage_sizes: HugepageSize[];
}

export interface KernelOptions {
  quiet: boolean;
  disable_mitigations: boolean;
  disable_power_saving: boolean;
  debug_wireguard: boolean;
  amd_pstate_driver: string | null;
  /** 1.5 only */
  disable_hpet: boolean;
  /** 1.5 only */
  disable_mce: boolean;
  /** 1.5 only */
  disable_softlockup: boolean;
  /** 1.5 only */
  cpu: KernelCpuOptions | null;
  /** 1.5 only */
  memory: KernelMemoryOptions | null;
}

/** Each leaf takes a number or ``auto``. */
export interface ResourceLimits {
  max_map_count: string | null;
  shmmax: string | null;
}

export interface SystemOptions {
  keyboard_layout: string | null;
  time_format: string | null;
  ctrl_alt_delete: string | null;
  startup_beep: boolean;
  disable_usb_autosuspend: boolean;
  reboot_on_panic: boolean;
  root_partition_auto_resize: boolean;
  /** Minutes (5-30), 1.5 only */
  reboot_on_upgrade_failure: number | null;
  kernel: KernelOptions | null;
  resource_limits: ResourceLimits | null;
  http_client: { source_address: string | null; source_interface: string | null } | null;
  ssh_client: { source_address: string | null; source_interface: string | null } | null;
}

export interface ProxyConfig {
  url: string | null;
  port: number | null;
  username: string | null;
  /** "***" when the device has a password; never the secret. */
  password: string | null;
}

export interface LogrotateConfig {
  max_size: number | null;
  rotate_count: number | null;
}

export interface LogsConfig {
  atop: LogrotateConfig | null;
  messages: LogrotateConfig | null;
}

export interface UpdateCheckConfig {
  url: string | null;
  auto_check: boolean;
}

export interface SystemConfig {
  hostname: string | null;
  domain_name: string | null;
  domain_search: string[];
  name_servers: string[];
  time_zone: string | null;
  performance: string[];
  login: LoginConfig;
  max_login_session: number | null;
  login_radius: RadiusConfig | null;
  login_tacacs: TacacsConfig | null;
  syslog: SyslogConfig;
  syslog_marker: SyslogMarker | null;
  conntrack: ConntrackConfig;
  conntrack_log: ConntrackLog | null;
  conntrack_ignore: ConntrackIgnoreRule[];
  conntrack_global_timeouts: ConntrackGlobalTimeouts | null;
  conntrack_timeout_custom: ConntrackTimeoutCustomRule[];
  ip: IpSettings | null;
  ipv6: Ipv6Settings | null;
  config_management: ConfigManagement;
  static_host_mapping: StaticHostEntry[];
  console_devices: ConsoleDevice[];
  console_powersave: boolean;
  sysctl_parameters: SysctlParameter[];
  watchdog: WatchdogConfig | null;
  wireless_country_code: string | null;
  frr: FrrConfig | null;
  lcd: LcdConfig | null;
  options: SystemOptions | null;
  proxy: ProxyConfig | null;
  logs: LogsConfig | null;
  update_check: UpdateCheckConfig | null;
  flow_accounting: FlowAccountingConfig | null;
  sflow: SflowConfig | null;
  task_scheduler: TaskSchedulerTask[];
  acceleration: AccelerationConfig | null;
}

// ============================================================================
// Archive files
// ============================================================================

export interface ArchiveFile {
  filename: string;
  modified: string | null;
  size: number | null;
}

export interface ArchiveFilesResponse {
  files: ArchiveFile[];
  /** As GET /config shows it: a password masked as `***`. */
  archive_location: string;
}

// ============================================================================
// Service
// ============================================================================

class SystemSettingsService {
  async getCapabilities(): Promise<SystemCapabilities> {
    return apiClient.get<SystemCapabilities>("/vyos/system/capabilities");
  }

  async getConfig(refresh = false): Promise<SystemConfig> {
    return apiClient.get<SystemConfig>("/vyos/system/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * One POST /batch: `itemName` binds the first parameter of every op (global ops ignore it).
   * A rejected commit throws its error as an ApiError.
   */
  private async batch(itemName: string, ops: BatchOp[]): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/system/batch", {
      item_name: itemName,
      operations: ops,
    });
    return throwIfFailed(result);
  }

  /**
   * Every write goes through here: nothing to send is a success without a request (the route
   * answers an empty batch with a 500), and deletes go before sets in the one commit.
   */
  private async send(itemName: string, ops: BatchOp[]): Promise<VyOSResponse> {
    if (ops.length === 0) return { success: true };
    return this.batch(itemName, deletesFirst(ops));
  }

  // --------------------------------------------------------------------------
  // General: hostname, domain, time zone, name servers, domain search, performance
  // --------------------------------------------------------------------------

  /** One commit of every changed general leaf, performance included (an untouched save sends nothing). */
  async saveGeneral(before: GeneralValues, after: GeneralValues, performanceMulti: boolean): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, generalOps(before, after, performanceMulti));
  }

  // --------------------------------------------------------------------------
  // Login / Users
  // --------------------------------------------------------------------------

  async createUser(username: string, values: LoginUserValues): Promise<VyOSResponse> {
    return this.send(username, userCreateOps(values));
  }

  /** Sets only what changed; a blank password keeps the stored one. */
  async updateUser(user: LoginUser, values: LoginUserValues): Promise<VyOSResponse> {
    return this.send(user.username, userUpdateOps(user, values));
  }

  async deleteUser(username: string): Promise<VyOSResponse> {
    return this.send(username, [{ op: "delete_login_user" }]);
  }

  async addSshKey(username: string, keyName: string, keyType: string, keyData: string, options = ""): Promise<VyOSResponse> {
    return this.send(username, sshKeyAddOps(keyName, keyType, keyData, options));
  }

  /** Edit of a stored key: the type and options when they changed, the key body only when a new one is given. */
  async updateSshKey(
    username: string, key: LoginSshKey, keyType: string, keyData: string, options: string,
  ): Promise<VyOSResponse> {
    return this.send(username, sshKeyUpdateOps(key, keyType, keyData, options));
  }

  async deleteSshKey(username: string, keyName: string): Promise<VyOSResponse> {
    return this.send(username, [{ op: "delete_user_public_key", value: keyName }]);
  }

  /** Login timeout, max sessions and both banners in one commit; a cleared field deletes its leaf. */
  async saveLoginSettings(before: LoginSettingsValues, after: LoginSettingsValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, loginSettingsOps(before, after));
  }

  /** Operator group (1.5): create (before null) or edit its allow list; the group is removed with Delete. */
  async saveOperatorGroup(name: string, before: string[] | null, after: string[]): Promise<VyOSResponse> {
    return this.send(name, operatorGroupOps(before, after));
  }

  async deleteOperatorGroup(name: string): Promise<VyOSResponse> {
    return this.send(name, [{ op: "delete_operator_group" }]);
  }

  // --------------------------------------------------------------------------
  // Static host mapping
  // --------------------------------------------------------------------------

  /**
   * Create (before null) or edit a host: new addresses are set and removed ones deleted in the same
   * commit (the save check keeps one address), aliases diffed. Never a delete-and-recreate.
   */
  async saveStaticHost(hostname: string, before: StaticHostValues | null, after: StaticHostValues): Promise<VyOSResponse> {
    return this.send(hostname, staticHostOps(before, after));
  }

  async deleteStaticHost(hostname: string): Promise<VyOSResponse> {
    return this.send(hostname, [{ op: "delete_static_host" }]);
  }

  // --------------------------------------------------------------------------
  // Config management. Locations come back masked (`user:***@`); the routes and the delete op take
  // the masked string as shown and resolve it on the router.
  // --------------------------------------------------------------------------

  async saveConfigManagement(before: ConfigManagementValues, after: ConfigManagementValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, configManagementOps(before, after));
  }

  /** Needs the real URL: a value holding the mask is refused (the save check stops it first). */
  async addArchiveLocation(url: string): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, [{ op: "add_commit_archive_location", value: url }]);
  }

  /** One location, as GET /config shows it (masked); the rest of ``commit-archive`` stays. */
  async deleteArchiveLocation(location: string): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, [{ op: "delete_commit_archive_location", value: location }]);
  }

  /** Removes ``commit-archive`` with every location and its other leaves. */
  async deleteCommitArchive(): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, [{ op: "delete_commit_archive" }]);
  }

  async listArchiveFiles(archiveLocation: string): Promise<ArchiveFilesResponse> {
    return apiClient.get<ArchiveFilesResponse>("/vyos/system/config/archive-files", {
      archive_location: archiveLocation,
    });
  }

  async getArchiveDiff(archiveLocation: string, filename: string): Promise<ConfigDiff> {
    return apiClient.get<ConfigDiff>("/vyos/system/config/archive-diff", {
      archive_location: archiveLocation,
      filename,
    });
  }

  async restoreFromArchive(archiveLocation: string, filename: string): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/system/config/restore", {
      archive_location: archiveLocation,
      filename,
    });
    return throwIfFailed(result);
  }

  // --------------------------------------------------------------------------
  // Sysctl parameters
  // --------------------------------------------------------------------------

  async setSysctlParameter(param: string, value: string): Promise<VyOSResponse> {
    return this.send(param, [{ op: "set_sysctl_parameter", value }]);
  }

  async deleteSysctlParameter(param: string): Promise<VyOSResponse> {
    return this.send(param, [{ op: "delete_sysctl_parameter" }]);
  }

  // --------------------------------------------------------------------------
  // Watchdog, wireless, FRR (one commit per card)
  // --------------------------------------------------------------------------

  async saveWatchdog(before: WatchdogValues, after: WatchdogValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, watchdogOps(before, after));
  }

  async saveWirelessCountryCode(before: string, after: string): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, wirelessOps(before, after));
  }

  async saveFrr(before: FrrValues, after: FrrValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, frrOps(before, after));
  }

  // --------------------------------------------------------------------------
  // Console devices (one entry per request: the device is the item)
  // --------------------------------------------------------------------------

  async setConsoleSpeed(device: string, speed: string): Promise<VyOSResponse> {
    return this.send(device, [{ op: "set_console_speed", value: speed }]);
  }

  async deleteConsoleSpeed(device: string): Promise<VyOSResponse> {
    return this.send(device, [{ op: "delete_console_speed" }]);
  }

  async deleteConsoleDevice(device: string): Promise<VyOSResponse> {
    return this.send(device, [{ op: "delete_console_device" }]);
  }

  // --------------------------------------------------------------------------
  // System options and kernel options (one commit per card)
  // --------------------------------------------------------------------------

  async saveSystemOptions(before: SystemOptionValues, after: SystemOptionValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, systemOptionOps(before, after));
  }

  async saveKernelOptions(before: KernelValues, after: KernelValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, kernelOps(before, after));
  }

  /** A new hugepage size with its page count (the size is the item). */
  async addHugepageSize(size: string, count: string): Promise<VyOSResponse> {
    return this.send(size, [
      { op: "set_option_kernel_memory_hugepage_size" },
      { op: "set_option_kernel_memory_hugepage_count", value: count },
    ]);
  }

  async setHugepageCount(size: string, count: string): Promise<VyOSResponse> {
    return this.send(size, [{ op: "set_option_kernel_memory_hugepage_count", value: count }]);
  }

  async deleteHugepageSize(size: string): Promise<VyOSResponse> {
    return this.send(size, [{ op: "delete_option_kernel_memory_hugepage_size" }]);
  }

  // --------------------------------------------------------------------------
  // LCD, logs, update check, proxy (one commit per card)
  // --------------------------------------------------------------------------

  async saveLcd(before: LcdValues, after: LcdValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, lcdOps(before, after));
  }

  async saveLogs(before: LogsValues, after: LogsValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, logsOps(before, after));
  }

  async saveUpdateCheck(before: UpdateCheckValues, after: UpdateCheckValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, updateCheckOps(before, after));
  }

  async saveProxy(before: ProxyValues, after: ProxyValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, proxyOps(before, after));
  }

  // --------------------------------------------------------------------------
  // RADIUS
  // --------------------------------------------------------------------------

  /** Create (before null) or edit one server: changed leaves set, cleared ones deleted, a blank key kept. */
  async saveRadiusServer(server: string, before: RadiusServer | null, after: AuthServerValues): Promise<VyOSResponse> {
    return this.send(server, radiusServerOps(before, after));
  }

  async deleteRadiusServer(server: string): Promise<VyOSResponse> {
    return this.send(server, [{ op: "delete_radius_server" }]);
  }

  /** Removes ``system login radius`` with every server and setting. */
  async deleteRadius(): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, [{ op: "delete_radius" }]);
  }

  async saveRadiusGlobal(before: RadiusGlobalValues, after: RadiusGlobalValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, radiusGlobalOps(before, after));
  }

  // --------------------------------------------------------------------------
  // TACACS
  // --------------------------------------------------------------------------

  /** Create (before null) or edit one server: changed leaves set, cleared ones deleted, a blank key kept. */
  async saveTacacsServer(server: string, before: TacacsServer | null, after: AuthServerValues): Promise<VyOSResponse> {
    return this.send(server, tacacsServerOps(before, after));
  }

  async deleteTacacsServer(server: string): Promise<VyOSResponse> {
    return this.send(server, [{ op: "delete_tacacs_server" }]);
  }

  /** Removes ``system login tacacs`` with every server and setting. */
  async deleteTacacs(): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, [{ op: "delete_tacacs" }]);
  }

  async saveTacacsGlobal(before: TacacsGlobalValues, after: TacacsGlobalValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, tacacsGlobalOps(before, after));
  }

  // --------------------------------------------------------------------------
  // IP settings (one commit per card; import tables are entries)
  // --------------------------------------------------------------------------

  async saveIpSettings(before: IpValues, after: IpValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, ipOps(before, after));
  }

  async saveIpv6Settings(before: Ipv6Values, after: Ipv6Values): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, ipv6Ops(before, after));
  }

  async addIpImportTable(table: string): Promise<VyOSResponse> {
    return this.send(table, [{ op: "set_ip_import_table" }]);
  }

  async deleteIpImportTable(table: string): Promise<VyOSResponse> {
    return this.send(table, [{ op: "delete_ip_import_table" }]);
  }

  // --------------------------------------------------------------------------
  // Task Scheduler
  // --------------------------------------------------------------------------

  /** Create (before null) or edit a task; switching interval and crontab-spec deletes first in one commit. */
  async saveTask(name: string, before: TaskSchedulerTask | null, after: TaskValues): Promise<VyOSResponse> {
    return this.send(name, taskOps(before, after));
  }

  async deleteTask(name: string): Promise<VyOSResponse> {
    return this.send(name, [{ op: "delete_task_scheduler_task" }]);
  }

  // --------------------------------------------------------------------------
  // Syslog
  // --------------------------------------------------------------------------

  async setSyslogFacility(target: SyslogFacilityTarget, facility: string, level: string): Promise<VyOSResponse> {
    const op = target === "local" ? "set_syslog_local_facility" : "set_syslog_console_facility";
    return this.send(facility, [{ op, value: level }]);
  }

  /** The last local facility takes the local target node with it, unless something else sits below it. */
  async removeSyslogFacility(target: SyslogFacilityTarget, facility: string, config: SystemConfig): Promise<VyOSResponse> {
    if (target === "console") return this.send(facility, [{ op: "delete_syslog_console_facility" }]);
    if (syslogLocalRemovesNode(config, facility)) return this.send(GLOBAL_ITEM, [{ op: "delete_syslog_local" }]);
    return this.send(facility, [{ op: "delete_syslog_local_facility" }]);
  }

  async saveSyslogSettings(
    before: SyslogSettingsValues,
    after: SyslogSettingsValues,
    markerDisableNode: boolean,
  ): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, syslogSettingsOps(before, after, markerDisableNode));
  }

  async saveSyslogTarget(kind: SyslogTargetKind, before: SyslogTargetValues | null, after: SyslogTargetValues): Promise<VyOSResponse> {
    return this.send((before?.name ?? after.name).trim(), syslogTargetOps(kind, before, after));
  }

  async deleteSyslogTarget(kind: SyslogTargetKind, name: string): Promise<VyOSResponse> {
    return this.send(name, syslogTargetRemoveOps(kind));
  }

  // --------------------------------------------------------------------------
  // Conntrack
  // --------------------------------------------------------------------------

  async setConntrackModule(module: string, enable: boolean): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, [{ op: enable ? "add_conntrack_module" : "delete_conntrack_module", value: module }]);
  }

  async saveConntrackSizes(before: ConntrackSizesValues, after: ConntrackSizesValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, conntrackSizesOps(before, after));
  }

  async saveConntrackTcp(before: ConntrackTcpValues, after: ConntrackTcpValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, conntrackTcpOps(before, after));
  }

  async saveConntrackLog(before: ConntrackLogValues, after: ConntrackLogValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, conntrackLogOps(before, after));
  }

  async setConntrackLogEvent(event: string, protocol: string, add: boolean): Promise<VyOSResponse> {
    const op = add ? "set_conntrack_log_event" : "delete_conntrack_log_event";
    return this.send(GLOBAL_ITEM, [{ op, value: `${event},${protocol}` }]);
  }

  async saveConntrackTimeouts(before: ConntrackTimeoutsValues, after: ConntrackTimeoutsValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, conntrackTimeoutsOps(before, after));
  }

  /** New rule (before null) or edited rule: one request for the rule's family. */
  async saveConntrackRule(kind: ConntrackRuleKind, before: ConntrackRuleValues | null, after: ConntrackRuleValues): Promise<VyOSResponse> {
    return this.send(after.family, conntrackRuleOps(kind, before, after));
  }

  async deleteConntrackRule(kind: ConntrackRuleKind, family: string, rule: string): Promise<VyOSResponse> {
    return this.send(family, conntrackRuleDeleteOps(kind, rule));
  }

  /**
   * The router renumbers one table of one family to `order` (every configured rule number, once) in
   * one commit, re-creating each moved rule from its own subtree, children the screen does not show
   * included.
   */
  async reorderConntrackRules(table: ConntrackRuleKind, family: string, order: string[]): Promise<VyOSResponse> {
    return throwIfFailed(await apiClient.post<VyOSResponse>("/vyos/system/conntrack/reorder", { table, family, order }));
  }

  // --------------------------------------------------------------------------
  // Flow accounting, NetFlow, 1.4 flow-accounting sFlow
  // --------------------------------------------------------------------------

  /**
   * New flow accounting: the interfaces with the first NetFlow collector in one commit, or the
   * interfaces alone (collector null) where NetFlow is optional. Global ops ignore the item, so the
   * interfaces ride in the server's request.
   */
  async createFlowAccounting(interfaces: string[], collector: CollectorValues | null, serverNodes: NetflowServerNodes): Promise<VyOSResponse> {
    const item = collector ? collector.server.trim() : GLOBAL_ITEM;
    return this.send(item, flowAccountingSetupOps(interfaces, collector, serverNodes));
  }

  async saveFlowAccounting(before: FlowAccountingValues, after: FlowAccountingValues, nodes: FlowAccountingNodes): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, flowAccountingOps(before, after, nodes));
  }

  /** Removes ``system flow-accounting`` with NetFlow (and the 1.4 flow-accounting sFlow). */
  async deleteFlowAccounting(): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, [{ op: "delete_flow_accounting" }]);
  }

  async saveNetflow(before: NetflowValues, after: NetflowValues, nodes: NetflowNodes): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, netflowOps(before, after, nodes));
  }

  async saveNetflowServer(before: CollectorValues | null, after: CollectorValues, serverNodes: NetflowServerNodes): Promise<VyOSResponse> {
    return this.send((before?.server ?? after.server).trim(), netflowServerOps(before, after, serverNodes));
  }

  /** The last collector takes NetFlow (1.4) or all of flow accounting (1.5) with it; see `netflowServerRemoval`. */
  async deleteNetflowServer(config: SystemConfig, server: string, netflowOptional: boolean): Promise<VyOSResponse> {
    const removal = netflowServerRemoval(config, server, netflowOptional);
    if (removal === "flowAccounting") return this.deleteFlowAccounting();
    if (removal === "netflow") return this.send(GLOBAL_ITEM, exportRemoveOps(config, "netflow"));
    return this.send(server, [{ op: "delete_flow_accounting_netflow_server" }]);
  }

  async saveFlowAccountingSflow(before: FlowAccountingSflowValues, after: FlowAccountingSflowValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, flowAccountingSflowOps(before, after));
  }

  async saveFlowAccountingSflowServer(before: CollectorValues | null, after: CollectorValues): Promise<VyOSResponse> {
    return this.send((before?.server ?? after.server).trim(), flowAccountingSflowServerOps(before, after));
  }

  /** The last collector takes ``flow-accounting sflow`` with it (its own leaves included). */
  async deleteFlowAccountingSflowServer(config: SystemConfig, server: string): Promise<VyOSResponse> {
    if (faSflowServerRemovesSflow(config, server)) return this.send(GLOBAL_ITEM, exportRemoveOps(config, "sflow"));
    return this.send(server, [{ op: "delete_flow_accounting_sflow_server" }]);
  }

  // --------------------------------------------------------------------------
  // sFlow (`system sflow`)
  // --------------------------------------------------------------------------

  /** New ``system sflow``: the interfaces and VPP sampling (1.5) with the first collector in one commit. */
  async createSflow(interfaces: string[], vpp: boolean, collector: CollectorValues): Promise<VyOSResponse> {
    return this.send(collector.server.trim(), sflowSetupOps(interfaces, vpp, collector));
  }

  async saveSflow(before: SflowValues, after: SflowValues, nodes: SflowNodes): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, sflowOps(before, after, nodes));
  }

  async saveSflowServer(before: CollectorValues | null, after: CollectorValues): Promise<VyOSResponse> {
    return this.send((before?.server ?? after.server).trim(), sflowServerOps(before, after));
  }

  /** The last collector takes ``system sflow`` with it. */
  async deleteSflowServer(config: SystemConfig, server: string): Promise<VyOSResponse> {
    if (sflowServerRemovesSflow(config, server)) return this.deleteSflow();
    return this.send(server, [{ op: "delete_sflow_server" }]);
  }

  /** Removes ``system sflow``. */
  async deleteSflow(): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, [{ op: "delete_sflow" }]);
  }
}

export const systemSettingsService = new SystemSettingsService();
