import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isIPv6Prefix } from "./ipv6-prefix.ts";

describe("isIPv6Prefix", () => {
  it("accepts a prefix with no host bits (lab ipv6-prefix on 1.4 and 1.5)", () => {
    for (const ok of ["2001:db8::/32", "2001:db8::/48", "::/0", "2001:db8:0:1::/64", "2001:db8:0:1:0:0:0:1/128", "FF0E::/16"]) {
      assert.equal(isIPv6Prefix(ok), true, ok);
    }
  });

  it("rejects host bits, a bad length, a zone, a dotted tail and junk", () => {
    for (const bad of [
      "2001:db8::1/48", "2001:db8:0:1::/63", "2001:db8::", "2001:db8::/129", "2001:db8::/032", "::/00",
      "2001:db8::/３２", "fe80::%eth0/64", "2001:db8::%1/32", "::ffff:1.2.3.0/120", "1::2::3/64",
      "1:2:3:4:5:6:7:8:9/64", "12345::/16", "10.0.0.0/8", "",
    ]) {
      assert.equal(isIPv6Prefix(bad), false, bad);
    }
  });
});
