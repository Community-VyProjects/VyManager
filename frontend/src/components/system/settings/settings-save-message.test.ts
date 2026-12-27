import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));

describe("system settings failedSaveMessage", () => {
  it("keeps no feature copy of the helper", () => {
    assert.equal(existsSync(join(dir, "save-results.ts")), false);
  });

  for (const file of readdirSync(dir).filter((name) => name.endsWith(".tsx"))) {
    it(`${file} reads a refused save through the shared helper`, () => {
      const source = readFileSync(join(dir, file), "utf8");
      assert.doesNotMatch(source, /function failedSaveMessage|save-results/);
      if (source.includes("failedSaveMessage(")) {
        assert.match(source, /import \{ failedSaveMessage \} from "@\/lib\/failed-save-message";/);
      }
    });
  }
});
