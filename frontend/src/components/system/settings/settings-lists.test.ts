import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { entryText } from "./settings-lists";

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
