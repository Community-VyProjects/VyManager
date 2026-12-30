import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canonicalAddress, canonicalPrefix, isFamilyAddress, isFamilyAddressOrPrefix, isFamilyPrefix, isFqdn, isIPAddress, isIPAddressNotLinkLocal, isIPAddressOrCidr, isIPAddressOrFqdn, isIPAddressOrLinkLocal, isIPAddressOrPrefix, isIPPrefix, isIPv4AddressPrefixOrRange, keyed } from "./ip-address.ts";

describe("isIPAddress", () => {
  it("accepts one address the lab ip-address validator accepts", () => {
    for (const ok of ["192.0.2.1", "2001:db8::1", "2001:DB8::1", "::"]) {
      assert.equal(isIPAddress(ok), true, ok);
    }
  });

  it("rejects a leading-zero octet, a zone, a dotted IPv6 tail, a prefix and names", () => {
    for (const bad of ["192.0.2.01", "010.1.1.1", "fe80::1%eth0", "::ffff:1.2.3.4", "::1.2.3.4", "10.0.0.0/8", "foo.bar", "eth0", "", "  "]) {
      assert.equal(isIPAddress(bad), false, bad);
    }
  });

  it("refuses a leading or trailing space (the caller passes the normalized value)", () => {
    for (const bad of [" 192.0.2.1", "192.0.2.1 ", " 2001:db8::1", "2001:db8::1 "]) {
      assert.equal(isIPAddress(bad), false, bad);
    }
  });
});

describe("isIPPrefix", () => {
  it("takes an IPv4 or IPv6 prefix with no host bits (lab ip-prefix)", () => {
    for (const ok of ["10.0.0.0/8", "0.0.0.0/0", "2001:db8::/32", "::/0"]) assert.equal(isIPPrefix(ok), true, ok);
    for (const bad of [
      "10.0.0.1/8", "2001:db8::1/32", "10.0.0.1", "2001:db8::1", "::ffff:1.2.3.0/120", "",
      "10.0.0.0 /24", " 10.0.0.0/24", "2001:db8:: /32",
    ]) {
      assert.equal(isIPPrefix(bad), false, bad);
    }
  });
});

describe("isIPAddressOrFqdn", () => {
  it("takes an address or a host name", () => {
    for (const ok of ["192.0.2.1", "2001:db8::1", "salt.example.com", "master"]) assert.equal(isIPAddressOrFqdn(ok), true, ok);
    for (const bad of ["", "-bad", "a b", "fe80::1%eth0", " master ", " 192.0.2.1"]) {
      assert.equal(isIPAddressOrFqdn(bad), false, bad);
    }
  });
});

