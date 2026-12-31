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

/** A height of its own, which is what a ScrollArea inside needs to be sized from. */
const HEIGHT = /^h-(\d|\[)/;
const SCROLLS = /^overflow(-y)?-(auto|scroll)$/;

const words = (tag: Tag) => classes(tag).map(bare);
const isColumn = (tag: Tag) => words(tag).includes("flex") && words(tag).includes("flex-col");
/**
 * The parts of a column that give way when the window is low. Any overflow but visible takes away
 * the smallest height a part has from its content, as min-h-0 does.
 */
const shrinkingParts = (tag: Tag) =>
  childTags(tag).filter((child) => {
    const own = words(child);
    return !own.includes("shrink-0") && own.some((word) => word === "min-h-0" || /^overflow(-y)?-(?!visible|x-)/.test(word));
  });

/**
 * Whether a part that gives way scrolls what no longer fits in it, itself or through the parts that
 * give way inside it. A ScrollArea does not: its viewport is as high as its content here. Nor does a
 * fieldset, or anything in it: Chrome leaves its content at full height here. It goes in the scroller.
 */
function scrolls(part: Tag): boolean {
  if (nameOf(part) === "fieldset") return false;
  if (words(part).some((word) => SCROLLS.test(word))) return true;
  const inner = shrinkingParts(part);
  return isColumn(part) && inner.length > 0 && inner.every(scrolls);
}

/** Whether anything in a part can be what scrolls: a scroller, or a component that may hold one. */
const mayScroll = (part: Tag) =>
  tags(ts.isJsxOpeningElement(part) ? part.parent : part).some(
    (tag) => /^[A-Z]/.test(nameOf(tag)) || words(tag).some((word) => SCROLLS.test(word)),
  );

/** What keeps the end of a dialog out of reach, or null. */
function dialogProblem(tag: Tag): string | null {
  const own = words(tag);
  const cap = own.find((word) => word.startsWith("max-h-") && !(Number(/^max-h-\[(\d+)vh\]$/.exec(word)?.[1]) <= CAP));
  if (cap) return `${cap}; write its height limit as max-h-[Nvh], ${CAP} at most`;
  const overflow = own.find((word) => /^overflow-(?!x-)/.test(word) && !SCROLLS.test(word));
  if (overflow && overflow !== "overflow-hidden") return `${overflow} stops it scrolling`;
  const parts = isColumn(tag) ? shrinkingParts(tag) : [];
  if (overflow && !parts.length) return "overflow-hidden in a dialog where no part gives way cuts it off";
  // With a height of its own a ScrollArea or a component further in can be the one that scrolls.
  const works = own.some((word) => HEIGHT.test(word)) ? mayScroll : scrolls;
  return parts.every(works) ? null : "a part gives way but does not scroll, so its end is cut off or lies over the buttons";
}

/** Radix sizes the viewport from the height of the ScrollArea, and a max-h-* is not a height. */
function scrollAreaProblem(tag: Tag): string | null {
  const cap = words(tag).find((word) => word.startsWith("max-h-"));
  return cap ? `${cap} is no height, so it grows with its content` : null;
}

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
      // Written without a variant, so it holds at every window size, and with nothing that undoes it.
      assert.deepEqual(classes(roots[0]).filter((word) => /^(max-h|overflow)-/.test(bare(word))), [`max-h-[${CAP}vh]`, "overflow-y-auto"]);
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

  it("a popover stops at the window and scrolls, in a dialog too", () => {
    const modal = (tag: Tag) =>
      tag.attributes.properties.find((property) => ts.isJsxAttribute(property) && property.name.getText() === "modal")?.getText();
    const own = parse("src/components/ui/popover.tsx");
    const [root] = tags(own).filter((tag) => nameOf(tag) === "PopoverPrimitive.Root");
    assert.equal(modal(root), "modal={modal}");
    const content = tags(own).find((tag) => nameOf(tag) === "PopoverPrimitive.Content");
    assert.ok(content);
    assert.deepEqual(
      classes(content).filter((word) => /^(max-h|overflow)-/.test(bare(word))),
      ["max-h-(--radix-popover-content-available-height)", "overflow-y-auto"],
    );
    assert.match(own.text, /function Popover\(\{\s*modal = true,/);
    const undoes = (tag: Tag) =>
      (nameOf(tag) === "Popover" && modal(tag)) ||
      (nameOf(tag) === "PopoverContent" && classes(tag).some((word) => /^(max-h|overflow)-/.test(bare(word))));
    const undone = sourcesUnder("src").filter((path) => tags(parse(path)).some(undoes));
    assert.deepEqual(undone, []);
  });

  it("the progress bar of a wizard keeps its height beside a long step", () => {
    // overflow-hidden takes away the smallest height a part has, so the dialog's column squeezes it.
    const [root] = tags(parse("src/components/ui/progress.tsx")).filter((tag) => nameOf(tag) === "ProgressPrimitive.Root");
    assert.ok(classes(root).includes("shrink-0"));
  });

  const found = (jsx: string) => problems(parse("case.tsx", `const x = ${jsx};`));

  it("finds one that cannot be scrolled", () => {
    const column = "max-h-[85vh] flex flex-col overflow-hidden";
    for (const [jsx, problem] of [
      [`<ScrollArea className="max-h-[60vh] pr-4">a</ScrollArea>`, /is no height/],
      [`<DialogContent className="max-h-none">a</DialogContent>`, /max-h-none/],
      [`<DialogContent className="sm:max-h-[95vh]">a</DialogContent>`, /90 at most/],
      [`<DialogContent className={cn("overflow-visible", c)}>a</DialogContent>`, /stops it scrolling/],
      [`<FormDialog className="overflow-y-hidden">a</FormDialog>`, /stops it scrolling/],
      [`<DialogContent className="max-h-[80vh] overflow-hidden"><div className="min-h-0 overflow-y-auto">a</div></DialogContent>`, /no part gives way/],
      [`<DialogContent className="${column}"><div className="flex-1">a</div></DialogContent>`, /no part gives way/],
      [`<AlertDialogContent className="h-[80vh] flex flex-col overflow-hidden" />`, /no part gives way/],
      [`<DialogContent className="${column}"><form className="flex-1 min-h-0 space-y-4">a</form></DialogContent>`, /does not scroll/],
      [`<DialogContent className="${column}"><form className="flex-1 min-h-0"><div className="flex-1 min-h-0 overflow-y-auto">a</div></form></DialogContent>`, /does not scroll/],
      [`<DialogContent className="h-[80vh] flex flex-col overflow-hidden"><form className="flex-1 min-h-0 space-y-4">a</form></DialogContent>`, /does not scroll/],
      [`<DialogContent className="flex flex-col"><div className="flex-1 overflow-hidden"><ScrollArea className="h-full">a</ScrollArea></div></DialogContent>`, /does not scroll/],
      [`<DialogContent className="${column}"><ScrollArea className="flex-1 min-h-0">a</ScrollArea></DialogContent>`, /does not scroll/],
      [`<DialogContent className="flex flex-col"><Tabs className="flex flex-col flex-1 min-h-0"><TabsContent className="flex-1 min-h-0"><ScrollArea className="h-[420px]">a</ScrollArea></TabsContent></Tabs></DialogContent>`, /does not scroll/],
      [`<DialogContent className="${column}"><fieldset className="flex-1 min-h-0 overflow-y-auto">a</fieldset></DialogContent>`, /does not scroll/],
      [`<DialogContent className="${column}"><fieldset className="flex flex-col flex-1 min-h-0"><div className="flex-1 min-h-0 overflow-y-auto">a</div></fieldset></DialogContent>`, /does not scroll/],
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
      `<DialogContent className="max-h-[85vh] flex flex-col overflow-hidden">{ok && <div className="min-h-0 overflow-y-auto">a</div>}</DialogContent>`,
      `<DialogContent className="flex flex-col overflow-hidden"><form className="flex flex-col flex-1 min-h-0"><div className="flex-1 min-h-0 overflow-y-scroll">a</div></form></DialogContent>`,
      `<DialogContent className="h-[90vh] flex flex-col overflow-hidden"><ScrollArea className="flex-1 min-h-0">a</ScrollArea></DialogContent>`,
      `<DialogContent className="max-h-[85vh] flex flex-col overflow-hidden"><div className="flex-1 min-h-0 overflow-y-auto"><fieldset className="min-w-0">a</fieldset></div></DialogContent>`,
      `<ScrollArea className="h-64">a</ScrollArea>`,
    ]) {
      assert.deepEqual(found(jsx), [], jsx);
    }
  });
});
