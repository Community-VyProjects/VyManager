import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectorValues,
  configManagementOps,
  conntrackLogOps,
  conntrackLogValues,
  conntrackRuleDeleteOps,
  conntrackRuleOps,
  conntrackRuleValues,
  conntrackSizesOps,
  conntrackSizesValues,
  conntrackTcpOps,
  conntrackTcpValues,
  conntrackTimeoutsOps,
  conntrackTimeoutsValues,
  exportRemovalTurnsImtOn,
  exportRemoveOps,
  faSflowServerRemovesSflow,
  flowAccountingOps,
  flowAccountingSetupOps,
  flowAccountingSflowOps,
  flowAccountingSflowServerOps,
  flowAccountingSflowValues,
  flowAccountingValues,
  frrOps,
  generalOps,
  ipOps,
  ipv6Ops,
  kernelOps,
  lcdOps,
  loginSettingsOps,
  loginUserValues,
  logsOps,
  maskArchiveLocation,
  netflowOps,
  netflowServerOps,
  netflowServerRemoval,
  netflowValues,
  operatorGroupOps,
  proxyOps,
  proxyValues,
  radiusGlobalOps,
  radiusServerOps,
  sflowOps,
  sflowServerOps,
  sflowServerRemovesSflow,
  sflowSetupOps,
  sflowValues,
  sshKeyAddOps,
  sshKeyUpdateOps,
  staticHostOps,
  syslogLocalRemovesNode,
  syslogSettingsOps,
  syslogSettingsValues,
  syslogTargetOps,
  syslogTargetRemoveOps,
  syslogTargetValues,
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
  type FrrValues,
  type GeneralValues,
  type IpValues,
  type Ipv6Values,
  type KernelValues,
  type LcdValues,
  type LogsValues,
  type NetflowServerNodes,
  type ProxyValues,
  type SystemOptionValues,
  type UpdateCheckValues,
  type WatchdogValues,
} from "./system-save-ops";
import {
  systemSettingsService,
  type LoginUser,
  type RadiusServer,
  type SystemConfig,
  type TacacsServer,
  type TaskSchedulerTask,
} from "./system-settings";
import { deletesFirst, MASKED_SECRET } from "../save-ops";

// Every op of the contract sections this screen owns (Options / kernel, Console, Sysctl, Watchdog,
// Wireless, FRR, IP / IPv6, LCD, Logs, Proxy, Update check, Acceleration, Config management).
const CONTRACT_OPS = `add_commit_archive_location delete_acceleration_qat delete_commit_archive delete_commit_archive_location
delete_commit_revisions delete_console_device delete_console_powersave delete_console_speed delete_frr_bmp
delete_frr_descriptors delete_frr_irdp delete_frr_profile delete_frr_snmp_daemon delete_ip_arp_table_size
delete_ip_disable_forwarding delete_ip_import_table delete_ip_multipath_ignore_unreachable
delete_ip_multipath_layer4_hashing delete_ip_nht_no_resolve_via_default delete_ip_tcp_mss_base delete_ip_tcp_mss_floor
delete_ip_tcp_mss_probing delete_ipv6_disable_forwarding delete_ipv6_multipath_layer4_hashing
delete_ipv6_neighbor_table_size delete_ipv6_nht_no_resolve_via_default delete_ipv6_strict_dad delete_lcd
delete_lcd_device delete_lcd_model delete_logrotate_atop_max_size delete_logrotate_atop_rotate
delete_logrotate_messages_max_size delete_logrotate_messages_rotate delete_option_ctrl_alt_delete
delete_option_disable_usb_autosuspend delete_option_http_client_source_address
delete_option_http_client_source_interface delete_option_kernel_amd_pstate_driver
delete_option_kernel_cpu_disable_nmi_watchdog delete_option_kernel_cpu_isolate delete_option_kernel_cpu_nohz_full
delete_option_kernel_cpu_rcu_no_cbs delete_option_kernel_debug_wireguard delete_option_kernel_disable_hpet
delete_option_kernel_disable_mce delete_option_kernel_disable_mitigations delete_option_kernel_disable_power_saving
delete_option_kernel_disable_softlockup delete_option_kernel_memory_default_hugepage_size
delete_option_kernel_memory_disable_numa_balancing delete_option_kernel_memory_hugepage_size delete_option_kernel_quiet
delete_option_keyboard_layout delete_option_reboot_on_panic delete_option_reboot_on_upgrade_failure
delete_option_resource_limits_max_map_count delete_option_resource_limits_shmmax delete_option_root_partition_auto_resize
delete_option_ssh_client_source_address delete_option_ssh_client_source_interface delete_option_startup_beep
delete_option_time_format delete_proxy delete_proxy_password delete_proxy_port delete_proxy_url delete_proxy_username
delete_sysctl_parameter delete_update_check_auto_check delete_update_check_url delete_watchdog_module
delete_watchdog_reboot_timeout delete_watchdog_shutdown_timeout delete_watchdog_timeout delete_wireless_country_code
set_acceleration_qat set_commit_revisions set_console_powersave set_console_speed set_frr_bmp set_frr_descriptors
set_frr_irdp set_frr_profile set_frr_snmp_daemon set_ip_arp_table_size set_ip_disable_forwarding set_ip_import_table
set_ip_multipath_ignore_unreachable set_ip_multipath_layer4_hashing set_ip_nht_no_resolve_via_default
set_ip_tcp_mss_base set_ip_tcp_mss_floor set_ip_tcp_mss_probing set_ipv6_disable_forwarding
set_ipv6_multipath_layer4_hashing set_ipv6_neighbor_table_size set_ipv6_nht_no_resolve_via_default set_ipv6_strict_dad
set_lcd_device set_lcd_model set_logrotate_atop_max_size set_logrotate_atop_rotate set_logrotate_messages_max_size
set_logrotate_messages_rotate set_option_ctrl_alt_delete set_option_disable_usb_autosuspend
set_option_http_client_source_address set_option_http_client_source_interface set_option_kernel_amd_pstate_driver
set_option_kernel_cpu_disable_nmi_watchdog set_option_kernel_cpu_isolate set_option_kernel_cpu_nohz_full
set_option_kernel_cpu_rcu_no_cbs set_option_kernel_debug_wireguard set_option_kernel_disable_hpet
set_option_kernel_disable_mce set_option_kernel_disable_mitigations set_option_kernel_disable_power_saving
set_option_kernel_disable_softlockup set_option_kernel_memory_default_hugepage_size
set_option_kernel_memory_disable_numa_balancing set_option_kernel_memory_hugepage_count
set_option_kernel_memory_hugepage_size set_option_kernel_quiet set_option_keyboard_layout set_option_reboot_on_panic
set_option_reboot_on_upgrade_failure set_option_resource_limits_max_map_count set_option_resource_limits_shmmax
set_option_root_partition_auto_resize set_option_ssh_client_source_address set_option_ssh_client_source_interface
set_option_startup_beep set_option_time_format set_proxy_password set_proxy_port set_proxy_url set_proxy_username
set_sysctl_parameter set_update_check_auto_check set_update_check_url set_watchdog_module set_watchdog_reboot_timeout
set_watchdog_shutdown_timeout set_watchdog_timeout set_wireless_country_code`.split(/\s+/);

type Op = { op: string; value?: string | null };
type Sent = { item: string; ops: Op[] };

/** The service with its batch POST captured instead of sent. */
function capturing(): { service: typeof systemSettingsService; sent: Sent[] } {
  const sent: Sent[] = [];
  const service = Object.create(systemSettingsService) as typeof systemSettingsService;
  (service as unknown as { batch: (item: string, ops: Op[]) => Promise<{ success: boolean }> }).batch = async (
    item,
    ops,
  ) => {
    sent.push({ item, ops });
    return { success: true };
  };
  return { service, sent };
}

/** Every value leaf filled (and every flag on), or every value leaf blank (and every flag off). */
function fill<T extends object>(shape: T, full: boolean, sample: (key: string) => string): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(shape)) {
    if (typeof value === "boolean") out[key] = full;
    else if (Array.isArray(value)) out[key] = full ? ["zebra", "bgpd"] : [];
    else out[key] = full ? sample(key) : "";
  }
  return out as T;
}

const sample = (key: string) => (key === "password" ? "s3cret" : `1${key.length}`);

const OPTIONS: SystemOptionValues = {
  keyboardLayout: "", timeFormat: "", ctrlAltDelete: "", startupBeep: false, disableUsbAutosuspend: false,
  rebootOnPanic: false, rootPartitionAutoResize: false, rebootOnUpgradeFailure: "", httpSourceAddress: "",
  httpSourceInterface: "", sshSourceAddress: "", sshSourceInterface: "", consolePowersave: false, accelerationQat: false,
};
const KERNEL: KernelValues = {
  quiet: false, disableMitigations: false, disablePowerSaving: false, debugWireguard: false, amdPstateDriver: "",
  disableHpet: false, disableMce: false, disableSoftlockup: false, disableNmiWatchdog: false, isolateCpus: "",
  nohzFull: "", rcuNoCbs: "", defaultHugepageSize: "", disableNumaBalancing: false, maxMapCount: "", shmmax: "",
};
const WATCHDOG: WatchdogValues = { timeout: "", rebootTimeout: "", shutdownTimeout: "", module: "" };
const FRR: FrrValues = { profile: "", descriptors: "", bmp: false, irdp: false, snmp: [] };
const LCD: LcdValues = { model: "", device: "" };
const LOGS: LogsValues = { atopMaxSize: "", atopRotate: "", messagesMaxSize: "", messagesRotate: "" };
const UPDATE: UpdateCheckValues = { url: "", autoCheck: false };
const PROXY: ProxyValues = { url: "", port: "", username: "", password: "" };
const IP: IpValues = {
  arpTableSize: "", disableForwarding: false, multipathIgnoreUnreachable: false, multipathLayer4Hashing: false,
  nhtNoResolveViaDefault: false, tcpMssBase: "", tcpMssFloor: "", tcpMssProbing: "",
};
const IPV6: Ipv6Values = {
  neighborTableSize: "", disableForwarding: false, multipathLayer4Hashing: false, nhtNoResolveViaDefault: false,
  strictDad: false,
};

