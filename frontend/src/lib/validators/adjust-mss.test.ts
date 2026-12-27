import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ADJUST_MSS_RANGE,
  CLAMP_MSS_TO_PMTU,
  adjustMssProblem,
  adjustMssValid,
  servedAdjustMssProblem,
} from "./adjust-mss";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";

describe("adjustMssValid", () => {
  it("accepts unset, the keyword and the committed range", () => {
    for (const v of ["", CLAMP_MSS_TO_PMTU, "536", "1400", "65534", " 1400 "]) {
      assert.equal(adjustMssValid(v), true, v);
    }
  });

  it("rejects 65535 (fails at apply on both labs), out-of-range and non-numeric text", () => {
    for (const v of ["535", "65535", "0", "-1", "1e3", "14 00", "clamp", "1400.5", CUSTOM_UNTYPED]) {
      assert.equal(adjustMssValid(v), false, v);
    }
  });

  it("serves the bounds a commit reaches", () => {
    assert.deepEqual(ADJUST_MSS_RANGE, { min: 536, max: 65534 });
  });

  it("takes the range and keywords a type serves in place of the shared ones", () => {
    const served = [{ min: 600, max: 700 }, ["other"]] as const;
    for (const v of ["", "600", "700", " other "]) assert.equal(adjustMssValid(v, ...served), true, v);
    for (const v of ["599", "701", CLAMP_MSS_TO_PMTU]) assert.equal(adjustMssValid(v, ...served), false, v);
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

describe("servedAdjustMssProblem", () => {
  it("names the served range and keywords, or nothing for a value they take", () => {
    const range = { min: 600, max: 700 };
    for (const v of ["", "650", "other"]) assert.equal(servedAdjustMssProblem(v, "ipAdjustMssInvalid", range, ["other"]), null, v);
    for (const v of ["1400", CLAMP_MSS_TO_PMTU, CUSTOM_UNTYPED]) {
      assert.deepEqual(servedAdjustMssProblem(v, "ipAdjustMssInvalid", range, ["other"]), {
        key: "ipAdjustMssInvalid",
        values: range,
        lists: { keywords: ["other"] },
      }, v);
    }
  });
});
