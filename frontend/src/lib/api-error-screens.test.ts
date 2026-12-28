import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

// A failed request is shown one way in the whole project: the catch hands what it caught to
// caughtMessage / answeredMessage with a translated fallback. The API client throws plain objects
// whose `message` is often its own English, so nothing reads that `message` or tests for an Error
// itself. A refusal (`success: false`) is thrown by the client method through throwIfFailed, so no
// screen checks `success`. These checks read every source file.

const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((name) => `src/${name.replaceAll("\\", "/")}`)
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
  .sort();

/** Files that read a caught failure themselves, and why. */
const READS_FAILURE: Record<string, string> = {
  "src/app/api/internal/create-user/route.ts": "a server route: what it caught is no API answer",
  "src/lib/api/client.ts": "makes the ApiError out of what fetch threw",
  "src/lib/backend-proxy.ts": "a server route: writes the proxy's own error answer",
  "src/lib/credential-account.ts": "a server helper: tells its own thrown Error from the library's",
};

/** Files that read `success` of an answer, and why. */
const READS_SUCCESS: Record<string, string> = {
  "src/components/config/PendingChangesBanner.tsx": "a refused commit is a report: conflicts, what is left on the router",
  "src/components/container/ContainersTab.tsx": "shows a command's output, failed or not",
  "src/components/container/ImagesTab.tsx": "shows a command's output, failed or not",
  "src/components/dashboard/RouterSetupWizard.tsx": "a refused setup carries a reason code the screen words",
  "src/components/sites/router-access.ts": "a refused removal or save carries a reason code the screen words",
  "src/lib/account-rules.ts": "zod's parse result",
  "src/lib/api-error.ts": "throwIfFailed itself",
  "src/lib/api/client.ts": "records a refusal for the bug report",
};

