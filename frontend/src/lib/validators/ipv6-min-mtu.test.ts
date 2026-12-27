import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IPV6_MIN_MTU, saveNeedsIpv6Off, type Ipv6MtuForm } from "./ipv6-min-mtu";

const form = (patch: Partial<Omit<Ipv6MtuForm, "ipv6">> = {}, ipv6: Partial<Ipv6MtuForm["ipv6"]> = {}): Ipv6MtuForm => ({
  mtu: String(IPV6_MIN_MTU - 1),
  addresses: [],
  ...patch,
  ipv6: {
    address_eui64: [],
    address_autoconf: false,
    address_no_default_link_local: true,
    address_interface_identifier: "",
    ...ipv6,
  },
});

describe("saveNeedsIpv6Off", () => {
  it("refuses a low MTU while any leaf keeps IPv6 on", () => {
    assert.equal(saveNeedsIpv6Off(null, form()), false);
    assert.equal(saveNeedsIpv6Off(null, form({ addresses: ["192.0.2.1/24", "dhcp"] })), false);
    assert.equal(saveNeedsIpv6Off(null, form({ mtu: String(IPV6_MIN_MTU) }, { address_autoconf: true })), false);
    assert.equal(saveNeedsIpv6Off(null, form({ mtu: "" }, { address_autoconf: true })), false);
    const on = [
      form({}, { address_no_default_link_local: false }),
      form({ addresses: ["2001:db8::1/64"] }),
      form({ addresses: ["dhcpv6"] }),
      form({}, { address_autoconf: true }),
      form({}, { address_eui64: ["2001:db8::/64"] }),
      form({}, { address_interface_identifier: "::9" }),
    ];
    for (const f of on) assert.equal(saveNeedsIpv6Off(null, f), true, JSON.stringify(f));
  });

  it("leaves a stored state alone until the save changes one of its leaves", () => {
    const stored = form({}, { address_autoconf: true });
    assert.equal(saveNeedsIpv6Off(stored, form({}, { address_autoconf: true })), false);
    assert.equal(saveNeedsIpv6Off(stored, form({ mtu: "1000" }, { address_autoconf: true })), true);
    assert.equal(saveNeedsIpv6Off(stored, form()), false);
  });
});
