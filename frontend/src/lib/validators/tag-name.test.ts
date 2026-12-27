import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPlainName, isRulesetName, isTagName } from "./tag-name";

// Each row run through the lab validator on 1.4 and 1.5.
describe("isTagName", () => {
  it("takes what the lab tag regex takes", () => {
    for (const ok of ["a", "-a", "_a", "a.b+c-d_e", "9"]) assert.equal(isTagName(ok), true, ok);
    for (const bad of ["", ".a", "+a", "é", "aé", "a b", "a ", "a\n", "a/b", "a'b"]) assert.equal(isTagName(bad), false, JSON.stringify(bad));
  });
});

describe("isRulesetName", () => {
  it("starts with a letter or digit and takes no +", () => {
    for (const ok of ["a", "9", "WAN-LOCAL_v4.1"]) assert.equal(isRulesetName(ok), true, ok);
    for (const bad of ["", "-a", "_a", ".a", "a+b", "aé", "a b", "a\n"]) assert.equal(isRulesetName(bad), false, JSON.stringify(bad));
  });
});

describe("isPlainName", () => {
  it("takes letters, digits, - and _ only", () => {
    for (const ok of ["a", "-a", "_a", "T-PL_1"]) assert.equal(isPlainName(ok), true, ok);
    for (const bad of ["", "a.b", "a+b", "aé", "a b", "a\n"]) assert.equal(isPlainName(bad), false, JSON.stringify(bad));
  });
});
