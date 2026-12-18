import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMacAddress } from "./mac-address.ts";

describe("isMacAddress", () => {
  it("takes six colon-separated hex pairs", () => {
    for (const ok of ["00:11:22:33:44:55", "aa:BB:cc:DD:ee:FF"]) assert.equal(isMacAddress(ok), true, ok);
  });

  it("rejects another separator, a short or long value and blanks", () => {
    for (const bad of ["00-11-22-33-44-55", "0011.2233.4455", "00:11:22:33:44", "00:11:22:33:44:55:66", "0:11:22:33:44:55", "gg:11:22:33:44:55", ""]) {
      assert.equal(isMacAddress(bad), false, bad);
    }
  });
});
