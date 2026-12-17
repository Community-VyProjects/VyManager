import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const clients = readdirSync(dir).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));

describe("API clients throw a rejected commit through the shared helper", () => {
  for (const file of clients) {
    it(`${file} keeps no copy of the batch failure helper`, () => {
      const source = readFileSync(join(dir, file), "utf8");
      assert.doesNotMatch(source, /function (throwIfFailed|checked)\(/);
      assert.doesNotMatch(source, /message: \w+\.error \|\| ""/);
      assert.doesNotMatch(source, /import \{[^}]*\brejectedCommit\b/);
      if (source.includes("throwIfFailed(")) {
        assert.match(source, /import \{ throwIfFailed \} from "@\/lib\/api-error";/);
      }
    });
  }

  it("ethernet re-exports nothing from api-error", () => {
    assert.doesNotMatch(readFileSync(join(dir, "ethernet.ts"), "utf8"), /export \{[^}]*\}/);
  });
});
