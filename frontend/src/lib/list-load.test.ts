import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listIsCurrent, listRead, listReadFailed, type ListLoad } from "./list-load";

describe("a list read", () => {
  it("answers with its rows and no error", () => {
    assert.deepEqual(listRead(2, ["a", "b"]), { reload: 2, rows: ["a", "b"], error: null });
  });

  it("keeps the last good rows when a later read fails", () => {
    const good = listRead(1, ["a", "b"]);
    const failed = listReadFailed<string>(2, "Backend down")(good);
    assert.deepEqual(failed, { reload: 2, rows: ["a", "b"], error: "Backend down" });
    assert.equal(failed.rows, good.rows);
    // A second failure still has them.
    assert.deepEqual(listReadFailed<string>(3, "Still down")(failed).rows, ["a", "b"]);
  });

  it("has no rows when the first read fails", () => {
    assert.deepEqual(listReadFailed<string>(0, "Refused")(null), { reload: 0, rows: [], error: "Refused" });
  });

  it("drops a row only when a read that succeeded no longer lists it", () => {
    let load: ListLoad<string> | null = listRead(0, ["a", "b"]);
    load = listReadFailed<string>(1, "Backend down")(load);
    assert.equal(load.rows.includes("b"), true);
    load = listRead(2, ["a"]);
    assert.equal(load.rows.includes("b"), false);
  });

  it("is current only after a read that succeeded", () => {
    assert.equal(listIsCurrent(null), false);
    assert.equal(listIsCurrent(listRead(0, [])), true);
    assert.equal(listIsCurrent(listReadFailed<string>(1, "Refused")(listRead(0, ["a"]))), false);
  });
});
