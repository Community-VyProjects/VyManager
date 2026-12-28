import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// The bounds of a numeric CLI leaf live on the backend mapper and reach a screen through
// `capabilities.ranges`. This reads every source file of the project and fails on one that writes a
// range out itself, so a new screen cannot keep its own copy of a bound.

const SRC = fileURLToPath(new URL("../..", import.meta.url));

/** The ranges written in the frontend, each for a value that is not the bound of one CLI leaf. */
const WRITTEN: Record<string, string> = {
  "app/monitoring/page.tsx LOG_LINES_RANGE": "the lines of a log view",
  "components/sites/sites-form.ts INSTANCE_RANGES": "the instance form (two of its fields)",
  "components/service/pppoe-server/SessionLabelRegistryDialog.tsx SessionLabelRegistryDialog": "a session label's priority",
  "lib/account-rules.ts PASSWORD_BOUNDS": "an account's password length",
  "lib/api/bgp-save-ops.ts U16": "one part of a route distinguisher or route target",
  "lib/api/bgp-save-ops.ts U32": "one part of a route distinguisher or route target",
  "lib/api/l2tp-save-ops.ts PEER_INTERFACE_ID_SECRET_LENGTH": "a text length",
  "lib/api/pki-save-ops.ts DAYS_RANGE": "the backend's limit for a generated certificate",
  "lib/api/power-schedule.ts SCHEDULE_MINUTES_RANGE": "an op-mode argument",
  "lib/api/pppoe-server-save-ops.ts PEER_INTERFACE_ID_SECRET_LENGTH": "a text length",
  "lib/apps-catalog.ts MEMORY_MB_RANGE": "the app catalog, which is frontend data",
  "lib/apps-catalog.ts NFQUEUE_RANGE": "the app catalog, which is frontend data",
  "lib/pppoe/sessionFilters.ts WHOLE": "a filter over the session list",
  "lib/pppoe/sessionLabels.ts FACTOR_RANGE": "a session label's factor",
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

/** A number written out, `Number.X`, or a constant (`PORT_MIN`, `RANGE.min`). */
function isWritten(node: ts.Expression): boolean {
  if (ts.isNumericLiteral(node)) return true;
  if (ts.isPrefixUnaryExpression(node)) return isWritten(node.operand);
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return isWritten(node.expression);
  if (ts.isPropertyAccessExpression(node)) return isWritten(node.expression);
  return ts.isIdentifier(node) && (node.text === "Number" || /^[A-Z][A-Z0-9_]*$/.test(node.text));
}

/**
 * The names of the outermost constants and functions that hold an object literal with a written `min`
 * and `max`. A `max` of 0 is no range: it fills a message value the problem has none for.
 */
function writtenRanges(file: string, source: string): string[] {
  const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = new Set<string>();
  const visit = (node: ts.Node, holder: string) => {
    const name = holder || (ts.isVariableDeclaration(node) && /^[A-Z]/.test(node.name.getText(root)) ? node.name.getText(root) : "")
      || (ts.isFunctionDeclaration(node) && node.name?.text) || "";
    if (ts.isObjectLiteralExpression(node)) {
      const value = (key: string) =>
        node.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(root).replace(/["']/g, "") === key)?.initializer;
      const [min, max] = [value("min"), value("max")];
      if (min && max && isWritten(min) && isWritten(max) && max.getText(root) !== "0") found.add(name || "(top level)");
    }
    ts.forEachChild(node, (child) => visit(child, name));
  };
  visit(root, "");
  return [...found].map((name) => `${file} ${name}`);
}

describe("the bounds of a numeric leaf", () => {
  const files = sourceFiles().map((file) => ({ file, source: readFileSync(join(SRC, file), "utf8") }));

  it("come from the capabilities, never from a range written in the frontend", () => {
    assert.ok(files.length > 500, String(files.length));
    assert.deepEqual(files.flatMap(({ file, source }) => writtenRanges(file, source)).sort(), Object.keys(WRITTEN).sort());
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
    assert.deepEqual(names("const r = { min: range.min, max: range.max }; const s = { min: 5 };"), []);
    assert.deepEqual(names("t(key, { min: 0, max: 0, ...values });"), []);
  });
});
