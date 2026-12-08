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

export interface NumberRange {
  min: number;
  max: number;
}

/**
 * Bounds of each numeric leaf the builder range-checks on this device (lab val_help/syntax ranges);
 * a key is present only where the device has the leaf.
 */
export interface SystemRanges {
  conntrack_log_queue_size: NumberRange;
  ip_import_table: NumberRange;
  sflow_sampling_rate: NumberRange;
  sflow_polling: NumberRange;
  sflow_drop_monitor_limit: NumberRange;
  sflow_server_port: NumberRange;
  syslog_marker_interval: NumberRange;
  /** 1.4 only */
  flow_accounting_sflow_sampling_rate?: NumberRange;
  /** 1.4 only */
  flow_accounting_sflow_server_port?: NumberRange;
  /** 1.5 only */
  hugepage_count?: NumberRange;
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
  ranges: SystemRanges;
  /** True where ``system option performance`` takes several profiles (1.5); false: one (1.4). */
  performance_multi: boolean;
  /** True where flow accounting commits without NetFlow (1.4); false: NetFlow holds the interfaces and needs a server (1.5). */
  netflow_optional: boolean;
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
// Archive files, form values and the ops of an edit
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

/** The `item_name` of a global op (every op not under a named entry); the builder ignores it. */
export const GLOBAL_ITEM = "_";

/** A loaded number or string leaf as form text. */
export function leafText(value: number | string | null | undefined): string {
  return value == null ? "" : String(value);
}

function opOf(op: string, parts: string[]): BatchOp {
  return parts.length ? { op, value: parts.join(",") } : { op };
}

/**
 * One single-value leaf: set when it changed to a value, delete when it was cleared. `parts` lead the
 * value of both ops (a rule number, a state); `keepSpaces` sends the text as typed (banners, secrets).
 */
function leafDiffOps(
  ops: BatchOp[],
  before: string,
  after: string,
  setOp: string,
  deleteOp: string,
  { parts = [], keepSpaces = false }: { parts?: string[]; keepSpaces?: boolean } = {},
): void {
  const was = keepSpaces ? before : before.trim();
  const now = keepSpaces ? after : after.trim();
  if (now === was) return;
  if (!now.trim()) {
    if (was.trim()) ops.push(opOf(deleteOp, parts));
    return;
  }
  ops.push(opOf(setOp, [...parts, now]));
}

/** A multi-value leaf (trimmed, blanks and repeats dropped): delete each removed entry, add each new one. */
function listDiffOps(ops: BatchOp[], before: string[], after: string[], addOp: string, deleteOp: string): void {
  const was = before.map((value) => value.trim());
  const now = [...new Set(after.map((value) => value.trim()).filter(Boolean))];
  for (const value of was) if (!now.includes(value)) ops.push({ op: deleteOp, value });
  for (const value of now) if (!was.includes(value)) ops.push({ op: addOp, value });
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

/** Deletes before sets, so a switch between exclusive leaves (interval / crontab-spec, tcp / udp) commits. */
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

/** A stored secret as GET /config returns it (proxy password, archive URL password); never sent as a value. */
export const SECRET_MASK = "***";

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
  if (after.password !== SECRET_MASK) {
    leafDiffOps(ops, before.password, after.password, "set_proxy_password", "delete_proxy_password", { keepSpaces: true });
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

export function loginSettingsValues(config: SystemConfig): LoginSettingsValues {
  return {
    timeout: leafText(config.login.timeout),
    maxSessions: leafText(config.max_login_session),
    preBanner: config.login.banners.pre_login ?? "",
    postBanner: config.login.banners.post_login ?? "",
  };
}

/** Banners are sent as typed (spaces kept); a cleared field deletes its leaf. */
export function loginSettingsOps(before: LoginSettingsValues, after: LoginSettingsValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.timeout, after.timeout, "set_login_timeout", "delete_login_timeout");
  leafDiffOps(ops, before.maxSessions, after.maxSessions, "set_max_login_session", "delete_max_login_session");
  leafDiffOps(ops, before.preBanner, after.preBanner, "set_pre_login_banner", "delete_pre_login_banner", { keepSpaces: true });
  leafDiffOps(ops, before.postBanner, after.postBanner, "set_post_login_banner", "delete_post_login_banner", { keepSpaces: true });
  return ops;
}

export function radiusGlobalValues(radius: RadiusConfig | null): RadiusGlobalValues {
  return {
    securityMode: leafText(radius?.security_mode),
    sourceAddresses: radius?.source_addresses ?? [],
    vrf: leafText(radius?.vrf),
  };
}

export function radiusGlobalOps(before: RadiusGlobalValues, after: RadiusGlobalValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.securityMode, after.securityMode, "set_radius_security_mode", "delete_radius_security_mode");
  listDiffOps(ops, before.sourceAddresses, after.sourceAddresses, "set_radius_source_address", "delete_radius_source_address");
  leafDiffOps(ops, before.vrf, after.vrf, "set_radius_vrf", "delete_radius_vrf");
  return ops;
}

export function tacacsGlobalValues(tacacs: TacacsConfig | null): TacacsGlobalValues {
  return {
    securityMode: leafText(tacacs?.security_mode),
    sourceAddress: leafText(tacacs?.source_address),
    timeout: leafText(tacacs?.timeout),
    vrf: leafText(tacacs?.vrf),
  };
}

export function tacacsGlobalOps(before: TacacsGlobalValues, after: TacacsGlobalValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.securityMode, after.securityMode, "set_tacacs_security_mode", "delete_tacacs_security_mode");
  leafDiffOps(ops, before.sourceAddress, after.sourceAddress, "set_tacacs_source_address", "delete_tacacs_source_address");
  leafDiffOps(ops, before.timeout, after.timeout, "set_tacacs_timeout", "delete_tacacs_timeout");
  leafDiffOps(ops, before.vrf, after.vrf, "set_tacacs_vrf", "delete_tacacs_vrf");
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

