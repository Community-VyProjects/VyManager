import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CommittedChange, HistoryEntry, PendingAuthor } from "@/lib/api/pending";
import { MOST_SHOWN, confirmationOf, detailOf, operationCount, scopeOf, statusOf } from "./commit-history";

const bob: PendingAuthor = { name: "Bob", mine: false, other_organization: false };
const change = (operations: CommittedChange["operations"]): CommittedChange => ({
  id: `c${operations?.length}`, feature: "ntp", author: bob, operations,
});
const set = { op: "set", path: ["system", "host-name", "edge"] };
const entry = (changes: CommittedChange[], over: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id: "e1", created_at: "2026-12-02T10:00:00+00:00", actor: bob, scope: "all", status: "applied", changes, ...over,
});

describe("the commit history list", () => {
  it("says how a commit ended, and draws apart: on the router, nothing of it, maybe part of it", () => {
    assert.deepEqual(statusOf("applied"), { key: "statusApplied", tone: "ok" });
    assert.deepEqual(statusOf("reverted"), { key: "statusReverted", tone: "nothing" });
    assert.deepEqual(statusOf("failed"), { key: "statusFailed", tone: "nothing" });
    assert.deepEqual(statusOf("partial"), { key: "statusPartial", tone: "part" });
    assert.deepEqual(statusOf("unknown"), { key: "statusUnknown", tone: "part" });
    assert.deepEqual(statusOf("rejected"), { key: "statusRejected", tone: "part" });
  });

  it("shows a status or kind it does not know by its name, never as a clean one", () => {
    assert.deepEqual(statusOf("something-new"), { key: "statusOther", tone: "part" });
    assert.deepEqual(statusOf("constructor"), { key: "statusOther", tone: "part" });
    assert.equal(scopeOf("something-new"), "scopeOther");
    assert.equal(scopeOf("toString"), "scopeOther");
  });

  it("says what kind of commit it was", () => {
    assert.deepEqual(
      ["all", "mine", "direct", "restore", "discard"].map(scopeOf),
      ["scopeAll", "scopeMine", "scopeDirect", "scopeRestore", "scopeDiscard"],
    );
  });

  it("says what became of the rollback timer a commit armed, and nothing for a commit that armed none", () => {
    const until = "2026-12-02T10:10:00+00:00";
    const at = "2026-12-02T10:03:00+00:00";

    assert.equal(confirmationOf(null), null);
    assert.equal(confirmationOf(undefined), null);
    assert.deepEqual(confirmationOf({ state: "pending", until }), { key: "confirmPending", tone: "part", when: until });
    assert.deepEqual(confirmationOf({ state: "confirmed", until, at, by: bob }), { key: "confirmConfirmed", tone: "ok", when: at });
    assert.deepEqual(confirmationOf({ state: "confirmed", until }), { key: "confirmConfirmed", tone: "ok", when: until });
    assert.deepEqual(confirmationOf({ state: "unconfirmed", until }), { key: "confirmUnconfirmed", tone: "nothing", when: until });
  });

  it("counts the operations to open, and says why there are none", () => {
    const two = entry([change([set, set]), change([set]), change(null)]);
    assert.equal(operationCount(two), 3);
    assert.equal(detailOf(two), "detailOperations");

    assert.equal(detailOf(entry([], { scope: "restore" })), "detailNoList");
    assert.equal(detailOf(entry([change([])], { scope: "discard" })), "detailNoList");
    assert.equal(detailOf(entry([change(null)])), "detailUnreadable");
    assert.equal(detailOf(entry([change([]), change(null)])), "detailUnreadable");
  });

  it("asks for as many entries as the backend gives", () => {
    const backend = readFileSync("../backend/config_commits.py", "utf8");
    assert.match(backend, new RegExp(`^MOST_SHOWN = ${MOST_SHOWN}$`, "m"));
  });

  it("has every word it can ask for in both languages", () => {
    const keys = [
      "title", "description", "refresh", "loadFailed", "none",
      "scopeAll", "scopeMine", "scopeDirect", "scopeRestore", "scopeDiscard", "scopeOther",
      "statusApplied", "statusReverted", "statusFailed", "statusPartial", "statusUnknown", "statusRejected", "statusOther",
      "confirmPending", "confirmConfirmed", "confirmUnconfirmed",
      "detailOperations", "detailNoList", "detailUnreadable",
    ];
    for (const language of ["en", "zh-CN"]) {
      const messages = JSON.parse(readFileSync(`messages/${language}/configChanges.json`, "utf8")).history;
      assert.deepEqual(Object.keys(messages).sort(), [...keys].sort(), language);
      assert.match(messages.scopeOther, /\{scope\}/);
      assert.match(messages.statusOther, /\{status\}/);
      assert.match(messages.confirmConfirmed, /\{time\}.*\{name\}|\{name\}.*\{time\}/);
    }
  });
});
