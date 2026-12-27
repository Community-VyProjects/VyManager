// Pure save-op builders of the system settings screen: the values each form holds ("" = unset) and the
// batch ops of an edit. The service in ./system-settings sends them.

import type {
  ConntrackIgnoreRule,
  ConntrackTimeoutCustomRule,
  LoginSshKey,
  LoginUser,
  NetflowServer,
  RadiusConfig,
  RadiusServer,
  SflowServer,
  SyslogFacility,
  SystemConfig,
  TacacsConfig,
  TacacsServer,
  TaskSchedulerTask,
} from "./system-settings";

export interface BatchOp {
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
export function deletesFirst(ops: BatchOp[]): BatchOp[] {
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

/**
 * An archive URL as GET /config shows it: the user part (up to the last `@`) has its password
 * replaced by the mask, or is the mask when it has no `:` (the backend's `mask_archive_location`).
 */
export function maskArchiveLocation(url: string): string {
  const sep = url.indexOf("://");
  if (sep < 0) return url;
  const rest = url.slice(sep + 3);
  const at = rest.lastIndexOf("@");
  if (at < 0) return url;
  const userinfo = rest.slice(0, at);
  const colon = userinfo.indexOf(":");
  const user = colon < 0 ? SECRET_MASK : `${userinfo.slice(0, colon)}:${SECRET_MASK}`;
  return `${url.slice(0, sep)}://${user}@${rest.slice(at + 1)}`;
}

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

// ----------------------------------------------------------------------------
// Named entries: login users and their SSH keys, operator groups, static hosts, RADIUS / TACACS+
// servers, tasks (the entry name is the request's item)
// ----------------------------------------------------------------------------

export function userCreateOps(values: LoginUserValues): BatchOp[] {
  const ops: BatchOp[] = [{ op: "set_login_user" }];
  if (values.fullName.trim()) ops.push({ op: "set_user_full_name", value: values.fullName.trim() });
  pushUserPassword(ops, values);
  return ops;
}

/** Sets only what changed; a blank password keeps the stored one. */
export function userUpdateOps(user: LoginUser, values: LoginUserValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leafDiffOps(ops, user.full_name ?? "", values.fullName, "set_user_full_name", "delete_user_full_name");
  pushUserPassword(ops, values);
  return ops;
}

export function sshKeyAddOps(keyName: string, keyType: string, keyData: string): BatchOp[] {
  return [
    { op: "set_user_public_key_type", value: `${keyName},${keyType}` },
    { op: "set_user_public_key", value: `${keyName},${keyData}` },
  ];
}

/** Edit of a stored key: the type when it changed, the key body only when a new one is given. */
export function sshKeyUpdateOps(key: LoginSshKey, keyType: string, keyData: string): BatchOp[] {
  const ops: BatchOp[] = [];
  if (keyType && keyType !== (key.key_type ?? "")) {
    ops.push({ op: "set_user_public_key_type", value: `${key.key_name},${keyType}` });
  }
  if (keyData.trim()) ops.push({ op: "set_user_public_key", value: `${key.key_name},${keyData.trim()}` });
  return ops;
}

/** Operator group (1.5): create (before null) or edit its allow list. */
export function operatorGroupOps(before: string[] | null, after: string[]): BatchOp[] {
  const ops: BatchOp[] = [];
  listDiffOps(ops, before ?? [], after, "set_operator_group_allow", "delete_operator_group_allow");
  return ops;
}

/**
 * Create (before null) or edit a host: new addresses are set and removed ones deleted in the same
 * commit (the save check keeps one address), aliases diffed. Never a delete-and-recreate.
 */
export function staticHostOps(before: StaticHostValues | null, after: StaticHostValues): BatchOp[] {
  const ops: BatchOp[] = [];
  listDiffOps(ops, before?.inet ?? [], after.inet, "set_static_host", "delete_static_host_inet");
  listDiffOps(ops, before?.aliases ?? [], after.aliases, "add_static_host_alias", "delete_static_host_alias");
  return ops;
}

/** Create (before null) or edit one RADIUS server: changed leaves set, cleared ones deleted, a blank key kept. */
export function radiusServerOps(before: RadiusServer | null, after: AuthServerValues): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_radius_server" });
  if (after.key) ops.push({ op: "set_radius_server_key", value: after.key });
  leafDiffOps(ops, leafText(before?.port), after.port, "set_radius_server_port", "delete_radius_server_port");
  leafDiffOps(ops, leafText(before?.priority), after.priority, "set_radius_server_priority", "delete_radius_server_priority");
  leafDiffOps(ops, leafText(before?.timeout), after.timeout, "set_radius_server_timeout", "delete_radius_server_timeout");
  flagDiffOps(ops, before?.disable ?? false, after.disable, "set_radius_server_disable", "delete_radius_server_disable");
  return ops;
}

/** Create (before null) or edit one TACACS+ server: changed leaves set, cleared ones deleted, a blank key kept. */
export function tacacsServerOps(before: TacacsServer | null, after: AuthServerValues): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_tacacs_server" });
  if (after.key) ops.push({ op: "set_tacacs_server_key", value: after.key });
  leafDiffOps(ops, leafText(before?.port), after.port, "set_tacacs_server_port", "delete_tacacs_server_port");
  flagDiffOps(ops, before?.disable ?? false, after.disable, "set_tacacs_server_disable", "delete_tacacs_server_disable");
  return ops;
}

