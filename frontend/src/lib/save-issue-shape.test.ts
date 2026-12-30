import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

// A failed save check is a `SaveIssue` (`{ problem, params }`), built by the helpers of
// `lib/save-issue.ts`. This reads every source file and fails on one that declares, builds or reads
// a problem in another shape, or writes a helper out again. It sees names and syntax, not types: a
// problem held in a variable named after something else, or a range check split over two statements,
// passes.

const SRC = join(import.meta.dirname, "..");
const HOME = "lib/save-issue.ts";

const PROBLEM_TYPE = /(?:Problem|Issue|Error)$/;
const PROBLEM_NAME = /^(?:problem|issue|\w+(?:Problem|Issue))$/;

const nameOf = (node: { name?: ts.Node }) => (node.name && ts.isIdentifier(node.name) ? node.name.text : "");
const text = (node: ts.Node) => node.getText().replace(/\s+/g, " ");

/** The object types a declared type is made of: the members of a union or an intersection, one by one. */
function objectTypes(node: ts.TypeNode): ts.TypeLiteralNode[] {
  if (ts.isTypeLiteralNode(node)) return [node];
  if (ts.isParenthesizedTypeNode(node)) return objectTypes(node.type);
  return ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node) ? node.types.flatMap(objectTypes) : [];
}

const hasKey = (members: ts.NodeArray<ts.TypeElement>) => members.some((member) => nameOf(member) === "key");

/** What a branch returns, or undefined. */
function returned(branch: ts.Statement): ts.Expression | undefined {
  const last = ts.isBlock(branch) ? branch.statements.at(-1) : branch;
  return last && ts.isReturnStatement(last) ? last.expression : undefined;
}

/**
 * The range of a condition that is one range check, last in its chain: `a && !inRange(value, range)`
 * where the branch is the refusal, `!range || inRange(value, range)` where it is the pass.
 */