describe("isFqdn", () => {
  it("takes a letter or digit, then letters, digits, - and .", () => {
    for (const ok of ["a", "mirror.example.com", "host-1", "10.0.0.1"]) assert.equal(isFqdn(ok), true, ok);
    for (const bad of ["", "-a", ".a", "a b", "a_b", " a"]) assert.equal(isFqdn(bad), false, bad);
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

  it("keys malformed IPv6 text as itself, never as a valid address", () => {
    assert.equal(canonicalAddress("2001:db8::1::2"), "2001:db8::1::2");
    assert.notEqual(canonicalAddress("2001:db8::1::2"), canonicalAddress("2001:db8::1"));
    assert.equal(canonicalAddress(" FE80::1%eth0 "), "fe80:0:0:0:0:0:0:1%eth0");
    assert.equal(canonicalAddress("fe80:0::1%eth0"), canonicalAddress("FE80::1%eth0"));
    assert.equal(canonicalAddress("fe80::1::2%eth0"), "fe80::1::2%eth0");
    assert.equal(canonicalAddress("::ffff:1.2.3.4"), "::ffff:1.2.3.4");
    assert.equal(canonicalAddress("1:2:3:4:5:6:7:8:9"), "1:2:3:4:5:6:7:8:9");
  });

  it("keeps the prefix length and keys malformed text as itself", () => {
    assert.equal(canonicalPrefix("FF0E::/16"), canonicalPrefix("ff0e:0::/16"));
    assert.equal(canonicalPrefix("2001:DB8::/32"), "2001:db8:0:0:0:0:0:0/32");
    assert.notEqual(canonicalPrefix("2001:db8::/32"), canonicalPrefix("2001:db8::/48"));
    assert.equal(canonicalPrefix(" 10.0.0.0/8 "), "10.0.0.0/8");
    assert.equal(canonicalPrefix(" Bad "), "bad");
    assert.equal(canonicalPrefix("2001:db8::1::2/64"), "2001:db8::1::2/64");
  });

  it("keys a value with more than one / as itself", () => {
    assert.equal(canonicalPrefix("2001:DB8::1/64/7"), "2001:db8::1/64/7");
    assert.notEqual(canonicalPrefix("2001:db8::1/64/7"), canonicalPrefix("2001:db8::1/64"));
    assert.equal(canonicalPrefix("10.0.0.0/8/8"), "10.0.0.0/8/8");
  });
});

describe("keyed", () => {
  it("maps each compare key to the first trimmed text, skipping blanks", () => {
    const map = keyed([" 2001:DB8::1 ", "2001:db8:0::1", "", null, "10.0.0.1", "2001:db8::1::2"]);
    assert.deepEqual([...map.values()], ["2001:DB8::1", "10.0.0.1", "2001:db8::1::2"]);
    assert.equal(map.has(canonicalPrefix("2001:db8::1")), true);
  });
});

describe("isFamilyPrefix / isFamilyAddress", () => {
  it("accepts only network prefixes of the family the lab ipaddrcheck accepts", () => {
    assert.equal(isFamilyPrefix("10.0.0.0/24", "ipv4"), true);
    assert.equal(isFamilyPrefix("0.0.0.0/0", "ipv4"), true);
    assert.equal(isFamilyPrefix("10.0.0.1/24", "ipv4"), false);
    assert.equal(isFamilyPrefix("010.0.0.0/24", "ipv4"), false);
    assert.equal(isFamilyPrefix("10.0.0.0", "ipv4"), false);
    assert.equal(isFamilyPrefix("10.0.0.0/33", "ipv4"), false);
    assert.equal(isFamilyPrefix("10.0.0.0/08", "ipv4"), false);
    assert.equal(isFamilyPrefix(" 10.0.0.0/8 ", "ipv4"), false);
    assert.equal(isFamilyPrefix("2001:db8::/32", "ipv4"), false);
    assert.equal(isFamilyPrefix("2001:db8::/32", "ipv6"), true);
    assert.equal(isFamilyPrefix("2001:db8::/032", "ipv6"), false);
    assert.equal(isFamilyPrefix("::/0", "ipv6"), true);
    assert.equal(isFamilyPrefix("2001:db8::1/32", "ipv6"), false);
    assert.equal(isFamilyPrefix("2001:db8::/129", "ipv6"), false);
    assert.equal(isFamilyPrefix("2001:db8::", "ipv6"), false);
    assert.equal(isFamilyPrefix("10.0.0.0/24", "ipv6"), false);
  });

  it("accepts only addresses of the family", () => {
    assert.equal(isFamilyAddress("192.0.2.1", "ipv4"), true);
    assert.equal(isFamilyAddress("192.0.2.1", "ipv6"), false);
    assert.equal(isFamilyAddress("2001:db8::1", "ipv6"), true);
    assert.equal(isFamilyAddress("2001:db8::1", "ipv4"), false);
    assert.equal(isFamilyAddress(" 192.0.2.1", "ipv4"), false);
  });
});

// Each row run through the lab validators on 1.4 and 1.5.
describe("isIPAddressOrCidr", () => {
  it("takes an address, or one with a length and any host bits", () => {
    for (const ok of ["192.0.2.7", "2001:db8::1", "10.0.0.1/8", "0.0.0.0/0", "2001:db8::1/32", "::/0"]) {
      assert.equal(isIPAddressOrCidr(ok), true, ok);
    }
    const bad = ["10.0.0.0/08", "10.0.0.0/33", "010.0.0.0/8", "2001:db8::/032", "2001:db8::/129", "fe80::1%eth0/64",
      "::ffff:1.2.3.4/96", "10.0.0.0/", "/8", "10.0.0.0/8/8", "host.example", " 10.0.0.0/8", ""];
    for (const value of bad) assert.equal(isIPAddressOrCidr(value), false, value);
  });
});

describe("isIPAddressOrLinkLocal", () => {
  it("takes an address, or a link-local one with a zone", () => {
    for (const ok of ["192.0.2.1", "2001:db8::1", "fe80::1", "fe80::1%eth2", "FEBF::1%eth2.10"]) {
      assert.equal(isIPAddressOrLinkLocal(ok), true, ok);
    }
    const bad = ["fec0::1%eth2", "fe8::1%eth2", "192.0.2.1%eth2", "fe80::1%", "::ffff:192.0.2.1", "2001:db8::1%eth0", "10.0.0.0/8", ""];
    for (const value of bad) assert.equal(isIPAddressOrLinkLocal(value), false, value);
  });
});

describe("isIPAddressNotLinkLocal", () => {
  it("takes an address outside fe80::/10", () => {
    for (const ok of ["192.0.2.1", "169.254.0.1", "2001:db8::1", "fec0::1", "::"]) assert.equal(isIPAddressNotLinkLocal(ok), true, ok);
    for (const bad of ["fe80::1", "FEBF::1", "fe80::1%eth2", "192.0.2.1%eth2", "web.example", ""]) assert.equal(isIPAddressNotLinkLocal(bad), false, bad);
  });
});

it("the address-or-prefix checks take no host bits, zone or outer space", () => {
  for (const ok of ["192.0.2.1", "192.0.2.0/24"]) {
    assert.equal(isIPAddressOrPrefix(ok), true, ok);
    assert.equal(isFamilyAddressOrPrefix(ok, "ipv4"), true, ok);
    assert.equal(isFamilyAddressOrPrefix(ok, "ipv6"), false, ok);
    assert.equal(isIPv4AddressPrefixOrRange(ok), true, ok);
  }
  for (const ok of ["2001:db8::1", "2001:db8::/32"]) {
    assert.equal(isIPAddressOrPrefix(ok), true, ok);
    assert.equal(isFamilyAddressOrPrefix(ok, "ipv6"), true, ok);
    assert.equal(isFamilyAddressOrPrefix(ok, "ipv4"), false, ok);
    assert.equal(isIPv4AddressPrefixOrRange(ok), false, ok);
  }
  for (const bad of ["", " 192.0.2.1", "192.0.2.1/24", "192.0.2.0/024", "192.0.2.0/24/24", "2001:db8::1/32", "fe80::1%eth0", "a,b"]) {
    assert.equal(isIPAddressOrPrefix(bad), false, bad);
    assert.equal(isIPv4AddressPrefixOrRange(bad), false, bad);
  }
  assert.equal(isIPAddressOrPrefix("192.0.2.1-192.0.2.9"), false);
  assert.equal(isIPv4AddressPrefixOrRange("192.0.2.1-192.0.2.9"), true);
  assert.equal(isIPv4AddressPrefixOrRange("192.0.2.9-192.0.2.1"), false);
});
