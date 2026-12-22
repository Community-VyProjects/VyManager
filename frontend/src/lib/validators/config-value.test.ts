import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { quoteIn } from "./config-value";

describe("quoteIn", () => {
  it("returns the first quote character of a value", () => {
    assert.equal(quoteIn("it's"), "'");
    assert.equal(quoteIn('say "hi"'), '"');
    assert.equal(quoteIn(`a"b'c`), '"');
    assert.equal(quoteIn(`a'b"c`), "'");
    assert.equal(quoteIn("'"), "'");
  });

  it("returns null for a value without one", () => {
    for (const value of ["", "plain", "back\\slash", "back`tick", "65000:.*:1", "\u2019", "\u201c"]) {
      assert.equal(quoteIn(value), null, value);
    }
  });
});
