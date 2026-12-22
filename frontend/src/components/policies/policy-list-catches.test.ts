import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; the policy list screens use caughtMessage instead.
// Their error lines are the shared FormErrorLine, not a hand-styled block.
const DIR = "src/components/policies";
const sources = readdirSync(DIR)
  .filter((name) => /^PolicyList\w*\.tsx$|PolicyListModal\.tsx$/.test(name))
  .map((name) => `${DIR}/${name}`);

const lines = (pattern: RegExp) => {
  const found: string[] = [];
  for (const path of sources) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

describe("the policy list screens' catches", () => {
  it("finds the screens", () => {
    assert.deepEqual(
      sources.map((path) => path.slice(DIR.length + 1)).sort(),
      [
        "CreatePolicyListModal.tsx",
        "EditPolicyListModal.tsx",
        "PolicyListContent.tsx",
        "PolicyListReorderBanner.tsx",
        "PolicyListRuleFields.tsx",
        "PolicyListRuleModal.tsx",
        "PolicyListRuleRow.tsx",
      ],
    );
  });

  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message|\bresult\.error\b/g), []);
  });

  it("show every caught failure through caughtMessage", () => {
    const catches = lines(/\bcatch \(err\) \{/g);
    assert.equal(catches.length, 6);
    assert.equal(lines(/\bcatch \(err\) \{\n\s*set\w+\(caughtMessage\(err, /g).length, catches.length);
    assert.deepEqual(lines(/\bcatch\s*\{|\.catch\(/g), []);
  });

  it("render errors through the shared error line", () => {
    // Red icon buttons carry `hover:text-destructive`; an error text is a tag styled red by itself.
    assert.deepEqual(lines(/bg-destructive\/10|<(?:p|span|div)\b[^>]*\btext-destructive\b/g), []);
  });

  it("keep every dialog open while its save runs and leave numbers as text", () => {
    for (const path of sources.filter((name) => name.endsWith("Modal.tsx"))) {
      const source = readFileSync(path, "utf8");
      assert.match(source, /if \(!next && saving\) return;/, path);
      assert.match(source, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/, path);
      assert.match(source, /<form noValidate onSubmit=\{handleSubmit\}/, path);
      assert.match(source, /<DialogDescription>/, path);
    }
    assert.deepEqual(lines(/type="number"/g), []);
  });
});
