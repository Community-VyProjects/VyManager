import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FOLD_ABOVE,
  HOLD_SECONDS,
  VRRP_HOLD_SECONDS,
  latestRate,
  minutesSilent,
  namedProblem,
  overviewAfter,
  overviewView,
  percentLevel,
  problemsOf,
  readingOf,
  settle,
  settleVrrp,
  shortUptime,
  shownInterface,
  sparkline,
  vrrpProblems,
  type OverviewEvent,
  type SiteOverviewState,
  type Settled,
  type SiteRouter,
  type VrrpGroup,
  type VrrpProblem,
} from "./site-overview";

const ALL = ["interfaces", "system", "vrrp"];
const instance = (id: string, over = {}) => ({
  instance_id: id, name: `r${id}`, host: `10.0.0.${id}`, port: 443, is_active: true, shows: ALL, ...over,
});
const site = (...instances: ReturnType<typeof instance>[]): OverviewEvent => ({
  type: "site", data: { now: 1000, instances }, receivedAt: 990,
});
const online = (id: string): OverviewEvent => ({ type: "state", id, data: { state: "online", last_answer: 1000 } });
const lost = (id: string): OverviewEvent => ({ type: "state", id, data: { state: "no-answer", last_answer: 1000 } });
const system = (id: string, over = {}): OverviewEvent => ({
  type: "system", id, data: { version: "1.4.3", uptime: "1w 1d 5m 3s", cpu: 5, memory: 30, disk: 20, ...over },
});
const group = (state: string, over: Partial<VrrpGroup> = {}): VrrpGroup => ({
  name: "LAN", vrid: 10, state, addresses: ["10.0.0.1/24"], ...over,
});
const vrrp = (id: string, ...groups: VrrpGroup[]): OverviewEvent => ({ type: "vrrp", id, data: { groups } });
const counters = (id: string, at: number, rx: number, tx = 0, name = "eth0"): OverviewEvent => ({
  type: "interfaces", id, data: { at, default: "eth0", interfaces: [{ name, rx_bytes: rx, tx_bytes: tx }] },
});

/** Runs events, each at the browser time given before it. */
function run(...steps: (number | OverviewEvent)[]): SiteOverviewState {
  let state: SiteOverviewState | null = null;
  let now = 0;
  for (const step of steps) {
    if (typeof step === "number") now = step;
    else state = overviewAfter(state, step, now);
  }
  assert.ok(state);
  return state;
}
const only = (state: SiteOverviewState) => state.routers[0];
const kinds = (router: SiteRouter) => problemsOf(router).map((p) => p.kind);

describe("the routers of the stream", () => {
  it("start as connecting, and an inactive one as inactive", () => {
    const state = run(site(instance("1"), instance("2", { is_active: false })));
    assert.deepEqual(state.routers.map((r) => r.state), ["connecting", "inactive"]);
    assert.equal(state.clockOffset, 10);
  });

  it("start over when the stream opens again, with their state and the graph kept", () => {
    const state = run(
      site(instance("1"), instance("2")), online("1"), system("1", { disk: 95 }), counters("1", 100, 0), counters("1", 105, 100),
      site(instance("3"), instance("1", { name: "new" })),
    );
    assert.deepEqual(state.routers.map((r) => [r.id, r.name, r.state, r.system, r.rates.eth0?.length ?? 0]), [
      ["3", "r3", "connecting", null, 0],
      ["1", "new", "online", null, 1],
    ]);
    assert.deepEqual(kinds(state.routers[1]), []);
    assert.equal(readingOf(state.routers[1]), "waiting");
  });

  it("connect again when an inactive one is activated", () => {
    assert.equal(only(run(site(instance("1", { is_active: false })), site(instance("1")))).state, "connecting");
  });

  it("ignores events before the list", () => assert.equal(overviewAfter(null, online("1"), 0), null));
});

