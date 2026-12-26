import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { entryName, listWithDraft } from "./settings-lists";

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

describe("entryName", () => {
  it("trims a text name and keeps its spelling", () => {
    assert.equal(entryName(" host01 ", false), "host01");
    assert.equal(entryName("007", false), "007");
  });

  it("drops the leading zeros of a numeric tag, so a padded tag is the stored one", () => {
    assert.equal(entryName(" 007 ", true), "7");
    assert.equal(entryName("0", true), "0");
    assert.equal(entryName("7", true), entryName("07", true));
    assert.equal(entryName("7a", true), "7a");
  });
});
