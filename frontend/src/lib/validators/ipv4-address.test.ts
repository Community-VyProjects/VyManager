import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ipv4ToNumber, isIPv4Address } from "./ipv4-address.ts";

describe("isIPv4Address", () => {
  it("accepts one address the lab ipv4-address validator accepts", () => {
    for (const ok of ["10.0.0.1", "0.0.0.0", "255.255.255.255", "192.0.2.1"]) {
      assert.equal(isIPv4Address(ok), true, ok);
    }
  });

  it("rejects leading zeros, out-of-range octets, prefixes, IPv6 and blanks", () => {
    for (const bad of ["", "  ", "10.0.0.01", "010.0.0.1", "256.0.0.1", "10.0.0", "10.0.0.1.2", "10.0.0.0/8", "2001:db8::1", "1.2.3.a"]) {
      assert.equal(isIPv4Address(bad), false, bad);
    }
  });

  it("refuses a leading or trailing space (the caller passes the normalized value)", () => {
    for (const bad of [" 1.2.3.4", "1.2.3.4 ", " 192.0.2.1 ", "1.2. 3.4"]) {
      assert.equal(isIPv4Address(bad), false, bad);
    }
  });
});

describe("ipv4ToNumber", () => {
  it("reads the address as an unsigned 32-bit number", () => {
    assert.equal(ipv4ToNumber("0.0.0.0"), 0);
    assert.equal(ipv4ToNumber("192.168.1.10") - ipv4ToNumber("192.168.1.1"), 9);
    assert.equal(ipv4ToNumber("255.255.255.255"), 0xffffffff);
    assert.equal(ipv4ToNumber("128.0.0.0"), 2 ** 31);
  });
});
