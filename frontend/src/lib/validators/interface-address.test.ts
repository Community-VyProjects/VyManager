import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ipv6Network, ipv6NetworkBelowHostRoute, isInterfaceAddress } from "./interface-address";

// `/usr/libexec/vyos/validators/interface-address` on the 1.5 lab: true = exit 0 (accepted).
const LAB: [string, boolean][] = [
  ["192.0.2.1/24", true],
  ["192.0.2.0/24", false],
  ["10.0.0.0/31", true],
  ["10.0.0.255/31", true],
  ["10.0.0.3/30", false],
  ["224.0.0.1/24", false],
  ["239.1.1.1/32", false],
  ["255.255.255.255/32", false],
  ["0.0.0.0/32", false],
  ["0.0.0.1/8", false],
  ["127.0.0.1/8", true],
  ["240.0.0.1/24", true],
  ["169.254.1.1/16", true],
  ["192.0.2.1/0", true],
  ["10.0.0.1/1", true],
  ["1.2.3.4/32", true],
  ["::/0", false],
  ["::/128", true],
  ["::/1", true],
  ["::1/128", false],
  ["::1/64", true],
  ["::2/128", true],
  ["ff02::1/64", false],
  ["fe80::1/64", true],
  ["2001:db8::/64", true],
  ["2001:db8::1/64", true],
  ["2001:db8::1/0", true],
  ["2001:db8::1/128", true],
  ["::ffff:1.2.3.4/96", false],
  ["::ffff:1.2.3.4/128", false],
  ["::ffff:102:304/128", true],
  ["255.255.255.255/31", true],
  ["255.255.255.254/31", true],
  ["::1.2.3.4/96", false],
  ["2001:db8::1.2.3.4/64", false],
];

describe("isInterfaceAddress", () => {
  it("matches the 1.5 lab validator on every checked row", () => {
    for (const [value, accepted] of LAB) assert.equal(isInterfaceAddress(value), accepted, value);
  });

  it("refuses bad format", () => {
    for (const value of [
      "", "192.0.2.1", "192.0.2.1/", "192.0.2.1/33", "192.0.2.1/024", "010.0.0.1/8", "192.0.2.256/24",
      " 192.0.2.1/24", "2001:db8::1/129", "2001:db8::1", "fe80::1%eth0/64", "2001:db8:::1/64", "dhcp",
    ]) {
      assert.equal(isInterfaceAddress(value), false, value);
    }
  });

  it("refuses IPv6 multicast in upper case and the expanded loopback host", () => {
    assert.equal(isInterfaceAddress("FF02::1/64"), false);
    assert.equal(isInterfaceAddress("0:0:0:0:0:0:0:1/128"), false);
    assert.equal(isInterfaceAddress("0:0:0:0:0:0:0:1/127"), true);
  });
});

describe("ipv6Network", () => {
  it("returns the prefix of an IPv6 address whose host bits are all zero", () => {
    assert.deepEqual(ipv6Network("2001:db8:5::/64"), { prefix: 64 });
    assert.deepEqual(ipv6Network("2001:db8:5::/127"), { prefix: 127 });
    assert.deepEqual(ipv6Network("2001:db8:5::1/128"), { prefix: 128 });
  });

  it("returns null for a host address, IPv4, and a value without a prefix", () => {
    for (const value of ["2001:db8::5/64", "2001:db8:5::1/127", "192.0.2.0/24", "2001:db8::"]) {
      assert.equal(ipv6Network(value), null, value);
    }
  });
});

describe("ipv6NetworkBelowHostRoute", () => {
  it("is an IPv6 network address below /127, never a /127 pair, a host or IPv4", () => {
    for (const value of ["2001:db8:5::/64", "2001:db8::/126", "::/0"]) assert.equal(ipv6NetworkBelowHostRoute(value), true, value);
    for (const value of ["2001:db8:5::/127", "2001:db8::5/64", "2001:db8::1/128", "192.0.2.0/24"]) {
      assert.equal(ipv6NetworkBelowHostRoute(value), false, value);
    }
  });
});
