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
import {
  flag, leaf, MASKED_SECRET, multi, rawLeaf, rawList, rawText, requiredLeaf, requiredSecretLeaf, secretLeaf, secretText, text, wholeLeaf,
} from "../save-ops";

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

/** Login user dialog fields ("" = unset); a blank password keeps the stored one. */
export interface LoginUserValues {
  fullName: string;
  password: string;
  /** The password is a crypt hash (``encrypted-password``), not plain text. */
  encrypted: boolean;
  disabled: boolean;
  homeDirectory: string;
  /** The key holds the mask while one is stored: unchanged keeps it, cleared deletes it. */
  otpKey: string;
  otpRateLimit: string;
  otpRateTime: string;
  otpWindowSize: string;
  /** 1.5 only */
  principals: string[];
  /** 1.5 only */
  operatorGroups: string[];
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

function pushUserPassword(ops: BatchOp[], values: LoginUserValues): void {
  const op = values.encrypted ? "set_user_encrypted_password" : "set_user_plaintext_password";
  requiredSecretLeaf(ops, op, secretText(values.password));
}

/**
 * Ops of a general card edit. Performance: one profile where `performanceMulti` is false (a set replaces
 * it, clearing deletes the leaf); several where it is true (a set adds one, a removed profile is deleted
 * by value, removing every profile deletes the leaf).
 */
export function generalOps(before: GeneralValues, after: GeneralValues, performanceMulti: boolean): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_hostname", "delete_hostname", before.hostname, after.hostname);
  leaf(ops, "set_domain_name", "delete_domain_name", before.domainName, after.domainName);
  leaf(ops, "set_time_zone", "delete_time_zone", before.timeZone, after.timeZone);
  multi(ops, "add_name_server", "delete_name_server",
    before.nameServers, after.nameServers, { clearOp: "delete_all_name_servers" });
  multi(ops, "add_domain_search", "delete_domain_search", before.domainSearch, after.domainSearch);
  if (after.performance.length === 0) {
    if (before.performance.length > 0) ops.push({ op: "delete_performance" });
  } else if (performanceMulti) {
    multi(ops, "set_performance", "delete_performance_profile", before.performance, after.performance);
  } else {
    leaf(ops, "set_performance", "delete_performance", before.performance[0], after.performance[0]);
  }
  return ops;
}

// ----------------------------------------------------------------------------
// Advanced and IP settings cards: values as the form holds them ("" = unset) and the ops of an edit
// ----------------------------------------------------------------------------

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
  const user = colon < 0 ? MASKED_SECRET : `${userinfo.slice(0, colon)}:${MASKED_SECRET}`;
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
  return { commitRevisions: text(config.config_management.commit_revisions) };
}

export function configManagementOps(before: ConfigManagementValues, after: ConfigManagementValues): BatchOp[] {
  const ops: BatchOp[] = [];
  wholeLeaf(ops, "set_commit_revisions", "delete_commit_revisions", before.commitRevisions, after.commitRevisions);
  return ops;
}

export function systemOptionValues(config: SystemConfig): SystemOptionValues {
  const o = config.options;
  return {
    keyboardLayout: text(o?.keyboard_layout),
    timeFormat: text(o?.time_format),
    ctrlAltDelete: text(o?.ctrl_alt_delete),
    startupBeep: o?.startup_beep ?? false,
    disableUsbAutosuspend: o?.disable_usb_autosuspend ?? false,
    rebootOnPanic: o?.reboot_on_panic ?? false,
    rootPartitionAutoResize: o?.root_partition_auto_resize ?? false,
    rebootOnUpgradeFailure: text(o?.reboot_on_upgrade_failure),
    httpSourceAddress: text(o?.http_client?.source_address),
    httpSourceInterface: text(o?.http_client?.source_interface),
    sshSourceAddress: text(o?.ssh_client?.source_address),
    sshSourceInterface: text(o?.ssh_client?.source_interface),
    consolePowersave: config.console_powersave,
    accelerationQat: config.acceleration?.qat ?? false,
  };
}

export function systemOptionOps(before: SystemOptionValues, after: SystemOptionValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_option_keyboard_layout", "delete_option_keyboard_layout", before.keyboardLayout, after.keyboardLayout);
  leaf(ops, "set_option_time_format", "delete_option_time_format", before.timeFormat, after.timeFormat);
  leaf(ops, "set_option_ctrl_alt_delete", "delete_option_ctrl_alt_delete", before.ctrlAltDelete, after.ctrlAltDelete);
  flag(ops, "set_option_startup_beep", "delete_option_startup_beep", before.startupBeep, after.startupBeep);
  flag(ops, "set_option_disable_usb_autosuspend", "delete_option_disable_usb_autosuspend",
    before.disableUsbAutosuspend, after.disableUsbAutosuspend);
  flag(ops, "set_option_reboot_on_panic", "delete_option_reboot_on_panic", before.rebootOnPanic, after.rebootOnPanic);
  flag(ops, "set_option_root_partition_auto_resize", "delete_option_root_partition_auto_resize",
    before.rootPartitionAutoResize, after.rootPartitionAutoResize);
  wholeLeaf(ops, "set_option_reboot_on_upgrade_failure", "delete_option_reboot_on_upgrade_failure",
    before.rebootOnUpgradeFailure, after.rebootOnUpgradeFailure);
  leaf(ops, "set_option_http_client_source_address", "delete_option_http_client_source_address",
    before.httpSourceAddress, after.httpSourceAddress);
  leaf(ops, "set_option_http_client_source_interface", "delete_option_http_client_source_interface",
    before.httpSourceInterface, after.httpSourceInterface);
  leaf(ops, "set_option_ssh_client_source_address", "delete_option_ssh_client_source_address",
    before.sshSourceAddress, after.sshSourceAddress);
  leaf(ops, "set_option_ssh_client_source_interface", "delete_option_ssh_client_source_interface",
    before.sshSourceInterface, after.sshSourceInterface);
  flag(ops, "set_console_powersave", "delete_console_powersave", before.consolePowersave, after.consolePowersave);
  flag(ops, "set_acceleration_qat", "delete_acceleration_qat", before.accelerationQat, after.accelerationQat);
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
    amdPstateDriver: text(k?.amd_pstate_driver),
    disableHpet: k?.disable_hpet ?? false,
    disableMce: k?.disable_mce ?? false,
    disableSoftlockup: k?.disable_softlockup ?? false,
    disableNmiWatchdog: k?.cpu?.disable_nmi_watchdog ?? false,
    isolateCpus: text(k?.cpu?.isolate_cpus),
    nohzFull: text(k?.cpu?.nohz_full),
    rcuNoCbs: text(k?.cpu?.rcu_no_cbs),
    defaultHugepageSize: text(k?.memory?.default_hugepage_size),
    disableNumaBalancing: k?.memory?.disable_numa_balancing ?? false,
    maxMapCount: text(limits?.max_map_count),
    shmmax: text(limits?.shmmax),
  };
}

