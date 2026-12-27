import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { BFD_DURATION_UNITS, bfdDiagnosticKey, bfdDurationParts } from "./bfd-live";

const catalog = (locale: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${locale}/bfd.json`, import.meta.url), "utf8"));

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
      const messages = catalog(locale);
      for (const text of texts) {
        const key = bfdDiagnosticKey(text);
        assert.ok(key && key !== "unknown", text);
        assert.equal(typeof messages.content.diagnostics[key], "string", `${locale} ${key}`);
      }
    }
    assert.equal(bfdDiagnosticKey(" Path Down "), "pathDown");
  });

  it("reads FRR's out-of-range \"unknown\" as the shared unknown label", () => {
    assert.equal(bfdDiagnosticKey("unknown"), "unknown");
  });

  it("leaves new text and object keys unmapped", () => {
    assert.equal(bfdDiagnosticKey("something new"), null);
    assert.equal(bfdDiagnosticKey("constructor"), null);
    assert.equal(bfdDiagnosticKey("toString"), null);
  });
});

describe("durations", () => {
  it("parses FRR's unit(s) list", () => {
    assert.deepEqual(bfdDurationParts("10 second(s)"), [{ unit: "second", count: 10 }]);
    assert.deepEqual(bfdDurationParts("1 year(s), 2 month(s), 3 day(s), 4 hour(s), 5 minute(s), 6 second(s)"), [
      { unit: "year", count: 1 },
      { unit: "month", count: 2 },
      { unit: "day", count: 3 },
      { unit: "hour", count: 4 },
      { unit: "minute", count: 5 },
      { unit: "second", count: 6 },
    ]);
  });

  it("has a duration key for every unit in both locales", () => {
    for (const locale of ["en", "zh-CN"]) {
      const messages = catalog(locale);
      for (const unit of BFD_DURATION_UNITS) {
        assert.equal(typeof messages.content.duration[unit], "string", `${locale} ${unit}`);
      }
    }
  });

  it("returns null for text in another form", () => {
    for (const text of ["", "10 seconds", "1 week(s)", "1 minute(s), soon", "x second(s)"]) {
      assert.equal(bfdDurationParts(text), null, text);
    }
  });
});
