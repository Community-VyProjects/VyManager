import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isIPv4Address, isIPv4Prefix } from "./ipv4-prefix.ts";

describe("isIPv4Address", () => {
  it("accepts one address the lab ipv4-address validator accepts", () => {
    for (const ok of ["10.0.0.1", "0.0.0.0", "255.255.255.255", " 192.0.2.1 "]) {
      assert.equal(isIPv4Address(ok), true, ok);
    }
  });

  it("rejects leading zeros, out-of-range octets, prefixes, IPv6 and blanks", () => {
    for (const bad of ["", "  ", "10.0.0.01", "010.0.0.1", "256.0.0.1", "10.0.0", "10.0.0.1.2", "10.0.0.0/8", "2001:db8::1", "1.2.3.a"]) {
      assert.equal(isIPv4Address(bad), false, bad);
    }
  });
});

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
