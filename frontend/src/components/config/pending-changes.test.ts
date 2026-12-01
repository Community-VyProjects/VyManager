import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PendingAuthor, PendingChange } from "@/lib/api/pending";
import {
  authorLabel,
  commitArmsTimer,
  commitChoices,
  commitWaitsForConfirm,
  conflictReasonKey,
  operationText,
  pendingCounts,
  removalNeedsConfirm,
  sameChanges,
} from "./pending-changes";

const author = (over: Partial<PendingAuthor> = {}): PendingAuthor => ({
  name: "Alice", mine: false, other_organization: false, ...over,
});

const change = (id: string, over: Partial<PendingAuthor> = {}): PendingChange => ({
  id, seq: 1, feature: "system", created_at: "2026-12-01T10:00:00+00:00", author: author(over),
  operations: [], for_this_version: true, can_remove: false,
});

describe("pending changes", () => {
  it("shows an operation as its CLI command, quoting what needs it", () => {
    assert.equal(operationText({ op: "set", path: ["system", "host-name", "edge"] }), "set system host-name edge");
    assert.equal(operationText({ op: "delete", path: ["interfaces", "dummy", "dum0"] }), "delete interfaces dummy dum0");
    assert.equal(
      operationText({ op: "set", path: ["interfaces", "dummy", "dum0", "description", "to the core"] }),
      "set interfaces dummy dum0 description 'to the core'",
    );
    assert.equal(operationText({ op: "set", path: ["system", "x", "it's"] }), "set system x 'it'\\''s'");
    assert.equal(operationText({ op: "set", path: ["system", "x", ""] }), "set system x ''");
    // A backslash is shown as it is, quoted or not needing quotes for any other reason.
    assert.equal(operationText({ op: "set", path: ["system", "x", "a\\b"] }), "set system x 'a\\b'");
    assert.equal(operationText({ op: "set", path: ["system", "x", "a\\b c"] }), "set system x 'a\\b c'");
    // Anything the shell would read as more than a word is quoted.
    assert.equal(operationText({ op: "set", path: ["system", "x", "a;b|c$d"] }), "set system x 'a;b|c$d'");
    assert.equal(operationText({ op: "set", path: ["system", "x", 'say "hi"'] }), "set system x 'say \"hi\"'");
    assert.equal(
      operationText({ op: "set", path: ["interfaces", "dummy", "dum0", "address", "2001:db8::1/64"] }),
      "set interfaces dummy dum0 address 2001:db8::1/64",
    );
    assert.equal(operationText({ op: "set", path: ["system", "login", "user", "a", "authentication", "********"] }),
      "set system login user a authentication ********");
  });

  it("counts one's own changes and the others'", () => {
    assert.deepEqual(pendingCounts([]), { total: 0, mine: 0, others: 0 });
    assert.deepEqual(
      pendingCounts([change("a", { mine: true }), change("b"), change("c", { mine: true })]),
      { total: 3, mine: 2, others: 1 },
    );
  });

  it("names the author: you, a name, or nobody for another organization's user", () => {
    assert.deepEqual(authorLabel(author({ mine: true })), { key: "authorYou" });
    assert.deepEqual(authorLabel(author()), { key: "authorNamed", name: "Alice" });
    assert.deepEqual(authorLabel(author({ name: null, other_organization: true })), { key: "authorOtherOrganization" });
    assert.deepEqual(authorLabel(author({ name: "Leak", other_organization: true })), { key: "authorOtherOrganization" });
    assert.deepEqual(authorLabel(author({ name: null })), { key: "authorUnknown" });
  });

  it("offers everyone's commit to who may write the configuration, one's own only where it differs", () => {
    assert.deepEqual(commitChoices({ total: 3, mine: 3, others: 0 }, true), ["all"]);
    assert.deepEqual(commitChoices({ total: 3, mine: 1, others: 2 }, true), ["all", "mine"]);
    assert.deepEqual(commitChoices({ total: 2, mine: 0, others: 2 }, true), ["all"]);
    assert.deepEqual(commitChoices({ total: 3, mine: 1, others: 2 }, false), ["mine"]);
    assert.deepEqual(commitChoices({ total: 2, mine: 2, others: 0 }, false), ["mine"]);
    assert.deepEqual(commitChoices({ total: 2, mine: 0, others: 2 }, false), []);
    assert.deepEqual(commitChoices({ total: 0, mine: 0, others: 0 }, true), []);
  });

  it("holds every commit back while a commit-confirm waits", () => {
    assert.equal(commitWaitsForConfirm({ active: true }), true);
    assert.equal(commitWaitsForConfirm({ active: false, enabled: true }), false);
    assert.equal(commitWaitsForConfirm(null), false);
  });

  it("says when a commit will start a rollback timer, from the status the backend sends with none running", () => {
    assert.equal(commitArmsTimer({ active: false, enabled: true, action: null }), true);
    assert.equal(commitArmsTimer({ active: false, enabled: true, action: "reload" }), true);
    assert.equal(commitArmsTimer({ active: false, enabled: false, action: null }), false);
    assert.equal(commitArmsTimer({ active: true, enabled: true, confirm_time_minutes: 5 }), false);
    assert.equal(commitArmsTimer(null), false);
  });

  it("knows two lists apart by the changes in them", () => {
    assert.equal(sameChanges([], []), true);
    assert.equal(sameChanges([change("a"), change("b")], [change("a"), change("b")]), true);
    assert.equal(sameChanges([change("a"), change("b")], [change("a")]), false);
    assert.equal(sameChanges([change("a")], [change("a"), change("b")]), false);
    assert.equal(sameChanges([change("a"), change("b")], [change("a"), change("c")]), false);
    assert.equal(sameChanges([change("a"), change("b")], [change("b"), change("a")]), false);
  });

  it("asks before taking out another user's change, not one's own single change", () => {
    assert.equal(removalNeedsConfirm(change("a", { mine: true })), false);
    assert.equal(removalNeedsConfirm(change("a")), true);
  });

  it("maps a collision's reason to its message", () => {
    assert.equal(conflictReasonKey("changed"), "conflictChanged");
    assert.equal(conflictReasonKey("removed"), "conflictRemoved");
    assert.equal(conflictReasonKey("created"), "conflictCreated");
    assert.equal(conflictReasonKey("something-new"), "conflictOther");
  });
});
