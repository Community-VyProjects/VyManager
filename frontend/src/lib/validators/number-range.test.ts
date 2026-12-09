import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inRange } from "./number-range.ts";

const RANGE = { min: 1, max: 16 };
const U32 = { min: 0, max: 4294967295 };

describe("inRange", () => {
  it("accepts empty values and plain integers inside the range", () => {
    assert.equal(inRange("", RANGE), true);
    assert.equal(inRange("  ", RANGE), true);
    assert.equal(inRange("1", RANGE), true);
    assert.equal(inRange(" 16 ", RANGE), true);
    assert.equal(inRange("4294967295", U32), true);
  });

  it("rejects out-of-range values and number-input forms parseInt would truncate", () => {
    assert.equal(inRange("0", RANGE), false);
    assert.equal(inRange("17", RANGE), false);
    assert.equal(inRange("1e1", RANGE), false);
    assert.equal(inRange("2.5", RANGE), false);
    assert.equal(inRange("-1", RANGE), false);
    assert.equal(inRange("+1", RANGE), false);
    assert.equal(inRange("4294967296", U32), false);
    assert.equal(inRange("12345678901", { min: 0, max: Number.MAX_SAFE_INTEGER }), false);
  });
});
