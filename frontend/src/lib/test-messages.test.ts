import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { issueValues, messageCatalog, messageKeys, messageTexts, textValues } from "./test-messages";

const SRC = join(import.meta.dirname, "..");

describe("the message helpers of the tests", () => {
  it("read one catalog of one language", () => {
    assert.equal(messageCatalog("en", "common").cancel, "Cancel");
    assert.equal(messageCatalog("zh-CN", "common").cancel, "取消");
  });

  it("list every text with its dotted key, in the order of the file", () => {
    const messages = { b: "1", a: { d: "2", c: { e: "3" } } };
    assert.deepEqual(messageTexts(messages), [["b", "1"], ["a.d", "2"], ["a.c.e", "3"]]);
    assert.deepEqual(messageKeys(messages), ["b", "a.d", "a.c.e"]);
  });

  it("name each value a text takes once, sorted", () => {
    assert.deepEqual(textValues("Nothing"), []);
    assert.deepEqual(textValues("{name}: from {min} to {max}, {name}"), ["max", "min", "name"]);
    assert.deepEqual(textValues("<old>{value}</old> on {at, date, short}, {share, number}"), ["at", "share", "value"]);
    assert.deepEqual(textValues("{kind, select, a {{first}} other {}}"), ["first", "kind"]);
  });

  it("do not take a branch of a plural for a value", () => {
    assert.deepEqual(textValues("{count, plural, one {rule} other {# rules of {name}}}"), ["count", "name"]);
  });

  it("fail on a text the catalog does not have", () => {
    assert.throws(() => textValues(undefined), TypeError);
  });

  it("name the values an issue carries, and the label of its field", () => {
    assert.deepEqual(issueValues({ params: {} }), []);
    assert.deepEqual(issueValues({ params: { min: 1, max: 2 } }), ["max", "min"]);
    assert.deepEqual(issueValues({ params: { min: 1, max: 2 }, field: "mtu" }), ["field", "max", "min"]);
  });
});

/**
 * How the tests wrote the helpers themselves, with samples the scan has to see. Not seen: a catalog
 * path kept in a variable of another name, and texts collected in a loop. A catalog may be imported.
 */
const COPIES: { helper: string; pattern: RegExp; samples: string[] }[] = [
  {
    helper: "messageCatalog",
    pattern: /JSON\.parse\(\s*(?:readFileSync|read|source)\((?:(?!"utf8"|;)[\s\S])*?(?:messages\/|"messages"|\bMESSAGES)/,
    samples: [
      'JSON.parse(readFileSync(`messages/${locale}/${name}.json`, "utf8"))',
      'JSON.parse(readFileSync(new URL("../../../messages/en/vti.json", import.meta.url), "utf8"))',
      'JSON.parse(readFileSync(join(FRONTEND, "messages", locale, "pim.json"), "utf8"))',
      'JSON.parse(readFileSync(join(MESSAGES, locale, file), "utf8"))',
      "JSON.parse(\n  read(`messages/${locale}/pki.json`),\n)",
    ],
  },
  {
    helper: "messageTexts",
    pattern: /\.flatMap\(\(\[(\w+), (\w+)\]\) =>[^;]*?\b\w+\(\2\b[^,;]*, [^;\n]*(?:\$\{\1\}\.?`|\+ \1\b)/,
    samples: [
      "Object.entries(value).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k))",
      "Object.entries(node as object).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))",
      'Object.entries(value).flatMap(([key, child]) =>\n  typeof child === "string" ? [[prefix + key, child] as [string, string]] : flatten(child, `${prefix}${key}.`),',
      'Object.entries(node).flatMap(([k, v]) =>\n  v && typeof v === "object" ? flat(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]);',
    ],
  },
  {
    helper: "textValues",
    pattern: /atch(?:All)?\(\/\\\{\(?(?:\\w|\[a-zA-Z(?:0-9)?_?\])\+\)?(?:\\\}|\[,\}\]|\(\?=\[,\}\]\))?\/g\)/,
    samples: [
      String.raw`[...text.matchAll(/\{(\w+)(?=[,}])/g)]`,
      String.raw`[...text.matchAll(/\{(\w+)[,}]/g)]`,
      String.raw`[...text.matchAll(/\{(\w+)\}/g)]`,
      String.raw`text.match(/\{[a-zA-Z]+/g)`,
    ],
  },
];

describe("the copies of the message helpers", () => {
  it("are in no test", () => {
    const tests = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => file.endsWith(".test.ts") && file !== "lib/test-messages.test.ts");
    assert.ok(tests.length > 200);
    const found = tests.flatMap((file) => {
      const text = readFileSync(join(SRC, file), "utf8");
      return COPIES.filter(({ pattern }) => pattern.test(text)).map(({ helper }) => `${file}: ${helper}`);
    });
    assert.deepEqual(found, []);
  });

  it("are what the scan sees", () => {
    for (const { helper, pattern, samples } of COPIES) {
      for (const sample of samples) assert.match(sample, pattern, helper);
    }
  });
});
