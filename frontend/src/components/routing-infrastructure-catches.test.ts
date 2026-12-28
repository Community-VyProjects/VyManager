import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

const DIRS = ["rip", "ripng", "babel", "bfd", "rpki", "traffic-engineering", "ospf", "ospfv3", "routing", "failover"];
const sources = [
  ...DIRS.flatMap((dir) =>
    readdirSync(`src/components/${dir}`)
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => `src/components/${dir}/${name}`),
  ),
  // The static routes page hosts the routing/ dialogs and confirms its deletes itself.
  "src/app/routing/static-failover/static-routes/page.tsx",
];

describe("the RIP, RIPng, Babel, BFD, RPKI, Traffic Engineering, OSPF, OSPFv3, static route and failover screens", () => {
  it("show their errors through the shared error line", () => {
    const styled: string[] = [];
    for (const path of sources) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/<(p|span|div|pre)\b[^>]*\btext-destructive\b[^>]*>\s*\{/g)) {
        styled.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
    assert.deepEqual(styled, []);
  });
});
