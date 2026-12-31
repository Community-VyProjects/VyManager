import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const dir = dirname(fileURLToPath(import.meta.url));
const clients = readdirSync(dir).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));

const API_ERROR_MODULES = new Set(["@/lib/api-error", "../api-error"]);
const HAND_CHECK =
  /(?:if \(\s*!\s*\w+\.success\s*\)|\.success === false\s*\))\s*(?:\{(?:[^{}]|\{[^{}]*\})*?)?throw\b/;

function importsOf(source: string, name: string): string[] {
  const modules: string[] = [];
  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    if (match[1].split(",").some((part) => part.trim() === name)) modules.push(match[2]);
  }
  return modules;
}

/** The routes that commit to, or act on, the router and answer a refusal as `success: false`. */
const ACTS = /^\/vyos\/(?!firewall\/separators\/|monitoring\/).*\/(batch|reorder|reset|reset\/(peer|all|remote-access)|clear|restore)$/;
/**
 * Two ways a client passes the answer on to a method of its own that throws it: a sender it takes
 * as an argument (the VRF screens give another), and a batchConfigure its save calls.
 */
const PASSED_ON = {
  sendGlobalBatch: ["bgp.ts", "isis.ts", "ospf.ts", "ospfv3.ts", "rpki.ts"],
  batchConfigure: ["https.ts"],
};

/** The name of the function a node is in: its method, or the constant an arrow function is kept in. */
function functionOf(node: ts.Node): { name: string; body: ts.Node } {
  let at = node;
  while (!ts.isSourceFile(at)) {
    if (ts.isMethodDeclaration(at) || ts.isFunctionDeclaration(at)) return { name: (at.name as ts.Identifier).text, body: at };
    if (ts.isVariableDeclaration(at) && at.initializer && ts.isArrowFunction(at.initializer)) return { name: (at.name as ts.Identifier).text, body: at };
    at = at.parent;
  }
  return { name: "", body: at };
}

/** Whether the answer of the call is what `throwIfFailed` is given: around the await, or by the constant it is kept in. */
function isThrown(call: ts.Node): boolean {
  const awaited = ts.isAwaitExpression(call.parent) ? call.parent : call;
  const { parent } = awaited;
  const given = (node: ts.Node) => ts.isCallExpression(node.parent) && (node.parent.expression as ts.Identifier).text === "throwIfFailed";
  if (given(awaited)) return true;
  if (!ts.isVariableDeclaration(parent) || !ts.isIdentifier(parent.name)) return false;
  const kept = parent.name.text;
  let thrown = false;
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && node.text === kept && given(node)) thrown = true;
    ts.forEachChild(node, visit);
  };
  visit(functionOf(call).body);
  return thrown;
}

describe("API clients throw a rejected commit through the shared helper", () => {
  for (const file of clients) {
    it(`${file} keeps no copy of the batch failure helper`, () => {
      const source = readFileSync(join(dir, file), "utf8");
      assert.doesNotMatch(source, HAND_CHECK);
      for (const name of ["throwIfFailed", "rejectedCommit"]) {
        for (const from of importsOf(source, name)) {
          assert.ok(API_ERROR_MODULES.has(from), `${name} is imported from ${from}`);
        }
      }
      if (source.includes("throwIfFailed(")) assert.equal(importsOf(source, "throwIfFailed").length, 1);
    });
  }

  it("throw the refusal of every batch, reorder, reset, clear and restore on the router", () => {
    const unthrown: string[] = [];
    const unread: string[] = [];
    let acts = 0;
    for (const file of clients.filter((name) => name !== "client.ts")) {
      const source = ts.createSourceFile(file, readFileSync(join(dir, file), "utf8"), ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && /^apiClient\.(post|put|patch|delete)$/.test(node.expression.getText(source))) {
          const [argument] = node.arguments;
          const written = argument && (ts.isStringLiteralLike(argument) || ts.isTemplateExpression(argument));
          const route = written ? argument.getText(source).slice(1, -1) : "";
          const { name } = functionOf(node);
          // The oauth client keeps its own path in a name; it sends nothing to the router.
          if (!written && source.text.includes("/vyos/")) unread.push(`${file} ${name}`);
          if (ACTS.test(route)) {
            acts += 1;
            const passedOn = Object.entries(PASSED_ON).some(([fn, files]) => fn === name && files.includes(file));
            if (!passedOn && !isThrown(node)) unthrown.push(`${file} ${route}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    assert.deepEqual(unthrown, []);
    // A route kept in a name would pass unseen.
    assert.deepEqual(unread, []);
    assert.ok(acts > 80, `${acts} routes`);
    for (const file of PASSED_ON.sendGlobalBatch) {
      const source = readFileSync(join(dir, file), "utf8");
      assert.match(source, /throwIfFailed\(await this\.send\(operations\)\)|const result = await this\.send\(operations\);[\s\S]{0,400}?\breturn throwIfFailed\(result\);/, file);
    }
    assert.match(readFileSync(join(dir, "https.ts"), "utf8"), /return throwIfFailed\(await this\.batchConfigure\(operations\)\);/);
  });

  it("ethernet re-exports nothing from api-error", () => {
    const source = readFileSync(join(dir, "ethernet.ts"), "utf8");
    assert.doesNotMatch(source, /export\s*\*/);
    assert.doesNotMatch(source, /export\s*\{[^}]*\b(rejectedCommit|throwIfFailed)\b/);
  });
});
