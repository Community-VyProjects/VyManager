import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

// Every error a user reads goes through the one FormErrorLine, and a dialog shows a failed save
// between its fields and its buttons. The scan reads the JSX of every screen, so a new one cannot
// bring back its own box. Not followed: a class name built at run time, an error drawn in another
// colour than red, and an error held in a variable whose name does not say so.
const SRC = new URL("../../", import.meta.url);
const SHARED = "components/ui/form-error-line.tsx";
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((path) => path.replaceAll("\\", "/"))
  .filter((path) => path.endsWith(".tsx"));
const read = (path: string) => readFileSync(new URL(path, SRC), "utf8");

/** Errors that are part of something else, by file and the exact element text's start. */
const EXEMPT: Record<string, { start: string; reason: string }[]> = {
  "components/config/PendingChangesBanner.tsx": [
    { start: '<div role="alert" className="rounded border border-destructive/40', reason: "holds the list of changes left on the router" },
  ],
  "components/container/ContainerModal.tsx": [
    { start: '<p className="px-2 py-3 text-sm text-destructive', reason: "the empty text inside the image picker's list" },
  ],
  "components/container/GenericAppWizard.tsx": [
    { start: '<p className="text-xs text-destructive mt-0.5', reason: "one step's line in the deploy progress list" },
  ],
  "components/ui/interface-select.tsx": [
    { start: '<div className="px-2 py-1.5 text-sm text-destructive', reason: "the empty text inside the picker's list" },
  ],
  "components/ui/vrf-select.tsx": [
    { start: '<div className="px-2 py-1.5 text-sm text-destructive', reason: "the empty text inside the picker's list" },
  ],
};

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

