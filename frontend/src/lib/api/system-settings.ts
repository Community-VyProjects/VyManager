import { apiClient } from "./client";
import type { ConfigDiff } from "./config";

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

export interface PerformanceOption {
  value: string;
  label: string;
  description: string;
}

export interface SystemCapabilities {
  syslog: {
    local_target: string;
    remote_target: string;
    supports_console: boolean;
    supports_file: boolean;
    supports_user: boolean;
    supports_marker_disable: boolean;
    supports_remote_format: boolean;
    facilities: string[];
    levels: string[];
  };
  conntrack: {
    available_modules: string[];
    supports_global_timeouts: boolean;
  };
  login: {
    supports_operator_group: boolean;
  };
  features: {
    watchdog: { supported: boolean };
    wireless: { supported: boolean };
    frr_profile: { supported: boolean; profiles: string[] };
    resource_limits: { supported: boolean };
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
    conntrack_tcp_states: string[];
    conntrack_rule_udp_states: string[];
    conntrack_timeout_udp_states: string[];
    console_speeds: string[];
    frr_snmp_daemons: string[];
    table_sizes: string[];
    tcp_mss_probing: string[];
    lcd_models: string[];
    keyboard_layouts: string[];
    time_formats: string[];
    ctrl_alt_delete_actions: string[];
    amd_pstate_drivers: string[];
    hugepage_sizes: string[];
    netflow_versions: string[];
    wireless_country_codes: string[];
    /** ``option performance`` CLI values (1.4: throughput, latency; 1.5: five others). */
    performance_profiles: string[];
  };
  /** ``{min, max}`` of each numeric leaf the builder checks on this version (lab val_help/syntax ranges). */
  ranges: Record<string, { min: number; max: number }>;
  /** True where ``system option performance`` takes several profiles (1.5); false: one (1.4). */
  performance_multi: boolean;
}

// ============================================================================
// Config types
// ============================================================================

export interface LoginSshKey {
  key_name: string;
  key_type: string | null;
}

export interface LoginUser {
  username: string;
  full_name: string | null;
  has_password: boolean;
  ssh_keys: LoginSshKey[];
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

export interface SyslogRemoteHost {
  host: string;
  facilities: SyslogFacility[];
  port: number | null;
  protocol: string | null;
  format_include_timezone: boolean;
  format_octet_counted: boolean;
}

export interface SyslogFileEntry {
  filename: string;
  facilities: SyslogFacility[];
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
  rule_id: number;
  ip_version: string;
  description: string | null;
  protocol: string | null;
  source_address: string | null;
  source_port: string | null;
  destination_address: string | null;
  destination_port: string | null;
  inbound_interface: string | null;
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
  rule_id: number;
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

/** ``flow-accounting netflow timeout`` (1.4, read only). */
export interface NetflowTimeouts {
  expiry_interval: number | null;
  flow_generic: number | null;
  icmp: number | null;
  max_active_life: number | null;
  tcp_fin: number | null;
  tcp_generic: number | null;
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
}

export interface FlowAccountingConfig {
  interfaces: string[];
  enable_egress: boolean;
  vrf: string | null;
  netflow: NetflowConfig | null;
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
  /** Minutes (1-30), 1.5 only */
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
// Batch operation helper
// ============================================================================

export interface ArchiveFile {
  filename: string;
  modified: string | null;
  size: number | null;
}

export interface ArchiveFilesResponse {
  files: ArchiveFile[];
  archive_location: string;
}

interface BatchOp {
  op: string;
  value?: string | null;
}

/** General card fields as the form holds them ("" = unset). */
export interface GeneralValues {
  hostname: string;
  domainName: string;
  timeZone: string;
  nameServers: string[];
  domainSearch: string[];
  /** Performance profiles (`[]` = unset); at most one where `performance_multi` is false. */
  performance: string[];
}

/** Login user dialog fields; a blank password keeps the stored one. */
export interface LoginUserValues {
  fullName: string;
  password: string;
  /** The password is a crypt hash (``encrypted-password``), not plain text. */
  encrypted: boolean;
}

/** Login timeout / max sessions / banners as the form holds them ("" = unset). */
export interface LoginSettingsValues {
  timeout: string;
  maxSessions: string;
  preBanner: string;
  postBanner: string;
}

/** RADIUS or TACACS+ server dialog fields ("" = unset). The key is never loaded: blank keeps it. */
export interface AuthServerValues {
  key: string;
  port: string;
  /** RADIUS only */
  priority: string;
  /** RADIUS only */
  timeout: string;
  disable: boolean;
}

export interface RadiusGlobalValues {
  securityMode: string;
  sourceAddresses: string[];
  vrf: string;
}

export interface TacacsGlobalValues {
  securityMode: string;
  sourceAddress: string;
  timeout: string;
  vrf: string;
}

export interface StaticHostValues {
  inet: string[];
  aliases: string[];
}

/** Task dialog fields ("" = unset). */
export interface TaskValues {
  crontabSpec: string;
  interval: string;
  executablePath: string;
  executableArguments: string;
}

/** A loaded number or string leaf as form text. */
export function leafText(value: number | string | null | undefined): string {
  return value == null ? "" : String(value);
}

/** One single-value leaf: set when it changed to a value, delete when it was cleared. */
function leafDiffOps(
  ops: BatchOp[],
  before: string,
  after: string,
  setOp: string,
  deleteOp: string,
  trim = true,
): void {
  const next = trim ? after.trim() : after;
  if (next === before) return;
  if (!next.trim()) {
    if (before) ops.push({ op: deleteOp });
    return;
  }
  ops.push({ op: setOp, value: next });
}

/** A multi-value leaf: delete each removed entry, add each new one. */
function listDiffOps(ops: BatchOp[], before: string[], after: string[], addOp: string, deleteOp: string): void {
  for (const value of before) if (!after.includes(value)) ops.push({ op: deleteOp, value });
  for (const value of after) if (!before.includes(value)) ops.push({ op: addOp, value });
}

/** A flag leaf: set when turned on, delete when turned off. */
function flagDiffOps(ops: BatchOp[], before: boolean, after: boolean, setOp: string, deleteOp: string): void {
  if (after && !before) ops.push({ op: setOp });
  else if (!after && before) ops.push({ op: deleteOp });
}

function pushUserPassword(ops: BatchOp[], values: LoginUserValues): void {
  if (!values.password) return;
  ops.push({
    op: values.encrypted ? "set_user_encrypted_password" : "set_user_plaintext_password",
    value: values.password,
  });
}

/** Deletes before sets, so a switch between exclusive leaves (interval / crontab-spec) commits. */
function deletesFirst(ops: BatchOp[]): BatchOp[] {
  return [...ops.filter((o) => o.op.startsWith("delete_")), ...ops.filter((o) => !o.op.startsWith("delete_"))];
}

/**
 * Ops of a general card edit. Performance: one profile where `performanceMulti` is false (a set replaces
 * it, clearing deletes the leaf); several where it is true (a set adds one, a removed profile is deleted
 * by value, removing every profile deletes the leaf).
 */
export function generalOps(before: GeneralValues, after: GeneralValues, performanceMulti: boolean): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.hostname, after.hostname, "set_hostname", "delete_hostname");
  leafDiffOps(ops, before.domainName, after.domainName, "set_domain_name", "delete_domain_name");
  leafDiffOps(ops, before.timeZone, after.timeZone, "set_time_zone", "delete_time_zone");
  if (after.nameServers.length === 0 && before.nameServers.length > 0) {
    ops.push({ op: "delete_all_name_servers" });
  } else {
    listDiffOps(ops, before.nameServers, after.nameServers, "add_name_server", "delete_name_server");
  }
  listDiffOps(ops, before.domainSearch, after.domainSearch, "add_domain_search", "delete_domain_search");
  if (after.performance.length === 0) {
    if (before.performance.length > 0) ops.push({ op: "delete_performance" });
  } else if (performanceMulti) {
    listDiffOps(ops, before.performance, after.performance, "set_performance", "delete_performance_profile");
  } else {
    leafDiffOps(ops, before.performance[0] ?? "", after.performance[0], "set_performance", "delete_performance");
  }
  return ops;
}

// ----------------------------------------------------------------------------
// Advanced and IP settings cards: values as the form holds them ("" = unset) and the ops of an edit
// ----------------------------------------------------------------------------

/** The proxy password as GET /config returns it while one is stored; never sent back. */
export const PROXY_PASSWORD_MASK = "***";

export interface ConfigManagementValues {
  commitRevisions: string;
}

/** System options card: ``system option`` leaves plus the console powersave and QAT flags. */
export interface SystemOptionValues {
  keyboardLayout: string;
  timeFormat: string;
  ctrlAltDelete: string;
  startupBeep: boolean;
  disableUsbAutosuspend: boolean;
  rebootOnPanic: boolean;
  rootPartitionAutoResize: boolean;
  /** Minutes; only where ``option reboot-on-upgrade-failure`` exists. */
  rebootOnUpgradeFailure: string;
  httpSourceAddress: string;
  httpSourceInterface: string;
  sshSourceAddress: string;
  sshSourceInterface: string;
  consolePowersave: boolean;
  accelerationQat: boolean;
}

/** Kernel options card (``option kernel`` and ``option resource-limits``); hugepage sizes are entries. */
export interface KernelValues {
  quiet: boolean;
  disableMitigations: boolean;
  disablePowerSaving: boolean;
  debugWireguard: boolean;
  amdPstateDriver: string;
  disableHpet: boolean;
  disableMce: boolean;
  disableSoftlockup: boolean;
  disableNmiWatchdog: boolean;
  isolateCpus: string;
  nohzFull: string;
  rcuNoCbs: string;
  defaultHugepageSize: string;
  disableNumaBalancing: boolean;
  maxMapCount: string;
  shmmax: string;
}

export interface WatchdogValues {
  timeout: string;
  rebootTimeout: string;
  shutdownTimeout: string;
  module: string;
}

export interface FrrValues {
  profile: string;
  descriptors: string;
  bmp: boolean;
  irdp: boolean;
  snmp: string[];
}

export interface LcdValues {
  model: string;
  device: string;
}

export interface LogsValues {
  atopMaxSize: string;
  atopRotate: string;
  messagesMaxSize: string;
  messagesRotate: string;
}

export interface UpdateCheckValues {
  url: string;
  autoCheck: boolean;
}

/** The password holds the mask while one is stored: unchanged keeps it, cleared deletes it. */
export interface ProxyValues {
  url: string;
  port: string;
  username: string;
  password: string;
}

export interface IpValues {
  arpTableSize: string;
  disableForwarding: boolean;
  multipathIgnoreUnreachable: boolean;
  multipathLayer4Hashing: boolean;
  nhtNoResolveViaDefault: boolean;
  tcpMssBase: string;
  tcpMssFloor: string;
  tcpMssProbing: string;
}

export interface Ipv6Values {
  neighborTableSize: string;
  disableForwarding: boolean;
  multipathLayer4Hashing: boolean;
  nhtNoResolveViaDefault: boolean;
  strictDad: boolean;
}

export function configManagementValues(config: SystemConfig): ConfigManagementValues {
  return { commitRevisions: leafText(config.config_management.commit_revisions) };
}

export function configManagementOps(before: ConfigManagementValues, after: ConfigManagementValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.commitRevisions, after.commitRevisions, "set_commit_revisions", "delete_commit_revisions");
  return ops;
}

