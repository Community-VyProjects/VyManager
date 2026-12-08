import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { bfdDiagnosticKey, bfdDurationParts } from "./bfd-live";

describe("diagnostics", () => {
  it("maps every FRR diagnostic text to a key in both locales", () => {
    const texts = [
      "ok",
      "control detection time expired",
      "echo function failed",
      "neighbor signaled session down",
      "forwarding plane reset",
      "path down",
      "concatenated path down",
      "administratively down",
      "reverse concatenated path down",
    ];
    for (const locale of ["en", "zh-CN"]) {
      const messages = JSON.parse(readFileSync(new URL(`../../../messages/${locale}/bfd.json`, import.meta.url), "utf8"));
      for (const text of texts) {
        const key = bfdDiagnosticKey(text);
        assert.ok(key, text);
        assert.equal(typeof messages.content.diagnostics[key], "string", `${locale} ${key}`);
      }
    }
    assert.equal(bfdDiagnosticKey(" Path Down "), "pathDown");
  });

  it("leaves unknown text and object keys unmapped", () => {
    assert.equal(bfdDiagnosticKey("something new"), null);
    assert.equal(bfdDiagnosticKey("constructor"), null);
    assert.equal(bfdDiagnosticKey("toString"), null);
  });
});

describe("durations", () => {
  it("parses FRR's unit(s) list", () => {
    assert.deepEqual(bfdDurationParts("10 second(s)"), [{ unit: "second", count: 10 }]);
    assert.deepEqual(bfdDurationParts("1 day(s), 2 hour(s), 3 minute(s), 4 second(s)"), [
      { unit: "day", count: 1 },
      { unit: "hour", count: 2 },
      { unit: "minute", count: 3 },
      { unit: "second", count: 4 },
    ]);
  });

  it("returns null for text in another form", () => {
    for (const text of ["", "10 seconds", "1 week(s)", "1 minute(s), soon", "x second(s)"]) {
      assert.equal(bfdDurationParts(text), null, text);
    }
  });
});
