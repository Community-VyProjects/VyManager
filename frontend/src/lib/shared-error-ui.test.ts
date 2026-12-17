import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { failedSaveMessage } from "./failed-save-message";

const components = join(dirname(fileURLToPath(import.meta.url)), "..", "components");

function screens(dir: string): string[] {
  return readdirSync(join(components, dir))
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => join(dir, name));
}

const read = (file: string) => readFileSync(join(components, file), "utf8");

describe("shared FormErrorLine", () => {
  for (const file of [...screens("mpls"), ...screens("service/salt-minion")]) {
    it(`${file} has no hand copy of the error line`, () => {
      const source = read(file);
      assert.doesNotMatch(source, /AlertCircle|AlertTriangle|MplsErrorLine/);
      assert.doesNotMatch(source, /bg-destructive\/10/);
    });
  }

  it("the MPLS page banners and dialogs render the shared error line", () => {
    assert.match(read("mpls/MplsContent.tsx"), /<div key=\{index\} className="mb-4">\s*<FormErrorLine message=\{message\} \/>/);
    assert.match(read("mpls/MplsFields.tsx"), /<FormErrorLine message=\{message\} \/>/);
  });

  it("the salt minion page's load and refresh error banner renders the shared error line", () => {
    assert.match(
      read("service/salt-minion/SaltMinionContent.tsx"),
      /\{error && \(\s*<div className="mt-3">\s*<FormErrorLine message=\{error\} \/>/,
    );
  });
});

describe("shared failedSaveMessage", () => {
  it("returns the device error, the fallback for an empty one, and null on success", () => {
    assert.equal(failedSaveMessage({ success: false, error: "commit failed" }, "fallback"), "commit failed");
    assert.equal(failedSaveMessage({ success: false, error: "" }, "fallback"), "fallback");
    assert.equal(failedSaveMessage({ success: false, error: null }, "fallback"), "fallback");
    assert.equal(failedSaveMessage({ success: true }, "fallback"), null);
  });

  it("system settings imports the shared helper and keeps no copy", () => {
    assert.equal(existsSync(join(components, "system/settings/save-results.ts")), false);
    for (const file of screens("system/settings")) {
      const source = read(file);
      assert.doesNotMatch(source, /function failedSaveMessage|save-results/);
      if (source.includes("failedSaveMessage(")) {
        assert.match(source, /import \{ failedSaveMessage \} from "@\/lib\/failed-save-message";/);
      }
    }
  });
});
