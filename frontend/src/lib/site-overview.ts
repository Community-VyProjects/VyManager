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

type DataKind = "system" | "interfaces" | "vrrp";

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
  /** Null until it is told, as are `vrrp` and `counters`; those two also while they cannot be read. */
  system: RouterSystem | null;
  vrrp: VrrpGroup[] | null;
  /** The groups it last told of: where it belongs while it does not answer. */
  knownVrrp: VrrpGroup[] | null;
  /** Of each kind of data that arrived, whether all of it was read. */
  read: Partial<Record<DataKind, boolean>>;
  /** Leaves by the default route. */
  defaultInterface: string | null;
  counters: { at: number; interfaces: Counter[] } | null;
  rates: Record<string, RatePoint[]>;
  settled: SettledFindings;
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
  | { type: "interfaces"; id: string; data: { at: number; default: string | null; interfaces: Counter[] | null } }
  | { type: "vrrp"; id: string; data: { groups: VrrpGroup[] | null } };

/** The graph shows this much. */
export const WINDOW_SECONDS = 120;

// ---------------------------------------------------------------------------
// Problems
// ---------------------------------------------------------------------------

export type Level = "warn" | "bad";
export const PROBLEM_KINDS = ["down", "vrrp", "disk", "memory", "cpu", "noData", "unread"] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number];

export type VrrpProblem =
  | { reason: "masters"; group: string }
  | { reason: "noMaster"; group: string }
  | { reason: "fault"; group: string }
  | { reason: "stopped"; group: string }
  /** The one router left is the master, or a backup that cannot tell who is. */
  | { reason: "noBackup" | "masterUnknown"; group: string; missing: string };

export type Problem =
  | { kind: "down" | "noData"; level: Level }
  /** Online, but some of what the row shows cannot be read. */
  | { kind: "unread"; level: Level }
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
 * A problem is shown once something has been wrong for this long, and becomes milder or goes once it
 * has been milder for this long, so a short spike does not move rows about. One that gets worse shows at once.
 * So does the first reading of a router.
 */
export const HOLD_SECONDS = 20;
/**
 * Longer for VRRP: each router's state is read every 30 seconds, so after a failover the old state
 * of one and the new state of the other look like two masters until both are read again.
 */
export const VRRP_HOLD_SECONDS = 45;

type Percent = Extract<Problem, { percent: number }>;
type VrrpFinding = Extract<Problem, { kind: "vrrp" }>;
interface SettledFindings {
  cpu?: Settled<Percent>;
  memory?: Settled<Percent>;
  disk?: Settled<Percent>;
  vrrp?: Settled<VrrpFinding>;
  unread?: Settled<Problem>;
}

export interface Settled<P extends { level: Level }> {
  shown: P | null;
  /** Since when the findings differ from what is shown. */
  since?: number;
  /** VRRP only: the finding that waits, and since when it is this one. */
  waiting?: { key: string; since: number };
}

const severity = (finding: { level: Level } | null) => (finding === null ? 0 : finding.level === "warn" ? 1 : 2);

export function settle<P extends { level: Level }>(before: Settled<P> | undefined, finding: P | null, now: number): Settled<P> {
  if (!before) return { shown: finding };
  const holds = before.shown === null ? finding === null : severity(finding) >= severity(before.shown);
  if (holds) return { shown: finding };
  const since = before.since ?? now;
  return now - since >= HOLD_SECONDS ? { shown: finding } : { shown: before.shown, since };
}

const vrrpKey = (vrrp: VrrpProblem | null) => (vrrp ? `${vrrp.reason} ${vrrp.group}` : "");

/**
 * Each other finding waits anew, worse or not: what is seen while two routers are read at different
 * times passes through several. One that keeps changing is shown in the end all the same.
 */
export function settleVrrp(before: Settled<VrrpFinding> | undefined, vrrp: VrrpProblem | null, now: number): Settled<VrrpFinding> {
  const finding: VrrpFinding | null =
    vrrp && { kind: "vrrp", level: vrrp.reason === "noBackup" || vrrp.reason === "masterUnknown" ? "warn" : "bad", vrrp };
  const key = vrrpKey(vrrp);
  if (!before || key === vrrpKey(before.shown?.vrrp ?? null)) return { shown: finding };
  const since = before.since ?? now;
  const waiting = before.waiting?.key === key ? before.waiting : { key, since: now };
  const lasted = now - waiting.since >= VRRP_HOLD_SECONDS || now - since >= 3 * VRRP_HOLD_SECONDS;
  return lasted ? { shown: finding } : { shown: before.shown, since, waiting };
}

