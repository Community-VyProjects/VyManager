import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isIPv6LinkLocal } from "./ipv6-link-local.ts";

describe("isIPv6LinkLocal", () => {
  it("takes an fe80::/10 address with or without a zone", () => {
    for (const ok of ["fe80::1", "FE80::1", "fe80::1%eth0", "febf::1%eth2.10", "fe80:0:0:0:0:0:0:1%br0", "fe9a::1%wg_1"]) {
      assert.equal(isIPv6LinkLocal(ok), true, ok);
    }
  });

  it("refuses another range, a short first group, a bad zone and malformed text", () => {
    for (const bad of [
      "fe8::1%eth0", "fec0::1%eth0", "2001:db8::1%eth0", "::1", "fe80::1%", "fe80::1%a%b", "fe80::1%eth 0",
      "192.0.2.1%eth0", "::ffff:1.2.3.4", "fe80::1/64", " fe80::1", "fe80::1 ", "fe80::1::2%eth0", "",
    ]) {
      assert.equal(isIPv6LinkLocal(bad), false, bad);
    }
  });
});
