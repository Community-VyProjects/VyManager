import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withPendingEntry } from "./host-mapping-form";

describe("withPendingEntry", () => {
  it("adds an IP typed but not added with +", () => {
    assert.deepEqual(withPendingEntry([], " 10.0.0.1 "), ["10.0.0.1"]);
  });

  it("appends to IPs already added", () => {
    assert.deepEqual(withPendingEntry(["10.0.0.1"], "10.0.0.2"), ["10.0.0.1", "10.0.0.2"]);
  });

  it("returns the same list when the field is empty", () => {
    const list = ["10.0.0.1"];
    assert.equal(withPendingEntry(list, "  "), list);
  });

  it("does not duplicate a value already in the list", () => {
    const list = ["10.0.0.1"];
    assert.equal(withPendingEntry(list, "10.0.0.1"), list);
  });

  it("leaves an empty list empty, so the IP-required check still fires", () => {
    assert.deepEqual(withPendingEntry([], ""), []);
  });
});
