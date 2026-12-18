import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure. The NHRP, OpenFabric and MPLS screens use
// caughtMessage instead. OpenfabricFormFields.tsx is left to #1948.
const DIRS = ["nhrp", "openfabric", "mpls"];
const LEFT = new Set(["src/components/openfabric/OpenfabricFormFields.tsx"]);
const sources = DIRS.flatMap((dir) =>
  readdirSync(`src/components/${dir}`)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `src/components/${dir}/${name}`),
).filter((path) => !LEFT.has(path));

describe("the NHRP, OpenFabric and MPLS screens' catches", () => {
  it("do not read the thrown message themselves", () => {
    const inline: string[] = [];
    for (const path of sources) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message/g)) {
        inline.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
    assert.deepEqual(inline, []);
  });
});