export function systemOptionValues(config: SystemConfig): SystemOptionValues {
  const o = config.options;
  return {
    keyboardLayout: leafText(o?.keyboard_layout),
    timeFormat: leafText(o?.time_format),
    ctrlAltDelete: leafText(o?.ctrl_alt_delete),
    startupBeep: o?.startup_beep ?? false,
    disableUsbAutosuspend: o?.disable_usb_autosuspend ?? false,
    rebootOnPanic: o?.reboot_on_panic ?? false,
    rootPartitionAutoResize: o?.root_partition_auto_resize ?? false,
    rebootOnUpgradeFailure: leafText(o?.reboot_on_upgrade_failure),
    httpSourceAddress: leafText(o?.http_client?.source_address),
    httpSourceInterface: leafText(o?.http_client?.source_interface),
    sshSourceAddress: leafText(o?.ssh_client?.source_address),
    sshSourceInterface: leafText(o?.ssh_client?.source_interface),
    consolePowersave: config.console_powersave,
    accelerationQat: config.acceleration?.qat ?? false,
  };
}

export function systemOptionOps(before: SystemOptionValues, after: SystemOptionValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.keyboardLayout, after.keyboardLayout, "set_option_keyboard_layout", "delete_option_keyboard_layout");
  leafDiffOps(ops, before.timeFormat, after.timeFormat, "set_option_time_format", "delete_option_time_format");
  leafDiffOps(ops, before.ctrlAltDelete, after.ctrlAltDelete, "set_option_ctrl_alt_delete", "delete_option_ctrl_alt_delete");
  flagDiffOps(ops, before.startupBeep, after.startupBeep, "set_option_startup_beep", "delete_option_startup_beep");
  flagDiffOps(ops, before.disableUsbAutosuspend, after.disableUsbAutosuspend, "set_option_disable_usb_autosuspend", "delete_option_disable_usb_autosuspend");
  flagDiffOps(ops, before.rebootOnPanic, after.rebootOnPanic, "set_option_reboot_on_panic", "delete_option_reboot_on_panic");
  flagDiffOps(ops, before.rootPartitionAutoResize, after.rootPartitionAutoResize, "set_option_root_partition_auto_resize", "delete_option_root_partition_auto_resize");
  leafDiffOps(ops, before.rebootOnUpgradeFailure, after.rebootOnUpgradeFailure, "set_option_reboot_on_upgrade_failure", "delete_option_reboot_on_upgrade_failure");
  leafDiffOps(ops, before.httpSourceAddress, after.httpSourceAddress, "set_option_http_client_source_address", "delete_option_http_client_source_address");
  leafDiffOps(ops, before.httpSourceInterface, after.httpSourceInterface, "set_option_http_client_source_interface", "delete_option_http_client_source_interface");
  leafDiffOps(ops, before.sshSourceAddress, after.sshSourceAddress, "set_option_ssh_client_source_address", "delete_option_ssh_client_source_address");
  leafDiffOps(ops, before.sshSourceInterface, after.sshSourceInterface, "set_option_ssh_client_source_interface", "delete_option_ssh_client_source_interface");
  flagDiffOps(ops, before.consolePowersave, after.consolePowersave, "set_console_powersave", "delete_console_powersave");
  flagDiffOps(ops, before.accelerationQat, after.accelerationQat, "set_acceleration_qat", "delete_acceleration_qat");
  return ops;
}

export function kernelValues(config: SystemConfig): KernelValues {
  const k = config.options?.kernel;
  const limits = config.options?.resource_limits;
  return {
    quiet: k?.quiet ?? false,
    disableMitigations: k?.disable_mitigations ?? false,
    disablePowerSaving: k?.disable_power_saving ?? false,
    debugWireguard: k?.debug_wireguard ?? false,
    amdPstateDriver: leafText(k?.amd_pstate_driver),
    disableHpet: k?.disable_hpet ?? false,
    disableMce: k?.disable_mce ?? false,
    disableSoftlockup: k?.disable_softlockup ?? false,
    disableNmiWatchdog: k?.cpu?.disable_nmi_watchdog ?? false,
    isolateCpus: leafText(k?.cpu?.isolate_cpus),
    nohzFull: leafText(k?.cpu?.nohz_full),
    rcuNoCbs: leafText(k?.cpu?.rcu_no_cbs),
    defaultHugepageSize: leafText(k?.memory?.default_hugepage_size),
    disableNumaBalancing: k?.memory?.disable_numa_balancing ?? false,
    maxMapCount: leafText(limits?.max_map_count),
    shmmax: leafText(limits?.shmmax),
  };
}

export function kernelOps(before: KernelValues, after: KernelValues): BatchOp[] {
  const ops: BatchOp[] = [];
  flagDiffOps(ops, before.quiet, after.quiet, "set_option_kernel_quiet", "delete_option_kernel_quiet");
  flagDiffOps(ops, before.disableMitigations, after.disableMitigations, "set_option_kernel_disable_mitigations", "delete_option_kernel_disable_mitigations");
  flagDiffOps(ops, before.disablePowerSaving, after.disablePowerSaving, "set_option_kernel_disable_power_saving", "delete_option_kernel_disable_power_saving");
  flagDiffOps(ops, before.debugWireguard, after.debugWireguard, "set_option_kernel_debug_wireguard", "delete_option_kernel_debug_wireguard");
  leafDiffOps(ops, before.amdPstateDriver, after.amdPstateDriver, "set_option_kernel_amd_pstate_driver", "delete_option_kernel_amd_pstate_driver");
  flagDiffOps(ops, before.disableHpet, after.disableHpet, "set_option_kernel_disable_hpet", "delete_option_kernel_disable_hpet");
  flagDiffOps(ops, before.disableMce, after.disableMce, "set_option_kernel_disable_mce", "delete_option_kernel_disable_mce");
  flagDiffOps(ops, before.disableSoftlockup, after.disableSoftlockup, "set_option_kernel_disable_softlockup", "delete_option_kernel_disable_softlockup");
  flagDiffOps(ops, before.disableNmiWatchdog, after.disableNmiWatchdog, "set_option_kernel_cpu_disable_nmi_watchdog", "delete_option_kernel_cpu_disable_nmi_watchdog");
  leafDiffOps(ops, before.isolateCpus, after.isolateCpus, "set_option_kernel_cpu_isolate", "delete_option_kernel_cpu_isolate");
  leafDiffOps(ops, before.nohzFull, after.nohzFull, "set_option_kernel_cpu_nohz_full", "delete_option_kernel_cpu_nohz_full");
  leafDiffOps(ops, before.rcuNoCbs, after.rcuNoCbs, "set_option_kernel_cpu_rcu_no_cbs", "delete_option_kernel_cpu_rcu_no_cbs");
  leafDiffOps(ops, before.defaultHugepageSize, after.defaultHugepageSize, "set_option_kernel_memory_default_hugepage_size", "delete_option_kernel_memory_default_hugepage_size");
  flagDiffOps(ops, before.disableNumaBalancing, after.disableNumaBalancing, "set_option_kernel_memory_disable_numa_balancing", "delete_option_kernel_memory_disable_numa_balancing");
  leafDiffOps(ops, before.maxMapCount, after.maxMapCount, "set_option_resource_limits_max_map_count", "delete_option_resource_limits_max_map_count");
  leafDiffOps(ops, before.shmmax, after.shmmax, "set_option_resource_limits_shmmax", "delete_option_resource_limits_shmmax");
  return ops;
}

