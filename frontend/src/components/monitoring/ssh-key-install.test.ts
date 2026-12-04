import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

import { noteStaged } from "@/lib/pending-signal";
import { installGenerated, installKey } from "./ssh-key-install";

const marks = () => {
  const made: string[] = [];
  return { made, mark: async () => { made.push("marked"); } };
};

describe("installing a generated key", () => {
  it("does not mark a key that was only staged: it is not on the device until it is committed", async () => {
    const { made, mark } = marks();
    const save = async () => { noteStaged(); return { success: true }; };

    assert.equal(await installKey(save, mark, "failed"), "pending");
    assert.deepEqual(made, []);
  });

  it("marks a key that went to the device at once", async () => {
    const { made, mark } = marks();

    assert.equal(await installKey(async () => ({ success: true }), mark, "failed"), "configured");
    assert.deepEqual(made, ["marked"]);
  });

  it("is not misled by a change staged before this save began", async () => {
    const { made, mark } = marks();
    noteStaged();

    assert.equal(await installKey(async () => ({ success: true }), mark, "failed"), "configured");
    assert.deepEqual(made, ["marked"]);
  });

  it("fails with the device's error, or the given words, and marks nothing", async () => {
    const { made, mark } = marks();

    await assert.rejects(installKey(async () => ({ success: false, error: "no such user" }), mark, "failed"), /no such user/);
    await assert.rejects(installKey(async () => ({ success: false }), mark, "failed"), /^Error: failed$/);
    await assert.rejects(installKey(async () => { noteStaged(); return { success: false }; }, mark, "failed"), /failed/);
    assert.deepEqual(made, []);
  });
});

describe("a key that could not be marked", () => {
  const refused = async () => { throw new Error("not allowed to mark"); };

  it("is not said to be configured: the failure is the caller's to show", async () => {
    await assert.rejects(installKey(async () => ({ success: true }), refused, "failed"), /not allowed to mark/);
    await assert.rejects(installGenerated("key", async () => ({ success: true }), refused, "failed"), /not allowed to mark/);
  });
});

describe("what generating a key comes to", () => {
  it("is configured, and said to be, only when the key went to the device at once", async () => {
    const { made, mark } = marks();
    const saved: string[] = [];
    const save = async (parts: string) => { saved.push(parts); return { success: true }; };

    assert.deepEqual(await installGenerated("key", save, mark, "failed"), { configured: true });
    assert.deepEqual([saved, made], [["key"], ["marked"]]);
  });

  it("waits for a commit, and is not said to be configured, when the key was staged", async () => {
    const { made, mark } = marks();
    const save = async () => { noteStaged(); return { success: true }; };

    assert.deepEqual(await installGenerated("key", save, mark, "failed"), { configured: false });
    assert.deepEqual(made, []);
  });

  it("installs nothing and says nothing of a key that could not be read", async () => {
    const { made, mark } = marks();
    const save = async () => { throw new Error("not to be called"); };

    assert.deepEqual(await installGenerated(null, save, mark, "failed"), { configured: false });
    assert.deepEqual(made, []);
  });

  it("fails as the save fails", async () => {
    const { mark } = marks();
    await assert.rejects(installGenerated("key", async () => ({ success: false }), mark, "failed"), /failed/);
  });
});

describe("the awaiting-setup step", () => {
  it("has its words in every language, naming the button by its own label", () => {
    const placeholders = (message: string) => [...message.matchAll(/\{(\w+)\}/g)].map((found) => found[1]);
    for (const language of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${language}/monitoring.json`, "utf8")).sshKey;
      assert.deepEqual(placeholders(words.pendingCommit), ["button"], language);
      assert.equal(words.pendingCommit.includes(words.markConfigured), false, language);
    }
  });
});

describe("the controls of the key setup", () => {
  // The setup is shown inside the instance dialog's form: a control that submits would send and close it.
  const source = readFileSync("src/components/monitoring/SSHKeySetup.tsx", "utf8");
  const file = ts.createSourceFile("SSHKeySetup.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const tags: { name: string; type: string | null }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const type = node.attributes.properties.find(
        (attribute): attribute is ts.JsxAttribute => ts.isJsxAttribute(attribute) && attribute.name.getText(file) === "type",
      );
      const value = type?.initializer && ts.isStringLiteral(type.initializer) ? type.initializer.text : null;
      tags.push({ name: node.tagName.getText(file), type: value });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);

  it("has buttons, and every one is a plain button, however its tag is written", () => {
    const buttons = tags.filter((tag) => /button$/i.test(tag.name));
    assert.ok(buttons.length > 0);
    assert.deepEqual(buttons.filter((tag) => tag.type !== "button"), []);
  });

  it("has nothing else that could submit the form: no input (Enter in one submits) and no form of its own", () => {
    assert.deepEqual(tags.filter((tag) => /^(input|form)$/i.test(tag.name)), []);
  });
});

// The calls made in `root`, and in every function of the component those calls name.
function callsReachedFrom(root: ts.Node, file: ts.SourceFile): string[] {
  const local = new Map<string, ts.Node>();
  const declared = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isArrowFunction(node.initializer)) {
      local.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, declared);
  };
  declared(file);

  const names: string[] = [];
  const seen = new Set<ts.Node>();
  const walk = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText(file);
      names.push(`${name}(${node.arguments.map((argument) => argument.getText(file)).join(", ")})`);
      const body = local.get(name);
      if (body && !seen.has(body)) {
        seen.add(body);
        walk(body);
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(root);
  return names;
}

describe("a key that could not be generated or installed", () => {
  const source = readFileSync("src/components/monitoring/SSHKeySetup.tsx", "utf8");
  const file = ts.createSourceFile("SSHKeySetup.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let generate: ts.Node | undefined;
  const find = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === "handleGenerate") generate = node.initializer;
    ts.forEachChild(node, find);
  };
  find(file);
  let caught: ts.CatchClause | undefined;
  const findCatch = (node: ts.Node): void => {
    if (!caught && ts.isCatchClause(node)) caught = node;
    else ts.forEachChild(node, findCatch);
  };
  if (generate) findCatch(generate);

  it("keeps its error on screen while the status is read again", () => {
    assert.ok(caught, "handleGenerate catches the failure");
    const calls = callsReachedFrom(caught, file);
    // The error is set once, from what was thrown, and nothing the catch goes on to call sets it again.
    assert.deepEqual(calls.filter((call) => call.startsWith("setError(")), ["setError(message)"]);
    assert.ok(calls.some((call) => call.startsWith("thrownMessage(err, ")));
    // The status is still read again and shown: a key may have been generated before the install failed.
    assert.ok(calls.includes("monitoringService.getSSHKeyStatus(instanceId)"));
    assert.ok(calls.some((call) => call.startsWith("setStatus(")));
    assert.ok(calls.indexOf("setError(message)") < calls.indexOf("monitoringService.getSSHKeyStatus(instanceId)"));
  });

  it("is told apart from a load, which clears the error first", () => {
    let load: ts.Node | undefined;
    const findLoad = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && node.name.getText(file) === "loadStatus") load = node.initializer;
      ts.forEachChild(node, findLoad);
    };
    findLoad(file);
    assert.ok(load);
    assert.ok(callsReachedFrom(load, file).includes("setError(null)"));
  });
});