describe("a rate", () => {
  it("is the difference of two counters over the server's time", () => {
    const state = run(site(instance("1")), counters("1", 100, 1000, 0), counters("1", 105, 6000, 500));
    assert.deepEqual(only(state).rates.eth0, [{ at: 105, rx: 8000, tx: 800 }]);
  });

  it("has no point for a reset counter, a new interface or the same reading twice", () => {
    const reset = run(site(instance("1")), counters("1", 100, 1000), counters("1", 105, 10));
    assert.deepEqual(only(reset).rates.eth0, []);
    const added = run(site(instance("1")), counters("1", 100, 1000), counters("1", 105, 9e9, 0, "eth1"));
    assert.deepEqual(only(added).rates, { eth1: [] });
    const twice = run(site(instance("1")), counters("1", 100, 1000), counters("1", 100, 1000));
    assert.deepEqual(only(twice).rates.eth0, []);
  });

  it("is kept for two minutes", () => {
    const steps = Array.from({ length: 40 }, (_, i) => counters("1", 100 + i * 5, i * 1000));
    const points = only(run(site(instance("1")), ...steps)).rates.eth0;
    assert.equal(points[0].at, 100 + 39 * 5 - 120);
  });
});

describe("a limit", () => {
  it("is reached at its value", () => {
    assert.deepEqual([69, 70, 90, 150].map((p) => percentLevel("cpu", p)), [null, "warn", "bad", "bad"]);
    assert.deepEqual([79, 80, 92].map((p) => percentLevel("memory", p)), [null, "warn", "bad"]);
    assert.deepEqual([79, 80, 90].map((p) => percentLevel("disk", p)), [null, "warn", "bad"]);
    assert.equal(percentLevel("disk", null), null);
  });
});

describe("a finding", () => {
  type Found = { level: "warn" | "bad"; percent: number };
  const warn = (percent = 75): Found => ({ level: "warn", percent });
  const bad = (percent = 95): Found => ({ level: "bad", percent });
  /** What is shown after readings five seconds apart. */
  const after = (before: Settled<Found> | undefined, ...findings: (Found | null)[]) =>
    findings.reduce<Settled<Found> | undefined>((state, finding, i) => settle(state, finding, i * 5), before)!.shown;
  const readings = HOLD_SECONDS / 5;

  it("counts at once on the first reading", () => assert.deepEqual(after(undefined, bad()), bad()));

  it("appears, and goes, only once it has lasted", () => {
    assert.equal(after({ shown: null }, ...Array(readings).fill(warn())), null);
    assert.deepEqual(after({ shown: null }, ...Array(readings + 1).fill(warn())), warn());
    assert.deepEqual(after({ shown: warn() }, ...Array(readings).fill(null)), warn());
    assert.equal(after({ shown: warn() }, ...Array(readings + 1).fill(null)), null);
  });

  it("starts its wait again after a break", () => {
    assert.equal(after({ shown: null }, warn(), warn(), warn(), null, warn(), warn(), warn(), warn()), null);
  });

  it("has lasted however its level changed meanwhile", () => {
    assert.deepEqual(after({ shown: null }, warn(89), bad(), warn(89), bad(), warn(89)), warn(89));
  });

  it("gets worse at once and milder after the wait, with the reading that made it so", () => {
    assert.deepEqual(after({ shown: warn() }, bad()), bad());
    assert.deepEqual(after({ shown: bad() }, bad(97), warn(), null), bad(97));
    assert.deepEqual(after({ shown: bad() }, ...Array(readings + 1).fill(warn())), warn());
  });

  it("of a short spike never reaches the row", () => {
    const state = run(site(instance("1")), online("1"), 0, system("1"), 15, system("1", { cpu: 99 }), 30, system("1"));
    assert.deepEqual(kinds(only(state)), []);
  });

  it("is not dropped by a reading that is missing", () => {
    const state = run(site(instance("1")), online("1"), 0, system("1", { disk: 95 }), counters("1", 1, 1), vrrp("1"), 100, system("1", { disk: null }));
    assert.deepEqual(kinds(only(state)), ["disk"]);
  });
});

describe("the problems of a router", () => {
  it("are worst first", () => {
    const state = run(site(instance("1")), online("1"), system("1", { cpu: 75, memory: 95, disk: 85 }));
    assert.deepEqual(problemsOf(only(state)).map((p) => [p.kind, p.level]), [["memory", "bad"], ["disk", "warn"], ["cpu", "warn"]]);
  });

  it("are only that it does not answer, when it does not", () => {
    assert.deepEqual(kinds(only(run(site(instance("1")), online("1"), system("1", { disk: 99 }), lost("1")))), ["down"]);
    const refused: OverviewEvent = { type: "state", id: "1", data: { state: "no-data", last_answer: null } };
    assert.deepEqual(problemsOf(only(run(site(instance("1")), refused))), [{ kind: "noData", level: "warn" }]);
  });

  it("are none while it connects or is inactive", () => {
    assert.deepEqual(run(site(instance("1"), instance("2", { is_active: false }))).routers.map(kinds), [[], []]);
  });
});

