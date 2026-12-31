import assert from "node:assert/strict";
import { describe, it } from "node:test";
import ts from "typescript";
import { bare, classes, nameOf, parse, sourcesUnder, tags, type Tag } from "@/lib/test-source";

// A part of a page or dialog that waits shows PartLoading or LineLoading; the page-wide waits are in
// PageStates.tsx. No other file draws a spinner outside a button, or writes a loading text of its own.
// A loading text is known by its key: it starts with one of the verbs below, or ends with "Loading". Not
// read: a key under another word ("waiting", which is mostly a stream with no data yet), a spinner drawn without a
// loader icon and without `animate-spin`, and a waiting part that shows nothing at all.

const VIEWS = "src/components/ui/part-loading.tsx";
const SHARED = [VIEWS, "src/components/ui/loading-spinner.tsx", "src/components/layout/PageStates.tsx"];

/** The waits drawn elsewhere, each with why it is not a part that waits. */
const OWN_WAIT: Record<string, { wait: string; reason: string }> = {
  "src/components/container/GenericAppWizard.tsx": { wait: "<Loader2>", reason: "the mark of the running step in a list of steps, between the marks of a waiting, a done and a failed one" },
  "src/components/dashboard/CardWaiting.tsx": { wait: 'tc("loading")', reason: "the dashboard cards' shared view: it also says that the stream has no data or is down" },
  "src/components/search/SearchOverlay.tsx": { wait: "<Loader2>", reason: "a mark inside the search field while the index is rebuilt: the results stay usable" },
  "src/components/ui/language-selector.tsx": { wait: "<Loader2>", reason: "takes the place of the icon of the language being switched to" },
};

const BUTTONS = /(^b|B)utton$|^AlertDialogAction$|^DropdownMenuItem$/;
const LOADERS = /^(Loader|Loader2|LoaderCircle|LoaderPinwheel|LoadingSpinner)$/;
const LOADING_KEY = /(^|\.)(applying|building|checking|fetching|loading|reading|saving)([A-Z]\w*)?$|Loading$/;
/** Where a picker says itself that its list is still on its way, and the text of a form's save button. */
const TEXT_PROPS = ["placeholder", "noneLabel", "emptyText", "savingLabel"];
/** The shared views, which take their text from the caller. */
const VIEW_NAMES = ["PartLoading", "LineLoading", "ScreenLoading"];

function ancestors(node: ts.Node): ts.Node[] {
  return node.parent ? [node.parent, ...ancestors(node.parent)] : [];
}

const insideButton = (node: ts.Node) => ancestors(node).some((outer) => ts.isJsxElement(outer) && BUTTONS.test(nameOf(outer.openingElement)));

/** The name a tag's component has where it is imported from: `Loader2 as Spinner` is a `Loader2`. */
function importedName(source: ts.SourceFile, name: string): string {
  for (const statement of source.statements) {
    const named = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined;
    if (!named || !ts.isNamedImports(named)) continue;
    const found = named.elements.find((element) => element.name.text === name);
    if (found) return (found.propertyName ?? found.name).text;
  }
  return name;
}

function ownSpinners(source: ts.SourceFile): string[] {
  const spins = (tag: Tag) => LOADERS.test(importedName(source, nameOf(tag))) || classes(tag).some((word) => bare(word) === "animate-spin");
  // A tag's own element is no button around it.
  return tags(source).filter((tag) => spins(tag) && !insideButton(ts.isJsxOpeningElement(tag) ? tag.parent : tag)).map((tag) => `<${nameOf(tag)}>`);
}

/** Whether the text a call returns is shown by a prop that may hold a loading text. */
function inTextProp(call: ts.Node): boolean {
  const prop = ancestors(call).find((outer) => ts.isJsxAttribute(outer) || ts.isJsxElement(outer) || ts.isJsxFragment(outer));
  if (!prop || !ts.isJsxAttribute(prop)) return false;
  const name = prop.name.getText();
  return TEXT_PROPS.includes(name) || (name === "message" && VIEW_NAMES.includes(nameOf(prop.parent.parent)));
}

