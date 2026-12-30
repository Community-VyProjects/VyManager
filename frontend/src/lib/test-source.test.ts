import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { sourceCode, withoutComments } from "./test-source";

describe("source text without its comments", () => {
  it("drops each kind of comment, and the spaces before one that ends its line", () => {
    for (const [text, code] of [
      ["// one\nsave(); // two\n", "\nsave();\n"],
      ["  // save();\nclose();", "\nclose();"],
      ["save(/* now */ row); /* then */\n", "save( row);\n"],
      ["const rows = {\n  /** The id. */\n  id: 1, // first\n};", "const rows = {\n\n  id: 1,\n};"],
      ["if (row) { /* nothing */ }", "if (row) {  }"],
      ["// only", ""],
      ["save();/* one *//* two *///three\nconst a = /b//* c */;", "save();\nconst a = /b/;"],
      ["save();\r\n// next\r\nclose();", "save();\r\n\r\nclose();"],
      ["<div>\n  {/* <Save /> */}\n  <Close // it\n    now /* or later */\n  />\n</div>;", "<div>\n\n  <Close\n    now\n  />\n</div>;"],
      ["<>{/* a */ /* b */}{/* c */ row}</>;", "<>{ row}</>;"],
    ]) {
      assert.equal(withoutComments(text), code);
    }
  });

  it("keeps what only looks like a comment", () => {
    for (const text of [
      'const url = "https://example.com/*"; const all = "*/";',
      "const url = `https://${host}//${path}/*`;",
      "const path = /^https?:\\/\\/[/*]+/;",
      "const code = <p title='// a'>https://example.com /* b */ // c</p>;",
      "const half = <br />;\nconst n = a / b / c;",
    ]) {
      assert.equal(withoutComments(text), text);
    }
  });

  it("keeps every line where it is", () => {
    assert.equal(withoutComments("/*\n * a\n */\nsave();\n{/* x\n y */}\nclose();"), "\n\n\nsave();\n{\n}\nclose();");
    const path = "components/service/dhcp-server/DHCPServerContent.tsx";
    const lines = (text: string) => text.split("\n").length;
    assert.equal(lines(sourceCode(path)), lines(readFileSync(join(import.meta.dirname, "..", path), "utf8")));
  });

  it("reads a TypeScript file as one, where <T> is no element", () => {
    assert.equal(withoutComments("const id = <T>(x: T) => x; // same", "ids.ts"), "const id = <T>(x: T) => x;");
  });
});

/**
 * A regex that matches a comment: `\/\*`, or `\/\/` (not a URL's) at its end, as a choice or with the
 * rest of its line. Or the opening of a comment as a whole string.
 */
const COMMENT_PATTERN = /\\\/\\\*|(?<!:)\\\/\\\/(?:\.\*|\[\^\\n\]\*|[|)/])|(["'`])(?:\/\/|\/\*)\1/;
/** A regex written as a string has each backslash twice. */
const matchesComments = (source: string) => COMMENT_PATTERN.test(source.replaceAll("\\\\", "\\"));

describe("tests that read source text", () => {
  it("leave the comments to this module instead of matching them", () => {
    for (const own of [
      String.raw`.replace(/\/\*[\s\S]*?\*\//g, "")`,
      String.raw`.replace(/^\s*\/\/.*$/gm, "")`,
      String.raw`/setA\(\);\n(?:\s*\/\/[^\n]*\n)?\s*setB\(\);/`,
      String.raw`if (/^\s*(\/\/|\*)/.test(line)) continue;`,
      String.raw`lines.filter((line) => !/^\s*\/\//.test(line))`,
      String.raw`const between = "(?:\\s|\\{\\/\\*[\\s\\S]*?\\*\\/\\})*";`,
      'if (line.trim().startsWith("//")) continue;',
    ]) {
      assert.ok(matchesComments(own), own);
    }
    for (const other of [String.raw`/^https:\/\/.+\/\.well-known\//`, String.raw`/^https?:\/\//`, 'const url = `${proto}//${host}`;']) {
      assert.ok(!matchesComments(other), other);
    }

    const src = join(import.meta.dirname, "..");
    const tests = readdirSync(src, { recursive: true, encoding: "utf8" })
      .map((path) => path.replaceAll("\\", "/"))
      .filter((path) => path.endsWith(".test.ts") && path !== "lib/test-source.test.ts");
    assert.ok(tests.length > 100, String(tests.length));
    assert.deepEqual(tests.filter((path) => matchesComments(readFileSync(join(src, path), "utf8"))), []);
  });
});