describe("what cannot be read", () => {
  const told = [site(instance("1")), online("1"), 0, system("1"), counters("1", 1, 1), vrrp("1")];

  it("is not healthy: waited for, then said", () => {
    assert.equal(readingOf(only(run(...told.slice(0, 4)))), "waiting");
    assert.equal(readingOf(only(run(...told))), "all");
    const unread: OverviewEvent[] = [
      system("1", { cpu: null }),
      { type: "interfaces", id: "1", data: { at: 2, default: null, interfaces: null } },
      { type: "vrrp", id: "1", data: { groups: null } },
    ];
    for (const event of unread) assert.equal(readingOf(only(run(...told, event))), "partly", event.type);
  });

  it("becomes a problem once it has lasted", () => {
    const missing = system("1", { memory: null });
    assert.deepEqual(kinds(only(run(...told, 15, missing))), []);
    assert.deepEqual(problemsOf(only(run(...told, 15, missing, 40, missing))), [{ kind: "unread", level: "warn" }]);
  });

  it("asks only for the kinds the user may see", () => {
    assert.equal(readingOf(only(run(site(instance("1", { shows: ["system"] })), online("1"), system("1")))), "all");
  });

  it("gives no rate, and none across the gap", () => {
    const gap: OverviewEvent = { type: "interfaces", id: "1", data: { at: 110, default: "eth0", interfaces: null } };
    const before = [site(instance("1")), counters("1", 100, 0), counters("1", 105, 100)];
    assert.equal(latestRate(only(run(...before)), "eth0")?.at, 105);
    assert.equal(latestRate(only(run(...before, gap)), "eth0"), null);
    const later = only(run(...before, gap, counters("1", 115, 900)));
    assert.equal(latestRate(later, "eth0"), null);
    assert.equal(later.rates.eth0.length, 1);
    assert.equal(latestRate(later, null), null);
  });
});

describe("an outage", () => {
  it("ends what was found before it, and the waits", () => {
    const state = run(site(instance("1")), online("1"), 0, system("1"), 10, system("1", { cpu: 95 }), 15, lost("1"), 7200, online("1"));
    assert.equal(readingOf(only(state)), "waiting");
    assert.deepEqual(only(state).settled, { vrrp: { shown: null } });
  });
});

