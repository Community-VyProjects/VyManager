import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { replaceAt } from "./replace-at.ts";

describe("replaceAt", () => {
  it("changes one row and keeps the others", () => {
    const rows = [{ name: "a", port: "1" }, { name: "b", port: "2" }];
    const next = replaceAt(rows, 1, { port: "3" });
    assert.deepEqual(next, [{ name: "a", port: "1" }, { name: "b", port: "3" }]);
    assert.equal(next[0], rows[0]);
    assert.equal(rows[1].port, "2");
    assert.deepEqual(replaceAt(rows, 5, { port: "3" }), rows);
  });
});