function both<T extends object>(
  empty: T,
  ops: (before: T, after: T) => Op[],
): { set: Op[]; cleared: Op[]; full: T } {
  const full = fill(empty, true, sample);
  return { set: ops(empty, full), cleared: ops(full, empty), full };
}

/** Cleared one leaf at a time, so a section delete does not hide the leaf deletes. */
function leafByLeaf<T extends object>(full: T, ops: (before: T, after: T) => Op[]): Op[] {
  const out: Op[] = [];
  for (const [key, value] of Object.entries(full)) {
    const after = { ...full, [key]: typeof value === "boolean" ? false : Array.isArray(value) ? [] : "" } as T;
    out.push(...ops(full, after));
  }
  return out;
}

describe("advanced settings emits", () => {
  it("emits every contract op of the screen's sections", async () => {
    const emitted = new Set<string>();
    const add = (ops: Op[]) => ops.forEach((o) => emitted.add(o.op));
    const sections = [
      both(OPTIONS, systemOptionOps),
      both(KERNEL, kernelOps),
      both(WATCHDOG, watchdogOps),
      both(FRR, frrOps),
      both(LCD, lcdOps),
      both(LOGS, logsOps),
      both(UPDATE, updateCheckOps),
      both(PROXY, proxyOps),
      both(IP, ipOps),
      both(IPV6, ipv6Ops),
    ];
    for (const s of sections) {
      add(s.set);
      add(s.cleared);
    }
    add(leafByLeaf(both(LCD, lcdOps).full, lcdOps));
    add(leafByLeaf(both(PROXY, proxyOps).full, proxyOps));
    add(configManagementOps({ commitRevisions: "" }, { commitRevisions: "100" }));
    add(configManagementOps({ commitRevisions: "100" }, { commitRevisions: "" }));
    add(wirelessOps("", "de"));
    add(wirelessOps("de", ""));

    const { service, sent } = capturing();
    await service.addArchiveLocation("scp://u@h/p");
    await service.deleteArchiveLocation("scp://u@h/p");
    await service.deleteCommitArchive();
    await service.setSysctlParameter("net.ipv4.tcp_syncookies", "1");
    await service.deleteSysctlParameter("net.ipv4.tcp_syncookies");
    await service.setConsoleSpeed("ttyS0", "115200");
    await service.deleteConsoleSpeed("ttyS0");
    await service.deleteConsoleDevice("ttyS0");
    await service.addHugepageSize("2M", "64");
    await service.setHugepageCount("2M", "128");
    await service.deleteHugepageSize("2M");
    await service.addIpImportTable("100");
    await service.deleteIpImportTable("100");
    for (const s of sent) add(s.ops);

    const missing = CONTRACT_OPS.filter((op) => !emitted.has(op));
    const extra = [...emitted].filter((op) => !CONTRACT_OPS.includes(op));
    assert.deepEqual(missing, []);
    assert.deepEqual(extra, []);
  });

  it("names the entry in item_name and every global op with _", async () => {
    const { service, sent } = capturing();
    await service.setConsoleSpeed("ttyS0", "9600");
    await service.addHugepageSize("1G", "4");
    await service.addIpImportTable("7");
    await service.addArchiveLocation("https://h/p");
    await service.saveLogs(LOGS, { ...LOGS, atopRotate: "5" });
    assert.deepEqual(sent, [
      { item: "ttyS0", ops: [{ op: "set_console_speed", value: "9600" }] },
      {
        item: "1G",
        ops: [
          { op: "set_option_kernel_memory_hugepage_size" },
          { op: "set_option_kernel_memory_hugepage_count", value: "4" },
        ],
      },
      { item: "7", ops: [{ op: "set_ip_import_table" }] },
      { item: "_", ops: [{ op: "add_commit_archive_location", value: "https://h/p" }] },
      { item: "_", ops: [{ op: "set_logrotate_atop_rotate", value: "5" }] },
    ]);
  });

  it("sends nothing for an untouched card and one set for one changed leaf", async () => {
    const { service, sent } = capturing();
    const loaded = { ...WATCHDOG, timeout: "30", rebootTimeout: "120" };
    const result = await service.saveWatchdog(loaded, { ...loaded, timeout: " 30 " });
    assert.deepEqual(result, { success: true });
    assert.deepEqual(sent, []);
    assert.deepEqual(watchdogOps(loaded, { ...loaded, timeout: "60" }), [{ op: "set_watchdog_timeout", value: "60" }]);
    // Clearing the reboot timeout is its batch delete (#1775).
    assert.deepEqual(watchdogOps(loaded, { ...loaded, rebootTimeout: "" }), [{ op: "delete_watchdog_reboot_timeout" }]);
  });

  it("deletes the section when every leaf of LCD or proxy is cleared", () => {
    assert.deepEqual(lcdOps({ model: "hd44780", device: "ttyS1" }, LCD), [{ op: "delete_lcd" }]);
    assert.deepEqual(lcdOps({ model: "hd44780", device: "ttyS1" }, { model: "", device: "ttyS1" }), [
      { op: "delete_lcd_model" },
    ]);
    const stored = { url: "http://p", port: "3128", username: "u", password: MASKED_SECRET };
    assert.deepEqual(proxyOps(stored, PROXY), [{ op: "delete_proxy" }]);
    assert.deepEqual(lcdOps(LCD, LCD), []);
    const loaded = proxyValues({ proxy: { url: " u ", password: " p " } } as unknown as SystemConfig);
    assert.deepEqual([loaded.url, loaded.password], ["u", " p "]);
    assert.deepEqual(proxyOps(PROXY, PROXY), []);
  });

  it("never sends the proxy password mask", () => {
    const stored = { url: "http://p", port: "", username: "u", password: MASKED_SECRET };
    assert.deepEqual(proxyOps(stored, stored), []);
    assert.deepEqual(proxyOps(stored, { ...stored, password: "" }), [{ op: "delete_proxy_password" }]);
    assert.deepEqual(proxyOps(stored, { ...stored, password: " new pw" }), [
      { op: "set_proxy_password", value: " new pw" },
    ]);
    // Typed as the mask with nothing stored: the save check refuses it (advanced-form.test.ts), the emit sends nothing.
    const none = { ...stored, password: "" };
    assert.deepEqual(proxyOps(none, { ...none, password: MASKED_SECRET }), []);
  });

  it("removes one archive location by the masked string it was shown as, never the whole node", async () => {
    const { service, sent } = capturing();
    const masked = "sftp://user:***@h/p";
    await service.deleteArchiveLocation(masked);
    assert.deepEqual(sent, [{ item: "_", ops: [{ op: "delete_commit_archive_location", value: masked }] }]);
  });

  it("adds and removes FRR SNMP daemons one by one", () => {
    const loaded = { ...FRR, snmp: ["zebra", "bgpd"] };
    assert.deepEqual(frrOps(loaded, { ...loaded, snmp: ["zebra", "ospfd"] }), [
      { op: "delete_frr_snmp_daemon", value: "bgpd" },
      { op: "set_frr_snmp_daemon", value: "ospfd" },
    ]);
  });
});

const generalValues = (over: Partial<GeneralValues> = {}): GeneralValues => ({
  hostname: "vyos",
  domainName: "",
  timeZone: "",
  nameServers: [],
  domainSearch: [],
  performance: [],
  ...over,
});

describe("general card ops", () => {
  it("1.4 single profile: a change is one set, clearing deletes the leaf", () => {
    assert.deepEqual(generalOps(generalValues(), generalValues({ performance: ["throughput"] }), false), [
      { op: "set_performance", value: "throughput" },
    ]);
    assert.deepEqual(generalOps(generalValues({ performance: ["throughput"] }), generalValues({ performance: ["latency"] }), false), [
      { op: "set_performance", value: "latency" },
    ]);
    assert.deepEqual(generalOps(generalValues({ performance: ["throughput"] }), generalValues(), false), [{ op: "delete_performance" }]);
    assert.deepEqual(generalOps(generalValues({ performance: ["latency"] }), generalValues({ performance: ["latency"] }), false), []);
  });

  it("1.5 multi profile: add per new profile, delete per removed one, delete the leaf when all go", () => {
    const before = generalValues({ performance: ["network-throughput", "virtual-guest"] });
    assert.deepEqual(generalOps(before, generalValues({ performance: ["virtual-guest", "power-save"] }), true), [
      { op: "delete_performance_profile", value: "network-throughput" },
      { op: "set_performance", value: "power-save" },
    ]);
    assert.deepEqual(generalOps(before, generalValues(), true), [{ op: "delete_performance" }]);
    assert.deepEqual(generalOps(generalValues(), generalValues({ performance: ["power-save", "virtual-host"] }), true), [
      { op: "set_performance", value: "power-save" },
      { op: "set_performance", value: "virtual-host" },
    ]);
  });

  it("saves every changed general leaf, performance included, in one global batch", async () => {
    const { service, sent } = capturing();
    const after = generalValues({ hostname: "edge", nameServers: ["192.0.2.53"], performance: ["latency"] });
    assert.deepEqual(await service.saveGeneral(generalValues({ performance: ["throughput"] }), after, false), { success: true });
    assert.deepEqual(await service.saveGeneral(after, after, false), { success: true });
    assert.deepEqual(sent, [
      {
        item: "_",
        ops: [
          { op: "set_hostname", value: "edge" },
          { op: "add_name_server", value: "192.0.2.53" },
          { op: "set_performance", value: "latency" },
        ],
      },
    ]);
  });
});

