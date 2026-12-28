import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// The bounds of a numeric CLI leaf live on the backend mapper and reach a screen through
// `capabilities.ranges`. This reads every source file of the project and fails on one that writes a
// range out itself: an object literal whose `min` and `max` are both a number, a sum of numbers, text
// that starts with a digit, an UPPER_CASE constant or a constant of the same file that holds one of these.
//
// It does not see a range in another form: a lone bound, a tuple, two arguments of a call, other key
// names, or a lower-case constant imported from another file.

const SRC = fileURLToPath(new URL("../..", import.meta.url));

/**
 * The ranges written in the frontend and why: none is the served bound of one numeric CLI leaf. A holder
 * has one range unless a count says otherwise, so another range beside a listed one fails.
 */
const WRITTEN: Record<string, string | { count: number; why: string }> = {
  "app/monitoring/page.tsx LOG_LINES_RANGE": "the lines of a log view",
  "components/sites/sites-form.ts INSTANCE_RANGES": { count: 2, why: "the instance form" },
  "components/service/pppoe-server/SessionLabelRegistryDialog.tsx SessionLabelRegistryDialog": "a session label's priority",
  "lib/account-rules.ts PASSWORD_BOUNDS": "an account's password length",
  "lib/api/bgp-save-ops.ts U16": "one part of a route distinguisher or route target",
  "lib/api/bgp-save-ops.ts U32": "one part of a route distinguisher or route target",
  "lib/api/l2tp-save-ops.ts PEER_INTERFACE_ID_SECRET_LENGTH": "a text length",
  "lib/api/pki-save-ops.ts DAYS_RANGE": "the backend's limit for a generated certificate",
  "lib/api/power-schedule.ts SCHEDULE_MINUTES_RANGE": "an op-mode argument",
  "lib/api/pppoe-server-save-ops.ts PEER_INTERFACE_ID_SECRET_LENGTH": "a text length",
  "lib/apps-catalog.ts NFQUEUE_RANGE": "the app catalog, which is frontend data",
  "lib/pppoe/sessionFilters.ts WHOLE": "a filter over the session list",
  "lib/pppoe/sessionLabels.ts FACTOR_RANGE": "a session label's factor",
  "lib/api/tunnel-save-ops.ts TCLASS_BOUNDS": "hex text, which the lab checks with a regex",
  "lib/validators/flowlabel.ts FLOWLABEL_BOUNDS": "hex text, which the lab checks with a regex",
  "lib/validators/number-range.ts ANY_WHOLE": "any whole number",
  "lib/validators/port-multi.ts PORT_RANGE": "any TCP or UDP port",
};

/** The files that read the shared port range: port lists and spans, URLs, and forms with no capabilities. */
const PORT_RANGE_READERS = [
  "components/monitoring/FilterBuilderModal.tsx",
  "components/monitoring/filter-bpf.ts",
  "components/sites/sites-form.ts",
  "lib/api/cgnat-save-ops.ts",
  "lib/api/container-save-ops.ts",
  "lib/apps-catalog.ts",
  "lib/validators/port-multi.ts",
  "lib/validators/web-url.ts",
];

function sourceFiles(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.ts$|-test-fixtures\.ts$/.test(file))
    .sort();
}

/** The text of a property name: `min`, `"min"` or `["min"]`. */
function keyText(name: ts.PropertyName): string {
  if (ts.isComputedPropertyName(name)) return ts.isStringLiteralLike(name.expression) ? name.expression.text : "";
  return ts.isPrivateIdentifier(name) ? "" : name.text;
}

/** A bound written out. `constants` are the names of the file's own constants that hold one. */
function isWritten(node: ts.Expression, constants: ReadonlySet<string>): boolean {
  const written = (child: ts.Expression) => isWritten(child, constants);
  if (ts.isNumericLiteral(node)) return true;
  if (ts.isStringLiteralLike(node)) return /^\d/.test(node.text);
  if (ts.isTemplateExpression(node)) return /^\d/.test(node.head.text);
  if (ts.isPrefixUnaryExpression(node)) return written(node.operand);
  if (ts.isBinaryExpression(node)) return written(node.left) && written(node.right);
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return written(node.expression);
  if (ts.isPropertyAccessExpression(node)) return written(node.expression);
  if (ts.isCallExpression(node)) return /^(Math\.\w+|Number)$/.test(node.expression.getText()) && node.arguments.every(written);
  return ts.isIdentifier(node) && (node.text === "Number" || /^[A-Z][A-Z0-9_]*$/.test(node.text) || constants.has(node.text));
}