export function watchdogValues(config: SystemConfig): WatchdogValues {
  const w = config.watchdog;
  return {
    timeout: leafText(w?.timeout),
    rebootTimeout: leafText(w?.reboot_timeout),
    shutdownTimeout: leafText(w?.shutdown_timeout),
    module: leafText(w?.module),
  };
}

export function watchdogOps(before: WatchdogValues, after: WatchdogValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.timeout, after.timeout, "set_watchdog_timeout", "delete_watchdog_timeout");
  leafDiffOps(ops, before.rebootTimeout, after.rebootTimeout, "set_watchdog_reboot_timeout", "delete_watchdog_reboot_timeout");
  leafDiffOps(ops, before.shutdownTimeout, after.shutdownTimeout, "set_watchdog_shutdown_timeout", "delete_watchdog_shutdown_timeout");
  leafDiffOps(ops, before.module, after.module, "set_watchdog_module", "delete_watchdog_module");
  return ops;
}

export function wirelessOps(before: string, after: string): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before, after, "set_wireless_country_code", "delete_wireless_country_code");
  return ops;
}

export function frrValues(config: SystemConfig): FrrValues {
  const f = config.frr;
  return {
    profile: leafText(f?.profile),
    descriptors: leafText(f?.descriptors),
    bmp: f?.bmp ?? false,
    irdp: f?.irdp ?? false,
    snmp: f?.snmp ?? [],
  };
}

export function frrOps(before: FrrValues, after: FrrValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.profile, after.profile, "set_frr_profile", "delete_frr_profile");
  leafDiffOps(ops, before.descriptors, after.descriptors, "set_frr_descriptors", "delete_frr_descriptors");
  flagDiffOps(ops, before.bmp, after.bmp, "set_frr_bmp", "delete_frr_bmp");
  flagDiffOps(ops, before.irdp, after.irdp, "set_frr_irdp", "delete_frr_irdp");
  listDiffOps(ops, before.snmp, after.snmp, "set_frr_snmp_daemon", "delete_frr_snmp_daemon");
  return ops;
}

export function lcdValues(config: SystemConfig): LcdValues {
  return { model: leafText(config.lcd?.model), device: leafText(config.lcd?.device) };
}

/** Clearing both leaves deletes ``system lcd`` itself, so no empty node stays behind. */
export function lcdOps(before: LcdValues, after: LcdValues): BatchOp[] {
  if ((before.model || before.device) && !after.model.trim() && !after.device.trim()) {
    return [{ op: "delete_lcd" }];
  }
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.model, after.model, "set_lcd_model", "delete_lcd_model");
  leafDiffOps(ops, before.device, after.device, "set_lcd_device", "delete_lcd_device");
  return ops;
}

export function logsValues(config: SystemConfig): LogsValues {
  return {
    atopMaxSize: leafText(config.logs?.atop?.max_size),
    atopRotate: leafText(config.logs?.atop?.rotate_count),
    messagesMaxSize: leafText(config.logs?.messages?.max_size),
    messagesRotate: leafText(config.logs?.messages?.rotate_count),
  };
}

export function logsOps(before: LogsValues, after: LogsValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.atopMaxSize, after.atopMaxSize, "set_logrotate_atop_max_size", "delete_logrotate_atop_max_size");
  leafDiffOps(ops, before.atopRotate, after.atopRotate, "set_logrotate_atop_rotate", "delete_logrotate_atop_rotate");
  leafDiffOps(ops, before.messagesMaxSize, after.messagesMaxSize, "set_logrotate_messages_max_size", "delete_logrotate_messages_max_size");
  leafDiffOps(ops, before.messagesRotate, after.messagesRotate, "set_logrotate_messages_rotate", "delete_logrotate_messages_rotate");
  return ops;
}

export function updateCheckValues(config: SystemConfig): UpdateCheckValues {
  return { url: leafText(config.update_check?.url), autoCheck: config.update_check?.auto_check ?? false };
}

export function updateCheckOps(before: UpdateCheckValues, after: UpdateCheckValues): BatchOp[] {
  const ops: BatchOp[] = [];
  flagDiffOps(ops, before.autoCheck, after.autoCheck, "set_update_check_auto_check", "delete_update_check_auto_check");
  leafDiffOps(ops, before.url, after.url, "set_update_check_url", "delete_update_check_url");
  return ops;
}

export function proxyValues(config: SystemConfig): ProxyValues {
  const p = config.proxy;
  return {
    url: leafText(p?.url),
    port: leafText(p?.port),
    username: leafText(p?.username),
    password: leafText(p?.password),
  };
}

/** Clearing every field deletes ``system proxy``; the loaded mask is never sent back. */
export function proxyOps(before: ProxyValues, after: ProxyValues): BatchOp[] {
  const had = Boolean(before.url || before.port || before.username || before.password);
  if (had && !after.url.trim() && !after.port.trim() && !after.username.trim() && !after.password.trim()) {
    return [{ op: "delete_proxy" }];
  }
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.url, after.url, "set_proxy_url", "delete_proxy_url");
  leafDiffOps(ops, before.port, after.port, "set_proxy_port", "delete_proxy_port");
  leafDiffOps(ops, before.username, after.username, "set_proxy_username", "delete_proxy_username");
  if (after.password !== PROXY_PASSWORD_MASK) {
    leafDiffOps(ops, before.password, after.password, "set_proxy_password", "delete_proxy_password", false);
  }
  return ops;
}

export function ipValues(config: SystemConfig): IpValues {
  const ip = config.ip;
  return {
    arpTableSize: leafText(ip?.arp_ndp_table_size),
    disableForwarding: ip?.disable_forwarding ?? false,
    multipathIgnoreUnreachable: ip?.multipath_ignore_unreachable ?? false,
    multipathLayer4Hashing: ip?.multipath_layer4_hashing ?? false,
    nhtNoResolveViaDefault: ip?.nht_no_resolve_via_default ?? false,
    tcpMssBase: leafText(ip?.tcp_mss_base),
    tcpMssFloor: leafText(ip?.tcp_mss_floor),
    tcpMssProbing: leafText(ip?.tcp_mss_probing),
  };
}

export function ipOps(before: IpValues, after: IpValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.arpTableSize, after.arpTableSize, "set_ip_arp_table_size", "delete_ip_arp_table_size");
  flagDiffOps(ops, before.disableForwarding, after.disableForwarding, "set_ip_disable_forwarding", "delete_ip_disable_forwarding");
  flagDiffOps(ops, before.multipathIgnoreUnreachable, after.multipathIgnoreUnreachable, "set_ip_multipath_ignore_unreachable", "delete_ip_multipath_ignore_unreachable");
  flagDiffOps(ops, before.multipathLayer4Hashing, after.multipathLayer4Hashing, "set_ip_multipath_layer4_hashing", "delete_ip_multipath_layer4_hashing");
  flagDiffOps(ops, before.nhtNoResolveViaDefault, after.nhtNoResolveViaDefault, "set_ip_nht_no_resolve_via_default", "delete_ip_nht_no_resolve_via_default");
  leafDiffOps(ops, before.tcpMssBase, after.tcpMssBase, "set_ip_tcp_mss_base", "delete_ip_tcp_mss_base");
  leafDiffOps(ops, before.tcpMssFloor, after.tcpMssFloor, "set_ip_tcp_mss_floor", "delete_ip_tcp_mss_floor");
  leafDiffOps(ops, before.tcpMssProbing, after.tcpMssProbing, "set_ip_tcp_mss_probing", "delete_ip_tcp_mss_probing");
  return ops;
}

export function ipv6Values(config: SystemConfig): Ipv6Values {
  const ip = config.ipv6;
  return {
    neighborTableSize: leafText(ip?.neighbor_table_size),
    disableForwarding: ip?.disable_forwarding ?? false,
    multipathLayer4Hashing: ip?.multipath_layer4_hashing ?? false,
    nhtNoResolveViaDefault: ip?.nht_no_resolve_via_default ?? false,
    strictDad: ip?.strict_dad ?? false,
  };
}

