import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "ArchiveRestoreModal.tsx"), "utf8");

describe("archive restore manual filename", () => {
  it("typing updates the input and clears the committed name, so no diff is fetched per keystroke", () => {
    assert.match(
      source,
      /value=\{manualInput\}\s*onChange=\{\(e\) => \{\s*setManualInput\(e\.target\.value\);\s*setManualFilename\(""\);\s*setSelected\(null\);\s*\}\}/,
    );
  });

  it("the typed name is committed on blur or Enter", () => {
    assert.match(source, /onBlur=\{\(\) => setManualFilename\(manualInput\)\}/);
    assert.match(source, /if \(e\.key === "Enter"\) setManualFilename\(manualInput\);/);
  });

  it("the diff and the restore read the committed name", () => {
    assert.match(source, /const activeFilename = selected \?\? \(manualFilename\.trim\(\) \|\| null\);/);
  });
});
