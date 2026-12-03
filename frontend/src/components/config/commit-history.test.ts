import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CommittedChange, HistoryConfirmation, HistoryEntry, PendingAuthor } from "@/lib/api/pending";
import { hearEvent, onStreamEvent } from "@/lib/commit-signal";
import { FeatureGroup } from "@/lib/api/user-management";
import {
  AFTER_THE_END, ASK_AGAIN, LONGEST_WAIT, MOST_SHOWN, confirmationOf, detailOf, unreadableOf, historyEvents, historyShown, latestOnly,
  operationCount, outcomeOf, reloadIn, scopeOf, settingsTab,
} from "./commit-history";

/**
 * The backend's source, to hold this screen to it. Null where the backend is not beside the
 * frontend: the frontend image is built from this directory alone, and its build runs these tests.
 */
const backendSource = (path: string): string | null =>
  existsSync("../backend") ? readFileSync(`../backend/${path}`, "utf8") : null;

const bob: PendingAuthor = { name: "Bob", mine: false, other_organization: false };
const me: PendingAuthor = { name: "Me", mine: true, other_organization: false };
const change = (operations: CommittedChange["operations"]): CommittedChange => ({
  id: `c${operations?.length}`, feature: "ntp", author: bob, operations,
});
const set = { op: "set", path: ["system", "host-name", "edge"] };
const entry = (changes: CommittedChange[], over: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id: "e1", created_at: "2026-12-02T10:00:00+00:00", actor: bob, scope: "all", status: "applied", changes, ...over,
});
const until = "2026-12-02T10:10:00+00:00";
const at = "2026-12-02T10:03:00+00:00";
const timer = (state: string, more: Partial<HistoryConfirmation> = {}) =>
  ({ state, until, ...more }) as HistoryConfirmation;
const outcome = (status: string, confirmation: HistoryConfirmation | null = null) => outcomeOf({ status, confirmation });

describe("how a commit ended", () => {
  it("draws apart: on the router, nothing of it, maybe part of it", () => {
    assert.deepEqual(outcome("applied"), { key: "statusApplied", tone: "ok" });
    assert.deepEqual(outcome("reverted"), { key: "statusReverted", tone: "nothing" });
    assert.deepEqual(outcome("failed"), { key: "statusFailed", tone: "nothing" });
    assert.deepEqual(outcome("partial"), { key: "statusPartial", tone: "part" });
    assert.deepEqual(outcome("unknown"), { key: "statusUnknown", tone: "part" });
    assert.deepEqual(outcome("rejected"), { key: "statusRejected", tone: "part" });
    assert.deepEqual(outcome("removed"), { key: "statusRemoved", tone: "nothing" });
  });

  it("calls an applied commit with a rollback timer applied only once it was confirmed", () => {
    assert.deepEqual(outcome("applied", timer("confirmed", { at, by: bob })), { key: "statusApplied", tone: "ok" });
    assert.deepEqual(outcome("applied", timer("pending")), { key: "statusAwaitingConfirm", tone: "part" });
    assert.deepEqual(outcome("applied", timer("unconfirmed")), { key: "statusNotConfirmed", tone: "part" });
    // A timer state from a newer backend: still open, never clean.
    assert.deepEqual(outcome("applied", timer("expired-new")), { key: "statusAwaitingConfirm", tone: "part" });
  });

  it("lets a timer say nothing about a commit that was not applied", () => {
    assert.deepEqual(outcome("reverted", timer("unconfirmed")), { key: "statusReverted", tone: "nothing" });
    assert.deepEqual(outcome("partial", timer("pending")), { key: "statusPartial", tone: "part" });
  });

  it("shows a status it does not know by its name, never as a clean one", () => {
    assert.deepEqual(outcome("something-new"), { key: "statusOther", tone: "part" });
    assert.deepEqual(outcome("constructor"), { key: "statusOther", tone: "part" });
    assert.deepEqual(outcome("something-new", timer("confirmed", { at })), { key: "statusOther", tone: "part" });
  });
});