export function ipv6Ops(before: Ipv6Values, after: Ipv6Values): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.neighborTableSize, after.neighborTableSize, "set_ipv6_neighbor_table_size", "delete_ipv6_neighbor_table_size");
  flagDiffOps(ops, before.disableForwarding, after.disableForwarding, "set_ipv6_disable_forwarding", "delete_ipv6_disable_forwarding");
  flagDiffOps(ops, before.multipathLayer4Hashing, after.multipathLayer4Hashing, "set_ipv6_multipath_layer4_hashing", "delete_ipv6_multipath_layer4_hashing");
  flagDiffOps(ops, before.nhtNoResolveViaDefault, after.nhtNoResolveViaDefault, "set_ipv6_nht_no_resolve_via_default", "delete_ipv6_nht_no_resolve_via_default");
  flagDiffOps(ops, before.strictDad, after.strictDad, "set_ipv6_strict_dad", "delete_ipv6_strict_dad");
  return ops;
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

  private async batch(itemName: string, ops: BatchOp[]): Promise<VyOSResponse> {
    return apiClient.post<VyOSResponse>("/vyos/system/batch", {
      item_name: itemName,
      operations: ops,
    });
  }

  // --------------------------------------------------------------------------
  // General: hostname, domain, time zone, name servers, domain search, performance
  // --------------------------------------------------------------------------

  /** One commit of every changed general leaf, performance included (an untouched save sends nothing). */
  async saveGeneral(before: GeneralValues, after: GeneralValues, performanceMulti: boolean): Promise<VyOSResponse> {
    return this.globalBatch(generalOps(before, after, performanceMulti));
  }

  // --------------------------------------------------------------------------
  // Login / Users
  // --------------------------------------------------------------------------

  async createUser(username: string, values: LoginUserValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [{ op: "set_login_user" }];
    if (values.fullName.trim()) ops.push({ op: "set_user_full_name", value: values.fullName.trim() });
    pushUserPassword(ops, values);
    return this.batch(username, ops);
  }

  /** Sets only what changed; a blank password keeps the stored one. */
  async updateUser(user: LoginUser, values: LoginUserValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    leafDiffOps(ops, user.full_name ?? "", values.fullName, "set_user_full_name", "delete_user_full_name");
    pushUserPassword(ops, values);
    if (ops.length === 0) return { success: true };
    return this.batch(user.username, ops);
  }

  async deleteUser(username: string): Promise<VyOSResponse> {
    return this.batch(username, [{ op: "delete_login_user" }]);
  }

  async addSshKey(
    username: string,
    keyName: string,
    keyType: string,
    keyData: string,
  ): Promise<VyOSResponse> {
    const ops: BatchOp[] = [
      { op: "set_user_public_key_type", value: `${keyName},${keyType}` },
      { op: "set_user_public_key", value: `${keyName},${keyData}` },
    ];
    return this.batch(username, ops);
  }

  /** Edit of a stored key: the type when it changed, the key body only when a new one is given. */
  async updateSshKey(
    username: string,
    key: LoginSshKey,
    keyType: string,
    keyData: string,
  ): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    if (keyType && keyType !== (key.key_type ?? "")) {
      ops.push({ op: "set_user_public_key_type", value: `${key.key_name},${keyType}` });
    }
    if (keyData.trim()) ops.push({ op: "set_user_public_key", value: `${key.key_name},${keyData.trim()}` });
    if (ops.length === 0) return { success: true };
    return this.batch(username, ops);
  }

  async deleteSshKey(username: string, keyName: string): Promise<VyOSResponse> {
    return this.batch(username, [{ op: "delete_user_public_key", value: keyName }]);
  }

  /** Login timeout, max sessions and both banners in one commit; a cleared field deletes its leaf. */
  async saveLoginSettings(before: LoginSettingsValues, after: LoginSettingsValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    leafDiffOps(ops, before.timeout, after.timeout, "set_login_timeout", "delete_login_timeout");
    leafDiffOps(ops, before.maxSessions, after.maxSessions, "set_max_login_session", "delete_max_login_session");
    leafDiffOps(ops, before.preBanner, after.preBanner, "set_pre_login_banner", "delete_pre_login_banner", false);
    leafDiffOps(ops, before.postBanner, after.postBanner, "set_post_login_banner", "delete_post_login_banner", false);
    return this.globalBatch(ops);
  }

  /** Operator group (1.5): create (before null) or edit its allow list; the group is removed with Delete. */
  async saveOperatorGroup(name: string, before: string[] | null, after: string[]): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    listDiffOps(ops, before ?? [], after, "set_operator_group_allow", "delete_operator_group_allow");
    if (ops.length === 0) return { success: true };
    return this.batch(name, ops);
  }

  async deleteOperatorGroup(name: string): Promise<VyOSResponse> {
    return this.batch(name, [{ op: "delete_operator_group" }]);
  }

  /** A global op batch (``item_name`` "_"); nothing to send is a success without a request. */
  private async globalBatch(ops: BatchOp[]): Promise<VyOSResponse> {
    if (ops.length === 0) return { success: true };
    return this.batch("_", deletesFirst(ops));
  }

  // --------------------------------------------------------------------------
  // Syslog, conntrack, flow accounting, sFlow (ops from the save-op functions
  // at the end of this file)
  // --------------------------------------------------------------------------

  /**
   * Sends each batch in turn (one item per request), skipping empty ones: the
   * route answers an empty batch with a 500. Stops at the first refused batch.
   */
  async applyBatches(batches: SystemBatch[]): Promise<VyOSResponse> {
    let last: VyOSResponse = { success: true };
    for (const { item, ops } of batches) {
      if (ops.length === 0) continue;
      last = await this.batch(item, ops);
      if (!last.success) return last;
    }
    return last;
  }

  // --------------------------------------------------------------------------
  // Static host mapping
  // --------------------------------------------------------------------------

  /**
   * Create (before null) or edit a host: new addresses are set and removed ones deleted in the same
   * commit (the save check keeps one address), aliases diffed. Never a delete-and-recreate.
   */
  async saveStaticHost(hostname: string, before: StaticHostValues | null, after: StaticHostValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    listDiffOps(ops, before?.inet ?? [], after.inet, "set_static_host", "delete_static_host_inet");
    listDiffOps(ops, before?.aliases ?? [], after.aliases, "add_static_host_alias", "delete_static_host_alias");
    if (ops.length === 0) return { success: true };
    return this.batch(hostname, ops);
  }

  async deleteStaticHost(hostname: string): Promise<VyOSResponse> {
    return this.batch(hostname, [{ op: "delete_static_host" }]);
  }

  // --------------------------------------------------------------------------
  // Config management
  // --------------------------------------------------------------------------

  async saveConfigManagement(before: ConfigManagementValues, after: ConfigManagementValues): Promise<VyOSResponse> {
    return this.globalBatch(configManagementOps(before, after));
  }

  async addArchiveLocation(url: string): Promise<VyOSResponse> {
    return this.batch("_", [{ op: "add_commit_archive_location", value: url }]);
  }

  /** Removing the last location deletes ``commit-archive`` itself, so no empty node stays behind. */
  async deleteArchiveLocation(url: string, last: boolean): Promise<VyOSResponse> {
    if (last) return this.batch("_", [{ op: "delete_commit_archive" }]);
    return this.batch("_", [{ op: "delete_commit_archive_location", value: url }]);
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
    return apiClient.post<VyOSResponse>("/vyos/system/config/restore", {
      archive_location: archiveLocation,
      filename,
    });
  }

  // --------------------------------------------------------------------------
  // Sysctl parameters
  // --------------------------------------------------------------------------

  async setSysctlParameter(param: string, value: string): Promise<VyOSResponse> {
    return this.batch(param, [{ op: "set_sysctl_parameter", value }]);
  }

  async deleteSysctlParameter(param: string): Promise<VyOSResponse> {
    return this.batch(param, [{ op: "delete_sysctl_parameter" }]);
  }

  // --------------------------------------------------------------------------
  // Watchdog, wireless, FRR (one commit per card)
  // --------------------------------------------------------------------------

  async saveWatchdog(before: WatchdogValues, after: WatchdogValues): Promise<VyOSResponse> {
    return this.globalBatch(watchdogOps(before, after));
  }

  async saveWirelessCountryCode(before: string, after: string): Promise<VyOSResponse> {
    return this.globalBatch(wirelessOps(before, after));
  }

  async saveFrr(before: FrrValues, after: FrrValues): Promise<VyOSResponse> {
    return this.globalBatch(frrOps(before, after));
  }

  // --------------------------------------------------------------------------
  // Console devices (one entry per request: the device is the item)
  // --------------------------------------------------------------------------

  async setConsoleSpeed(device: string, speed: string): Promise<VyOSResponse> {
    return this.batch(device, [{ op: "set_console_speed", value: speed }]);
  }

  async deleteConsoleSpeed(device: string): Promise<VyOSResponse> {
    return this.batch(device, [{ op: "delete_console_speed" }]);
  }

  async deleteConsoleDevice(device: string): Promise<VyOSResponse> {
    return this.batch(device, [{ op: "delete_console_device" }]);
  }

  // --------------------------------------------------------------------------
  // System options and kernel options (one commit per card)
  // --------------------------------------------------------------------------

  async saveSystemOptions(before: SystemOptionValues, after: SystemOptionValues): Promise<VyOSResponse> {
    return this.globalBatch(systemOptionOps(before, after));
  }

  async saveKernelOptions(before: KernelValues, after: KernelValues): Promise<VyOSResponse> {
    return this.globalBatch(kernelOps(before, after));
  }

  /** A new hugepage size with its page count (the size is the item). */
  async addHugepageSize(size: string, count: string): Promise<VyOSResponse> {
    return this.batch(size, [
      { op: "set_option_kernel_memory_hugepage_size" },
      { op: "set_option_kernel_memory_hugepage_count", value: count },
    ]);
  }

  async setHugepageCount(size: string, count: string): Promise<VyOSResponse> {
    return this.batch(size, [{ op: "set_option_kernel_memory_hugepage_count", value: count }]);
  }

  async deleteHugepageSize(size: string): Promise<VyOSResponse> {
    return this.batch(size, [{ op: "delete_option_kernel_memory_hugepage_size" }]);
  }

  // --------------------------------------------------------------------------
  // LCD, logs, update check, proxy (one commit per card)
  // --------------------------------------------------------------------------

  async saveLcd(before: LcdValues, after: LcdValues): Promise<VyOSResponse> {
    return this.globalBatch(lcdOps(before, after));
  }

  async saveLogs(before: LogsValues, after: LogsValues): Promise<VyOSResponse> {
    return this.globalBatch(logsOps(before, after));
  }

  async saveUpdateCheck(before: UpdateCheckValues, after: UpdateCheckValues): Promise<VyOSResponse> {
    return this.globalBatch(updateCheckOps(before, after));
  }

  async saveProxy(before: ProxyValues, after: ProxyValues): Promise<VyOSResponse> {
    return this.globalBatch(proxyOps(before, after));
  }

  // --------------------------------------------------------------------------
  // RADIUS
  // --------------------------------------------------------------------------

  /** Create (before null) or edit one server: changed leaves set, cleared ones deleted, a blank key kept. */
  async saveRadiusServer(server: string, before: RadiusServer | null, after: AuthServerValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    if (!before) ops.push({ op: "set_radius_server" });
    if (after.key) ops.push({ op: "set_radius_server_key", value: after.key });
    leafDiffOps(ops, leafText(before?.port), after.port, "set_radius_server_port", "delete_radius_server_port");
    leafDiffOps(ops, leafText(before?.priority), after.priority, "set_radius_server_priority", "delete_radius_server_priority");
    leafDiffOps(ops, leafText(before?.timeout), after.timeout, "set_radius_server_timeout", "delete_radius_server_timeout");
    flagDiffOps(ops, before?.disable ?? false, after.disable, "set_radius_server_disable", "delete_radius_server_disable");
    if (ops.length === 0) return { success: true };
    return this.batch(server, ops);
  }

  async deleteRadiusServer(server: string): Promise<VyOSResponse> {
    return this.batch(server, [{ op: "delete_radius_server" }]);
  }

  /** Removes ``system login radius`` with every server and setting. */
  async deleteRadius(): Promise<VyOSResponse> {
    return this.batch("_", [{ op: "delete_radius" }]);
  }

  async saveRadiusGlobal(before: RadiusConfig, after: RadiusGlobalValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    leafDiffOps(ops, leafText(before.security_mode), after.securityMode, "set_radius_security_mode", "delete_radius_security_mode");
    listDiffOps(ops, before.source_addresses, after.sourceAddresses, "set_radius_source_address", "delete_radius_source_address");
    leafDiffOps(ops, leafText(before.vrf), after.vrf, "set_radius_vrf", "delete_radius_vrf");
    return this.globalBatch(ops);
  }

  // --------------------------------------------------------------------------
  // TACACS
  // --------------------------------------------------------------------------

  /** Create (before null) or edit one server: changed leaves set, cleared ones deleted, a blank key kept. */
  async saveTacacsServer(server: string, before: TacacsServer | null, after: AuthServerValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    if (!before) ops.push({ op: "set_tacacs_server" });
    if (after.key) ops.push({ op: "set_tacacs_server_key", value: after.key });
    leafDiffOps(ops, leafText(before?.port), after.port, "set_tacacs_server_port", "delete_tacacs_server_port");
    flagDiffOps(ops, before?.disable ?? false, after.disable, "set_tacacs_server_disable", "delete_tacacs_server_disable");
    if (ops.length === 0) return { success: true };
    return this.batch(server, ops);
  }

  async deleteTacacsServer(server: string): Promise<VyOSResponse> {
    return this.batch(server, [{ op: "delete_tacacs_server" }]);
  }

  /** Removes ``system login tacacs`` with every server and setting. */
  async deleteTacacs(): Promise<VyOSResponse> {
    return this.batch("_", [{ op: "delete_tacacs" }]);
  }

  async saveTacacsGlobal(before: TacacsConfig, after: TacacsGlobalValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    leafDiffOps(ops, leafText(before.security_mode), after.securityMode, "set_tacacs_security_mode", "delete_tacacs_security_mode");
    leafDiffOps(ops, leafText(before.source_address), after.sourceAddress, "set_tacacs_source_address", "delete_tacacs_source_address");
    leafDiffOps(ops, leafText(before.timeout), after.timeout, "set_tacacs_timeout", "delete_tacacs_timeout");
    leafDiffOps(ops, leafText(before.vrf), after.vrf, "set_tacacs_vrf", "delete_tacacs_vrf");
    return this.globalBatch(ops);
  }

  // --------------------------------------------------------------------------
  // IP settings (one commit per card; import tables are entries)
  // --------------------------------------------------------------------------

  async saveIpSettings(before: IpValues, after: IpValues): Promise<VyOSResponse> {
    return this.globalBatch(ipOps(before, after));
  }

  async saveIpv6Settings(before: Ipv6Values, after: Ipv6Values): Promise<VyOSResponse> {
    return this.globalBatch(ipv6Ops(before, after));
  }

  async addIpImportTable(table: string): Promise<VyOSResponse> {
    return this.batch(table, [{ op: "set_ip_import_table" }]);
  }

  async deleteIpImportTable(table: string): Promise<VyOSResponse> {
    return this.batch(table, [{ op: "delete_ip_import_table" }]);
  }

  // --------------------------------------------------------------------------
  // Task Scheduler
  // --------------------------------------------------------------------------

  /** Create (before null) or edit a task; switching interval and crontab-spec deletes first in one commit. */
  async saveTask(name: string, before: TaskSchedulerTask | null, after: TaskValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    if (!before) ops.push({ op: "set_task_scheduler_task" });
    leafDiffOps(ops, leafText(before?.crontab_spec), after.crontabSpec, "set_task_crontab_spec", "delete_task_crontab_spec");
    leafDiffOps(ops, leafText(before?.interval), after.interval, "set_task_interval", "delete_task_interval");
    leafDiffOps(ops, leafText(before?.executable_path), after.executablePath, "set_task_executable_path", "delete_task_executable_path");
    leafDiffOps(
      ops,
      leafText(before?.executable_arguments),
      after.executableArguments,
      "set_task_executable_arguments",
      "delete_task_executable_arguments",
    );
    if (ops.length === 0) return { success: true };
    return this.batch(name, deletesFirst(ops));
  }

  async deleteTask(name: string): Promise<VyOSResponse> {
    return this.batch(name, [{ op: "delete_task_scheduler_task" }]);
  }
}