describe("VRRP across the site", () => {
  const reasons = (...steps: OverviewEvent[]) => {
    const found = vrrpProblems(run(...steps).routers);
    return found && Object.fromEntries([...found].map(([id, problem]) => [id, problem?.reason ?? null]));
  };
  const pair = [site(instance("1"), instance("2")), online("1"), online("2")];

  it("is fine with one master and one backup, whatever each router calls the group", () => {
    assert.deepEqual(reasons(...pair, vrrp("1", group("MASTER")), vrrp("2", group("BACKUP", { name: "lan-b" }))), { 1: null, 2: null });
  });

  it("finds two masters, no master and a fault", () => {
    assert.deepEqual(reasons(...pair, vrrp("1", group("MASTER")), vrrp("2", group("MASTER"))), { 1: "masters", 2: "masters" });
    assert.deepEqual(reasons(...pair, vrrp("1", group("BACKUP")), vrrp("2", group("BACKUP"))), { 1: "noMaster", 2: "noMaster" });
    assert.deepEqual(reasons(...pair, vrrp("1", group("MASTER")), vrrp("2", group("FAULT"))), { 1: null, 2: "fault" });
  });

  it("does not compare groups with other addresses or another id, or without addresses", () => {
    for (const other of [{ addresses: ["10.9.9.1/24"] }, { vrid: 11 }]) {
      assert.deepEqual(reasons(...pair, vrrp("1", group("MASTER")), vrrp("2", group("MASTER", other))), { 1: null, 2: null });
    }
    const bare = group("MASTER", { addresses: [] });
    assert.deepEqual(reasons(...pair, vrrp("1", bare), vrrp("2", bare)), { 1: null, 2: null });
  });

  it("says nothing of a lone backup: its master may be elsewhere", () => {
    assert.deepEqual(reasons(site(instance("1")), online("1"), vrrp("1", group("BACKUP"))), { 1: null });
  });

  it("warns the router that is left when its partner is lost, by what it is itself", () => {
    for (const [state, reason] of [["MASTER", "noBackup"], ["BACKUP", "masterUnknown"]]) {
      const after = run(...pair, vrrp("1", group(state)), vrrp("2", group("BACKUP")), lost("2"));
      assert.deepEqual(vrrpProblems(after.routers)?.get("1"), { reason, group: "LAN", missing: "r2" });
    }
  });

  it("does not call a partner lost that replies without live data", () => {
    const silent: OverviewEvent = { type: "state", id: "2", data: { state: "no-data", last_answer: 1 } };
    assert.deepEqual(reasons(...pair, vrrp("1", group("MASTER")), vrrp("2", group("BACKUP")), silent), { 1: null });
  });

  it("finds a configured group that does not run, though its id is unknown", () => {
    const stopped = group("", { state: null, vrid: null });
    assert.deepEqual(reasons(...pair, vrrp("1", group("MASTER")), vrrp("2", stopped)), { 1: null, 2: "stopped" });
  });

  it("waits until every router that can tell has told", () => {
    assert.equal(reasons(...pair, vrrp("1", group("BACKUP"))), null);
    assert.deepEqual(reasons(...pair, lost("2"), vrrp("1", group("BACKUP"))), { 1: null });
    const hidden = [site(instance("1"), instance("2", { shows: ["system"] })), online("1"), online("2")];
    assert.deepEqual(reasons(...hidden, vrrp("1", group("BACKUP"))), { 1: null });
  });

  it("goes on for the others when one router's groups cannot be read", () => {
    const unread: OverviewEvent = { type: "vrrp", id: "3", data: { groups: null } };
    const three = [site(instance("1"), instance("2"), instance("3")), online("1"), online("2"), online("3")];
    assert.deepEqual(reasons(...three, vrrp("1", group("MASTER")), vrrp("2", group("MASTER")), unread), { 1: "masters", 2: "masters" });
    // The unread one may be the master, unless it is known to be in another group.
    const backups = [vrrp("1", group("BACKUP")), vrrp("2", group("BACKUP"))];
    assert.deepEqual(reasons(...three, ...backups, unread), { 1: null, 2: null });
    assert.deepEqual(reasons(...three, ...backups, vrrp("3", group("MASTER")), unread), { 1: null, 2: null });
    const elsewhere = vrrp("3", group("MASTER", { addresses: ["10.9.9.1/24"] }));
    assert.deepEqual(reasons(...three, ...backups, elsewhere, unread), { 1: "noMaster", 2: "noMaster" });
  });

  it("shows a failover only if it stays wrong", () => {
    const steps = [...pair, 0, vrrp("1", group("MASTER")), vrrp("2", group("BACKUP")), 15, vrrp("2", group("MASTER"))];
    assert.deepEqual(run(...steps, 15 + 33, vrrp("1", group("BACKUP")), 100, counters("1", 1, 1)).routers.map(kinds), [[], []]);
    assert.deepEqual(run(...steps, 15 + VRRP_HOLD_SECONDS, counters("1", 1, 1)).routers.map(kinds), [["vrrp"], ["vrrp"]]);
  });

  it("raises no two masters over a failback, whatever was seen of the outage", () => {
    const master = [online("2"), system("2"), vrrp("2", group("MASTER")), 130, counters("1", 1, 1)];
    const seen = {
      "lost while watched": [...pair, vrrp("1", group("BACKUP")), vrrp("2", group("MASTER")), 10, lost("2"), 60, vrrp("1", group("MASTER")), 100],
      "lost before the page was opened": [site(instance("1"), instance("2")), online("1"), lost("2"), vrrp("1", group("MASTER")), 100],
      "lost when the stream opened again": [
        ...pair, vrrp("1", group("MASTER")), vrrp("2", group("BACKUP")), lost("2"),
        site(instance("1"), instance("2")), online("1"), vrrp("1", group("MASTER")), 100,
      ],
    };
    for (const [name, steps] of Object.entries(seen)) {
      const back = run(...steps, ...master);
      const bad = (state: SiteOverviewState) => state.routers.flatMap(problemsOf).filter((p) => p.level === "bad");
      assert.deepEqual(bad(back), [], name);
      assert.equal(bad(run(...steps, ...master, 146, counters("1", 2, 2))).length, 2, `${name}: it stays wrong`);
    }
  });

  it("does not say that nobody is master beside a router that is not asked", () => {
    const backups = [online("1"), online("2"), vrrp("1", group("BACKUP")), vrrp("2", group("BACKUP"))];
    for (const other of [{ is_active: false }, { shows: ["system"] }]) {
      assert.deepEqual(reasons(site(instance("1"), instance("2"), instance("3", other)), ...backups), { 1: null, 2: null });
    }
    // Nor beside one that is lost and never said which groups it is in, shown or not.
    for (const shows of [["system"], ALL]) {
      assert.deepEqual(reasons(site(instance("1"), instance("2"), instance("3", { shows })), ...backups, lost("3")), { 1: null, 2: null });
    }
  });

  it("waits anew when another thing is wrong, and shows one that keeps changing in the end", () => {
    const problem = (reason: "masters" | "noMaster" | "fault"): VrrpProblem => ({ reason, group: "LAN" });
    const shown = (from: VrrpProblem | null, ...steps: [number, VrrpProblem | null][]) =>
      steps.reduce((state, [at, finding]) => settleVrrp(state, finding, at), settleVrrp(undefined, from, 0)).shown?.vrrp.reason ?? null;
    assert.equal(shown(null, [10, problem("fault")], [50, problem("masters")], [60, problem("masters")]), null);
    assert.equal(shown(null, [10, problem("fault")], [50, problem("masters")], [95, problem("masters")]), "masters");
    assert.equal(shown(problem("fault"), [10, problem("masters")], [54, problem("masters")]), "fault");
    assert.equal(shown(problem("fault"), [10, problem("masters")], [55, problem("masters")]), "masters");
    const flapping = [0, 30, 60, 90, 120, 135].map((at, i): [number, VrrpProblem] => [at, problem(i % 2 ? "masters" : "noMaster")]);
    assert.equal(shown(null, ...flapping.slice(0, 5)), null);
    assert.equal(shown(null, ...flapping), "masters");
  });

  it("raises no two masters when the lost router came back while the stream was cut", () => {
    const cut = [...pair, vrrp("1", group("MASTER")), vrrp("2", group("BACKUP")), lost("2"), site(instance("1"), instance("2"))];
    const [first, second] = ["1", "2"].map((id) => [online(id), system(id), vrrp(id, group("MASTER"))]);
    for (const told of [[...first, ...second], [...second, ...first]]) {
      assert.deepEqual(run(...cut, ...told).routers.flatMap(problemsOf), []);
    }
  });

  it("warns of a lost partner beside a third router that says nothing", () => {
    const three = [site(instance("1"), instance("2"), instance("3", { shows: ["system"] })), online("1"), online("2")];
    assert.equal(reasons(...three, vrrp("1", group("MASTER")), vrrp("2", group("BACKUP")), lost("2"))?.["1"], "noBackup");
  });

  it("raises no two masters after a short outage", () => {
    const steps = [
      ...pair, vrrp("1", group("BACKUP")), vrrp("2", group("MASTER")), 10, lost("2"), 20, vrrp("1", group("MASTER")),
      48, online("2"), system("2"), vrrp("2", group("MASTER")), 60, counters("1", 1, 1),
    ];
    assert.deepEqual(run(...steps).routers.flatMap(problemsOf), []);
  });

  it("names the worst of several groups", () => {
    const wan = (state: string) => group(state, { name: "WAN", vrid: 20, addresses: ["192.0.2.1/24"] });
    const state = run(...pair, vrrp("1", group("FAULT"), wan("MASTER")), vrrp("2", group("MASTER"), wan("MASTER")));
    assert.deepEqual(vrrpProblems(state.routers)?.get("1"), { reason: "masters", group: "WAN" });
  });
});

