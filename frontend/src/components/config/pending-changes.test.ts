import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CommitPendingResponse, PendingAuthor, PendingChange, PendingDiff, PendingDiffLine } from "@/lib/api/pending";
import {
  authorLabel,
  diffAuthors,
  diffCompared,
  diffLineKeys,
  diffOldValue,
  diffStatusKey,
  conflictLines,
  commitArmsTimer,
  commitChoices,
  commitWaitsForConfirm,
  conflictReasonKey,
  failureAfter,
  FEW_COMMANDS,
  LONG_PART,
  MASK,
  operationParts,
  operationText,
  pathText,
  pendingCounts,
  pointedAt,
  removalNeedsConfirm,
  sameChanges,
  shortText,
  showsCommands,
  wordParts,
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
    // A change cut down in place by a later save keeps its id.
    const cut = { ...change("a"), operations: [{ op: "set", path: ["system", "domain-name", "x"] }] };
    assert.equal(sameChanges([change("a")], [cut]), false);
    assert.equal(sameChanges([cut], [{ ...cut, operations: [...(cut.operations ?? [])] }]), true);
  });

  it("drops a failed commit's report when a listed change was cut down since", () => {
    const report: CommitPendingResponse = {
      success: false, committed: 0, error: "no", change_id: null, reverted: false, left_on_router: [],
      conflicts: [{ change_id: "a", author: author(), feature: "system", path: ["system"], reason: "changed" }],
    };
    const was = { ...change("a"), operations: [{ op: "set", path: ["system", "host-name", "x"] }, { op: "set", path: ["system", "domain-name", "y"] }] };
    const cut = { ...was, operations: was.operations.slice(1) };

    assert.equal(failureAfter(report, [was], [cut], new Set()), null);
    assert.deepEqual(failureAfter(report, [was], [{ ...was }], new Set()), report);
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
    assert.ok(short.every((part) => part.cut === null));

    const atLimit = "a".repeat(LONG_PART);
    assert.equal(operationParts({ op: "set", path: ["x", atLimit] })[2].cut, null);

    const key = "A".repeat(60) + "B".repeat(LONG_PART) + "C".repeat(20);
    const [op, , long] = operationParts({ op: "set", path: ["x", key] });
    assert.equal(long.text, key);
    assert.deepEqual(long.cut, {
      start: "A".repeat(32), middle: "A".repeat(28) + "B".repeat(LONG_PART) + "C".repeat(8), end: "C".repeat(12),
      length: key.length,
    });
    // The op is a word of ours and is never cut, whatever its length.
    assert.equal(op.cut, null);
    assert.equal(operationParts({ op: "x".repeat(LONG_PART + 1), path: [] })[0].cut, null);
    // The command itself is never shortened: only what is in view of it.
    assert.equal(operationText({ op: "set", path: ["x", key] }), `set x ${key}`);
  });

  it("makes up the whole word from the pieces of a cut one, quotes included", () => {
    const banner = `it's ${"word ".repeat(40)}end`;
    const [, , part] = operationParts({ op: "set", path: ["banner", banner] });
    assert.equal(part.text, `'${banner.replace(/'/g, "'\\''")}'`);
    assert.ok(part.cut);
    assert.equal(part.cut.start + part.cut.middle + part.cut.end, part.text);
    assert.ok(part.cut.start.startsWith("'it'\\''s word "));
    assert.ok(part.cut.end.endsWith("word end'"));
    assert.equal(part.cut.length, banner.length);
  });

  it("decides on the value's own length, not on the length of how it is written", () => {
    // 120 characters that need quoting: written, they are longer than the limit.
    const quotes = "'".repeat(LONG_PART);
    const [, , atLimit] = operationParts({ op: "set", path: ["x", quotes] });
    assert.ok(atLimit.text.length > LONG_PART);
    assert.equal(atLimit.cut, null);
    // One more and it is cut, between written quotes and never inside one.
    const [, , over] = operationParts({ op: "set", path: ["x", `${quotes}'`] });
    assert.deepEqual(over.cut, {
      start: `'${"'\\''".repeat(32)}`, middle: "'\\''".repeat(LONG_PART + 1 - 44), end: `${"'\\''".repeat(12)}'`,
      length: LONG_PART + 1,
    });
  });

  it("does not cut a character in two", () => {
    // A character of two code units: 61 of them are 122 code units and 61 characters.
    // Exactly the limit in characters, twice the limit in code units: still whole.
    assert.equal(operationParts({ op: "set", path: ["x", "😀".repeat(LONG_PART)] })[2].cut, null);
    assert.equal(operationParts({ op: "set", path: ["x", "😀".repeat(61)] })[2].cut, null);
    const faces = "😀".repeat(LONG_PART + 1);
    const [, , part] = operationParts({ op: "set", path: ["x", faces] });
    assert.deepEqual(part.cut, {
      start: `'${"😀".repeat(32)}`, middle: "😀".repeat(LONG_PART + 1 - 44), end: `${"😀".repeat(12)}'`,
      length: LONG_PART + 1,
    });
    // A character made of several joined ones, and a letter with a combining mark, stay whole.
    const family = "👨‍👩‍👧";
    const [, , families] = operationParts({ op: "set", path: ["x", family.repeat(LONG_PART + 1)] });
    assert.equal(families.cut?.start, `'${family.repeat(32)}`);
    assert.equal(families.cut?.end, `${family.repeat(12)}'`);
    assert.equal(families.cut?.length, LONG_PART + 1);
    const marked = "e\u0301";
    const [, , accents] = operationParts({ op: "set", path: ["x", marked.repeat(LONG_PART + 1)] });
    assert.equal(accents.cut?.start, `'${marked.repeat(32)}`);
    assert.equal(accents.cut?.end, `${marked.repeat(12)}'`);
  });

  it("lists a change with few commands open, a longer one closed, and what the user chose first", () => {
    const sized = (id: string, count: number): PendingChange => ({
      ...change(id), operations: Array.from({ length: count }, () => ({ op: "set", path: ["x"] })),
    });
    const none = new Map<string, boolean>();
    assert.equal(showsCommands(sized("a", FEW_COMMANDS), none), true);
    assert.equal(showsCommands(sized("a", FEW_COMMANDS + 1), none), false);
    // The user's own choice for that change wins, either way, and is no one else's.
    assert.equal(showsCommands(sized("a", FEW_COMMANDS + 1), new Map([["a", true]])), true);
    assert.equal(showsCommands(sized("a", 1), new Map([["a", false]])), false);
    assert.equal(showsCommands(sized("a", FEW_COMMANDS + 1), new Map([["b", true]])), false);
    // A change that cannot be read shows its note, and cannot be closed over it.
    assert.equal(showsCommands({ ...change("a"), operations: null }, none), true);
    assert.equal(showsCommands({ ...change("a"), operations: null }, new Map([["a", false]])), true);
  });

  it("shows a collision once for each place and reason, in the order reported", () => {
    const at = (id: string, path: string[], reason: string) => ({ change_id: id, author: author(), feature: "system", path, reason });
    const lines = conflictLines([
      at("a", ["interfaces", "dummy", "dum1"], "created"),
      at("a", ["interfaces", "dummy", "dum1"], "created"),
      at("b", ["interfaces", "dummy", "dum1"], "created"),
      at("a", ["interfaces", "dummy", "dum1"], "changed"),
      at("a", ["interfaces", "dummy", "dum1", "mtu"], "created"),
      // One name with a space is not two names.
      at("a", ["interfaces", "dummy dum1"], "created"),
    ]);
    assert.deepEqual(lines.map((line) => [line.path.join("/"), line.reason]), [
      ["interfaces/dummy/dum1", "created"],
      ["interfaces/dummy/dum1", "changed"],
      ["interfaces/dummy/dum1/mtu", "created"],
      ["interfaces/dummy dum1", "created"],
    ]);
    assert.deepEqual(conflictLines([]), []);
  });

  it("writes a path as a command would, so a name with a space is not two names", () => {
    assert.equal(pathText(["interfaces", "dummy", "dum1"]), "interfaces dummy dum1");
    assert.equal(pathText(["interfaces", "dummy dum1"]), "interfaces 'dummy dum1'");
    assert.equal(pathText(["system", "x", "********"]), "system x ********");
    assert.equal(pathText([]), "");
  });

  it("names the changes a failed commit points at, each once", () => {
    const conflict = (id: string) => ({ change_id: id, author: author(), feature: "system", path: ["x"], reason: "changed" });
    const failed = (over: Partial<CommitPendingResponse>): CommitPendingResponse => ({
      success: false, committed: 0, reverted: false, left_on_router: [], conflicts: [], ...over,
    });
    assert.deepEqual(pointedAt(failed({})), []);
    assert.deepEqual(pointedAt(failed({ change_id: "a" })), ["a"]);
    assert.deepEqual(pointedAt(failed({ conflicts: [conflict("b"), conflict("c"), conflict("b")] })), ["b", "c"]);
    assert.deepEqual(pointedAt(failed({ change_id: "b", conflicts: [conflict("b"), conflict("c")] })), ["b", "c"]);
  });
});