export const systemSettingsService = new SystemSettingsService();

// ============================================================================
// Syslog, conntrack, flow accounting, sFlow: save ops
//
// Each function turns what the screen loaded and what the user left in a
// form into the ops of one request. A changed value is one set, a cleared
// value its delete; an unchanged one sends nothing.
// ============================================================================

/** One POST /batch: every op takes `item` as its first parameter (`"_"` for a global op). */
export interface SystemBatch {
  item: string;
  ops: BatchOp[];
}

/** A loaded leaf as the text a form edits. */
export function logFlowText(value: string | number | null | undefined): string {
  return value == null ? "" : String(value);
}

function logFlowOp(op: string, parts: string[]): BatchOp {
  return parts.length ? { op, value: parts.join(",") } : { op };
}

/** Value leaf; `parts` lead the value (rule number, state). */
function logFlowLeaf(ops: BatchOp[], setOp: string, deleteOp: string, before: string, after: string, parts: string[] = []): void {
  const was = before.trim();
  const now = after.trim();
  if (now && now !== was) ops.push(logFlowOp(setOp, [...parts, now]));
  else if (!now && was) ops.push(logFlowOp(deleteOp, parts));
}

/** Valueless leaf. */
function logFlowFlag(ops: BatchOp[], setOp: string, deleteOp: string, before: boolean, after: boolean): void {
  if (after && !before) ops.push({ op: setOp });
  else if (!after && before) ops.push({ op: deleteOp });
}

/** Multi-value leaf: adds first, so the list is never empty in between. */
function logFlowList(ops: BatchOp[], addOp: string, deleteOp: string, before: string[], after: string[]): void {
  const was = before.map((value) => value.trim());
  const now = [...new Set(after.map((value) => value.trim()).filter(Boolean))];
  for (const value of now) if (!was.includes(value)) ops.push({ op: addOp, value });
  for (const value of was) if (!now.includes(value)) ops.push({ op: deleteOp, value });
}

