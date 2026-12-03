import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CommittedChange, HistoryConfirmation, HistoryEntry, PendingAuthor } from "@/lib/api/pending";
import { hearEvent, onStreamEvent } from "@/lib/commit-signal";
import { FeatureGroup } from "@/lib/api/user-management";
import {
  MOST_SHOWN, changesHistory, confirmationOf, detailOf, historyShown, latestOnly, operationCount, outcomeOf,
  reloadIn, scopeOf, settingsTab,
} from "./commit-history";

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
      ["all", "mine", "direct", "restore", "discard"].map((name) => scope(name)),
      ["scopeAll", "scopeMine", "scopeDirect", "scopeRestore", "scopeDiscard"],
    );
  });

  it("has words of its own for the user's commit of their own changes, and for that only", () => {
    assert.equal(scope("mine", me), "scopeMineOwn");
    assert.deepEqual(
      ["all", "direct", "restore", "discard"].map((name) => scope(name, me)),
      ["scopeAll", "scopeDirect", "scopeRestore", "scopeDiscard"],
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
  });
});

describe("who sees the history", () => {
  it("is who may read the configuration, as the backend asks: reading the system settings is not enough", () => {
    const only = (...allowed: FeatureGroup[]) => (feature: FeatureGroup) => allowed.includes(feature);

    assert.equal(historyShown(only(FeatureGroup.CONFIGURATION)), true);
    assert.equal(historyShown(only(FeatureGroup.SYSTEM)), false);
    assert.equal(historyShown(only()), false);

    const backend = readFileSync("../backend/routers/config/pending.py", "utf8");
    const from = backend.indexOf("async def commit_history");
    const route = backend.slice(from, backend.indexOf("\nasync def ", from + 1));
    assert.match(route, /await require_read_permission\(request, FeatureGroup\.CONFIGURATION\)/);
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
  it("loads again after a commit, a confirmation and a reconnect, not after other events", () => {
    assert.deepEqual(
      ["config_committed", "commit_confirm", "banner_state", "config_diff", "pending_changes", "power_status"].map(changesHistory),
      [true, true, true, false, false, false],
    );
    // The names are the backend's.
    const events = readFileSync("../backend/events/event_manager.py", "utf8");
    assert.match(events, /^EVENT_CONFIG_COMMITTED = "config_committed"$/m);
    assert.match(events, /^EVENT_COMMIT_CONFIRM = "commit_confirm"$/m);
  });

  it("hears of every event of the banner stream by its type, until it stops listening", () => {
    const heard: string[] = [];
    const stop = onStreamEvent((eventType) => heard.push(eventType));

    hearEvent("commit_confirm", { commit_confirm: null });
    hearEvent("config_committed", { id: "e1" });
    stop();
    hearEvent("commit_confirm", {});

    assert.deepEqual(heard, ["commit_confirm", "config_committed"]);
  });

  it("loads again a moment after the first running rollback timer has run out", () => {
    const now = Date.parse("2026-12-02T10:00:00+00:00");
    const running = (end: string) => entry([], { confirmation: timer("pending", { until: end }) });

    assert.equal(reloadIn([entry([]), entry([], { confirmation: timer("confirmed", { at }) })], now), null);
    assert.equal(reloadIn([entry([], { confirmation: timer("unconfirmed") })], now), null);
    assert.equal(reloadIn([], now), null);
    assert.equal(reloadIn([running("2026-12-02T10:10:00+00:00"), running("2026-12-02T10:05:00+00:00")], now), 301_000);
    // One that has run out already, though the list still shows it running: at once, not in the past.
    assert.equal(reloadIn([running("2026-12-02T09:59:00+00:00")], now), 1_000);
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
    const backend = readFileSync("../backend/config_commits.py", "utf8");
    assert.match(backend, new RegExp(`^MOST_SHOWN = ${MOST_SHOWN}$`, "m"));
  });
});

describe("the words of the history", () => {
  // Every key the panel can ask for, with the values it passes.
  const WORDS: Record<string, string[]> = {
    title: [], description: ["shown"], refresh: [], loadFailed: [], none: [],
    scopeAll: ["name"], scopeMine: ["name"], scopeMineOwn: [], scopeDirect: ["name"], scopeRestore: ["name"],
    scopeDiscard: ["name"], scopeOther: ["name", "scope"],
    statusApplied: [], statusAwaitingConfirm: [], statusNotConfirmed: [], statusReverted: [], statusFailed: [],
    statusPartial: [], statusUnknown: [], statusRejected: [], statusOther: ["status"],
    confirmPending: ["time"], confirmConfirmed: ["time", "name"], confirmConfirmedOwn: ["time"],
    confirmUnconfirmed: ["time"], confirmOther: ["time", "state"],
    detailOperations: ["count"], detailNoList: [], detailUnreadable: [],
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
});
