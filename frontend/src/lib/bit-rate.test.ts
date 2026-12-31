import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { formatBitRate } from "./bit-rate";

describe("a bit rate", () => {
  const cases: [number | null | undefined, string][] = [
    [undefined, "—"], [null, "—"], [0, "0 bps"], [-5, "0 bps"], [NaN, "0 bps"], [Infinity, "0 bps"],
    [1, "1 bps"], [999, "999 bps"], [1_000, "1.00 Kbps"], [1_500_000, "1.50 Mbps"], [15_250_000, "15.3 Mbps"], [150_000_000, "150 Mbps"],
    [9_996_000, "10.0 Mbps"], [999_600, "1.00 Mbps"], [2.5e9, "2.50 Gbps"], [3e12, "3.00 Tbps"], [5e15, "5000 Tbps"],
  ];
  for (const [bps, text] of cases) it(`${bps} is ${text}`, () => assert.equal(formatBitRate(bps), text));
});

describe("every traffic graph and rate", () => {
  const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"))
    .map((name) => ({ name, source: readFileSync(join("src", name), "utf8") }));

  it("scales bits per second in one place", () => {
    const own = sources.filter(({ source }) => /["`} ](?:[KMGk]bps|[kKMG]bit\/s)[`"]/.test(source) && /toFixed|toPrecision/.test(source));
    assert.deepEqual(own.map(({ name }) => name), [join("lib", "bit-rate.ts")]);
  });

  it("draws in the theme's colors", () => {
    const graphs = sources.filter(({ source }) => /from "recharts"|<polyline/.test(source));
    assert.ok(graphs.length >= 3);
    for (const { name, source } of graphs) {
      assert.doesNotMatch(source, /(?:stroke|fill|stopColor)[=:]\s*["{]*#[0-9a-f]{3,8}/i, name);
      assert.match(source, /from "@\/lib\/traffic-colors"/, name);
    }
  });
});
