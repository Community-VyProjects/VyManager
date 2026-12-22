import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; the QoS screens use caughtMessage instead. Their
// error lines are the shared FormErrorLine, not a hand-styled block.
const DIR = "src/components/qos";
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

describe("the QoS screens' catches", () => {
  it("finds the screens", () => {
    assert.ok(sources.includes(`${DIR}/QoSContent.tsx`));
    assert.ok(sources.length >= 10);
  });

  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message/g), []);
  });

  it("render errors through the shared error line", () => {
    // Red icon buttons carry `hover:text-destructive`; an error text is a tag styled red by itself.
    assert.deepEqual(lines(/bg-destructive\/10|<(?:p|span|div)\b[^>]*\btext-destructive\b/g), []);
  });
});
