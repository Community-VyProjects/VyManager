import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AFI_NAME_KEYS, afiNameKey, formatUnknownAfi, statusAfiNameKey } from "./afi-name";

describe("afiNameKey", () => {
  it("round-trips every catalog key and rejects the underscore form", () => {
    for (const afi of AFI_NAME_KEYS) {
      assert.equal(afiNameKey(afi), afi);
      assert.equal(afiNameKey(afi.replaceAll("-", "_")), null);
    }
  });
});

describe("statusAfiNameKey", () => {
  it("names every family the live status sends by its catalog key", () => {
    // The keys FRR's summary arrives under on both labs (LAB_FAMILIES in backend/tests/test_bgp_status.py).
    const sent = [
      "ipv4_unicast", "ipv4_multicast", "ipv4_vpn", "ipv4_labeled_unicast", "ipv4_flowspec",
      "ipv6_unicast", "ipv6_multicast", "ipv6_vpn", "ipv6_labeled_unicast", "ipv6_flowspec", "l2_vpn_evpn",
    ];
    assert.deepEqual(sent.map(statusAfiNameKey).sort(), [...AFI_NAME_KEYS].sort());
    assert.equal(statusAfiNameKey("l2_vpn_evpn"), "l2vpn-evpn");
    assert.equal(statusAfiNameKey("ipv4_srte"), null);
  });
});

describe("formatUnknownAfi", () => {
  it("keeps the previous heading for a token that is not in the catalog", () => {
    assert.equal(formatUnknownAfi("ipv4-unicast"), "Ipv4-Unicast");
    assert.equal(formatUnknownAfi("ipv4_unicast"), "Ipv4 Unicast");
  });
});
