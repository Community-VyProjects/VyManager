import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMacAddress, isMulticastMac } from "./mac-address.ts";

describe("isMacAddress", () => {
  it("takes six colon-separated hex pairs", () => {
    for (const ok of ["00:11:22:33:44:55", "aa:BB:cc:DD:ee:FF"]) assert.equal(isMacAddress(ok), true, ok);
  });

  it("rejects another separator, a short or long value and blanks", () => {
    for (const bad of ["00-11-22-33-44-55", "0011.2233.4455", "00:11:22:33:44", "00:11:22:33:44:55:66", "0:11:22:33:44:55", "gg:11:22:33:44:55", "", " 00:11:22:33:44:55"]) {
      assert.equal(isMacAddress(bad), false, bad);
    }
  });
});

describe("isMulticastMac", () => {
  it("is the group bit of the first octet", () => {
    for (const mac of ["01:00:5e:00:00:01", "33:33:00:00:00:01", "FF:FF:FF:FF:FF:FF", "03:00:00:00:00:00"]) {
      assert.equal(isMulticastMac(mac), true, mac);
    }
    for (const mac of ["00:11:22:33:44:55", "02:00:00:00:00:01", "FE:00:00:00:00:00"]) {
      assert.equal(isMulticastMac(mac), false, mac);
    }
  });
});