describe("who did what", () => {
  const scope = (name: string, actor = bob) => scopeOf({ scope: name, actor });

  it("says what kind of commit it was", () => {
    assert.deepEqual(
      ["all", "mine", "direct", "restore", "discard", "remove"].map((name) => scope(name)),
      ["scopeAll", "scopeMine", "scopeDirect", "scopeRestore", "scopeDiscard", "scopeRemove"],
    );
  });

  it("has words of its own for what the user did themselves", () => {
    assert.deepEqual(
      ["all", "mine", "direct", "restore", "discard", "remove"].map((name) => scope(name, me)),
      ["scopeAllOwn", "scopeMineOwn", "scopeDirectOwn", "scopeRestoreOwn", "scopeDiscardOwn", "scopeRemoveOwn"],
    );
  });

  it("shows a kind it does not know by its name", () => {
    assert.equal(scope("something-new"), "scopeOther");
    assert.equal(scope("toString"), "scopeOther");
    assert.equal(scope("something-new", me), "scopeOther");
  });
});

describe("the line about the rollback timer", () => {
  it("is there only for a commit that armed one", () => {
    assert.equal(confirmationOf(null), null);
    assert.equal(confirmationOf(undefined), null);
  });

  it("says what became of the timer, and when", () => {
    assert.deepEqual(confirmationOf(timer("pending")), { key: "confirmPending", tone: "part", when: until });
    assert.deepEqual(confirmationOf(timer("confirmed", { at, by: bob })), { key: "confirmConfirmed", tone: "ok", when: at });
    assert.deepEqual(confirmationOf(timer("confirmed", { at })), { key: "confirmConfirmed", tone: "ok", when: at });
    assert.deepEqual(confirmationOf(timer("confirmed", { at, by: me })), { key: "confirmConfirmedOwn", tone: "ok", when: at });
    assert.deepEqual(confirmationOf(timer("unconfirmed")), { key: "confirmUnconfirmed", tone: "part", when: until });
  });

  it("makes nothing up: a state it does not know, or a confirmation without its time, is shown by the state's name", () => {
    assert.deepEqual(confirmationOf(timer("expired-new")), { key: "confirmOther", tone: "part", when: until });
    assert.deepEqual(confirmationOf(timer("confirmed")), { key: "confirmOther", tone: "part", when: until });
  });
});

describe("the operations of an entry", () => {
  it("are counted, and the row says why there are none", () => {
    const two = entry([change([set, set]), change([set]), change(null)]);
    assert.equal(operationCount(two), 3);
    assert.equal(detailOf(two), "detailOperations");

    assert.equal(detailOf(entry([], { scope: "restore" })), "detailNoList");
    assert.equal(detailOf(entry([change([])], { scope: "discard" })), "detailNoList");
    assert.equal(detailOf(entry([change(null)])), "detailUnreadable");
    assert.equal(detailOf(entry([change([]), change(null)])), "detailUnreadable");
    // A removal was never committed: its unreadable change says so.
    assert.equal(detailOf(entry([change(null)], { scope: "remove" })), "detailUnreadableRemoved");
    assert.equal(unreadableOf({ scope: "remove" }), "detailUnreadableRemoved");
    assert.deepEqual(["all", "mine", "direct", "discard", "new"].map((scope) => unreadableOf({ scope })), Array(5).fill("detailUnreadable"));
  });
});

