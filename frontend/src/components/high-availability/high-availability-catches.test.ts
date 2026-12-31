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
  it("render errors through the shared error line", () => {
    assert.deepEqual(lines(/bg-destructive\/10/g), []);
  });
});

describe("the texts of a failed save check", () => {
  it("reads the health-check problems both dialogs share from the top of the catalog", () => {
    for (const name of ["VrrpGroupModal.tsx", "SyncGroupModal.tsx"]) {
      const text = readFileSync(`${DIR}/${name}`, "utf8");
      assert.match(text, /if \(isHealthCheckProblem\(issue\.problem\)\) return t\(issue\.problem, issue\.params\);/, name);
    }
  });

  it("gives the ospf authentication texts their values", () => {
    const text = readFileSync("src/components/ospf/useOspfAuthProblemText.ts", "utf8");
    assert.match(text, /t\(`auth\.\$\{problem\}`, params\)/);
  });
});

describe("the high availability dialogs while a save runs", () => {
  const read = (name: string) => readFileSync(`${DIR}/${name}`, "utf8");

  it("pass the saving flag to the shared section fields", () => {
    const sync = read("SyncGroupModal.tsx");
    assert.match(sync, /<HealthCheckFields\b(?:(?!\/>)[\s\S])*disabled=\{loading\}/);
    assert.match(sync, /<TransitionScriptFields\b(?:(?!\/>)[\s\S])*disabled=\{loading\}/);
    assert.match(read("HighAvailabilityContent.tsx"), /<GarpFields\b(?:(?!\/>)[\s\S])*disabled=\{loading\} \/>/);
  });

  it("lock every input, select and checkbox of the sync group, virtual server and globals dialogs", () => {
    for (const name of ["SyncGroupModal.tsx", "VirtualServerModal.tsx"]) {
      const source = read(name);
      for (const match of source.matchAll(/<(Input|NamedListSelect|Checkbox)\b[\s\S]*?\/>/g)) {
        assert.match(match[0], /disabled=\{[^}]*loading[^}]*\}/, `${name}: ${match[0]}`);
      }
      assert.doesNotMatch(source, /<Label>/, name);
    }
    const page = read("HighAvailabilityContent.tsx");
    const panel = page.slice(page.indexOf("function GlobalSettingsPanel"), page.indexOf("export function HighAvailabilityContent"));
    for (const match of panel.matchAll(/<(Input|NamedListSelect|Checkbox)\b[\s\S]*?\/>/g)) {
      assert.match(match[0], /disabled=\{[^}]*loading[^}]*\}/, match[0]);
    }
    assert.doesNotMatch(panel, /<Label>|<Label className/);
  });
});

describe("the high availability page", () => {
  const page = readFileSync(`${DIR}/HighAvailabilityContent.tsx`, "utf8");

  it("sets no state synchronously in its effects", () => {
    const load = page.slice(page.indexOf("const load = useCallback"), page.indexOf("useEffect(() => {"));
    assert.match(load, /^const load = useCallback\(async \(refresh: boolean\) => \{\n\s*const overtaken = loads\.begin\(\);\n\s*try \{\n\s*const \[cfg, caps\] = await/);
    assert.doesNotMatch(page, /setSelectedTab/);
    assert.match(page, /const selectedTab = pickedTab && pickedTab\.search === searchKey \? pickedTab\.tab : searchTab \?\? "vrrp";/);
  });

  it("locks its write controls while a reload runs", () => {
    assert.equal(page.match(/disabled=\{refreshing\}/g)?.length, 16);
  });
});