const SERVER_NODES_14: NetflowServerNodes = { sourceAddress: false, sourceInterface: false };
const SERVER_NODES_15: NetflowServerNodes = { sourceAddress: true, sourceInterface: true };
const FLOW_NODES_14 = { bufferSize: true, disableImt: true, packetLength: true, syslogFacility: true };
const FLOW_NODES_15 = { bufferSize: false, disableImt: false, packetLength: false, syslogFacility: false };
const SFLOW_NODES_14 = { enableEgress: false, vpp: false };
const SFLOW_NODES_15 = { enableEgress: true, vpp: true };
const TIMERS_14 = ["expiry-interval", "flow-generic", "icmp", "max-active-life", "tcp-fin", "tcp-generic", "tcp-rst", "udp"];

function config(overrides: Partial<SystemConfig> = {}): SystemConfig {
  return {
    syslog: { local_facilities: [], preserve_fqdn: false, remote_hosts: [], console_facilities: [], files: [], users: [], vrf: null },
    syslog_marker: null,
    conntrack: {
      modules: [],
      table_size: null,
      hash_size: null,
      expect_table_size: null,
      tcp_loose: null,
      tcp_half_open_connections: null,
      tcp_max_retrans: null,
      flow_accounting: false,
    },
    conntrack_log: null,
    conntrack_ignore: [],
    conntrack_global_timeouts: null,
    conntrack_timeout_custom: [],
    flow_accounting: null,
    sflow: null,
    ...overrides,
  } as SystemConfig;
}

describe("syslog ops", () => {
  it("removing the last local facility removes the local node only when nothing else sits below it", () => {
    const one = config({ syslog: { ...config().syslog, local_facilities: [{ facility: "all", level: "info" }] } });
    assert.equal(syslogLocalRemovesNode(one, "all"), true);
    assert.equal(syslogLocalRemovesNode(config({ ...one, syslog: { ...one.syslog, preserve_fqdn: true } }), "all"), false);
    assert.equal(syslogLocalRemovesNode(config({ ...one, syslog_marker: { interval: 60, disabled: false } } as Partial<SystemConfig>), "all"), false);
    const two = config({
      syslog: { ...config().syslog, local_facilities: [{ facility: "all", level: "info" }, { facility: "auth", level: "err" }] },
    });
    assert.equal(syslogLocalRemovesNode(two, "all"), false);
  });

  it("settings send only changes, and the marker disable only where the node exists", () => {
    const before = syslogSettingsValues(config());
    assert.deepEqual(syslogSettingsOps(before, before, true), []);
    const after = { preserveFqdn: true, markerInterval: "600", markerDisabled: true };
    assert.deepEqual(syslogSettingsOps(before, after, true), [
      { op: "set_syslog_preserve_fqdn" },
      { op: "set_syslog_marker_interval", value: "600" },
      { op: "set_syslog_marker_disable" },
    ]);
    assert.deepEqual(syslogSettingsOps(before, after, false), [
      { op: "set_syslog_preserve_fqdn" },
      { op: "set_syslog_marker_interval", value: "600" },
    ]);
    assert.deepEqual(syslogSettingsOps(after, before, true), [
      { op: "delete_syslog_preserve_fqdn" },
      { op: "delete_syslog_marker_interval" },
      { op: "delete_syslog_marker_disable" },
    ]);
  });

  it("a remote host edit sets changed levels and leaves, deletes cleared ones, never the host", () => {
    const loaded = config({
      syslog: {
        ...config().syslog,
        remote_hosts: [
          {
            host: "10.0.0.5",
            port: 514,
            protocol: null,
            source_address: "10.0.0.1",
            vrf: "MGMT",
            tls: null,
            facilities: [{ facility: "all", level: "info" }, { facility: "auth", level: "err" }],
            format_include_timezone: true,
            format_octet_counted: false,
          },
        ],
      },
    } as Partial<SystemConfig>);
    const before = syslogTargetValues("remote", loaded, "10.0.0.5");
    const after = {
      ...before,
      facilities: [{ facility: "all", level: "debug" }],
      port: "",
      protocol: "tcp",
      sourceAddress: " ",
      vrf: " LOGS ",
      includeTimezone: false,
      octetCounted: true,
    };
    assert.deepEqual(syslogTargetOps("remote", before, after), [
      { op: "delete_syslog_remote_facility", value: "auth" },
      { op: "set_syslog_remote_facility", value: "all,debug" },
      { op: "delete_syslog_remote_port" },
      { op: "set_syslog_remote_protocol", value: "tcp" },
      { op: "delete_syslog_remote_source_address" },
      { op: "set_syslog_remote_vrf", value: "LOGS" },
      { op: "delete_syslog_remote_format_include_timezone" },
      { op: "set_syslog_remote_format_octet_counted" },
    ]);
    assert.ok(!syslogTargetOps("remote", before, after).some((op) => op.op === "delete_syslog_remote"));
  });

  it("loads every leaf of a remote host, a bare TLS node as TLS on", () => {
    const host = {
      host: "h", facilities: [], port: null, protocol: "tcp", source_address: null, vrf: null,
      format_include_timezone: false, format_octet_counted: false,
    };
    const load = (tls: object | null) =>
      syslogTargetValues("remote", config({ syslog: { ...config().syslog, remote_hosts: [{ ...host, tls }] } } as Partial<SystemConfig>), "h");
    assert.equal(load(null).tls, false);
    const bare = load({ auth_mode: null, ca_certificate: null, certificate: null, permitted_peers: [] });
    assert.equal(bare.tls, true);
    assert.deepEqual([bare.tlsAuthMode, bare.tlsCaCertificate, bare.tlsCertificate, bare.tlsPermittedPeers], ["", "", "", []]);
    const full = load({ auth_mode: "name", ca_certificate: "CA", certificate: "C", permitted_peers: ["a", "b"] });
    assert.deepEqual([full.tlsAuthMode, full.tlsCaCertificate, full.tlsCertificate, full.tlsPermittedPeers], ["name", "CA", "C", ["a", "b"]]);
    for (const loaded of [bare, full]) assert.deepEqual(syslogTargetOps("remote", loaded, loaded), []);
  });

  it("TLS of a remote host: on is the node and its leaves, off is the node alone, an edit is a diff", () => {
    const off = { ...syslogTargetValues("remote", config(), null), name: "h", protocol: "tcp" };
    const on = {
      ...off, tls: true, tlsAuthMode: "name", tlsCaCertificate: "CA", tlsCertificate: "C", tlsPermittedPeers: ["a", "b, c"],
    };
    assert.deepEqual(syslogTargetOps("remote", off, { ...off, tls: true }), [{ op: "set_syslog_remote_tls" }]);
    const turnedOn = [
      { op: "set_syslog_remote_tls" },
      { op: "set_syslog_remote_tls_auth_mode", value: "name" },
      { op: "set_syslog_remote_tls_ca_certificate", value: "CA" },
      { op: "set_syslog_remote_tls_certificate", value: "C" },
      { op: "set_syslog_remote_tls_permitted_peer", value: "a" },
      { op: "set_syslog_remote_tls_permitted_peer", value: "b, c" },
    ];
    assert.deepEqual(syslogTargetOps("remote", off, on), turnedOn);
    // A new host sends the same, and leaves typed before TLS was turned off again send nothing.
    assert.deepEqual(syslogTargetOps("remote", null, on), [{ op: "set_syslog_remote_protocol", value: "tcp" }, ...turnedOn]);
    assert.deepEqual(syslogTargetOps("remote", off, { ...on, tls: false }), []);
    assert.deepEqual(syslogTargetOps("remote", on, { ...on, tls: false, protocol: "" }), [
      { op: "delete_syslog_remote_protocol" },
      { op: "delete_syslog_remote_tls" },
    ]);
    assert.deepEqual(syslogTargetOps("remote", on, { ...off, tls: true, tlsPermittedPeers: ["a"] }), [
      { op: "delete_syslog_remote_tls_auth_mode" },
      { op: "delete_syslog_remote_tls_ca_certificate" },
      { op: "delete_syslog_remote_tls_certificate" },
      { op: "delete_syslog_remote_tls_permitted_peer", value: "b, c" },
    ]);
  });

  it("the 1.4 VRF of every remote host is one leaf", () => {
    const before = syslogSettingsValues(config({ syslog: { ...config().syslog, vrf: "MGMT" } }));
    assert.equal(before.vrf, "MGMT");
    assert.deepEqual(syslogSettingsOps(before, { ...before, vrf: "LOGS" }, false), [{ op: "set_syslog_vrf", value: "LOGS" }]);
    assert.deepEqual(syslogSettingsOps(before, { ...before, vrf: "" }, false), [{ op: "delete_syslog_vrf" }]);
  });

  it("the archive leaves belong to a file target", () => {
    const files = [{ filename: "app", facilities: [], archive_file: 0, archive_size: 1024 }];
    const before = syslogTargetValues("file", config({ syslog: { ...config().syslog, files } }), "app");
    assert.deepEqual([before.archiveFile, before.archiveSize], ["0", "1024"]);
    const after = { ...before, archiveFile: "3", archiveSize: "" };
    assert.deepEqual(syslogTargetOps("file", before, after), [
      { op: "set_syslog_file_archive_file", value: "3" },
      { op: "delete_syslog_file_archive_size" },
    ]);
    for (const kind of ["remote", "user"] as const) assert.deepEqual(syslogTargetOps(kind, before, after), []);
  });

  it("file and user targets use their own ops", () => {
    const fresh = syslogTargetValues("file", config(), null);
    const after = { ...fresh, name: "app", facilities: [{ facility: "daemon", level: "notice" }] };
    assert.deepEqual(syslogTargetOps("file", null, after), [{ op: "set_syslog_file_facility", value: "daemon,notice" }]);
    assert.deepEqual(syslogTargetOps("user", null, after), [{ op: "set_syslog_user_facility", value: "daemon,notice" }]);
  });

  it("removing a facility of a target deletes that facility only, the last one included", () => {
    const before = { ...syslogTargetValues("file", config(), "app"), facilities: [{ facility: "daemon", level: "notice" }] };
    assert.deepEqual(syslogTargetOps("file", before, { ...before, facilities: [] }), [
      { op: "delete_syslog_file_facility", value: "daemon" },
    ]);
  });
});

