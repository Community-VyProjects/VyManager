import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { randomHex } from "./random-hex";

describe("random hex", () => {
  it("is two lowercase hex digits for each byte the generator filled", () => {
    assert.equal(randomHex(4, (bytes) => bytes.forEach((_, index) => (bytes[index] = index * 16 + index))), "00112233");
    assert.equal(randomHex(2, (bytes) => bytes.fill(255)), "ffff");
    assert.equal(randomHex(0), "");
  });

  it("comes from the browser's generator when none is given", () => {
    const first = randomHex(32);
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.notEqual(first, randomHex(32));
  });
});

describe("one random-hex helper", () => {
  const SRC = fileURLToPath(new URL("..", import.meta.url));
  const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(sep).join("/"))
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.ts$/.test(file));

  it("no other source file reads the browser's generator itself", () => {
    assert.equal(sources.length > 500, true);
    const own = sources.filter((file) => readFileSync(join(SRC, file), "utf8").includes("getRandomValues"));
    assert.deepEqual(own, ["lib/random-hex.ts"]);
  });
});