describe("the list", () => {
  const many = (count: number, ...events: OverviewEvent[]) => {
    const ids = Array.from({ length: count }, (_, i) => `${i + 1}`);
    return run(site(...ids.map((id) => instance(id))), ...ids.flatMap((id) => [online(id), system(id)]), ...events);
  };

  it("is ordered: lost, bad, warned, healthy by name, inactive", () => {
    const state = run(
      site(instance("10"), instance("9"), instance("2"), instance("3"), instance("4"), instance("1", { is_active: false })),
      ...["10", "9", "2", "3", "4"].map(online),
      system("10"), system("9"), system("2", { disk: 85 }), system("3", { disk: 95 }), lost("4"),
    );
    const view = overviewView(state.routers, null);
    assert.deepEqual(view.rows.map((row) => row.router.id), ["4", "3", "2", "9", "10", "1"]);
    assert.deepEqual([view.online, view.total], [4, 5]);
  });

  it("counts each kind of problem at its worst level, and none that nobody has", () => {
    const state = run(site(instance("1"), instance("2")), online("1"), online("2"), system("1", { disk: 85, cpu: 75 }), system("2", { disk: 95 }));
    assert.deepEqual(overviewView(state.routers, null).counts, [
      { kind: "disk", level: "bad", count: 2 },
      { kind: "cpu", level: "warn", count: 1 },
    ]);
  });

  it("folds the healthy ones of a large site only while others are in trouble", () => {
    const trouble = lost("1");
    assert.deepEqual(overviewView(many(FOLD_ABOVE, trouble).routers, null).folded, []);
    const large = overviewView(many(FOLD_ABOVE + 1, trouble).routers, null);
    assert.deepEqual([large.rows.length, large.folded.length], [1, FOLD_ABOVE]);
    const healthy = overviewView(many(FOLD_ABOVE + 1).routers, null);
    assert.deepEqual([healthy.rows.length, healthy.folded.length], [FOLD_ABOVE + 1, 0]);
  });

  it("filters by a kind, and shows all again once nobody has it", () => {
    const state = many(FOLD_ABOVE + 1, lost("1"), lost("2"));
    const view = overviewView(state.routers, "down");
    assert.deepEqual([view.filter, view.rows.length, view.folded.length], ["down", 2, 0]);
    assert.equal(overviewView(state.routers, "disk").filter, null);
  });

  it("names the problem it is filtered on, else the worst", () => {
    const problems = problemsOf(only(run(site(instance("1")), online("1"), system("1", { disk: 95, cpu: 75 }))));
    assert.equal(namedProblem(problems, "cpu")?.kind, "cpu");
    assert.equal(namedProblem(problems, "vrrp")?.kind, "disk");
    assert.equal(namedProblem([], null), null);
  });
});