describe("conntrack ops", () => {
  it("table sizes and TCP settings each send only their own leaves", () => {
    const sizes = conntrackSizesValues(config());
    assert.deepEqual(conntrackSizesOps(sizes, sizes), []);
    const sizesAfter = { ...sizes, tableSize: "262144", flowAccounting: true };
    assert.deepEqual(conntrackSizesOps(sizes, sizesAfter), [
      { op: "set_conntrack_table_size", value: "262144" },
      { op: "set_conntrack_flow_accounting" },
    ]);
    assert.deepEqual(conntrackSizesOps(sizesAfter, sizes), [
      { op: "delete_conntrack_table_size" },
      { op: "delete_conntrack_flow_accounting" },
    ]);
    assert.deepEqual(Object.keys(sizes).sort(), ["expectTableSize", "flowAccounting", "hashSize", "tableSize"]);
    const tcp = conntrackTcpValues(config());
    assert.deepEqual(Object.keys(tcp).sort(), ["tcpHalfOpen", "tcpLoose", "tcpMaxRetrans"]);
    assert.deepEqual(conntrackTcpOps(tcp, { ...tcp, tcpMaxRetrans: "3" }), [{ op: "set_conntrack_tcp_max_retrans", value: "3" }]);
    assert.deepEqual(conntrackTcpOps({ ...tcp, tcpLoose: "enable" }, tcp), [{ op: "delete_conntrack_tcp_loose" }]);
  });

  it("log settings", () => {
    const before = conntrackLogValues(config());
    const after = { level: "info", queueSize: "5000", timestamp: true };
    assert.deepEqual(conntrackLogOps(before, after), [
      { op: "set_conntrack_log_level", value: "info" },
      { op: "set_conntrack_log_queue_size", value: "5000" },
      { op: "set_conntrack_log_timestamp" },
    ]);
  });

  it("global timeouts carry the CLI state in the value", () => {
    const loaded = config({
      conntrack_global_timeouts: { icmp: 30, other: null, tcp: { close_wait: 60 }, udp: { stream: null } },
    } as Partial<SystemConfig>);
    const before = conntrackTimeoutsValues(loaded, ["close-wait", "established"], ["stream"]);
    assert.deepEqual(before.tcp, { "close-wait": "60", established: "" });
    const after = { ...before, icmp: "", tcp: { "close-wait": "", established: "7200" }, udp: { stream: "180" } };
    assert.deepEqual(conntrackTimeoutsOps(before, after), [
      { op: "delete_conntrack_timeout_icmp" },
      { op: "delete_conntrack_timeout_tcp", value: "close-wait" },
      { op: "set_conntrack_timeout_tcp", value: "established,7200" },
      { op: "set_conntrack_timeout_udp", value: "stream,180" },
    ]);
  });

  it("an ignore rule edit sends only changed leaves, the rule number first", () => {
    const before = { ...conntrackRuleValues(null, "ipv4", "10"), protocol: "tcp", sourceAddress: "10.0.0.0/8" };
    const after = { ...before, protocol: "", destinationPort: "22", inboundInterface: "any" };
    assert.deepEqual(conntrackRuleOps("ignore", before, after), [
      { op: "delete_conntrack_ignore_rule_protocol", value: "10" },
      { op: "set_conntrack_ignore_rule_dst_port", value: "10,22" },
      { op: "set_conntrack_ignore_rule_inbound_interface", value: "10,any" },
    ]);
    const fresh = conntrackRuleValues(null, "ipv6", "5");
    assert.deepEqual(conntrackRuleOps("ignore", null, { ...fresh, description: "ssh, mgmt" }), [
      { op: "set_conntrack_ignore_rule", value: "5" },
      { op: "set_conntrack_ignore_rule_description", value: "5,ssh, mgmt" },
    ]);
  });

  it("a timeout rule sets its states; a protocol switch drops the old protocol", () => {
    const fresh = conntrackRuleValues(null, "ipv4", "20");
    const created = { ...fresh, states: { established: "600" } };
    assert.deepEqual(conntrackRuleOps("timeout", null, created), [
      { op: "set_conntrack_timeout_custom_rule", value: "20" },
      { op: "set_conntrack_timeout_custom_rule_tcp_state", value: "20,established,600" },
    ]);
    const switched = { ...created, timeoutProtocol: "udp" as const, states: { stream: "120" } };
    assert.deepEqual(conntrackRuleOps("timeout", created, switched), [
      { op: "delete_conntrack_timeout_custom_rule_protocol", value: "20,tcp" },
      { op: "set_conntrack_timeout_custom_rule_udp_state", value: "20,stream,120" },
    ]);
    assert.deepEqual(conntrackRuleOps("timeout", created, { ...created, states: {} }), [
      { op: "delete_conntrack_timeout_custom_rule_tcp_state", value: "20,established" },
    ]);
  });
});

