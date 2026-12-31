import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SRC = fileURLToPath(new URL("../..", import.meta.url));

/** The attribute names of every `<InterfaceSelect>` in a source. */
function selects(source: string): string[][] {
  const found: string[][] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText() === "InterfaceSelect") {
      found.push(node.attributes.properties.filter(ts.isJsxAttribute).map((attribute) => attribute.name.getText()));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("a.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return found;
}

describe("InterfaceSelect", () => {
  it("has a label's id or an accessible name on every screen", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"));
    const all = files.flatMap((file) => selects(readFileSync(join(SRC, file), "utf8")).map((names) => ({ file, names })));
    assert.ok(all.length > 0);
    const unnamed = all.filter(({ names }) => !names.includes("id") && !names.includes("ariaLabel"));
    assert.deepEqual(unnamed.map(({ file }) => file), []);
  });

  it("puts the name on its trigger", () => {
    const source = readFileSync(join(SRC, "components/ui/interface-select.tsx"), "utf8");
    assert.match(source, /<SelectTrigger id=\{id\} aria-label=\{ariaLabel\}/);
  });
});
