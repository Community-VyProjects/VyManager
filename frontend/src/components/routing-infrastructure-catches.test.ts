import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure. The NHRP, OpenFabric, MPLS, RIP, RIPng, Babel, BFD, RPKI,
// Traffic Engineering, OSPF, OSPFv3, static route and failover screens use caughtMessage instead.
// OpenfabricFormFields.tsx is left to #1948.
const DIRS = [
  "nhrp",
  "openfabric",
  "mpls",
  "rip",
  "ripng",
  "babel",
  "bfd",
  "rpki",
  "traffic-engineering",
  "ospf",
  "ospfv3",
  "routing",
  "failover",
];
const LEFT = new Set(["src/components/openfabric/OpenfabricFormFields.tsx"]);
// The static routes page hosts the routing/ dialogs and confirms its deletes itself.
const PAGES = ["src/app/routing/static-failover/static-routes/page.tsx"];
const sources = [
  ...DIRS.flatMap((dir) =>
    readdirSync(`src/components/${dir}`)
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => `src/components/${dir}/${name}`),
  ),
  ...PAGES,
].filter((path) => !LEFT.has(path));

describe("the NHRP, OpenFabric, MPLS, RIP, RIPng, Babel, BFD, RPKI, Traffic Engineering, OSPF, OSPFv3, static route and failover screens' catches", () => {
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

  it("show the RIP, RIPng, Babel, BFD, RPKI, Traffic Engineering, OSPF, OSPFv3, static route and failover errors through the shared error line", () => {
    const styled: string[] = [];
    const shared = [
      "src/components/rip/",
      "src/components/ripng/",
      "src/components/babel/",
      "src/components/bfd/",
      "src/components/rpki/",
      "src/components/traffic-engineering/",
      "src/components/ospf/",
      "src/components/ospfv3/",
      "src/components/routing/",
      "src/components/failover/",
      ...PAGES,
    ];
    for (const path of sources.filter((p) => shared.some((dir) => p.startsWith(dir)))) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/<(p|span|div|pre)\b[^>]*\btext-destructive\b[^>]*>\s*\{/g)) {
        styled.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
    assert.deepEqual(styled, []);
  });
});
