import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canonicalAddress, canonicalPrefix, isIPAddress, isIPAddressOrFqdn, isIPPrefix } from "./ip-address.ts";

describe("isIPAddress", () => {
  it("accepts one address the lab ip-address validator accepts", () => {
    for (const ok of ["192.0.2.1", "2001:db8::1", "2001:DB8::1", "::", " 192.0.2.1 "]) {
      assert.equal(isIPAddress(ok), true, ok);
    }
  });

  it("rejects a leading-zero octet, a zone, a dotted IPv6 tail, a prefix and names", () => {
    for (const bad of ["192.0.2.01", "010.1.1.1", "fe80::1%eth0", "::ffff:1.2.3.4", "::1.2.3.4", "10.0.0.0/8", "foo.bar", "eth0", "", "  "]) {
      assert.equal(isIPAddress(bad), false, bad);
    }
  });
});

describe("isIPPrefix", () => {
  it("takes an IPv4 or IPv6 prefix with no host bits (lab ip-prefix)", () => {
    for (const ok of ["10.0.0.0/8", "0.0.0.0/0", "2001:db8::/32", "::/0"]) assert.equal(isIPPrefix(ok), true, ok);
    for (const bad of ["10.0.0.1/8", "2001:db8::1/32", "10.0.0.1", "2001:db8::1", "::ffff:1.2.3.0/120", ""]) {
      assert.equal(isIPPrefix(bad), false, bad);
    }
  });
});

describe("isIPAddressOrFqdn", () => {
  it("takes an address or a host name", () => {
    for (const ok of ["192.0.2.1", "2001:db8::1", "salt.example.com", " master "]) assert.equal(isIPAddressOrFqdn(ok), true, ok);
    for (const bad of ["", "-bad", "a b", "fe80::1%eth0"]) assert.equal(isIPAddressOrFqdn(bad), false, bad);
  });
});

describe("canonical keys", () => {
  it("gives one key per address however it is written", () => {
    assert.equal(canonicalAddress("2001:DB8::1"), canonicalAddress("2001:db8::1"));
    assert.equal(canonicalAddress("2001:db8:0::1"), canonicalAddress("2001:db8::1"));
    assert.equal(canonicalAddress("2001:0db8::0001"), canonicalAddress("2001:db8::1"));
    assert.equal(canonicalAddress("2001:0db8:0:0:0:0:0:1"), canonicalAddress("2001:db8::1"));
    assert.equal(canonicalAddress(" 192.0.2.1 "), "192.0.2.1");
    assert.notEqual(canonicalAddress("192.0.2.1"), canonicalAddress("192.0.2.2"));
    assert.equal(canonicalAddress("::"), "0:0:0:0:0:0:0:0");
  });

  it("keeps the prefix length and keys malformed text as itself", () => {
    assert.equal(canonicalPrefix("FF0E::/16"), canonicalPrefix("ff0e:0::/16"));
    assert.equal(canonicalPrefix("2001:DB8::/32"), "2001:db8:0:0:0:0:0:0/32");
    assert.notEqual(canonicalPrefix("2001:db8::/32"), canonicalPrefix("2001:db8::/48"));
    assert.equal(canonicalPrefix(" 10.0.0.0/8 "), "10.0.0.0/8");
    assert.equal(canonicalPrefix(" Bad "), "bad");
  });
});