export function kernelOps(before: KernelValues, after: KernelValues): BatchOp[] {
  const ops: BatchOp[] = [];
  flag(ops, "set_option_kernel_quiet", "delete_option_kernel_quiet", before.quiet, after.quiet);
  flag(ops, "set_option_kernel_disable_mitigations", "delete_option_kernel_disable_mitigations",
    before.disableMitigations, after.disableMitigations);
  flag(ops, "set_option_kernel_disable_power_saving", "delete_option_kernel_disable_power_saving",
    before.disablePowerSaving, after.disablePowerSaving);
  flag(ops, "set_option_kernel_debug_wireguard", "delete_option_kernel_debug_wireguard",
    before.debugWireguard, after.debugWireguard);
  leaf(ops, "set_option_kernel_amd_pstate_driver", "delete_option_kernel_amd_pstate_driver",
    before.amdPstateDriver, after.amdPstateDriver);
  flag(ops, "set_option_kernel_disable_hpet", "delete_option_kernel_disable_hpet", before.disableHpet, after.disableHpet);
  flag(ops, "set_option_kernel_disable_mce", "delete_option_kernel_disable_mce", before.disableMce, after.disableMce);
  flag(ops, "set_option_kernel_disable_softlockup", "delete_option_kernel_disable_softlockup",
    before.disableSoftlockup, after.disableSoftlockup);
  flag(ops, "set_option_kernel_cpu_disable_nmi_watchdog", "delete_option_kernel_cpu_disable_nmi_watchdog",
    before.disableNmiWatchdog, after.disableNmiWatchdog);
  leaf(ops, "set_option_kernel_cpu_isolate", "delete_option_kernel_cpu_isolate", before.isolateCpus, after.isolateCpus);
  leaf(ops, "set_option_kernel_cpu_nohz_full", "delete_option_kernel_cpu_nohz_full", before.nohzFull, after.nohzFull);
  leaf(ops, "set_option_kernel_cpu_rcu_no_cbs", "delete_option_kernel_cpu_rcu_no_cbs", before.rcuNoCbs, after.rcuNoCbs);
  leaf(ops, "set_option_kernel_memory_default_hugepage_size", "delete_option_kernel_memory_default_hugepage_size",
    before.defaultHugepageSize, after.defaultHugepageSize);
  flag(ops, "set_option_kernel_memory_disable_numa_balancing", "delete_option_kernel_memory_disable_numa_balancing",
    before.disableNumaBalancing, after.disableNumaBalancing);
  wholeLeaf(ops, "set_option_resource_limits_max_map_count", "delete_option_resource_limits_max_map_count",
    before.maxMapCount, after.maxMapCount);
  wholeLeaf(ops, "set_option_resource_limits_shmmax", "delete_option_resource_limits_shmmax", before.shmmax, after.shmmax);
  return ops;
}

export function watchdogValues(config: SystemConfig): WatchdogValues {
  const w = config.watchdog;
  return {
    timeout: text(w?.timeout),
    rebootTimeout: text(w?.reboot_timeout),
    shutdownTimeout: text(w?.shutdown_timeout),
    module: text(w?.module),
  };
}

export function watchdogOps(before: WatchdogValues, after: WatchdogValues): BatchOp[] {
  const ops: BatchOp[] = [];
  wholeLeaf(ops, "set_watchdog_timeout", "delete_watchdog_timeout", before.timeout, after.timeout);
  wholeLeaf(ops, "set_watchdog_reboot_timeout", "delete_watchdog_reboot_timeout", before.rebootTimeout, after.rebootTimeout);
  wholeLeaf(ops, "set_watchdog_shutdown_timeout", "delete_watchdog_shutdown_timeout",
    before.shutdownTimeout, after.shutdownTimeout);
  leaf(ops, "set_watchdog_module", "delete_watchdog_module", before.module, after.module);
  return ops;
}

export function wirelessOps(before: string, after: string): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_wireless_country_code", "delete_wireless_country_code", before, after);
  return ops;
}

export function frrValues(config: SystemConfig): FrrValues {
  const f = config.frr;
  return {
    profile: text(f?.profile),
    descriptors: text(f?.descriptors),
    bmp: f?.bmp ?? false,
    irdp: f?.irdp ?? false,
    snmp: f?.snmp ?? [],
  };
}

export function frrOps(before: FrrValues, after: FrrValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_frr_profile", "delete_frr_profile", before.profile, after.profile);
  wholeLeaf(ops, "set_frr_descriptors", "delete_frr_descriptors", before.descriptors, after.descriptors);
  flag(ops, "set_frr_bmp", "delete_frr_bmp", before.bmp, after.bmp);
  flag(ops, "set_frr_irdp", "delete_frr_irdp", before.irdp, after.irdp);
  multi(ops, "set_frr_snmp_daemon", "delete_frr_snmp_daemon", before.snmp, after.snmp);
  return ops;
}

export function lcdValues(config: SystemConfig): LcdValues {
  return { model: text(config.lcd?.model), device: text(config.lcd?.device) };
}

/** Clearing both leaves deletes ``system lcd`` itself, so no empty node stays behind. */
export function lcdOps(before: LcdValues, after: LcdValues): BatchOp[] {
  if ((before.model || before.device) && !after.model.trim() && !after.device.trim()) {
    return [{ op: "delete_lcd" }];
  }
  const ops: BatchOp[] = [];
  leaf(ops, "set_lcd_model", "delete_lcd_model", before.model, after.model);
  leaf(ops, "set_lcd_device", "delete_lcd_device", before.device, after.device);
  return ops;
}

export function logsValues(config: SystemConfig): LogsValues {
  return {
    atopMaxSize: text(config.logs?.atop?.max_size),
    atopRotate: text(config.logs?.atop?.rotate_count),
    messagesMaxSize: text(config.logs?.messages?.max_size),
    messagesRotate: text(config.logs?.messages?.rotate_count),
  };
}

export function logsOps(before: LogsValues, after: LogsValues): BatchOp[] {
  const ops: BatchOp[] = [];
  wholeLeaf(ops, "set_logrotate_atop_max_size", "delete_logrotate_atop_max_size", before.atopMaxSize, after.atopMaxSize);
  wholeLeaf(ops, "set_logrotate_atop_rotate", "delete_logrotate_atop_rotate", before.atopRotate, after.atopRotate);
  wholeLeaf(ops, "set_logrotate_messages_max_size", "delete_logrotate_messages_max_size",
    before.messagesMaxSize, after.messagesMaxSize);
  wholeLeaf(ops, "set_logrotate_messages_rotate", "delete_logrotate_messages_rotate", before.messagesRotate, after.messagesRotate);
  return ops;
}

export function updateCheckValues(config: SystemConfig): UpdateCheckValues {
  return { url: text(config.update_check?.url), autoCheck: config.update_check?.auto_check ?? false };
}

export function updateCheckOps(before: UpdateCheckValues, after: UpdateCheckValues): BatchOp[] {
  const ops: BatchOp[] = [];
  flag(ops, "set_update_check_auto_check", "delete_update_check_auto_check", before.autoCheck, after.autoCheck);
  leaf(ops, "set_update_check_url", "delete_update_check_url", before.url, after.url);
  return ops;
}