describe("flow accounting and sFlow ops", () => {
  it("interfaces, egress and VRF are leaves of flow accounting", () => {
    const before = flowAccountingValues(config());
    const after = { ...before, interfaces: ["eth0", "eth1"], enableEgress: true, vrf: "mgmt" };
    const ops = flowAccountingOps(before, after, FLOW_NODES_15);
    assert.deepEqual(ops, [
      { op: "set_flow_accounting_interface", value: "eth0" },
      { op: "set_flow_accounting_interface", value: "eth1" },
      { op: "set_flow_accounting_enable_egress" },
      { op: "set_flow_accounting_vrf", value: "mgmt" },
    ]);
    assert.deepEqual(flowAccountingOps(after, { ...after, interfaces: ["eth1"] }, FLOW_NODES_15), [
      { op: "delete_flow_accounting_interface", value: "eth0" },
    ]);
  });

  it("1.4 daemon leaves: set, cleared, and never sent where the device lacks them", () => {
    const before = flowAccountingValues(config());
    const loaded = flowAccountingValues(config({
      flow_accounting: { interfaces: [], buffer_size: 20, disable_imt: true, packet_length: 256, syslog_facility: "local3" },
    } as unknown as Partial<SystemConfig>));
    assert.deepEqual(flowAccountingOps(before, loaded, FLOW_NODES_14), [
      { op: "set_flow_accounting_buffer_size", value: "20" },
      { op: "set_flow_accounting_disable_imt" },
      { op: "set_flow_accounting_packet_length", value: "256" },
      { op: "set_flow_accounting_syslog_facility", value: "local3" },
    ]);
    assert.deepEqual(flowAccountingOps(loaded, before, FLOW_NODES_14), [
      { op: "delete_flow_accounting_buffer_size" },
      { op: "delete_flow_accounting_disable_imt" },
      { op: "delete_flow_accounting_packet_length" },
      { op: "delete_flow_accounting_syslog_facility" },
    ]);
    assert.deepEqual(flowAccountingOps(before, loaded, FLOW_NODES_15), []);
  });

  it("1.4 NetFlow timeouts are sent by their CLI name; a device without them sends none", () => {
    const loaded = config({
      flow_accounting: { interfaces: ["eth0"], netflow: { servers: [], timeouts: { tcp_fin: 301, udp: 302 } }, sflow: null },
    } as unknown as Partial<SystemConfig>);
    const before = netflowValues(loaded, TIMERS_14);
    assert.deepEqual(Object.keys(before.timeouts), TIMERS_14);
    assert.equal(before.timeouts["tcp-fin"], "301");
    const nodes = { sourceAddress: true, activeTimeout: false, inactiveTimeout: false };
    const after = { ...before, timeouts: { ...before.timeouts, "expiry-interval": "060", "tcp-fin": "" } };
    assert.deepEqual(netflowOps(before, after, nodes), [
      { op: "set_flow_accounting_netflow_timeout", value: "expiry-interval,60" },
      { op: "delete_flow_accounting_netflow_timeout", value: "tcp-fin" },
    ]);
    assert.deepEqual(netflowValues(loaded, []).timeouts, {});
  });

  it("the last export takes disable-imt with it, which the router refuses alone", () => {
    const flow = (exports: object, disable_imt = true) =>
      config({ flow_accounting: { interfaces: ["eth0"], disable_imt, netflow: null, sflow: null, ...exports } } as unknown as Partial<SystemConfig>);
    const server = { servers: [{ server: "192.0.2.9", port: null }] };
    assert.deepEqual(exportRemoveOps(flow({ netflow: server }), "netflow"), [
      { op: "delete_flow_accounting_netflow" },
      { op: "delete_flow_accounting_disable_imt" },
    ]);
    assert.deepEqual(exportRemoveOps(flow({ sflow: server }), "sflow"), [
      { op: "delete_flow_accounting_sflow" },
      { op: "delete_flow_accounting_disable_imt" },
    ]);
    // The other export is still there, or the table is on.
    assert.deepEqual(exportRemoveOps(flow({ netflow: server, sflow: server }), "netflow"), [{ op: "delete_flow_accounting_netflow" }]);
    assert.deepEqual(exportRemoveOps(flow({ sflow: server }, false), "sflow"), [{ op: "delete_flow_accounting_sflow" }]);
    assert.equal(exportRemovalTurnsImtOn(flow({ netflow: server, sflow: server }), "sflow"), false);
  });

  it("NetFlow version-only leaves follow the device nodes", () => {
    const before = netflowValues(config(), []);
    const after = { ...before, version: "10", sourceAddress: "192.0.2.1", activeTimeout: "60", inactiveTimeout: "15" };
    assert.deepEqual(netflowOps(before, after, { sourceAddress: true, activeTimeout: false, inactiveTimeout: false }), [
      { op: "set_flow_accounting_netflow_version", value: "10" },
      { op: "set_flow_accounting_netflow_source_address", value: "192.0.2.1" },
    ]);
    assert.deepEqual(netflowOps(before, after, { sourceAddress: false, activeTimeout: true, inactiveTimeout: true }), [
      { op: "set_flow_accounting_netflow_version", value: "10" },
      { op: "set_flow_accounting_netflow_active_timeout", value: "60" },
      { op: "set_flow_accounting_netflow_inactive_timeout", value: "15" },
    ]);
  });

  it("NetFlow collectors: create, edit, and the last one removes flow accounting", () => {
    const fresh = { ...collectorValues(null), server: "192.0.2.9", port: "2055", sourceInterface: "eth0" };
    assert.deepEqual(netflowServerOps(null, fresh, SERVER_NODES_15), [
      { op: "set_flow_accounting_netflow_server" },
      { op: "set_flow_accounting_netflow_server_port", value: "2055" },
      { op: "set_flow_accounting_netflow_server_source_interface", value: "eth0" },
    ]);
    assert.deepEqual(netflowServerOps(null, fresh, SERVER_NODES_14), [
      { op: "set_flow_accounting_netflow_server" },
      { op: "set_flow_accounting_netflow_server_port", value: "2055" },
    ]);
    assert.deepEqual(netflowServerOps(fresh, { ...fresh, port: "" }, SERVER_NODES_15), [
      { op: "delete_flow_accounting_netflow_server_port" },
    ]);
    const one = config({
      flow_accounting: { interfaces: ["eth0"], netflow: { servers: [{ server: "192.0.2.9", port: null }] } },
    } as Partial<SystemConfig>);
    // 1.5: the interfaces sit under NetFlow, so the last server takes flow accounting; 1.4: NetFlow alone.
    assert.equal(netflowServerRemoval(one, "192.0.2.9", false), "flowAccounting");
    assert.equal(netflowServerRemoval(one, "192.0.2.9", true), "netflow");
    const two = config({
      flow_accounting: {
        interfaces: ["eth0"],
        netflow: { servers: [{ server: "192.0.2.9", port: null }, { server: "192.0.2.10", port: null }] },
      },
    } as Partial<SystemConfig>);
    assert.equal(netflowServerRemoval(two, "192.0.2.9", false), "server");
    assert.equal(netflowServerRemoval(two, "192.0.2.9", true), "server");
  });

  it("setting up flow accounting takes the interfaces with a collector, or alone where NetFlow is optional", () => {
    const collector = { ...collectorValues(null), server: "192.0.2.9", port: "2055" };
    assert.deepEqual(flowAccountingSetupOps(["eth0"], collector, SERVER_NODES_14), [
      { op: "set_flow_accounting_interface", value: "eth0" },
      { op: "set_flow_accounting_netflow_server" },
      { op: "set_flow_accounting_netflow_server_port", value: "2055" },
    ]);
    assert.deepEqual(flowAccountingSetupOps(["eth0", "eth1"], null, SERVER_NODES_14), [
      { op: "set_flow_accounting_interface", value: "eth0" },
      { op: "set_flow_accounting_interface", value: "eth1" },
    ]);
  });

  it("a NetFlow server swaps source-address for source-interface", () => {
    const server = { ...collectorValues(null), server: "192.0.2.9" };
    const loaded = { ...server, sourceAddress: "192.0.2.1" };
    const swapped = { ...server, sourceInterface: "eth0" };
    assert.deepEqual(netflowServerOps(loaded, swapped, SERVER_NODES_15), [
      { op: "delete_flow_accounting_netflow_server_source_address" },
      { op: "set_flow_accounting_netflow_server_source_interface", value: "eth0" },
    ]);
  });

  it("1.4 flow-accounting sFlow has its own ops", () => {
    const loaded = config({
      flow_accounting: { interfaces: ["eth0"], netflow: null, sflow: { agent_address: "192.0.2.1", sampling_rate: 100, source_address: null, servers: [] } },
    } as unknown as Partial<SystemConfig>);
    const before = flowAccountingSflowValues(loaded);
    assert.deepEqual(before, { agentAddress: "192.0.2.1", samplingRate: "100", sourceAddress: "" });
    assert.deepEqual(flowAccountingSflowOps(before, { agentAddress: "", samplingRate: "200", sourceAddress: " 192.0.2.2 " }), [
      { op: "delete_flow_accounting_sflow_agent_address" },
      { op: "set_flow_accounting_sflow_sampling_rate", value: "200" },
      { op: "set_flow_accounting_sflow_source_address", value: "192.0.2.2" },
    ]);
    assert.deepEqual(flowAccountingSflowOps({ ...before, sourceAddress: "192.0.2.2" }, before), [
      { op: "delete_flow_accounting_sflow_source_address" },
    ]);
    const server = { ...collectorValues(null), server: "192.0.2.7", port: "6343" };
    assert.deepEqual(flowAccountingSflowServerOps(null, server), [
      { op: "set_flow_accounting_sflow_server" },
      { op: "set_flow_accounting_sflow_server_port", value: "6343" },
    ]);
  });

  it("1.4 flow-accounting sFlow: the last server takes the tree", () => {
    const servers = (names: string[]) =>
      config({
        flow_accounting: {
          interfaces: ["eth0"],
          netflow: null,
          sflow: { agent_address: null, sampling_rate: 100, servers: names.map((name) => ({ server: name, port: null })) },
        },
      } as Partial<SystemConfig>);
    assert.equal(faSflowServerRemovesSflow(servers(["192.0.2.7"]), "192.0.2.7"), true);
    assert.equal(faSflowServerRemovesSflow(servers(["192.0.2.7", "192.0.2.8"]), "192.0.2.7"), false);
  });

  it("system sFlow writes `system sflow` on both versions; enable-egress and vpp only where they exist", () => {
    const before = sflowValues(config());
    const after = { ...before, interfaces: ["eth0"], agentInterface: "eth1", enableEgress: true, polling: "30", vpp: true };
    assert.deepEqual(sflowOps(before, after, SFLOW_NODES_14), [
      { op: "set_sflow_interface", value: "eth0" },
      { op: "set_sflow_agent_interface", value: "eth1" },
      { op: "set_sflow_polling", value: "30" },
    ]);
    const ops15 = sflowOps(before, after, SFLOW_NODES_15).map((op) => op.op);
    assert.ok(ops15.includes("set_sflow_enable_egress") && ops15.includes("set_sflow_vpp"));
    assert.deepEqual(sflowOps(after, { ...after, vpp: false }, SFLOW_NODES_15), [{ op: "delete_sflow_vpp" }]);
    const server = { ...collectorValues(null), server: "192.0.2.7", port: "6343" };
    assert.deepEqual(sflowServerOps(null, server), [{ op: "set_sflow_server" }, { op: "set_sflow_server_port", value: "6343" }]);
  });

  it("system sFlow: set up with its interfaces and a server; the last server takes sFlow", () => {
    const server = { ...collectorValues(null), server: "192.0.2.7", port: "" };
    assert.deepEqual(sflowSetupOps(["eth0"], false, server), [
      { op: "set_sflow_interface", value: "eth0" },
      { op: "set_sflow_server" },
    ]);
    assert.deepEqual(sflowSetupOps([], true, server), [{ op: "set_sflow_vpp" }, { op: "set_sflow_server" }]);
    const loaded = (names: string[]) =>
      config({ sflow: { interfaces: ["eth0"], servers: names.map((name) => ({ server: name, port: null })) } } as Partial<SystemConfig>);
    assert.equal(sflowServerRemovesSflow(loaded(["192.0.2.7"]), "192.0.2.7"), true);
    assert.equal(sflowServerRemovesSflow(loaded(["192.0.2.7", "192.0.2.8"]), "192.0.2.7"), false);
  });
});

