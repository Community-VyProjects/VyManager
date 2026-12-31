/**
 * The state behind a site's overview, built from the events of
 * `GET /vyos/sites/{id}/overview/stream`, and what the page says about it.
 */

/** `connecting` until the first answer; `no-data` replies, but not with live data. */
export type RouterState = "connecting" | "online" | "no-answer" | "no-data" | "inactive";

export interface RouterSystem {
  version: string | null;
  uptime: string | null;
  /** Percent; load above 100 is more work than the cores can do. */
  cpu: number | null;
  memory: number | null;
  disk: number | null;
}

export interface VrrpGroup {
  name: string;
  vrid: number | null;
  state: string | null;
  addresses: string[];
}

/** Bits per second at one time (seconds). */
export interface RatePoint {
  at: number;
  rx: number;
  tx: number;
}

interface Counter {
  name: string;
  rx_bytes: number;
  tx_bytes: number;
}

export interface SiteRouter {
  id: string;
  name: string;
  host: string;
  port: number;
  /** The kinds of data this user may see of the router. */
  shows: string[];
  state: RouterState;
  /** The server's clock, in seconds. */
  lastAnswer: number | null;
  system: RouterSystem | null;
  vrrp: VrrpGroup[] | null;
  /** Leaves by the default route. */
  defaultInterface: string | null;
  counters: { at: number; interfaces: Counter[] } | null;
  rates: Record<string, RatePoint[]>;
  settled: Partial<Record<SettledKind, Settled>>;
}

export interface SiteOverviewState {
  routers: SiteRouter[];
  /** Seconds to add to this browser's clock to get the server's. */
  clockOffset: number;
}

export type OverviewEvent =
  | {
      type: "site";
      data: {
        now: number;
        instances: { instance_id: string; name: string; host: string; port: number; is_active: boolean; shows: string[] }[];
      };
      receivedAt: number;
    }
  | { type: "state"; id: string; data: { state: "online" | "no-answer" | "no-data"; last_answer: number | null } }
  | { type: "system"; id: string; data: RouterSystem }
  | { type: "interfaces"; id: string; data: { at: number; default: string | null; interfaces: Counter[] } }
  | { type: "vrrp"; id: string; data: { groups: VrrpGroup[] } };

/** The graph shows this much. */
export const WINDOW_SECONDS = 120;

// ---------------------------------------------------------------------------
// Problems
// ---------------------------------------------------------------------------

export type Level = "warn" | "bad";
export const PROBLEM_KINDS = ["down", "vrrp", "disk", "memory", "cpu", "noData"] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number];

export type VrrpProblem =
  | { reason: "masters"; group: string }
  | { reason: "noMaster"; group: string }
  | { reason: "fault"; group: string }
  | { reason: "noBackup"; group: string; missing: string };

export type Problem =
  | { kind: "down" | "noData"; level: Level }
  | { kind: "disk" | "memory" | "cpu"; level: Level; percent: number }
  | { kind: "vrrp"; level: Level; vrrp: VrrpProblem };

const LIMITS: Record<"cpu" | "memory" | "disk", { warn: number; bad: number }> = {
  cpu: { warn: 70, bad: 90 },
  memory: { warn: 80, bad: 92 },
  disk: { warn: 80, bad: 90 },
};

export function percentLevel(kind: "cpu" | "memory" | "disk", percent: number | null): Level | null {
  if (percent === null) return null;
  const limits = LIMITS[kind];
  return percent >= limits.bad ? "bad" : percent >= limits.warn ? "warn" : null;
}

/**
 * A finding that comes and goes is shown, or dropped, only once it has lasted this long, so a
 * short spike does not move rows about. The first reading of a router counts at once.
 */
export const HOLD_SECONDS = 20;
/**
 * Longer for VRRP: each router's state is read every 30 seconds, so after a failover the old state
 * of one and the new state of the other look like two masters until both are read again.
 */