  /** One POST /batch: `itemName` binds the first parameter of every op (global ops ignore it). */
  private async batch(itemName: string, ops: BatchOp[]): Promise<VyOSResponse> {
    return apiClient.post<VyOSResponse>("/vyos/system/batch", {
      item_name: itemName,
      operations: ops,
    });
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
    const ops: BatchOp[] = [{ op: "set_login_user" }];
    if (values.fullName.trim()) ops.push({ op: "set_user_full_name", value: values.fullName.trim() });
    pushUserPassword(ops, values);
    return this.send(username, ops);
  }

  /** Sets only what changed; a blank password keeps the stored one. */
  async updateUser(user: LoginUser, values: LoginUserValues): Promise<VyOSResponse> {
    const ops: BatchOp[] = [];
    leafDiffOps(ops, user.full_name ?? "", values.fullName, "set_user_full_name", "delete_user_full_name");
    pushUserPassword(ops, values);
    return this.send(user.username, ops);
  }

  async deleteUser(username: string): Promise<VyOSResponse> {
    return this.send(username, [{ op: "delete_login_user" }]);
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
    return this.send(username, ops);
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
    return this.send(username, ops);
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
    const ops: BatchOp[] = [];
    listDiffOps(ops, before ?? [], after, "set_operator_group_allow", "delete_operator_group_allow");
    return this.send(name, ops);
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
    const ops: BatchOp[] = [];
    listDiffOps(ops, before?.inet ?? [], after.inet, "set_static_host", "delete_static_host_inet");
    listDiffOps(ops, before?.aliases ?? [], after.aliases, "add_static_host_alias", "delete_static_host_alias");
    return this.send(hostname, ops);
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
    return apiClient.post<VyOSResponse>("/vyos/system/config/restore", {
      archive_location: archiveLocation,
      filename,
    });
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
    const ops: BatchOp[] = [];
    if (!before) ops.push({ op: "set_radius_server" });
    if (after.key) ops.push({ op: "set_radius_server_key", value: after.key });
    leafDiffOps(ops, leafText(before?.port), after.port, "set_radius_server_port", "delete_radius_server_port");
    leafDiffOps(ops, leafText(before?.priority), after.priority, "set_radius_server_priority", "delete_radius_server_priority");
    leafDiffOps(ops, leafText(before?.timeout), after.timeout, "set_radius_server_timeout", "delete_radius_server_timeout");
    flagDiffOps(ops, before?.disable ?? false, after.disable, "set_radius_server_disable", "delete_radius_server_disable");
    return this.send(server, ops);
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
    const ops: BatchOp[] = [];
    if (!before) ops.push({ op: "set_tacacs_server" });
    if (after.key) ops.push({ op: "set_tacacs_server_key", value: after.key });
    leafDiffOps(ops, leafText(before?.port), after.port, "set_tacacs_server_port", "delete_tacacs_server_port");
    flagDiffOps(ops, before?.disable ?? false, after.disable, "set_tacacs_server_disable", "delete_tacacs_server_disable");
    return this.send(server, ops);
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
    return this.send(name, ops);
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
    return this.send(name, [{ op: SYSLOG_TARGET_OPS[kind].remove }]);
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

  async deleteConntrackRule(kind: ConntrackRuleKind, family: string, rule: number): Promise<VyOSResponse> {
    return this.send(family, [{ op: CONNTRACK_RULE_OPS[kind].rule[1], value: String(rule) }]);
  }

  /**
   * The router renumbers one table of one family to `order` (every configured rule number, once) in
   * one commit, re-creating each moved rule from its own subtree, children the screen does not show
   * included.
   */
  async reorderConntrackRules(table: ConntrackRuleKind, family: string, order: number[]): Promise<VyOSResponse> {
    return apiClient.post<VyOSResponse>("/vyos/system/conntrack/reorder", { table, family, order });
  }

  // --------------------------------------------------------------------------
  // Flow accounting, NetFlow, 1.4 flow-accounting sFlow
  // --------------------------------------------------------------------------

  /**
   * New flow accounting: the interfaces with the first NetFlow collector in one commit, or the
   * interfaces alone (collector null) where NetFlow is optional. Global ops ignore the item, so the
   * interfaces ride in the server's request.
   */
  async createFlowAccounting(interfaces: string[], collector: CollectorValues | null, serverSourceNode: boolean): Promise<VyOSResponse> {
    const item = collector ? collector.server.trim() : GLOBAL_ITEM;
    return this.send(item, flowAccountingSetupOps(interfaces, collector, serverSourceNode));
  }

  async saveFlowAccounting(before: FlowAccountingValues, after: FlowAccountingValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, flowAccountingOps(before, after));
  }

