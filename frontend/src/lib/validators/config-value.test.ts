import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hasWhitespaceOrControl, quoteIn } from "./config-value";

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

describe("hasWhitespaceOrControl", () => {
  it("finds a space, a tab, a line break, a no-break space and a control character", () => {
    for (const value of ["T x", " T", "T ", "T\tx", "T\nx", "T\u00a0x", "T\u3000x", "T\u0001x", "T\u007fx", "T\u0085x"]) {
      assert.equal(hasWhitespaceOrControl(value), true, JSON.stringify(value));
    }
  });

  it("passes every other text, and the empty one", () => {
    for (const value of ["", "T", "T.x/y", "\u00e9", "\u540d\u79f0", "a-B_9", "it's", "\u200d"]) {
      assert.equal(hasWhitespaceOrControl(value), false, JSON.stringify(value));
    }
  });
});
