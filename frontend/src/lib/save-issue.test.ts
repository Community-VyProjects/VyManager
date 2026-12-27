import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rangeIssue, saveIssue } from "./save-issue.ts";

const PORT = { min: 1, max: 65535 };

describe("saveIssue", () => {
  it("carries the key and the values its message names", () => {
    assert.deepEqual(saveIssue("macRequired"), { problem: "macRequired", params: {} });
    assert.deepEqual(saveIssue("vlanInvalid", { vlan: "0", min: 1, max: 4094 }), {
      problem: "vlanInvalid",
      params: { vlan: "0", min: 1, max: 4094 },
    });
  });
});

describe("rangeIssue", () => {
  it("passes an empty value and a whole number inside the range", () => {
    assert.equal(rangeIssue("portRange", "", PORT), null);
    assert.equal(rangeIssue("portRange", "  ", PORT), null);
    assert.equal(rangeIssue("portRange", null, PORT), null);
    assert.equal(rangeIssue("portRange", undefined, PORT), null);
    assert.equal(rangeIssue("portRange", "1", PORT), null);
    assert.equal(rangeIssue("portRange", " 65535 ", PORT), null);
  });

  it("names the bounds of a value outside the range or not a whole number", () => {
    const expected = { problem: "portRange", params: { min: 1, max: 65535 } };
    assert.deepEqual(rangeIssue("portRange", "0", PORT), expected);
    assert.deepEqual(rangeIssue("portRange", "65536", PORT), expected);
    assert.deepEqual(rangeIssue("portRange", "-1", PORT), expected);
    assert.deepEqual(rangeIssue("portRange", "1.5", PORT), expected);
    assert.deepEqual(rangeIssue("portRange", "1812x", PORT), expected);
  });

  it("adds the extra values, such as the row", () => {
    assert.deepEqual(rangeIssue("maskRange", "200", { min: 48, max: 128 }, { prefix: "2001:db8::/48" }), {
      problem: "maskRange",
      params: { min: 48, max: 128, prefix: "2001:db8::/48" },
    });
  });
});
