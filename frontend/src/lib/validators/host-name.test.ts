import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isHostName } from "./host-name";

// Each row run through the lab validator on 1.4 and 1.5.
describe("isHostName", () => {
  it("wants two characters or more with a letter or digit at each end", () => {
    for (const ok of ["ab", "a-b", "a.b", "R1"]) assert.equal(isHostName(ok), true, ok);
    for (const bad of ["", "a", "a-", "-a", "a_b", "ab ", "ab\n"]) assert.equal(isHostName(bad), false, JSON.stringify(bad));
  });
});