describe("login and auth settings ops", () => {
  it("login settings: banners keep their spaces, cleared leaves delete", () => {
    const blank = { timeout: "", maxSessions: "", preBanner: "", postBanner: "" };
    const full = { timeout: " 300 ", maxSessions: "5", preBanner: "  Welcome ", postBanner: "Bye" };
    assert.deepEqual(loginSettingsOps(blank, full), [
      { op: "set_login_timeout", value: "300" },
      { op: "set_max_login_session", value: "5" },
      { op: "set_pre_login_banner", value: "  Welcome " },
      { op: "set_post_login_banner", value: "Bye" },
    ]);
    assert.deepEqual(loginSettingsOps(full, { ...full, timeout: "300" }), []);
    assert.deepEqual(loginSettingsOps(full, blank), [
      { op: "delete_login_timeout" },
      { op: "delete_max_login_session" },
      { op: "delete_pre_login_banner" },
      { op: "delete_post_login_banner" },
    ]);
  });

  it("RADIUS and TACACS+ global leaves", () => {
    const radius = { securityMode: "mandatory", sourceAddresses: ["192.0.2.1"], vrf: "MGMT" };
    assert.deepEqual(radiusGlobalOps({ securityMode: "", sourceAddresses: [], vrf: "" }, radius), [
      { op: "set_radius_security_mode", value: "mandatory" },
      { op: "set_radius_source_address", value: "192.0.2.1" },
      { op: "set_radius_vrf", value: "MGMT" },
    ]);
    assert.deepEqual(radiusGlobalOps(radius, { securityMode: "", sourceAddresses: ["2001:db8::1"], vrf: "" }), [
      { op: "delete_radius_security_mode" },
      { op: "delete_radius_source_address", value: "192.0.2.1" },
      { op: "set_radius_source_address", value: "2001:db8::1" },
      { op: "delete_radius_vrf" },
    ]);
    const tacacs = { securityMode: "optional", sourceAddress: "192.0.2.1", timeout: "5", vrf: "MGMT" };
    const none = { securityMode: "", sourceAddress: "", timeout: "", vrf: "" };
    assert.deepEqual(tacacsGlobalOps(none, tacacs), [
      { op: "set_tacacs_security_mode", value: "optional" },
      { op: "set_tacacs_source_address", value: "192.0.2.1" },
      { op: "set_tacacs_timeout", value: "5" },
      { op: "set_tacacs_vrf", value: "MGMT" },
    ]);
    assert.deepEqual(tacacsGlobalOps(tacacs, none), [
      { op: "delete_tacacs_security_mode" },
      { op: "delete_tacacs_source_address" },
      { op: "delete_tacacs_timeout" },
      { op: "delete_tacacs_vrf" },
    ]);
  });

  it("deletes go first so exclusive leaves switch in one commit", () => {
    const task: TaskSchedulerTask = { name: "t1", crontab_spec: null, interval: "5m", executable_path: null, executable_arguments: null };
    const ops = taskOps(task, { crontabSpec: "0 * * * *", interval: "", executablePath: "", executableArguments: "" });
    assert.deepEqual(deletesFirst(ops), [
      { op: "delete_task_interval" },
      { op: "set_task_crontab_spec", value: "0 * * * *" },
    ]);
    // Order inside each group is kept.
    assert.deepEqual(deletesFirst([{ op: "set_a" }, { op: "delete_b" }, { op: "set_c" }, { op: "delete_d" }]), [
      { op: "delete_b" },
      { op: "delete_d" },
      { op: "set_a" },
      { op: "set_c" },
    ]);
  });
});

