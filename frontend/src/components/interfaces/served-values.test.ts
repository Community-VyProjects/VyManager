import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

const SRC = new URL("../../", import.meta.url);

/** Every non-test source file under `src/app`, `src/components` and `src/lib`. */
const files = ["app", "components", "lib"].flatMap((dir) =>
  readdirSync(new URL(`${dir}/`, SRC), { recursive: true, encoding: "utf8" })
    .map((path) => `${dir}/${path.replaceAll("\\", "/")}`)
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts")),
);

const HARDCODED = [/value="(?:strict|loose)"/, /\[\s*["'](?:strict|loose)["']\s*,/];

describe("source-validation values", () => {
  it("are read from the capabilities, never written in a screen or a client", () => {
    for (const path of ["app/network/interfaces/page.tsx", "components/interfaces/DummyModal.tsx"]) assert.ok(files.includes(path), path);
    const copies = files.filter((path) => {
      const source = readFileSync(new URL(path, SRC), "utf8");
      return HARDCODED.some((shape) => shape.test(source));
    });
    assert.deepEqual(copies, []);
  });

  it("the check sees both shapes the dummy and loopback dialogs had", () => {
    for (const old of ['<SelectItem value="strict">', 'const VALUES = ["strict", "loose", "disable"];']) {
      assert.ok(HARDCODED.some((shape) => shape.test(old)), old);
    }
  });
});
