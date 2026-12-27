import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

// A screen of side panels beside a content column is laid out by SplitPage and nothing else, so
// no content column can grow past the window or shrink to nothing: what does not fit scrolls.
// These tests read the source. They do not see a row that is too wide for its column (a toolbar
// that does not wrap); that is found by opening the screen in a narrow window. A panel with no
// border and no fixed track (a bare `w-80` beside a `flex-1`) is not told apart from a form row.

const SPLIT = "src/components/layout/SplitPage.tsx";
const APP_LAYOUT = "src/components/layout/AppLayout.tsx";
const MENU = "src/components/layout/Sidebar.tsx";
const TABS = "src/components/ui/tabs.tsx";
const SCROLL_AREA = "src/components/ui/scroll-area.tsx";
const TABLE = "src/components/ui/table.tsx";
const PARTS = ["SplitPage", "SplitPageSide", "SplitPageContent"];

function sourcesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    // Forward slashes on every system: the paths are compared with the ones written here.
    const path = join(dir, entry.name).replaceAll("\\", "/");
    if (entry.isDirectory()) return sourcesUnder(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

function parse(path: string, text = readFileSync(path, "utf8")): ts.SourceFile {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function tags(node: ts.Node): Tag[] {
  const found: Tag[] = [];
  const walk = (child: ts.Node) => {
    if (ts.isJsxOpeningElement(child) || ts.isJsxSelfClosingElement(child)) found.push(child);
    ts.forEachChild(child, walk);
  };
  walk(node);
  return found;
}

const nameOf = (tag: Tag) => tag.tagName.getText();

/** Every class name written anywhere in a tag's className: plain, inside cn(...), in a template. */
function classes(tag: Tag): string[] {
  const attribute = tag.attributes.properties.find(
    (property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === "className",
  );
  if (!attribute?.initializer) return [];
  const words: string[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      words.push(...node.text.split(/\s+/).filter(Boolean));
    }
    ts.forEachChild(node, walk);
  };
  walk(attribute.initializer);
  return words;
}

/** A class name without its variants: `md:hover:w-80` is `w-80`. */
const bare = (word: string) => word.slice(word.lastIndexOf(":") + 1).replace(/^!/, "");

/** The nearest element around a tag: the one it is a child of, or the one it is passed to as a prop. */
function parentTag(tag: Tag): Tag | null {
  const own = ts.isJsxOpeningElement(tag) ? tag.parent : tag;
  for (let node: ts.Node | undefined = own.parent; node; node = node.parent) {
    if (ts.isJsxElement(node)) return node.openingElement;
    if (ts.isJsxSelfClosingElement(node)) return node;
  }
  return null;
}

/** The elements around a tag, nearest first. */
function ancestors(tag: Tag): Tag[] {
  const found: Tag[] = [];
  for (let around = parentTag(tag); around; around = parentTag(around)) found.push(around);
  return found;
}

/** Where a tag sits in its parent: the two branches of `a ? <X /> : <X />` are one place. */
function placeOf(tag: Tag): ts.Node {
  const own = ts.isJsxOpeningElement(tag) ? tag.parent : tag;
  let place: ts.Node = own;
  for (let node: ts.Node | undefined = own.parent; node && !ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node); node = node.parent) {
    if (ts.isConditionalExpression(node)) place = node;
  }
  return place;
}

/** The SplitPage a tag is a panel of: the nearest element around it that is not a fragment. */
function rowOf(tag: Tag): Tag | null {
  const parent = parentTag(tag);
  return parent && nameOf(parent) === "SplitPage" ? parent : null;
}

/** The function component of that name in a file. */
function component(path: string, name: string): ts.FunctionDeclaration {
  const found: ts.FunctionDeclaration[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found.push(node);
    ts.forEachChild(node, walk);
  };
  walk(parse(path));
  assert.equal(found.length, 1, `${name} is defined once in ${path}`);
  return found[0];
}

/** The element a component returns: the first tag of its top-level return. */
function rootTag(path: string, name: string): Tag {
  const body = component(path, name).body;
  assert.ok(body, `${name} has a body`);
  const returned = body.statements.filter(ts.isReturnStatement).at(-1);
  assert.ok(returned?.expression, `${name} returns an element`);
  const [root] = tags(returned.expression);
  assert.ok(root, `${name} returns an element`);
  return root;
}

/** The class names the shared part gives its element, read from its source. */
const shared = (part: string) => classes(rootTag(SPLIT, part));

// What a caller may not pass, because it would undo what the part is for.
const SIDEWAYS_CLIP = /^overflow(-x)?-(hidden|clip|visible)$/;
const WIDTH = /^(w|min-w|max-w|basis|size)-/;
const GROWS_OR_SHRINKS = /^(flex-(1|auto|initial|none|\[.*\])|grow(-.*)?|shrink(-.*)?|flex-shrink(-.*)?|flex-grow(-.*)?)$/;
// A panel built by hand: a column with a border on its right; a box with a border on the side it
// meets the content and a panel's width of its own; or a grid whose first track is a fixed width
// of that size. Twelve rem is the line: a label column or a scrollbar is narrower, no side panel is.
const PANEL_REM = 12;
function rem(length: string): number {
  const [, amount, unit] = /^([\d.]+)(rem|px|em)?$/.exec(length) ?? [];
  if (amount === undefined) return 0;
  return unit === "px" ? Number(amount) / 16 : unit ? Number(amount) : Number(amount) / 4;
}
/** `w-80`, `w-[22rem]`: a width of its own, wide enough to be a panel. */
const panelWide = (word: string) => /^w-/.test(word) && rem(word.slice(2).replace(/^\[|\]$/g, "")) >= PANEL_REM;
/** `grid-cols-[16rem_1fr]`: a first track of a fixed width, wide enough to be a panel. */
const panelTrack = (word: string) => rem(/^grid-cols-\[([^_\]]+)_/.exec(word)?.[1] ?? "") >= PANEL_REM;
// A tab strip wraps (ui/tabs.tsx); a height or a single line of its own puts the second row out of reach.
const STRIP_UNDONE = /^(h-(\d|\[)|flex-nowrap|overflow(-x)?-(auto|scroll|hidden))/;

/** What is wrong with the panels of one source text. */
function splitPageProblems(path: string, text?: string): string[] {
  const file = parse(path, text);
  const problems: string[] = [];
  const at = (tag: Tag) => `${path}:${file.getLineAndCharacterOfPosition(tag.getStart()).line + 1}`;
  const all = tags(file);

  for (const tag of all) {
    const name = nameOf(tag);
    const words = classes(tag).map(bare);

    const handBuilt =
      (words.includes("border-r") && words.includes("flex-col")) ||
      ((words.includes("border-r") || words.includes("border-l")) && words.some(panelWide)) ||
      words.some(panelTrack);
    if (!PARTS.includes(name) && handBuilt) {
      problems.push(`${at(tag)}: a side panel built by hand; use SplitPageSide inside a SplitPage`);
    }
    if (name === "SplitPage") {
      const clip = words.find((word) => SIDEWAYS_CLIP.test(word));
      if (clip) problems.push(`${at(tag)}: SplitPage is given ${clip}, which cuts off what the row cannot fit`);
      const wide = words.find((word) => WIDTH.test(word));
      if (wide) problems.push(`${at(tag)}: SplitPage is given ${wide}; the row is as wide as its place and scrolls`);
      const columns = all.filter((other) => nameOf(other) === "SplitPageContent" && rowOf(other) === tag);
      const places = new Set(columns.map(placeOf));
      if (places.size !== 1) problems.push(`${at(tag)}: SplitPage holds ${places.size} content columns, not one`);
    }
    if (name === "SplitPageContent") {
      if (!rowOf(tag)) problems.push(`${at(tag)}: SplitPageContent is not directly inside a SplitPage`);
      const undo = words.find((word) => WIDTH.test(word) || GROWS_OR_SHRINKS.test(word));
      if (undo) problems.push(`${at(tag)}: SplitPageContent is given ${undo}; its width is the shared part's`);
    }
    if (name === "SplitPageSide") {
      // A panel may be a component of its own (the menu is): then it is that component's root.
      if (parentTag(tag) && !rowOf(tag)) problems.push(`${at(tag)}: SplitPageSide is not directly inside a SplitPage`);
      const undo = words.find((word) => GROWS_OR_SHRINKS.test(word) || /^(min-w|max-w|basis)-/.test(word));
      if (undo) problems.push(`${at(tag)}: SplitPageSide is given ${undo}; a side panel keeps the width it is given`);
      if (!words.some((word) => /^w-/.test(word))) problems.push(`${at(tag)}: SplitPageSide is given no width`);
    }
    // A list that fills a side panel scrolls inside it: without a smallest height of zero, on it and
    // on every box between it and the panel that fills its place, it grows with its entries instead,
    // past the bottom of the window.
    const around = ancestors(tag);
    const panel = around.findIndex((other) => nameOf(other) === "SplitPageSide");
    if (name === "ScrollArea" && panel >= 0 && words.includes("flex-1")) {
      const loose = [tag, ...around.slice(0, panel)].find((box) => {
        const own = classes(box).map(bare);
        return own.includes("flex-1") && !own.includes("min-h-0");
      });
      if (loose) problems.push(`${at(loose)}: a list that fills a side panel has a box with flex-1 and no min-h-0, so a long list cannot scroll`);
    }
    if (name === "TabsList") {
      const undo = words.find((word) => STRIP_UNDONE.test(word));
      if (undo) problems.push(`${at(tag)}: TabsList is given ${undo}; a tab strip wraps, so give it no height or single line of its own`);
    }
  }
  return problems;
}

describe("the shared side-panel layout", () => {
  it("lets the row scroll sideways, keeps a side panel's width and bounds the content column", () => {
    // What a part must do is written without a variant, so it holds at every window width; what
    // would undo it is looked for under every variant (`md:overflow-hidden`).
    const row = shared("SplitPage");
    assert.ok(row.includes("flex") && row.includes("overflow-x-auto"), "the row scrolls sideways");
    assert.deepEqual(row.filter((word) => SIDEWAYS_CLIP.test(bare(word))), [], "the row does not clip sideways");

    const side = shared("SplitPageSide");
    assert.ok(side.includes("shrink-0"), "a side panel is not squeezed");
    assert.ok(side.includes("flex") && side.includes("flex-col"), "a side panel is a column, so a list in it can fill it and scroll");
    assert.ok(side.includes("border-r"), "a side panel is set off from what follows it");
    assert.deepEqual(side.filter((word) => word !== "shrink-0" && GROWS_OR_SHRINKS.test(bare(word))), [], "at no width");

    const column = shared("SplitPageContent");
    assert.ok(column.includes("flex-1"), "the content column takes the room that is left");
    const floors = column.filter((word) => /^min-w-/.test(bare(word)));
    assert.deepEqual(floors, ["min-w-80"], "the content column has one smallest width, and it is not zero or automatic");
    assert.deepEqual(column.filter((word) => word !== "flex-1" && GROWS_OR_SHRINKS.test(bare(word))), [], "at no width");
  });

  it("is what every screen with a side panel is laid out by", () => {
    const problems = sourcesUnder("src")
      .filter((path) => path !== SPLIT)
      .flatMap((path) => splitPageProblems(path));
    assert.deepEqual(problems, []);
  });

  it("lays out the menu beside every page", () => {
    const layout = tags(parse(APP_LAYOUT));
    const row = layout.find((tag) => nameOf(tag) === "SplitPage");
    assert.ok(row, "AppLayout renders a SplitPage");
    const inRow = (name: string) => layout.some((tag) => nameOf(tag) === name && rowOf(tag) === row);
    assert.ok(inRow("Sidebar"), "the menu is a panel of that row");
    assert.ok(inRow("SplitPageContent"), "the page is the content column of that row");

    assert.equal(nameOf(rootTag(MENU, "Sidebar")), "SplitPageSide", "the menu is a SplitPageSide");
    assert.deepEqual(splitPageProblems(MENU), []);
  });

  it("reports a hand-built panel, a clipped or widened row, a missing or second column, an undone width, a list that cannot scroll and a tab strip that cannot wrap", () => {
    const report = (jsx: string) => splitPageProblems("x.tsx", `export const X = () => (${jsx});`);
    const fine = `<SplitPage className="overflow-y-hidden"><SplitPageSide className="w-80 bg-card">a</SplitPageSide><SplitPageContent className="flex flex-col overflow-hidden">b</SplitPageContent></SplitPage>`;
    assert.deepEqual(report(fine), []);
    assert.deepEqual(report(`<SplitPage>{open && (<SplitPageSide className={cn("h-full", narrow ? "w-12" : "w-80")}>a</SplitPageSide>)}<SplitPageContent>b</SplitPageContent></SplitPage>`), []);

    const one = (jsx: string, pattern: RegExp) => {
      const problems = report(jsx);
      assert.equal(problems.length, 1, `${jsx}: ${problems.join("; ")}`);
      assert.match(problems[0], pattern);
    };
    one(`<div className="flex h-full"><div className="w-80 border-r border-border flex flex-col">a</div><div className="flex-1">b</div></div>`, /built by hand/);
    one(`<div className="flex h-full"><div className={cn("flex h-full flex-col border-r", narrow ? "w-12" : "w-80")}>a</div><div className="flex-1">b</div></div>`, /built by hand/);
    one(`<div className="flex h-full"><aside className={\`md:border-r flex-col \${width}\`}>a</aside><div className="flex-1">b</div></div>`, /built by hand/);
    one(`<div className="flex h-full"><div className="w-80 border-r border-border bg-card h-full overflow-y-auto">a</div><div className="flex-1">b</div></div>`, /built by hand/);
    one(`<div className="flex h-full"><div className="flex-1">b</div><div className="w-[22rem] border-l">a</div></div>`, /built by hand/);
    one(`<div className="grid grid-cols-1 md:grid-cols-[16rem_1fr] gap-5"><div>a</div><div>b</div></div>`, /built by hand/);
    // A border alone is a divider; a label column, a scrollbar and a grid of even or content-sized tracks are not panels.
    assert.deepEqual(report(`<div className="flex"><span className="border-r px-2">a</span><div className="h-full w-2.5 border-l">s</div><div className="grid grid-cols-[180px_1fr] gap-2">l</div><div className="grid grid-cols-[1fr_auto] gap-2">b</div><div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))]">c</div></div>`), []);
    one(fine.replace("overflow-y-hidden", "overflow-hidden"), /cuts off/);
    one(fine.replace("overflow-y-hidden", "overflow-x-hidden"), /cuts off/);
    one(`<SplitPage><SplitPageSide className="w-80">a</SplitPageSide><div className="flex-1">b</div></SplitPage>`, /holds 0 content columns/);
    one(fine.replace("</SplitPage>", "<SplitPageContent>c</SplitPageContent></SplitPage>"), /holds 2 content columns/);
    one(fine.replace("overflow-y-hidden", "w-max overflow-y-hidden"), /is given w-max/);
    one(fine.replace(`"flex flex-col overflow-hidden"`, `"min-w-0 flex flex-col"`), /is given min-w-0/);
    one(fine.replace(`"flex flex-col overflow-hidden"`, `"flex flex-none flex-col"`), /is given flex-none/);
    one(fine.replace(`"w-80 bg-card"`, `"w-80 shrink"`), /is given shrink/);
    one(fine.replace(`"w-80 bg-card"`, `"bg-card"`), /no width/);
    one(fine.replace(">a</SplitPageSide>", `><ScrollArea className="flex-1 px-3">a</ScrollArea></SplitPageSide>`), /cannot scroll/);
    one(fine.replace(">a</SplitPageSide>", `><div className="flex flex-1 flex-col"><ScrollArea className="flex-1 min-h-0">a</ScrollArea></div></SplitPageSide>`), /cannot scroll/);
    one(fine.replace(">a</SplitPageSide>", `><div className="flex min-h-0 flex-1 flex-col"><ScrollArea className="flex-1">a</ScrollArea></div></SplitPageSide>`), /cannot scroll/);
    assert.deepEqual(report(fine.replace(">a</SplitPageSide>", `><div className="p-2">x</div><div className="flex min-h-0 flex-1 flex-col"><ScrollArea className="flex-1 px-3 min-h-0">a</ScrollArea></div></SplitPageSide>`)), []);
    assert.match(report(`<div><SplitPageContent>b</SplitPageContent></div>`).join("; "), /not directly inside/);
    assert.match(report(`<div><SplitPageSide className="w-80">a</SplitPageSide></div>`).join("; "), /not directly inside/);
    assert.match(report(`<SplitPage><Frame side={<SplitPageContent>b</SplitPageContent>} /></SplitPage>`).join("; "), /not directly inside/);
    // A panel that is a component of its own, and a column written once per branch.
    assert.deepEqual(report(`<SplitPageSide className="w-64">a</SplitPageSide>`), []);
    assert.deepEqual(report(`<SplitPage><SplitPageSide className="w-80">a</SplitPageSide>{picked ? <SplitPageContent>b</SplitPageContent> : <SplitPageContent className="overflow-hidden">c</SplitPageContent>}</SplitPage>`), []);
    // A tab strip with a height or a single line of its own.
    one(`<TabsList className="bg-transparent h-12">a</TabsList>`, /TabsList is given h-12/);
    one(`<TabsList className="w-full justify-start overflow-x-auto">a</TabsList>`, /TabsList is given overflow-x-auto/);
    one(`<TabsList className="flex-nowrap">a</TabsList>`, /TabsList is given flex-nowrap/);
    assert.deepEqual(report(`<TabsList className="grid w-full grid-cols-2 min-h-12 h-auto">a</TabsList>`), []);
    // A column inside a nested row belongs to that row, not to the outer one.
    assert.deepEqual(report(`<SplitPage><SplitPageSide className="w-64">a</SplitPageSide><SplitPageContent><SplitPage><SplitPageSide className="w-80">b</SplitPageSide><SplitPageContent>c</SplitPageContent></SplitPage></SplitPageContent></SplitPage>`), []);
  });
});

describe("the shared pieces that hold wide content", () => {
  const rootClasses = (path: string, name: string) => classes(rootTag(path, name));

  it("wraps a tab strip that is wider than its place", () => {
    const strip = rootClasses(TABS, "TabsList");
    assert.ok(strip.includes("flex-wrap") && strip.includes("max-w-full") && strip.includes("h-auto"), strip.join(" "));
    assert.deepEqual(strip.filter((word) => STRIP_UNDONE.test(bare(word))), [], "the strip has no fixed height to spill out of, at any width");
  });

  it("scrolls a table inside its own box", () => {
    assert.ok(rootClasses(TABLE, "Table").includes("overflow-x-auto"));
  });

  it("gives a scroll area a sideways scrollbar as well", () => {
    const bars = tags(component(SCROLL_AREA, "ScrollArea")).filter((tag) => nameOf(tag) === "ScrollBar");
    const sideways = bars.filter((tag) =>
      tag.attributes.properties.some(
        (property) =>
          ts.isJsxAttribute(property) &&
          property.name.getText() === "orientation" &&
          property.initializer !== undefined &&
          ts.isStringLiteral(property.initializer) &&
          property.initializer.text === "horizontal",
      ),
    );
    assert.ok(sideways.length >= 1, "a horizontal ScrollBar is rendered");
    assert.ok(bars.length > sideways.length, "and the vertical one still is");
  });
});
