import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

// The API client throws plain objects, so `err instanceof Error ? err.message : fallback`
// drops what the backend answered. The VRF and BGP screens use the api-error helpers
// (caughtMessage where a try also throws its own Error), which do the Error check themselves.
function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

const sources = [...tsxFiles("src/components/vrf"), ...tsxFiles("src/components/bgp")];

describe("the VRF and BGP screens' catches", () => {
  it("cover the schema editors too", () => {
    assert.ok(sources.includes(join("src/components/vrf/schema", "EntityListEditor.tsx")));
  });

  it("do not test for an Error inline", () => {
    const inline: string[] = [];
    for (const path of sources) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/\binstanceof\s+Error\b/g)) {
        inline.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
    assert.deepEqual(inline, []);
  });

  it("keep the VRF dialogs open while they save or delete", () => {
    const read = (name: string) => readFileSync(`src/components/vrf/${name}`, "utf8");
    assert.match(read("CreateVrfModal.tsx"), /const handleClose = \(isOpen: boolean\) => \{\n\s*if \(!isOpen && saving\) return;/);
    assert.match(read("DeleteVrfModal.tsx"), /const handleClose = \(isOpen: boolean\) => \{\n\s*if \(!isOpen && deleting\) return;/);
    const failover = read("FailoverRouteModal.tsx");
    assert.match(failover, /const handleOpenChange = \(next: boolean\) => \{\n\s*if \(!next && saving\) return;/);
    assert.match(failover, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/);
    // A save dialog in these folders never closes straight through its prop.
    const direct = sources.filter((path) => /<Dialog open=\{open\} onOpenChange=\{onOpenChange\}>/.test(readFileSync(path, "utf8")));
    assert.deepEqual(direct, []);
  });
});
