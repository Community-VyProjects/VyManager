import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isIPv4Prefix, isIPv4WithLength } from "./ipv4-prefix.ts";

describe("isIPv4Prefix", () => {
  it("accepts a network with no host bits", () => {
    for (const ok of ["10.0.0.0/8", "0.0.0.0/0", "192.0.2.1/32"]) assert.equal(isIPv4Prefix(ok), true, ok);
  });

  it("rejects leading zeros, host bits and a missing length", () => {
    for (const bad of ["010.0.0.0/8", "10.0.0.0/08", "10.0.0.1/8", "10.0.0.0", "10.0.0.0/33", ""]) {
      assert.equal(isIPv4Prefix(bad), false, bad);
    }
  });
});

describe("isIPv4WithLength", () => {
  it("allows host bits and refuses a padded, missing or long length", () => {
    for (const ok of ["10.0.0.0/8", "10.0.0.1/8", "0.0.0.0/0", "192.0.2.1/32"]) assert.equal(isIPv4WithLength(ok), true, ok);
    for (const bad of ["10.0.0.0/08", "10.0.0.0/33", "010.0.0.0/8", "10.0.0.1", "10.0.0.1/", "/8", "10.0.0.1/8/8", "2001:db8::/32", ""]) {
      assert.equal(isIPv4WithLength(bad), false, bad);
    }
  });
});
