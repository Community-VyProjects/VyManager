import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { keywordValueMode } from "./keyword-value-mode";

describe("keywordValueMode", () => {
  it("reads unset, the keyword, and anything else as a typed value", () => {
    assert.equal(keywordValueMode("", "inherit"), "none");
    assert.equal(keywordValueMode("  ", "inherit"), "none");
    assert.equal(keywordValueMode(" inherit ", "inherit"), "keyword");
    assert.equal(keywordValueMode("clamp-mss-to-pmtu", "clamp-mss-to-pmtu"), "keyword");
    assert.equal(keywordValueMode("1400", "clamp-mss-to-pmtu"), "custom");
    assert.equal(keywordValueMode("inherit", "clamp-mss-to-pmtu"), "custom");
  });
});