describe("who sees the history", () => {
  it("is who may read the configuration, as the backend asks: reading the system settings is not enough", () => {
    const only = (...allowed: FeatureGroup[]) => (feature: FeatureGroup) => allowed.includes(feature);

    assert.equal(historyShown(only(FeatureGroup.CONFIGURATION)), true);
    assert.equal(historyShown(only(FeatureGroup.SYSTEM)), false);
    assert.equal(historyShown(only()), false);

    const backend = backendSource("routers/config/pending.py");
    if (backend !== null) {
      const from = backend.indexOf("async def commit_history");
      const route = backend.slice(from, backend.indexOf("\nasync def ", from + 1));
      assert.match(route, /await require_read_permission\(request, FeatureGroup\.CONFIGURATION\)/);
    }
  });

  it("gates the tab, its content and the tab the address asks for by that rule", () => {
    const page = readFileSync("src/app/system/settings/page.tsx", "utf8");
    assert.match(page, /const showsHistory = historyShown\(canRead\);/);
    assert.match(page, /\{showsHistory && \(\s*<TabsTrigger value="history"/);
    assert.match(page, /\{showsHistory && \(\s*<TabsContent value="history">\s*<CommitHistoryPanel \/>/);
    assert.equal(page.split("<CommitHistoryPanel").length, 2);
    assert.match(page, /<Tabs value=\{settingsTab\(selectedTab, showsHistory\)\}/);
    assert.equal(page.split("<Tabs ").length, 2);
  });

  it("opens the general tab for someone sent to a history they are not shown (the search index lists it for all)", () => {
    assert.equal(settingsTab("history", false), "general");
    assert.equal(settingsTab("history", true), "history");
    assert.equal(settingsTab("advanced", false), "advanced");
    assert.equal(settingsTab(null, true), "general");
    assert.equal(settingsTab("", false), "general");
  });
});

describe("keeping the list current", () => {
  const status = (active: boolean, seconds_remaining = 0) => ({ commit_confirm: { active, seconds_remaining } });

  it("loads again after a commit and a reconnect, not after other events", () => {
    const changes = historyEvents();
    assert.deepEqual(
      ["config_committed", "banner_state", "config_diff", "pending_changes", "power_status"].map((type) => changes(type, {})),
      [true, true, false, false, false],
    );
    // The names are the backend's.
    const events = backendSource("events/event_manager.py");
    if (events !== null) {
      assert.match(events, /^EVENT_CONFIG_COMMITTED = "config_committed"$/m);
      assert.match(events, /^EVENT_COMMIT_CONFIRM = "commit_confirm"$/m);
    }
  });

  it("loads again when a rollback timer starts or ends, not at every tick of a running one", () => {
    const changes = historyEvents();
    const heard = (data: unknown) => changes("commit_confirm", data);

    assert.equal(heard(status(true, 300)), true); // the first word of it
    assert.deepEqual([heard(status(true, 290)), heard(status(true, 280))], [false, false]);
    assert.equal(heard(status(false)), true);
    assert.equal(heard(status(false)), false);
    assert.equal(heard(status(true, 600)), true);
  });

  it("takes a timer event without a status for a change: one was just started or confirmed here", () => {
    const changes = historyEvents();
    assert.equal(changes("commit_confirm", status(true, 300)), true);

    assert.deepEqual(
      [changes("commit_confirm", null), changes("commit_confirm", {}), changes("commit_confirm", { commit_confirm: null })],
      [true, true, true],
    );
    // What it knew of the timer stands: the confirmation's own write may come after its signal,
    // and the status that follows (no timer now) loads the list once more.
    assert.equal(changes("commit_confirm", status(true, 290)), false);
    assert.equal(changes("commit_confirm", status(false)), true);
  });

  it("learns from a reconnect whether a timer runs, and keeps that to itself per list", () => {
    const changes = historyEvents();
    assert.equal(changes("banner_state", status(true, 300)), true);
    assert.equal(changes("commit_confirm", status(true, 290)), false);
    assert.equal(changes("banner_state", {}), true); // says nothing of the timer
    assert.equal(changes("commit_confirm", status(true, 280)), false);

    assert.equal(historyEvents()("commit_confirm", status(true, 270)), true); // another list has heard nothing yet
  });

  it("hears of every event of the banner stream with what it carried, until it stops listening", () => {
    const heard: unknown[] = [];
    const stop = onStreamEvent((eventType, data) => heard.push([eventType, data]));

    hearEvent("commit_confirm", { commit_confirm: null });
    hearEvent("config_committed", { id: "e1" });
    stop();
    hearEvent("commit_confirm", {});

    assert.deepEqual(heard, [["commit_confirm", { commit_confirm: null }], ["config_committed", { id: "e1" }]]);
  });

  it("loads again a moment after the first running rollback timer has run out", () => {
    const now = Date.parse("2026-12-02T10:00:00+00:00");
    const running = (end: string) => entry([], { confirmation: timer("pending", { until: end }) });

    assert.equal(reloadIn([entry([]), entry([], { confirmation: timer("confirmed", { at }) })], now), null);
    assert.equal(reloadIn([entry([], { confirmation: timer("unconfirmed") })], now), null);
    assert.equal(reloadIn([], now), null);
    assert.equal(reloadIn([running("2026-12-02T10:10:00+00:00"), running("2026-12-02T10:05:00+00:00")], now), 301_000);
    assert.equal(reloadIn([running("2026-12-02T10:00:00.001+00:00")], now), 1 + AFTER_THE_END);
    assert.equal(AFTER_THE_END, 1_000);
    // One that by this clock is over, though the backend still calls it running (the clocks differ, or
    // the answer was slow): asked about again in half a minute, not at once over and over.
    assert.equal(reloadIn([running("2026-12-02T09:59:00+00:00")], now), ASK_AGAIN);
    assert.equal(reloadIn([running("2026-12-02T10:00:00+00:00")], now), ASK_AGAIN);
    assert.equal(reloadIn([running("2026-12-02T09:59:00+00:00"), running("2026-12-02T10:05:00+00:00")], now), ASK_AGAIN);
    assert.equal(ASK_AGAIN, 30_000);
    // One that ends further away than any timer runs (this clock is behind): the same, never a wait
    // the browser's timer cannot hold.
    assert.equal(reloadIn([running("2027-12-02T10:00:00+00:00")], now), ASK_AGAIN);
    assert.equal(reloadIn([running("2026-12-02T12:00:00+00:00")], now), LONGEST_WAIT + AFTER_THE_END);
    assert.equal(reloadIn([running("2026-12-02T12:00:00.001+00:00")], now), ASK_AGAIN);
    assert.ok(LONGEST_WAIT >= 60 * 60 * 1_000 && LONGEST_WAIT + AFTER_THE_END < 2 ** 31);
    assert.equal(reloadIn([running("not a time")], now), null);
  });

  it("drops an older answer that comes in after a newer request began", () => {
    const begin = latestOnly();
    const first = begin();
    assert.equal(first(), true);
    const second = begin();
    assert.deepEqual([first(), second()], [false, true]);

    const other = latestOnly()(); // another list's requests are its own
    assert.deepEqual([other(), second()], [true, true]);
  });

  it("asks for as many entries as the backend gives", () => {
    const backend = backendSource("config_commits.py");
    if (backend !== null) {
      assert.match(backend, new RegExp(`^MOST_SHOWN = ${MOST_SHOWN}$`, "m"));
    }
  });
});

describe("the words of the history", () => {
  // Every key the panel can ask for, with the values it passes.
  const WORDS: Record<string, string[]> = {
    title: [], description: ["shown"], refresh: [], loadFailed: [], none: [],
    scopeAll: ["name"], scopeMine: ["name"], scopeDirect: ["name"], scopeRestore: ["name"], scopeDiscard: ["name"],
    scopeAllOwn: [], scopeMineOwn: [], scopeDirectOwn: [], scopeRestoreOwn: [], scopeDiscardOwn: [],
    scopeRemove: ["name"], scopeRemoveOwn: [],
    scopeOther: ["name", "scope"],
    statusApplied: [], statusAwaitingConfirm: [], statusNotConfirmed: [], statusReverted: [], statusFailed: [],
    statusPartial: [], statusUnknown: [], statusRejected: [], statusRemoved: [], statusOther: ["status"],
    confirmPending: ["time"], confirmConfirmed: ["time", "name"], confirmConfirmedOwn: ["time"],
    confirmUnconfirmed: ["time"], confirmOther: ["time", "state"],
    detailOperations: ["count"], detailNoList: [], detailUnreadable: [], detailUnreadableRemoved: [],
  };
  const placeholders = (message: string) =>
    [...new Set([...message.matchAll(/\{(\w+)(?=[,}])/g)].map((found) => found[1]))].sort();

  for (const language of ["en", "zh-CN"]) {
    it(`are all there in ${language}, each with the values the panel passes`, () => {
      const messages = JSON.parse(readFileSync(`messages/${language}/configChanges.json`, "utf8")).history;
      assert.deepEqual(Object.keys(messages).sort(), Object.keys(WORDS).sort());
      for (const [key, values] of Object.entries(WORDS)) {
        assert.deepEqual(placeholders(messages[key]), [...values].sort(), `${language} ${key}`);
      }
    });
  }

  it("never has the user commit 'their own' changes, and promises no more than is recorded", () => {
    const en = JSON.parse(readFileSync("messages/en/configChanges.json", "utf8")).history;
    assert.match(en.scopeMineOwn, /^You .*your own/);
    assert.doesNotMatch(en.scopeMineOwn, /their/);
    assert.match(en.confirmConfirmedOwn, /by you$/);
    assert.match(en.none, /recorded/);
  });

  it("joins a name to its sentence as each language does, and a pronoun without a gap", () => {
    const en = JSON.parse(readFileSync("messages/en/configChanges.json", "utf8")).history;
    const zh = JSON.parse(readFileSync("messages/zh-CN/configChanges.json", "utf8")).history;
    for (const kind of ["scopeAll", "scopeMine", "scopeDirect", "scopeRestore", "scopeDiscard", "scopeRemove"]) {
      assert.match(en[kind], /^\{name\} /, kind);
      assert.match(en[`${kind}Own`], /^You /, kind);
      assert.match(zh[`${kind}Own`], /^您\S/, kind);
      assert.equal(zh[`${kind}Own`], zh[kind].replace("{name} ", "您"), kind);
      assert.equal(en[`${kind}Own`].replace("your own", "their own"), en[kind].replace("{name}", "You"), kind);
    }
  });
});