const VRRP_ORDER: VrrpProblem["reason"][] = ["masters", "noMaster", "fault", "stopped", "noBackup", "masterUnknown"];

/**
 * What is wrong with VRRP on each router whose groups are read, or null while a router has yet to tell.
 *
 * The same group on two routers has the same virtual addresses; its name is each router's own. A
 * group without known addresses is not compared with any other. That nobody is master is said only
 * when every router that could be it was read: a lone backup, or one beside a router whose groups
 * cannot be read, is no finding.
 */
export function vrrpProblems(routers: SiteRouter[]): Map<string, VrrpProblem | null> | null {
  const asked = routers.filter((r) => r.state !== "inactive" && r.shows.includes("vrrp"));
  if (asked.some((r) => r.state === "connecting" || (r.state === "online" && r.read.vrrp === undefined))) return null;

  const isRead = (router: SiteRouter) => router.state === "online" && router.vrrp !== null;
  // These may be in any group: they never said, or it is not asked or not shown to this user.
  const anywhere = routers.filter((r) => !asked.includes(r) || (!isRead(r) && r.knownVrrp === null));
  const mayBeMaster = anywhere.length > 0;
  const mayBeBackup = anywhere.some((r) => asked.includes(r) && r.state !== "no-answer");
  const groups = new Map<string, { router: SiteRouter; group: VrrpGroup }[]>();
  for (const router of asked) {
    for (const group of (isRead(router) ? router.vrrp : router.knownVrrp) ?? []) {
      const key = group.addresses.length > 0 ? group.addresses.join(" ") : `${router.id} ${group.name}`;
      groups.set(key, [...(groups.get(key) ?? []), { router, group }]);
    }
  }

  const found = new Map<string, VrrpProblem | null>(asked.filter(isRead).map((r) => [r.id, null]));
  const report = (id: string, problem: VrrpProblem) => {
    const known = found.get(id);
    if (!known || VRRP_ORDER.indexOf(problem.reason) < VRRP_ORDER.indexOf(known.reason)) found.set(id, problem);
  };
  // Two groups may hold the same addresses under another id: they do not share a master.
  const sameId = (a: VrrpGroup, b: VrrpGroup) => a.vrid === null || b.vrid === null || a.vrid === b.vrid;
  for (const all of groups.values()) {
    for (const { router, group } of all.filter((m) => isRead(m.router))) {
      const members = all.filter((m) => sameId(m.group, group));
      const live = members.filter((m) => isRead(m.router));
      const lost = members.filter((m) => m.router.state === "no-answer");
      const unsure = live.length + lost.length < members.length;
      const masters = live.filter((m) => m.group.state === "MASTER").length;
      const name = { group: group.name };
      if (group.state === null) report(router.id, { reason: "stopped", ...name });
      else if (group.state === "FAULT") report(router.id, { reason: "fault", ...name });
      else if (group.state === "MASTER" && masters > 1) report(router.id, { reason: "masters", ...name });
      else if (masters === 0 && live.length > 1 && lost.length === 0 && !unsure && !mayBeMaster) report(router.id, { reason: "noMaster", ...name });
      if (live.length === 1 && lost.length > 0 && !unsure && !mayBeBackup) {
        const missing = lost.map((m) => m.router.name).join(", ");
        report(router.id, { reason: group.state === "MASTER" ? "noBackup" : "masterUnknown", ...name, missing });
      }
    }
  }
  return found;
}

/** `waiting` until each kind of data the user may see has arrived; `partly` when some of it could not be read. */
export function readingOf(router: SiteRouter): "waiting" | "partly" | "all" {
  const read = router.shows.map((kind) => router.read[kind as DataKind]);
  return read.includes(false) ? "partly" : read.includes(undefined) ? "waiting" : "all";
}