export const VRRP_HOLD_SECONDS = 45;

type SettledKind = "cpu" | "memory" | "disk" | "vrrp";
type Finding = Level | VrrpProblem | null;

export interface Settled {
  shown: Finding;
  next?: { finding: Finding; since: number };
}

const same = (a: Finding, b: Finding) => JSON.stringify(a) === JSON.stringify(b);

export function settle(before: Settled | undefined, finding: Finding, now: number, hold = HOLD_SECONDS): Settled {
  if (!before) return { shown: finding };
  if (same(before.shown, finding)) return before.next ? { shown: before.shown } : before;
  const since = before.next && same(before.next.finding, finding) ? before.next.since : now;
  return now - since >= hold ? { shown: finding } : { shown: before.shown, next: { finding, since } };
}

const VRRP_ORDER: VrrpProblem["reason"][] = ["masters", "noMaster", "fault", "noBackup"];

/**
 * What is wrong with VRRP on each router, or null while a router that could tell has not yet.
 *
 * The same group on two routers has the same id and virtual addresses; its name is each router's
 * own. A group without known addresses is not compared with any other. A lone backup is no finding:
 * its master may be a router that is not in this site.
 */
export function vrrpProblems(routers: SiteRouter[]): Map<string, VrrpProblem | null> | null {
  const asked = routers.filter((r) => r.state !== "inactive" && r.shows.includes("vrrp"));
  if (asked.some((r) => (r.state === "online" || r.state === "connecting") && r.vrrp === null)) return null;

  const groups = new Map<string, { router: SiteRouter; group: VrrpGroup }[]>();
  for (const router of asked) {
    for (const group of router.vrrp ?? []) {
      const key = group.addresses.length > 0 ? `${group.vrid} ${group.addresses.join(" ")}` : `${router.id} ${group.name}`;
      groups.set(key, [...(groups.get(key) ?? []), { router, group }]);
    }
  }

  const found = new Map<string, VrrpProblem | null>(asked.map((r) => [r.id, null]));
  const report = (id: string, problem: VrrpProblem) => {
    const known = found.get(id);
    if (!known || VRRP_ORDER.indexOf(problem.reason) < VRRP_ORDER.indexOf(known.reason)) found.set(id, problem);
  };
  for (const members of groups.values()) {
    const live = members.filter((m) => m.router.state === "online");
    const lost = members.filter((m) => m.router.state !== "online");
    const masters = live.filter((m) => m.group.state === "MASTER");
    for (const { router, group } of live) {
      if (group.state === "FAULT") report(router.id, { reason: "fault", group: group.name });
      if (masters.length > 1 && group.state === "MASTER") report(router.id, { reason: "masters", group: group.name });
      if (masters.length === 0 && live.length > 1 && lost.length === 0) report(router.id, { reason: "noMaster", group: group.name });
      if (live.length === 1 && lost.length > 0) {
        report(router.id, { reason: "noBackup", group: group.name, missing: lost.map((m) => m.router.name).join(", ") });
      }
    }
  }
  return found;
}

const LEVEL_ORDER: Level[] = ["bad", "warn"];

