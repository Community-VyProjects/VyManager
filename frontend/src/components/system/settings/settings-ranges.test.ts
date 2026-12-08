import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inRange, optionalInRange, rangeProblem } from "./settings-ranges";
import { TCP_MSS_BOUNDS } from "./advanced-form";
import { CONNTRACK_HASH_SIZE_RANGE } from "./log-flow-form";
import { AUTH_PORT_BOUNDS, LOGIN_TIMEOUT_BOUNDS } from "./login-form";

describe("inRange", () => {
  it("accepts only whole numbers inside the lab range", () => {
    for (const bad of ["1e2", "50.5", "-50", "+50", "47", "1461", "٥٠", "abc", ""]) {
      assert.equal(inRange(bad, TCP_MSS_BOUNDS), false, bad);
    }
    for (const good of ["48", "1460", " 100 "]) assert.equal(inRange(good, TCP_MSS_BOUNDS), true, good);
    assert.ok(inRange("1024", CONNTRACK_HASH_SIZE_RANGE));
    assert.ok(!inRange("1023", CONNTRACK_HASH_SIZE_RANGE));
    assert.ok(!inRange("1e4", CONNTRACK_HASH_SIZE_RANGE));
    assert.ok(!inRange("2048.5", CONNTRACK_HASH_SIZE_RANGE));
  });
});

describe("optionalInRange", () => {
  it("accepts blank and whole numbers inside the lab range", () => {
    assert.equal(optionalInRange("", LOGIN_TIMEOUT_BOUNDS), true);
    assert.equal(optionalInRange(" 5 ", LOGIN_TIMEOUT_BOUNDS), true);
    assert.equal(optionalInRange("604800", LOGIN_TIMEOUT_BOUNDS), true);
  });

  it("refuses values outside the range and anything but digits", () => {
    for (const text of ["4", "604801", "1e1", "2.5", "-5", "+5", "abc"]) {
      assert.equal(optionalInRange(text, LOGIN_TIMEOUT_BOUNDS), false, text);
    }
  });
});

describe("rangeProblem", () => {
  it("names the first filled field out of its range; blank fields pass", () => {
    assert.equal(rangeProblem([["a", "", { min: 1, max: 2 }]]), null);
    assert.deepEqual(rangeProblem([["a", "1", { min: 1, max: 2 }], ["b", "3", { min: 1, max: 2 }]]), {
      field: "b",
      min: 1,
      max: 2,
    });
    assert.deepEqual(
      rangeProblem([
        ["timeout", "10", LOGIN_TIMEOUT_BOUNDS],
        ["port", "70000", AUTH_PORT_BOUNDS],
      ]),
      { field: "port", min: 1, max: 65535 },
    );
    assert.deepEqual(rangeProblem([["a", "", TCP_MSS_BOUNDS], ["b", "2000", TCP_MSS_BOUNDS]]), {
      field: "b",
      min: 48,
      max: 1460,
    });
  });
});
