import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; the sites screens use answeredMessage instead. Their
// error lines are the shared FormErrorLine, not a hand-styled block.
const DIR = "src/components/sites";
const PAGE = "src/app/sites/page.tsx";
const sources = [
  ...readdirSync(DIR)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `${DIR}/${name}`),
  PAGE,
];

const lines = (pattern: RegExp, files = sources) => {
  const found: string[] = [];
  for (const path of files) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

describe("the sites screens' catches", () => {
  it("finds the screens", () => {
    for (const name of ["InstanceCard", "InstanceModal", "InstanceTableView", "MoveInstanceModal", "SiteModal"]) {
      assert.ok(sources.includes(`${DIR}/${name}.tsx`), name);
    }
    assert.ok(sources.includes(PAGE));
  });

  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message|\bApiError\b/g), []);
  });

  it("do not log a failure instead of showing it", () => {
    assert.deepEqual(lines(/\bconsole\.\w+\(/g), []);
  });

  it("render errors through the shared error line", () => {
    // Red menu items carry `focus:text-destructive`; an error text is a tag styled red by itself.
    assert.deepEqual(lines(/bg-destructive\/10|<(?:p|span|div)\b[^>]*\btext-destructive\b/g), []);
  });

  it("keep a dialog open while its save runs, and lock its fields", () => {
    for (const name of ["InstanceModal", "MoveInstanceModal", "SiteModal"]) {
      const path = `${DIR}/${name}.tsx`;
      const source = readFileSync(path, "utf8");
      assert.match(source, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/, path);
      assert.match(source, /const handleOpenChange = \(next: boolean\) => \{\n\s*if \(!next && (loading|busy)\) return;\n\s*onOpenChange\(next\);/, path);
      assert.match(source, /onClick=\{\(\) => handleOpenChange\(false\)\}/, path);
      assert.match(source, /<fieldset disabled=\{loading\}/, path);
      assert.match(source, /<DialogDescription>/, path);
      // A fieldset does not reach a Radix trigger; native inputs inside it carry no copy of the lock.
      const controls = [...source.matchAll(/<(Select|Checkbox)\n[\s\S]*?\n\s*\/?>/g)];
      // The site dialog has text fields only.
      if (name !== "SiteModal") assert.ok(controls.length > 0, path);
      for (const tag of controls) {
        assert.match(tag[0], /disabled=\{loading\b/, `${path}: ${tag[0]}`);
      }
      assert.deepEqual(lines(/<(?:Input|Textarea)\b[^>]*\bdisabled=\{loading\}/g, [path]), []);
    }
  });

  it("seed no state from props in an effect and carry no hook lint exceptions", () => {
    assert.deepEqual(lines(/eslint-disable[^\n]*react-hooks/g), []);
    for (const name of ["InstanceModal", "MoveInstanceModal", "SiteModal"]) {
      assert.deepEqual(lines(/\buseEffect\b/g, [`${DIR}/${name}.tsx`]), [], name);
    }
  });
});
