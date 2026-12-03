import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommitPendingResponse, PendingAuthor, PendingChange } from "@/lib/api/pending";
import {
  authorLabel,
  commitArmsTimer,
  commitChoices,
  commitWaitsForConfirm,
  conflictReasonKey,
  failureAfter,
  FEW_COMMANDS,
  LONG_PART,
  operationParts,
  operationText,
  pendingCounts,
  removalNeedsConfirm,
  sameChanges,
  showsCommands,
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

  it("leaves only the mask of a hidden value bare, never a real value with a star in it", () => {
    assert.equal(operationText({ op: "set", path: ["system", "x", "*"] }), "set system x '*'");
    assert.equal(
      operationText({ op: "set", path: ["policy", "as-path-list", "X", "rule", "10", "regex", "_65000_.*"] }),
      "set policy as-path-list X rule 10 regex '_65000_.*'",
    );
    assert.equal(operationText({ op: "set", path: ["system", "x", "*********"] }), "set system x '*********'");
    assert.equal(operationText({ op: "set", path: ["system", "x", "********"] }), "set system x ********");
  });

  it("keeps a failed commit's report for the changes still listed, and drops it when a new one appears", () => {
    const result = (over: Partial<CommitPendingResponse> = {}): CommitPendingResponse => ({
      success: false, committed: 0, error: "no", change_id: null, reverted: false, left_on_router: [], conflicts: [], ...over,
    });
    const conflict = (id: string) => ({ change_id: id, author: author(), feature: "system", path: ["system"], reason: "changed" });
    const [a, b, c] = [change("a"), change("b"), change("c")];
    const collided = result({ conflicts: [conflict("a"), conflict("b"), conflict("b")] });

    const here = (...ids: string[]) => new Set(ids);

    // The same list: as it was.
    assert.deepEqual(failureAfter(collided, [a, b, c], [a, b, c], here()), collided);
    // One colliding change removed here: the other's collisions stay, with "commit anyway".
    assert.deepEqual(
      failureAfter(collided, [a, b, c], [b, c], here("a"))?.conflicts.map((found) => found.change_id), ["b", "b"],
    );
    // Every colliding change removed here: nothing left to report.
    assert.equal(failureAfter(collided, [a, b, c], [c], here("a", "b")), null);
    // A change nobody saw collide: the report is about another list.
    assert.equal(failureAfter(collided, [a, b], [a, b, c], here()), null);
    assert.equal(failureAfter(collided, [a, b, c], [a, b, change("d")], here("c")), null);
    // A change that left by someone else's doing (removed, or committed: the router changed): no report.
    assert.equal(failureAfter(collided, [a, b, c], [a, b], here()), null);
    assert.equal(failureAfter(collided, [a, b, c], [b], here("a")), null);
    assert.equal(failureAfter(result(), [a, b], [b], here("b")), null);
    // A rejected commit names a change: kept while it is listed, not pointed at once it is gone.
    assert.equal(failureAfter(result({ change_id: "a" }), [a, b], [a, b], here())?.change_id, "a");
    assert.deepEqual(failureAfter(result({ change_id: "a" }), [a, b], [b], here("a")), result({ change_id: null }));
    assert.deepEqual(failureAfter(result(), [a, b], [b], here("a")), result());
    // Nothing pending any more: nothing to report on.
    assert.equal(failureAfter(result(), [a], [], here("a")), null);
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

  it("gives a command as its words, and shortens only a long one", () => {
    const short = operationParts({ op: "set", path: ["system", "host-name", "to the core"] });
    assert.deepEqual(short.map((part) => part.text), ["set", "system", "host-name", "'to the core'"]);
    assert.ok(short.every((part) => part.short === null));

    const atLimit = "a".repeat(LONG_PART);
    assert.equal(operationParts({ op: "set", path: ["x", atLimit] })[2].short, null);

    const key = "A".repeat(60) + "B".repeat(LONG_PART) + "C".repeat(20);
    const [, , long] = operationParts({ op: "set", path: ["x", key] });
    assert.equal(long.text, key);
    assert.equal(long.short, `${"A".repeat(48)}…${"C".repeat(16)}`);
    assert.equal(long.length, key.length);
    // The command itself is never shortened: only what is shown of it.
    assert.equal(operationText({ op: "set", path: ["x", key] }), `set x ${key}`);
  });

  it("shortens a long quoted word inside its quotes, and counts the value's own characters", () => {
    const banner = `it's ${"word ".repeat(40)}end`;
    const [, , part] = operationParts({ op: "set", path: ["banner", banner] });
    assert.equal(part.text, `'${banner.replace(/'/g, "'\\''")}'`);
    assert.ok(part.short?.startsWith("'it'\\''s word "));
    assert.ok(part.short?.endsWith("word end'"));
    assert.equal(part.length, banner.length);
  });

  it("does not cut a character in two when it shortens", () => {
    const faces = "😀".repeat(LONG_PART + 1);
    const [, , part] = operationParts({ op: "set", path: ["x", faces] });
    assert.equal(part.length, LONG_PART + 1);
    assert.doesNotThrow(() => encodeURIComponent(part.short ?? ""));
    assert.equal(part.short, `'${"😀".repeat(47)}…${"😀".repeat(15)}'`);
  });

  it("lists a change with few commands open, a longer one closed, and what the user chose first", () => {
    const sized = (id: string, count: number): PendingChange => ({
      ...change(id), operations: Array.from({ length: count }, () => ({ op: "set", path: ["x"] })),
    });
    const none = new Map<string, boolean>();
    assert.equal(showsCommands(sized("a", FEW_COMMANDS), false, none), true);
    assert.equal(showsCommands(sized("a", FEW_COMMANDS + 1), false, none), false);
    // A change a failed commit points at, and one that cannot be read, are open.
    assert.equal(showsCommands(sized("a", FEW_COMMANDS + 1), true, none), true);
    assert.equal(showsCommands({ ...change("a"), operations: null }, false, none), true);
    // The user's own choice for that change wins, either way, and is no one else's.
    assert.equal(showsCommands(sized("a", FEW_COMMANDS + 1), false, new Map([["a", true]])), true);
    assert.equal(showsCommands(sized("a", 1), true, new Map([["a", false]])), false);
    assert.equal(showsCommands(sized("a", FEW_COMMANDS + 1), false, new Map([["b", true]])), false);
  });
});