  /** Removes ``system flow-accounting`` with NetFlow (and the 1.4 flow-accounting sFlow). */
  async deleteFlowAccounting(): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, [{ op: "delete_flow_accounting" }]);
  }

  async saveNetflow(
    before: NetflowValues,
    after: NetflowValues,
    nodes: { sourceAddress: boolean; timeouts: boolean },
  ): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, netflowOps(before, after, nodes));
  }

  async saveNetflowServer(before: CollectorValues | null, after: CollectorValues, serverSourceNode: boolean): Promise<VyOSResponse> {
    return this.send((before?.server ?? after.server).trim(), netflowServerOps(before, after, serverSourceNode));
  }

  /** The last collector takes NetFlow (1.4) or all of flow accounting (1.5) with it; see `netflowServerRemoval`. */
  async deleteNetflowServer(config: SystemConfig, server: string, netflowOptional: boolean): Promise<VyOSResponse> {
    const removal = netflowServerRemoval(config, server, netflowOptional);
    if (removal === "flowAccounting") return this.deleteFlowAccounting();
    if (removal === "netflow") return this.send(GLOBAL_ITEM, [{ op: "delete_flow_accounting_netflow" }]);
    return this.send(server, [{ op: "delete_flow_accounting_netflow_server" }]);
  }

  async saveFlowAccountingSflow(before: FlowAccountingSflowValues, after: FlowAccountingSflowValues): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, flowAccountingSflowOps(before, after));
  }

  async saveFlowAccountingSflowServer(before: CollectorValues | null, after: CollectorValues): Promise<VyOSResponse> {
    return this.send((before?.server ?? after.server).trim(), flowAccountingSflowServerOps(before, after));
  }

  /** The last collector takes ``flow-accounting sflow`` with it (agent address and sampling rate included). */
  async deleteFlowAccountingSflowServer(config: SystemConfig, server: string): Promise<VyOSResponse> {
    if (faSflowServerRemovesSflow(config, server)) return this.send(GLOBAL_ITEM, [{ op: "delete_flow_accounting_sflow" }]);
    return this.send(server, [{ op: "delete_flow_accounting_sflow_server" }]);
  }

  // --------------------------------------------------------------------------
  // sFlow (`system sflow`)
  // --------------------------------------------------------------------------

  /** New ``system sflow``: the interfaces with the first collector in one commit. */
  async createSflow(interfaces: string[], collector: CollectorValues): Promise<VyOSResponse> {
    return this.send(collector.server.trim(), sflowSetupOps(interfaces, collector));
  }

  async saveSflow(before: SflowValues, after: SflowValues, enableEgressNode: boolean): Promise<VyOSResponse> {
    return this.send(GLOBAL_ITEM, sflowOps(before, after, enableEgressNode));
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

// ============================================================================
// Syslog, conntrack, flow accounting, sFlow: values as the forms hold them ("" = unset) and the ops
// of an edit. A changed value is one set, a cleared value its delete; an unchanged one sends nothing.
// ============================================================================

// --- Syslog -----------------------------------------------------------------

export type SyslogFacilityTarget = "local" | "console";

export interface SyslogSettingsValues {
  preserveFqdn: boolean;
  markerInterval: string;
  markerDisabled: boolean;
}

export function syslogSettingsValues(config: SystemConfig): SyslogSettingsValues {
  return {
    preserveFqdn: config.syslog.preserve_fqdn,
    markerInterval: leafText(config.syslog_marker?.interval),
    markerDisabled: config.syslog_marker?.disabled ?? false,
  };
}

/** The marker disable flag is sent only where the device has its node. */
export function syslogSettingsOps(before: SyslogSettingsValues, after: SyslogSettingsValues, markerDisableNode: boolean): BatchOp[] {
  const ops: BatchOp[] = [];
  flagDiffOps(ops, before.preserveFqdn, after.preserveFqdn, "set_syslog_preserve_fqdn", "delete_syslog_preserve_fqdn");
  leafDiffOps(ops, before.markerInterval, after.markerInterval, "set_syslog_marker_interval", "delete_syslog_marker_interval");
  if (markerDisableNode) {
    flagDiffOps(ops, before.markerDisabled, after.markerDisabled, "set_syslog_marker_disable", "delete_syslog_marker_disable");
  }
  return ops;
}

/** Whether removing this local facility removes the local target node (nothing else is below it). */
export function syslogLocalRemovesNode(config: SystemConfig, facility: string): boolean {
  const others = config.syslog.local_facilities.filter((entry) => entry.facility !== facility);
  return others.length === 0 && !config.syslog.preserve_fqdn && !config.syslog_marker;
}

/** Remote host (1.4 `host`, 1.5 `remote`), and the 1.4 file and user targets. */
export type SyslogTargetKind = "remote" | "file" | "user";

export interface SyslogTargetValues {
  name: string;
  facilities: SyslogFacility[];
  /** Remote only. */
  port: string;
  includeTimezone: boolean;
  octetCounted: boolean;
}

const SYSLOG_TARGET_OPS: Record<SyslogTargetKind, { facility: [string, string]; remove: string }> = {
  remote: { facility: ["set_syslog_remote_facility", "delete_syslog_remote_facility"], remove: "delete_syslog_remote" },
  file: { facility: ["set_syslog_file_facility", "delete_syslog_file_facility"], remove: "delete_syslog_file" },
  user: { facility: ["set_syslog_user_facility", "delete_syslog_user_facility"], remove: "delete_syslog_user" },
};

export function syslogTargetValues(kind: SyslogTargetKind, config: SystemConfig, name: string | null): SyslogTargetValues {
  const empty = { name: name ?? "", facilities: [], port: "", includeTimezone: false, octetCounted: false };
  if (name === null) return empty;
  if (kind === "remote") {
    const host = config.syslog.remote_hosts.find((entry) => entry.host === name);
    if (!host) return empty;
    return {
      name,
      facilities: host.facilities,
      port: leafText(host.port),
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
 * New (before null) or edited target: a new or changed facility level is a set, a facility the edit
 * removed is deleted by name (the bare target stays when its last one goes).
 */
export function syslogTargetOps(kind: SyslogTargetKind, before: SyslogTargetValues | null, after: SyslogTargetValues): BatchOp[] {
  const [setOp, deleteOp] = SYSLOG_TARGET_OPS[kind].facility;
  const loaded = new Map((before?.facilities ?? []).map((entry) => [entry.facility, entry.level]));
  const kept = new Set(after.facilities.map((entry) => entry.facility));
  const ops: BatchOp[] = [...loaded.keys()].filter((facility) => !kept.has(facility)).map((facility) => ({ op: deleteOp, value: facility }));
  for (const entry of after.facilities) {
    if (loaded.get(entry.facility) !== entry.level) ops.push({ op: setOp, value: `${entry.facility},${entry.level}` });
  }
  if (kind === "remote") {
    leafDiffOps(ops, before?.port ?? "", after.port, "set_syslog_remote_port", "delete_syslog_remote_port");
    flagDiffOps(
      ops,
      before?.includeTimezone ?? false,
      after.includeTimezone,
      "set_syslog_remote_format_include_timezone",
      "delete_syslog_remote_format_include_timezone",
    );
    flagDiffOps(
      ops,
      before?.octetCounted ?? false,
      after.octetCounted,
      "set_syslog_remote_format_octet_counted",
      "delete_syslog_remote_format_octet_counted",
    );
  }
  return ops;
}

// --- Conntrack ----------------------------------------------------------------

/** The Table Sizes card: table sizes and the conntrack flow-accounting flag. */
export interface ConntrackSizesValues {
  tableSize: string;
  hashSize: string;
  expectTableSize: string;
  flowAccounting: boolean;
}

export function conntrackSizesValues(config: SystemConfig): ConntrackSizesValues {
  const ct = config.conntrack;
  return {
    tableSize: leafText(ct.table_size),
    hashSize: leafText(ct.hash_size),
    expectTableSize: leafText(ct.expect_table_size),
    flowAccounting: ct.flow_accounting,
  };
}

export function conntrackSizesOps(before: ConntrackSizesValues, after: ConntrackSizesValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.tableSize, after.tableSize, "set_conntrack_table_size", "delete_conntrack_table_size");
  leafDiffOps(ops, before.hashSize, after.hashSize, "set_conntrack_hash_size", "delete_conntrack_hash_size");
  leafDiffOps(ops, before.expectTableSize, after.expectTableSize, "set_conntrack_expect_table_size", "delete_conntrack_expect_table_size");
  flagDiffOps(ops, before.flowAccounting, after.flowAccounting, "set_conntrack_flow_accounting", "delete_conntrack_flow_accounting");
  return ops;
}

/** The TCP Settings card. */
export interface ConntrackTcpValues {
  tcpLoose: string;
  tcpHalfOpen: string;
  tcpMaxRetrans: string;
}

export function conntrackTcpValues(config: SystemConfig): ConntrackTcpValues {
  const ct = config.conntrack;
  return {
    tcpLoose: leafText(ct.tcp_loose),
    tcpHalfOpen: leafText(ct.tcp_half_open_connections),
    tcpMaxRetrans: leafText(ct.tcp_max_retrans),
  };
}

export function conntrackTcpOps(before: ConntrackTcpValues, after: ConntrackTcpValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.tcpLoose, after.tcpLoose, "set_conntrack_tcp_loose", "delete_conntrack_tcp_loose");
  leafDiffOps(ops, before.tcpHalfOpen, after.tcpHalfOpen, "set_conntrack_tcp_half_open", "delete_conntrack_tcp_half_open");
  leafDiffOps(ops, before.tcpMaxRetrans, after.tcpMaxRetrans, "set_conntrack_tcp_max_retrans", "delete_conntrack_tcp_max_retrans");
  return ops;
}

export interface ConntrackLogValues {
  level: string;
  queueSize: string;
  timestamp: boolean;
}

export function conntrackLogValues(config: SystemConfig): ConntrackLogValues {
  const log = config.conntrack_log;
  return { level: leafText(log?.level), queueSize: leafText(log?.queue_size), timestamp: log?.timestamp ?? false };
}

export function conntrackLogOps(before: ConntrackLogValues, after: ConntrackLogValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.level, after.level, "set_conntrack_log_level", "delete_conntrack_log_level");
  leafDiffOps(ops, before.queueSize, after.queueSize, "set_conntrack_log_queue_size", "delete_conntrack_log_queue_size");
  flagDiffOps(ops, before.timestamp, after.timestamp, "set_conntrack_log_timestamp", "delete_conntrack_log_timestamp");
  return ops;
}

/** 1.4 `conntrack timeout`: tcp and udp keyed by the CLI state (`close-wait`). */
export interface ConntrackTimeoutsValues {
  icmp: string;
  other: string;
  tcp: Record<string, string>;
  udp: Record<string, string>;
}

/** A loaded state map (`close_wait`) by CLI state (`close-wait`), as form text. */
function statesByCliName(loaded: object | null | undefined, states: string[]): Record<string, string> {
  const values = (loaded ?? {}) as Record<string, number | null>;
  return Object.fromEntries(states.map((state) => [state, leafText(values[state.replace(/-/g, "_")])]));
}

export function conntrackTimeoutsValues(config: SystemConfig, tcpStates: string[], udpStates: string[]): ConntrackTimeoutsValues {
  const loaded = config.conntrack_global_timeouts;
  return {
    icmp: leafText(loaded?.icmp),
    other: leafText(loaded?.other),
    tcp: statesByCliName(loaded?.tcp, tcpStates),
    udp: statesByCliName(loaded?.udp, udpStates),
  };
}

export function conntrackTimeoutsOps(before: ConntrackTimeoutsValues, after: ConntrackTimeoutsValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.icmp, after.icmp, "set_conntrack_timeout_icmp", "delete_conntrack_timeout_icmp");
  leafDiffOps(ops, before.other, after.other, "set_conntrack_timeout_other", "delete_conntrack_timeout_other");
  for (const [state, value] of Object.entries(after.tcp)) {
    leafDiffOps(ops, before.tcp[state] ?? "", value, "set_conntrack_timeout_tcp", "delete_conntrack_timeout_tcp", { parts: [state] });
  }
  for (const [state, value] of Object.entries(after.udp)) {
    leafDiffOps(ops, before.udp[state] ?? "", value, "set_conntrack_timeout_udp", "delete_conntrack_timeout_udp", { parts: [state] });
  }
  return ops;
}

