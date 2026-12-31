import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FOLD_ABOVE,
  HOLD_SECONDS,
  VRRP_HOLD_SECONDS,
  minutesSilent,
  namedProblem,
  overviewAfter,
  overviewView,
  percentLevel,
  problemsOf,
  settle,
  shortUptime,
  shownInterface,
  sparkline,
  vrrpProblems,
  type OverviewEvent,
  type SiteOverviewState,
  type SiteRouter,
  type VrrpGroup,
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

  it("keep what was known when the stream opens again, and follow the new list", () => {
    const state = run(site(instance("1"), instance("2")), online("1"), system("1"), site(instance("3"), instance("1", { name: "new" })));
    assert.deepEqual(state.routers.map((r) => [r.id, r.name, r.state, r.system?.cpu ?? null]), [
      ["3", "r3", "connecting", null],
      ["1", "new", "online", 5],
    ]);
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
  it("counts at once on the first reading", () => assert.deepEqual(settle(undefined, "bad", 0), { shown: "bad" }));

  it("appears, and goes, only once it has lasted", () => {
    let state = settle({ shown: null }, "warn", 100);
    assert.equal(state.shown, null);
    state = settle(state, "warn", 100 + HOLD_SECONDS - 1);
    assert.equal(state.shown, null);
    state = settle(state, "warn", 100 + HOLD_SECONDS);
    assert.deepEqual(state, { shown: "warn" });
    state = settle(state, null, 200);
    assert.equal(state.shown, "warn");
    assert.equal(settle(state, null, 200 + HOLD_SECONDS).shown, null);
  });

  it("starts its wait again after a break, and when it is another one", () => {
    let state = settle({ shown: null }, "warn", 0);
    state = settle(state, null, 10);
    assert.deepEqual(state, { shown: null });
    state = settle(settle(state, "warn", 15), "bad", 30);
    assert.equal(settle(state, "bad", 36).shown, null);
  });

  it("keeps the same object while nothing changes", () => {
    const before = { shown: null };
    assert.equal(settle(before, null, 5), before);
  });

  it("of a short spike never reaches the row", () => {
    const state = run(site(instance("1")), online("1"), 0, system("1"), 15, system("1", { cpu: 99 }), 30, system("1"));
    assert.deepEqual(kinds(only(state)), []);
  });

  it("is not dropped by a reading that is missing", () => {
    const state = run(site(instance("1")), online("1"), 0, system("1", { disk: 95 }), 100, system("1", { disk: null }), 200, system("1", { disk: 95 }));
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

  it("warns the router that is left when its partner is lost, and blames no missing master on it", () => {
    for (const state of ["MASTER", "BACKUP"]) {
      const state2 = run(...pair, vrrp("1", group(state)), vrrp("2", group("BACKUP")), lost("2"));
      assert.deepEqual(vrrpProblems(state2.routers)?.get("1"), { reason: "noBackup", group: "LAN", missing: "r2" });
    }
  });

  it("waits until every router that can tell has told", () => {
    assert.equal(reasons(...pair, vrrp("1", group("BACKUP"))), null);
    assert.deepEqual(reasons(...pair, lost("2"), vrrp("1", group("BACKUP"))), { 1: null, 2: null });
    const hidden = [site(instance("1"), instance("2", { shows: ["system"] })), online("1"), online("2")];
    assert.deepEqual(reasons(...hidden, vrrp("1", group("BACKUP"))), { 1: null });
  });

  it("shows a failover only if it stays wrong", () => {
    const steps = [...pair, 0, vrrp("1", group("MASTER")), vrrp("2", group("BACKUP")), 15, vrrp("2", group("MASTER"))];
    assert.deepEqual(run(...steps, 15 + 33, vrrp("1", group("BACKUP")), 100, counters("1", 1, 1)).routers.map(kinds), [[], []]);
    assert.deepEqual(run(...steps, 15 + VRRP_HOLD_SECONDS, counters("1", 1, 1)).routers.map(kinds), [["vrrp"], ["vrrp"]]);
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
