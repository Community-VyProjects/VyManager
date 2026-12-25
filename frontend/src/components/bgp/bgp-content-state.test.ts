import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync("src/components/bgp/BgpContent.tsx", "utf8");

/** Bodies of the `useEffect(() => { ... })` calls in the page. */
function effectBodies(text: string): string[] {
  const bodies: string[] = [];
  for (const match of text.matchAll(/useEffect\(\(\) => \{/g)) {
    const start = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = start; i < text.length; i += 1) {
      if (text[i] === "{") depth += 1;
      else if (text[i] === "}" && --depth === 0) {
        bodies.push(text.slice(start + 1, i));
        break;
      }
    }
  }
  return bodies;
}

describe("BgpContent's loaded values", () => {
  it("are derived during render, not copied into state by an effect", () => {
    const copies = effectBodies(source).filter((body) => /\bset(AfMax|BmpBuffer|AfRedist|MaxPaths)/.test(body));
    assert.deepEqual(copies, []);
    assert.deepEqual(effectBodies(source).filter((body) => !/fetchData\(false\)/.test(body)), [], "only the load effect remains");
  });

  it("keep only the user's edit in state and drop it once saved", () => {
    assert.match(source, /const afMaxEbgp = maxPathsEdited\?\.ebgp \?\? loadedMaxEbgp;/);
    assert.match(source, /const bmpBuffer = bmpBufferEdit \?\? loadedBmpBuffer;/);
    // The edit is dropped by the save's `done`, which runs after the reload.
    assert.match(source, /await run\(\);\n\s*await reload\(\);\n\s*done\?\.\(\);/);
    assert.match(source, /\(\) => setMaxPathsEdit\(null\),/);
    assert.match(source, /\(\) => setBmpBufferEdit\(null\),/);
  });

  it("reset the per-AFI picks where the AFI is picked", () => {
    assert.match(source, /<Select value=\{selectedAfi\} onValueChange=\{handlePickAfi\}>/);
    assert.match(
      source,
      /const handlePickAfi = \(afi: string\) => \{\n\s*setPickedAfi\(afi\);\n\s*setAfRedistProto\(""\);\n\s*setAfRedistTable\(""\);\n\s*setMaxPathsEdit\(null\);/,
    );
  });
});
