import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOspfAreaId } from "./ospf-area-id";

const RANGE = { min: 0, max: 4294967295 };

describe("isOspfAreaId", () => {
  it("takes a decimal in range or an IPv4 address", () => {
    for (const id of ["0", "1", "01", "4294967295", "0.0.0.0", "192.0.2.1"]) assert.equal(isOspfAreaId(id, RANGE), true, id);
  });

  it("refuses anything else", () => {
    for (const id of ["64e", "1e3", "2.5", "-1", "4294967296", "1.2.3", "1.2.3.256", "area"]) {
      assert.equal(isOspfAreaId(id, RANGE), false, id);
    }
  });

  it("still needs a whole number or an address when no range is served", () => {
    assert.equal(isOspfAreaId("5", null), true);
    assert.equal(isOspfAreaId("5x", null), false);
  });
});