function parse(path: string, text = readFileSync(path, "utf8")): ts.SourceFile {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** The expression the identifier stands in, past parentheses and casts: `(err as ApiError)` for `err`. */
function outermost(node: ts.Node): ts.Node {
  let at = node;
  while (ts.isParenthesizedExpression(at.parent) || ts.isAsExpression(at.parent) || ts.isNonNullExpression(at.parent)) at = at.parent;
  return at;
}

/** Every caught value (a catch clause, `.catch(cb)`, the second callback of `.then`) with the code that has it. */
function caught(file: ts.SourceFile): { name: ts.BindingName; body: ts.Node }[] {
  const found: { name: ts.BindingName; body: ts.Node }[] = [];
  walk(file, (node) => {
    if (ts.isCatchClause(node) && node.variableDeclaration) found.push({ name: node.variableDeclaration.name, body: node.block });
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const method = node.expression.name.text;
    const handler = method === "catch" ? node.arguments[0] : method === "then" ? node.arguments[1] : undefined;
    if (handler && (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) && handler.parameters[0]) {
      found.push({ name: handler.parameters[0].name, body: handler.body });
    }
  });
  return found;
}

/** The lines that read the text of a caught value without the shared helpers. */
function handRead(file: ts.SourceFile): number[] {
  const lines = new Set<number>();
  const line = (node: ts.Node) => lines.add(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
  for (const { name, body } of caught(file)) {
    if (!ts.isIdentifier(name)) {
      line(name); // `catch ({ message })`
      continue;
    }
    walk(body, (node) => {
      if (!ts.isIdentifier(node) || node.text !== name.text) return;
      const { parent } = outermost(node);
      const property = ts.isPropertyAccessExpression(parent) && parent.expression === outermost(node) ? parent.name.text : null;
      if (property === "message" || property === "toString") line(node);
      if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword) line(node);
      if (ts.isTemplateSpan(parent)) line(node);
      if (ts.isCallExpression(parent) && parent.expression.getText(file) === "String") line(node);
    });
  }
  return [...lines];
}

/** The lines that throw an object literal: it is no Error, and the helpers do not show its text. */
function throwsObject(file: ts.SourceFile): number[] {
  const lines: number[] = [];
  walk(file, (node) => {
    if (!ts.isThrowStatement(node)) return;
    let thrown: ts.Expression = node.expression;
    while (ts.isAsExpression(thrown) || ts.isSatisfiesExpression(thrown) || ts.isParenthesizedExpression(thrown)) thrown = thrown.expression;
    if (ts.isObjectLiteralExpression(thrown)) lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
  });
  return lines;
}

/** The lines that read a `success`; `toast.success(...)` is a call, no read. */
function readsSuccess(file: ts.SourceFile): number[] {
  const lines: number[] = [];
  walk(file, (node) => {
    const called = ts.isCallExpression(node.parent ?? node) && (node.parent as ts.CallExpression).expression === node;
    if (ts.isPropertyAccessExpression(node) && node.name.text === "success" && !called) {
      lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
    }
  });
  return lines;
}

const outside = (exempt: Record<string, string>, scan: (file: ts.SourceFile) => number[]) =>
  sources.filter((path) => !Object.hasOwn(exempt, path)).flatMap((path) => scan(parse(path)).map((line) => `${path}:${line}`));

describe("a failed request on every screen", () => {
  it("is read through caughtMessage or answeredMessage", () => {
    assert.ok(sources.length > 500);
    assert.deepEqual(outside(READS_FAILURE, handRead), []);
  });

  it("is thrown as an Error or by the client, never as an object literal", () => {
    assert.deepEqual(outside({ "src/lib/api/client.ts": READS_FAILURE["src/lib/api/client.ts"] }, throwsObject), []);
    // An object typed ApiError and thrown by name is the same thing.
    const typed = sources.filter((path) => /\bconst \w+: ApiError = \{/.test(readFileSync(path, "utf8")));
    assert.deepEqual(typed, ["src/lib/api/client.ts"]);
  });

  it("is no `success` a screen checks", () => {
    assert.deepEqual(outside(READS_SUCCESS, readsSuccess), []);
  });

  it("has no exemption that is not needed", () => {
    for (const path of Object.keys(READS_FAILURE)) assert.notDeepEqual(handRead(parse(path)), [], path);
    for (const path of Object.keys(READS_SUCCESS)) assert.notDeepEqual(readsSuccess(parse(path)), [], path);
  });
});

describe("the scan", () => {
  const scan = (text: string) => handRead(parse("probe.ts", text)).length;

  it("finds every way a caught text was read by hand", () => {
    for (const read of [
      "err instanceof Error ? err.message : x",
      "(err as ApiError).message || x",
      "String(err)",
      "`${err}`",
    ]) {
      assert.equal(scan(`try { a(); } catch (err) { setError(${read}); }`), 1, read);
      assert.equal(scan(`a().catch((err) => setError(${read}));`), 1, read);
      assert.equal(scan(`a().then(b, (err: unknown) => { setError(${read}); });`), 1, read);
    }
    assert.equal(scan("try { a(); } catch ({ message }) { setError(message); }"), 1);
  });

  it("leaves the helpers, a status and another object's message", () => {
    for (const read of ["caughtMessage(err, x)", "(err as ApiError).status === 404", "isRefused(err)", "entry.message"]) {
      assert.equal(scan(`try { a(); } catch (err) { use(${read}); }`), 0, read);
    }
  });
});

describe("the shared pickers", () => {
  it("show a failed load of their own list as an error, with the backend's text or the translated one", () => {
    for (const [path, key] of [
      ["src/components/ui/interface-select.tsx", "interfaceSelect"],
      ["src/components/ui/vrf-select.tsx", "vrfSelect"],
    ]) {
      const source = readFileSync(path, "utf8");
      assert.match(source, /setLoadError\((?:isRefused\(err\) \? null : )?answeredMessage\(err, ""\)\);/, path);
      assert.ok(source.includes(`{loadError || t("${key}.loadFailed")}`), path);
      assert.match(source, /&& !loadFailed \? \(/, path);
    }
    // A user who may not read the VRFs gets an empty picker, no error.
    assert.match(readFileSync("src/components/ui/vrf-select.tsx", "utf8"), /setLoadError\(isRefused\(err\) \? null : /);
  });

  it("are what the OpenFabric Add forms use, with the interfaces of other domains left out", () => {
    const fields = readFileSync("src/components/openfabric/OpenfabricFormFields.tsx", "utf8");
    assert.match(fields, /filter=\{\(iface\) => !usedInterfaces\.includes\(iface\.name\)\}/);
    assert.doesNotMatch(fields, /getAllInterfaces|interfaces=\{/);
  });
});