export function proxyValues(config: SystemConfig): ProxyValues {
  const p = config.proxy;
  return {
    url: text(p?.url),
    port: text(p?.port),
    username: text(p?.username),
    password: rawText(p?.password),
  };
}

/** Clearing every field deletes ``system proxy``; the loaded mask is never sent back. */
export function proxyOps(before: ProxyValues, after: ProxyValues): BatchOp[] {
  const had = Boolean(before.url || before.port || before.username || before.password);
  if (had && !after.url.trim() && !after.port.trim() && !after.username.trim() && !after.password.trim()) {
    return [{ op: "delete_proxy" }];
  }
  const ops: BatchOp[] = [];
  leaf(ops, "set_proxy_url", "delete_proxy_url", before.url, after.url);
  wholeLeaf(ops, "set_proxy_port", "delete_proxy_port", before.port, after.port);
  leaf(ops, "set_proxy_username", "delete_proxy_username", before.username, after.username);
  secretLeaf(ops, "set_proxy_password", "delete_proxy_password", before.password, secretText(after.password));
  return ops;
}

export function ipValues(config: SystemConfig): IpValues {
  const ip = config.ip;
  return {
    arpTableSize: text(ip?.arp_ndp_table_size),
    disableForwarding: ip?.disable_forwarding ?? false,
    multipathIgnoreUnreachable: ip?.multipath_ignore_unreachable ?? false,
    multipathLayer4Hashing: ip?.multipath_layer4_hashing ?? false,
    nhtNoResolveViaDefault: ip?.nht_no_resolve_via_default ?? false,
    tcpMssBase: text(ip?.tcp_mss_base),
    tcpMssFloor: text(ip?.tcp_mss_floor),
    tcpMssProbing: text(ip?.tcp_mss_probing),
  };
}

export function ipOps(before: IpValues, after: IpValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_ip_arp_table_size", "delete_ip_arp_table_size", before.arpTableSize, after.arpTableSize);
  flag(ops, "set_ip_disable_forwarding", "delete_ip_disable_forwarding", before.disableForwarding, after.disableForwarding);
  flag(ops, "set_ip_multipath_ignore_unreachable", "delete_ip_multipath_ignore_unreachable",
    before.multipathIgnoreUnreachable, after.multipathIgnoreUnreachable);
  flag(ops, "set_ip_multipath_layer4_hashing", "delete_ip_multipath_layer4_hashing",
    before.multipathLayer4Hashing, after.multipathLayer4Hashing);
  flag(ops, "set_ip_nht_no_resolve_via_default", "delete_ip_nht_no_resolve_via_default",
    before.nhtNoResolveViaDefault, after.nhtNoResolveViaDefault);
  wholeLeaf(ops, "set_ip_tcp_mss_base", "delete_ip_tcp_mss_base", before.tcpMssBase, after.tcpMssBase);
  wholeLeaf(ops, "set_ip_tcp_mss_floor", "delete_ip_tcp_mss_floor", before.tcpMssFloor, after.tcpMssFloor);
  leaf(ops, "set_ip_tcp_mss_probing", "delete_ip_tcp_mss_probing", before.tcpMssProbing, after.tcpMssProbing);
  return ops;
}

export function ipv6Values(config: SystemConfig): Ipv6Values {
  const ip = config.ipv6;
  return {
    neighborTableSize: text(ip?.neighbor_table_size),
    disableForwarding: ip?.disable_forwarding ?? false,
    multipathLayer4Hashing: ip?.multipath_layer4_hashing ?? false,
    nhtNoResolveViaDefault: ip?.nht_no_resolve_via_default ?? false,
    strictDad: ip?.strict_dad ?? false,
  };
}

export function ipv6Ops(before: Ipv6Values, after: Ipv6Values): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_ipv6_neighbor_table_size", "delete_ipv6_neighbor_table_size",
    before.neighborTableSize, after.neighborTableSize);
  flag(ops, "set_ipv6_disable_forwarding", "delete_ipv6_disable_forwarding",
    before.disableForwarding, after.disableForwarding);
  flag(ops, "set_ipv6_multipath_layer4_hashing", "delete_ipv6_multipath_layer4_hashing",
    before.multipathLayer4Hashing, after.multipathLayer4Hashing);
  flag(ops, "set_ipv6_nht_no_resolve_via_default", "delete_ipv6_nht_no_resolve_via_default",
    before.nhtNoResolveViaDefault, after.nhtNoResolveViaDefault);
  flag(ops, "set_ipv6_strict_dad", "delete_ipv6_strict_dad", before.strictDad, after.strictDad);
  return ops;
}

export function loginSettingsValues(config: SystemConfig): LoginSettingsValues {
  return {
    timeout: text(config.login.timeout),
    maxSessions: text(config.max_login_session),
    preBanner: rawText(config.login.banners.pre_login),
    postBanner: rawText(config.login.banners.post_login),
  };
}

/** Banners are sent as typed (spaces kept); a cleared field deletes its leaf. */
export function loginSettingsOps(before: LoginSettingsValues, after: LoginSettingsValues): BatchOp[] {
  const ops: BatchOp[] = [];
  wholeLeaf(ops, "set_login_timeout", "delete_login_timeout", before.timeout, after.timeout);
  wholeLeaf(ops, "set_max_login_session", "delete_max_login_session", before.maxSessions, after.maxSessions);
  rawLeaf(ops, "set_pre_login_banner", "delete_pre_login_banner", before.preBanner, after.preBanner);
  rawLeaf(ops, "set_post_login_banner", "delete_post_login_banner", before.postBanner, after.postBanner);
  return ops;
}

export function radiusGlobalValues(radius: RadiusConfig | null): RadiusGlobalValues {
  return {
    securityMode: text(radius?.security_mode),
    sourceAddresses: radius?.source_addresses ?? [],
    vrf: text(radius?.vrf),
  };
}

export function radiusGlobalOps(before: RadiusGlobalValues, after: RadiusGlobalValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_radius_security_mode", "delete_radius_security_mode", before.securityMode, after.securityMode);
  multi(ops, "set_radius_source_address", "delete_radius_source_address", before.sourceAddresses, after.sourceAddresses);
  leaf(ops, "set_radius_vrf", "delete_radius_vrf", before.vrf, after.vrf);
  return ops;
}

export function tacacsGlobalValues(tacacs: TacacsConfig | null): TacacsGlobalValues {
  return {
    securityMode: text(tacacs?.security_mode),
    sourceAddress: text(tacacs?.source_address),
    timeout: text(tacacs?.timeout),
    vrf: text(tacacs?.vrf),
  };
}

export function tacacsGlobalOps(before: TacacsGlobalValues, after: TacacsGlobalValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_tacacs_security_mode", "delete_tacacs_security_mode", before.securityMode, after.securityMode);
  leaf(ops, "set_tacacs_source_address", "delete_tacacs_source_address", before.sourceAddress, after.sourceAddress);
  wholeLeaf(ops, "set_tacacs_timeout", "delete_tacacs_timeout", before.timeout, after.timeout);
  leaf(ops, "set_tacacs_vrf", "delete_tacacs_vrf", before.vrf, after.vrf);
  return ops;
}

