import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { randomHex } from "./random-hex";

describe("random hex", () => {
  it("is two lowercase hex digits for each byte the generator filled", () => {
    assert.equal(randomHex(4, (bytes) => bytes.forEach((_, index) => (bytes[index] = index * 16 + index))), "00112233");
    assert.equal(randomHex(2, (bytes) => bytes.fill(255)), "ffff");
    assert.equal(randomHex(0), "");
  });

  it("comes from the browser's generator when none is given", () => {
    const first = randomHex(32);
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.notEqual(first, randomHex(32));
  });
});
