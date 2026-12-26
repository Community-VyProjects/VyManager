import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { entryText, listWithDraft } from "./settings-lists";

describe("listWithDraft", () => {
  it("adds a typed value, trimmed, after those already added", () => {
    assert.deepEqual(listWithDraft([], " 10.0.0.1 "), ["10.0.0.1"]);
    assert.deepEqual(listWithDraft(["10.0.0.1"], "10.0.0.2"), ["10.0.0.1", "10.0.0.2"]);
  });

  it("leaves the list as is for a blank value or one already in it", () => {
    assert.deepEqual(listWithDraft(["10.0.0.1"], "  "), ["10.0.0.1"]);
    assert.deepEqual(listWithDraft(["10.0.0.1"], " 10.0.0.1"), ["10.0.0.1"]);
    assert.deepEqual(listWithDraft([], ""), []);
  });
});

describe("entryText", () => {
  it("trims a text name and keeps its spelling", () => {
    assert.equal(entryText(" host01 ", false), "host01");
    assert.equal(entryText("007", false), "007");
  });

  it("drops the leading zeros of a numeric tag, so a padded tag is the stored one", () => {
    assert.equal(entryText(" 007 ", true), "7");
    assert.equal(entryText("0", true), "0");
    assert.equal(entryText("7", true), entryText("07", true));
    assert.equal(entryText("7a", true), "7a");
    assert.equal(entryText("008", true), entryText("8", true));
    assert.equal(entryText("  ", true), "");
  });
});
