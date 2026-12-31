import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isEui64Prefix } from "./eui64-prefix.ts";

describe("isEui64Prefix", () => {
  it("accepts a /64 network (lab ipv6-eui64-prefix on 1.4 and 1.5)", () => {
    for (const ok of ["2001:db8::/64", "2001:DB8:91::/64", "fe80::/64", "2001:db8:1:2::/64"]) {
      assert.equal(isEui64Prefix(ok), true, ok);
    }
  });

  it("rejects another length, interface-id bits, a dotted tail and junk", () => {
    for (const bad of ["2001:db8::/48", "2001:db8::1/64", "::ffff:1.2.3.4/64", "fe80::0%eth0/64", "2001:db8::", "x/64", ""]) {
      assert.equal(isEui64Prefix(bad), false, bad);
    }
  });
});
