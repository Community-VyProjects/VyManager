import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { issueValues, messageCatalog, messageKeys, messageText, messageTexts, textValues } from "./test-messages";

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

  it("find one text by its dotted key", () => {
    const messages = { b: "1", a: { d: "2" } };
    assert.equal(messageText(messages, "a.d"), "2");
    assert.equal(messageText(messages, "a"), undefined);
    assert.equal(messageText(messages, "a.x"), undefined);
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
const COPIES: { helper: string; pattern: RegExp; samples: string[]; others?: string[] }[] = [
  {
    helper: "messageCatalog",
    pattern: /JSON\.parse\(\s*(?:fs\.)?(?:readFileSync|read|source)\((?:(?!"utf8"|;)[\s\S])*?(?:messages["/]|\bMESSAGES)/,
    samples: [
      'JSON.parse(readFileSync(`messages/${locale}/${name}.json`, "utf8"))',
      'JSON.parse(readFileSync(new URL("../../../messages/en/vti.json", import.meta.url), "utf8"))',
      'JSON.parse(readFileSync(join(FRONTEND, "messages", locale, "pim.json"), "utf8"))',
      'JSON.parse(readFileSync(join(import.meta.dirname, "../../../messages", locale, "vti.json"), "utf8"))',
      'JSON.parse(fs.readFileSync("messages/en/common.json", "utf8"))',
      'JSON.parse(readFileSync(join(MESSAGES, locale, file), "utf8"))',
      "JSON.parse(\n  read(`messages/${locale}/pki.json`),\n)",
    ],
  },
  {
    helper: "messageTexts",
    pattern: /\.flatMap\(\(\[(\w+), (\w+)\]\) =>[^;]*?\b\w+\(\2\b[^,;]*, [^;\n]*(?:\$\{\w+\}\.?\$\{\1\}\.?`|\w \+ \1\b)/,
    samples: [
      "Object.entries(value).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k))",
      "Object.entries(node as object).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))",
      'Object.entries(value).flatMap(([key, child]) =>\n  typeof child === "string" ? [[prefix + key, child] as [string, string]] : flatten(child, `${prefix}${key}.`),',
      'Object.entries(node).flatMap(([k, v]) =>\n  v && typeof v === "object" ? flat(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]);',
    ],
    others: [
      "cases.flatMap(([name, source]) => problems(source, `case ${name}`))",
      "Object.entries(FILES).flatMap(([dir, names]) => list(names, `src/${dir}`))",
    ],
  },
  {
    helper: "messageText",
    pattern: /\.split\("\."\)(?:\s*\.reduce\b[^;]*?, (\w+)(?:: \w+)?\) =>[^;]*?\[\1\]|\) \w+ = [^;\n]*\[\w+\])/,
    samples: [
      'path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], messages)',
      'path.split(".").reduce((node: Record<string, unknown>, key: string) => node?.[key], messages)',
      'path\n  .split(".")\n  .reduce<unknown>(\n    (node, key) => (node as Record<string, unknown> | undefined)?.[key],\n    messages,\n  )',
      'for (const part of path.split(".")) node = (node as Record<string, unknown>)?.[part];',
    ],
    others: [
      'source.hrefParams(path ? path.split(".") : [])',
      'value.split(".").reduce((acc, octet) => acc * 256 + Number(octet), 0)',
    ],
  },
  {
    helper: "textValues",
    pattern: /atch(?:All)?\(\/\\\{\(?(?:\\w|\[(?:a-zA-Z|A-Za-z)(?:0-9)?_?\])\+\)?(?:\\\}|\[,\}\]|\(\?=\[,\}\]\))?\/g\)/,
    samples: [
      String.raw`[...text.matchAll(/\{(\w+)(?=[,}])/g)]`,
      String.raw`[...text.matchAll(/\{(\w+)[,}]/g)]`,
      String.raw`[...text.matchAll(/\{(\w+)\}/g)]`,
      String.raw`text.match(/\{[a-zA-Z]+/g)`,
      String.raw`[...text.matchAll(/\{([A-Za-z0-9_]+)\}/g)]`,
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

  it("are what the scan sees, and nothing else", () => {
    for (const { helper, pattern, samples, others = [] } of COPIES) {
      for (const sample of samples) assert.match(sample, pattern, helper);
      for (const other of others) assert.doesNotMatch(other, pattern, helper);
    }
  });
});
