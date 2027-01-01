import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FLOWLABEL_BOUNDS, FLOWLABEL_INHERIT, FLOWLABEL_MAX, FLOWLABEL_RE, isFlowlabel } from "./flowlabel";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";

describe("flowlabel", () => {
  it("takes what the lab regex takes", () => {
    for (const good of ["0", "99", "089", "fffff", "FFFFF", "0xfffff", "0x0fffff", "0fffff"]) {
      assert.ok(FLOWLABEL_RE.test(good), good);
      assert.ok(isFlowlabel(good, []), good);
    }
    for (const bad of ["", "0x100000", "100000", "00fffff", "0x", "-1", "g", "1.5", " 1", "Inherit", CUSTOM_UNTYPED]) {
      assert.ok(!FLOWLABEL_RE.test(bad), bad);
      assert.ok(!isFlowlabel(bad, [FLOWLABEL_INHERIT]), bad);
    }
  });

  it("takes a served keyword beside a value, the regex alone does not", () => {
    assert.ok(isFlowlabel(FLOWLABEL_INHERIT, [FLOWLABEL_INHERIT]));
    assert.ok(!isFlowlabel(FLOWLABEL_INHERIT, []));
    assert.ok(!FLOWLABEL_RE.test(FLOWLABEL_INHERIT));
  });

  it("names bounds the regex takes, the top one the largest", () => {
    assert.deepEqual(FLOWLABEL_BOUNDS, { min: "0x0", max: "0xfffff" });
    assert.ok(FLOWLABEL_RE.test(FLOWLABEL_BOUNDS.min) && FLOWLABEL_RE.test(FLOWLABEL_BOUNDS.max));
    assert.ok(!FLOWLABEL_RE.test(`0x${(FLOWLABEL_MAX + 1).toString(16)}`));
  });
});
