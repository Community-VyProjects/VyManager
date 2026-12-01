import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// A save from these panels is staged: it is a pending change until someone commits it. A green
// "updated" toast would say it is on the router. Only what acts on the router at once may say so.

const here = dirname(fileURLToPath(import.meta.url));
// Restoring a config archive is applied to the router itself, at once.
const ACTS_AT_ONCE = new Set(["ArchiveRestoreModal.tsx"]);

describe("system settings toasts", () => {
  it("say pending, not done, after a save", () => {
    const wrong: string[] = [];
    let staged = 0;
    for (const name of readdirSync(here).filter((file) => file.endsWith(".tsx"))) {
      const source = readFileSync(join(here, name), "utf8");
      staged += source.split("toast.staged(").length - 1;
      if (!ACTS_AT_ONCE.has(name) && source.includes("toast.success(")) {
        wrong.push(name);
      }
    }
    assert.deepEqual(wrong, []);
    assert.ok(staged > 0);
  });
});
