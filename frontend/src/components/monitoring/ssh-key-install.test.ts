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

function findVariableInitializer(root: ts.Node, name: string): ts.Expression | undefined {
  let match: ts.Expression | undefined;
  const walk = (node: ts.Node): void => {
    if (match) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer) {
      match = node.initializer;
      return;
    }
    ts.forEachChild(node, walk);
  };
  walk(root);
  return match;
}

function collectCalleeNames(root: ts.Node, sourceFile: ts.SourceFile): string[] {
  const names: string[] = [];
  const walk = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      names.push(node.expression.getText(sourceFile));
    }
    ts.forEachChild(node, walk);
  };
  walk(root);
  return names;
}

describe("preserving generate/install errors across status refresh (#1809)", () => {
  const source = readFileSync("src/components/monitoring/SSHKeySetup.tsx", "utf8");
  const file = ts.createSourceFile("SSHKeySetup.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  it("refreshStatus updates status without clearing or overwriting error", () => {
    const refresh = findVariableInitializer(file, "refreshStatus");
    assert.ok(refresh, "refreshStatus helper should exist");
    const calls = collectCalleeNames(refresh, file);
    assert.ok(calls.includes("monitoringService.getSSHKeyStatus"));
    assert.ok(calls.includes("setStatus"));
    assert.equal(calls.includes("setError"), false);
  });

  it("handleGenerate catch formats thrown objects and refreshes status without calling loadStatus", () => {
    const handleGenerate = findVariableInitializer(file, "handleGenerate");
    assert.ok(handleGenerate, "handleGenerate should exist");
    let catchBlock: ts.CatchClause | undefined;
    const findCatch = (node: ts.Node): void => {
      if (!catchBlock && ts.isCatchClause(node)) {
        catchBlock = node;
        return;
      }
      ts.forEachChild(node, findCatch);
    };
    findCatch(handleGenerate);
    assert.ok(catchBlock, "handleGenerate should have a catch block");
    const calls = collectCalleeNames(catchBlock, file);
    assert.ok(calls.includes("thrownMessage"));
    assert.ok(calls.includes("setError"));
    assert.ok(calls.includes("refreshStatus"));
    assert.equal(calls.includes("loadStatus"), false);
  });
});

describe("gating SSHKeySetup on deployment super admin (#1807)", () => {
  const source = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
  const file = ts.createSourceFile("InstanceModal.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  it("uses session user role rather than site role for isAdmin", () => {
    const calls = collectCalleeNames(file, file);
    assert.ok(calls.includes("useSession"));
    const isAdminInit = findVariableInitializer(file, "isAdmin");
    assert.ok(isAdminInit, "isAdmin should be declared");
    const expr = isAdminInit.getText(file);
    assert.match(expr, /session\?\.user/);
    assert.match(expr, /role\s*===\s*"ADMIN"/);
    assert.equal(/sites\.find/.test(expr), false);
  });
});
