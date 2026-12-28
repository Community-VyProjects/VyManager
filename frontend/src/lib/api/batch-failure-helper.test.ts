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

const nameOf = (node: ts.Node | null, file: ts.SourceFile) =>
  node ? ((node as ts.MethodDeclaration | ts.FunctionDeclaration | ts.VariableDeclaration).name?.getText(file) ?? "") : "";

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
    const unthrown = clients.flatMap((file) => {
      const source = ts.createSourceFile(file, readFileSync(join(dir, file), "utf8"), ts.ScriptTarget.Latest, true);
      // These two return the answer to a method of the same client that throws it: a sender the
      // client takes as an argument, and a batchConfigure called by its save.
      const thrownLater = (name: string) =>
        (name === "sendGlobalBatch" && /await this\.send\(operations\)/.test(source.text) && source.text.includes("throwIfFailed(")) ||
        (name === "batchConfigure" && source.text.includes("throwIfFailed(await this.batchConfigure("));
      const found: string[] = [];
      const visit = (node: ts.Node, owner: ts.Node | null) => {
        const own = ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node) ? node : null;
        // A variable inside a method (`const result = await ...`) is thrown by the method.
        const within = owner ?? own;
        if (ts.isCallExpression(node) && /^apiClient\.(post|put|patch|delete)$/.test(node.expression.getText(source))) {
          const route = node.arguments[0]?.getText(source) ?? "";
          // Separators and the SSH host-key pin are VyManager's own rows: no commit, so no refusal by answer.
          const commits = /^["`]\/vyos\/(?!firewall\/separators|monitoring).*\/(batch|reorder|reset|reset\/(peer|all|remote-access)|clear|restore)["`]$/.test(route);
          const thrown = within?.getText(source).includes("throwIfFailed(") || thrownLater(nameOf(within, source));
          if (commits && !thrown) {
            found.push(`${file} ${route}`);
          }
        }
        ts.forEachChild(node, (child) => visit(child, within));
      };
      visit(source, null);
      return found;
    });
    assert.deepEqual(unthrown, []);
  });

  it("ethernet re-exports nothing from api-error", () => {
    const source = readFileSync(join(dir, "ethernet.ts"), "utf8");
    assert.doesNotMatch(source, /export\s*\*/);
    assert.doesNotMatch(source, /export\s*\{[^}]*\b(rejectedCommit|throwIfFailed)\b/);
  });
});
