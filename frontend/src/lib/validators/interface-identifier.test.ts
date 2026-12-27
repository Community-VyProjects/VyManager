import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isInterfaceIdentifier } from "./interface-identifier";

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