/** `conntrack ignore` rules and `conntrack timeout custom` rules (the reorder route's `table`). */
export type ConntrackRuleKind = "ignore" | "timeout";

export interface ConntrackRuleValues {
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

export function conntrackRuleValues(
  rule: ConntrackIgnoreRule | ConntrackTimeoutCustomRule | null,
  family: string,
  number: number,
): ConntrackRuleValues {
  const states: Record<string, string> = {};
  let timeoutProtocol: "tcp" | "udp" = "tcp";
  if (rule && "tcp" in rule) {
    const loaded = (rule.tcp ?? rule.udp ?? {}) as Record<string, number | null>;
    if (!rule.tcp && rule.udp) timeoutProtocol = "udp";
    for (const [key, value] of Object.entries(loaded)) {
      if (value != null) states[key.replace(/_/g, "-")] = String(value);
    }
  }
  return {
    family: rule?.ip_version ?? family,
    rule: String(rule?.rule_id ?? number),
    description: leafText(rule?.description),
    protocol: rule && "protocol" in rule ? leafText(rule.protocol) : "",
    sourceAddress: leafText(rule?.source_address),
    sourcePort: leafText(rule?.source_port),
    destinationAddress: leafText(rule?.destination_address),
    destinationPort: leafText(rule?.destination_port),
    inboundInterface: leafText(rule?.inbound_interface),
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

/** New rule (before null) or edited rule; every op carries the rule number first. */
export function conntrackRuleOps(kind: ConntrackRuleKind, before: ConntrackRuleValues | null, after: ConntrackRuleValues): BatchOp[] {
  const table = CONNTRACK_RULE_OPS[kind];
  const rule = (before?.rule ?? after.rule).trim();
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: table.rule[0], value: rule });
  for (const [leaf, pair] of Object.entries(table.leaves) as [ConntrackRuleLeaf, [string, string] | null][]) {
    if (pair) leafDiffOps(ops, before?.[leaf] ?? "", after[leaf], pair[0], pair[1], { parts: [rule] });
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
      leafDiffOps(ops, loaded[state] ?? "", after.states[state] ?? "", setOp, deleteOp, { parts: [rule, state] });
    }
  }
  return ops;
}

