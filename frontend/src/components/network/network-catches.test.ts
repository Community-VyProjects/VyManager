import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so `err instanceof Error ? err.message : fallback` never
// shows what the backend answered. These catches use caughtMessage or answeredMessage instead.
const sources = [
  ...readdirSync("src/components/network")
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `src/components/network/${name}`),
  "src/app/network/nat/page.tsx",
];

describe("the network screens' catches", () => {
  it("do not read an Error's message inline", () => {
    const inline: string[] = [];
    for (const path of sources) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/instanceof\s+Error\s*\?\s*[\w.]+\.message\b/g)) {
        inline.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
    assert.deepEqual(inline, []);
  });
});