function ownLoadingTexts(source: ts.SourceFile): string[] {
  const found: string[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isCallExpression(node) && /^t\w{0,3}$/.test(node.expression.getText())) {
      const inJsx = ancestors(node).some((outer) => ts.isJsxElement(outer) || ts.isJsxSelfClosingElement(outer) || ts.isJsxFragment(outer));
      if (keysOf(node.arguments[0]).some((key) => LOADING_KEY.test(key)) && inJsx && !insideButton(node) && !inTextProp(node)) found.push(node.getText());
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return found;
}

const SOURCES = sourcesUnder("src").map((path) => [path, parse(path)] as const);

/** The keys a translator call can ask for: the one written, or both sides of a pick. */
function keysOf(key: ts.Expression | undefined): string[] {
  if (!key) return [];
  if (ts.isStringLiteralLike(key)) return [key.text];
  if (ts.isParenthesizedExpression(key)) return keysOf(key.expression);
  return ts.isConditionalExpression(key) ? [...keysOf(key.whenTrue), ...keysOf(key.whenFalse)] : [];
}

const ownWaits = (source: ts.SourceFile) => [...ownSpinners(source), ...ownLoadingTexts(source)];
const sample = (jsx: string, imports = "") => ownWaits(parse("sample.tsx", `${imports}\nconst view = <>${jsx}</>;`));

describe("a part of a page or dialog that waits", () => {
  it("shows the shared view, in every file", () => {
    const own = SOURCES.filter(([path]) => !SHARED.includes(path))
      .map(([path, source]) => [path, ownWaits(source)] as const)
      .filter(([, waits]) => waits.length > 0);
    assert.deepEqual(Object.fromEntries(own), Object.fromEntries(Object.entries(OWN_WAIT).map(([path, { wait }]) => [path, [wait]])));
  });

  it("leaves the page-wide spinner to the page-wide views", () => {
    const users = SOURCES.filter(([, source]) => tags(source).some((tag) => nameOf(tag) === "LoadingSpinner")).map(([path]) => path);
    assert.deepEqual(users, ["src/components/layout/PageStates.tsx"]);
  });

  it("takes its text from the caller, or the common one", () => {
    const source = parse(VIEWS);
    const views = source.statements.filter(ts.isFunctionDeclaration);
    assert.deepEqual(views.map((view) => view.name?.text), ["PartLoading", "LineLoading"]);
    for (const view of views) {
      assert.match(view.getText(), /\{message \?\? tc\("loading"\)\}/);
      assert.deepEqual(tags(view).map(nameOf).slice(1), ["Loader2"]);
    }
  });

  for (const [name, jsx, waits, imports] of [
    ["a centred icon", '<div className="py-8"><Loader2 className="h-6 w-6 animate-spin" /></div>', ["<Loader2>"]],
    ["an icon that does not turn", "<LoaderCircle />", ["<LoaderCircle>"]],
    ["a renamed icon", "<Spin />", ["<Spin>"], 'import { Loader2 as Spin } from "lucide-react";'],
    ["another icon that turns", '<RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} />', ["<RefreshCw>"]],
    ["a drawn ring", '<div className="rounded-full border-2 animate-spin"></div>', ["<div>"]],
    ["a class for wide windows", '<Cog className="md:animate-spin" />', ["<Cog>"]],
    ["the page-wide spinner", '<LoadingSpinner message="" />', ["<LoadingSpinner>"]],
    ["a text alone", '<p>{tc("loading")}</p>', ['tc("loading")']],
    ["a text for one list", '<p>{loading ? t("orgs.loadingMembers") : null}</p>', ['t("orgs.loadingMembers")']],
    ["a text for a running action", '{busy && <p className="text-sm">{t("applying")}</p>}', ['t("applying")']],
    ["a text picked inside the call", '<p>{t(busy ? "loading" : "empty")}</p>', ['t(busy ? "loading" : "empty")']],
    ["a text in the empty view", '<EmptyState label={ready ? t("empty") : t("sessions.loading")} />', ['t("sessions.loading")']],
  ] as [string, string, string[], string?][]) {
    it(`finds ${name}`, () => assert.deepEqual(sample(jsx, imports), waits));
  }

  for (const [name, jsx] of [
    ["the shared views", '<div><PartLoading message={t("page.loadingLeases")} /><LineLoading /></div>'],
    ["a button's own icon and text", '<Button disabled={busy}>{busy ? <><Loader2 className="animate-spin" />{t("restore.reading")}</> : null}</Button>'],
    ["a turning refresh button", '<button><RefreshCw className={`h-4 ${busy ? "animate-spin" : ""}`} /></button>'],
    ["a picker that waits for its list", '<InterfaceSelect emptyText={loading ? t("interfaceSelect.loading") : t("none")} />'],
    ["a pulsing status dot", '<span className="h-2 w-2 animate-pulse" />'],
    ["a key that only contains the word", '<p>{t("advanced.noStrictLsaChecking")}</p>'],
  ]) {
    it(`leaves ${name} alone`, () => assert.deepEqual(sample(jsx), []));
  }
});