// --- Flow accounting / NetFlow -------------------------------------------------

export interface FlowAccountingValues {
  interfaces: string[];
  enableEgress: boolean;
  vrf: string;
}

export function flowAccountingValues(config: SystemConfig): FlowAccountingValues {
  const fa = config.flow_accounting;
  return { interfaces: fa?.interfaces ?? [], enableEgress: fa?.enable_egress ?? false, vrf: leafText(fa?.vrf) };
}

export function flowAccountingOps(before: FlowAccountingValues, after: FlowAccountingValues): BatchOp[] {
  const ops: BatchOp[] = [];
  listDiffOps(ops, before.interfaces, after.interfaces, "set_flow_accounting_interface", "delete_flow_accounting_interface");
  flagDiffOps(ops, before.enableEgress, after.enableEgress, "set_flow_accounting_enable_egress", "delete_flow_accounting_enable_egress");
  leafDiffOps(ops, before.vrf, after.vrf, "set_flow_accounting_vrf", "delete_flow_accounting_vrf");
  return ops;
}

export interface NetflowValues {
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

export function netflowValues(config: SystemConfig): NetflowValues {
  const nf = config.flow_accounting?.netflow;
  return {
    version: leafText(nf?.version),
    engineId: leafText(nf?.engine_id),
    maxFlows: leafText(nf?.max_flows),
    samplingRate: leafText(nf?.sampling_rate),
    sourceAddress: leafText(nf?.source_address),
    activeTimeout: leafText(nf?.active_timeout),
    inactiveTimeout: leafText(nf?.inactive_timeout),
  };
}

/** Version-only leaves are sent only where the device has their node. */
export function netflowOps(before: NetflowValues, after: NetflowValues, nodes: { sourceAddress: boolean; timeouts: boolean }): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, before.version, after.version, "set_flow_accounting_netflow_version", "delete_flow_accounting_netflow_version");
  leafDiffOps(ops, before.engineId, after.engineId, "set_flow_accounting_netflow_engine_id", "delete_flow_accounting_netflow_engine_id");
  leafDiffOps(ops, before.maxFlows, after.maxFlows, "set_flow_accounting_netflow_max_flows", "delete_flow_accounting_netflow_max_flows");
  leafDiffOps(
    ops,
    before.samplingRate,
    after.samplingRate,
    "set_flow_accounting_netflow_sampling_rate",
    "delete_flow_accounting_netflow_sampling_rate",
  );
  if (nodes.sourceAddress) {
    leafDiffOps(
      ops,
      before.sourceAddress,
      after.sourceAddress,
      "set_flow_accounting_netflow_source_address",
      "delete_flow_accounting_netflow_source_address",
    );
  }
  if (nodes.timeouts) {
    leafDiffOps(
      ops,
      before.activeTimeout,
      after.activeTimeout,
      "set_flow_accounting_netflow_active_timeout",
      "delete_flow_accounting_netflow_active_timeout",
    );
    leafDiffOps(
      ops,
      before.inactiveTimeout,
      after.inactiveTimeout,
      "set_flow_accounting_netflow_inactive_timeout",
      "delete_flow_accounting_netflow_inactive_timeout",
    );
  }
  return ops;
}

