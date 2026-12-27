import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { safeIndex } from "./utils";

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

    // Nothing is left counted: the next index starts with two reads again.
    const next = [safeIndex("a", async () => []), safeIndex("b", async () => [])];
    assert.deepEqual(await Promise.all(next), [[], []]);
  });
});