// ----------------------------------------------------------------------------
// Named entries: login users and their SSH keys, operator groups, static hosts, RADIUS / TACACS+
// servers, tasks (the entry name is the request's item)
// ----------------------------------------------------------------------------

/** The dialog fields of a stored user, or of a new one (null). */
export function loginUserValues(user: LoginUser | null): LoginUserValues {
  return {
    fullName: text(user?.full_name),
    password: "",
    encrypted: false,
    disabled: user?.disabled ?? false,
    homeDirectory: text(user?.home_directory),
    otpKey: rawText(user?.otp?.key),
    otpRateLimit: text(user?.otp?.rate_limit),
    otpRateTime: text(user?.otp?.rate_time),
    otpWindowSize: text(user?.otp?.window_size),
    principals: rawList(user?.principals),
    operatorGroups: rawList(user?.operator_groups),
  };
}

/** Clearing the key and every limit deletes ``otp`` itself, so no empty node stays behind. */
function pushUserOtp(ops: BatchOp[], before: LoginUserValues, after: LoginUserValues): void {
  const isSet = (v: LoginUserValues) => [v.otpKey, v.otpRateLimit, v.otpRateTime, v.otpWindowSize].some((value) => text(value));
  if (isSet(before) && !isSet(after)) {
    ops.push({ op: "delete_user_otp" });
    return;
  }
  secretLeaf(ops, "set_user_otp_key", "delete_user_otp_key", before.otpKey, text(after.otpKey));
  wholeLeaf(ops, "set_user_otp_rate_limit", "delete_user_otp_rate_limit", before.otpRateLimit, after.otpRateLimit);
  wholeLeaf(ops, "set_user_otp_rate_time", "delete_user_otp_rate_time", before.otpRateTime, after.otpRateTime);
  wholeLeaf(ops, "set_user_otp_window_size", "delete_user_otp_window_size", before.otpWindowSize, after.otpWindowSize);
}

/** The commit refuses ``operator`` without a group, so removing every group deletes the node. */
function pushUserLeaves(ops: BatchOp[], before: LoginUserValues, after: LoginUserValues): void {
  leaf(ops, "set_user_full_name", "delete_user_full_name", before.fullName, after.fullName);
  pushUserPassword(ops, after);
  leaf(ops, "set_user_home_directory", "delete_user_home_directory", before.homeDirectory, after.homeDirectory);
  pushUserOtp(ops, before, after);
  multi(ops, "set_user_principal", "delete_user_principal", before.principals, after.principals);
  multi(ops, "set_user_operator_group", "delete_user_operator_group", before.operatorGroups, after.operatorGroups,
    { clearOp: "delete_user_operator" });
  flag(ops, "set_user_disable", "delete_user_disable", before.disabled, after.disabled);
}

export function userCreateOps(values: LoginUserValues): BatchOp[] {
  const ops: BatchOp[] = [{ op: "set_login_user" }];
  pushUserLeaves(ops, loginUserValues(null), values);
  return ops;
}

/** Sets only what changed; a blank password keeps the stored one. */
export function userUpdateOps(user: LoginUser, values: LoginUserValues): BatchOp[] {
  const ops: BatchOp[] = [];
  pushUserLeaves(ops, loginUserValues(user), values);
  return ops;
}

export function sshKeyAddOps(keyName: string, keyType: string, keyData: string, options: string): BatchOp[] {
  return sshKeyUpdateOps({ key_name: keyName, key_type: null, options: null }, keyType, keyData, options);
}

/** Edit of a stored key: the type and options when they changed, the key body only when a new one is given. */
export function sshKeyUpdateOps(key: LoginSshKey, keyType: string, keyData: string, options: string): BatchOp[] {
  const ops: BatchOp[] = [];
  requiredLeaf(ops, "set_user_public_key_type", key.key_type, keyType, key.key_name);
  requiredLeaf(ops, "set_user_public_key", null, keyData, key.key_name);
  leaf(ops, "set_user_public_key_options", "delete_user_public_key_options", key.options, options, key.key_name);
  return ops;
}

/** Operator group (1.5): create (before null) or edit its allow list. */
export function operatorGroupOps(before: string[] | null, after: string[]): BatchOp[] {
  const ops: BatchOp[] = [];
  multi(ops, "set_operator_group_allow", "delete_operator_group_allow", before ?? [], after);
  return ops;
}

/**
 * Create (before null) or edit a host: new addresses are set and removed ones deleted in the same
 * commit (the save check keeps one address), aliases diffed. Never a delete-and-recreate.
 */
export function staticHostOps(before: StaticHostValues | null, after: StaticHostValues): BatchOp[] {
  const ops: BatchOp[] = [];
  multi(ops, "set_static_host", "delete_static_host_inet", before?.inet ?? [], after.inet);
  multi(ops, "add_static_host_alias", "delete_static_host_alias", before?.aliases ?? [], after.aliases);
  return ops;
}

/** Create (before null) or edit one RADIUS server: changed leaves set, cleared ones deleted, a blank key kept. */
export function radiusServerOps(before: RadiusServer | null, after: AuthServerValues): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_radius_server" });
  requiredSecretLeaf(ops, "set_radius_server_key", secretText(after.key));
  wholeLeaf(ops, "set_radius_server_port", "delete_radius_server_port", before?.port, after.port);
  wholeLeaf(ops, "set_radius_server_priority", "delete_radius_server_priority", before?.priority, after.priority);
  wholeLeaf(ops, "set_radius_server_timeout", "delete_radius_server_timeout", before?.timeout, after.timeout);
  flag(ops, "set_radius_server_disable", "delete_radius_server_disable", before?.disable ?? false, after.disable);
  return ops;
}

/** Create (before null) or edit one TACACS+ server: changed leaves set, cleared ones deleted, a blank key kept. */
export function tacacsServerOps(before: TacacsServer | null, after: AuthServerValues): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_tacacs_server" });
  requiredSecretLeaf(ops, "set_tacacs_server_key", secretText(after.key));
  wholeLeaf(ops, "set_tacacs_server_port", "delete_tacacs_server_port", before?.port, after.port);
  flag(ops, "set_tacacs_server_disable", "delete_tacacs_server_disable", before?.disable ?? false, after.disable);
  return ops;
}

/** Create (before null) or edit a task; the service sends deletes first, so interval / crontab-spec switch. */
export function taskOps(before: TaskSchedulerTask | null, after: TaskValues): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_task_scheduler_task" });
  leaf(ops, "set_task_crontab_spec", "delete_task_crontab_spec", before?.crontab_spec, after.crontabSpec);
  leaf(ops, "set_task_interval", "delete_task_interval", before?.interval, after.interval);
  leaf(ops, "set_task_executable_path", "delete_task_executable_path",
    before?.executable_path, after.executablePath);
  leaf(ops, "set_task_executable_arguments", "delete_task_executable_arguments",
    before?.executable_arguments, after.executableArguments);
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
  /** 1.4 only: the VRF of every remote host. */
  vrf: string;
}

