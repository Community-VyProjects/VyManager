import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isIPv4Multicast, isIPv6Multicast } from "./multicast-address.ts";

describe("isIPv4Multicast", () => {
  it("is an address inside 224.0.0.0/4", () => {
    assert.ok(isIPv4Multicast("224.0.0.1") && isIPv4Multicast("239.255.255.255"));
    for (const bad of ["240.0.0.1", "223.0.0.1", "239.1.1", "0224.0.0.1", " 224.0.0.1", "224.0.0.0/4"]) {
      assert.equal(isIPv4Multicast(bad), false, bad);
    }
  });
});

describe("isIPv6Multicast", () => {
  it("is an address inside ff00::/8", () => {
    assert.ok(isIPv6Multicast("ff02::1") && isIPv6Multicast("FF0E::1:3") && isIPv6Multicast("ff00::"));
    for (const bad of ["ff::1", "2001:db8::1", "fe80::1", "ff02::1%eth0", " ff02::1", "ff0e::/16"]) {
      assert.equal(isIPv6Multicast(bad), false, bad);
    }
  });
});
