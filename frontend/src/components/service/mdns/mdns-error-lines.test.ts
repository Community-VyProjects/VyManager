import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(dir, file), "utf8");
const screens = readdirSync(dir).filter((name) => name.endsWith(".tsx"));

describe("mDNS error lines", () => {
  for (const file of screens) {
    it(`${file} has no hand copy of the shared error line`, () => {
      assert.doesNotMatch(read(file), /AlertCircle|AlertTriangle|bg-destructive\/10/);
    });
  }

  it("the page's load and refresh error banner renders the shared error line", () => {
    assert.match(read("MdnsContent.tsx"), /\{error && \(\s*<div className="mt-3">\s*<FormErrorLine message=\{error\} \/>/);
  });

  it("the settings dialog shows its error above the fields", () => {
    const modal = read("MdnsSettingsModal.tsx");
    const line = modal.indexOf("<FormErrorLine message={error} />");
    assert.notEqual(line, -1);
    assert.ok(line < modal.indexOf("<fieldset"));
  });
});
