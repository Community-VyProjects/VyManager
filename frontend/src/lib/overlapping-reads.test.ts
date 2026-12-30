import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";
import { Answers, InOrder, Loads } from "./overlapping-reads";
import { sourceCode } from "./test-source";

const SRC = join(import.meta.dirname, "..");

describe("Loads", () => {
  it("lets only the read begun last set the screen", () => {
    const loads = new Loads();
    const first = loads.begin();
    assert.equal(first(), false);
    const second = loads.begin();
    assert.deepEqual([first(), second()], [true, false]);
    assert.equal(new Loads().begin()(), false); // another screen's reads are its own
  });
});

describe("Answers", () => {
  it("drops an answer only when a newer one is shown", () => {
    const answers = new Answers();
    const [first, second, third] = [answers.begin(), answers.begin(), answers.begin()];
    assert.equal(first.answered(), true); // the newer ones have not answered
    assert.equal(third.answered(), true);
    assert.equal(second.overtaken(), true);
    assert.equal(second.answered(), false);
    assert.equal(answers.begin().answered(), true);
  });

  it("keeps an older answer when the newer read failed", () => {
    const answers = new Answers();
    const [first, second] = [answers.begin(), answers.begin()];
    assert.equal(second.overtaken(), false); // asked by its failure, which shows nothing
    assert.equal(first.answered(), true);
  });

  it("drops every read begun before a state that came without one", () => {
    const answers = new Answers();
    const before = answers.begin();
    answers.supersede();
    const after = answers.begin();
    assert.deepEqual([before.answered(), after.answered()], [false, true]);
    assert.equal(after.newest(), true);
    answers.begin();
    assert.equal(after.newest(), false); // its failure is not the last word
  });
});

describe("InOrder", () => {
  it("sends one write at a time, in the order asked for, also after one that failed", async () => {
    const queue = new InOrder();
    const sent: string[] = [];
    const answer: Record<string, (ok: boolean) => void> = {};
    const write = (name: string) => queue.run(() => {
      sent.push(name);
      return new Promise<string>((resolve, reject) => {
        answer[name] = (ok) => (ok ? resolve(name) : reject(new Error(name)));
      });
    });
    const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
    const [first, second, third] = [write("first"), write("second"), write("third")];
    await settled();
    assert.deepEqual(sent, ["first"]);
    answer.first(true);
    assert.equal(await first, "first");
    await settled();
    assert.deepEqual(sent, ["first", "second"]);
    answer.second(false);
    await assert.rejects(second, /second/);
    await settled();
    answer.third(true);
    assert.equal(await third, "third");
  });
});

/** A read of the backend, by the name of the service method it is called with. */
const READ = /(?:[sS]ervice(?:\([^)]*\))?\.(?:get|list|read|load|check|fetch|status|diff|history|device|preview)\w*|\breadPickLists|\bdataFetcher!?)$/;
/** The functions modules keep that read in turn, such as `readSiteInstances`: found below. */
const readHelpers = new Set<string>();
/** What says that the answer still counts: a helper of this module, or an effect's own cleanup flag. */
const OLD = /^(?:overtaken\(\)|read\??\.overtaken\(\)|!read\.answered\(\)|stale|cancelled|!active)$/;
const COUNTS = /^(?:!overtaken\(\)|!read\.overtaken\(\)|read\.answered\(\)|!stale|!cancelled|active)(?: && |$)/;