// --- Syslog -----------------------------------------------------------------

export type SyslogFacilityTarget = "local" | "console";

export function syslogFacilityBatch(target: SyslogFacilityTarget, facility: string, level: string): SystemBatch {
  const op = target === "local" ? "set_syslog_local_facility" : "set_syslog_console_facility";
  return { item: facility, ops: [{ op, value: level }] };
}

/**
 * Removing the last local facility deletes the local target node, unless
 * preserve-fqdn or the marker is set: on 1.4 those sit below the same node.
 */
export function syslogFacilityRemoveBatch(target: SyslogFacilityTarget, facility: string, config: SystemConfig): SystemBatch {
  if (target === "console") return { item: facility, ops: [{ op: "delete_syslog_console_facility" }] };
  const others = config.syslog.local_facilities.filter((entry) => entry.facility !== facility);
  if (others.length === 0 && !config.syslog.preserve_fqdn && !config.syslog_marker) {
    return { item: "_", ops: [{ op: "delete_syslog_local" }] };
  }
  return { item: facility, ops: [{ op: "delete_syslog_local_facility" }] };
}

export interface SyslogSettingsDraft {
  preserveFqdn: boolean;
  markerInterval: string;
  markerDisabled: boolean;
}

export function syslogSettingsDraft(config: SystemConfig): SyslogSettingsDraft {
  return {
    preserveFqdn: config.syslog.preserve_fqdn,
    markerInterval: logFlowText(config.syslog_marker?.interval),
    markerDisabled: config.syslog_marker?.disabled ?? false,
  };
}

export function syslogSettingsBatch(before: SyslogSettingsDraft, after: SyslogSettingsDraft, markerDisableNode: boolean): SystemBatch {
  const ops: BatchOp[] = [];
  logFlowFlag(ops, "set_syslog_preserve_fqdn", "delete_syslog_preserve_fqdn", before.preserveFqdn, after.preserveFqdn);
  logFlowLeaf(ops, "set_syslog_marker_interval", "delete_syslog_marker_interval", before.markerInterval, after.markerInterval);
  if (markerDisableNode) {
    logFlowFlag(ops, "set_syslog_marker_disable", "delete_syslog_marker_disable", before.markerDisabled, after.markerDisabled);
  }
  return { item: "_", ops };
}

/** Remote host (1.4 `host`, 1.5 `remote`), and the 1.4 file and user targets. */
export type SyslogTargetKind = "remote" | "file" | "user";

export interface SyslogTargetDraft {
  name: string;
  facilities: SyslogFacility[];
  /** Remote only. */
  port: string;
  includeTimezone: boolean;
  octetCounted: boolean;
}

export function syslogTargetDraft(kind: SyslogTargetKind, config: SystemConfig, name: string | null): SyslogTargetDraft {
  const empty = { name: name ?? "", facilities: [], port: "", includeTimezone: false, octetCounted: false };
  if (name === null) return empty;
  if (kind === "remote") {
    const host = config.syslog.remote_hosts.find((entry) => entry.host === name);
    if (!host) return empty;
    return {
      name,
      facilities: host.facilities,
      port: logFlowText(host.port),
      includeTimezone: host.format_include_timezone,
      octetCounted: host.format_octet_counted,
    };
  }
  const entry =
    kind === "file"
      ? config.syslog.files.find((file) => file.filename === name)
      : config.syslog.users.find((user) => user.username === name);
  return { ...empty, facilities: entry?.facilities ?? [] };
}

/**
 * New or edited target: a new or changed facility level is a set, a facility the edit removed is
 * deleted by name (the bare target stays when its last one goes).
 */
export function syslogTargetBatch(kind: SyslogTargetKind, before: SyslogTargetDraft | null, after: SyslogTargetDraft): SystemBatch {
  const facilityOp = {
    remote: "set_syslog_remote_facility",
    file: "set_syslog_file_facility",
    user: "set_syslog_user_facility",
  }[kind];
  const facilityDeleteOp = {
    remote: "delete_syslog_remote_facility",
    file: "delete_syslog_file_facility",
    user: "delete_syslog_user_facility",
  }[kind];
  const loaded = new Map((before?.facilities ?? []).map((entry) => [entry.facility, entry.level]));
  const kept = new Set(after.facilities.map((entry) => entry.facility));
  const ops: BatchOp[] = [...loaded.keys()]
    .filter((facility) => !kept.has(facility))
    .map((facility) => ({ op: facilityDeleteOp, value: facility }));
  for (const entry of after.facilities) {
    if (loaded.get(entry.facility) !== entry.level) ops.push({ op: facilityOp, value: `${entry.facility},${entry.level}` });
  }
  if (kind === "remote") {
    logFlowLeaf(ops, "set_syslog_remote_port", "delete_syslog_remote_port", before?.port ?? "", after.port);
    logFlowFlag(
      ops,
      "set_syslog_remote_format_include_timezone",
      "delete_syslog_remote_format_include_timezone",
      before?.includeTimezone ?? false,
      after.includeTimezone,
    );
    logFlowFlag(
      ops,
      "set_syslog_remote_format_octet_counted",
      "delete_syslog_remote_format_octet_counted",
      before?.octetCounted ?? false,
      after.octetCounted,
    );
  }
  return { item: (before?.name ?? after.name).trim(), ops };
}

export function syslogTargetDeleteBatch(kind: SyslogTargetKind, name: string): SystemBatch {
  const op = { remote: "delete_syslog_remote", file: "delete_syslog_file", user: "delete_syslog_user" }[kind];
  return { item: name, ops: [{ op }] };
}

// --- Conntrack ----------------------------------------------------------------

export function conntrackModuleBatch(module: string, enable: boolean): SystemBatch {
  return { item: "_", ops: [{ op: enable ? "add_conntrack_module" : "delete_conntrack_module", value: module }] };
}

export interface ConntrackSettingsDraft {
  tableSize: string;
  hashSize: string;
  expectTableSize: string;
  flowAccounting: boolean;
  tcpLoose: string;
  tcpHalfOpen: string;
  tcpMaxRetrans: string;
}

export function conntrackSettingsDraft(config: SystemConfig): ConntrackSettingsDraft {
  const ct = config.conntrack;
  return {
    tableSize: logFlowText(ct.table_size),
    hashSize: logFlowText(ct.hash_size),
    expectTableSize: logFlowText(ct.expect_table_size),
    flowAccounting: ct.flow_accounting,
    tcpLoose: logFlowText(ct.tcp_loose),
    tcpHalfOpen: logFlowText(ct.tcp_half_open_connections),
    tcpMaxRetrans: logFlowText(ct.tcp_max_retrans),
  };
}

export function conntrackSettingsBatch(before: ConntrackSettingsDraft, after: ConntrackSettingsDraft): SystemBatch {
  const ops: BatchOp[] = [];
  logFlowLeaf(ops, "set_conntrack_table_size", "delete_conntrack_table_size", before.tableSize, after.tableSize);
  logFlowLeaf(ops, "set_conntrack_hash_size", "delete_conntrack_hash_size", before.hashSize, after.hashSize);
  logFlowLeaf(
    ops,
    "set_conntrack_expect_table_size",
    "delete_conntrack_expect_table_size",
    before.expectTableSize,
    after.expectTableSize,
  );
  logFlowFlag(ops, "set_conntrack_flow_accounting", "delete_conntrack_flow_accounting", before.flowAccounting, after.flowAccounting);
  logFlowLeaf(ops, "set_conntrack_tcp_loose", "delete_conntrack_tcp_loose", before.tcpLoose, after.tcpLoose);
  logFlowLeaf(ops, "set_conntrack_tcp_half_open", "delete_conntrack_tcp_half_open", before.tcpHalfOpen, after.tcpHalfOpen);
  logFlowLeaf(ops, "set_conntrack_tcp_max_retrans", "delete_conntrack_tcp_max_retrans", before.tcpMaxRetrans, after.tcpMaxRetrans);
  return { item: "_", ops };
}

export interface ConntrackLogDraft {
  level: string;
  queueSize: string;
  timestamp: boolean;
}

export function conntrackLogDraft(config: SystemConfig): ConntrackLogDraft {
  const log = config.conntrack_log;
  return { level: logFlowText(log?.level), queueSize: logFlowText(log?.queue_size), timestamp: log?.timestamp ?? false };
}

export function conntrackLogBatch(before: ConntrackLogDraft, after: ConntrackLogDraft): SystemBatch {
  const ops: BatchOp[] = [];
  logFlowLeaf(ops, "set_conntrack_log_level", "delete_conntrack_log_level", before.level, after.level);
  logFlowLeaf(ops, "set_conntrack_log_queue_size", "delete_conntrack_log_queue_size", before.queueSize, after.queueSize);
  logFlowFlag(ops, "set_conntrack_log_timestamp", "delete_conntrack_log_timestamp", before.timestamp, after.timestamp);
  return { item: "_", ops };
}

export function conntrackLogEventBatch(event: string, protocol: string, add: boolean): SystemBatch {
  const op = add ? "set_conntrack_log_event" : "delete_conntrack_log_event";
  return { item: "_", ops: [{ op, value: `${event},${protocol}` }] };
}

