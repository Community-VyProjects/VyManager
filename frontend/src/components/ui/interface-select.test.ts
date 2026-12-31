import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SRC = fileURLToPath(new URL("../..", import.meta.url));

/** The text of the `htmlFor` or `id` value of an element, whichever of the quoted and `{...}` forms it has. */
const valueOf = (attribute: ts.JsxAttribute) => attribute.initializer?.getText().replace(/^\{(.*)\}$/s, "$1").replace(/^["'](.*)["']$/, "$1");

/** Every `<InterfaceSelect>` of a source: has it an accessible name, or an `id` that a `htmlFor` of the file points at. */
function selects(source: string): boolean[] {
  const found: { id?: string; named: boolean }[] = [];
  const labelled = new Set<string | undefined>();
  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node) && node.name.getText() === "htmlFor") labelled.add(valueOf(node));
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText() === "InterfaceSelect") {
      const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
      const id = attributes.find((attribute) => attribute.name.getText() === "id");
      found.push({ id: id && valueOf(id), named: attributes.some((attribute) => attribute.name.getText() === "ariaLabel") });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("a.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return found.map(({ id, named }) => named || (id !== undefined && labelled.has(id)));
}

describe("InterfaceSelect", () => {
  it("has a label's id or an accessible name on every screen", () => {
    // It hands its own `id` on; its callers hold the label.
    const passesOn = "components/ui/interface-multi-select.tsx";
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx") && file !== passesOn);
    const all = files.flatMap((file) => selects(readFileSync(join(SRC, file), "utf8")).map((named) => ({ file, named })));
    assert.ok(all.length > 0);
    const unnamed = all.filter(({ named }) => !named);
    assert.deepEqual(unnamed.map(({ file }) => file), []);
  });

  it("puts the name on its trigger", () => {
    const source = readFileSync(join(SRC, "components/ui/interface-select.tsx"), "utf8");
    assert.match(source, /<SelectTrigger id=\{id\} aria-label=\{ariaLabel\}/);
  });
});
