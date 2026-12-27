import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDhcpOptionText, isDuid } from "./dhcp-option";

describe("isDhcpOptionText", () => {
  it("takes plain text or three and more hex pairs", () => {
    for (const ok of ["a b", "client-1_x.y", "aa:bb:cc"]) assert.equal(isDhcpOptionText(ok), true, ok);
    for (const bad of ["", "aa:bb", "a:b:c", "a/b", "é"]) assert.equal(isDhcpOptionText(bad), false, bad);
  });
});

describe("isDuid", () => {
  it("takes 1 to 128 hex pairs", () => {
    const pairs = (n: number) => Array(n).fill("0A").join(":");
    for (const ok of ["00", "00:01:ab", pairs(128)]) assert.equal(isDuid(ok), true, ok);
    for (const bad of ["", "0", "0:1", "00:", "0g", pairs(129)]) assert.equal(isDuid(bad), false, bad);
  });
});
