import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ADJUST_MSS_RANGE,
  CLAMP_MSS_TO_PMTU,
  adjustMssMode,
  adjustMssProblem,
  adjustMssValid,
} from "./adjust-mss";

describe("adjustMssMode", () => {
  it("reads unset, the keyword, and anything else as a typed number", () => {
    assert.equal(adjustMssMode(""), "none");
    assert.equal(adjustMssMode("  "), "none");
    assert.equal(adjustMssMode(CLAMP_MSS_TO_PMTU), "keyword");
    assert.equal(adjustMssMode(` ${CLAMP_MSS_TO_PMTU} `), "keyword");
    assert.equal(adjustMssMode("1400"), "custom");
    assert.equal(adjustMssMode("clamp"), "custom");
  });
});

describe("adjustMssValid", () => {
  it("accepts unset, the keyword and the committed range", () => {
    for (const v of ["", CLAMP_MSS_TO_PMTU, "536", "1400", "65534", " 1400 "]) {
      assert.equal(adjustMssValid(v), true, v);
    }
  });

  it("rejects 65535 (fails at apply on both labs), out-of-range and non-numeric text", () => {
    for (const v of ["535", "65535", "0", "-1", "1e3", "14 00", "clamp", "1400.5"]) {
      assert.equal(adjustMssValid(v), false, v);
    }
  });

  it("serves the bounds a commit reaches", () => {
    assert.deepEqual(ADJUST_MSS_RANGE, { min: 536, max: 65534 });
  });

});

describe("adjustMssProblem", () => {
  it("passes what adjustMssValid accepts", () => {
    for (const v of ["", CLAMP_MSS_TO_PMTU, "536", "65534"]) assert.equal(adjustMssProblem(v, "ipAdjustMssRange"), null, v);
  });

  it("names the range and the keyword under the caller's key", () => {
    for (const v of ["535", "65535", "clamp"]) {
      assert.deepEqual(adjustMssProblem(v, "ipv6AdjustMssRange"), {
        key: "ipv6AdjustMssRange",
        values: { min: 536, max: 65534, keyword: CLAMP_MSS_TO_PMTU },
      }, v);
    }
  });
});