/** The router's settled problems, worst first. */
export function problemsOf(router: SiteRouter): Problem[] {
  if (router.state === "inactive") return [];
  if (router.state === "no-answer") return [{ kind: "down", level: "bad" }];
  if (router.state === "no-data") return [{ kind: "noData", level: "warn" }];
  const problems: Problem[] = [];
  const vrrp = router.settled.vrrp?.shown;
  if (vrrp && typeof vrrp === "object") problems.push({ kind: "vrrp", level: vrrp.reason === "noBackup" ? "warn" : "bad", vrrp });
  for (const kind of ["disk", "memory", "cpu"] as const) {
    const level = router.settled[kind]?.shown;
    const percent = router.system?.[kind] ?? null;
    if ((level === "warn" || level === "bad") && percent !== null) problems.push({ kind, level, percent });
  }
  // Stable: within a level the order above holds.
  return problems.sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level));
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** The rate of every interface since the counters before; none for one that is new or was reset. */
function withRates(router: SiteRouter, at: number, interfaces: Counter[]): Record<string, RatePoint[]> {
  const before = router.counters;
  const rates: Record<string, RatePoint[]> = {};
  for (const now of interfaces) {
    const kept = (router.rates[now.name] ?? []).filter((point) => point.at >= at - WINDOW_SECONDS);
    const last = before?.interfaces.find((i) => i.name === now.name);
    const seconds = before ? at - before.at : 0;
    if (last && seconds > 0 && now.rx_bytes >= last.rx_bytes && now.tx_bytes >= last.tx_bytes) {
      kept.push({
        at,
        rx: ((now.rx_bytes - last.rx_bytes) * 8) / seconds,
        tx: ((now.tx_bytes - last.tx_bytes) * 8) / seconds,
      });
    }
    rates[now.name] = kept;
  }
  return rates;
}

function settleVrrp(routers: SiteRouter[], now: number): SiteRouter[] {
  const found = vrrpProblems(routers);
  if (found === null) return routers;
  return routers.map((router) => {
    const finding = found.get(router.id);
    if (finding === undefined || router.state !== "online") return router;
    const vrrp = settle(router.settled.vrrp, finding, now, VRRP_HOLD_SECONDS);
    return vrrp === router.settled.vrrp ? router : { ...router, settled: { ...router.settled, vrrp } };
  });
}

