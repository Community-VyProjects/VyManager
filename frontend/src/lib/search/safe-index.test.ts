import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dropWaitingReads, safeIndex } from "./utils";

// A browser holds six HTTP/1.1 connections to a site. The index reads some 55 configs on a page
// load: sent at once to a router that does not answer, they kept the permission read waiting for minutes.

describe("safeIndex", () => {
  it("keeps to two reads at a time, and asks every source though some fail", async (t) => {
    t.mock.method(console, "warn", () => {});
    const asked: number[] = [];
    const settle: (() => void)[] = [];
    const all = Promise.all(
      Array.from({ length: 7 }, (_, source) =>
        safeIndex(`source-${source}`, () => {
          asked.push(source);
          return new Promise((resolve, reject) => {
            settle.push(() => (source % 2 ? reject(new Error("no answer")) : resolve([])));
          });
        })
      )
    );

    for (let answered = 0; answered < 7; answered += 1) {
      await new Promise(setImmediate);
      assert.equal(asked.length, Math.min(answered + 2, 7), `after ${answered} answers`);
      settle[answered]();
    }
    assert.deepEqual(await all, Array(7).fill([]));
    assert.deepEqual(asked, [0, 1, 2, 3, 4, 5, 6]);

    // The count is back to nothing: the next index starts with two reads again, no more and no less.
    const begun: (() => void)[] = [];
    const next = [1, 2, 3, 4].map(() =>
      safeIndex("next", () => new Promise((resolve) => begun.push(() => resolve([]))))
    );
    await new Promise(setImmediate);
    assert.equal(begun.length, 2);
    for (let answered = 0; answered < 4; answered += 1) {
      begun[answered]();
      await new Promise(setImmediate);
    }
    await Promise.all(next);
  });

  it("gives up the sources still waiting, and keeps the two reads under way counted", async () => {
    const asked: string[] = [];
    const settle: (() => void)[] = [];
    const read = (label: string) =>
      safeIndex(label, () => {
        asked.push(label);
        return new Promise((resolve) => settle.push(() => resolve([])));
      });

    const old = ["old-1", "old-2", "old-3", "old-4"].map(read);
    dropWaitingReads();
    const next = ["new-1", "new-2"].map(read);
    await new Promise(setImmediate);
    assert.deepEqual(asked, ["old-1", "old-2"]);
    assert.deepEqual(await Promise.all(old.slice(2)), [[], []]);

    settle[0]();
    settle[1]();
    await Promise.all(old);
    await new Promise(setImmediate);
    assert.deepEqual(asked, ["old-1", "old-2", "new-1", "new-2"]);
    settle[2]();
    settle[3]();
    await Promise.all(next);
  });
});