export function syslogSettingsValues(config: SystemConfig): SyslogSettingsValues {
  return {
    preserveFqdn: config.syslog.preserve_fqdn,
    markerInterval: text(config.syslog_marker?.interval),
    markerDisabled: config.syslog_marker?.disabled ?? false,
    vrf: text(config.syslog.vrf),
  };
}

/** The marker disable flag is sent only where the device has its node. */
export function syslogSettingsOps(before: SyslogSettingsValues, after: SyslogSettingsValues, markerDisableNode: boolean): BatchOp[] {
  const ops: BatchOp[] = [];
  flag(ops, "set_syslog_preserve_fqdn", "delete_syslog_preserve_fqdn", before.preserveFqdn, after.preserveFqdn);
  wholeLeaf(ops, "set_syslog_marker_interval", "delete_syslog_marker_interval", before.markerInterval, after.markerInterval);
  if (markerDisableNode) {
    flag(ops, "set_syslog_marker_disable", "delete_syslog_marker_disable", before.markerDisabled, after.markerDisabled);
  }
  leaf(ops, "set_syslog_vrf", "delete_syslog_vrf", before.vrf, after.vrf);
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
  protocol: string;
  sourceAddress: string;
  includeTimezone: boolean;
  octetCounted: boolean;
  /** Remote, 1.5 only. The TLS leaves count only while `tls` is on. */
  vrf: string;
  tls: boolean;
  tlsAuthMode: string;
  tlsCaCertificate: string;
  tlsCertificate: string;
  tlsPermittedPeers: string[];
  /** File only. */
  archiveFile: string;
  archiveSize: string;
}

const EMPTY_SYSLOG_TARGET: SyslogTargetValues = {
  name: "",
  facilities: [],
  port: "",
  protocol: "",
  sourceAddress: "",
  includeTimezone: false,
  octetCounted: false,
  vrf: "",
  tls: false,
  tlsAuthMode: "",
  tlsCaCertificate: "",
  tlsCertificate: "",
  tlsPermittedPeers: [],
  archiveFile: "",
  archiveSize: "",
};

const SYSLOG_TARGET_OPS: Record<SyslogTargetKind, { facility: [string, string]; remove: string }> = {
  remote: { facility: ["set_syslog_remote_facility", "delete_syslog_remote_facility"], remove: "delete_syslog_remote" },
  file: { facility: ["set_syslog_file_facility", "delete_syslog_file_facility"], remove: "delete_syslog_file" },
  user: { facility: ["set_syslog_user_facility", "delete_syslog_user_facility"], remove: "delete_syslog_user" },
};

export function syslogTargetValues(kind: SyslogTargetKind, config: SystemConfig, name: string | null): SyslogTargetValues {
  const empty: SyslogTargetValues = { ...EMPTY_SYSLOG_TARGET, name: name ?? "" };
  if (name === null) return empty;
  if (kind === "remote") {
    const host = config.syslog.remote_hosts.find((entry) => entry.host === name);
    if (!host) return empty;
    return {
      ...empty,
      facilities: host.facilities,
      port: text(host.port),
      protocol: text(host.protocol),
      sourceAddress: text(host.source_address),
      includeTimezone: host.format_include_timezone,
      octetCounted: host.format_octet_counted,
      vrf: text(host.vrf),
      tls: host.tls !== null,
      tlsAuthMode: text(host.tls?.auth_mode),
      tlsCaCertificate: text(host.tls?.ca_certificate),
      tlsCertificate: text(host.tls?.certificate),
      tlsPermittedPeers: rawList(host.tls?.permitted_peers),
    };
  }
  if (kind === "file") {
    const file = config.syslog.files.find((entry) => entry.filename === name);
    return {
      ...empty,
      facilities: file?.facilities ?? [],
      archiveFile: text(file?.archive_file),
      archiveSize: text(file?.archive_size),
    };
  }
  return { ...empty, facilities: config.syslog.users.find((user) => user.username === name)?.facilities ?? [] };
}

/** TLS of a remote host: turning it on or off is its node, which the commit takes with every leaf below. */
function syslogTlsOps(ops: BatchOp[], before: SyslogTargetValues, after: SyslogTargetValues): void {
  flag(ops, "set_syslog_remote_tls", "delete_syslog_remote_tls", before.tls, after.tls);
  if (!after.tls) return;
  const was = before.tls ? before : EMPTY_SYSLOG_TARGET;
  leaf(ops, "set_syslog_remote_tls_auth_mode", "delete_syslog_remote_tls_auth_mode", was.tlsAuthMode, after.tlsAuthMode);
  leaf(ops, "set_syslog_remote_tls_ca_certificate", "delete_syslog_remote_tls_ca_certificate",
    was.tlsCaCertificate, after.tlsCaCertificate);
  leaf(ops, "set_syslog_remote_tls_certificate", "delete_syslog_remote_tls_certificate", was.tlsCertificate, after.tlsCertificate);
  multi(ops, "set_syslog_remote_tls_permitted_peer", "delete_syslog_remote_tls_permitted_peer",
    was.tlsPermittedPeers, after.tlsPermittedPeers);
}

/**
 * New (before null) or edited target: a new or changed facility level is a set, a facility the edit
 * removed is deleted by name (the bare target stays when its last one goes).
 */
export function syslogTargetOps(kind: SyslogTargetKind, before: SyslogTargetValues | null, after: SyslogTargetValues): BatchOp[] {
  const [setOp, deleteOp] = SYSLOG_TARGET_OPS[kind].facility;
  const was = before ?? EMPTY_SYSLOG_TARGET;
  const loaded = new Map(was.facilities.map((entry) => [entry.facility, entry.level]));
  const kept = new Set(after.facilities.map((entry) => entry.facility));
  const ops: BatchOp[] = [...loaded.keys()].filter((facility) => !kept.has(facility)).map((facility) => ({ op: deleteOp, value: facility }));
  for (const entry of after.facilities) {
    requiredLeaf(ops, setOp, loaded.get(entry.facility), entry.level, entry.facility);
  }
  if (kind === "remote") {
    wholeLeaf(ops, "set_syslog_remote_port", "delete_syslog_remote_port", was.port, after.port);
    leaf(ops, "set_syslog_remote_protocol", "delete_syslog_remote_protocol", was.protocol, after.protocol);
    leaf(ops, "set_syslog_remote_source_address", "delete_syslog_remote_source_address", was.sourceAddress, after.sourceAddress);
    leaf(ops, "set_syslog_remote_vrf", "delete_syslog_remote_vrf", was.vrf, after.vrf);
    syslogTlsOps(ops, was, after);
    flag(ops, "set_syslog_remote_format_include_timezone", "delete_syslog_remote_format_include_timezone",
      was.includeTimezone, after.includeTimezone);
    flag(ops, "set_syslog_remote_format_octet_counted", "delete_syslog_remote_format_octet_counted",
      was.octetCounted, after.octetCounted);
  }
  if (kind === "file") {
    wholeLeaf(ops, "set_syslog_file_archive_file", "delete_syslog_file_archive_file", was.archiveFile, after.archiveFile);
    wholeLeaf(ops, "set_syslog_file_archive_size", "delete_syslog_file_archive_size", was.archiveSize, after.archiveSize);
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
    tableSize: text(ct.table_size),
    hashSize: text(ct.hash_size),
    expectTableSize: text(ct.expect_table_size),
    flowAccounting: ct.flow_accounting,
  };
}

