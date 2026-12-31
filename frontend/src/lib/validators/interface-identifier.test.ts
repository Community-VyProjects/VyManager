import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isInterfaceIdentifier, isPppInterfaceId } from "./interface-identifier";

describe("isInterfaceIdentifier", () => {
  it("takes :: followed by one to four hex groups", () => {
    for (const value of ["::1", "::a:b", "::A:b:C:d", "::ffff:0:0:1"]) {
      assert.equal(isInterfaceIdentifier(value), true, value);
    }
  });

  it("rejects everything else", () => {
    for (const value of ["", "::", "1::1", "::1:2:3:4:5", "::12345", "::g", "::1:", ":1", "::1/64"]) {
      assert.equal(isInterfaceIdentifier(value), false, value);
    }
  });

  it("refuses a leading or trailing space (the caller passes the normalized value)", () => {
    for (const value of [" ::1", "::1 ", " ::1 "]) assert.equal(isInterfaceIdentifier(value), false, value);
  });
});

it("isPppInterfaceId takes a keyword of the leaf or four digit groups", () => {
  for (const ok of ["random", "0:0:0:1", "1:22:333:4444"]) assert.equal(isPppInterfaceId(ok, ["random"]), true, ok);
  for (const bad of ["", "ipv4-addr", "0:0:1", "0:0:0:1:2", "a:0:0:1", "0:0:0:1\n"]) {
    assert.equal(isPppInterfaceId(bad, ["random"]), false, bad);
  }
});