function checkedRange(condition: ts.Expression, refused: boolean): string | null {
  const chain = refused ? ts.SyntaxKind.AmpersandAmpersandToken : ts.SyntaxKind.BarBarToken;
  let check = condition;
  while (ts.isBinaryExpression(check) && check.operatorToken.kind === chain) {
    // Two ranges the value may lie in are no single range.
    if (/\binRange\(/.test(text(check.left))) return null;
    check = check.right;
  }
  if (refused) {
    if (!ts.isPrefixUnaryExpression(check)) return null;
    check = check.operand;
  }
  return ts.isCallExpression(check) && text(check.expression) === "inRange" ? text(check.arguments[1]) : null;
}

const SHAPES: Record<string, { found: (node: ts.Node) => boolean; copies: string[]; others: string[] }> = {
  "a problem type with a `key`": {
    found: (node) =>
      (ts.isInterfaceDeclaration(node) && PROBLEM_TYPE.test(node.name.text) && hasKey(node.members)) ||
      (ts.isTypeAliasDeclaration(node) && PROBLEM_TYPE.test(node.name.text) && objectTypes(node.type).some((type) => hasKey(type.members))),
    copies: [
      "export interface VtiProblem { key: VtiProblemKey; values?: Record<string, string | number>; }",
      'export type NTPServerProblem = { key: "nameRequired" } | { key: "nameTaken"; values: { name: string } };',
      'type RpkiProblem = ({ key: "range" } & NumberRange) | SaveIssue<"nameRequired">;',
    ],
    others: [
      'export interface VtiProblem extends SaveIssue<VtiProblemKey> { lists?: Record<string, readonly string[]>; }',
      "interface Column { key: string; values: string[] }",
    ],
  },
  "a problem object with `key` and `values`": {
    found: (node) => {
      if (!ts.isObjectLiteralExpression(node)) return false;
      const names = node.properties.map(nameOf);
      return names.includes("key") && names.includes("values");
    },
    copies: [
      'const a = () => ({ key: "nameTaken", values: { name } });',
      "function problem(key: K, values?: V) { return values ? { key, values } : { key }; }",
      "function problem(key: K, label: L, values: V, tab: T) { return { key, label, values, tab }; }",
    ],
    others: ['const a = saveIssue("nameTaken", { name });', 'const row = { key: "mode", label: "Mode", options: modes };'],
  },
  "a problem read by `key` or `values`": {
    found: (node) =>
      ts.isPropertyAccessExpression(node) &&
      (node.name.text === "key" || node.name.text === "values") &&
      ts.isIdentifier(node.expression) &&
      PROBLEM_NAME.test(node.expression.text),
    copies: ["setError(t(`errors.${problem.key}`));", "tc(issue.problem, issue?.values);", "t(owampProblem.key);"],
    others: ["t(`errors.${issue.problem}`, issue.params);", "rows.map((row) => row.key);"],
  },
  "a problem without `params`": {
    found: (node) =>
      ts.isObjectLiteralExpression(node) &&
      node.properties.some((p) => ts.isPropertyAssignment(p) && nameOf(p) === "problem" && ts.isStringLiteral(p.initializer)) &&
      node.properties.every((p) => nameOf(p) === "problem" || nameOf(p) === "name"),
    copies: [
      'function f() { return { problem: "nameRequired" }; }',
      'function f() { return { problem: "memberInUse", name: member }; }',
      'function f() { return taken ? { problem: "nameExists" } : null; }',
      'const f = () => ({ problem: "nameRequired" });',
    ],
    others: [
      'function f() { return saveIssue("nameRequired"); }',
      'function f() { return { networks, problem: "networkExists" }; }',
    ],
  },
  "`rangeIssue` written out": {
    // A blank the check refuses too (`!value || !inRange(...)`) is another rule: `rangeIssue` passes a blank.
    found: (node) => {
      const [check, answer, refused] = ts.isIfStatement(node)
        ? [node.expression, returned(node.thenStatement), true]
        : ts.isConditionalExpression(node)
          ? node.whenTrue.kind === ts.SyntaxKind.NullKeyword
            ? [node.condition, node.whenFalse, false]
            : [node.condition, node.whenTrue, true]
          : [];
      const range = check && answer && checkedRange(check, refused);
      if (!range) return false;
      const shown = text(answer);
      return [`${range}.min`, `...${range} `, `...${range},`, `, ${range})`].some((bounds) => shown.includes(bounds));
    },
    copies: [
      'function f() { if (!inRange(port, range)) return saveIssue("portRange", { min: range.min, max: range.max }); }',
      'function f() { if (value && !inRange(value, range)) { return saveIssue(key, { ...range }); } }',
      'function f() { if (!inRange(n.mtu, r.mtu)) return rangeProblem("mtu", "basic", r.mtu); }',
      "const f = () => inRange(value, range) ? null : saveIssue(key, { min: range.min, max: range.max });",
      "const f = () => !range || inRange(value, range) ? null : { ...saveIssue(key, { ...range }), field };",
      'const f = () => !inRange(value, range) ? saveIssue("outOfRange", range) : null;',
    ],
    others: [
      'function f() { return rangeIssue("portRange", port, range); }',
      'function f() { if (!id || !inRange(id, range)) return saveIssue("idRange", { ...range }); }',
      'function f() { if (!inRange(n.aging, r.off) && !inRange(n.aging, r.on)) return saveIssue("agingRange", { min: r.on.min }); }',
      "const f = () => inRange(id, range) ? Number(id) : null;",
    ],
  },
  "`first` written out": {
    found: (node) => ts.isBinaryExpression(node) && /\.find\(\(?(\w+)\)? => \1(?: !== null)?\) \?\? null$/.test(text(node)),
    copies: [
      "function first<T>(...checks: (T | null)[]): T | null { return checks.find((check) => check !== null) ?? null; }",
      "const first = (...checks: (TunnelProblem | null)[]) => checks.find((c) => c !== null) ?? null;",
      "return [...flow, ...match].find((p) => p) ?? null;",
    ],
    others: [
      "function f() { return rows.find((row) => row.id === id) ?? null; }",
      "const target = ids.map((id) => document.getElementById(id)).find((element) => element !== null);",
    ],
  },
};

/** Files whose matching code is another job, with the reason. */
const EXEMPT: Record<string, Record<string, string>> = {
  "a problem object with `key` and `values`": {
    "components/vpn/ImportConfigModal.tsx": "the notices about an imported file, which block no save",
    "lib/api/power-schedule.ts": "the time left until a scheduled action, a message and no problem",
    "lib/unified-view/registry.ts": "the headings of the unified view, messages and no problems",
  },
  "a problem without `params`": {
    "lib/api/power-schedule.ts": "answers either a request or the message key that blocks it",
  },
};

function shapesIn(path: string, source: string): Set<string> {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = new Set<string>();
  const visit = (node: ts.Node) => {
    for (const [name, shape] of Object.entries(SHAPES)) if (shape.found(node)) found.add(name);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe("the shape of a failed save check", () => {
  for (const [name, { copies, others }] of Object.entries(SHAPES)) {
    it(`${name}: the scan finds each copy and no lookalike`, () => {
      for (const copy of copies) assert.ok(shapesIn("copy.ts", copy).has(name), copy);
      for (const other of others) assert.ok(!shapesIn("other.ts", other).has(name), other);
    });
  }

  it("is SaveIssue in every source file", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .map((path) => path.split(sep).join("/"))
      .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) && path !== HOME);
    const hits: Record<string, string[]> = {};
    for (const path of files) {
      for (const name of shapesIn(path, readFileSync(join(SRC, path), "utf8"))) (hits[name] ??= []).push(path);
    }
    const expected = Object.fromEntries(Object.entries(EXEMPT).map(([name, paths]) => [name, Object.keys(paths)]));
    assert.deepEqual(hits, expected);
  });
});