/** 1.4 `conntrack timeout`: tcp and udp keyed by the CLI state (`close-wait`). */
export interface ConntrackTimeoutsDraft {
  icmp: string;
  other: string;
  tcp: Record<string, string>;
  udp: Record<string, string>;
}

/** The GET key of a CLI state (`close-wait` → `close_wait`). */
export function conntrackStateKey(state: string): string {
  return state.replace(/-/g, "_");
}

export function conntrackTimeoutsDraft(config: SystemConfig, tcpStates: string[], udpStates: string[]): ConntrackTimeoutsDraft {
  const loaded = config.conntrack_global_timeouts;
  const tcp = (loaded?.tcp ?? {}) as unknown as Record<string, number | null>;
  const udp = (loaded?.udp ?? {}) as unknown as Record<string, number | null>;
  return {
    icmp: logFlowText(loaded?.icmp),
    other: logFlowText(loaded?.other),
    tcp: Object.fromEntries(tcpStates.map((state) => [state, logFlowText(tcp[conntrackStateKey(state)])])),
    udp: Object.fromEntries(udpStates.map((state) => [state, logFlowText(udp[conntrackStateKey(state)])])),
  };
}

export function conntrackTimeoutsBatch(before: ConntrackTimeoutsDraft, after: ConntrackTimeoutsDraft): SystemBatch {
  const ops: BatchOp[] = [];
  logFlowLeaf(ops, "set_conntrack_timeout_icmp", "delete_conntrack_timeout_icmp", before.icmp, after.icmp);
  logFlowLeaf(ops, "set_conntrack_timeout_other", "delete_conntrack_timeout_other", before.other, after.other);
  for (const [state, value] of Object.entries(after.tcp)) {
    logFlowLeaf(ops, "set_conntrack_timeout_tcp", "delete_conntrack_timeout_tcp", before.tcp[state] ?? "", value, [state]);
  }
  for (const [state, value] of Object.entries(after.udp)) {
    logFlowLeaf(ops, "set_conntrack_timeout_udp", "delete_conntrack_timeout_udp", before.udp[state] ?? "", value, [state]);
  }
  return { item: "_", ops };
}

/** `conntrack ignore` rules and `conntrack timeout custom` rules. */
export type ConntrackRuleKind = "ignore" | "timeout";

export interface ConntrackRuleDraft {
  family: string;
  rule: string;
  description: string;
  /** Ignore rules only. */
  protocol: string;
  sourceAddress: string;
  sourcePort: string;
  destinationAddress: string;
  destinationPort: string;
  inboundInterface: string;
  /** Timeout rules only: the `protocol tcp|udp` node of the rule (one per rule). */
  timeoutProtocol: "tcp" | "udp";
  /** Timeout rules only: seconds by CLI state of `timeoutProtocol`. */
  states: Record<string, string>;
}

export function conntrackRuleDraft(
  rule: ConntrackIgnoreRule | ConntrackTimeoutCustomRule | null,
  family: string,
  number: number,
): ConntrackRuleDraft {
  const states: Record<string, string> = {};
  let timeoutProtocol: "tcp" | "udp" = "tcp";
  if (rule && "tcp" in rule) {
    const loaded = (rule.tcp ?? rule.udp ?? {}) as unknown as Record<string, number | null>;
    if (!rule.tcp && rule.udp) timeoutProtocol = "udp";
    for (const [key, value] of Object.entries(loaded)) {
      if (value != null) states[key.replace(/_/g, "-")] = String(value);
    }
  }
  return {
    family: rule?.ip_version ?? family,
    rule: String(rule?.rule_id ?? number),
    description: logFlowText(rule?.description),
    protocol: rule && "protocol" in rule ? logFlowText(rule.protocol) : "",
    sourceAddress: logFlowText(rule?.source_address),
    sourcePort: logFlowText(rule?.source_port),
    destinationAddress: logFlowText(rule?.destination_address),
    destinationPort: logFlowText(rule?.destination_port),
    inboundInterface: logFlowText(rule?.inbound_interface),
    timeoutProtocol,
    states,
  };
}

type ConntrackRuleLeaf =
  | "description"
  | "protocol"
  | "sourceAddress"
  | "sourcePort"
  | "destinationAddress"
  | "destinationPort"
  | "inboundInterface";

const CONNTRACK_RULE_OPS: Record<ConntrackRuleKind, { rule: [string, string]; leaves: Record<ConntrackRuleLeaf, [string, string] | null> }> = {
  ignore: {
    rule: ["set_conntrack_ignore_rule", "delete_conntrack_ignore_rule"],
    leaves: {
      description: ["set_conntrack_ignore_rule_description", "delete_conntrack_ignore_rule_description"],
      protocol: ["set_conntrack_ignore_rule_protocol", "delete_conntrack_ignore_rule_protocol"],
      sourceAddress: ["set_conntrack_ignore_rule_src_address", "delete_conntrack_ignore_rule_src_address"],
      sourcePort: ["set_conntrack_ignore_rule_src_port", "delete_conntrack_ignore_rule_src_port"],
      destinationAddress: ["set_conntrack_ignore_rule_dst_address", "delete_conntrack_ignore_rule_dst_address"],
      destinationPort: ["set_conntrack_ignore_rule_dst_port", "delete_conntrack_ignore_rule_dst_port"],
      inboundInterface: ["set_conntrack_ignore_rule_inbound_interface", "delete_conntrack_ignore_rule_inbound_interface"],
    },
  },
  timeout: {
    rule: ["set_conntrack_timeout_custom_rule", "delete_conntrack_timeout_custom_rule"],
    leaves: {
      description: ["set_conntrack_timeout_custom_rule_description", "delete_conntrack_timeout_custom_rule_description"],
      protocol: null,
      sourceAddress: ["set_conntrack_timeout_custom_rule_src_address", "delete_conntrack_timeout_custom_rule_src_address"],
      sourcePort: ["set_conntrack_timeout_custom_rule_src_port", "delete_conntrack_timeout_custom_rule_src_port"],
      destinationAddress: ["set_conntrack_timeout_custom_rule_dst_address", "delete_conntrack_timeout_custom_rule_dst_address"],
      destinationPort: ["set_conntrack_timeout_custom_rule_dst_port", "delete_conntrack_timeout_custom_rule_dst_port"],
      inboundInterface: [
        "set_conntrack_timeout_custom_rule_inbound_interface",
        "delete_conntrack_timeout_custom_rule_inbound_interface",
      ],
    },
  },
};

function conntrackRuleOps(kind: ConntrackRuleKind, before: ConntrackRuleDraft | null, after: ConntrackRuleDraft, rule: string): BatchOp[] {
  const table = CONNTRACK_RULE_OPS[kind];
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: table.rule[0], value: rule });
  for (const [leaf, pair] of Object.entries(table.leaves) as [ConntrackRuleLeaf, [string, string] | null][]) {
    if (pair) logFlowLeaf(ops, pair[0], pair[1], before?.[leaf] ?? "", after[leaf], [rule]);
  }
  if (kind === "timeout") {
    const [setOp, deleteOp] =
      after.timeoutProtocol === "udp"
        ? ["set_conntrack_timeout_custom_rule_udp_state", "delete_conntrack_timeout_custom_rule_udp_state"]
        : ["set_conntrack_timeout_custom_rule_tcp_state", "delete_conntrack_timeout_custom_rule_tcp_state"];
    // One protocol per rule: a switch drops every state of the old protocol in the same commit.
    const switched = before !== null && before.timeoutProtocol !== after.timeoutProtocol;
    if (switched && Object.keys(before.states).length > 0) {
      ops.push({ op: "delete_conntrack_timeout_custom_rule_protocol", value: `${rule},${before.timeoutProtocol}` });
    }
    const loaded = switched ? {} : (before?.states ?? {});
    for (const state of new Set([...Object.keys(loaded), ...Object.keys(after.states)])) {
      logFlowLeaf(ops, setOp, deleteOp, loaded[state] ?? "", after.states[state] ?? "", [rule, state]);
    }
  }
  return ops;
}

/** New rule (before null) or edited rule: one request for the rule's family. */
export function conntrackRuleBatch(kind: ConntrackRuleKind, before: ConntrackRuleDraft | null, after: ConntrackRuleDraft): SystemBatch {
  return { item: after.family, ops: conntrackRuleOps(kind, before, after, (before?.rule ?? after.rule).trim()) };
}

export function conntrackRuleDeleteBatch(kind: ConntrackRuleKind, family: string, rule: number): SystemBatch {
  return { item: family, ops: [{ op: CONNTRACK_RULE_OPS[kind].rule[1], value: String(rule) }] };
}

/** Renumbers a family's rules 1..n in the given order, carrying every leaf of each rule. */
export function conntrackRuleReorderBatch(kind: ConntrackRuleKind, family: string, ordered: ConntrackRuleDraft[]): SystemBatch {
  const ops: BatchOp[] = ordered.map((draft) => ({ op: CONNTRACK_RULE_OPS[kind].rule[1], value: draft.rule }));
  ordered.forEach((draft, index) => {
    const rule = String(index + 1);
    ops.push(...conntrackRuleOps(kind, null, { ...draft, rule }, rule));
  });
  return { item: family, ops };
}