/** A NetFlow or sFlow collector as its dialog holds it. */
export interface CollectorValues {
  server: string;
  port: string;
  /** NetFlow on 1.5 only. */
  sourceAddress: string;
  sourceInterface: string;
}

export function collectorValues(server: NetflowServer | SflowServer | null): CollectorValues {
  return {
    server: server?.server ?? "",
    port: leafText(server?.port),
    sourceAddress: server && "source_address" in server ? leafText(server.source_address) : "",
    sourceInterface: server && "source_interface" in server ? leafText(server.source_interface) : "",
  };
}

/** New (before null) or edited NetFlow collector; the per-server source leaves only where they exist. */
export function netflowServerOps(before: CollectorValues | null, after: CollectorValues, serverSourceNode: boolean): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_flow_accounting_netflow_server" });
  leafDiffOps(ops, before?.port ?? "", after.port, "set_flow_accounting_netflow_server_port", "delete_flow_accounting_netflow_server_port");
  if (serverSourceNode) {
    leafDiffOps(
      ops,
      before?.sourceAddress ?? "",
      after.sourceAddress,
      "set_flow_accounting_netflow_server_source_address",
      "delete_flow_accounting_netflow_server_source_address",
    );
    leafDiffOps(
      ops,
      before?.sourceInterface ?? "",
      after.sourceInterface,
      "set_flow_accounting_netflow_server_source_interface",
      "delete_flow_accounting_netflow_server_source_interface",
    );
  }
  return ops;
}