/** The names of the `const`s of a file that hold a written bound, or an object of them. */
function writtenConstants(root: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && node.parent.flags & ts.NodeFlags.Const) {
      const value = node.initializer;
      const holds = ts.isObjectLiteralExpression(value)
        ? value.properties.length > 0 && value.properties.every((p) => ts.isPropertyAssignment(p) && isWritten(p.initializer, names))
        : isWritten(value, names);
      if (holds) names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return names;
}

/**
 * One entry per written range: the name of the outermost constant or function that holds it. A `max`
 * of 0 is no range: it fills a message value the problem has none for.
 */
function writtenRanges(file: string, source: string): string[] {
  const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const constants = writtenConstants(root);
  const found: string[] = [];
  const visit = (node: ts.Node, holder: string) => {
    const name = holder || (ts.isVariableDeclaration(node) && /^[A-Z]/.test(node.name.getText(root)) ? node.name.getText(root) : "")
      || (ts.isFunctionDeclaration(node) && node.name?.text) || "";
    if (ts.isObjectLiteralExpression(node)) {
      const value = (key: string): ts.Expression | undefined => {
        for (const property of node.properties) {
          if (ts.isPropertyAssignment(property) && keyText(property.name) === key) return property.initializer;
          if (ts.isShorthandPropertyAssignment(property) && property.name.text === key) return property.name;
        }
      };
      const [min, max] = [value("min"), value("max")];
      if (min && max && isWritten(min, constants) && isWritten(max, constants) && max.getText(root) !== "0") found.push(name || "(top level)");
    }
    ts.forEachChild(node, (child) => visit(child, name));
  };
  visit(root, "");
  return found.map((name) => `${file} ${name}`);
}

describe("the bounds of a numeric leaf", () => {
  const files = sourceFiles().map((file) => ({ file, source: readFileSync(join(SRC, file), "utf8") }));

  it("come from the capabilities, never from a range written in the frontend", () => {
    assert.ok(files.length > 500, String(files.length));
    const expected = Object.entries(WRITTEN).flatMap(([name, entry]) =>
      Array<string>(typeof entry === "string" ? 1 : entry.count).fill(name));
    assert.deepEqual(files.flatMap(({ file, source }) => writtenRanges(file, source)).sort(), expected.sort());
  });

  it("leave the shared port range to port lists, URLs and forms with no capabilities", () => {
    assert.deepEqual(files.filter(({ source }) => /\bPORT_RANGE\b/.test(source)).map(({ file }) => file), PORT_RANGE_READERS);
  });

  it("are seen by the scan in every form they were written in", () => {
    const names = (source: string) => writtenRanges("a.tsx", source);
    assert.deepEqual(names("export const MTU: NumberRange = { min: 68, max: 16_000 };"), ["a.tsx MTU"]);
    assert.deepEqual(names("const R = {\n  a: {\n    min: LOW,\n    max: Number.POSITIVE_INFINITY,\n  },\n} as const;"), ["a.tsx R"]);
    assert.deepEqual(names("const r = caps?.ranges.x ?? { min: 1, max: MTU.max };"), ["a.tsx (top level)"]);
    assert.deepEqual(names('const e = <Field range={{ "min": -1, "max": 5 }} />;'), ["a.tsx (top level)"]);
    assert.deepEqual(names("export function Modal() { return check({ min: 1, max: 5 }); }"), ["a.tsx Modal"]);
    // One entry per range, so a second one in a listed holder counts.
    assert.deepEqual(names("const R = { a: { min: 1, max: 2 }, b: { min: 1, max: 2 } };"), ["a.tsx R", "a.tsx R"]);
    assert.deepEqual(names("const R = { min: 0, max: 2 ** 32 - 1 };"), ["a.tsx R"]);
    assert.deepEqual(names("const R = { min: 0, max: Math.pow(2, 32) };"), ["a.tsx R"]);
    assert.deepEqual(names("const min = 1; const max = 5; const r = { min, max };"), ["a.tsx (top level)"]);
    assert.deepEqual(names("const low = 1; const high = low + 4; const r = { min: low, max: high };"), ["a.tsx (top level)"]);
    assert.deepEqual(names("const limits = { low: 1, high: 5 }; const r = { min: limits.low, max: limits.high };"), ["a.tsx (top level)"]);
    assert.deepEqual(names('const R = { ["min"]: 1, ["max"]: 5 };'), ["a.tsx R"]);
    assert.deepEqual(names('const R = { min: "0x0", max: `0x${TOP.toString(16)}` };'), ["a.tsx R"]);
    assert.deepEqual(names("const { min, max } = caps.ranges.x; const r = { min, max };"), []);
    assert.deepEqual(names("const r = { min: range.min, max: range.max }; const s = { min: 5 };"), []);
    assert.deepEqual(names("t(key, { min: 0, max: 0, ...values });"), []);
  });
});