/** `now` is this browser's clock, in seconds. */
export function overviewAfter(state: SiteOverviewState | null, event: OverviewEvent, now: number): SiteOverviewState | null {
  if (event.type === "site") {
    // The stream opened again: what was known of a router stays until it is heard of anew.
    const known = new Map(state?.routers.map((r) => [r.id, r]));
    return {
      clockOffset: event.data.now - event.receivedAt,
      routers: event.data.instances.map((one) => {
        const before = known.get(one.instance_id);
        const state: RouterState = !one.is_active ? "inactive" : !before || before.state === "inactive" ? "connecting" : before.state;
        return {
          lastAnswer: null, system: null, vrrp: null, defaultInterface: null, counters: null, rates: {}, settled: {},
          ...before,
          id: one.instance_id, name: one.name, host: one.host, port: one.port, shows: one.shows, state,
        };
      }),
    };
  }
  if (!state) return state;
  const change = (router: SiteRouter): SiteRouter => {
    switch (event.type) {
      case "state":
        return { ...router, state: event.data.state, lastAnswer: event.data.last_answer };
      case "system": {
        const settled = { ...router.settled };
        for (const kind of ["cpu", "memory", "disk"] as const) {
          // Not read this time: nothing new is known.
          if (event.data[kind] !== null) settled[kind] = settle(settled[kind], percentLevel(kind, event.data[kind]), now);
        }
        return { ...router, system: event.data, settled };
      }
      case "interfaces":
        return {
          ...router,
          defaultInterface: event.data.default,
          counters: { at: event.data.at, interfaces: event.data.interfaces },
          rates: withRates(router, event.data.at, event.data.interfaces),
        };
      case "vrrp":
        return { ...router, vrrp: event.data.groups };
    }
  };
  const routers = state.routers.map((router) => (router.id === event.id ? change(router) : router));
  // Counters say nothing about VRRP, but they come often enough to end a hold.
  return { ...state, routers: settleVrrp(routers, now) };
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

/** Up to this many routers are always listed; above it, the healthy ones are folded while others are not. */
export const FOLD_ABOVE = 10;

export interface OverviewRow {
  router: SiteRouter;
  problems: Problem[];
}

export interface ProblemCount {
  kind: ProblemKind;
  level: Level;
  count: number;
}

export interface OverviewView {
  online: number;
  /** Active routers. */
  total: number;
  /** The problems there are, one entry per kind. */
  counts: ProblemCount[];
  /** The kind the list is limited to; null when it is not, or when nothing has that problem any more. */
  filter: ProblemKind | null;
  rows: OverviewRow[];
  /** Healthy and inactive routers behind the fold; empty when nothing is folded. */
  folded: OverviewRow[];
}

function rank({ router, problems }: OverviewRow): number {
  if (router.state === "inactive") return 4;
  if (problems.length === 0) return 3;
  if (problems[0].kind === "down") return 0;
  return problems[0].level === "bad" ? 1 : 2;
}

export function overviewView(routers: SiteRouter[], wanted: ProblemKind | null): OverviewView {
  const all = routers
    .map((router) => ({ router, problems: problemsOf(router) }))
    .sort((a, b) => rank(a) - rank(b) || a.router.name.localeCompare(b.router.name, undefined, { numeric: true }));
  const counts = PROBLEM_KINDS.flatMap((kind): ProblemCount[] => {
    const levels = all.flatMap((row) => row.problems.filter((p) => p.kind === kind).map((p) => p.level));
    return levels.length > 0 ? [{ kind, level: levels.includes("bad") ? "bad" : "warn", count: levels.length }] : [];
  });
  const filter = counts.some((c) => c.kind === wanted) ? wanted : null;
  const active = routers.filter((r) => r.state !== "inactive");
  const troubled = all.filter((row) => row.problems.length > 0);
  const fold = filter === null && all.length > FOLD_ABOVE && troubled.length > 0;
  return {
    online: active.filter((r) => r.state === "online").length,
    total: active.length,
    counts,
    filter,
    rows: filter ? all.filter((row) => row.problems.some((p) => p.kind === filter)) : fold ? troubled : all,
    folded: fold ? all.filter((row) => row.problems.length === 0) : [],
  };
}

/** The problem a row names: the one the list is filtered on, else the worst. */
export function namedProblem(problems: Problem[], filter: ProblemKind | null): Problem | null {
  return problems.find((p) => p.kind === filter) ?? problems[0] ?? null;
}

/** Whole minutes since the router last answered, by the server's clock; null when it never did, or less than a minute ago. */
export function minutesSilent(router: SiteRouter, serverNow: number): number | null {
  if (router.lastAnswer === null) return null;
  const minutes = Math.floor((serverNow - router.lastAnswer) / 60);
  return minutes >= 1 ? minutes : null;
}

/** The interface whose traffic a row shows: the one picked while the router has it, else the default route's. */
export function shownInterface(router: SiteRouter, picked: string | null): string | null {
  const names = router.counters?.interfaces.map((i) => i.name) ?? [];
  if (picked !== null && names.includes(picked)) return picked;
  return router.defaultInterface !== null && names.includes(router.defaultInterface) ? router.defaultInterface : null;
}

/** The two largest units of an uptime such as "1w 1d 56m 10s". */
export function shortUptime(uptime: string | null): string | null {
  return uptime?.split(" ").slice(0, 2).join(" ") || null;
}

/** The two lines of a traffic graph as SVG points in a `width` by `height` box, on one scale; null without a line to draw. */
export function sparkline(points: RatePoint[], width: number, height: number): { rx: string; tx: string } | null {
  if (points.length < 2) return null;
  const end = points[points.length - 1].at;
  // A quiet link stays near the bottom instead of being blown up to full height.
  const top = Math.max(10_000, ...points.flatMap((p) => [p.rx, p.tx])) * 1.05;
  const line = (pick: (p: RatePoint) => number) =>
    points
      .map((p) => `${(width * (1 - (end - p.at) / WINDOW_SECONDS)).toFixed(1)},${(height * (1 - pick(p) / top)).toFixed(1)}`)
      .join(" ");
  return { rx: line((p) => p.rx), tx: line((p) => p.tx) };
}