describe("named entry ops", () => {
  it("login user create and update", () => {
    const blank = loginUserValues(null);
    assert.deepEqual(userCreateOps({ ...blank, fullName: " Ann ", password: "s3cret" }), [
      { op: "set_login_user" },
      { op: "set_user_full_name", value: "Ann" },
      { op: "set_user_plaintext_password", value: "s3cret" },
    ]);
    assert.deepEqual(userCreateOps({ ...blank, password: "$6$salt$hash", encrypted: true }), [
      { op: "set_login_user" },
      { op: "set_user_encrypted_password", value: "$6$salt$hash" },
    ]);
    const user: LoginUser = {
      username: "ann", full_name: "Ann", has_password: true, ssh_keys: [], disabled: false, home_directory: null, otp: null,
      principals: [], operator_groups: [],
    };
    const loaded = loginUserValues(user);
    // A blank password keeps the stored one; an unchanged name sends nothing.
    for (const password of ["", "  "]) {
      for (const encrypted of [false, true]) {
        assert.deepEqual(userUpdateOps(user, { ...loaded, password, encrypted }), []);
      }
    }
    assert.deepEqual(userUpdateOps(user, { ...loaded, password: " a b " }),
      [{ op: "set_user_plaintext_password", value: " a b " }]);
    assert.deepEqual(userUpdateOps(user, { ...loaded, fullName: "" }), [
      { op: "delete_user_full_name" },
    ]);
    assert.deepEqual(userUpdateOps(user, { ...loaded, fullName: "Bo", password: "n3w" }), [
      { op: "set_user_full_name", value: "Bo" },
      { op: "set_user_plaintext_password", value: "n3w" },
    ]);
  });

  const FULL_USER: LoginUser = {
    username: "ann", full_name: "Ann", has_password: true, ssh_keys: [], disabled: true, home_directory: "/home/noc",
    otp: { key: MASKED_SECRET, rate_limit: 5, rate_time: 60, window_size: 4 }, principals: ["ann", "bob"], operator_groups: ["noc", "audit"],
  };
  const OTP_KEY = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

  it("every leaf of a login user: set on create, untouched on an unchanged save, deleted when cleared", () => {
    const loaded = loginUserValues(FULL_USER);
    assert.deepEqual(userUpdateOps(FULL_USER, loaded), []);
    assert.deepEqual(userCreateOps({ ...loaded, otpKey: ` ${OTP_KEY} `, homeDirectory: " /home/noc ", otpRateLimit: "05" }), [
      { op: "set_login_user" },
      { op: "set_user_full_name", value: "Ann" },
      { op: "set_user_home_directory", value: "/home/noc" },
      { op: "set_user_otp_key", value: OTP_KEY },
      { op: "set_user_otp_rate_limit", value: "5" },
      { op: "set_user_otp_rate_time", value: "60" },
      { op: "set_user_otp_window_size", value: "4" },
      { op: "set_user_principal", value: "ann" },
      { op: "set_user_principal", value: "bob" },
      { op: "set_user_operator_group", value: "noc" },
      { op: "set_user_operator_group", value: "audit" },
      { op: "set_user_disable" },
    ]);
    assert.deepEqual(userUpdateOps(FULL_USER, { ...loginUserValues(null), fullName: "Ann" }), [
      { op: "delete_user_home_directory" },
      { op: "delete_user_otp" },
      { op: "delete_user_principal", value: "ann" },
      { op: "delete_user_principal", value: "bob" },
      // The commit refuses a bare `operator`.
      { op: "delete_user_operator" },
      { op: "delete_user_disable" },
    ]);
  });

  it("one-time password leaves are diffed one by one while any stays, and the mask is never sent", () => {
    const loaded = loginUserValues(FULL_USER);
    assert.deepEqual(userUpdateOps(FULL_USER, { ...loaded, otpKey: "" }), [{ op: "delete_user_otp_key" }]);
    assert.deepEqual(userUpdateOps(FULL_USER, { ...loaded, otpKey: OTP_KEY, otpRateTime: "" }), [
      { op: "set_user_otp_key", value: OTP_KEY },
      { op: "delete_user_otp_rate_time" },
    ]);
    assert.deepEqual(userUpdateOps(FULL_USER, { ...loaded, otpRateLimit: "", otpRateTime: "", otpWindowSize: " " }), [
      { op: "delete_user_otp_rate_limit" },
      { op: "delete_user_otp_rate_time" },
      { op: "delete_user_otp_window_size" },
    ]);
    // A bare node already there is not touched by another edit.
    const bare = { ...FULL_USER, otp: { key: null, rate_limit: null, rate_time: null, window_size: null } };
    assert.deepEqual(userUpdateOps(bare, { ...loginUserValues(bare), disabled: false }), [{ op: "delete_user_disable" }]);
  });

  it("a principal or operator group is removed by value while another stays", () => {
    const loaded = loginUserValues(FULL_USER);
    assert.deepEqual(userUpdateOps(FULL_USER, { ...loaded, principals: ["bob", "cy"], operatorGroups: ["audit", "ops"] }), [
      { op: "delete_user_principal", value: "ann" },
      { op: "set_user_principal", value: "cy" },
      { op: "delete_user_operator_group", value: "noc" },
      { op: "set_user_operator_group", value: "ops" },
    ]);
  });

  it("SSH key add and update", () => {
    assert.deepEqual(sshKeyAddOps("laptop", "ssh-ed25519", " AAAAC3 ", ""), [
      { op: "set_user_public_key_type", value: "laptop,ssh-ed25519" },
      { op: "set_user_public_key", value: "laptop,AAAAC3" },
    ]);
    const options = 'no-pty,from="192.0.2.0/24"';
    assert.deepEqual(sshKeyAddOps("laptop", "ssh-ed25519", "AAAAC3", ` ${options} `).at(-1),
      { op: "set_user_public_key_options", value: `laptop,${options}` });
    const key = { key_name: "laptop", key_type: "ssh-ed25519", options };
    // Same type and a blank body keep the stored key.
    assert.deepEqual(sshKeyUpdateOps(key, "ssh-ed25519", " ", options), []);
    assert.deepEqual(sshKeyUpdateOps(key, "ssh-rsa", " AAAAB3 ", " "), [
      { op: "set_user_public_key_type", value: "laptop,ssh-rsa" },
      { op: "set_user_public_key", value: "laptop,AAAAB3" },
      { op: "delete_user_public_key_options", value: "laptop" },
    ]);
  });

  it("operator group allow list", () => {
    assert.deepEqual(operatorGroupOps(null, ["show", " ping "]), [
      { op: "set_operator_group_allow", value: "show" },
      { op: "set_operator_group_allow", value: "ping" },
    ]);
    assert.deepEqual(operatorGroupOps(["show", "ping"], ["ping", "traceroute"]), [
      { op: "delete_operator_group_allow", value: "show" },
      { op: "set_operator_group_allow", value: "traceroute" },
    ]);
  });

  it("static host addresses and aliases", () => {
    assert.deepEqual(staticHostOps(null, { inet: ["192.0.2.1"], aliases: ["web"] }), [
      { op: "set_static_host", value: "192.0.2.1" },
      { op: "add_static_host_alias", value: "web" },
    ]);
    // An edit sets the new address and deletes the old one in the same commit; no delete-and-recreate.
    assert.deepEqual(staticHostOps({ inet: ["192.0.2.1"], aliases: ["web"] }, { inet: ["192.0.2.2"], aliases: [] }), [
      { op: "delete_static_host_inet", value: "192.0.2.1" },
      { op: "set_static_host", value: "192.0.2.2" },
      { op: "delete_static_host_alias", value: "web" },
    ]);
  });

  it("RADIUS and TACACS+ servers", () => {
    const values: AuthServerValues = { key: "k3y", port: "1812", priority: "2", timeout: "5", disable: true };
    assert.deepEqual(radiusServerOps(null, values), [
      { op: "set_radius_server" },
      { op: "set_radius_server_key", value: "k3y" },
      { op: "set_radius_server_port", value: "1812" },
      { op: "set_radius_server_priority", value: "2" },
      { op: "set_radius_server_timeout", value: "5" },
      { op: "set_radius_server_disable" },
    ]);
    const radius: RadiusServer = { server: "192.0.2.5", port: 1812, priority: 2, timeout: 5, disable: true };
    // A blank key keeps the stored one (the lab requires a key, so it has no delete).
    assert.deepEqual(radiusServerOps(radius, { key: "", port: "", priority: "", timeout: "", disable: false }), [
      { op: "delete_radius_server_port" },
      { op: "delete_radius_server_priority" },
      { op: "delete_radius_server_timeout" },
      { op: "delete_radius_server_disable" },
    ]);
    // The save check refuses a typed mask (login-form.test.ts); the emit never sends it.
    for (const key of [MASKED_SECRET, "  "]) {
      for (const ops of [radiusServerOps(radius, { ...values, key }), tacacsServerOps(null, { ...values, key })]) {
        assert.equal(ops.some((op) => op.op.endsWith("_key")), false, key);
      }
    }
    assert.deepEqual(tacacsServerOps(null, values), [
      { op: "set_tacacs_server" },
      { op: "set_tacacs_server_key", value: "k3y" },
      { op: "set_tacacs_server_port", value: "1812" },
      { op: "set_tacacs_server_disable" },
    ]);
    const tacacs: TacacsServer = { server: "192.0.2.6", port: 49, disable: true };
    assert.deepEqual(tacacsServerOps(tacacs, { ...values, key: "", port: "", disable: false }), [
      { op: "delete_tacacs_server_port" },
      { op: "delete_tacacs_server_disable" },
    ]);
  });

  it("task create and edit", () => {
    assert.deepEqual(taskOps(null, { crontabSpec: "", interval: "5m", executablePath: "/usr/bin/true", executableArguments: "-v" }), [
      { op: "set_task_scheduler_task" },
      { op: "set_task_interval", value: "5m" },
      { op: "set_task_executable_path", value: "/usr/bin/true" },
      { op: "set_task_executable_arguments", value: "-v" },
    ]);
    const task: TaskSchedulerTask = {
      name: "t1",
      crontab_spec: null,
      interval: "5m",
      executable_path: "/usr/bin/true",
      executable_arguments: "-v",
    };
    assert.deepEqual(taskOps(task, { crontabSpec: "0 * * * *", interval: "", executablePath: "/usr/bin/true", executableArguments: "" }), [
      { op: "set_task_crontab_spec", value: "0 * * * *" },
      { op: "delete_task_interval" },
      { op: "delete_task_executable_arguments" },
    ]);
  });

  it("syslog target and conntrack rule removal", () => {
    assert.deepEqual(syslogTargetRemoveOps("remote"), [{ op: "delete_syslog_remote" }]);
    assert.deepEqual(syslogTargetRemoveOps("file"), [{ op: "delete_syslog_file" }]);
    assert.deepEqual(syslogTargetRemoveOps("user"), [{ op: "delete_syslog_user" }]);
    assert.deepEqual(conntrackRuleDeleteOps("ignore", "10"), [{ op: "delete_conntrack_ignore_rule", value: "10" }]);
    assert.deepEqual(conntrackRuleDeleteOps("timeout", "20"), [{ op: "delete_conntrack_timeout_custom_rule", value: "20" }]);
    for (const kind of ["ignore", "timeout"] as const) assert.equal(conntrackRuleDeleteOps(kind, "010")[0].value, "010");
  });

  it("ignore rule groups: set, replaced, inverted and cleared per leaf", () => {
    const stored = {
      rule_id: "10", ip_version: "ipv4", source_groups: { "address-group": "LAN", "port-group": "WEB" },
      destination_groups: { "network-group": "DMZ" }, tcp_flags: [],
    } as unknown as Parameters<typeof conntrackRuleValues>[0];
    const before = conntrackRuleValues(stored, "ipv4", "5");
    assert.deepEqual(conntrackRuleOps("ignore", before, before), []);
    const after = {
      ...before,
      sourceGroups: { "address-group": "", "port-group": "!WEB" },
      destinationGroups: { "network-group": "DMZ", "port-group": "SSH" },
    };
    assert.deepEqual(conntrackRuleOps("ignore", before, after), [
      { op: "delete_conntrack_ignore_rule_src_group", value: "10,address-group" },
      { op: "set_conntrack_ignore_rule_src_group", value: "10,port-group,!WEB" },
      { op: "set_conntrack_ignore_rule_dst_group", value: "10,port-group,SSH" },
    ]);
    const created = { ...conntrackRuleValues(null, "ipv6", "5"), sourceGroups: { "address-group": "LAN6", "network-group": "" } };
    assert.deepEqual(conntrackRuleOps("ignore", null, created), [
      { op: "set_conntrack_ignore_rule", value: "5" },
      { op: "set_conntrack_ignore_rule_src_group", value: "5,address-group,LAN6" },
    ]);
  });

  it("ignore rule TCP flags: an emptied list or `not` is deleted as a node", () => {
    const rule = (tcpFlags: string[]) => ({ ...conntrackRuleValues(null, "ipv4", "10"), protocol: "tcp", tcpFlags });
    const ops = (from: string[], to: string[]) => conntrackRuleOps("ignore", rule(from), rule(to));
    assert.deepEqual(ops(["syn", "not ack"], ["not ack", "syn"]), []);
    assert.deepEqual(ops([], ["syn", "not ack"]), [
      { op: "set_conntrack_ignore_rule_tcp_flag", value: "10,syn" },
      { op: "set_conntrack_ignore_rule_tcp_flag_not", value: "10,ack" },
    ]);
    assert.deepEqual(ops(["syn", "not ack"], []), [{ op: "delete_conntrack_ignore_rule_tcp_flags", value: "10" }]);
    assert.deepEqual(ops(["syn", "not ack", "not rst"], ["syn"]), [{ op: "delete_conntrack_ignore_rule_tcp_flags_not", value: "10" }]);
    assert.deepEqual(ops(["syn", "not ack", "not rst"], ["syn", "not ack"]), [
      { op: "delete_conntrack_ignore_rule_tcp_flag_not", value: "10,rst" },
    ]);
    assert.deepEqual(ops(["syn", "not ack"], ["not syn", "not ack"]), [
      { op: "delete_conntrack_ignore_rule_tcp_flag", value: "10,syn" },
      { op: "set_conntrack_ignore_rule_tcp_flag_not", value: "10,syn" },
    ]);
  });

  it("an edit of a rule stored as 010 names 010", () => {
    const stored = { rule_id: "010", ip_version: "ipv4", description: "old" };
    for (const kind of ["ignore", "timeout"] as const) {
      const before = conntrackRuleValues(stored as Parameters<typeof conntrackRuleValues>[0], "ipv4", "5");
      assert.equal(before.rule, "010");
      const ops = conntrackRuleOps(kind, before, { ...before, description: "new" });
      assert.ok(ops.length > 0);
      for (const { value } of ops) assert.match(String(value), /^010(,|$)/);
    }
  });
});

describe("archive location mask", () => {
  it("masks like the backend's mask_archive_location", () => {
    // The backend's test_mask_archive_location table.
    const cases: [string, string][] = [
      ["sftp://backup:s3cret@192.0.2.9/cfg/", "sftp://backup:***@192.0.2.9/cfg/"],
      ["ftp://user:***@host:2121/dir/", "ftp://user:***@host:2121/dir/"],
      ["http://user:pass@host/a@b", "http://user:***@b"],
      ["sftp://user@host/cfg", "sftp://***@host/cfg"],
      ["git+https://***@github.com/o/r.git", "git+https://***@github.com/o/r.git"],
      ["git+https://user:pw@[bad/path", "git+https://user:***@[bad/path"],
      ["ssh://user:pw@[::1/x@y", "ssh://user:***@y"],
      ["git+https://user:pa#ss@github.com/o/r.git", "git+https://user:***@github.com/o/r.git"],
      ["ssh://user:p/w@host/x", "ssh://user:***@host/x"],
      ["sftp://user:pa?ss@host/x", "sftp://user:***@host/x"],
      ["scp://user:***@ss@host/x", "scp://user:***@host/x"],
      ["tftp://host/cfg", "tftp://host/cfg"],
      ["scp://backup.example/cfg", "scp://backup.example/cfg"],
      ["not a url", "not a url"],
    ];
    for (const [url, masked] of cases) assert.equal(maskArchiveLocation(url), masked, url);
  });
});