type Fn = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration | ts.MethodDeclaration;
const isFn = (node: ts.Node): node is Fn =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node);
const isAsync = (node: Fn) => node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ?? false;
const parse = (text: string) => ts.createSourceFile("screen.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

/** Whether the node itself, or what it holds outside a function of its own, passes the test. */
function holds(node: ts.Node, test: (node: ts.Node) => boolean): boolean {
  if (test(node)) return true;
  return ts.forEachChild(node, (child) => (isFn(child) ? undefined : holds(child, test) || undefined)) ?? false;
}
const waits = (node: ts.Node) => holds(node, ts.isAwaitExpression);
/** Also a read handed on to be run, as in `apiClient.background(() => service.getStatus())`. */
const reads = (node: ts.Node): boolean =>
  holds(node, (inner) => {
    if (!ts.isCallExpression(inner)) return false;
    const called = inner.expression.getText().replace(/\s+/g, "");
    return READ.test(called) || readHelpers.has(called) || inner.arguments.some((given) => ts.isArrowFunction(given) && (!ts.isBlock(given.body) || isAsync(given)) && reads(given.body));
  });
/** It asks already, or is handed the question by the load it is part of. */
const asks = (node: Fn) =>
  node.parameters.some((parameter) => parameter.name.getText() === "overtaken") ||
  holds(node.body!, (inner) => ts.isVariableDeclaration(inner) && /\.begin\(\)$/.test(inner.initializer?.getText() ?? ""));
/** The functions of the file at hand that set state themselves: calling one sets it too. */
let ownSetters = new Set<string>();
const sets = (node: ts.Node) =>
  holds(node, (inner) => ts.isCallExpression(inner) && (/^set(?:[A-Z]\w*)?$/.test(inner.expression.getText()) || ownSetters.has(inner.expression.getText())));
/** The names of the plain functions declared anywhere in the file, with or without `useCallback`, that set state. */
function settersOf(source: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const made = ts.isCallExpression(node.initializer) && node.initializer.expression.getText() === "useCallback" ? node.initializer.arguments[0] : node.initializer;
      if (isFn(made) && !isAsync(made) && made.body && sets(made.body) && !reads(made.body)) names.add(node.name.getText());
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

const GUARD = /if \((?:overtaken\(\)|read\??\.overtaken\(\)|!read\.answered\(\)|stale|cancelled|!active)\) (?:return;|\{\s*return;\s*\})|if \((?:!overtaken\(\)|!read\.overtaken\(\)|read\.answered\(\)|!stale|!cancelled|active)\) (?=set|\{)|(?<=if \()(?:!overtaken\(\)|!stale|!cancelled) && /g;

/** The statements that set state after a wait without asking whether the answer still counts. */
function unasked(body: ts.Block, answered = false): string[] {
  const found: string[] = [];
  const block = (statement: ts.Statement): readonly ts.Statement[] => (ts.isBlock(statement) ? statement.statements : [statement]);
  // `sure`: nothing was waited for since the start, or since the question. Returns it for what follows.
  const walk = (statements: readonly ts.Statement[], start: boolean): boolean => {
    let sure = start;
    for (const statement of statements) {
      if (ts.isTryStatement(statement)) {
        const before = sure;
        const tried = walk(statement.tryBlock.statements, before);
        const caught = statement.catchClause ? walk(statement.catchClause.block.statements, before && !waits(statement.tryBlock)) : tried;
        sure = tried && caught;
        if (statement.finallyBlock) sure = walk(statement.finallyBlock.statements, before && !waits(statement)) && sure;
      } else if (ts.isIfStatement(statement) && !waits(statement.expression)) {
        const condition = statement.expression.getText();
        const then = block(statement.thenStatement);
        if (OLD.test(condition) && then.some(ts.isReturnStatement)) {
          walk(then, false); // it is old: it may set nothing on its way out either
          sure = true;
          continue;
        }
        const inThen = walk(then, sure || COUNTS.test(condition));
        const inElse = statement.elseStatement ? walk(block(statement.elseStatement), sure) : sure;
        sure = (then.some(ts.isReturnStatement) || (sure && inThen)) && inElse;
      } else {
        const waiting = waits(statement);
        if (sets(statement) && (!sure || waiting)) found.push(statement.getText().split("\n")[0]);
        if (waiting) sure = false;
      }
    }
    return sure;
  };
  walk(body.statements, !answered);
  return found;
}

/** The variable, member or function the node stands in. */
function nameOf(node: ts.Node): string {
  let named = node;
  while (named.parent && !((ts.isVariableDeclaration(named) || ts.isPropertyAssignment(named) || ts.isFunctionDeclaration(named)) && named.name)) named = named.parent;
  return (named as { name?: ts.Node }).name?.getText() ?? "";
}

/** Each async function that sets state and reads the backend, or asks already, by the name it is kept under. */
function readers(text: string): { name: string; unasked: string[] }[] {
  const found: { name: string; unasked: string[] }[] = [];
  const visit = (node: ts.Node) => {
    if (isFn(node) && isAsync(node) && node.body && ts.isBlock(node.body) && (reads(node.body) || asks(node)) && sets(node.body)) {
      found.push({ name: nameOf(node), unasked: unasked(node.body) });
    }
    // The same for a read taken with `then`: its callbacks run once it answered.
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(?:then|catch|finally)$/.test(node.expression.name.text) && reads(node.expression)) {
      for (const callback of node.arguments) {
        const sent = /^set[A-Z]\w*$/.test(callback.getText()) || (isFn(callback) && callback.body !== undefined && !ts.isBlock(callback.body) && sets(callback.body));
        if (sent) found.push({ name: nameOf(node), unasked: [callback.getText()] });
        else if (isFn(callback) && callback.body && ts.isBlock(callback.body) && sets(callback.body)) found.push({ name: nameOf(node), unasked: unasked(callback.body, true) });
      }
    }
    ts.forEachChild(node, visit);
  };
  const source = parse(text);
  ownSetters = new Set();
  ownSetters = settersOf(source);
  visit(source);
  return found;
}

/** The names of the module's own functions that read the backend and hand back what they read. */
function helpersOf(text: string): string[] {
  return parse(text).statements.flatMap((statement) => {
    const declared: [ts.Node | undefined, ts.Node | undefined][] = ts.isFunctionDeclaration(statement)
      ? [[statement.name, statement]]
      : ts.isVariableStatement(statement) ? statement.declarationList.declarations.map((one) => [one.name, one.initializer]) : [];
    return declared.flatMap(([name, fn]) => (name && fn && isFn(fn) && fn.body && !sets(fn.body) && reads(fn.body) ? [name.getText()] : []));
  });
}

/** Reads that cannot run twice at once, or whose answer is of what the user did, each with its reason. */
const ONCE: Record<string, string> = {
  "app/login/page.tsx checkOnboarding": "run once, when the page opens",
  "app/login/page.tsx finishLogin": "the end of one sign-in, whose form waits for it",
  "app/onboarding/page.tsx checkOnboardingAccess": "run once, when the page opens",
  "app/sites/page.tsx openDeleteSite": "opens a question: every control that could ask another waits (`counting`)",
  "components/bug-report/BugReportModal.tsx handleConnect": "one button, which waits for it with the dialog kept open (`busy`)",
  "components/bug-report/BugReportModal.tsx handlePreview": "one button: the form waits for it (`busy`)",
  "components/config/UnsavedChangesBanner.tsx handleConfirm": "a confirm: its button waits for it, and the answer is about that confirm",
  "components/container/ContainerFilesModal.tsx openFile": "no other file can be opened, nor this one left, until it is read (`loading`)",
  "components/dashboard/PppoeStatsCard.tsx fetchStats": "one button, which waits for it; the outcome is kept with the payload it began beside",
  "components/dashboard/InterfaceStatisticsCard.tsx InterfaceStatisticsCard": "run once, when the card is mounted",
  "components/dashboard/NetworkSpeedCard.tsx NetworkSpeedCard": "run once, when the card is mounted",
  "components/dashboard/RouterSetupWizard.tsx goOn": "one button: the wizard waits for it (`busy`)",
  "components/monitoring/SSHKeySetup.tsx refreshStatus": "read after a change: every button waits for that change (`busy`)",
  "components/service/dhcp-server/DHCPServerModal.tsx handleSubmit": "a save: its button waits for it",
  "components/session/BackupRestoreModal.tsx handlePreview": "one button: the file, its passphrase and the dialog wait for it (`busy`)",
  "components/sites/OwnCertificateOffer.tsx read": "one button, which waits for it (`reading`), or the question it opened",
};

describe("a read that sets state", () => {
  const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts"))
    .sort()
    .map((path) => [path, sourceCode(path)] as const);
  // A helper may call another one: again until none is new.
  for (let known = -1; known !== readHelpers.size; ) {
    known = readHelpers.size;
    for (const [, text] of sources) for (const name of helpersOf(text)) readHelpers.add(name);
  }
  const files = sources.filter(([path]) => !path.startsWith(join("lib", "api")));
  const all = files.flatMap(([path, text]) => readers(text).map((reader) => ({ ...reader, key: `${path} ${reader.name}` })));

  it("asks whether its answer still counts before it sets anything, in every screen, dialog, hook and store", () => {
    assert.ok(all.length > 100, String(all.length));
    const missing = all.filter(({ key, unasked: found }) => found.length > 0 && !(key in ONCE));
    assert.deepEqual(missing.map(({ key, unasked: found }) => `${key}: ${found.join(" | ")}`), []);
  });

  it("is listed as running once only where it does not ask", () => {
    const unguarded = new Set(all.filter(({ unasked: found }) => found.length > 0).map(({ key }) => key));
    assert.deepEqual(Object.keys(ONCE).filter((key) => !unguarded.has(key)), []);
  });

  it("is found by the check when one question is taken out", () => {
    // Each question of each file, removed one at a time: before a return, a statement, a block or a further condition.
    let removed = 0;
    const missed: string[] = [];
    for (const [path, text] of files) {
      const clean = readers(text);
      const count = clean.reduce((sum, { unasked: found }) => sum + found.length, 0);
      for (const guard of text.matchAll(GUARD)) {
        const without = text.slice(0, guard.index) + text.slice(guard.index + guard[0].length);
        const mutated = readers(without).reduce((sum, { unasked: found }) => sum + found.length, 0);
        if (mutated > count) removed += 1;
        else missed.push(path);
      }
    }
    assert.ok(removed > 200, String(removed));
    // These stand before a write and before a retry, not before state is set.
    const columns = join("hooks", "useColumnVisibility.ts");
    assert.deepEqual(missed, [columns, columns, join("store", "permissions-store.ts")]);
  });

  it("keeps no counter of its own", () => {
    const own = files
      .filter(([path, text]) => path !== join("lib", "overlapping-reads.ts") && /= \+\+\w+(?:\.current)?;|= \(\w+(?:\.current)? \+= 1\);|(\w+(?:\.current)?) \+= 1;\s*const \w+ = \1;/.test(text))
      .map(([path]) => path);
    assert.deepEqual(own, []);
  });

  it("leaves the unsaved changes to the banner stream, the one place that orders their reads", () => {
    const callers = files.filter(([, text]) => /configService\.getDiff\(/.test(text)).map(([path]) => path);
    assert.deepEqual(callers, [join("hooks", "useBannerEvents.ts")]);
  });
});