/** What removing a NetFlow collector removes: the collector, NetFlow, or all of flow accounting. */
export type NetflowServerRemoval = "server" | "netflow" | "flowAccounting";

/**
 * New flow accounting: its interfaces and, with them, the first NetFlow collector (NetFlow needs a
 * server); null sets up the interfaces alone where NetFlow is optional (1.4).
 */
export function flowAccountingSetupOps(interfaces: string[], collector: CollectorValues | null, serverSourceNode: boolean): BatchOp[] {
  const ops: BatchOp[] = [];
  listDiffOps(ops, [], interfaces, "set_flow_accounting_interface", "delete_flow_accounting_interface");
  if (collector) ops.push(...netflowServerOps(null, collector, serverSourceNode));
  return ops;
}

/**
 * NetFlow needs a server (lab), so the last one goes with its tree. Where NetFlow is optional
 * (`netflowOptional`: 1.4, the interfaces sit on flow-accounting) that is NetFlow alone; on 1.5 the
 * interfaces sit under NetFlow, so it is all of flow accounting.
 */
export function netflowServerRemoval(config: SystemConfig, server: string, netflowOptional: boolean): NetflowServerRemoval {
  const last = (config.flow_accounting?.netflow?.servers ?? []).every((entry) => entry.server === server);
  if (!last) return "server";
  return netflowOptional ? "netflow" : "flowAccounting";
}

// --- 1.4 flow-accounting sFlow ------------------------------------------------------

/** `flow-accounting sflow` (1.4): the agent address and sampling rate; its collectors are entries. */
export interface FlowAccountingSflowValues {
  agentAddress: string;
  samplingRate: string;
}