// --- Flow accounting / NetFlow -------------------------------------------------

export interface FlowAccountingDraft {
  interfaces: string[];
  enableEgress: boolean;
  vrf: string;
}

export function flowAccountingDraft(config: SystemConfig): FlowAccountingDraft {
  const fa = config.flow_accounting;
  return { interfaces: fa?.interfaces ?? [], enableEgress: fa?.enable_egress ?? false, vrf: logFlowText(fa?.vrf) };
}

export function flowAccountingBatch(before: FlowAccountingDraft, after: FlowAccountingDraft): SystemBatch {
  const ops: BatchOp[] = [];
  logFlowList(ops, "set_flow_accounting_interface", "delete_flow_accounting_interface", before.interfaces, after.interfaces);
  logFlowFlag(ops, "set_flow_accounting_enable_egress", "delete_flow_accounting_enable_egress", before.enableEgress, after.enableEgress);
  logFlowLeaf(ops, "set_flow_accounting_vrf", "delete_flow_accounting_vrf", before.vrf, after.vrf);
  return { item: "_", ops };
}

export function flowAccountingDeleteBatch(): SystemBatch {
  return { item: "_", ops: [{ op: "delete_flow_accounting" }] };
}

export interface NetflowDraft {
  version: string;
  engineId: string;
  maxFlows: string;
  samplingRate: string;
  /** 1.4 only. */
  sourceAddress: string;
  /** 1.5 only. */
  activeTimeout: string;
  inactiveTimeout: string;
}

export function netflowDraft(config: SystemConfig): NetflowDraft {
  const nf = config.flow_accounting?.netflow;
  return {
    version: logFlowText(nf?.version),
    engineId: logFlowText(nf?.engine_id),
    maxFlows: logFlowText(nf?.max_flows),
    samplingRate: logFlowText(nf?.sampling_rate),
    sourceAddress: logFlowText(nf?.source_address),
    activeTimeout: logFlowText(nf?.active_timeout),
    inactiveTimeout: logFlowText(nf?.inactive_timeout),
  };
}

/** Version-only leaves are sent only where the device has their node. */
export function netflowBatch(
  before: NetflowDraft,
  after: NetflowDraft,
  nodes: { sourceAddress: boolean; timeouts: boolean },
): SystemBatch {
  const ops: BatchOp[] = [];
  logFlowLeaf(ops, "set_flow_accounting_netflow_version", "delete_flow_accounting_netflow_version", before.version, after.version);
  logFlowLeaf(ops, "set_flow_accounting_netflow_engine_id", "delete_flow_accounting_netflow_engine_id", before.engineId, after.engineId);
  logFlowLeaf(ops, "set_flow_accounting_netflow_max_flows", "delete_flow_accounting_netflow_max_flows", before.maxFlows, after.maxFlows);
  logFlowLeaf(
    ops,
    "set_flow_accounting_netflow_sampling_rate",
    "delete_flow_accounting_netflow_sampling_rate",
    before.samplingRate,
    after.samplingRate,
  );
  if (nodes.sourceAddress) {
    logFlowLeaf(
      ops,
      "set_flow_accounting_netflow_source_address",
      "delete_flow_accounting_netflow_source_address",
      before.sourceAddress,
      after.sourceAddress,
    );
  }
  if (nodes.timeouts) {
    logFlowLeaf(
      ops,
      "set_flow_accounting_netflow_active_timeout",
      "delete_flow_accounting_netflow_active_timeout",
      before.activeTimeout,
      after.activeTimeout,
    );
    logFlowLeaf(
      ops,
      "set_flow_accounting_netflow_inactive_timeout",
      "delete_flow_accounting_netflow_inactive_timeout",
      before.inactiveTimeout,
      after.inactiveTimeout,
    );
  }
  return { item: "_", ops };
}

export interface NetflowServerDraft {
  server: string;
  port: string;
  /** 1.5 only. */
  sourceAddress: string;
  sourceInterface: string;
}

export function netflowServerDraft(server: NetflowServer | null): NetflowServerDraft {
  return {
    server: server?.server ?? "",
    port: logFlowText(server?.port),
    sourceAddress: logFlowText(server?.source_address),
    sourceInterface: logFlowText(server?.source_interface),
  };
}

export function netflowServerBatch(before: NetflowServerDraft | null, after: NetflowServerDraft, serverSourceNode: boolean): SystemBatch {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_flow_accounting_netflow_server" });
  logFlowLeaf(ops, "set_flow_accounting_netflow_server_port", "delete_flow_accounting_netflow_server_port", before?.port ?? "", after.port);
  if (serverSourceNode) {
    logFlowLeaf(
      ops,
      "set_flow_accounting_netflow_server_source_address",
      "delete_flow_accounting_netflow_server_source_address",
      before?.sourceAddress ?? "",
      after.sourceAddress,
    );
    logFlowLeaf(
      ops,
      "set_flow_accounting_netflow_server_source_interface",
      "delete_flow_accounting_netflow_server_source_interface",
      before?.sourceInterface ?? "",
      after.sourceInterface,
    );
  }
  return { item: (before?.server ?? after.server).trim(), ops };
}

/** NetFlow needs a server (lab): removing the last one removes flow accounting. */
export function netflowServerDeleteBatch(config: SystemConfig, server: string): SystemBatch {
  const servers = config.flow_accounting?.netflow?.servers ?? [];
  if (servers.every((entry) => entry.server === server)) return flowAccountingDeleteBatch();
  return { item: server, ops: [{ op: "delete_flow_accounting_netflow_server" }] };
}

// --- sFlow ------------------------------------------------------------------------

/**
 * `system sflow`. Without standalone sFlow (1.4) the agent address, sampling
 * rate and servers are `flow-accounting sflow` leaves, read from
 * `flow_accounting.sflow`.
 */
export interface SflowDraft {
  agentAddress: string;
  agentInterface: string;
  dropMonitorLimit: string;
  enableEgress: boolean;
  interfaces: string[];
  polling: string;
  samplingRate: string;
  vrf: string;
}

/** Where the agent address, sampling rate and servers are read from. */
export function sflowExport(config: SystemConfig, standalone: boolean): FlowAccountingSflow | SflowConfig | null {
  return standalone ? config.sflow : (config.flow_accounting?.sflow ?? null);
}

export function sflowDraft(config: SystemConfig, standalone: boolean): SflowDraft {
  const sf = config.sflow;
  const exported = sflowExport(config, standalone);
  return {
    agentAddress: logFlowText(exported?.agent_address),
    agentInterface: logFlowText(sf?.agent_interface),
    dropMonitorLimit: logFlowText(sf?.drop_monitor_limit),
    enableEgress: sf?.enable_egress ?? false,
    interfaces: sf?.interfaces ?? [],
    polling: logFlowText(sf?.polling),
    samplingRate: logFlowText(exported?.sampling_rate),
    vrf: logFlowText(sf?.vrf),
  };
}

export function sflowBatch(before: SflowDraft, after: SflowDraft, enableEgressNode: boolean): SystemBatch {
  const ops: BatchOp[] = [];
  logFlowList(ops, "set_sflow_interface", "delete_sflow_interface", before.interfaces, after.interfaces);
  logFlowLeaf(ops, "set_sflow_agent_address", "delete_sflow_agent_address", before.agentAddress, after.agentAddress);
  logFlowLeaf(ops, "set_sflow_agent_interface", "delete_sflow_agent_interface", before.agentInterface, after.agentInterface);
  logFlowLeaf(ops, "set_sflow_drop_monitor_limit", "delete_sflow_drop_monitor_limit", before.dropMonitorLimit, after.dropMonitorLimit);
  if (enableEgressNode) {
    logFlowFlag(ops, "set_sflow_enable_egress", "delete_sflow_enable_egress", before.enableEgress, after.enableEgress);
  }
  logFlowLeaf(ops, "set_sflow_polling", "delete_sflow_polling", before.polling, after.polling);
  logFlowLeaf(ops, "set_sflow_sampling_rate", "delete_sflow_sampling_rate", before.samplingRate, after.samplingRate);
  logFlowLeaf(ops, "set_sflow_vrf", "delete_sflow_vrf", before.vrf, after.vrf);
  return { item: "_", ops };
}

export interface SflowServerDraft {
  server: string;
  port: string;
}

export function sflowServerBatch(before: SflowServerDraft | null, after: SflowServerDraft): SystemBatch {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_sflow_server" });
  logFlowLeaf(ops, "set_sflow_server_port", "delete_sflow_server_port", before?.port ?? "", after.port);
  return { item: (before?.server ?? after.server).trim(), ops };
}

export function sflowServerDeleteBatch(server: string): SystemBatch {
  return { item: server, ops: [{ op: "delete_sflow_server" }] };
}

/** Removes `system sflow`. */
export function sflowDeleteBatch(): SystemBatch {
  return { item: "_", ops: [{ op: "delete_sflow" }] };
}
