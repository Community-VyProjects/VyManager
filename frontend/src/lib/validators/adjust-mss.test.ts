import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CLAMP_MSS_TO_PMTU, adjustMssProblem, adjustMssValid } from "./adjust-mss";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";

const RANGE = { min: 600, max: 700 };
const KEYWORDS = [CLAMP_MSS_TO_PMTU, "other"];

describe("adjustMssValid", () => {
  it("accepts unset, a served keyword and the served range", () => {
    for (const v of ["", CLAMP_MSS_TO_PMTU, "other", " other ", "600", "650", "700", " 650 "]) {
      assert.equal(adjustMssValid(v, RANGE, KEYWORDS), true, v);
    }
  });

  it("rejects a keyword not served, out-of-range and non-numeric text", () => {
    for (const v of ["599", "701", "0", "-1", "6e2", "6 50", "clamp", "650.5", CUSTOM_UNTYPED]) {
      assert.equal(adjustMssValid(v, RANGE, KEYWORDS), false, v);
    }
    assert.equal(adjustMssValid(CLAMP_MSS_TO_PMTU, RANGE, ["other"]), false);
  });
});

describe("adjustMssProblem", () => {
  it("names the served range and keywords under the caller's key, or nothing for a value they take", () => {
    for (const v of ["", "650", "other"]) assert.equal(adjustMssProblem(v, "ipAdjustMssInvalid", RANGE, ["other"]), null, v);
    for (const v of ["1400", CLAMP_MSS_TO_PMTU, CUSTOM_UNTYPED]) {
      assert.deepEqual(adjustMssProblem(v, "ipv6AdjustMssInvalid", RANGE, ["other"]), {
        key: "ipv6AdjustMssInvalid",
        values: RANGE,
        lists: { keywords: ["other"] },
      }, v);
    }
  });
});
