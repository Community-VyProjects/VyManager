import assert from "node:assert/strict";
import { test } from "node:test";

import {
  diskPercent,
  formatBps,
  memoryPercent,
  parseSize,
  siteSummary,
  vrrpGroups,
  withTotals,
  type InterfaceTotals,
  type SiteRouter,
} from "./site-dashboard";

const totals = (over: Partial<InterfaceTotals> = {}): InterfaceTotals => ({
  interfaces: 2, rx_bytes: 0, tx_bytes: 0, rx_packets: 0, tx_packets: 0,
  rx_errors: 0, tx_errors: 0, rx_dropped: 0, tx_dropped: 0, ...over,
});

const router = (id: string, over: Partial<SiteRouter> = {}): SiteRouter => ({
  instance_id: id, name: id, host: `${id}.example`, port: 443, vyos_version: "1.5",
  is_active: true, events: [], status: "online", ...over,
});

const vrrp = (...groups: [string, number, string][]) => ({
  total: groups.length,
  groups: groups.map(([name, vrid, state]) => ({
    name, vrid, state, interface: "eth1", priority: 100, last_transition: null,
  })),
});

test("parses the backend's formatted sizes", () => {
  assert.equal(parseSize("1 KB"), 1024);
  assert.equal(parseSize("2.5 GB"), 2.5 * 1024 ** 3);
  assert.equal(parseSize(null), 0);
  assert.equal(parseSize("n/a"), 0);
});

test("memory and disk percentages", () => {
  assert.equal(memoryPercent({ total: "8 GB", used: "2 GB", free: "6 GB" }), 25);
  assert.equal(memoryPercent({ total: null, used: null, free: null }), null);
  assert.equal(
    diskPercent([
      { filesystem: "/dev/sda3", size: "", used: "", available: "", use_percent: "9%" },
      { filesystem: "/dev/sdb1", size: "", used: "", available: "", use_percent: "71%" },
      { filesystem: "", size: "", used: "", available: "", use_percent: "99%" },
    ]),
    71,
  );
  assert.equal(diskPercent([]), null);
});

test("rates come from two samples and survive a counter reset", () => {
  let r = withTotals(router("a"), totals({ rx_bytes: 1000, tx_bytes: 0 }), 0);
  assert.equal(r.rxBps, null);
  r = withTotals(r, totals({ rx_bytes: 4000, tx_bytes: 500 }), 3000);
  assert.equal(r.rxBps, 8000); // 3000 bytes * 8 / 3 s
  assert.equal(r.txBps, (500 * 8) / 3);
  r = withTotals(r, totals({ rx_bytes: 10, tx_bytes: 600 }), 6000); // rebooted
  assert.equal(r.rxBps, null);
});

test("rising errors flag only when error or drop counters go up", () => {
  let r = withTotals(router("a"), totals({ rx_errors: 5 }), 0);
  r = withTotals(r, totals({ rx_errors: 5 }), 3000);
  assert.equal(r.errorsRising, false);
  r = withTotals(r, totals({ rx_errors: 5, tx_dropped: 1 }), 6000);
  assert.equal(r.errorsRising, true);
});

test("formats bit rates", () => {
  assert.equal(formatBps(null), "—");
  assert.equal(formatBps(950), "950 bps");
  assert.equal(formatBps(1_500_000), "1.5 Mbps");
  assert.equal(formatBps(250_000_000), "250 Mbps");
});

test("VRRP groups are joined across routers and judged by master count", () => {
  const rows = vrrpGroups([
    router("r1", { vrrp: vrrp(["LAN", 10, "MASTER"], ["WAN", 20, "MASTER"], ["DMZ", 30, "BACKUP"]) }),
    router("r2", { vrrp: vrrp(["LAN", 10, "BACKUP"], ["WAN", 20, "MASTER"], ["DMZ", 30, "FAULT"]) }),
    router("r3", { status: "unreachable", vrrp: vrrp(["LAN", 10, "MASTER"]) }),
  ]);
  const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.deepEqual(Object.keys(byName), ["DMZ", "LAN", "WAN"]);
  assert.equal(byName.LAN.healthy, true);
  assert.equal(byName.LAN.members.length, 2); // the unreachable router's stale state is ignored
  assert.equal(byName.WAN.masters, 2);
  assert.equal(byName.WAN.healthy, false); // split brain
  assert.equal(byName.DMZ.healthy, false); // no master, one in FAULT
});

test("site summary picks the worst router and counts problems", () => {
  const sys = (load: number, used: string, disk: string) => ({
    memory: { total: "10 GB", used, free: null },
    version: {},
    disk: [{ filesystem: "/dev/sda", size: "", used: "", available: "", use_percent: disk }],
    load: { uptime: null, load_1min: load, load_5min: null, load_15min: null },
  });
  const s = siteSummary([
    router("r1", { system: sys(10, "9 GB", "20%"), rxBps: 100, txBps: 50, errorsRising: true }),
    router("r2", { system: sys(80, "1 GB", "60%"), rxBps: 300, txBps: 25 }),
    router("r3", { status: "unreachable", system: sys(99, "10 GB", "99%") }),
    router("r4", { status: "inactive" }),
  ]);
  assert.equal(s.total, 4);
  assert.equal(s.online, 2);
  assert.equal(s.unreachable, 1);
  assert.equal(s.rxBps, 400);
  assert.equal(s.txBps, 75);
  assert.deepEqual(s.load, { router: "r2", pct: 80 });
  assert.deepEqual(s.memory, { router: "r1", pct: 90 });
  assert.deepEqual(s.disk, { router: "r2", pct: 60 });
  assert.equal(s.routersWithRisingErrors, 1);
});
