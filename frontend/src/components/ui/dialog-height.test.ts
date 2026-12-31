import assert from "node:assert/strict";
import { describe, it } from "node:test";
import ts from "typescript";
import { bare, classes, nameOf, parse, sourcesUnder, tags, type Tag } from "../../lib/test-source";

// A dialog is a fixed box in the middle of the window that nothing around it scrolls: one taller
// than the window has its title and its buttons out of reach. DialogContent and AlertDialogContent
// stop at a share of the window and scroll, so every dialog does. These tests read the source and
// keep a dialog from undoing that. They do not measure a dialog; that is seen in a low window.

const CAP = 90;
const DIALOGS = ["DialogContent", "AlertDialogContent", "FormDialog"];

/** The tags directly inside an element, those of a condition or a list included. */
function childTags(tag: Tag): Tag[] {
  if (!ts.isJsxOpeningElement(tag)) return [];
  const found: Tag[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isJsxElement(node)) found.push(node.openingElement);
    else if (ts.isJsxSelfClosingElement(node)) found.push(node);
    else ts.forEachChild(node, walk);
  };
  tag.parent.children.forEach(walk);
  return found;
}

const has = (tag: Tag, ...wanted: string[]) => wanted.every((word) => classes(tag).includes(word));

/** What keeps the end of a dialog out of reach, or null. */
function dialogProblem(tag: Tag): string | null {
  const own = classes(tag).map(bare);
  const cap = own.find((word) => word.startsWith("max-h-") && !(Number(/^max-h-\[(\d+)vh\]$/.exec(word)?.[1]) <= CAP));
  if (cap) return `${cap} lets it grow past ${CAP}vh`;
  const overflow = own.filter((word) => /^overflow-(?!x-)/.test(word));
  const hidden = overflow.find((word) => word !== "overflow-y-auto" && word !== "overflow-auto");
  if (!hidden) return null;
  if (hidden !== "overflow-hidden") return `${hidden} stops it scrolling`;
  // It clips what does not fit, so a part of it has to give way and scroll.
  return has(tag, "flex", "flex-col") && childTags(tag).some((child) => has(child, "flex-1", "min-h-0"))
    ? null
    : "overflow-hidden without a flex-1 min-h-0 part cuts it off";
}

/** Radix sizes the viewport from the height of the ScrollArea, and a max-h-* is not a height. */
const scrollAreaProblem = (tag: Tag): string | null =>
  classes(tag).map(bare).find((word) => word.startsWith("max-h-")) ?? null;

function problems(file: ts.SourceFile): string[] {
  return tags(file).flatMap((tag) => {
    const name = nameOf(tag);
    const problem = DIALOGS.includes(name) ? dialogProblem(tag) : name === "ScrollArea" ? scrollAreaProblem(tag) : null;
    if (!problem) return [];
    const { line } = file.getLineAndCharacterOfPosition(tag.getStart());
    return [`${file.fileName}:${line + 1} ${name}: ${problem}`];
  });
}

describe("dialogs taller than the window", () => {
  for (const [path, primitive] of [
    ["src/components/ui/dialog.tsx", "DialogPrimitive.Content"],
    ["src/components/ui/alert-dialog.tsx", "AlertDialogPrimitive.Content"],
  ]) {
    it(`${primitive} stops at ${CAP}vh and scrolls`, () => {
      const roots = tags(parse(path)).filter((tag) => nameOf(tag) === primitive);
      assert.equal(roots.length, 1);
      assert.ok(has(roots[0], `max-h-[${CAP}vh]`, "overflow-y-auto"));
      assert.deepEqual(classes(roots[0]).map(bare).filter((word) => /^(max-h|overflow)-/.test(word)), [`max-h-[${CAP}vh]`, "overflow-y-auto"]);
    });
  }

  it("every dialog is one of the shared ones", () => {
    const own = sourcesUnder("src").filter(
      (path) => !path.startsWith("src/components/ui/") && /@radix-ui\/react-(alert-)?dialog/.test(parse(path).text),
    );
    assert.deepEqual(own, []);
  });

  it("no dialog undoes it, and no ScrollArea takes a max-h", () => {
    const files = sourcesUnder("src").map((path) => parse(path));
    assert.ok(files.flatMap((file) => tags(file)).some((tag) => nameOf(tag) === "DialogContent"));
    assert.deepEqual(files.flatMap(problems), []);
  });

  const found = (jsx: string) => problems(parse("case.tsx", `const x = ${jsx};`));

  it("finds one that cannot be scrolled", () => {
    for (const [jsx, problem] of [
      [`<ScrollArea className="max-h-[60vh] pr-4">a</ScrollArea>`, /ScrollArea: max-h-/],
      [`<DialogContent className="max-h-none">a</DialogContent>`, /past 90vh/],
      [`<DialogContent className="sm:max-h-[95vh]">a</DialogContent>`, /past 90vh/],
      [`<DialogContent className={cn("overflow-visible", c)}>a</DialogContent>`, /overflow-visible/],
      [`<FormDialog className="overflow-y-hidden">a</FormDialog>`, /overflow-y-hidden/],
      [`<DialogContent className="max-h-[80vh] overflow-hidden"><div className="flex-1 min-h-0">a</div></DialogContent>`, /cuts it off/],
      [`<DialogContent className="flex flex-col overflow-hidden"><div className="flex-1">a</div></DialogContent>`, /cuts it off/],
      [`<AlertDialogContent className="flex flex-col overflow-hidden" />`, /cuts it off/],
    ] as const) {
      const [first, ...rest] = found(jsx);
      assert.match(first ?? "", problem, jsx);
      assert.deepEqual(rest, [], jsx);
    }
  });

  it("leaves one that scrolls alone", () => {
    for (const jsx of [
      `<DialogContent className="max-w-md">a</DialogContent>`,
      `<DialogContent className="max-h-[85vh] overflow-y-auto">a</DialogContent>`,
      `<DialogContent className="max-h-[85vh] flex flex-col overflow-hidden">{ok && <form className="flex-1 min-h-0">a</form>}</DialogContent>`,
      `<ScrollArea className="h-64">a</ScrollArea>`,
    ]) {
      assert.deepEqual(found(jsx), [], jsx);
    }
  });
});
