import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { utf8Length } from "./utf8-length";

describe("utf8Length", () => {
  it("counts bytes, not UTF-16 units", () => {
    assert.equal(utf8Length(""), 0);
    assert.equal(utf8Length("a".repeat(255)), 255);
    assert.equal(utf8Length("中".repeat(85)), 255);
    assert.equal(utf8Length("中".repeat(86)), 258);
    assert.equal(utf8Length("😀"), 4);
  });
});
