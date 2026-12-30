import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { changedNumberIssue, first, firstIssue, firstRangeIssue, isFieldRange, rangeIssue, saveIssue } from "./save-issue.ts";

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

  it("does not check a leaf the device serves no bounds for", () => {
    assert.equal(rangeIssue("portRange", "abc", undefined), null);
    assert.equal(rangeIssue("portRange", "abc", null), null);
  });
});

describe("firstRangeIssue", () => {
  const ranges = { port: PORT, size: { min: 0, max: 1024 } };

  it("names the first field outside its range and lets blank fields pass", () => {
    assert.equal(firstRangeIssue({ port: "", size: "" }, ranges), null);
    assert.equal(firstRangeIssue({ port: "80", size: "0" }, ranges), null);
    assert.deepEqual(firstRangeIssue({ port: "0", size: "2048" }, ranges), { problem: "rangeError", params: PORT, field: "port" });
    assert.deepEqual(firstRangeIssue({ port: "80", size: "2048" }, ranges), {
      problem: "rangeError",
      params: { min: 0, max: 1024 },
      field: "size",
    });
  });

  it("does not check a field that has no range", () => {
    const served: Partial<typeof ranges> = { size: ranges.size };
    assert.equal(firstRangeIssue({ port: "abc", size: "1" }, served), null);
    assert.equal(firstRangeIssue({ port: "abc", size: "2048" }, { port: undefined, ...served })?.field, "size");
  });
});

describe("changedNumberIssue", () => {
  it("checks only what the edit changed", () => {
    const ranges = { port: PORT };
    assert.equal(changedNumberIssue({ port: "99999" }, { port: "99999" }, ranges), null);
    assert.equal(changedNumberIssue({ port: "99999" }, { port: "" }, ranges), null);
    assert.equal(changedNumberIssue({ port: "80" }, { port: "0" }, ranges)?.field, "port");
  });
});

describe("first", () => {
  it("is the first result that is set, in order", () => {
    const late = saveIssue("b");
    assert.equal(first(null, late, saveIssue("c")), late);
    assert.equal(first(null, null), null);
  });
});

describe("firstIssue", () => {
  it("stops at the first check that finds one", () => {
    const ran: string[] = [];
    const check = (name: string, issue: string | null) => () => {
      ran.push(name);
      return issue;
    };
    assert.equal(firstIssue(check("a", null), check("b", "bad"), check("c", "worse")), "bad");
    assert.deepEqual(ran, ["a", "b"]);
    assert.equal(firstIssue(check("a", null)), null);
  });
});

describe("isFieldRange", () => {
  it("knows the problems the form has a label for, and no inherited name", () => {
    const labels = { portRange: "Port" };
    assert.equal(isFieldRange(labels, "portRange" as "portRange" | "nameRequired"), true);
    assert.equal(isFieldRange(labels, "nameRequired" as "portRange" | "nameRequired"), false);
    assert.equal(isFieldRange(labels, "toString" as "portRange" | "toString"), false);
  });
});