/** The router's settled problems, worst first. */
export function problemsOf(router: SiteRouter): Problem[] {
  if (router.state === "inactive") return [];
  if (router.state === "no-answer") return [{ kind: "down", level: "bad" }];
  if (router.state === "no-data") return [{ kind: "noData", level: "warn" }];
  const { vrrp, disk, memory, cpu, unread } = router.settled;
  return [vrrp, disk, memory, cpu, unread]
    .flatMap((settled): Problem[] => (settled?.shown ? [settled.shown] : []))
    // Stable: within a level the order above holds.
    .sort((a, b) => severity(b) - severity(a));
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

function settleSite(routers: SiteRouter[], now: number): SiteRouter[] {
  const found = vrrpProblems(routers);
  if (found === null) return routers;
  return routers.map((router) => {
    const finding = found.get(router.id);
    if (finding === undefined) return router;
    return { ...router, settled: { ...router.settled, vrrp: settleVrrp(router.settled.vrrp, finding, now) } };
  });
}

/**
 * For a router that is not online: what it was before says nothing about after. Its first VRRP state
 * then waits like any other, as its partner's may still be the one from before.
 */
const AFTER_OUTAGE = { vrrp: { shown: null } };

/** Nothing told yet. What was measured before stays in the graph. */
const UNTOLD = { system: null, vrrp: null, counters: null, read: {}, settled: {} };

/** `now` is this browser's clock, in seconds. */
export function overviewAfter(state: SiteOverviewState | null, event: OverviewEvent, now: number): SiteOverviewState | null {
  if (event.type === "site") {
    // The stream opened again and tells everything anew.
    const known = new Map(state?.routers.map((r) => [r.id, r]));
    return {
      clockOffset: event.data.now - event.receivedAt,
      routers: event.data.instances.map((one) => {
        const before = known.get(one.instance_id);
        const state: RouterState = !one.is_active ? "inactive" : !before || before.state === "inactive" ? "connecting" : before.state;
        return {
          lastAnswer: null, knownVrrp: null, defaultInterface: null, rates: {},
          ...before,
          ...UNTOLD,
          settled: state === "no-answer" || state === "no-data" ? AFTER_OUTAGE : {},
          id: one.instance_id, name: one.name, host: one.host, port: one.port, shows: one.shows, state,
        };
      }),
    };
  }
  if (!state) return state;
  const change = (router: SiteRouter): SiteRouter => {
    switch (event.type) {
      case "state": {
        const next = { ...router, state: event.data.state, lastAnswer: event.data.last_answer };
        return next.state === "online" ? next : { ...next, ...UNTOLD, settled: AFTER_OUTAGE };
      }
      case "system": {
        const settled = { ...router.settled };
        for (const kind of ["cpu", "memory", "disk"] as const) {
          const percent = event.data[kind];
          if (percent === null) continue; // not read: nothing new is known
          const level = percentLevel(kind, percent);
          settled[kind] = settle(settled[kind], level && { kind, level, percent }, now);
        }
        const all = event.data.cpu !== null && event.data.memory !== null && event.data.disk !== null;
        return { ...router, system: event.data, read: { ...router.read, system: all }, settled };
      }
      case "interfaces": {
        const { at, interfaces } = event.data;
        const read = { ...router.read, interfaces: interfaces !== null };
        if (interfaces === null) return { ...router, read, counters: null };
        return {
          ...router, read,
          defaultInterface: event.data.default,
          counters: { at, interfaces },
          rates: withRates(router, at, interfaces),
        };
      }
      case "vrrp": {
        const { groups } = event.data;
        return { ...router, vrrp: groups, knownVrrp: groups ?? router.knownVrrp, read: { ...router.read, vrrp: groups !== null } };
      }
    }
  };
  const settleUnread = (router: SiteRouter): SiteRouter => {
    const reading = readingOf(router);
    if (router.state !== "online" || reading === "waiting") return router;
    const finding: Problem | null = reading === "partly" ? { kind: "unread", level: "warn" } : null;
    return { ...router, settled: { ...router.settled, unread: settle(router.settled.unread, finding, now) } };
  };
  const routers = state.routers.map((router) => (router.id === event.id ? settleUnread(change(router)) : router));
  // Counters say nothing about VRRP, but they come often enough to end a hold.
  return { ...state, routers: settleSite(routers, now) };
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

/** The rate of the latest counters; null when they gave none. */
export function latestRate(router: SiteRouter, name: string | null): RatePoint | null {
  const point = name === null ? undefined : router.rates[name]?.at(-1);
  return point && point.at === router.counters?.at ? point : null;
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