describe("a row", () => {
  it("counts the silence in whole minutes", () => {
    const router = only(run(site(instance("1")), lost("1")));
    assert.deepEqual([1059, 1060, 1250].map((now) => minutesSilent(router, now)), [null, 1, 4]);
    assert.equal(minutesSilent({ ...router, lastAnswer: null }, 9999), null);
  });

  it("shows the picked interface while the router has it, else the default route's", () => {
    const router = only(run(site(instance("1")), counters("1", 1, 1)));
    const two = { ...router, counters: { at: 1, interfaces: ["eth0", "eth1"].map((name) => ({ name, rx_bytes: 0, tx_bytes: 0 })) } };
    assert.deepEqual([shownInterface(two, "eth1"), shownInterface(two, "gone"), shownInterface(two, null)], ["eth1", "eth0", "eth0"]);
    assert.equal(shownInterface({ ...two, defaultInterface: null }, null), null);
    assert.equal(shownInterface({ ...two, defaultInterface: "tun9" }, null), null);
  });

  it("shortens the uptime", () => {
    assert.deepEqual(["1w 1d 56m 10s", "40s", null].map(shortUptime), ["1w 1d", "40s", null]);
  });

  it("draws both directions on one scale, the latest at the right edge", () => {
    assert.equal(sparkline([{ at: 1, rx: 1, tx: 1 }], 100, 30), null);
    const lines = sparkline([{ at: 60, rx: 0, tx: 0 }, { at: 120, rx: 1e6, tx: 5e5 }], 100, 30);
    assert.deepEqual(lines, { rx: "50.0,30.0 100.0,1.4", tx: "50.0,30.0 100.0,15.7" });
    const quiet = sparkline([{ at: 0, rx: 100, tx: 0 }, { at: 5, rx: 100, tx: 0 }], 100, 30);
    assert.ok(quiet && Number(quiet.rx.split(",").at(-1)) > 29);
  });
});