describe("the review of what the pending changes do", () => {
  const line = (over: Partial<PendingDiffLine> = {}): PendingDiffLine => ({
    depth: 1, status: "changed", words: ["description", "new"], old_words: ["description", "old"], more: 0, changes: [], ...over,
  });

  it("writes the words of a line as a command would, a long one shortened in the short form", () => {
    assert.deepEqual(wordParts(["description", "to the core"]).map((part) => part.text), ["description", "'to the core'"]);
    assert.equal(shortText(["description", "it's"]), "description 'it'\\''s'");
    const long = "k".repeat(LONG_PART + 5);
    assert.equal(shortText(["key", long]), `key ${"k".repeat(32)}…${"k".repeat(12)}`);
    assert.equal(wordParts(["key", long])[1].text, long);  // the whole value is still there to show
  });

  it("names what a line is for a screen reader, and nothing for a line of context", () => {
    assert.equal(diffStatusKey("added"), "diffAdded");
    assert.equal(diffStatusKey("removed"), "diffRemoved");
    assert.equal(diffStatusKey("changed"), "diffChanged");
    assert.equal(diffStatusKey("same"), null);
  });

  it("shows the value a changed leaf had, unless it is a secret", () => {
    assert.deepEqual(diffOldValue(line()), ["old"]);
    assert.equal(diffOldValue(line({ words: ["encrypted-password", MASK], old_words: ["encrypted-password", MASK] })), null);
    // A password inside a URL is masked in place: the rest of the old value still says something.
    assert.deepEqual(
      diffOldValue(line({ words: ["location", "sftp://u:********@b/x"], old_words: ["location", "sftp://u:********@a/x"] })),
      ["sftp://u:********@a/x"],
    );
    assert.equal(diffOldValue(line({ status: "added", old_words: null })), null);
    assert.equal(diffOldValue(line({ old_words: [] })), null);
  });

  it("names each author behind a line once, in the order of the changes", () => {
    const diff: PendingDiff = {
      lines: [],
      left_out: [],
      changes: [
        { id: "a1", author: author({ name: "Alice" }) },
        { id: "b1", author: author({ name: "Bob" }) },
        { id: "a2", author: author({ name: "Alice" }) },
        { id: "me", author: author({ name: "Me", mine: true }) },
        { id: "far", author: author({ name: null, other_organization: true }) },
      ],
    };

    assert.deepEqual(diffAuthors(line({ changes: ["a1", "b1", "a2"] }), diff), [
      { key: "authorNamed", name: "Alice" }, { key: "authorNamed", name: "Bob" },
    ]);
    assert.deepEqual(diffAuthors(line({ changes: ["me", "far", "gone"] }), diff), [
      { key: "authorYou" }, { key: "authorOtherOrganization" },
    ]);
    assert.deepEqual(diffAuthors(line({ changes: [] }), diff), []);
  });

  it("says nothing was compared when there is no change or every one was left out", () => {
    const changes = [{ id: "a", author: author() }, { id: "b", author: author() }];
    assert.equal(diffCompared({ lines: [], changes: [], left_out: [] }), false);
    assert.equal(diffCompared({ lines: [], changes, left_out: ["a", "b"] }), false);
    assert.equal(diffCompared({ lines: [], changes, left_out: ["a"] }), true);
  });

  it("keys a line by what it is, so a line that moves keeps its key, and a repeated line gets its own", () => {
    const more = line({ status: "same", words: [], old_words: null, more: 2 });
    const changed = line();
    const keys = diffLineKeys([more, changed, more]);
    assert.equal(new Set(keys).size, 3);
    assert.equal(diffLineKeys([changed])[0], keys[1]);
    assert.equal(diffLineKeys([more, more])[1], keys[2]);
  });

  it("has every message of the review in both languages, with the values the screen passes", () => {
    const WORDS: Record<string, string[]> = {
      tabResult: [], tabByChange: ["count"], diffLoading: [], diffFailed: [], diffNothing: [], diffMore: ["count"],
      diffAdded: [], diffRemoved: [], diffChanged: [], diffLineStatus: ["status"], diffWas: ["value"],
      diffSecretChanged: [], diffLeftOut: ["count"],
    };
    const placeholders = (message: string) =>
      [...new Set([...message.matchAll(/\{(\w+)(?=[,}])/g)].map((found) => found[1]))].sort();
    for (const language of ["en", "zh-CN"]) {
      const messages = JSON.parse(readFileSync(`messages/${language}/configChanges.json`, "utf8")).pending;
      for (const [key, values] of Object.entries(WORDS)) {
        assert.equal(typeof messages[key], "string", `${language} ${key}`);
        assert.deepEqual(placeholders(messages[key]), [...values].sort(), `${language} ${key}`);
      }
      // The old value goes inside its own tag, so it is set apart from the sentence around it.
      assert.match(messages.diffWas, /<old>\{value\}<\/old>/, language);
    }
  });
});
