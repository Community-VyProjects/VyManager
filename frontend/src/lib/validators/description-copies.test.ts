import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// `descriptionIssue` is the one check of a `description` leaf and `common.json` holds its three
// texts. This reads every source file and both catalogs and fails on a second check, a second
// limit constant, a second wording, or a file that sends a description no check has seen.
//
// It sees the text of a check. A helper that takes the description under another parameter name
// and counts it there, or a check split over two statements, passes.

const SRC = fileURLToPath(new URL("../..", import.meta.url));
const MESSAGES = fileURLToPath(new URL("../../../messages", import.meta.url));
const HOME = "lib/validators/description.ts";

/** A length of a description compared with a bound, or a private limit constant. */
const HAND_CHECK = new RegExp(
  [
    // utf8Length(x.description) > max, utf8Length(text(updated.description)) > max
    String.raw`utf8Length\([^;{}\n<>]*?description[^;{}\n<>]*?\)\s*>`,
    // description.length > MAX, [...draft.description].length > MAX, (x.description ?? "").length > MAX, > 255
    String.raw`description(?:\s*\?\?\s*"")?[\])]*\.length\s*>=?\s*(?:[A-Za-z_]|255\b)`,
    // new TextEncoder().encode(description).length
    String.raw`\.encode\([^()]*description[^()]*\)\.length`,
    // any comparison with a description limit constant, and the constant itself
    String.raw`[<>]=?\s*\w*DESCRIPTION_MAX\w*`,
    String.raw`\b\w*DESCRIPTION_MAX\w*\s*(?::\s*number\s*)?=\s*255\b`,
  ].join("|"),
  "i",
);

const COPIES = [
  "if (utf8Length(n.description) > DESCRIPTION_MAX) return problem(\"descriptionTooLong\");",
  "if (utf8Length(text(updated.description)) > max) {",
  "if (touched(\"description\") && utf8Length(n.description) > r.description_bytes.max) {",
  "if (c.description.length > DESCRIPTION_MAX) return problem(\"descriptionTooLong\");",
  "if ([...draft.description].length > max) {",
  "if ((instance.description ?? \"\").length > BROADCAST_RELAY_DESCRIPTION_MAX) {",
  "if (description.length > 255) return false;",
  "if (new TextEncoder().encode(description).length > max) {",
  "return utf8Length(value) > DESCRIPTION_MAX_BYTES ? problem(\"tooLong\") : null;",
  "export const NAT_DESCRIPTION_MAX = 255;",
  "const DESCRIPTION_MAX: number = 255;",
];

const OTHERS = [
  "if (description.trim().length < 10) return t(\"bugReport.descriptionTooShort\");",
  "if (r.description.length > 24) score += 2;",
  "if (utf8Length(n.ssid) > caps.limits.ssid) {",
  "const described = descriptionIssue(f.description, caps.description_max_length);",
  "maxLength={DESCRIPTION_MAX_BYTES}",
  "description: pool.ranges.length ? pool.ranges.join(\", \") : null,",
  "const TEXT_MAX = 255;",
];

/** The op name of a description set, written out. */
const DESCRIPTION_SET = /\bset_\w*description\w*/;
const USES_CHECK = /\bdescriptionIssue\(/;

/** Files that send a description another file checks before the save: that file. */
const CHECKED_ELSEWHERE: Record<string, string> = {};

/** Files that send a description unchecked, each with the issue that lists it. */
const UNCHECKED: Record<string, number> = {};

const sources = new Map(
  readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(sep).join("/"))
    .filter((file) => /\.tsx?$/.test(file) && !/(?:\.test|-test-fixtures)\.ts$/.test(file))
    .map((file) => [file, readFileSync(join(SRC, file), "utf8")]),
);

function keysOf(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) => keysOf(child, prefix ? `${prefix}.${key}` : key));
}

describe("description check", () => {
  it("is written only in its home", () => {
    const found = [...sources].filter(([, text]) => HAND_CHECK.test(text)).map(([file]) => file);
    assert.deepEqual(found.sort(), [HOME]);
  });

  it("the scan sees a copy and nothing else", () => {
    for (const line of COPIES) assert.match(line, HAND_CHECK);
    for (const line of OTHERS) assert.doesNotMatch(line, HAND_CHECK);
  });

  it("has its texts only in common.json", () => {
    const worded: string[] = [];
    const locales = readdirSync(MESSAGES, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const locale of locales) {
      for (const file of readdirSync(join(MESSAGES, locale))) {
        const keys = keysOf(JSON.parse(readFileSync(join(MESSAGES, locale, file), "utf8")));
        for (const key of keys) {
          if (/description(?:TooLong|Quote|Multiline)$/i.test(key)) worded.push(`${locale}/${file}:${key}`);
        }
      }
    }
    const common = ["descriptionMultiline", "descriptionQuote", "descriptionTooLong"];
    assert.deepEqual(worded.sort(), locales.flatMap((locale) => common.map((key) => `${locale}/common.json:${key}`)));
  });

  it("runs before every file that sends a description", () => {
    const unchecked: string[] = [];
    for (const [file, text] of sources) {
      if (!DESCRIPTION_SET.test(text) || USES_CHECK.test(text)) continue;
      if (file in CHECKED_ELSEWHERE || file in UNCHECKED) continue;
      unchecked.push(file);
    }
    assert.deepEqual(unchecked.sort(), []);
  });

  it("keeps no exemption that no longer applies", () => {
    for (const [file, checker] of Object.entries(CHECKED_ELSEWHERE)) {
      const text = sources.get(file) ?? "";
      assert.ok(DESCRIPTION_SET.test(text) && !USES_CHECK.test(text), file);
      assert.match(sources.get(checker) ?? "", USES_CHECK, checker);
    }
    for (const file of Object.keys(UNCHECKED)) {
      const text = sources.get(file) ?? "";
      assert.ok(DESCRIPTION_SET.test(text) && !USES_CHECK.test(text), file);
    }
  });
});
