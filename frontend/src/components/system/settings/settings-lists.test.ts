import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listWithDraft } from "./settings-lists";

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