export function flowAccountingSflowValues(config: SystemConfig): FlowAccountingSflowValues {
  const sf = config.flow_accounting?.sflow;
  return { agentAddress: leafText(sf?.agent_address), samplingRate: leafText(sf?.sampling_rate) };
}

export function flowAccountingSflowOps(before: FlowAccountingSflowValues, after: FlowAccountingSflowValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(
    ops,
    before.agentAddress,
    after.agentAddress,
    "set_flow_accounting_sflow_agent_address",
    "delete_flow_accounting_sflow_agent_address",
  );
  leafDiffOps(
    ops,
    before.samplingRate,
    after.samplingRate,
    "set_flow_accounting_sflow_sampling_rate",
    "delete_flow_accounting_sflow_sampling_rate",
  );
  return ops;
}

export function flowAccountingSflowServerOps(before: CollectorValues | null, after: CollectorValues): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_flow_accounting_sflow_server" });
  leafDiffOps(ops, before?.port ?? "", after.port, "set_flow_accounting_sflow_server_port", "delete_flow_accounting_sflow_server_port");
  return ops;
}

/** `flow-accounting sflow` needs a server (lab): the last one goes with the tree, agent address and sampling rate included. */
export function faSflowServerRemovesSflow(config: SystemConfig, server: string): boolean {
  return (config.flow_accounting?.sflow?.servers ?? []).every((entry) => entry.server === server);
}

// --- sFlow (`system sflow`, both versions) ------------------------------------------

export interface SflowValues {
  agentAddress: string;
  agentInterface: string;
  dropMonitorLimit: string;
  enableEgress: boolean;
  interfaces: string[];
  polling: string;
  samplingRate: string;
  vrf: string;
}

export function sflowValues(config: SystemConfig): SflowValues {
  const sf = config.sflow;
  return {
    agentAddress: leafText(sf?.agent_address),
    agentInterface: leafText(sf?.agent_interface),
    dropMonitorLimit: leafText(sf?.drop_monitor_limit),
    enableEgress: sf?.enable_egress ?? false,
    interfaces: sf?.interfaces ?? [],
    polling: leafText(sf?.polling),
    samplingRate: leafText(sf?.sampling_rate),
    vrf: leafText(sf?.vrf),
  };
}

/** The 1.5 enable-egress flag is sent only where the device has its node. */
export function sflowOps(before: SflowValues, after: SflowValues, enableEgressNode: boolean): BatchOp[] {
  const ops: BatchOp[] = [];
  listDiffOps(ops, before.interfaces, after.interfaces, "set_sflow_interface", "delete_sflow_interface");
  leafDiffOps(ops, before.agentAddress, after.agentAddress, "set_sflow_agent_address", "delete_sflow_agent_address");
  leafDiffOps(ops, before.agentInterface, after.agentInterface, "set_sflow_agent_interface", "delete_sflow_agent_interface");
  leafDiffOps(ops, before.dropMonitorLimit, after.dropMonitorLimit, "set_sflow_drop_monitor_limit", "delete_sflow_drop_monitor_limit");
  if (enableEgressNode) {
    flagDiffOps(ops, before.enableEgress, after.enableEgress, "set_sflow_enable_egress", "delete_sflow_enable_egress");
  }
  leafDiffOps(ops, before.polling, after.polling, "set_sflow_polling", "delete_sflow_polling");
  leafDiffOps(ops, before.samplingRate, after.samplingRate, "set_sflow_sampling_rate", "delete_sflow_sampling_rate");
  leafDiffOps(ops, before.vrf, after.vrf, "set_sflow_vrf", "delete_sflow_vrf");
  return ops;
}

export function sflowServerOps(before: CollectorValues | null, after: CollectorValues): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_sflow_server" });
  leafDiffOps(ops, before?.port ?? "", after.port, "set_sflow_server_port", "delete_sflow_server_port");
  return ops;
}

/** New `system sflow`: its interfaces and first collector in one commit (it needs both, lab). */
export function sflowSetupOps(interfaces: string[], collector: CollectorValues): BatchOp[] {
  const ops: BatchOp[] = [];
  listDiffOps(ops, [], interfaces, "set_sflow_interface", "delete_sflow_interface");
  ops.push(...sflowServerOps(null, collector));
  return ops;
}

/** `system sflow` needs a server (lab): the last one goes with `system sflow`. */
export function sflowServerRemovesSflow(config: SystemConfig, server: string): boolean {
  return (config.sflow?.servers ?? []).every((entry) => entry.server === server);
}
