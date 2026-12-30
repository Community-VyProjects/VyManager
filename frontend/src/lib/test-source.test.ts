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

/** A regex that matches a comment: `\/\*`, or `\/\/` with the rest of its line or as a choice. */
const MATCHES_COMMENT = /\\\/\\\*|\\\/\\\/(?:\.\*|\[\^\\n\]\*|\||\))|\(\\\/\\\/\|/;

describe("tests that read source text", () => {
  it("leave the comments to this module instead of matching them", () => {
    for (const own of [
      String.raw`.replace(/\/\*[\s\S]*?\*\//g, "")`,
      String.raw`.replace(/^\s*\/\/.*$/gm, "")`,
      String.raw`/setA\(\);\n(?:\s*\/\/[^\n]*\n)?\s*setB\(\);/`,
      String.raw`if (/^\s*(\/\/|\*)/.test(line)) continue;`,
    ]) {
      assert.match(own, MATCHES_COMMENT);
    }
    assert.doesNotMatch(String.raw`/^https:\/\/.+\/\.well-known\//`, MATCHES_COMMENT);

    const src = join(import.meta.dirname, "..");
    const tests = readdirSync(src, { recursive: true, encoding: "utf8" })
      .map((path) => path.replaceAll("\\", "/"))
      .filter((path) => path.endsWith(".test.ts") && path !== "lib/test-source.test.ts");
    assert.ok(tests.length > 100, String(tests.length));
    assert.deepEqual(tests.filter((path) => MATCHES_COMMENT.test(readFileSync(join(src, path), "utf8"))), []);
  });
});