export function conntrackSizesOps(before: ConntrackSizesValues, after: ConntrackSizesValues): BatchOp[] {
  const ops: BatchOp[] = [];
  wholeLeaf(ops, "set_conntrack_table_size", "delete_conntrack_table_size", before.tableSize, after.tableSize);
  wholeLeaf(ops, "set_conntrack_hash_size", "delete_conntrack_hash_size", before.hashSize, after.hashSize);
  wholeLeaf(ops, "set_conntrack_expect_table_size", "delete_conntrack_expect_table_size",
    before.expectTableSize, after.expectTableSize);
  flag(ops, "set_conntrack_flow_accounting", "delete_conntrack_flow_accounting", before.flowAccounting, after.flowAccounting);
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
    tcpLoose: text(ct.tcp_loose),
    tcpHalfOpen: text(ct.tcp_half_open_connections),
    tcpMaxRetrans: text(ct.tcp_max_retrans),
  };
}

export function conntrackTcpOps(before: ConntrackTcpValues, after: ConntrackTcpValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_conntrack_tcp_loose", "delete_conntrack_tcp_loose", before.tcpLoose, after.tcpLoose);
  wholeLeaf(ops, "set_conntrack_tcp_half_open", "delete_conntrack_tcp_half_open", before.tcpHalfOpen, after.tcpHalfOpen);
  wholeLeaf(ops, "set_conntrack_tcp_max_retrans", "delete_conntrack_tcp_max_retrans", before.tcpMaxRetrans, after.tcpMaxRetrans);
  return ops;
}

export interface ConntrackLogValues {
  level: string;
  queueSize: string;
  timestamp: boolean;
}

export function conntrackLogValues(config: SystemConfig): ConntrackLogValues {
  const log = config.conntrack_log;
  return { level: text(log?.level), queueSize: text(log?.queue_size), timestamp: log?.timestamp ?? false };
}

export function conntrackLogOps(before: ConntrackLogValues, after: ConntrackLogValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_conntrack_log_level", "delete_conntrack_log_level", before.level, after.level);
  wholeLeaf(ops, "set_conntrack_log_queue_size", "delete_conntrack_log_queue_size", before.queueSize, after.queueSize);
  flag(ops, "set_conntrack_log_timestamp", "delete_conntrack_log_timestamp", before.timestamp, after.timestamp);
  return ops;
}

/** 1.4 `conntrack timeout`: tcp and udp keyed by the CLI state (`close-wait`). */
export interface ConntrackTimeoutsValues {
  icmp: string;
  other: string;
  tcp: Record<string, string>;
  udp: Record<string, string>;
}

/** A loaded map (`close_wait`) by CLI name (`close-wait`), as form text. */
function statesByCliName(loaded: object | null | undefined, states: string[]): Record<string, string> {
  const values = (loaded ?? {}) as Record<string, number | null>;
  return Object.fromEntries(states.map((state) => [state, text(values[state.replace(/-/g, "_")])]));
}

export function conntrackTimeoutsValues(config: SystemConfig, tcpStates: string[], udpStates: string[]): ConntrackTimeoutsValues {
  const loaded = config.conntrack_global_timeouts;
  return {
    icmp: text(loaded?.icmp),
    other: text(loaded?.other),
    tcp: statesByCliName(loaded?.tcp, tcpStates),
    udp: statesByCliName(loaded?.udp, udpStates),
  };
}

export function conntrackTimeoutsOps(before: ConntrackTimeoutsValues, after: ConntrackTimeoutsValues): BatchOp[] {
  const ops: BatchOp[] = [];
  wholeLeaf(ops, "set_conntrack_timeout_icmp", "delete_conntrack_timeout_icmp", before.icmp, after.icmp);
  wholeLeaf(ops, "set_conntrack_timeout_other", "delete_conntrack_timeout_other", before.other, after.other);
  for (const [state, value] of Object.entries(after.tcp)) {
    wholeLeaf(ops, "set_conntrack_timeout_tcp", "delete_conntrack_timeout_tcp", before.tcp[state], value, state);
  }
  for (const [state, value] of Object.entries(after.udp)) {
    wholeLeaf(ops, "set_conntrack_timeout_udp", "delete_conntrack_timeout_udp", before.udp[state], value, state);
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
  /** Ignore rules only: group name (a leading `!` inverts) by CLI leaf (`address-group`). */
  sourceGroups: Record<string, string>;
  destinationGroups: Record<string, string>;
  /** Ignore rules only: `syn`, or `not syn` for a flag matched as not set. */
  tcpFlags: string[];
  /** Timeout rules only: the `protocol tcp|udp` node of the rule (one per rule). */
  timeoutProtocol: "tcp" | "udp";
  /** Timeout rules only: seconds by CLI state of `timeoutProtocol`. */
  states: Record<string, string>;
}

export function conntrackRuleValues(
  rule: ConntrackIgnoreRule | ConntrackTimeoutCustomRule | null,
  family: string,
  number: string,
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
    rule: rule?.rule_id ?? number,
    description: text(rule?.description),
    protocol: rule && "protocol" in rule ? text(rule.protocol) : "",
    sourceAddress: text(rule?.source_address),
    sourcePort: text(rule?.source_port),
    destinationAddress: text(rule?.destination_address),
    destinationPort: text(rule?.destination_port),
    inboundInterface: text(rule?.inbound_interface),
    sourceGroups: { ...(rule && "source_groups" in rule ? rule.source_groups : {}) },
    destinationGroups: { ...(rule && "destination_groups" in rule ? rule.destination_groups : {}) },
    tcpFlags: [...(rule && "tcp_flags" in rule ? rule.tcp_flags : [])],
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

function groupLeaves(ops: BatchOp[], leafOp: string, rule: string, before: Record<string, string> = {}, after: Record<string, string>): void {
  for (const group of new Set([...Object.keys(before), ...Object.keys(after)])) {
    leaf(ops, `set_${leafOp}`, `delete_${leafOp}`, before[group], after[group], [rule, group]);
  }
}

/** An emptied `tcp flags` or `not` goes as a node: the commit refuses a `not` left with no flag. */
function tcpFlagLeaves(ops: BatchOp[], rule: string, before: string[], after: string[]): void {
  if (before.length > 0 && after.length === 0) {
    ops.push({ op: "delete_conntrack_ignore_rule_tcp_flags", value: rule });
    return;
  }
  const matchedSet = (flags: string[]) => flags.filter((flag) => !flag.startsWith("not "));
  const matchedNot = (flags: string[]) => flags.filter((flag) => flag.startsWith("not ")).map((flag) => flag.slice(4));
  const under = { target: rule };
  multi(ops, "set_conntrack_ignore_rule_tcp_flag", "delete_conntrack_ignore_rule_tcp_flag", matchedSet(before), matchedSet(after), under);
  multi(ops, "set_conntrack_ignore_rule_tcp_flag_not", "delete_conntrack_ignore_rule_tcp_flag_not", matchedNot(before), matchedNot(after), {
    ...under,
    clearOp: "delete_conntrack_ignore_rule_tcp_flags_not",
  });
}

/** New rule (before null) or edited rule; every op carries the rule number first. */
export function conntrackRuleOps(kind: ConntrackRuleKind, before: ConntrackRuleValues | null, after: ConntrackRuleValues): BatchOp[] {
  const table = CONNTRACK_RULE_OPS[kind];
  const rule = (before?.rule ?? after.rule).trim();
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: table.rule[0], value: rule });
  for (const [field, pair] of Object.entries(table.leaves) as [ConntrackRuleLeaf, [string, string] | null][]) {
    if (pair) leaf(ops, pair[0], pair[1], before?.[field], after[field], rule);
  }
  if (kind === "ignore") {
    groupLeaves(ops, "conntrack_ignore_rule_src_group", rule, before?.sourceGroups, after.sourceGroups);
    groupLeaves(ops, "conntrack_ignore_rule_dst_group", rule, before?.destinationGroups, after.destinationGroups);
    tcpFlagLeaves(ops, rule, before?.tcpFlags ?? [], after.tcpFlags);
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
      wholeLeaf(ops, setOp, deleteOp, loaded[state], after.states[state], [rule, state]);
    }
  }
  return ops;
}

