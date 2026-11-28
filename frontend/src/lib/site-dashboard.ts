/**
 * Site dashboard: pure helpers over the per-router state that
 * useSiteDashboard builds from GET /vyos/sites/{id}/dashboard/stream.
 */

import type { DiskPartition, SystemInfoData, SystemMemoryData, VrrpStatusData } from "@/hooks/useDashboardSSE";

export type RouterStatus = "connecting" | "online" | "unreachable" | "inactive";

export interface InterfaceTotals {
  interfaces: number;
  rx_bytes: number;
  tx_bytes: number;
  rx_packets: number;
  tx_packets: number;
  rx_errors: number;
  tx_errors: number;
  rx_dropped: number;
  tx_dropped: number;
}

export interface SiteRouter {
  instance_id: string;
  name: string;
  host: string;
  port: number;
  vyos_version: string | null;
  is_active: boolean;
  /** Event types this viewer may receive for the router. */
  events: string[];
  status: RouterStatus;
  system?: SystemInfoData;
  totals?: InterfaceTotals;
  totalsAt?: number;
  /** Bits per second over the last two samples; null after a counter reset. */
  rxBps?: number | null;
  txBps?: number | null;
  /** Error or drop counters went up between the last two samples. */
  errorsRising?: boolean;
  vrrp?: VrrpStatusData;
}

const UNITS: Record<string, number> = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };

/** "2.78 GB" -> bytes. The backend formats memory as strings. */
export function parseSize(s: string | null | undefined): number {
  const m = (s ?? "").match(/([\d.]+)\s*(TB|GB|MB|KB|B)/i);
  return m ? parseFloat(m[1]) * UNITS[m[2].toUpperCase()] : 0;
}

export function memoryPercent(mem: SystemMemoryData | undefined): number | null {
  const total = parseSize(mem?.total);
  return total > 0 ? (parseSize(mem?.used) / total) * 100 : null;
}

/** Fullest real filesystem, as a percentage. */
export function diskPercent(disk: DiskPartition[] | undefined): number | null {
  const pcts = (disk ?? [])
    .filter((p) => !!p.filesystem)
    .map((p) => parseFloat(p.use_percent))
    .filter((n) => !Number.isNaN(n));
  return pcts.length ? Math.max(...pcts) : null;
}

const errorCount = (t: InterfaceTotals) => t.rx_errors + t.tx_errors + t.rx_dropped + t.tx_dropped;

/** Fold a new totals sample into a router: rates and the rising-errors flag. */
export function withTotals(router: SiteRouter, totals: InterfaceTotals, at: number): SiteRouter {
  const prev = router.totals;
  const dt = prev && router.totalsAt != null ? (at - router.totalsAt) / 1000 : 0;
  if (!prev || dt <= 0) {
    return { ...router, totals, totalsAt: at, rxBps: null, txBps: null, errorsRising: false };
  }
  const rate = (now: number, before: number) => (now >= before ? ((now - before) * 8) / dt : null);
  return {
    ...router,
    totals,
    totalsAt: at,
    rxBps: rate(totals.rx_bytes, prev.rx_bytes),
    txBps: rate(totals.tx_bytes, prev.tx_bytes),
    errorsRising: errorCount(totals) > errorCount(prev),
  };
}

export function formatBps(bps: number | null | undefined): string {
  if (bps == null) return "—";
  const units = ["bps", "Kbps", "Mbps", "Gbps", "Tbps"];
  let v = bps;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i += 1;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export interface VrrpGroupRow {
  key: string;
  name: string;
  vrid: number | null;
  members: { instance_id: string; router: string; interface: string | null; state: string | null; priority: number | null }[];
  masters: number;
  /** Exactly one MASTER and nobody in FAULT. */
  healthy: boolean;
}

/** One row per VRRP group across the site, so split-brain and no-master show up. */
export function vrrpGroups(routers: SiteRouter[]): VrrpGroupRow[] {
  const rows = new Map<string, VrrpGroupRow>();
  for (const r of routers) {
    if (r.status !== "online") continue;
    for (const g of r.vrrp?.groups ?? []) {
      const key = `${g.name}/${g.vrid ?? ""}`;
      const row = rows.get(key) ?? { key, name: g.name, vrid: g.vrid, members: [], masters: 0, healthy: false };
      row.members.push({ instance_id: r.instance_id, router: r.name, interface: g.interface, state: g.state, priority: g.priority });
      rows.set(key, row);
    }
  }
  return [...rows.values()]
    .map((row) => {
      const masters = row.members.filter((m) => m.state?.toUpperCase() === "MASTER").length;
      const fault = row.members.some((m) => m.state?.toUpperCase() === "FAULT");
      return { ...row, masters, healthy: masters === 1 && !fault };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface Worst {
  router: string;
  pct: number;
}

function worst(routers: SiteRouter[], pick: (r: SiteRouter) => number | null | undefined): Worst | null {
  let best: Worst | null = null;
  for (const r of routers) {
    const pct = pick(r);
    if (pct != null && (!best || pct > best.pct)) best = { router: r.name, pct };
  }
  return best;
}

export interface SiteSummary {
  total: number;
  online: number;
  unreachable: number;
  rxBps: number;
  txBps: number;
  load: Worst | null;
  memory: Worst | null;
  disk: Worst | null;
  routersWithRisingErrors: number;
  vrrpGroups: number;
  vrrpIssues: number;
}

export function siteSummary(routers: SiteRouter[]): SiteSummary {
  const online = routers.filter((r) => r.status === "online");
  const groups = vrrpGroups(routers);
  return {
    total: routers.length,
    online: online.length,
    unreachable: routers.filter((r) => r.status === "unreachable").length,
    rxBps: online.reduce((s, r) => s + (r.rxBps ?? 0), 0),
    txBps: online.reduce((s, r) => s + (r.txBps ?? 0), 0),
    load: worst(online, (r) => r.system?.load?.load_1min),
    memory: worst(online, (r) => memoryPercent(r.system?.memory)),
    disk: worst(online, (r) => diskPercent(r.system?.disk)),
    routersWithRisingErrors: online.filter((r) => r.errorsRising).length,
    vrrpGroups: groups.length,
    vrrpIssues: groups.filter((g) => !g.healthy).length,
  };
}