const parse = (source: string) => ts.createSourceFile("screen.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const nameOf = (tag: Tag) => tag.tagName.getText();
const attribute = (tag: Tag, name: string) =>
  tag.attributes.properties.find(
    (property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === name,
  )?.initializer?.getText() ?? "";

function visit(node: ts.Node, each: (node: ts.Node) => void) {
  each(node);
  ts.forEachChild(node, (child) => visit(child, each));
}

/** Elements drawn as an error box, or a red line whose whole text is an error, instead of FormErrorLine. */
function handDrawn(source: string): string[] {
  const found: string[] = [];
  visit(parse(source), (node) => {
    if (!ts.isJsxElement(node)) return;
    const tag = node.openingElement;
    if (!/^(?:div|p|pre|span|Card)$/.test(nameOf(tag))) return;
    const classes = attribute(tag, "className");
    const box = /(?<![\w:-])bg-destructive\/\d+/.test(classes);
    const children = node.children.filter((child) => !(ts.isJsxText(child) && !child.text.trim()));
    // Beside icons only: a line with other text or elements in it is not just the error.
    const texts = children.filter((child) => !ts.isJsxSelfClosingElement(child));
    const text = texts.length === 1 && ts.isJsxExpression(texts[0]) ? texts[0].expression?.getText() ?? "" : "";
    const line = /(?<![\w:-])text-(?:destructive|red-\d+)\b/.test(classes) && /^(?:[\w.?]*[eE]rror|err)\b/.test(text);
    if (box || line) found.push(node.getText());
  });
  return found;
}

/** A dialog, or the form a child component or render function puts in one. */
const CONTENT = /^(?:(?:Dialog|Sheet|AlertDialog)Content|form)$/;
const FIELD = /^(?:Input|Textarea|Select|Checkbox|RadioGroup|Tabs|fieldset|\w+(?:Select|Fields?|Input|Picker|Form|Selector))$/;
/** A failed save by the names the dialogs use. Lists that failed to load have their own names and stay on top. */
const SAVE_ERROR = /(?<![\w])(?:error|saveError|submitError|apiError|deployError|restoreError|importError)\b(?!["(])/;

/** Errors by those names that are not of a save, so they stay where they are. */
const ABOVE_FIELDS = [
  "components/config/PendingChangesBanner.tsx: <FormErrorLine message={error} />", // the tabs under it are views, not fields
  "components/tokens/CreateTokenDialog.tsx: <FormErrorLine message={scope.error} />", // the list it stands for did not load
];

/** Save-error lines of a dialog with a field of that dialog after them. */
function aboveFields(source: string): string[] {
  const found: string[] = [];
  visit(parse(source), (content) => {
    if (!ts.isJsxElement(content) || !CONTENT.test(nameOf(content.openingElement))) return;
    const lines: Tag[] = [];
    const fields: number[] = [];
    visit(content, (node) => {
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      if (nameOf(node) === "FormErrorLine") lines.push(node);
      else if (FIELD.test(nameOf(node))) fields.push(node.getStart());
    });
    for (const line of lines) {
      if (SAVE_ERROR.test(attribute(line, "message")) && fields.some((field) => field >= line.getEnd())) found.push(line.getText());
    }
  });
  return found;
}

describe("the shared error line", () => {
  const shared = read(SHARED);

  it("is announced when it appears, keeps line breaks and scrolls a long message", () => {
    assert.match(shared, /if \(!message\) return null;/);
    assert.match(shared, /<div\s+role="alert"\s+className="[^"]*\bmax-h-60\b[^"]*\boverflow-y-auto\b/);
    assert.match(shared, /className="[^"]*\bwhitespace-pre-wrap\b[^"]*">\{message\}/);
  });

  it("is the only error box and error text on every screen", () => {
    assert.ok(files.includes(SHARED) && files.length > 300);
    const copies = files
      .filter((path) => path !== SHARED)
      .flatMap((path) =>
        handDrawn(read(path))
          .filter((text) => !EXEMPT[path]?.some(({ start }) => text.startsWith(start)))
          .map((text) => `${path}: ${text.slice(0, 120)}`),
      );
    assert.deepEqual(copies, []);
  });

  for (const [path, rows] of Object.entries(EXEMPT)) {
    it(`${path} still has the elements it is exempt for`, () => {
      const found = handDrawn(read(path));
      for (const { start, reason } of rows) assert.ok(found.some((text) => text.startsWith(start)), reason);
    });
  }

  it("shows a failed save below the fields of every dialog", () => {
    // A form inside a dialog is read twice.
    const above = new Set(files.flatMap((path) => aboveFields(read(path)).map((line) => `${path}: ${line}`)));
    assert.deepEqual([...above].sort(), ABOVE_FIELDS);
  });
});

describe("the scan", () => {
  for (const [name, jsx] of [
    ["the old box", '<div className="p-3 bg-destructive/10"><Icon /><pre>{error}</pre></div>'],
    ["a box with other classes and shade", '<div className="rounded border bg-destructive/5 p-2">{t("x")}</div>'],
    ["a card", '<Card className="border-destructive/50 bg-destructive/5"><b>{error}</b></Card>'],
    ["a red line", '<p className="text-sm text-destructive">{loadError}</p>'],
    ["a red line with an icon", '<p className="text-xs text-destructive"><AlertCircle />{err}</p>'],
    ["a red line of an object with a fallback", '<span className="text-red-500">{shown.error ?? t("failed")}</span>'],
  ]) {
    it(`finds ${name}`, () => assert.equal(handDrawn(`const x = ${jsx};`).length, 1));
  }

  for (const [name, jsx] of [
    ["a hover colour", '<div className="hover:bg-destructive/10">{name}</div>'],
    ["a required mark", '<span className="text-destructive">*</span>'],
    ["a badge", '<Badge className="bg-destructive/15 text-destructive">{label}</Badge>'],
    ["the shared line", "<FormErrorLine message={error} />"],
  ]) {
    it(`leaves ${name}`, () => assert.deepEqual(handDrawn(`const x = ${jsx};`), []));
  }

  const dialog = (body: string) => `const x = <DialogContent>${body}</DialogContent>;`;
  it("finds a save error above a field, bare or in a wrapper", () => {
    assert.equal(aboveFields(dialog("<FormErrorLine message={error} /><Input />")).length, 1);
    assert.equal(aboveFields(dialog("<div><FormErrorLine message={editor.error} /></div><RuleForm></RuleForm>")).length, 1);
    assert.equal(aboveFields(dialog("<FormErrorLine message={error ?? loadError} /><Tabs></Tabs>")).length, 1);
    assert.equal(aboveFields(dialog("<FormErrorLine message={problem ? t(problem) : error} /><TargetSelector />")).length, 1);
    assert.equal(aboveFields("const x = <form><FormErrorLine message={error} /><Input /></form>;").length, 1);
  });
  it("leaves a save error under the fields, and a load error above them", () => {
    assert.deepEqual(aboveFields(dialog("<FormErrorLine message={loadError} /><Input /><FormErrorLine message={error} /><DialogFooter />")), []);
  });
});