/** Removes one rule (the family is the request's item). */
export function conntrackRuleDeleteOps(kind: ConntrackRuleKind, rule: string): BatchOp[] {
  return [{ op: CONNTRACK_RULE_OPS[kind].rule[1], value: rule }];
}

// --- Flow accounting / NetFlow -------------------------------------------------

export interface FlowAccountingValues {
  interfaces: string[];
  enableEgress: boolean;
  vrf: string;
  /** 1.4 only, like the three below. */
  bufferSize: string;
  /** The in-memory table is off; the router takes it only with NetFlow or flow-accounting sFlow. */
  disableImt: boolean;
  packetLength: string;
  syslogFacility: string;
}

export function flowAccountingValues(config: SystemConfig): FlowAccountingValues {
  const fa = config.flow_accounting;
  return {
    interfaces: fa?.interfaces ?? [],
    enableEgress: fa?.enable_egress ?? false,
    vrf: text(fa?.vrf),
    bufferSize: text(fa?.buffer_size),
    disableImt: fa?.disable_imt ?? false,
    packetLength: text(fa?.packet_length),
    syslogFacility: text(fa?.syslog_facility),
  };
}

/** Which version-only leaves of `flow-accounting` itself this device has (`versioned_nodes`, 1.4). */
export interface FlowAccountingNodes {
  bufferSize: boolean;
  disableImt: boolean;
  packetLength: boolean;
  syslogFacility: boolean;
}

/** Version-only leaves are sent only where the device has their node. */
export function flowAccountingOps(before: FlowAccountingValues, after: FlowAccountingValues, nodes: FlowAccountingNodes): BatchOp[] {
  const ops: BatchOp[] = [];
  multi(ops, "set_flow_accounting_interface", "delete_flow_accounting_interface", before.interfaces, after.interfaces);
  flag(ops, "set_flow_accounting_enable_egress", "delete_flow_accounting_enable_egress",
    before.enableEgress, after.enableEgress);
  leaf(ops, "set_flow_accounting_vrf", "delete_flow_accounting_vrf", before.vrf, after.vrf);
  if (nodes.bufferSize) {
    wholeLeaf(ops, "set_flow_accounting_buffer_size", "delete_flow_accounting_buffer_size", before.bufferSize, after.bufferSize);
  }
  if (nodes.disableImt) {
    flag(ops, "set_flow_accounting_disable_imt", "delete_flow_accounting_disable_imt", before.disableImt, after.disableImt);
  }
  if (nodes.packetLength) {
    wholeLeaf(ops, "set_flow_accounting_packet_length", "delete_flow_accounting_packet_length",
      before.packetLength, after.packetLength);
  }
  if (nodes.syslogFacility) {
    leaf(ops, "set_flow_accounting_syslog_facility", "delete_flow_accounting_syslog_facility",
      before.syslogFacility, after.syslogFacility);
  }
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
  /** 1.4 `netflow timeout`, keyed by the CLI name (`tcp-fin`). */
  timeouts: Record<string, string>;
}