/** Create (before null) or edit a task; the service sends deletes first, so interval / crontab-spec switch. */
export function taskOps(before: TaskSchedulerTask | null, after: TaskValues): BatchOp[] {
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
  return ops;
}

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

/** Removes the whole target (the target name is the request's item). */
export function syslogTargetRemoveOps(kind: SyslogTargetKind): BatchOp[] {
  return [{ op: SYSLOG_TARGET_OPS[kind].remove }];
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

/** Removes one rule (the family is the request's item). */
export function conntrackRuleDeleteOps(kind: ConntrackRuleKind, rule: number): BatchOp[] {
  return [{ op: CONNTRACK_RULE_OPS[kind].rule[1], value: String(rule) }];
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

/** Which version-only NetFlow leaves this device has (`versioned_nodes`). */
export interface NetflowNodes {
  /** `flow-accounting netflow source-address` (1.4). */
  sourceAddress: boolean;
  /** `flow-accounting netflow active-timeout` (1.5). */
  activeTimeout: boolean;
  /** `flow-accounting netflow inactive-timeout` (1.5). */
  inactiveTimeout: boolean;
}

/** Version-only leaves are sent only where the device has their node. */
export function netflowOps(before: NetflowValues, after: NetflowValues, nodes: NetflowNodes): BatchOp[] {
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
  if (nodes.activeTimeout) {
    leafDiffOps(
      ops,
      before.activeTimeout,
      after.activeTimeout,
      "set_flow_accounting_netflow_active_timeout",
      "delete_flow_accounting_netflow_active_timeout",
    );
  }
  if (nodes.inactiveTimeout) {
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

/** Which per-server source leaves this device has (`versioned_nodes`, 1.5). */
export interface NetflowServerNodes {
  /** `flow-accounting netflow server source-address`. */
  sourceAddress: boolean;
  /** `flow-accounting netflow server source-interface`. */
  sourceInterface: boolean;
}

/** New (before null) or edited NetFlow collector; the per-server source leaves only where they exist. */
export function netflowServerOps(before: CollectorValues | null, after: CollectorValues, serverNodes: NetflowServerNodes): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_flow_accounting_netflow_server" });
  leafDiffOps(ops, before?.port ?? "", after.port, "set_flow_accounting_netflow_server_port", "delete_flow_accounting_netflow_server_port");
  if (serverNodes.sourceAddress) {
    leafDiffOps(
      ops,
      before?.sourceAddress ?? "",
      after.sourceAddress,
      "set_flow_accounting_netflow_server_source_address",
      "delete_flow_accounting_netflow_server_source_address",
    );
  }
  if (serverNodes.sourceInterface) {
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
export function flowAccountingSetupOps(interfaces: string[], collector: CollectorValues | null, serverNodes: NetflowServerNodes): BatchOp[] {
  const ops: BatchOp[] = [];
  listDiffOps(ops, [], interfaces, "set_flow_accounting_interface", "delete_flow_accounting_interface");
  if (collector) ops.push(...netflowServerOps(null, collector, serverNodes));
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
