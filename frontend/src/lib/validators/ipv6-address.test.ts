import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ipv6Groups, isIPv6Address, isIPv6Range } from "./ipv6-address.ts";

describe("ipv6Groups", () => {
  it("expands an address to its eight groups", () => {
    assert.deepEqual(ipv6Groups("2001:db8::1"), [0x2001, 0xdb8, 0, 0, 0, 0, 0, 1]);
    assert.deepEqual(ipv6Groups("::"), [0, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(ipv6Groups("1:2:3:4:5:6:7:8"), [1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("is null for what the lab ipv6-address validator refuses", () => {
    for (const bad of ["", "1.2.3.4", "::ffff:1.2.3.4", "fe80::1%eth0", "2001:db8::/32", "1::2::3", "1:2:3:4:5:6:7:8:9", "12345::", "1:2:3:4:5:6:7", " ::1"]) {
      assert.equal(ipv6Groups(bad), null, bad);
    }
  });
});

describe("isIPv6Address", () => {
  it("accepts one address the lab ipv6-address validator accepts", () => {
    for (const ok of ["2001:db8::1", "::1", "::", "FE80::1", "1:2:3:4:5:6:7::"]) {
      assert.equal(isIPv6Address(ok), true, ok);
    }
  });

  it("refuses a leading or trailing space (the caller passes the normalized value)", () => {
    for (const bad of [" 2001:db8::1", "2001:db8::1 ", " 2001:db8::1 ", "2001:db8:: 1"]) {
      assert.equal(isIPv6Address(bad), false, bad);
    }
  });

  it("rejects a zone index, a dotted IPv4 tail, a prefix, IPv4 and blanks", () => {
    for (const bad of ["", "  ", "fe80::1%eth0", "::ffff:1.2.3.4", "::1.2.3.4", "2001:db8::/32", "192.0.2.1", "2001:db8:::1"]) {
      assert.equal(isIPv6Address(bad), false, bad);
    }
  });
});

describe("isIPv6Range", () => {
  it("accepts two addresses with the first not above the second, whatever their spelling", () => {
    for (const ok of [
      "2001:db8::1-2001:db8::10",
      "2001:db8::1-2001:DB8:0::1",
      "::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      "2001:db8::ffff-2001:db8::1:0",
      "2001:db8::9-2001:db8::a",
    ]) {
      assert.equal(isIPv6Range(ok), true, ok);
    }
  });

  it("refuses a descending range, a missing or third end, spaces, zones, prefixes and IPv4", () => {
    for (const bad of [
      "",
      "2001:db8::1",
      "2001:db8::10-2001:db8::1",
      "2001:db8::1:0-2001:db8::ffff",
      "2001:db8::1-",
      "-2001:db8::1",
      "2001:db8::1-2001:db8::2-2001:db8::3",
      "2001:db8::1 - 2001:db8::2",
      "fe80::1%eth0-fe80::2%eth0",
      "2001:db8::/64-2001:db8:1::/64",
      "::ffff:1.2.3.4-::ffff:1.2.3.5",
      "192.0.2.1-192.0.2.2",
    ]) {
      assert.equal(isIPv6Range(bad), false, bad);
    }
  });
});
