import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SECRET_MASK,
  configManagementOps,
  frrOps,
  ipOps,
  ipv6Ops,
  kernelOps,
  lcdOps,
  logsOps,
  proxyOps,
  systemOptionOps,
  systemSettingsService,
  updateCheckOps,
  watchdogOps,
  wirelessOps,
  type FrrValues,
  type IpValues,
  type Ipv6Values,
  type KernelValues,
  type LcdValues,
  type LogsValues,
  type ProxyValues,
  type SystemOptionValues,
  type UpdateCheckValues,
  type WatchdogValues,
} from "@/lib/api/system-settings";
import {
  SHMMAX_BOUNDS,
  lcdProblem,
  maskedSecretProblem,
  optionalAutoOrRange,
  optionalCpuSet,
  proxyProblem,
  systemOptionProblem,
} from "./advanced-form";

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
    const stored = { url: "http://p", port: "3128", username: "u", password: SECRET_MASK };
    assert.deepEqual(proxyOps(stored, PROXY), [{ op: "delete_proxy" }]);
    assert.deepEqual(lcdOps(LCD, LCD), []);
    assert.deepEqual(proxyOps(PROXY, PROXY), []);
  });

  it("never sends the proxy password mask", () => {
    const stored = { url: "http://p", port: "", username: "u", password: SECRET_MASK };
    assert.deepEqual(proxyOps(stored, stored), []);
    assert.deepEqual(proxyOps(stored, { ...stored, password: "" }), [{ op: "delete_proxy_password" }]);
    assert.deepEqual(proxyOps(stored, { ...stored, password: " new pw" }), [
      { op: "set_proxy_password", value: " new pw" },
    ]);
    // Typed as the mask with nothing stored: the save check refuses it, the emit sends nothing.
    const none = { ...stored, password: "" };
    assert.deepEqual(proxyOps(none, { ...none, password: SECRET_MASK }), []);
    assert.equal(maskedSecretProblem("", SECRET_MASK, SECRET_MASK), true);
    assert.equal(maskedSecretProblem(SECRET_MASK, `${SECRET_MASK}x`, SECRET_MASK), true);
    assert.equal(maskedSecretProblem(SECRET_MASK, SECRET_MASK, SECRET_MASK), false);
    assert.equal(maskedSecretProblem(SECRET_MASK, "fresh", SECRET_MASK), false);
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

describe("advanced settings save checks", () => {
  it("checks CPU sets and auto-or-range limits", () => {
    for (const good of ["", "0", "511", "1-3", "3-3", "1,2", "1,2-5,7"]) assert.equal(optionalCpuSet(good), true, good);
    for (const bad of ["512", "3-1", "1-512", "1,512", "1,3-1", "1,", ",1", "1, 2", "a", "-1"]) assert.equal(optionalCpuSet(bad), false, bad);
    assert.equal(optionalAutoOrRange("auto", SHMMAX_BOUNDS), true);
    assert.equal(optionalAutoOrRange("18446744073709551615", SHMMAX_BOUNDS), true);
    assert.equal(optionalAutoOrRange("18446744073709551616", SHMMAX_BOUNDS), false);
    assert.equal(optionalAutoOrRange("8589934591", SHMMAX_BOUNDS), false);
  });

  it("http-client source-address and source-interface exclude each other", () => {
    assert.equal(systemOptionProblem({ httpSourceAddress: "192.0.2.1", httpSourceInterface: "eth0" }), "httpSourceExclusive");
    assert.equal(systemOptionProblem({ httpSourceAddress: "", httpSourceInterface: "eth0" }), null);
    assert.equal(systemOptionProblem({ httpSourceAddress: "192.0.2.1", httpSourceInterface: "" }), null);
  });

  it("a proxy needs its url and port once any leaf is set; username and password go together (the mask counts)", () => {
    const empty = { url: "", port: "", username: "", password: "" };
    assert.equal(proxyProblem(empty), null);
    assert.equal(proxyProblem({ ...empty, url: "http://proxy" }), "urlPortRequired");
    assert.equal(proxyProblem({ ...empty, port: "3128" }), "urlPortRequired");
    assert.equal(proxyProblem({ ...empty, username: "u", password: "p" }), "urlPortRequired");
    assert.equal(proxyProblem({ ...empty, username: "u", password: SECRET_MASK }), "urlPortRequired");
    const reachable = { ...empty, url: "http://proxy", port: "3128" };
    assert.equal(proxyProblem(reachable), null);
    assert.equal(proxyProblem({ ...reachable, username: "u" }), "credentialsTogether");
    assert.equal(proxyProblem({ ...reachable, password: "p" }), "credentialsTogether");
    assert.equal(proxyProblem({ ...reachable, username: "u", password: SECRET_MASK }), null);
    assert.equal(proxyProblem({ ...reachable, username: "", password: SECRET_MASK }), "credentialsTogether");
  });

  it("an LCD device needs a model, and every model but sdec needs a device", () => {
    assert.equal(lcdProblem({ model: "", device: "ttyS1" }), "modelRequired");
    assert.equal(lcdProblem({ model: "cfa-533", device: "" }), "deviceRequired");
    assert.equal(lcdProblem({ model: "hd44780", device: "" }), "deviceRequired");
    assert.equal(lcdProblem({ model: "sdec", device: "" }), null);
    assert.equal(lcdProblem({ model: "cfa-533", device: "ttyS1" }), null);
    assert.equal(lcdProblem({ model: "", device: "" }), null);
  });
});
