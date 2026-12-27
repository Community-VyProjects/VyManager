import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

// A screen of side panels beside a content column is laid out by SplitPage and nothing else, so
// no content column can grow past the window or shrink to nothing: what does not fit scrolls.
// These tests read the source. They do not see a row that is too wide for its column (a toolbar
// that does not wrap); that is found by opening the screen in a narrow window. Outside a
// SplitPage, a panel with no border and no fixed track (a bare `w-80` beside a `flex-1`) is not
// told apart from a form row.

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
      words.push(...node.text.split(/\s+/).filter((word) => word && !forChildren(word)));
    }
    ts.forEachChild(node, walk);
  };
  walk(attribute.initializer);
  return words;
}

/** A class name without its variants and its important mark: `md:hover:w-80!` is `w-80`. */
const bare = (word: string) => word.slice(word.lastIndexOf(":") + 1).replace(/^!|!$/g, "");

/** A class that styles the element's children (`[&>button]:h-8`, `*:w-full`), not the element. */
const forChildren = (word: string) => /^(\[&|\*{1,2}:)/.test(word) || /:(\[&|\*{1,2}:)/.test(word);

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
// The row is a single line of panels: no other direction, no second line, no other layout.
const NOT_A_ROW = /^(flex-col|flex-col-reverse|flex-row-reverse|flex-wrap|flex-wrap-reverse|block|inline|inline-block|inline-flex|grid|inline-grid|hidden|contents)$/;
// A box whose height is its place's, not its content's: a smallest height of zero, or an overflow that is not visible.
const BOUNDED = /^(min-h-0|overflow(-y)?-(hidden|auto|scroll|clip))$/;
const GROWS_OR_SHRINKS = /^(flex-(1|auto|initial|none|\[.*\])|grow(-.*)?|shrink(-.*)?|flex-shrink(-.*)?|flex-grow(-.*)?)$/;
// A panel built by hand: a column with a border on its right; a box with a border on the side it
// meets the content and a panel's width of its own; or a grid whose first or last track is a fixed
// width of that size. Fourteen rem is the line: a label column, a table cell or a scrollbar is
// narrower, no side panel is (the narrowest is 16rem). A share of the row (`w-1/3`, `w-[30%]`) counts.
const PANEL_REM = 14;
function rem(length: string): number {
  if (/^\d+\/\d+$/.test(length) || /^[\d.]+%$/.test(length)) return PANEL_REM;
  const [, amount, unit] = /^([\d.]+)(rem|px|em)?$/.exec(length) ?? [];
  if (amount === undefined) return 0;
  return unit === "px" ? Number(amount) / 16 : unit ? Number(amount) : Number(amount) / 4;
}
/** `w-80`, `w-[22rem]`, `w-1/3`: a width of its own, wide enough to be a panel. */
const panelWide = (word: string) => /^w-/.test(word) && rem(word.slice(2).replace(/^\[|\]$/g, "")) >= PANEL_REM;
/** `grid-cols-[16rem_1fr]`, `grid-cols-[1fr_320px]`: a first or last track of a fixed width, wide enough to be a panel. */
function panelTrack(word: string): boolean {
  const tracks = /^grid-cols-\[(.+)\]$/.exec(word)?.[1].split("_") ?? [];
  return tracks.length > 1 && [tracks[0], tracks[tracks.length - 1]].some((track) => !track.endsWith("%") && rem(track) >= PANEL_REM);
}
// A tab strip wraps (ui/tabs.tsx); a height or a single line of its own puts the second row out of reach.
const STRIP_UNDONE = /^(h-(\d|\[|full|screen)|max-h-|flex-nowrap|overflow(-x)?-(auto|scroll|hidden)|max-w-none|min-w-max|w-max)/;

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
      const other = words.find((word) => NOT_A_ROW.test(word));
      if (other) problems.push(`${at(tag)}: SplitPage is given ${other}; the panels sit side by side on one line`);
      const columns = all.filter((other) => nameOf(other) === "SplitPageContent" && rowOf(other) === tag);
      const places = new Set(columns.map(placeOf));
      if (places.size !== 1) problems.push(`${at(tag)}: SplitPage holds ${places.size} content columns, not one`);
    }
    // What sits directly in the row is a panel, the content column, or a component (a dialog, the
    // toaster): a plain element there is a panel or a column built by hand.
    if (/^[a-z]/.test(name) && rowOf(tag)) {
      problems.push(`${at(tag)}: a plain <${name}> directly inside a SplitPage; use SplitPageSide or SplitPageContent`);
    }
    // A panel or the column hidden at some window width takes every control in it out of reach.
    if ((name === "SplitPageSide" || name === "SplitPageContent") && words.includes("hidden")) {
      problems.push(`${at(tag)}: ${name} is given hidden; what it holds is then out of reach`);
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
      // A width of its own at every window width: `md:w-80` alone or `w-auto` leaves it as wide as its longest entry.
      if (!classes(tag).some((word) => /^w-(\d|\[)/.test(word))) problems.push(`${at(tag)}: SplitPageSide is given no width`);
    }
    // A list in a side panel scrolls inside it. Radix sizes the list to its root, so the root's
    // height has to come from its place and not from the entries: a height of its own; or
    // `h-full` in a box that is bounded; or a `max-h-*` cap in a flex column; or a share of a flex
    // column (`flex-1 min-h-0`) with every box up to the panel bounded as well. Otherwise the list
    // grows with its entries, past the bottom of the window.
    const around = ancestors(tag);
    const panel = around.findIndex((other) => nameOf(other) === "SplitPageSide");
    if (name === "ScrollArea" && panel >= 0) {
      const ownHeight = (own: string[]) => own.some((word) => /^h-(\d|\[)/.test(word));
      const bounded = (box: Tag) => classes(box).map(bare).some((word) => BOUNDED.test(word));
      const box = around[0];
      const boxWords = classes(box).map(bare);
      const column = nameOf(box) === "SplitPageSide" || (boxWords.includes("flex") && boxWords.includes("flex-col"));
      const between = around.slice(0, panel);
      let loose: Tag | undefined;
      if (ownHeight(words)) loose = undefined;
      else if (words.includes("h-full")) loose = column ? tag : ownHeight(boxWords) ? undefined : between.find((other) => !bounded(other));
      else if (!column) loose = tag;
      else if (words.some((word) => /^max-h-(\d|\[)/.test(word))) loose = undefined;
      else loose = [tag, ...between].find((other) => !bounded(other));
      if (loose) problems.push(`${at(loose)}: a list in a side panel takes its height from its entries here, so a long list cannot scroll`);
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
    assert.ok(row.includes("h-full"), "the row fills its place, which is what gives the panels their height");
    assert.deepEqual(row.filter((word) => SIDEWAYS_CLIP.test(bare(word))), [], "the row does not clip sideways");
    assert.deepEqual(row.filter((word) => NOT_A_ROW.test(bare(word)) || WIDTH.test(bare(word))), [], "the row is one line, as wide as its place");

    const side = shared("SplitPageSide");
    assert.ok(side.includes("shrink-0"), "a side panel is not squeezed");
    assert.ok(side.includes("flex") && side.includes("flex-col"), "a side panel is a column, so a list in it can fill it and scroll");
    assert.ok(side.includes("border-r"), "a side panel is set off from what follows it");
    assert.deepEqual(side.filter((word) => word !== "shrink-0" && GROWS_OR_SHRINKS.test(bare(word))), [], "at no width");
    assert.ok(!side.map(bare).includes("hidden"), "a side panel is shown at every width");

    const column = shared("SplitPageContent");
    assert.ok(column.includes("flex-1"), "the content column takes the room that is left");
    const floors = column.filter((word) => /^min-w-/.test(bare(word)));
    assert.deepEqual(floors, ["min-w-80"], "the content column has one smallest width, and it is not zero or automatic");
    assert.deepEqual(column.filter((word) => word !== "flex-1" && GROWS_OR_SHRINKS.test(bare(word))), [], "at no width");
    assert.ok(!column.map(bare).includes("hidden"), "the content column is shown at every width");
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
    one(`<SplitPage><SplitPageSide className="w-80">a</SplitPageSide><Detail /></SplitPage>`, /holds 0 content columns/);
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
    // What sits directly in the row, and the row's own layout.
    one(`<SplitPage><div className="w-80 shrink-0 flex flex-col bg-card">a</div><SplitPageContent>b</SplitPageContent></SplitPage>`, /plain <div> directly inside/);
    assert.match(report(`<SplitPage><SplitPageSide className="w-80">a</SplitPageSide>{x ? <SplitPageContent>b</SplitPageContent> : <div className="flex-1 flex flex-col">c</div>}</SplitPage>`).join("; "), /plain <div> directly inside/);
    assert.deepEqual(report(fine.replace("</SplitPage>", "<Toaster />{open && <Dialog><div>d</div></Dialog>}</SplitPage>")), []);
    one(fine.replace("overflow-y-hidden", "flex-col md:flex-row"), /is given flex-col/);
    one(fine.replace("overflow-y-hidden", "flex-wrap"), /is given flex-wrap/);
    one(fine.replace("overflow-y-hidden", "overflow-hidden!"), /cuts off/);
    one(fine.replace(`"w-80 bg-card"`, `"md:w-80 bg-card"`), /no width/);
    one(fine.replace(`"w-80 bg-card"`, `"w-auto bg-card"`), /no width/);
    // Panels in other spellings.
    one(`<div className="flex h-full"><div className="w-1/3 border-r bg-card overflow-y-auto">a</div><div className="flex-1">b</div></div>`, /built by hand/);
    one(`<div className="flex h-full"><div className="flex-1">b</div><div className="w-[30%] border-l">a</div></div>`, /built by hand/);
    one(`<div className="grid lg:grid-cols-[1fr_320px] gap-5"><div>a</div><div>b</div></div>`, /built by hand/);
    one(`<div className="grid grid-cols-[minmax(0,1fr)_20rem]"><div>a</div><div>b</div></div>`, /built by hand/);
    assert.deepEqual(report(`<div className="grid grid-cols-[200px_1fr] gap-2"><span className="w-[200px] border-r">l</span><span>v</span></div>`), []);
    // A list in a side panel, in every box around it.
    one(fine.replace(">a</SplitPageSide>", `><div className="p-6 flex flex-col"><ScrollArea className="flex-1 min-h-0">a</ScrollArea></div></SplitPageSide>`), /cannot scroll/);
    one(fine.replace(">a</SplitPageSide>", `><ScrollArea className="px-3">a</ScrollArea></SplitPageSide>`), /cannot scroll/);
    assert.deepEqual(report(fine.replace(">a</SplitPageSide>", `><div className="flex-1 overflow-hidden"><ScrollArea className="h-full">a</ScrollArea></div><div className="h-64"><ScrollArea className="h-full">c</ScrollArea></div><ScrollArea className="h-40">b</ScrollArea><ScrollArea className="max-h-64">d</ScrollArea></SplitPageSide>`)), []);
    // A share of a column needs a column around it; `h-full` needs a box with a height; a cap needs a column.
    one(fine.replace(">a</SplitPageSide>", `><div className="p-6 min-h-0 flex-1"><ScrollArea className="flex-1 min-h-0">a</ScrollArea></div></SplitPageSide>`), /cannot scroll/);
    one(fine.replace(">a</SplitPageSide>", `><div className="p-2">x</div><ScrollArea className="h-full">a</ScrollArea></SplitPageSide>`), /cannot scroll/);
    one(fine.replace(">a</SplitPageSide>", `><Collapsible><CollapsibleContent><ScrollArea className="max-h-64">a</ScrollArea></CollapsibleContent></Collapsible></SplitPageSide>`), /cannot scroll/);
    // A panel or the column hidden at some width.
    one(fine.replace(`"w-80 bg-card"`, `"hidden md:flex w-80 bg-card"`), /SplitPageSide is given hidden/);
    one(fine.replace(`"w-80 bg-card"`, `"w-80 max-md:hidden"`), /SplitPageSide is given hidden/);
    one(fine.replace(`"flex flex-col overflow-hidden"`, `"hidden md:flex flex-col"`), /SplitPageContent is given hidden/);
    // A class for an element's children is not a class of the element.
    assert.deepEqual(report(`<SplitPage><SplitPageSide className="w-80">a</SplitPageSide><SplitPageContent className="[&>div]:w-full">b</SplitPageContent></SplitPage>`), []);
    assert.deepEqual(report(`<TabsList className="min-h-10 [&>button]:h-8 *:flex-none">a</TabsList>`), []);
    one(`<TabsList className="w-max max-w-none">a</TabsList>`, /TabsList is given/);
    one(`<TabsList className="h-full">a</TabsList>`, /TabsList is given h-full/);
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
    assert.deepEqual(strip.filter((word) => /^max-w-/.test(bare(word)) && word !== "max-w-full"), [], "nor a wider limit at some width");
  });

  it("breaks a long name in a dialog's title and description", () => {
    // A dialog is a fixed box that nothing scrolls sideways: a name with no space in it would
    // widen it and take the buttons in its footer out of reach.
    for (const [path, parts] of [["src/components/ui/dialog.tsx", 2], ["src/components/ui/alert-dialog.tsx", 2]] as const) {
      const broken = readFileSync(path, "utf8").split("\n").filter((line) => /className=\{cn\("[^"]*\bwrap-anywhere\b[^"]*", className\)\}/.test(line));
      assert.equal(broken.length, parts, `${path}: the title and the description both carry wrap-anywhere`);
    }
  });

  it("scrolls a table inside its own box", () => {
    const box = rootClasses(TABLE, "Table");
    assert.ok(box.includes("overflow-x-auto"));
    assert.deepEqual(box.filter((word) => SIDEWAYS_CLIP.test(bare(word))), [], "at every width");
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
    // Radix lays the children out in a table box, which grows with them: as a block, text that
    // should end in an ellipsis does, and a side list is not widened by one long name.
    const viewport = tags(component(SCROLL_AREA, "ScrollArea")).find((tag) => nameOf(tag) === "ScrollAreaPrimitive.Viewport");
    assert.ok(viewport, "the viewport is rendered");
    const attribute = viewport.attributes.properties.find((property) => ts.isJsxAttribute(property) && property.name.getText() === "className");
    assert.match(attribute?.getText() ?? "", /(^|[\s"])\[&>div\]:block!/, "the box around the children is a block");
  });
});
