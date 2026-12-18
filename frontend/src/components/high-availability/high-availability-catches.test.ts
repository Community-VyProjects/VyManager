import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; the high availability screens use caughtMessage instead. Their
// error lines are the shared FormErrorLine, not a hand-copied block.
const DIR = "src/components/high-availability";
const sources = readdirSync(DIR)
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => `${DIR}/${name}`);

const lines = (pattern: RegExp) => {
  const found: string[] = [];
  for (const path of sources) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

describe("the high availability screens' catches", () => {
  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message/g), []);
  });

  it("render errors through the shared error line", () => {
    assert.deepEqual(lines(/bg-destructive\/10 border border-destructive\/20/g), []);
  });
});