describe("numeric leaves are sent as plain decimals", () => {
  let checked = 0;

  /** Each leaf: a typed `010` is one set of `10`, and a padded number against the plain one is no change. */
  function plain<T extends object>(empty: T, keys: (keyof T & string)[], ops: (before: T, after: T) => Op[], target = ""): void {
    for (const key of keys) {
      const typed = ops(empty, { ...empty, [key]: " 010 " });
      assert.equal(typed.length, 1, key);
      assert.equal(typed[0].value, `${target}10`, key);
      assert.ok(typed[0].op.startsWith("set_"), key);
      assert.deepEqual(ops({ ...empty, [key]: "010" }, { ...empty, [key]: "10" }), [], key);
      assert.deepEqual(ops({ ...empty, [key]: "10" }, { ...empty, [key]: "010" }), [], key);
      assert.deepEqual(ops({ ...empty, [key]: "010" }, { ...empty, [key]: "010" }), [], key);
      assert.equal(ops({ ...empty, [key]: "010" }, empty)[0].op.startsWith("delete_"), true, key);
      checked += 1;
    }
  }

  it("every card leaf the router checks as a number", () => {
    plain({ commitRevisions: "" }, ["commitRevisions"], configManagementOps);
    plain(OPTIONS, ["rebootOnUpgradeFailure"], systemOptionOps);
    plain(KERNEL, ["maxMapCount", "shmmax"], kernelOps);
    plain(WATCHDOG, ["timeout", "rebootTimeout", "shutdownTimeout"], watchdogOps);
    plain(FRR, ["descriptors"], frrOps);
    plain(LOGS, ["atopMaxSize", "atopRotate", "messagesMaxSize", "messagesRotate"], logsOps);
    plain(PROXY, ["port"], proxyOps);
    plain(IP, ["tcpMssBase", "tcpMssFloor"], ipOps);
    plain({ timeout: "", maxSessions: "", preBanner: "", postBanner: "" }, ["timeout", "maxSessions"], loginSettingsOps);
    plain({ securityMode: "", sourceAddress: "", timeout: "", vrf: "" }, ["timeout"], tacacsGlobalOps);
    plain(syslogSettingsValues(config()), ["markerInterval"], (before, after) => syslogSettingsOps(before, after, true));
    plain(conntrackSizesValues(config()), ["tableSize", "hashSize", "expectTableSize"], conntrackSizesOps);
    plain(conntrackTcpValues(config()), ["tcpHalfOpen", "tcpMaxRetrans"], conntrackTcpOps);
    plain(conntrackLogValues(config()), ["queueSize"], conntrackLogOps);
    plain(conntrackTimeoutsValues(config(), [], []), ["icmp", "other"], conntrackTimeoutsOps);
    plain(flowAccountingValues(config()), ["bufferSize", "packetLength"],
      (before, after) => flowAccountingOps(before, after, FLOW_NODES_14));
    plain(netflowValues(config(), []), ["maxFlows", "samplingRate", "activeTimeout", "inactiveTimeout"],
      (before, after) => netflowOps(before, after, { sourceAddress: true, activeTimeout: true, inactiveTimeout: true }));
    plain(flowAccountingSflowValues(config()), ["samplingRate"], flowAccountingSflowOps);
    plain(sflowValues(config()), ["dropMonitorLimit", "polling", "samplingRate"], (before, after) => sflowOps(before, after, SFLOW_NODES_15));
    assert.equal(checked, 37);
  });

  it("the leaves of a named entry: servers, collectors, a remote syslog host", () => {
    const auth: AuthServerValues = { key: "", port: "", priority: "", timeout: "", disable: false };
    const radius: RadiusServer = { server: "192.0.2.1", port: 1812, priority: 10, timeout: 10, disable: false };
    assert.deepEqual(radiusServerOps(radius, { ...auth, port: "01813", priority: "010", timeout: "010" }), [
      { op: "set_radius_server_port", value: "1813" },
    ]);
    assert.deepEqual(radiusServerOps(null, { ...auth, key: "k", port: "01812", priority: "07", timeout: "05" }).slice(2), [
      { op: "set_radius_server_port", value: "1812" },
      { op: "set_radius_server_priority", value: "7" },
      { op: "set_radius_server_timeout", value: "5" },
    ]);
    const tacacs: TacacsServer = { server: "192.0.2.2", port: 49, disable: false };
    assert.deepEqual(tacacsServerOps(tacacs, { ...auth, port: "049" }), []);
    assert.deepEqual(tacacsServerOps(tacacs, { ...auth, port: "0149" }), [{ op: "set_tacacs_server_port", value: "149" }]);

    const collector = { ...collectorValues(null), server: "192.0.2.9" };
    const stored = { ...collector, port: "02055" };
    for (const [ops, op] of [
      [(before: typeof collector, after: typeof collector) => netflowServerOps(before, after, SERVER_NODES_15), "set_flow_accounting_netflow_server_port"],
      [flowAccountingSflowServerOps, "set_flow_accounting_sflow_server_port"],
      [sflowServerOps, "set_sflow_server_port"],
    ] as const) {
      assert.deepEqual(ops(collector, { ...collector, port: "02055" }), [{ op, value: "2055" }], op);
      assert.deepEqual(ops(stored, { ...collector, port: "2055" }), [], op);
    }

    const remote = syslogTargetValues("remote", config(), null);
    assert.deepEqual(syslogTargetOps("remote", remote, { ...remote, port: "0514" }), [{ op: "set_syslog_remote_port", value: "514" }]);
    assert.deepEqual(syslogTargetOps("remote", { ...remote, port: "0514" }, { ...remote, port: "514" }), []);
    const file = syslogTargetValues("file", config(), null);
    assert.deepEqual(syslogTargetOps("file", { ...file, archiveSize: "0256" }, { ...file, archiveFile: "05", archiveSize: "256" }), [
      { op: "set_syslog_file_archive_file", value: "5" },
    ]);
  });

  it("conntrack timeouts by state, global and of a custom rule; the rule number stays as loaded", () => {
    const before = conntrackTimeoutsValues(config(), ["established"], ["stream"]);
    assert.deepEqual(conntrackTimeoutsOps(before, { ...before, tcp: { established: "07200" }, udp: { stream: "0180" } }), [
      { op: "set_conntrack_timeout_tcp", value: "established,7200" },
      { op: "set_conntrack_timeout_udp", value: "stream,180" },
    ]);
    const padded = { ...before, tcp: { established: "07200" }, udp: { stream: "0180" } };
    assert.deepEqual(conntrackTimeoutsOps(padded, { ...before, tcp: { established: "7200" }, udp: { stream: "180" } }), []);

    const rule = { ...conntrackRuleValues(null, "ipv4", "20"), states: { established: "600" } };
    assert.deepEqual(conntrackRuleOps("timeout", rule, { ...rule, states: { established: "0600", "close-wait": "060" } }), [
      { op: "set_conntrack_timeout_custom_rule_tcp_state", value: "20,close-wait,60" },
    ]);
    const udp = { ...rule, timeoutProtocol: "udp" as const, states: { stream: "0120" } };
    assert.deepEqual(conntrackRuleOps("timeout", null, udp), [
      { op: "set_conntrack_timeout_custom_rule", value: "20" },
      { op: "set_conntrack_timeout_custom_rule_udp_state", value: "20,stream,120" },
    ]);
  });

  it("text leaves of digits stay as typed: a stored protocol number, a hostname, an engine id", () => {
    const rule = { ...conntrackRuleValues(null, "ipv4", "10"), protocol: "06" };
    assert.deepEqual(conntrackRuleOps("ignore", rule, { ...rule, description: "x" }), [
      { op: "set_conntrack_ignore_rule_description", value: "10,x" },
    ]);
    const general: GeneralValues = { hostname: "", domainName: "", timeZone: "", nameServers: [], domainSearch: [], performance: [] };
    assert.deepEqual(generalOps(general, { ...general, hostname: "007" }, false), [{ op: "set_hostname", value: "007" }]);
    const netflow = netflowValues(config(), []);
    const nodes = { sourceAddress: false, activeTimeout: false, inactiveTimeout: false };
    assert.deepEqual(netflowOps({ ...netflow, engineId: "01:02" }, { ...netflow, engineId: "01:02" }, nodes), []);
    assert.deepEqual(kernelOps({ ...KERNEL, isolateCpus: "01-03" }, { ...KERNEL, isolateCpus: "01-03", quiet: true }), [
      { op: "set_option_kernel_quiet" },
    ]);
    assert.deepEqual(kernelOps(KERNEL, { ...KERNEL, maxMapCount: "auto", shmmax: "018446744073709551615" }), [
      { op: "set_option_resource_limits_max_map_count", value: "auto" },
      { op: "set_option_resource_limits_shmmax", value: "18446744073709551615" },
    ]);
  });
});