/** `timers`: the `netflow timeout` names of this device (`values.netflow_timeouts`), none on 1.5. */
export function netflowValues(config: SystemConfig, timers: string[]): NetflowValues {
  const nf = config.flow_accounting?.netflow;
  return {
    version: text(nf?.version),
    engineId: text(nf?.engine_id),
    maxFlows: text(nf?.max_flows),
    samplingRate: text(nf?.sampling_rate),
    sourceAddress: text(nf?.source_address),
    activeTimeout: text(nf?.active_timeout),
    inactiveTimeout: text(nf?.inactive_timeout),
    timeouts: statesByCliName(nf?.timeouts, timers),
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
  leaf(ops, "set_flow_accounting_netflow_version", "delete_flow_accounting_netflow_version", before.version, after.version);
  leaf(ops, "set_flow_accounting_netflow_engine_id", "delete_flow_accounting_netflow_engine_id",
    before.engineId, after.engineId);
  wholeLeaf(ops, "set_flow_accounting_netflow_max_flows", "delete_flow_accounting_netflow_max_flows",
    before.maxFlows, after.maxFlows);
  wholeLeaf(ops, "set_flow_accounting_netflow_sampling_rate", "delete_flow_accounting_netflow_sampling_rate",
    before.samplingRate, after.samplingRate);
  if (nodes.sourceAddress) {
    leaf(ops, "set_flow_accounting_netflow_source_address", "delete_flow_accounting_netflow_source_address",
      before.sourceAddress, after.sourceAddress);
  }
  if (nodes.activeTimeout) {
    wholeLeaf(ops, "set_flow_accounting_netflow_active_timeout", "delete_flow_accounting_netflow_active_timeout",
      before.activeTimeout, after.activeTimeout);
  }
  if (nodes.inactiveTimeout) {
    wholeLeaf(ops, "set_flow_accounting_netflow_inactive_timeout", "delete_flow_accounting_netflow_inactive_timeout",
      before.inactiveTimeout, after.inactiveTimeout);
  }
  for (const [timer, value] of Object.entries(after.timeouts)) {
    wholeLeaf(ops, "set_flow_accounting_netflow_timeout", "delete_flow_accounting_netflow_timeout",
      before.timeouts[timer], value, timer);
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
    port: text(server?.port),
    sourceAddress: server && "source_address" in server ? text(server.source_address) : "",
    sourceInterface: server && "source_interface" in server ? text(server.source_interface) : "",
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
  wholeLeaf(ops, "set_flow_accounting_netflow_server_port", "delete_flow_accounting_netflow_server_port",
    before?.port, after.port);
  if (serverNodes.sourceAddress) {
    leaf(ops, "set_flow_accounting_netflow_server_source_address", "delete_flow_accounting_netflow_server_source_address",
      before?.sourceAddress, after.sourceAddress);
  }
  if (serverNodes.sourceInterface) {
    leaf(ops, "set_flow_accounting_netflow_server_source_interface", "delete_flow_accounting_netflow_server_source_interface",
      before?.sourceInterface, after.sourceInterface);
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
  multi(ops, "set_flow_accounting_interface", "delete_flow_accounting_interface", [], interfaces);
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

/** The exports of `flow-accounting` that go with their last collector. */
export type FlowExport = "netflow" | "sflow";

/**
 * Whether removing this export turns the in-memory table back on: the router refuses `disable-imt`
 * with neither NetFlow nor flow-accounting sFlow left (lab, 1.4).
 */
export function exportRemovalTurnsImtOn(config: SystemConfig, removed: FlowExport): boolean {
  const fa = config.flow_accounting;
  const other = removed === "netflow" ? fa?.sflow : fa?.netflow;
  return fa?.disable_imt === true && !other;
}

/** Removes NetFlow or flow-accounting sFlow, and `disable-imt` with it where it cannot stay. */
export function exportRemoveOps(config: SystemConfig, removed: FlowExport): BatchOp[] {
  const ops: BatchOp[] = [{ op: removed === "netflow" ? "delete_flow_accounting_netflow" : "delete_flow_accounting_sflow" }];
  if (exportRemovalTurnsImtOn(config, removed)) ops.push({ op: "delete_flow_accounting_disable_imt" });
  return ops;
}

// --- 1.4 flow-accounting sFlow ------------------------------------------------------

/** `flow-accounting sflow` (1.4): its own leaves; its collectors are entries. */
export interface FlowAccountingSflowValues {
  agentAddress: string;
  samplingRate: string;
  sourceAddress: string;
}

export function flowAccountingSflowValues(config: SystemConfig): FlowAccountingSflowValues {
  const sf = config.flow_accounting?.sflow;
  return {
    agentAddress: text(sf?.agent_address),
    samplingRate: text(sf?.sampling_rate),
    sourceAddress: text(sf?.source_address),
  };
}

export function flowAccountingSflowOps(before: FlowAccountingSflowValues, after: FlowAccountingSflowValues): BatchOp[] {
  const ops: BatchOp[] = [];
  leaf(ops, "set_flow_accounting_sflow_agent_address", "delete_flow_accounting_sflow_agent_address",
    before.agentAddress, after.agentAddress);
  wholeLeaf(ops, "set_flow_accounting_sflow_sampling_rate", "delete_flow_accounting_sflow_sampling_rate",
    before.samplingRate, after.samplingRate);
  leaf(ops, "set_flow_accounting_sflow_source_address", "delete_flow_accounting_sflow_source_address",
    before.sourceAddress, after.sourceAddress);
  return ops;
}

export function flowAccountingSflowServerOps(before: CollectorValues | null, after: CollectorValues): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_flow_accounting_sflow_server" });
  wholeLeaf(ops, "set_flow_accounting_sflow_server_port", "delete_flow_accounting_sflow_server_port",
    before?.port, after.port);
  return ops;
}

/** `flow-accounting sflow` needs a server (lab): the last one goes with the tree, its own leaves included. */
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
  /** 1.5 only. */
  vpp: boolean;
  vrf: string;
}

export function sflowValues(config: SystemConfig): SflowValues {
  const sf = config.sflow;
  return {
    agentAddress: text(sf?.agent_address),
    agentInterface: text(sf?.agent_interface),
    dropMonitorLimit: text(sf?.drop_monitor_limit),
    enableEgress: sf?.enable_egress ?? false,
    interfaces: sf?.interfaces ?? [],
    polling: text(sf?.polling),
    samplingRate: text(sf?.sampling_rate),
    vpp: sf?.vpp ?? false,
    vrf: text(sf?.vrf),
  };
}

/** Which version-only flags of `system sflow` this device has (`versioned_nodes`, 1.5). */
export interface SflowNodes {
  enableEgress: boolean;
  vpp: boolean;
}

/** Version-only flags are sent only where the device has their node. */
export function sflowOps(before: SflowValues, after: SflowValues, nodes: SflowNodes): BatchOp[] {
  const ops: BatchOp[] = [];
  multi(ops, "set_sflow_interface", "delete_sflow_interface", before.interfaces, after.interfaces);
  leaf(ops, "set_sflow_agent_address", "delete_sflow_agent_address", before.agentAddress, after.agentAddress);
  leaf(ops, "set_sflow_agent_interface", "delete_sflow_agent_interface", before.agentInterface, after.agentInterface);
  wholeLeaf(ops, "set_sflow_drop_monitor_limit", "delete_sflow_drop_monitor_limit",
    before.dropMonitorLimit, after.dropMonitorLimit);
  if (nodes.enableEgress) {
    flag(ops, "set_sflow_enable_egress", "delete_sflow_enable_egress", before.enableEgress, after.enableEgress);
  }
  wholeLeaf(ops, "set_sflow_polling", "delete_sflow_polling", before.polling, after.polling);
  wholeLeaf(ops, "set_sflow_sampling_rate", "delete_sflow_sampling_rate", before.samplingRate, after.samplingRate);
  if (nodes.vpp) flag(ops, "set_sflow_vpp", "delete_sflow_vpp", before.vpp, after.vpp);
  leaf(ops, "set_sflow_vrf", "delete_sflow_vrf", before.vrf, after.vrf);
  return ops;
}

export function sflowServerOps(before: CollectorValues | null, after: CollectorValues): BatchOp[] {
  const ops: BatchOp[] = [];
  if (!before) ops.push({ op: "set_sflow_server" });
  wholeLeaf(ops, "set_sflow_server_port", "delete_sflow_server_port", before?.port, after.port);
  return ops;
}

/**
 * New `system sflow`: its interfaces, VPP sampling (1.5) or both, with the first collector in one
 * commit (it needs a collector and one of the two, lab).
 */
export function sflowSetupOps(interfaces: string[], vpp: boolean, collector: CollectorValues): BatchOp[] {
  const ops: BatchOp[] = [];
  multi(ops, "set_sflow_interface", "delete_sflow_interface", [], interfaces);
  flag(ops, "set_sflow_vpp", "delete_sflow_vpp", false, vpp);
  ops.push(...sflowServerOps(null, collector));
  return ops;
}

/** `system sflow` needs a server (lab): the last one goes with `system sflow`. */
export function sflowServerRemovesSflow(config: SystemConfig, server: string): boolean {
  return (config.sflow?.servers ?? []).every((entry) => entry.server === server);
}
